// ESI (Editor Supporting Information) - paths, settings and logging. C# 5.
using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Web.Script.Serialization;

namespace ResearchWorkspace
{
    // Where things live. Program files (web\, scripts\) sit next to ESI.exe, or one level up in the
    // development layout (bin\ESI.exe). Per-user data goes to %LOCALAPPDATA%\ESI and %APPDATA%\ESI.
    public static class AppPaths
    {
        public static string AppDir, Root, WebDir, ScriptsDir, DataDir, LogDir, WebViewDataDir, MnovaDir, MnovaStateFile, GuardFile, SettingsFile, RecoveryDir;
        // what the first start after the rename took over from the old folders (written to the log by Program)
        public static string MigrationNote = "";
        // the folder name before the rename (Research Workspace, until 2026-11-16)
        const string OldFolder = "ResearchWorkspace";

        public static void Init()
        {
            AppDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
            Root = File.Exists(Path.Combine(AppDir, "web", "editor", "index.html")) ? AppDir : Path.GetFullPath(Path.Combine(AppDir, ".."));
            WebDir = Path.Combine(Root, "web", "editor");
            ScriptsDir = Path.Combine(Root, "scripts");
            string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string roaming = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
#if DEBUG
            // Keep developer smoke-test settings and WebView2 data separate from the installed application.
            string profile = Environment.GetEnvironmentVariable("ESI_DEBUG_PROFILE");
            if (!string.IsNullOrWhiteSpace(profile))
            {
                local = Path.Combine(Path.GetFullPath(profile), "local");
                roaming = Path.Combine(Path.GetFullPath(profile), "roaming");
            }
#endif
            DataDir = Path.Combine(local, "ESI");
            LogDir = Path.Combine(DataDir, "logs");
            WebViewDataDir = Path.Combine(DataDir, "WebView2");
            MnovaDir = Path.Combine(DataDir, "mnova");
            MnovaStateFile = Path.Combine(MnovaDir, "state.txt");
            GuardFile = Path.Combine(DataDir, "pinned-windows.txt");
            RecoveryDir = Path.Combine(DataDir, "recovery");
            SettingsFile = Path.Combine(roaming, "ESI", "settings.json");
            bool firstStart = !Directory.Exists(DataDir) && !File.Exists(SettingsFile);
            foreach (string d in new string[] { DataDir, LogDir, WebViewDataDir, MnovaDir, Path.GetDirectoryName(SettingsFile) })
                try { Directory.CreateDirectory(d); } catch { }
            if (firstStart) TakeOver(Path.Combine(local, OldFolder), Path.Combine(roaming, OldFolder));
        }

        // The first start under the new name takes over the settings (last project, window, language, shortcuts, styles)
        // and the recovery copies of unsaved text from the folders of Research Workspace. The old folders are only read:
        // nothing in them is changed or deleted (the uninstaller asks about them).
        static void TakeOver(string oldLocal, string oldRoaming)
        {
            try
            {
                string oldSettings = Path.Combine(oldRoaming, "settings.json");
                if (File.Exists(oldSettings) && !File.Exists(SettingsFile)) { File.Copy(oldSettings, SettingsFile); MigrationNote += "settings; "; }
            }
            catch (Exception ex) { MigrationNote += "settings not taken over (" + ex.Message + "); "; }
            try
            {
                string oldRecovery = Path.Combine(oldLocal, "recovery");
                if (!Directory.Exists(oldRecovery)) return;
                int n = 0;
                Directory.CreateDirectory(RecoveryDir);
                foreach (string f in Directory.GetFiles(oldRecovery))
                {
                    string to = Path.Combine(RecoveryDir, Path.GetFileName(f));
                    if (File.Exists(to)) continue;
                    File.Copy(f, to);
                    File.SetLastWriteTimeUtc(to, File.GetLastWriteTimeUtc(f));
                    n++;
                }
                if (n > 0) MigrationNote += n + " recovery file(s) copied from " + oldRecovery + "; ";
            }
            catch (Exception ex) { MigrationNote += "recovery files not taken over (" + ex.Message + "); "; }
        }
    }

    public static class Log
    {
        static readonly object gate = new object();
        static string file;
        public static event Action<string> Line;

        public static void Init(string name)
        {
            file = Path.Combine(AppPaths.LogDir, name + "-" + DateTime.Now.ToString("yyyyMMdd") + ".log");
            // keep 30 days of logs
            try
            {
                foreach (string f in Directory.GetFiles(AppPaths.LogDir, "*.log"))
                    if (File.GetLastWriteTime(f) < DateTime.Now.AddDays(-30)) File.Delete(f);
            }
            catch { }
        }

        public static void Write(string s)
        {
            string line = DateTime.Now.ToString("HH:mm:ss.fff") + "  " + s;
            lock (gate)
            {
                try { if (file != null) File.AppendAllText(file, line + "\r\n", Encoding.UTF8); } catch { }
            }
            Action<string> h = Line;
            if (h != null) { try { h(line); } catch { } }
        }

        public static string FilePath { get { return file; } }
    }

    // Small JSON helpers around the built-in serializer.
    public static class Json
    {
        [ThreadStatic] static JavaScriptSerializer serializer;
        static JavaScriptSerializer Serializer
        {
            get { return serializer ?? (serializer = new JavaScriptSerializer { MaxJsonLength = int.MaxValue, RecursionLimit = 64 }); }
        }
        public static string Write(object o) { return Serializer.Serialize(o); }
        public static Dictionary<string, object> Read(string s)
        {
            object o = Serializer.DeserializeObject(s ?? "");
            return o as Dictionary<string, object> ?? new Dictionary<string, object>();
        }
        public static string Str(Dictionary<string, object> d, string k)
        {
            object v; return d != null && d.TryGetValue(k, out v) && v != null ? Convert.ToString(v, System.Globalization.CultureInfo.InvariantCulture) : "";
        }
        public static int Int(Dictionary<string, object> d, string k)
        {
            int n; return int.TryParse(Str(d, k), out n) ? n : 0;
        }
        public static List<Dictionary<string, object>> List(Dictionary<string, object> d, string k)
        {
            List<Dictionary<string, object>> r = new List<Dictionary<string, object>>();
            object v;
            if (d == null || !d.TryGetValue(k, out v) || v == null) return r;
            System.Collections.IEnumerable e = v as System.Collections.IEnumerable;
            if (e == null || v is string) return r;
            foreach (object x in e) { Dictionary<string, object> m = x as Dictionary<string, object>; if (m != null) r.Add(m); }
            return r;
        }
    }

    public class Settings
    {
        public string LastProject = "";
        const int RecentLimit = 10;
        public readonly List<string> RecentDocuments = new List<string>();

        public void RememberDocument(string path)
        {
            ForgetDocument(path);
            RecentDocuments.Insert(0, path);
            if (RecentDocuments.Count > RecentLimit) RecentDocuments.RemoveAt(RecentLimit);
            LastProject = path;
        }

        public void ForgetDocument(string path)
        {
            RecentDocuments.RemoveAll(p => string.Equals(p, path, StringComparison.OrdinalIgnoreCase));
            LastProject = RecentDocuments.Count == 0 ? "" : RecentDocuments[0];
        }
        public string Language = "auto";      // auto | zh | en
        public string WorkspaceLayout = "split", ToolDisplay = "";
        public double SplitRatio = 0.55;      // share of the width given to the tools
        public bool ToolsOnRight, ToolMaximized;
        // Normal tool bounds in ten-thousandths of the monitor work area.
        public System.Drawing.Rectangle ToolPlacement;
        public int WindowX, WindowY, WindowW, WindowH;
        public bool WindowMaximized = true;
        // the document page's settings (D27): keyboard shortcuts, formatting formulas while typing, the styles of new projects
        public Dictionary<string, object> Editor = new Dictionary<string, object>();
        public double ChemDrawPasteWidth
        {
            get
            {
                double width;
                return double.TryParse(Json.Str(Editor, "chemDrawPasteWidth"), System.Globalization.NumberStyles.Float,
                    System.Globalization.CultureInfo.InvariantCulture, out width) && width >= 5 && width <= 100 ? width : 10;
            }
        }

        public static Settings Current = new Settings();

        public static void Load()
        {
            try
            {
                if (!File.Exists(AppPaths.SettingsFile)) return;
                Dictionary<string, object> d = Json.Read(File.ReadAllText(AppPaths.SettingsFile, Encoding.UTF8));
                Settings s = new Settings();
                object storedRecent;
                if (d.TryGetValue("recentDocuments", out storedRecent))
                {
                    var paths = storedRecent as System.Collections.IList;
                    if (paths != null)
                        foreach (object item in paths)
                        {
                            string path = item as string;
                            if (string.IsNullOrWhiteSpace(path) || s.RecentDocuments.Exists(p => string.Equals(p, path, StringComparison.OrdinalIgnoreCase))) continue;
                            s.RecentDocuments.Add(path);
                            if (s.RecentDocuments.Count == RecentLimit) break;
                        }
                    if (s.RecentDocuments.Count > 0) s.LastProject = s.RecentDocuments[0];
                }
                else
                {
                    string last = Json.Str(d, "lastProject");
                    if (!string.IsNullOrWhiteSpace(last)) s.RememberDocument(last);
                }
                string lang = Json.Str(d, "language"); if (lang == "zh" || lang == "en" || lang == "auto") s.Language = lang;
                string layout = Json.Str(d, "workspaceLayout");
                if (layout == "focus" || layout == "dual") s.WorkspaceLayout = layout;
                s.ToolDisplay = Json.Str(d, "toolDisplay");
                s.ToolsOnRight = Json.Str(d, "toolsOnRight") == "True";
                s.ToolMaximized = Json.Str(d, "toolMaximized") == "True";
                s.ToolPlacement = new System.Drawing.Rectangle(Json.Int(d, "toolX"), Json.Int(d, "toolY"), Json.Int(d, "toolW"), Json.Int(d, "toolH"));
                double r; if (double.TryParse(Json.Str(d, "splitRatio"), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out r) && r > 0 && r < 1) s.SplitRatio = r;
                s.WindowX = Json.Int(d, "windowX"); s.WindowY = Json.Int(d, "windowY"); s.WindowW = Json.Int(d, "windowW"); s.WindowH = Json.Int(d, "windowH");
                s.WindowMaximized = Json.Str(d, "windowMaximized") != "False";
                object eo; Dictionary<string, object> ed = d.TryGetValue("editor", out eo) ? eo as Dictionary<string, object> : null;
                if (ed != null) s.Editor = ed;
                Current = s;
            }
            catch (Exception ex) { Log.Write("settings: could not read (" + ex.Message + "); defaults used"); }
        }

        public void Save()
        {
            try
            {
                Dictionary<string, object> d = new Dictionary<string, object>();
                d["lastProject"] = LastProject; d["recentDocuments"] = RecentDocuments; d["language"] = Language;
                d["workspaceLayout"] = WorkspaceLayout; d["toolDisplay"] = ToolDisplay;
                d["toolsOnRight"] = ToolsOnRight.ToString(); d["toolMaximized"] = ToolMaximized.ToString();
                d["toolX"] = ToolPlacement.X; d["toolY"] = ToolPlacement.Y; d["toolW"] = ToolPlacement.Width; d["toolH"] = ToolPlacement.Height;
                d["splitRatio"] = SplitRatio.ToString("0.000", System.Globalization.CultureInfo.InvariantCulture);
                d["windowX"] = WindowX; d["windowY"] = WindowY; d["windowW"] = WindowW; d["windowH"] = WindowH; d["windowMaximized"] = WindowMaximized.ToString();
                if (Editor != null && Editor.Count > 0) d["editor"] = Editor;
                File.WriteAllText(AppPaths.SettingsFile, Json.Write(d), new UTF8Encoding(false));
            }
            catch (Exception ex) { Log.Write("settings: could not save (" + ex.Message + ")"); }
        }
    }
}
