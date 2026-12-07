// ESI (Editor Supporting Information) - Mnova adapter. Mnova does not send change notifications while editing and asks "save
// changes?" on the standard close, so (verified in rounds 4-6):
//   live preview  = remove the object's picture cache and ask the running Mnova for a picture every ~1.2 s
//   closing       = Mnova saves itself (script) -> take the final picture -> script closes the document
// Scripts run through Mnova's documented command line: MestReNova.exe "<rw_mnova.qs>" -sf function,"arg",...
// C# 5.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

namespace ResearchWorkspace
{
    public class MnovaAdapter : AppAdapter
    {
        public override string Kind { get { return "Mnova"; } }
        public override string ProcessName { get { return "MestReNova"; } }
        public override Guid Clsid { get { return Native.CLSID_Mnova; } }
        public override bool PollsLivePreview { get { return true; } }
        protected override bool IsMainFrameClass(string cls) { return cls.IndexOf("QWindowIcon", StringComparison.Ordinal) >= 0; }
        internal override bool CanWakeHeadless { get { return true; } }
        string startupFlags;
        string StartupFlags
        {
            get
            {
                if (startupFlags == null)
                {
                    try { startupFlags = FileVersionInfo.GetVersionInfo(ExePath).ProductMajorPart >= 15 ? " --no-activate" : ""; }
                    catch (Exception) { startupFlags = ""; }
                }
                return startupFlags;
            }
        }

        protected override void StartDockProcess(string launchReport)
        {
            AppPaths.Init();
            Log.Init("dock-mnova");
            string request = Guid.NewGuid().ToString("N"), marker = "dockWindow:" + request;
            // Run the preparation inside the initial process so there is no startup delay or second instance to hand off.
            string reply = RunScriptCore("rwDockWindow", new[] { State, request }, "prepare the docked window",
                15000, marker, launchReport: launchReport);
            if (reply.IndexOf(marker + " ok", StringComparison.Ordinal) < 0)
                throw new IOException("Mnova did not prepare a window for docking.");
        }

        static string Script { get { return Path.Combine(AppPaths.ScriptsDir, "rw_mnova.qs"); } }
        static string State { get { return AppPaths.MnovaStateFile; } }
        static string Q(string s) { return "\"" + (s ?? "").Replace("\"", "'") + "\""; }

        // A modal dialog in Mnova disables its main window; opening documents then hangs (round 4), so check first.
        public override bool HasModalDialog()
        {
            try
            {
                foreach (Process p in Process.GetProcessesByName(ProcessName))
                {
                    IntPtr h = p.MainWindowHandle;
                    p.Dispose();
                    if (h != IntPtr.Zero && Native.IsWindowVisible(h) && !Native.IsWindowEnabled(h)) return true;
                }
            }
            catch { }
            return false;
        }

        // Runs one function of scripts\rw_mnova.qs inside Mnova and waits for its report line in the state file.
        // Keeps processing window messages while waiting: Mnova's own save calls back into this program
        // (IOleClientSite.SaveObject), and a thread that only slept would deadlock with it (round 4).
        public string RunScript(string function, string[] args, string what, int timeoutMs, string marker)
        {
            if (!Installed) { Log.Write("Mnova script " + function + ": Mnova not installed"); return ""; }
            using (var foreground = new EditorForeground(this)) return RunScriptCore(function, args, what, timeoutMs, marker, foreground);
        }

        string RunScriptCore(string function, string[] args, string what, int timeoutMs, string marker,
            EditorForeground foreground = null, string launchReport = null)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(State));
            long startLen = File.Exists(State) ? new FileInfo(State).Length : 0;
            StringBuilder call = new StringBuilder(function);
            foreach (string a in args) call.Append(',').Append(Q(a));
            Stopwatch sw = Stopwatch.StartNew();
            try
            {
                string arguments = Q(Script) + StartupFlags + " -sf " + call;
                if (IsRunning()) Native.StartWithoutActivation(ExePath, arguments, Native.SW_HIDE);
                else StartOwnedProcess(arguments, launchReport != null ? Native.SW_HIDE : Native.SW_SHOWNOACTIVATE, launchReport);
            }
            catch (Exception ex) { Log.Write("Mnova script " + function + ": could not start: " + ex.Message); return ""; }
            string added = "";
            while (sw.ElapsedMilliseconds < timeoutMs)
            {
                Application.DoEvents();
                if (foreground != null) foreground.RestoreCurrent();
                Thread.Sleep(40);
                added = ReadNewLines(startLen);
                if (added.Contains(marker) || added.Contains("error ")) break;
            }
            Log.Write("Mnova script (" + what + "): " + (added.Length > 0 ? added.Trim().Replace("\n", " | ") : "no report") + " after " + sw.ElapsedMilliseconds + " ms");
            return added;
        }

        // Same, without waiting (result only logged).
        public void RunScriptLater(string function, string[] args, string what, string marker, Action<string> done)
        {
            if (!Installed) return;
            IntPtr before = Native.GetForegroundWindow();
            uint? input = Native.LastInputTime();
            Directory.CreateDirectory(Path.GetDirectoryName(State));
            long startLen = File.Exists(State) ? new FileInfo(State).Length : 0;
            StringBuilder call = new StringBuilder(function);
            foreach (string a in args) call.Append(',').Append(Q(a));
            try
            {
                using (new EditorForeground(this))
                {
                    string arguments = Q(Script) + StartupFlags + " -sf " + call;
                    if (IsRunning()) Native.StartWithoutActivation(ExePath, arguments, Native.SW_HIDE);
                    else StartOwnedProcess(arguments, Native.SW_SHOWNOACTIVATE);
                }
            }
            catch (Exception ex) { Log.Write("Mnova script " + function + ": could not start: " + ex.Message); return; }
            Stopwatch sw = Stopwatch.StartNew();
            System.Windows.Forms.Timer t = new System.Windows.Forms.Timer();
            t.Interval = 300;
            t.Tick += delegate
            {
                string added = ReadNewLines(startLen);
                if (added.Contains(marker) || added.Contains("error ") || sw.ElapsedMilliseconds > 60000)
                {
                    t.Stop(); t.Dispose();
                    Log.Write("Mnova script (" + what + "): " + (added.Length > 0 ? added.Trim().Replace("\n", " | ") : "no report") + " after " + sw.ElapsedMilliseconds + " ms");
                    EditorForeground.Restore(before, input, this);
                    if (done != null) done(added);
                }
            };
            t.Start();
        }

        static string ReadNewLines(long startLen)
        {
            try
            {
                if (!File.Exists(State)) return "";
                using (FileStream fs = new FileStream(State, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                {
                    if (fs.Length <= startLen) return "";
                    fs.Seek(startLen, SeekOrigin.Begin);
                    byte[] b = new byte[fs.Length - startLen];
                    int n = fs.Read(b, 0, b.Length);
                    return Encoding.UTF8.GetString(b, 0, n);
                }
            }
            catch { return ""; }
        }

        public override void AfterOpen(OleObject o)
        {
            // A figure can still be edited if this Mnova installation exposes no page zoom control.
            // Send the request once while opening so later manual zoom survives every pane resize.
            const int timeout = 2000;
            string request = Guid.NewGuid().ToString("N");
            string deadline = (DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + timeout).ToString(System.Globalization.CultureInfo.InvariantCulture);
            try
            {
                RunScript("rwFitActivePage", new[] { Uri.EscapeDataString(o.AppDocumentName), State, request, deadline },
                    "fit the embedded page", timeout, "fitPage:" + request);
            }
            catch (Exception ex) { Log.Write("Mnova page fit unavailable: " + ex.Message); }
        }

        public override void CloseObject(OleObject o)
        {
            if (o.Obj == null) return;
            if (!o.ClosedByServer && o.IsRunning)
            {
                string request = Guid.NewGuid().ToString("N");
                string saveMarker = "saveDoc:" + request;
                string reply = RunScript("rwSaveDoc", new string[] { o.AppDocumentName, State, request },
                    "save " + o.Info.Caption + " inside Mnova", 15000, saveMarker);
                string uuid = ResultDocument(reply, saveMarker);
                if (uuid == null) throw new IOException("Mnova did not confirm the save of this embedded document.");
                string how; byte[] fresh = o.LiveServerPicture(out how);
                if (fresh != null) o.ApplyPreview(fresh, "final picture, " + how, 0);
                o.SaveBeforeClose();
                string closeMarker = "closeDoc:" + request;
                reply = RunScript("rwCloseDoc", new string[] { uuid, State, request },
                    "close " + o.Info.Caption + " in Mnova", 10000, closeMarker);
                if (ResultDocument(reply, closeMarker) != uuid && !o.ClosedByServer)
                    throw new IOException("Mnova did not confirm the close of the saved document.");
            }
            else o.SaveBeforeClose();
            o.Release();
        }

        static string ResultDocument(string reply, string marker)
        {
            Match match = Regex.Match(reply ?? "", "^" + Regex.Escape(marker) + @" ok (\S+)\r?$", RegexOptions.Multiline);
            Guid uuid;
            return match.Success && Guid.TryParse(match.Groups[1].Value, out uuid) ? match.Groups[1].Value : null;
        }

        // Decision C: a copy with several pages stays one object; the document shows page 1 with an "N pages" label.
        // M2: also note which data files its spectra came from (the raw data is then kept in the project).
        public override void AfterPaste(ObjectInfo info)
        {
            if (!File.Exists(info.NativePath)) return;
            MnovaFileInfo d = Describe(info.NativePath, info.Caption);
            if (!d.Ok) return;
            if (d.Pages > 0) info.PageCount = d.Pages;
            info.DataFound.AddRange(d.DataFiles);
            info.Save();
        }

        // Pages, data files and the first spectrum of a .mnova file (read by Mnova into a standalone document that
        // is never shown).
        public MnovaFileInfo Describe(string mnovaPath, string label)
        {
            string r = RunScript("rwDescribeFile", new string[] { mnovaPath, label, State }, "describe " + label, 30000, "describe " + label);
            return MnovaFileInfo.Parse(r, "describe " + label);
        }

        // M2 (decision D21): raw data dropped on the document. Mnova imports the copy in the project into a
        // standalone document (with the user's usual import and processing settings), saves it as outPath and
        // destroys it. Nothing appears in Mnova and its open documents are not touched. Waits while Mnova starts.
        public MnovaFileInfo MakeFigureFile(string dataPath, string outPath, string label)
        {
            string r = RunScript("rwMakeFigure", new string[] { dataPath, outPath, label, State }, "make " + label + " from " + Path.GetFileName(dataPath), 180000, "made " + label);
            MnovaFileInfo f = MnovaFileInfo.Parse(r, "made " + label);
            if (f.Ok && !Regex.IsMatch(f.Line, @"import=true\b")) { f.Ok = false; f.Error = "Mnova could not import the data"; }
            if (f.Ok && !Regex.IsMatch(f.Line, @"save=0\b")) { f.Ok = false; f.Error = "Mnova could not save the figure"; }
            return f;
        }

        // Imported raw data goes into the ESI work document (a new page), never into a figure being edited.
        public void OpenInWorkDocument(string dataPath)
        {
            RunScriptLater("rwImport", new string[] { dataPath, State, "same" }, "open " + Path.GetFileName(dataPath) + " in the work document", "result ", null);
        }

        // Round 8: data dropped straight onto Mnova never reaches us. List the data files used by Mnova's documents
        // that live outside the project.
        public List<string> FindExternalData(string projectDataDir)
        {
            List<string> found = new List<string>();
            string r = RunScript("rwFindExternalData", new string[] { projectDataDir, State }, "look for data outside the project", 15000, "rescan") ?? "";
            int i = r.IndexOf("||");
            if (i < 0) return found;
            foreach (string part in r.Substring(i).Split(new string[] { "||" }, StringSplitOptions.RemoveEmptyEntries))
            {
                int a = part.IndexOf("=>");
                if (a < 0) continue;
                string src = part.Substring(a + 2).Trim();
                int nl = src.IndexOfAny(new char[] { '\r', '\n' });
                if (nl >= 0) src = src.Substring(0, nl).Trim();
                found.Add(src.Replace('/', '\\'));
            }
            return found;
        }

        // The dataset (file or experiment folder) to copy for a data file reported by Mnova.
        public static string DatasetPathFor(string src)
        {
            if (string.IsNullOrEmpty(src)) return null;
            src = src.Replace('/', '\\');
            try
            {
                if (Directory.Exists(src)) return src;
                if (!File.Exists(src)) return null;
            }
            catch { return null; }
            string name = Path.GetFileName(src).ToLowerInvariant();
            if (name == "fid" || name == "ser" || name.EndsWith(".jdf")) return src;
            DirectoryInfo d = new DirectoryInfo(Path.GetDirectoryName(src));
            while (d != null) { if (File.Exists(Path.Combine(d.FullName, "acqus")) || File.Exists(Path.Combine(d.FullName, "procpar"))) return d.FullName; d = d.Parent; }
            return src;
        }
    }

    // One report line of rw_mnova.qs ("describe ..." / "made ..."): pages, data files, the first spectrum.
    public class MnovaFileInfo
    {
        public bool Ok;
        public string Error = "", Line = "";
        public int Pages, Items;
        public readonly List<string> DataFiles = new List<string>();
        public string Nucleus = "", Solvent = "", Experiment = "", Title = "";

        public static MnovaFileInfo Parse(string added, string marker)
        {
            MnovaFileInfo f = new MnovaFileInfo();
            string line = null;
            foreach (string l in (added ?? "").Split('\n'))
                if (l.StartsWith(marker + ":", StringComparison.Ordinal) || l.StartsWith(marker + " error", StringComparison.Ordinal)) line = l.Trim();
            if (line == null) { f.Error = string.IsNullOrEmpty(added) ? "Mnova did not answer" : added.Trim(); return f; }
            f.Line = line;
            string head = line.Substring(marker.Length);
            if (head.StartsWith(" error", StringComparison.Ordinal)) { f.Error = head.Substring(6).Trim(); return f; }
            f.Ok = true;
            Match m = Regex.Match(line, @"\bpages=(\d+)"); if (m.Success) f.Pages = int.Parse(m.Groups[1].Value);
            m = Regex.Match(line, @"\bitems=(\d+)"); if (m.Success) f.Items = int.Parse(m.Groups[1].Value);
            string[] parts = line.Split(new string[] { " || " }, StringSplitOptions.None);
            for (int i = 1; i < parts.Length; i++)
            {
                int eq = parts[i].IndexOf('=');
                if (eq < 0) continue;
                string k = parts[i].Substring(0, eq), v = parts[i].Substring(eq + 1).Trim();
                if (k == "data" && v.Length > 0) f.DataFiles.Add(v.Replace('/', '\\'));
                else if (k == "nucleus") f.Nucleus = v;
                else if (k == "solvent") f.Solvent = v;
                else if (k == "exp") f.Experiment = v;
                else if (k == "title") f.Title = v;
            }
            return f;
        }
    }
}
