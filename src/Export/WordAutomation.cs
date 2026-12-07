// ESI (Editor Supporting Information) - Word does the last step of an export (decision D25): a hidden Word of our own opens the
// exported .docx, brings the table of contents, the list of figures and the caption numbers up to date, and saves
// it, or writes the PDF. Word windows Jenny has open are not touched: a new Word is started for this and quits after.
// Late bound (no Office libraries needed); every call runs on its own STA thread with a message filter, because a
// Word that is still starting answers "busy" for a moment. C# 5.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Reflection;
using System.Text;
using System.Runtime.InteropServices;
using System.Threading;

namespace ResearchWorkspace
{
    public static class WordAutomation
    {
        public static bool Available
        {
            get { try { return Type.GetTypeFromProgID("Word.Application") != null; } catch { return false; } }
        }

        // Returns null when it worked, otherwise what went wrong. pdf == null: update and save the .docx itself.
        public static string Run(string docx, string pdf, int timeoutMs)
        {
            string error = "Word did not start";
            int pid = 0;
            HashSet<int> before = WordProcesses();
            Thread t = new Thread(delegate() { error = Inside(docx, pdf, before, ref pid); });
            t.SetApartmentState(ApartmentState.STA);
            t.IsBackground = true;
            t.Start();
            // A hidden Word can still show a dialog nobody asked for, and wait on it: "Waiting for printer connection"
            // when the default printer is a network printer that is not reachable (D25 device test). Such dialogs of
            // our own Word are answered with Cancel, as a person would; Word then goes on with its standard layout.
            Stopwatch sw = Stopwatch.StartNew();
            HashSet<IntPtr> seen = new HashSet<IntPtr>();
            while (!t.Join(300))
            {
                int p = Volatile.Read(ref pid);
                if (p != 0) DismissDialogs(p, seen);
                if (sw.ElapsedMilliseconds > timeoutMs) break;
            }
            if (!t.IsAlive) return error;
            // Word hangs (a dialog nobody can see, for example): end only the Word that was started for this export
            Log.Write("export: Word did not finish within " + (timeoutMs / 1000) + " s");
            try
            {
                if (pid != 0) using (Process word = Process.GetProcessById(pid)) word.Kill();
            }
            catch (Exception ex) { Log.Write("export: could not end Word: " + ex.Message); }
            return "timeout";
        }

        static HashSet<int> WordProcesses()
        {
            HashSet<int> r = new HashSet<int>();
            try { foreach (Process p in Process.GetProcessesByName("WINWORD")) r.Add(p.Id); } catch { }
            return r;
        }

        static string Inside(string docx, string pdf, HashSet<int> before, ref int pid)
        {
            IOleMessageFilter old;
            CoRegisterMessageFilter(new RetryFilter(), out old);
            object app = null, doc = null;
            try
            {
                Type type = Type.GetTypeFromProgID("Word.Application");
                if (type == null) return "Word is not installed";
                app = Activator.CreateInstance(type);
                // which Word process is ours: its (hidden) main window gets a caption of its own
                try
                {
                    string tag = "RW-export-" + Guid.NewGuid().ToString("N");
                    Set(app, "Caption", tag);
                    IntPtr main = FindWindow("OpusApp", tag);
                    RecordProcess(main, before, ref pid);
                }
                catch { }
                Set(app, "Visible", false);
                Set(app, "DisplayAlerts", 0);                       // wdAlertsNone
                try { Set(app, "AutomationSecurity", 3); } catch { } // msoAutomationSecurityForceDisable: no macros
                try { Set(app, "ScreenUpdating", false); } catch { }
                object docs = Get(app, "Documents");
                // FileName, ConfirmConversions, ReadOnly, AddToRecentFiles, PasswordDocument, PasswordTemplate, Revert,
                // WritePasswordDocument, WritePasswordTemplate, Format, Encoding, Visible
                doc = Call(docs, "Open", docx, false, false, false, "", "", false, "", "", 0, Type.Missing, false);
                if (pid == 0)
                    try
                    {
                        object win = Get(doc, "ActiveWindow");
                        IntPtr hwnd = new IntPtr(Convert.ToInt64(Get(win, "Hwnd")));
                        RecordProcess(hwnd, before, ref pid);
                    }
                    catch { }
                // caption numbers first, then the lists that show them with their pages, then once more for the pages
                Call(Get(doc, "Fields"), "Update");
                UpdateAll(Get(doc, "TablesOfContents"));
                UpdateAll(Get(doc, "TablesOfFigures"));
                try { Call(doc, "Repaginate"); } catch { }
                UpdateAll(Get(doc, "TablesOfContents"));
                UpdateAll(Get(doc, "TablesOfFigures"));
                if (pdf != null)
                    // OutputFileName, ExportFormat (PDF), OpenAfterExport, OptimizeFor (print), Range (all), From, To,
                    // Item (content), IncludeDocProps, KeepIRM, CreateBookmarks (headings), DocStructureTags, BitmapMissingFonts, UseISO19005_1
                    Call(doc, "ExportAsFixedFormat", pdf, 17, false, 0, 0, 1, 1, 0, true, true, 1, true, true, false);
                else
                    Call(doc, "Save");
                Call(doc, "Close", 0); doc = null;          // wdDoNotSaveChanges
                return null;
            }
            catch (TargetInvocationException ex) { return Message(ex.InnerException ?? ex); }
            catch (Exception ex) { return Message(ex); }
            finally
            {
                if (doc != null) { try { Call(doc, "Close", 0); } catch { } }
                if (app != null)
                {
                    try { Call(app, "Quit", 0); } catch { }
                    try { Marshal.FinalReleaseComObject(app); } catch { }
                }
                IOleMessageFilter ignored;
                CoRegisterMessageFilter(old, out ignored);
            }
        }

        static void RecordProcess(IntPtr window, HashSet<int> before, ref int pid)
        {
            uint owner;
            if (window != IntPtr.Zero && GetWindowThreadProcessId(window, out owner) != 0 &&
                owner != 0 && !before.Contains((int)owner))
                Volatile.Write(ref pid, (int)owner);
        }

        static void DismissDialogs(int pid, HashSet<IntPtr> seen)
        {
            List<IntPtr> found = new List<IntPtr>();
            EnumWindows(delegate(IntPtr h, IntPtr l)
            {
                uint p;
                if (IsWindowVisible(h) && GetWindowThreadProcessId(h, out p) != 0 && p == (uint)pid) found.Add(h);
                return true;
            }, IntPtr.Zero);
            foreach (IntPtr h in found)
            {
                StringBuilder cls = new StringBuilder(256), text = new StringBuilder(512);
                GetClassName(h, cls, cls.Capacity);
                GetWindowText(h, text, text.Capacity);
                if (cls.ToString() == "OpusApp") continue;     // Word's own (hidden) main window
                if (seen.Add(h)) Log.Write("export: Word showed \"" + text + "\" (" + cls + "); answered with Cancel");
                if (cls.ToString() == "#32770") PostMessage(h, 0x0111, new IntPtr(2), IntPtr.Zero);   // WM_COMMAND, IDCANCEL
                else PostMessage(h, 0x0010, IntPtr.Zero, IntPtr.Zero);                                // WM_CLOSE
            }
        }

        static string Message(Exception ex)
        {
            COMException c = ex as COMException;
            return c != null ? ex.Message + " (0x" + c.ErrorCode.ToString("X8") + ")" : ex.Message;
        }

        static void UpdateAll(object list)
        {
            int n = Convert.ToInt32(Get(list, "Count"));
            for (int i = 1; i <= n; i++) Call(Call(list, "Item", i), "Update");
        }

        static object Get(object o, string name, params object[] args) { return o.GetType().InvokeMember(name, BindingFlags.GetProperty, null, o, args); }
        static void Set(object o, string name, object v) { o.GetType().InvokeMember(name, BindingFlags.SetProperty, null, o, new[] { v }); }
        static object Call(object o, string name, params object[] args) { return o.GetType().InvokeMember(name, BindingFlags.InvokeMethod, null, o, args); }

        // "busy, try again" from a Word that is starting up or working: try again for up to a minute
        class RetryFilter : IOleMessageFilter
        {
            public int HandleInComingCall(int dwCallType, IntPtr hTaskCaller, int dwTickCount, IntPtr lpInterfaceInfo) { return 0; }
            public int RetryRejectedCall(IntPtr hTaskCallee, int dwTickCount, int dwRejectType) { return dwRejectType == 2 && dwTickCount < 60000 ? 200 : -1; }
            public int MessagePending(IntPtr hTaskCallee, int dwTickCount, int dwPendingType) { return 2; }
        }

        [ComImport, Guid("00000016-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IOleMessageFilter
        {
            [PreserveSig] int HandleInComingCall(int dwCallType, IntPtr hTaskCaller, int dwTickCount, IntPtr lpInterfaceInfo);
            [PreserveSig] int RetryRejectedCall(IntPtr hTaskCallee, int dwTickCount, int dwRejectType);
            [PreserveSig] int MessagePending(IntPtr hTaskCallee, int dwTickCount, int dwPendingType);
        }
        [DllImport("ole32.dll")] static extern int CoRegisterMessageFilter(IOleMessageFilter newFilter, out IOleMessageFilter oldFilter);
        [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
        delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
        [DllImport("user32.dll")] static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
        [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hWnd);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindow(string lpClassName, string lpWindowName);
        [DllImport("user32.dll")] static extern bool PostMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);
    }
}
