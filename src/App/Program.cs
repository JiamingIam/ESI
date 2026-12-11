// ESI (Editor Supporting Information) - entry point. C# 5, .NET Framework 4.8 (built into Windows 10/11).
//   ESI.exe [project folder | project.json | document.md]   start the program
//   ESI.exe --guard <pid>                                   guard process (started by the program itself)
//   ESI.exe --close-running                                 ask a running copy to close normally (build and installer)
// The program was called "Research Workspace" (RWApp.exe) until 2026-11-16; Jenny renamed it. Internal names that
// nobody sees (the namespace, the "rw-" marks in the Markdown, the project's hidden .rw folder, the single-instance
// mutex) keep the old spelling so that existing projects and a still-running old copy are recognised.
using System;
using System.Diagnostics;
using System.Threading;
using System.Windows.Forms;

namespace ResearchWorkspace
{
    public static class Program
    {
        public const string Version = "0.2.20-dev (M2)";
        // the name (Jenny 2026-11-16: "软件的名称改一下，Editor Supporting Information，用这个名称，简称ESI")
        public const string ProductName = "Editor Supporting Information";
        public const string ShortName = "ESI";
        public const string FullName = "ESI - Editor Supporting Information";
        // process names of this program: the current one and the one before the rename
        public static readonly string[] ProcessNames = { "ESI", "RWApp" };

        [STAThread]
        public static int Main(string[] args)
        {
            if (args.Length >= 2 && args[0] == "--guard") return WindowGuard.Run(args);
            if (args.Length >= 1 && args[0] == "--close-running") return CloseRunning();
            if ((args.Length == 2 || args.Length == 3) && args[0] == "--start-tool")
                return AppAdapter.StartTool(args[1], args.Length == 3 ? args[2] : null);

            AppPaths.Init();
            Log.Init("esi");
            Settings.Load();
            Strings.Apply(Settings.Current.Language);
            bool created;
            // same mutex name as before the rename: the old Research Workspace and ESI never run at the same time
            using (Mutex single = new Mutex(true, "ResearchWorkspace.App." + Environment.UserName, out created))
            {
                if (!created)
                {
                    string error;
                    if (ShellOpenWindow.Forward(args.Length == 0 ? null : args[0], out error)) return 0;
                    MessageBox.Show(error, ShortName);
                    return 1;
                }
                try { Native.SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { }   // per-monitor v2 (also set in ESI.exe.config)
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Native.OleInitialize(IntPtr.Zero);
                Log.Write(FullName + " " + Version + " starting; program folder " + AppPaths.Root + "; user data " + AppPaths.DataDir);
                if (AppPaths.MigrationNote.Length > 0) Log.Write("taken over from Research Workspace (the name before 2026-11-16): " + AppPaths.MigrationNote.Trim());
                Application.ThreadException += delegate(object s, ThreadExceptionEventArgs e) { Log.Write("UNHANDLED (UI): " + e.Exception); };
                AppDomain.CurrentDomain.UnhandledException += delegate(object s, UnhandledExceptionEventArgs e) { Log.Write("UNHANDLED: " + e.ExceptionObject); };

                // windows left behind by a previous crash (if its guard could not run), then our own guard
                int repaired = WindowGuard.RestoreFromRecord() + WindowGuard.RepairOrphans();
                if (repaired > 0) Log.Write("start-up: " + repaired + " program window(s) restored after an earlier unexpected exit");
                WindowGuard.StartFor(Process.GetCurrentProcess().Id);

                string project = args.Length > 0 ? args[0] : null;
                using (var form = new MainForm(string.IsNullOrEmpty(project) ? null : project))
                using (var shellOpen = new ShellOpenWindow(form))
                    Application.Run(form);
            }
            return 0;
        }

        // Used by build.cmd and the installer before they replace the program: asks a running copy (also one from before
        // the rename, RWApp.exe) to close normally, so it saves the document, finishes the figure being edited and gives
        // the program windows back. Another program that happens to be called ESI.exe is left alone.
        static int CloseRunning()
        {
            int me = Process.GetCurrentProcess().Id;
            foreach (string name in ProcessNames)
                foreach (Process p in Process.GetProcessesByName(name))
                {
                    try
                    {
                        if (p.Id == me || p.MainWindowHandle == IntPtr.Zero) continue;   // guard processes have no window; they end by themselves
                        if (name == "ESI")
                        {
                            string product = null;
                            try { product = p.MainModule.FileVersionInfo.ProductName; } catch { }
                            if (product == null || product.IndexOf(ProductName, StringComparison.OrdinalIgnoreCase) < 0) continue;
                        }
                        p.CloseMainWindow();
                        if (!p.WaitForExit(30000)) return 1;
                    }
                    catch { }
                    finally { p.Dispose(); }
                }
            return 0;
        }
    }
}
