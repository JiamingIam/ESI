// Protect the ESI foreground while an owned tool starts or finishes a native edit.
using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.IO.MemoryMappedFiles;
using System.Runtime.InteropServices;
using System.Text;

namespace ResearchWorkspace
{
    internal sealed class ToolActivation : IDisposable
    {
        internal const string LibraryName = "ESI.ToolFocus.dll";
        const int ScopeSize = 40;
        const uint ScopeDurationMs = 30000;
        const uint EventObjectShow = 0x8002;
        static readonly uint EditorPid = (uint)Process.GetCurrentProcess().Id;

        [DllImport("kernel32.dll", EntryPoint = "LoadLibraryW", CharSet = CharSet.Unicode, SetLastError = true)]
        static extern IntPtr LoadLibrary(string path);
        [DllImport("kernel32.dll", CharSet = CharSet.Ansi, ExactSpelling = true, SetLastError = true)]
        static extern IntPtr GetProcAddress(IntPtr module, string name);
        [DllImport("kernel32.dll")]
        static extern bool FreeLibrary(IntPtr module);
        [DllImport("user32.dll", EntryPoint = "SetWindowsHookExW", SetLastError = true)]
        static extern IntPtr SetWindowsHookEx(int kind, IntPtr callback, IntPtr module, uint threadId);
        [DllImport("user32.dll")]
        static extern bool UnhookWindowsHookEx(IntPtr hook);

        readonly IntPtr editor;
        readonly uint lastInput;
        readonly uint expires;
        readonly AppAdapter app;
        MemoryMappedFile scope;
        MemoryMappedViewAccessor scopeView;
        IntPtr module, callback, activationHook, splashHook;
        Native.WinEventProc splashCallback;
        bool triedLaunchHook;

        ToolActivation(AppAdapter app, IntPtr editor, uint lastInput)
        {
            this.app = app;
            this.editor = editor;
            this.lastInput = lastInput;
            expires = unchecked((uint)Environment.TickCount + ScopeDurationMs);
        }

        internal static ToolActivation ForEditor(AppAdapter app, IntPtr editor)
        {
            if (editor == IntPtr.Zero || Native.GetForegroundWindow() != editor ||
                !File.Exists(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, LibraryName))) return null;
            uint? input = Native.LastInputTime();
            return input.HasValue ? new ToolActivation(app, editor, input.Value) : null;
        }

        internal static ToolActivation ForPinnedWindow(AppAdapter app, IntPtr editor, IntPtr frame, uint expectedPid)
        {
            uint pid;
            uint thread = Native.GetWindowThreadProcessId(frame, out pid);
            if (thread == 0 || pid != expectedPid) return null;
            ToolActivation guard = ForEditor(app, editor);
            if (guard == null) return null;
            try
            {
                guard.Prepare(pid, thread, frame);
                if (!guard.Install(thread)) throw new Win32Exception(Marshal.GetLastWin32Error());
                return guard;
            }
            catch (Exception ex) { guard.Dispose(); Log.Write(app.Kind + " save guard: " + ex.Message); return null; }
        }

        internal void AttachLaunchedThread()
        {
            if (activationHook != IntPtr.Zero) return;
            ToolProcess child = app.LaunchedTool;
            if (child == null) return;
            try
            {
                if (!triedLaunchHook)
                {
                    triedLaunchHook = true;
                    Prepare(child.Id, child.Thread, IntPtr.Zero);
                    splashCallback = OnSplashShown;
                    splashHook = Native.SetWinEventHook(EventObjectShow, EventObjectShow, IntPtr.Zero, splashCallback,
                        child.Id, child.Thread, Native.WINEVENT_OUTOFCONTEXT);
                }
                if (callback == IntPtr.Zero) return;
                if (Install(child.Thread)) Log.Write(app.Kind + ": guarding startup thread " + child.Thread);
                else
                {
                    // A spawned thread can exist before it has a Windows GUI message queue.
                    int error = Marshal.GetLastWin32Error();
                    if (error != 87 && error != 1444) throw new Win32Exception(error);
                }
            }
            catch (Exception ex) { callback = IntPtr.Zero; Log.Write(app.Kind + " launch guard: " + ex.Message); }
        }

        void Prepare(uint pid, uint thread, IntPtr frame)
        {
            if (thread == 0) throw new ArgumentException("The tool's window thread is unavailable.", "thread");
            scope = MemoryMappedFile.CreateNew(@"Local\ESI.ToolActivation." + thread, ScopeSize);
            scopeView = scope.CreateViewAccessor();
            // Wire layout shared with native/tool-focus.c. Publish the editor handle last.
            scopeView.Write(8, frame.ToInt64());
            scopeView.Write(16, EditorPid);
            scopeView.Write(20, pid);
            scopeView.Write(24, lastInput);
            scopeView.Write(28, expires);
            scopeView.Write(32, app is ChemDrawAdapter ? 1u : 0u);
            scopeView.Write(0, editor.ToInt64());
            module = LoadLibrary(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, LibraryName));
            if (module == IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error());
            callback = GetProcAddress(module, "ToolActivationProc");
            if (callback == IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error());
        }

        bool Install(uint thread)
        {
            const int whCbt = 5;
            activationHook = SetWindowsHookEx(whCbt, callback, module, thread);
            return activationHook != IntPtr.Zero;
        }

        void OnSplashShown(IntPtr hook, uint kind, IntPtr window, int objectId, int childId, uint thread, uint time)
        {
            if (objectId == 0 && childId == 0 && Native.GetForegroundWindow() == editor &&
                Native.LastInputTime() == lastInput) HideSplash(app, window);
        }

        internal static void HideSplash(AppAdapter app, IntPtr window)
        {
            const long flags = Native.WS_EX_TOOLWINDOW | Native.WS_EX_LAYERED | Native.WS_EX_TOPMOST;
            long extra = Native.GetWindowLongPtr(window, Native.GWL_EXSTYLE).ToInt64();
            if ((extra & flags) != flags ||
                (Native.GetWindowLongPtr(window, Native.GWL_STYLE).ToInt64() & (Native.WS_CAPTION | Native.WS_SYSMENU | Native.WS_CHILD)) != 0)
                return;
            var className = new StringBuilder(80);
            Native.GetClassName(window, className, className.Capacity);
            bool splash = className.ToString().EndsWith("QWindowIcon", StringComparison.Ordinal);
            if (app is ChemDrawAdapter)
            {
                var title = new StringBuilder(2);
                splash = className.ToString().StartsWith("ATL:", StringComparison.Ordinal) &&
                    Native.GetWindowLongPtr(window, Native.GWLP_HWNDPARENT) == IntPtr.Zero &&
                    Native.GetWindowText(window, title, title.Capacity) == 0;
            }
            if (splash)
                Native.SetWindowPos(window, IntPtr.Zero, 0, 0, 0, 0, Native.SWP_HIDEWINDOW |
                    Native.SWP_NOACTIVATE | Native.SWP_NOZORDER | Native.SWP_NOMOVE | Native.SWP_NOSIZE | Native.SWP_ASYNCWINDOWPOS);
        }

        public void Dispose()
        {
            if (splashHook != IntPtr.Zero) { Native.UnhookWinEvent(splashHook); splashHook = IntPtr.Zero; }
            if (scopeView != null) scopeView.Write(0, 0L);
            if (activationHook != IntPtr.Zero) { UnhookWindowsHookEx(activationHook); activationHook = IntPtr.Zero; }
            if (module != IntPtr.Zero) { FreeLibrary(module); module = IntPtr.Zero; }
            if (scopeView != null) { scopeView.Dispose(); scopeView = null; }
            if (scope != null) { scope.Dispose(); scope = null; }
        }
    }
}
