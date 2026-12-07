// ESI (Editor Supporting Information) - one adapter per professional program. An adapter knows how to recognise the program's
// objects and windows and how to close an object without the program's "save changes?" question.
// Built in: Mnova and ChemDraw (verified on Mnova 15 and ChemDraw 26). C# 5.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using Microsoft.Win32;

namespace ResearchWorkspace
{
    internal enum ToolCloseState { Done, WaitingForWindow, Closing }

    public abstract class AppAdapter
    {
        public abstract string Kind { get; }            // "Mnova", "ChemDraw" (also stored in object.json)
        public abstract string ProcessName { get; }     // process name without .exe
        public abstract Guid Clsid { get; }             // class id of the program's embedded objects
        public virtual string DisplayName { get { return Kind; } }
        public virtual bool PollsLivePreview { get { return false; } }   // true: ask the running program for a picture every ~1.2 s
        public virtual bool HasModalDialog() { return false; }
        public abstract void CloseObject(OleObject o);
        public virtual void AfterPaste(ObjectInfo info) { }
        // after a figure opened in the program on the left (window pinned)
        public virtual void AfterOpen(OleObject o) { }
        // line its floating palettes up at the edge of the left area when a figure opens (ChemDraw)
        public virtual bool ArrangesPanels { get { return false; } }

        // ---------- installation ----------
        string exe; bool exeLooked;
        public string ExePath { get { if (!exeLooked) { exe = LookupExe(); exeLooked = true; } return exe; } }
        public bool Installed { get { return !string.IsNullOrEmpty(ExePath) && File.Exists(ExePath); } }

        string LookupExe()
        {
            try
            {
                using (RegistryKey k = Registry.ClassesRoot.OpenSubKey("CLSID\\{" + Clsid.ToString().ToUpperInvariant() + "}\\LocalServer32"))
                {
                    string v = k == null ? null : k.GetValue(null) as string;
                    if (string.IsNullOrWhiteSpace(v) && this is DrawingAdapter)
                        v = DrawingAdapter.ClassValue(Clsid, "LocalServer32");
                    if (string.IsNullOrEmpty(v)) return null;
                    v = v.Trim();
                    if (v.StartsWith("\"")) { int q = v.IndexOf('"', 1); return q > 1 ? v.Substring(1, q - 1) : null; }
                    int e = v.IndexOf(".exe", StringComparison.OrdinalIgnoreCase);
                    return e > 0 ? v.Substring(0, e + 4) : v;
                }
            }
            catch (Exception ex) { Log.Write(Kind + ": registry lookup failed: " + ex.Message); return null; }
        }

        public bool IsRunning() { return Process.GetProcessesByName(ProcessName).Length > 0; }

        internal virtual bool CanWakeHeadless { get { return false; } }
        Process dockWorker;
        ToolLaunchReport dockLaunch;
        ToolProcess launchedTool, ownedTool;

        internal bool IsStarting
        {
            get
            {
                if (dockWorker == null) return false;
                ReadDockLaunch();
                if (!dockWorker.HasExited) return true;
                ReadDockLaunch();
                dockWorker.Dispose();
                dockWorker = null;
                if (dockLaunch != null) { dockLaunch.Dispose(); dockLaunch = null; }
                return false;
            }
        }

        void ReadDockLaunch()
        {
            if (dockLaunch == null || launchedTool != null) return;
            ToolProcess child = dockLaunch.Read();
            if (child == null) return;
            using (Process process = child.Open(ProcessName))
            {
                if (process == null) return;
                ownedTool = launchedTool = child;
                Log.Write(Kind + ": ESI opened process " + child.Id);
            }
        }

        internal ToolProcess LaunchedTool
        {
            get { ReadDockLaunch(); return launchedTool; }
        }

        internal void ReleaseToolStartup()
        {
            if (dockLaunch != null) dockLaunch.ReleaseStartup();
        }

        internal bool Launch()
        {
            if (!Installed) return false;
            try
            {
                if (IsStarting) return true;
                // Start from a windowless helper instead of the foreground ESI process.
                launchedTool = null;
                dockLaunch = new ToolLaunchReport();
                uint workerId = Native.StartWithoutActivation(System.Windows.Forms.Application.ExecutablePath,
                    "--start-tool " + Kind + " " + dockLaunch.Id, Native.SW_HIDE);
                try { dockWorker = Process.GetProcessById((int)workerId); }
                catch (ArgumentException)
                {
                    ReadDockLaunch();   // the helper may already have completed
                    if (dockLaunch != null) { dockLaunch.Dispose(); dockLaunch = null; }
                }
                Log.Write(Kind + ": started for docking without activation");
                return true;
            }
            catch (Exception ex)
            {
                if (dockLaunch != null) { dockLaunch.Dispose(); dockLaunch = null; }
                Log.Write(Kind + ": could not start: " + ex.Message);
                return false;
            }
        }

        internal static int StartTool(string kind, string launchReport = null)
        {
            AppAdapter app = ForKind(kind);
            if (app == null || !app.Installed) return 1;
            try { app.StartDockProcess(launchReport); return 0; }
            catch (Exception ex) { Log.Write("dock start " + app.Kind + ": " + ex.Message); return 1; }
        }

        protected virtual void StartDockProcess(string launchReport)
        {
            if (!IsRunning()) StartOwnedProcess("", Native.SW_HIDE, launchReport);
        }

        protected void StartOwnedProcess(string arguments, int show, string launchReport = null)
        {
            Native.StartWithoutActivation(ExePath, arguments, show, delegate(uint id, uint thread, long started)
            {
                var child = new ToolProcess(id, thread, started);
                if (launchReport != null) ToolLaunchReport.Write(launchReport, child);
                else ownedTool = child;
            }, waitForLaunchGuard: launchReport != null);
        }

        internal void KeepOpen(uint pid)
        {
            ReadDockLaunch();
            if (ownedTool != null && ownedTool.Id == pid) ownedTool = null;
        }

        internal ToolCloseState RequestCloseOwnedTool(ISet<uint> requested)
        {
            bool starting = IsStarting;
            if (ownedTool == null) return starting ? ToolCloseState.WaitingForWindow : ToolCloseState.Done;
            using (Process process = ownedTool.Open(ProcessName))
            {
                if (process == null) return starting ? ToolCloseState.WaitingForWindow : ToolCloseState.Done;
                uint pid = ownedTool.Id;
                if (requested.Contains(pid)) return ToolCloseState.Closing;
                if (starting) return ToolCloseState.WaitingForWindow;
                var pids = new HashSet<uint> { pid };
                IntPtr frame = FindMainWindow(pids);
                if (frame == IntPtr.Zero) frame = FindHiddenMainWindow(pids);
                if (frame == IntPtr.Zero) return ToolCloseState.WaitingForWindow;
                // Leave an existing native prompt accessible. Otherwise request the normal window close.
                uint framePid;
                if (!Native.IsWindowEnabled(frame) || Native.GetWindowThreadProcessId(frame, out framePid) == 0 ||
                    framePid != pid || !Native.PostMessage(frame, Native.WM_CLOSE, IntPtr.Zero, IntPtr.Zero)) return ToolCloseState.Done;
                requested.Add(pid);
                Log.Write(Kind + ": requested a normal exit for ESI process " + pid);
                return ToolCloseState.Closing;
            }
        }

        // Protect an operation started from ESI. Explicit user input can take the foreground at any time.
        internal sealed class EditorForeground : IDisposable
        {
            static readonly uint ownProcess = (uint)Process.GetCurrentProcess().Id;
            [ThreadStatic] static int depth;
            readonly AppAdapter app;
            readonly IntPtr before;
            readonly uint? input;
            readonly bool held;
            readonly bool restoreOnDispose;

            internal EditorForeground(AppAdapter app, bool restoreOnDispose = true)
            {
                this.app = app;
                this.restoreOnDispose = restoreOnDispose;
                before = Native.GetForegroundWindow();
                if (!OwnWindow(before)) return;
                input = Native.LastInputTime();
                if (depth > 0 || Native.LockSetForegroundWindow(Native.LSFW_LOCK)) { depth++; held = true; }
            }

            public void Dispose()
            {
                if (held && --depth == 0) Native.LockSetForegroundWindow(Native.LSFW_UNLOCK);
                if (depth == 0 && restoreOnDispose) Restore(before, input, app);
            }

            static bool OwnWindow(IntPtr window)
            {
                uint pid;
                return window != IntPtr.Zero && Native.GetWindowThreadProcessId(window, out pid) != 0 && pid == ownProcess;
            }

            internal void RestoreCurrent() { Restore(before, input, app); }

            internal static void Restore(IntPtr before, uint? input, AppAdapter app)
            {
                if (app == null || !OwnWindow(before) || !input.HasValue || Native.LastInputTime() != input) return;
                IntPtr current = Native.GetForegroundWindow();
                if (current == before || current == IntPtr.Zero) return;
                uint pid;
                Native.GetWindowThreadProcessId(current, out pid);
                if (!app.ProcessIds().Contains(pid)) return;
                if (Native.LastInputTime() == input) Native.TransferForeground(current, before);
            }
        }

        // ---------- windows ----------
        public HashSet<uint> ProcessIds()
        {
            HashSet<uint> ids = new HashSet<uint>();
            foreach (Process p in Process.GetProcessesByName(ProcessName)) { ids.Add((uint)p.Id); p.Dispose(); }
            return ids;
        }

        protected virtual bool IsMainFrameClass(string cls) { return true; }

        // The program's main window: the largest visible, non-tool top-level window that is not owned by another of
        // its own windows. (A window pinned by us is owned by our form and has no caption, and still qualifies.)
        public IntPtr FindMainWindow() { return FindMainWindow(ProcessIds()); }

        IntPtr FindMainWindow(HashSet<uint> pids)
        {
            if (pids.Count == 0) return IntPtr.Zero;
            IntPtr best = IntPtr.Zero; long bestArea = 0;
            Native.EnumWindowsProc cb = delegate(IntPtr h, IntPtr l)
            {
                if (!Native.IsWindowVisible(h)) return true;
                uint pid; Native.GetWindowThreadProcessId(h, out pid);
                if (!pids.Contains(pid)) return true;
                if ((Native.GetWindowLongPtr(h, Native.GWL_EXSTYLE).ToInt64() & Native.WS_EX_TOOLWINDOW) != 0) return true;
                IntPtr owner = Native.GetWindowLongPtr(h, Native.GWLP_HWNDPARENT);
                if (owner != IntPtr.Zero) { uint opid; Native.GetWindowThreadProcessId(owner, out opid); if (pids.Contains(opid)) return true; }
                StringBuilder c = new StringBuilder(128); Native.GetClassName(h, c, 128);
                if (!IsMainFrameClass(c.ToString())) return true;
                RECT r; Native.GetWindowRect(h, out r);
                long area = (long)r.Width * r.Height;
                if (Native.IsIconic(h)) area = 1;   // minimized: still a candidate, but any visible frame wins
                if (area > bestArea) { bestArea = area; best = h; }
                return true;
            };
            Native.EnumWindows(cb, IntPtr.Zero);
            GC.KeepAlive(cb);
            return best;
        }

        // True when the process shows a window of its own for the user: visible, with a title bar, not owned by another
        // window, not a tool window (a start-up splash has no title bar). Tells a second ChemDraw that opened its own window
        // from a second Mnova that only handed over to the running one and ended.
        public bool ShowsOwnWindow(uint pid)
        {
            bool found = false;
            Native.EnumWindowsProc cb = delegate(IntPtr h, IntPtr l)
            {
                uint wp; Native.GetWindowThreadProcessId(h, out wp);
                if (wp != pid || !Native.IsWindowVisible(h)) return true;
                if ((Native.GetWindowLongPtr(h, Native.GWL_EXSTYLE).ToInt64() & Native.WS_EX_TOOLWINDOW) != 0) return true;
                if (Native.GetWindowLongPtr(h, Native.GWLP_HWNDPARENT) != IntPtr.Zero) return true;
                if ((Native.GetWindowLongPtr(h, Native.GWL_STYLE).ToInt64() & Native.WS_CAPTION) != Native.WS_CAPTION) return true;
                found = true; return false;
            };
            Native.EnumWindows(cb, IntPtr.Zero);
            GC.KeepAlive(cb);
            return found;
        }

        // A main window the program keeps hidden (D25: Mnova released hidden after our window was closed while
        // minimized; the Mnova button then started Mnova again, which handed over to the hidden one: "正在启动 Mnova…"
        // for ever). The largest hidden, unowned, captioned main frame of the program with a title.
        public IntPtr FindHiddenMainWindow() { return FindHiddenMainWindow(ProcessIds()); }

        IntPtr FindHiddenMainWindow(HashSet<uint> pids)
        {
            if (pids.Count == 0) return IntPtr.Zero;
            IntPtr best = IntPtr.Zero; long bestArea = 0;
            Native.EnumWindowsProc cb = delegate(IntPtr h, IntPtr l)
            {
                if (Native.IsWindowVisible(h)) return true;
                uint pid; Native.GetWindowThreadProcessId(h, out pid);
                if (!pids.Contains(pid)) return true;
                if ((Native.GetWindowLongPtr(h, Native.GWL_EXSTYLE).ToInt64() & Native.WS_EX_TOOLWINDOW) != 0) return true;
                if ((Native.GetWindowLongPtr(h, Native.GWL_STYLE).ToInt64() & Native.WS_CAPTION) != Native.WS_CAPTION) return true;
                if (Native.GetWindowLongPtr(h, Native.GWLP_HWNDPARENT) != IntPtr.Zero) return true;
                StringBuilder c = new StringBuilder(128), t = new StringBuilder(256);
                Native.GetClassName(h, c, 128); Native.GetWindowText(h, t, 256);
                if (!IsMainFrameClass(c.ToString()) || t.Length == 0) return true;
                RECT r; Native.GetWindowRect(h, out r);
                if (r.Width < 300 || r.Height < 200) return true;
                long area = (long)r.Width * r.Height;
                if (area > bestArea) { bestArea = area; best = h; }
                return true;
            };
            Native.EnumWindows(cb, IntPtr.Zero);
            GC.KeepAlive(cb);
            return best;
        }

        public static string Describe(IntPtr h)
        {
            if (h == IntPtr.Zero) return "(none)";
            StringBuilder t = new StringBuilder(256), c = new StringBuilder(128);
            Native.GetWindowText(h, t, 256); Native.GetClassName(h, c, 128);
            return "0x" + h.ToInt64().ToString("X") + " '" + t + "' class=" + c;
        }

        // ---------- registry of adapters (plugins later) ----------
        public static readonly List<AppAdapter> All = new List<AppAdapter> {
            new MnovaAdapter(), new ChemDrawAdapter(), new DrawingAdapter("Origin"), new DrawingAdapter("Visio") };

        public static AppAdapter ForKind(string kind)
        {
            foreach (AppAdapter a in All) if (string.Equals(a.Kind, kind, StringComparison.OrdinalIgnoreCase)) return a;
            return null;
        }

        public static AppAdapter ForClsid(Guid g)
        {
            if (g == Guid.Empty) return null;
            foreach (AppAdapter a in All) if (!(a is DrawingAdapter) && a.Clsid == g) return a;
            return ForKind(DrawingAdapter.KindForClass(g));
        }

        public static AppAdapter ForProcess(string processName)
        {
            foreach (AppAdapter a in All) if (processName != null && processName.StartsWith(a.ProcessName, StringComparison.OrdinalIgnoreCase)) return a;
            return null;
        }

        public static T Get<T>() where T : AppAdapter
        {
            foreach (AppAdapter a in All) { T t = a as T; if (t != null) return t; }
            return null;
        }
    }

    // ChemDraw: no live polling (it sends change notifications); closes silently with "no save" after the data was pulled.
    public class ChemDrawAdapter : AppAdapter
    {
        public override string Kind { get { return "ChemDraw"; } }
        public override string ProcessName { get { return "ChemDraw"; } }
        public override Guid Clsid { get { return Native.CLSID_ChemDraw; } }
        public override bool ArrangesPanels { get { return true; } }
        protected override bool IsMainFrameClass(string cls) { return cls == "CSWFrame"; }

        // ChemDraw opens a figure at 100 % scrolled to the top left of its page; a drawing placed further right or down
        // is out of sight in the left pane (D22 test). "Show Document" (F6) and then "Actual Size" (F5) come back to
        // 100 % with the drawing in the middle (D23 test). The keys are posted to ChemDraw's own window, so nothing
        // depends on where the keyboard is; only the view changes, not the drawing.
        public override void AfterOpen(OleObject o)
        {
            string tag = "[" + o.Info.Caption + " ChemDraw] ";
            try
            {
                IntPtr frame = FindMainWindow();
                if (frame == IntPtr.Zero) return;
                uint pid; uint tid = Native.GetWindowThreadProcessId(frame, out pid);
                Native.GUITHREADINFO gi = new Native.GUITHREADINFO(); gi.cbSize = System.Runtime.InteropServices.Marshal.SizeOf(typeof(Native.GUITHREADINFO));
                IntPtr focus = Native.GetGUIThreadInfo(tid, ref gi) && gi.hwndFocus != IntPtr.Zero ? gi.hwndFocus : frame;
                Pump(250);
                PostKey(focus, 0x75);   // F6 Show Document
                Pump(200);
                PostKey(focus, 0x74);   // F5 Actual Size
                Log.Write(tag + "drawing brought into view (F6 then F5 to " + Describe(focus) + ")");
            }
            catch (Exception ex) { Log.Write(tag + "bringing the drawing into view failed: " + ex.Message); }
        }

        static void PostKey(IntPtr h, int vk)
        {
            Native.PostMessage(h, Native.WM_KEYDOWN, new IntPtr(vk), new IntPtr(0x00000001));
            Native.PostMessage(h, Native.WM_KEYUP, new IntPtr(vk), new IntPtr(unchecked((int)0xC0000001)));
        }

        static void Pump(int ms)
        {
            Stopwatch w = Stopwatch.StartNew();
            while (w.ElapsedMilliseconds < ms) { System.Windows.Forms.Application.DoEvents(); System.Threading.Thread.Sleep(15); }
        }

        public override void CloseObject(OleObject o)
        {
            if (o.Obj == null) return;
            bool running = !o.ClosedByServer && o.IsRunning;
            if (running) o.RefreshPreview("before close");
            o.SaveBeforeClose();
            if (running)
            {
                OleObject.CheckResult(o.Obj.Close(Native.OLECLOSE_NOSAVE), "ChemDraw close");
            }
            o.Release();
        }
    }
}
