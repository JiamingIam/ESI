using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace ResearchWorkspace
{
    internal static class ChemDrawAnalysisWorker
    {
        [DllImport("user32", CharSet=CharSet.Unicode, SetLastError=true)]
        static extern IntPtr CreateDesktop(string name, IntPtr device, IntPtr mode, int flags, uint access, IntPtr security);
        [DllImport("user32")] static extern bool SetThreadDesktop(IntPtr desktop);
        [DllImport("user32")] static extern bool CloseDesktop(IntPtr desktop);
        delegate bool WindowCallback(IntPtr window, IntPtr parameter);
        [DllImport("user32")] static extern bool EnumChildWindows(IntPtr parent, WindowCallback callback, IntPtr param);
        [DllImport("user32")] static extern bool EnumThreadWindows(uint threadId, WindowCallback callback, IntPtr param);
        [DllImport("kernel32")] static extern uint GetCurrentThreadId();
        [DllImport("user32", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int capacity);
        [DllImport("user32")] static extern IntPtr GetDlgItem(IntPtr dialog, int id);

        // ChemDraw exposes four properties through COM. The isotope list is available in its Analysis
        // palette. Run our own control on a private desktop so the user's selection, clipboard and focus stay intact.
        [STAThread]
        static int Main(string[] args)
        {
            var result = new Dictionary<string,object>();
            using (var watchdog=new System.Threading.Timer(delegate { Process.GetCurrentProcess().Kill(); },null,35000,Timeout.Infinite))
                return AnalyzeInput(args,result);
        }

        static int AnalyzeInput(string[] args, Dictionary<string,object> result)
        {
            IntPtr desktop = IntPtr.Zero;
            try
            {
                if(args.Length!=1)throw new InvalidDataException();
                string format=args[0];
                if (format != "cdx" && format != "cdxml") throw new InvalidDataException();
                byte[] fragment;
                using (var input = Console.OpenStandardInput())
                using (var buffer = new MemoryStream())
                {
                    byte[] block = new byte[81920];
                    int read;
                    while ((read = input.Read(block, 0, block.Length)) > 0)
                    {
                        if (buffer.Length + read > 32 * 1024 * 1024) throw new InvalidDataException();
                        buffer.Write(block, 0, read);
                    }
                    if (buffer.Length == 0) throw new InvalidDataException();
                    fragment = buffer.ToArray();
                }
                desktop = CreateDesktop("ESI-Analysis-" + Guid.NewGuid().ToString("N"), IntPtr.Zero, IntPtr.Zero, 0, 0x1ff, IntPtr.Zero);
                if (desktop == IntPtr.Zero) throw new IOException("Cannot create the ChemDraw analysis desktop.");
                using(var done=new ManualResetEventSlim())
                {
                    var sta=new Thread((ThreadStart)delegate {
                        try {
                            if (!SetThreadDesktop(desktop)) throw new IOException("Cannot isolate the ChemDraw analysis window.");
                            Analyze(format,fragment,result);
                        }
                        catch(Exception ex){result["error"]=ex.GetBaseException().Message;}
                        finally{done.Set();}
                    });
                    sta.SetApartmentState(ApartmentState.STA);sta.IsBackground=true;sta.Start();done.Wait();
                }
            }
            catch (Exception ex) { result["error"] = ex.Message; }
            finally { if (desktop != IntPtr.Zero) CloseDesktop(desktop); }
            using (var writer = new StreamWriter(Console.OpenStandardOutput(),new UTF8Encoding(false))) writer.WriteLine(new JavaScriptSerializer().Serialize(result));
            return result.ContainsKey("formula") ? 0 : 1;
        }

        sealed class DrawingControl : AxHost
        {
            internal DrawingControl(Type type) : base(type.GUID.ToString()) {}
            internal dynamic Server { get { return GetOcx(); } }
        }

        static void Analyze(string format, byte[] bytes, Dictionary<string,object> result)
        {
            var type = Type.GetTypeFromProgID("ChemDrawControl_x64.ChemDrawCtl") ?? Type.GetTypeFromProgID("ChemDrawControl.ChemDrawCtl");
            if (type == null) throw new IOException("ChemDraw Control is not installed.");
            using (var window = new Form { ShowInTaskbar=false })
            using (var ax = new DrawingControl(type))
            {
                window.Controls.Add(ax); window.Show();
                dynamic control = ax.Server;
                if (format == "cdxml") control.Data["text/xml"] = Encoding.UTF8.GetString(bytes);
                else
                {
                    control.DataEncoded=true;
                    control.Data["chemical/x-cdx"]=Convert.ToBase64String(bytes);
                }
                dynamic objects=control.Objects;
                string formula=Convert.ToString(objects.Formula);
                if (string.IsNullOrWhiteSpace(formula) || objects.Atoms.Count==0) throw new IOException("ChemDraw could not analyze this structure.");
                result["formula"]=formula; result["exact"]=Convert.ToDouble(objects.ExactMass);
                result["weight"]=Convert.ToDouble(objects.MolecularWeight); result["elements"]=Convert.ToString(objects.ElementalAnalysis);
                objects.Select();
                dynamic toggle=null;
                try
                {
                    foreach (dynamic bar in control.Application.MenuBars)
                        foreach (dynamic menu in bar.Menus)
                            foreach (dynamic item in menu.MenuItems)
                                if (item.CommandID==87 && !(bool)item.Checked) { toggle=item; item.Execute(); break; }
                    for (int i=0;i<15;i++)
                    {
                        Application.DoEvents();
                        string peaks=SpectrumText();
                        if (peaks!=null) { result["mz"]=peaks; break; }
                        Thread.Sleep(20);
                    }
                }
                finally { if (toggle!=null && (bool)toggle.Checked) toggle.Execute(); }
            }
        }

        static string SpectrumText()
        {
            string peaks=null;
            EnumThreadWindows(GetCurrentThreadId(),delegate(IntPtr frame,IntPtr ignored) {
                EnumChildWindows(frame,delegate(IntPtr child,IntPtr p) {
                    // Check the labelled m/z control too, since control IDs are local to each palette.
                    var label=new StringBuilder(40);
                    GetWindowText(GetDlgItem(child,5),label,label.Capacity);
                    if (!Regex.IsMatch(label.ToString(),@"m\s*/\s*[ze]",RegexOptions.IgnoreCase)) return true;
                    var value=new StringBuilder(16384);
                    GetWindowText(GetDlgItem(child,13),value,value.Capacity);
                    if (!Regex.IsMatch(value.ToString(),@"\d.*\([\d.,]+\s*%\)")) return true;
                    peaks=value.ToString().Trim();return false;
                },IntPtr.Zero);
                return peaks==null;
            },IntPtr.Zero);
            return peaks;
        }
    }
}
