using System;
using System.Diagnostics;
using System.IO;
using System.IO.MemoryMappedFiles;
using System.Threading;

namespace ResearchWorkspace
{
    internal sealed class ToolProcess
    {
        internal readonly uint Id, Thread;
        internal readonly long StartedUtcTicks;

        internal ToolProcess(uint id, uint thread, long startedUtcTicks)
        {
            Id = id; Thread = thread; StartedUtcTicks = startedUtcTicks;
        }

        internal Process Open(string expectedName)
        {
            Process process = null;
            try
            {
                process = Process.GetProcessById((int)Id);
                if (!process.HasExited && String.Equals(process.ProcessName, expectedName, StringComparison.OrdinalIgnoreCase) &&
                    process.StartTime.ToUniversalTime().Ticks == StartedUtcTicks) return process;
            }
            catch (ArgumentException) { }
            catch (InvalidOperationException) { }
            catch (System.ComponentModel.Win32Exception) { }
            if (process != null) process.Dispose();
            return null;
        }
    }

    // The hidden launcher reports only the process it actually created. A warm script hand-off
    // never makes an existing, independently opened session belong to ESI.
    internal sealed class ToolLaunchReport : IDisposable
    {
        const string Prefix = @"Local\ESI.ToolLaunch.";
        const int Size = 24, StartupReleased = 16;
        readonly MemoryMappedFile map;
        readonly MemoryMappedViewAccessor view;
        bool released;
        internal string Id { get; private set; }

        internal ToolLaunchReport()
        {
            Id = Guid.NewGuid().ToString("N");
            map = MemoryMappedFile.CreateNew(Prefix + Id, Size);
            try { view = map.CreateViewAccessor(); }
            catch { map.Dispose(); throw; }
        }

        internal ToolProcess Read()
        {
            ulong identity = view.ReadUInt64(0);
            return identity == 0 ? null : new ToolProcess((uint)identity, (uint)(identity >> 32), view.ReadInt64(8));
        }

        internal void ReleaseStartup()
        {
            if (released) return;
            view.Write(StartupReleased, 1);
            released = true;
        }

        internal static void Write(string id, ToolProcess child)
        {
            Guid token;
            if (!Guid.TryParseExact(id, "N", out token)) return;
            try
            {
                using (var map = MemoryMappedFile.OpenExisting(Prefix + token.ToString("N"), MemoryMappedFileRights.ReadWrite))
                using (var view = map.CreateViewAccessor(0, Size, MemoryMappedFileAccess.ReadWrite))
                {
                    view.Write(8, child.StartedUtcTicks);
                    view.Write(0, ((ulong)child.Thread << 32) | child.Id);
                    // The launcher always continues on timeout, including when ESI is closed before it can acknowledge.
                    var watch = Stopwatch.StartNew();
                    while (view.ReadInt32(StartupReleased) == 0 && watch.ElapsedMilliseconds < 750)
                        Thread.Sleep(10);
                }
            }
            catch (FileNotFoundException) { } // ESI has already left the launch scope.
            catch (Exception ex) { Log.Write("tool launch report: " + ex.Message); }
        }

        public void Dispose()
        {
            view.Dispose();
            map.Dispose();
        }
    }
}
