using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Threading;
using System.Windows.Forms;

namespace ResearchWorkspace
{
    // A message-only window lets Explorer's second process hand its argument to the GUI thread.
    internal sealed class ShellOpenWindow : NativeWindow, IDisposable
    {
        static readonly IntPtr MessageOnly = new IntPtr(-3);
        const int CopyDataMessage = 0x004A;
        const int OpenRequest = 0x45534931;
        readonly MainForm form;

        [StructLayout(LayoutKind.Sequential)]
        struct CopyData { public IntPtr Tag; public int Bytes; public IntPtr Text; }
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string className, string caption);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        static extern IntPtr SendMessageTimeout(IntPtr window, int message, IntPtr sender, ref CopyData data,
            uint flags, uint timeout, out IntPtr reply);

        static string Caption()
        {
            using (var user = WindowsIdentity.GetCurrent())
                return "ResearchWorkspace.Open." + user.User.Value;
        }

        internal ShellOpenWindow(MainForm form)
        {
            this.form = form;
            CreateHandle(new CreateParams { Parent = MessageOnly, Caption = Caption() });
        }

        internal static bool Forward(string argument, out string error)
        {
            error = Strings.T("dlg_already_running");
            string path;
            try { path = string.IsNullOrEmpty(argument) ? "" : Path.GetFullPath(argument); }
            catch (Exception ex) { error = ex.Message; return false; }
            string caption = Caption();
            IntPtr target;
            var wait = Stopwatch.StartNew();
            while ((target = FindWindowEx(MessageOnly, IntPtr.Zero, null, caption)) == IntPtr.Zero)
            {
                if (wait.ElapsedMilliseconds >= 5000) return false;
                Thread.Sleep(50);
            }
            uint pid;
            Native.GetWindowThreadProcessId(target, out pid);
            Native.AllowSetForegroundWindow((int)pid);
            var data = new CopyData { Tag = new IntPtr(OpenRequest), Bytes = (path.Length + 1) * 2, Text = Marshal.StringToHGlobalUni(path) };
            try
            {
                IntPtr reply;
                error = Strings.T("dlg_shell_busy");
                return SendMessageTimeout(target, CopyDataMessage, IntPtr.Zero, ref data, 2, 3000, out reply) != IntPtr.Zero && reply == new IntPtr(1);
            }
            finally { Marshal.FreeHGlobal(data.Text); }
        }

        protected override void WndProc(ref Message message)
        {
            if (message.Msg != CopyDataMessage) { base.WndProc(ref message); return; }
            if (message.LParam == IntPtr.Zero) return;
            var data = (CopyData)Marshal.PtrToStructure(message.LParam, typeof(CopyData));
            if (data.Tag != new IntPtr(OpenRequest) || data.Text == IntPtr.Zero ||
                data.Bytes < 2 || data.Bytes > 65536 || data.Bytes % 2 != 0) return;
            string text = Marshal.PtrToStringUni(data.Text, data.Bytes / 2);
            if (text.IndexOf('\0') != text.Length - 1) return;
            string path = text.Substring(0, text.Length - 1);
            if (form.QueueShellOpen(path)) message.Result = new IntPtr(1);
        }

        public void Dispose() { DestroyHandle(); }
    }
}
