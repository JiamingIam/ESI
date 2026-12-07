// ESI (Editor Supporting Information) - guard process ("ESI.exe --guard <pid>"). It waits until the main program ends and then
// gives every pinned program window back its caption, owner and position, using the record written by AppDock.
// Round 2 showed why: after a crash, Mnova keeps its window and unsaved work, but the window is left without
// caption or taskbar button. The main program also runs the same repair once at start-up. C# 5.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace ResearchWorkspace
{
    public static class WindowGuard
    {
        public static void StartFor(int pid)
        {
            try
            {
                ProcessStartInfo psi = new ProcessStartInfo(System.Windows.Forms.Application.ExecutablePath, "--guard " + pid);
                psi.UseShellExecute = false; psi.CreateNoWindow = true;
                using (Process.Start(psi)) { }
            }
            catch (Exception ex) { Log.Write("guard: could not start: " + ex.Message); }
        }

        public static int Run(string[] args)
        {
            AppPaths.Init();
            Log.Init("esi-guard");
            int pid;
            if (args.Length < 2 || !int.TryParse(args[1], out pid)) return 2;
            bool created;
            using (Mutex m = new Mutex(true, "ResearchWorkspace.Guard." + pid, out created))   // internal name, kept from before the rename
            {
                if (!created) return 0;
                try { using (Process p = Process.GetProcessById(pid)) p.WaitForExit(); }
                catch (ArgumentException) { }
                Thread.Sleep(800);
                int n = RestoreFromRecord() + RepairOrphans();
                Log.Write("guard: main program (pid " + pid + ") has ended; " + n + " program window(s) restored");
            }
            return 0;
        }

        // Windows recorded by AppDock whose owner (our main window) no longer exists.
        public static int RestoreFromRecord()
        {
            int restored = 0;
            try
            {
                if (!File.Exists(AppPaths.GuardFile)) return 0;
                foreach (string line in File.ReadAllLines(AppPaths.GuardFile))
                {
                    string[] f = line.Split('|');
                    if (f.Length < 10) continue;
                    IntPtr h = new IntPtr(long.Parse(f[0]));
                    uint pid = uint.Parse(f[1]);
                    if (!Native.IsWindow(h)) continue;
                    uint now; Native.GetWindowThreadProcessId(h, out now);
                    if (now != pid) continue;                                   // the handle was reused by another window
                    IntPtr owner = Native.GetWindowLongPtr(h, Native.GWLP_HWNDPARENT);
                    if (owner != IntPtr.Zero && Native.IsWindow(owner)) continue; // still owned by a living window: leave it
                    IntPtr origOwner = new IntPtr(long.Parse(f[4]));
                    Native.SetWindowLongPtr(h, Native.GWLP_HWNDPARENT, Native.IsWindow(origOwner) ? origOwner : IntPtr.Zero);
                    Native.SetWindowLongPtr(h, Native.GWL_STYLE, new IntPtr(long.Parse(f[2])));
                    Native.SetWindowLongPtr(h, Native.GWL_EXSTYLE, new IntPtr(long.Parse(f[3])));
                    Native.SetWindowPos(h, IntPtr.Zero, 0, 0, 0, 0, Native.SWP_NOZORDER | Native.SWP_NOMOVE | Native.SWP_NOSIZE | Native.SWP_FRAMECHANGED);
                    Native.WINDOWPLACEMENT wp = new Native.WINDOWPLACEMENT();
                    wp.length = Marshal.SizeOf(typeof(Native.WINDOWPLACEMENT));
                    Native.GetWindowPlacement(h, ref wp);
                    wp.rcNormalPosition = new RECT(int.Parse(f[6]), int.Parse(f[7]), int.Parse(f[8]), int.Parse(f[9]));
                    int show = int.Parse(f[5]);
                    wp.showCmd = show == Native.SW_MAXIMIZE ? Native.SW_MAXIMIZE : Native.SW_SHOWNORMAL;
                    Native.SetWindowPlacement(h, ref wp);
                    Native.ShowWindow(h, show == Native.SW_MAXIMIZE ? Native.SW_MAXIMIZE : Native.SW_RESTORE);
                    restored++;
                    Log.Write("guard: restored " + AppAdapter.Describe(h));
                }
                File.Delete(AppPaths.GuardFile);
            }
            catch (Exception ex) { Log.Write("guard: record restore failed: " + ex.Message); }
            return restored;
        }

        // Fallback without a record (from the lab's "repair windows"): main frames of the supported programs that
        // have lost their caption, or whose owner window no longer exists.
        public static int RepairOrphans()
        {
            int fixedCount = 0;
            List<AppAdapter> apps = AppAdapter.All;
            Dictionary<uint, AppAdapter> byPid = new Dictionary<uint, AppAdapter>();
            foreach (AppAdapter a in apps) foreach (uint id in a.ProcessIds()) byPid[id] = a;
            if (byPid.Count == 0) return 0;
            Native.EnumWindowsProc cb = delegate(IntPtr h, IntPtr l)
            {
                if (!Native.IsWindowVisible(h)) return true;
                uint pid; Native.GetWindowThreadProcessId(h, out pid);
                if (!byPid.ContainsKey(pid)) return true;
                if ((Native.GetWindowLongPtr(h, Native.GWL_EXSTYLE).ToInt64() & Native.WS_EX_TOOLWINDOW) != 0) return true;
                IntPtr owner = Native.GetWindowLongPtr(h, Native.GWLP_HWNDPARENT);
                bool deadOwner = owner != IntPtr.Zero && !Native.IsWindow(owner);
                uint opid = 0; if (owner != IntPtr.Zero && Native.IsWindow(owner)) Native.GetWindowThreadProcessId(owner, out opid);
                if (owner != IntPtr.Zero && !deadOwner && opid == pid) return true;   // a normal secondary window of the program
                long st = Native.GetWindowLongPtr(h, Native.GWL_STYLE).ToInt64();
                bool noCaption = (st & Native.WS_CAPTION) != Native.WS_CAPTION;
                if ((st & Native.WS_CHILD) != 0) return true;
                RECT r; Native.GetWindowRect(h, out r);
                if (r.Width < 300 || r.Height < 200) return true;                    // not a main frame
                // pinned frames keep WS_SYSMENU when their caption is removed; splash screens and popups never have it
                bool strippedFrame = noCaption && owner == IntPtr.Zero && (st & Native.WS_SYSMENU) != 0;
                if (!(deadOwner || strippedFrame)) return true;
                if (owner != IntPtr.Zero) Native.SetWindowLongPtr(h, Native.GWLP_HWNDPARENT, IntPtr.Zero);
                st |= Native.WS_CAPTION | Native.WS_THICKFRAME | Native.WS_SYSMENU | Native.WS_MINIMIZEBOX | Native.WS_MAXIMIZEBOX;
                Native.SetWindowLongPtr(h, Native.GWL_STYLE, new IntPtr(st));
                Native.SetWindowPos(h, IntPtr.Zero, 0, 0, 0, 0, Native.SWP_NOZORDER | Native.SWP_NOMOVE | Native.SWP_NOSIZE | Native.SWP_FRAMECHANGED);
                Native.ShowWindow(h, Native.SW_MAXIMIZE);
                fixedCount++;
                Log.Write("guard: repaired " + AppAdapter.Describe(h) + " (caption missing=" + noCaption + ", owner gone=" + deadOwner + ")");
                return true;
            };
            Native.EnumWindows(cb, IntPtr.Zero);
            GC.KeepAlive(cb);
            return fixedCount;
        }
    }
}
