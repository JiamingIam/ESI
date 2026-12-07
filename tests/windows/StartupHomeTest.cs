// Run beside the packaged ESI.exe. All settings, WebView data and manuscripts belong to the test.
using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Threading.Tasks;
using System.Windows.Forms;
using ResearchWorkspace;

static class StartupHomeTest
{
    const BindingFlags Private = BindingFlags.Instance | BindingFlags.NonPublic;

    static T Field<T>(MainForm form, string name)
    {
        return (T)typeof(MainForm).GetField(name, Private).GetValue(form);
    }

    static void Check(bool ok, string message)
    {
        if (!ok) throw new Exception(message);
        Console.WriteLine("PASS " + message);
    }

    static async Task WaitFor(Func<Task<bool>> predicate, string message)
    {
        var watch = Stopwatch.StartNew();
        while (watch.Elapsed < TimeSpan.FromSeconds(30))
        {
            if (await predicate()) return;
            await Task.Delay(80);
        }
        throw new Exception("Timed out: " + message);
    }

    static void Shell(MainForm form, string path)
    {
        if (!(bool)typeof(MainForm).GetMethod("QueueShellOpen", Private).Invoke(form, new object[] { path }))
            throw new Exception("Shell request rejected");
    }

    [STAThread]
    static int Main()
    {
        string dir = Directory.CreateDirectory(Path.Combine(Path.GetTempPath(), "esi-home-" + Guid.NewGuid().ToString("N"))).FullName;
        AppPaths.AppDir = AppPaths.Root = Path.GetDirectoryName(typeof(MainForm).Assembly.Location);
        AppPaths.WebDir = Path.Combine(AppPaths.Root, "web", "editor");
        AppPaths.ScriptsDir = Path.Combine(AppPaths.Root, "scripts");
        AppPaths.DataDir = AppPaths.LogDir = AppPaths.MnovaDir = AppPaths.RecoveryDir = dir;
        AppPaths.SettingsFile = Path.Combine(dir, "settings.json");
        AppPaths.GuardFile = Path.Combine(dir, "pinned.txt");
        AppPaths.MnovaStateFile = Path.Combine(dir, "mnova-state.txt");
        AppPaths.WebViewDataDir = Path.Combine(dir, "WebView2");
        Log.Init("home");
        var history = new Settings();
        for (int i = 0; i < 12; i++) history.RememberDocument(Path.Combine(dir, i + ".md"));
        history.RememberDocument(Path.Combine(dir, "5.MD"));
        history.Save();
        Settings.Load();
        Check(Settings.Current.RecentDocuments.Count == 10 && Settings.Current.RecentDocuments[0].EndsWith("5.MD") &&
            !Settings.Current.RecentDocuments.Contains(Path.Combine(dir, "5.md")), "ten recent manuscripts survive reload in order without duplicates");

        string legacyFolder = Directory.CreateDirectory(Path.Combine(dir, "Old project")).FullName;
        string first = Path.Combine(legacyFolder, "SI.md");
        File.WriteAllText(first, "# Original manuscript\n");
        string second = Path.Combine(Directory.CreateDirectory(Path.Combine(dir, "新 项目")).FullName, "SI.md");
        File.WriteAllText(second, "# Second manuscript\n");
        File.WriteAllText(AppPaths.SettingsFile, Json.Write(new System.Collections.Generic.Dictionary<string, object> {
            { "lastProject", legacyFolder }, { "language", "en" } }));
        Settings.Load();
        Strings.Apply(Settings.Current.Language);
        Native.SetProcessDpiAwarenessContext(new IntPtr(-4));
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        int result = 1;
        using (var form = new MainForm(null))
        {
            form.Shown += async delegate
            {
                try
                {
                    var editor = Field<EditorHost>(form, "editor");
                    var split = Field<SplitContainer>(form, "split");
                    Func<Task<bool>> home = async () => !Field<Label>(form, "editorStartup").Visible &&
                        await editor.View.ExecuteScriptAsync("document.querySelector('#project-home').hidden === false") == "true";
                    await WaitFor(home, "home on startup");
                    Check(split.Panel1Collapsed && Field<RwProject>(form, "project") == null &&
                        Directory.GetFileSystemEntries(legacyFolder).Length == 1, "icon launch shows full-width home without opening the legacy project");
                    await editor.View.ExecuteScriptAsync("document.querySelector('[data-command=openRecent]').click()");
                    await WaitFor(() => Task.FromResult(Field<bool>(form, "editorLoaded")), "open legacy recent");
                    Check(!split.Panel1Collapsed && Field<RwProject>(form, "project").DocumentPath == first &&
                        Settings.Current.RecentDocuments.SequenceEqual(new[] { first }), "legacy folder opens its manuscript and becomes one recent entry");
                    var layout = typeof(MainForm).GetMethod("SetWorkspaceLayout", Private);
                    layout.Invoke(form, new object[] { "focus", "" });
                    Check(split.Panel1Collapsed, "writing layout gives the manuscript the full window");
                    layout.Invoke(form, new object[] { "dual", "disconnected-test-display" });
                    Check(!split.Panel1Collapsed, "unavailable tool display falls back to side by side");
                    typeof(MainForm).GetMethod("PlaceWorkspace", Private).Invoke(form, new object[] { Screen.FromControl(form), false });
                    var tools = Field<Form>(form, "toolWindow");
                    Check(tools.Visible && split.Panel1Collapsed && Field<AppDock>(form, "dock").FindForm() == tools,
                        "detached tool host owns the dock and leaves the writing window full width");
                    layout.Invoke(form, new object[] { "split", "" });
                    Check(!tools.Visible && !split.Panel1Collapsed && Field<AppDock>(form, "dock").Parent == split.Panel1,
                        "returning to one screen restores the dock");
                    await editor.View.ExecuteScriptAsync("const v = rw.test.view(); v.dispatch(v.state.tr.insertText('Fresh draft '))");
                    Shell(form, "");
                    await WaitFor(home, "second icon launch");
                    Check(File.ReadAllText(first).Contains("Fresh draft"), "returning home from the icon saves the active draft");
                    Shell(form, second);
                    await WaitFor(() => Task.FromResult(Field<bool>(form, "editorLoaded")), "Explorer open");
                    Check(Field<RwProject>(form, "project").DocumentPath == second, "Explorer opens the requested same-named manuscript");
                    Field<ToolStripMenuItem>(form, "mHome").PerformClick();
                    await WaitFor(home, "File > Home");
                    Settings.Load();
                    Check(Settings.Current.RecentDocuments.SequenceEqual(new[] { second, first }), "most recently opened manuscript appears first on reload");
                    for (int left = 2; left > 0; left--)
                    {
                        int count = left - 1;
                        await editor.View.ExecuteScriptAsync("document.querySelector('[data-command=forgetRecent]').click()");
                        await WaitFor(async () => await editor.View.ExecuteScriptAsync("document.querySelectorAll('[data-command=forgetRecent]').length") == count.ToString(), "remove history entry");
                    }
                    Settings.Load();
                    Check(Settings.Current.RecentDocuments.Count == 0 && File.Exists(first) && File.Exists(second) &&
                        await editor.View.ExecuteScriptAsync("!document.querySelector('#recent-empty').hidden") == "true", "removing entries persists an empty list and preserves the files");
                    result = 0;
                }
                catch (Exception ex) { Console.Error.WriteLine(ex); }
                finally { form.Close(); }
            };
            Application.Run(form);
        }
        return result;
    }
}
