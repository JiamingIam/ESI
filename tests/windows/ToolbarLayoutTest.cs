// Run beside a packaged ESI.exe, referencing it and its two managed WebView2 assemblies.
using System;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Threading.Tasks;
using System.Windows.Forms;
using ResearchWorkspace;

static class ToolbarLayoutTest
{
    static T Field<T>(MainForm form, string name)
    {
        return (T)typeof(MainForm).GetField(name, BindingFlags.NonPublic | BindingFlags.Instance).GetValue(form);
    }

    static int GapBelowMenu(MainForm form, Control control)
    {
        var menu = form.MainMenuStrip;
        return control.PointToScreen(Point.Empty).Y - menu.PointToScreen(new Point(0, menu.Height)).Y;
    }

    static async Task CheckTools(MainForm form, EditorHost editor)
    {
        int gap = GapBelowMenu(form, editor.View);
        if (gap != 0) throw new Exception("WebView starts " + gap + " pixels from the menu's bottom");
        string missing = await editor.View.ExecuteScriptAsync(@"(() => {
            const buttons = [...document.querySelectorAll('.rw-tb-row:not([hidden]) button[data-tb]')];
            if (!buttons.some(b => b.dataset.tb === 'bold')) return 'no formatting row';
            return buttons.filter(b => {
                const r = b.getBoundingClientRect();
                return r.left < 0 || r.top < 0 || r.right > document.documentElement.clientWidth ||
                    r.bottom > innerHeight || !b.contains(document.elementFromPoint(r.x + r.width/2, r.y + r.height/2));
            }).map(b => b.dataset.tb).join(',');
        })()");
        if (missing != "\"\"") throw new Exception("Invisible or inaccessible toolbar buttons: " + missing);
        string pos = await editor.View.ExecuteScriptAsync(@"(() => {
            const r = document.querySelector('[data-tb=style]').getBoundingClientRect();
            return {x:r.x+r.width/2, y:r.y+r.height/2};
        })()");
        var point = Json.Read(pos);
        point["button"] = "left";
        point["clickCount"] = 1;
        foreach (var kind in new[] { "mousePressed", "mouseReleased" })
        {
            point["type"] = kind;
            await editor.View.CoreWebView2.CallDevToolsProtocolMethodAsync("Input.dispatchMouseEvent", Json.Write(point));
        }
        if (await editor.View.ExecuteScriptAsync("!!document.querySelector('.rw-style-menu [data-item=h1]')") != "true")
            throw new Exception("The paragraph style menu did not open");
        await editor.View.ExecuteScriptAsync("document.body.dispatchEvent(new MouseEvent('mousedown',{bubbles:true}))");
        Console.WriteLine("PASS " + form.WindowState + " at " + Native.GetDpiForWindow(form.Handle) +
            " DPI, editor width " + editor.View.Width + " physical pixels");
    }

    [STAThread]
    static int Main(string[] args)
    {
        // Exercise the shipping binary with a fresh project and WebView profile owned by this test.
        bool checkSaved = args.Length == 3 && args[1] == "--reopen";
        string dir = checkSaved ? args[2] : Directory.CreateDirectory(Path.Combine(Path.GetTempPath(), "esi-layout-" + Guid.NewGuid().ToString("N"))).FullName;
        AppPaths.AppDir = AppPaths.Root = Path.GetDirectoryName(typeof(MainForm).Assembly.Location);
        AppPaths.WebDir = Path.Combine(AppPaths.Root, "web", "editor");
        AppPaths.ScriptsDir = Path.Combine(AppPaths.Root, "scripts");
        AppPaths.DataDir = AppPaths.LogDir = AppPaths.MnovaDir = AppPaths.RecoveryDir = dir;
        AppPaths.SettingsFile = Path.Combine(dir, "settings.json");
        AppPaths.GuardFile = Path.Combine(dir, "pinned.txt");
        AppPaths.MnovaStateFile = Path.Combine(dir, "mnova-state.txt");
        AppPaths.WebViewDataDir = Path.Combine(dir, "WebView2");
        Log.Init("layout");
        if (checkSaved) Settings.Load();
        Settings.Current.Language = args.Length == 0 ? "en" : args[0];
        Strings.Apply(Settings.Current.Language);
        Native.SetProcessDpiAwarenessContext(new IntPtr(-4));
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        string markdown;
        if (checkSaved) markdown = Settings.Current.LastProject;
        else using (var project = RwProject.Create(Path.Combine(dir, "Layout.md")))
        {
            markdown = Path.Combine(project.Dir, "Second manuscript.md");
            File.WriteAllText(markdown, "# Second manuscript\n\n");
        }
        int result = 1;
        using (var form = new MainForm(markdown))
        {
            form.Shown += async delegate
            {
                try
                {
                    var editor = Field<EditorHost>(form, "editor");
                    var loading = Field<Label>(form, "editorStartup");
                    if (!loading.Visible) throw new Exception("Missing loading indicator at startup");
                    // Check the visible label before the editor hides it, then also measure the live document.
                    int loadingGap = GapBelowMenu(form, loading);
                    for (int i = 0; i < 200 && !Field<bool>(form, "editorLoaded"); i++) await Task.Delay(100);
                    if (loading.Visible || !Field<bool>(form, "editorLoaded")) throw new Exception("Editor did not load");
                    if (checkSaved)
                    {
                        string persisted = await editor.View.ExecuteScriptAsync(@"!!document.querySelector('.rw-tb-row [data-tb=""+number:Scheme""]') &&
                            !document.querySelector('.rw-tb-row [data-tb=bold]') && rw.test.shortcut('number:Scheme') === 'Ctrl+Alt+Shift+7'");
                        if (persisted != "true") throw new Exception("Layout or shortcut did not survive restarting from settings.json");
                        Console.WriteLine("PASS custom layout and shortcut restored from disk in a fresh process");
                        result = 0;
                        return;
                    }
                    if (Json.Str(Json.Read(File.ReadAllText(AppPaths.SettingsFile)), "lastProject") != markdown ||
                        !form.Text.StartsWith("Second manuscript")) throw new Exception("The selected manuscript was not identified and saved for reopening");
                    await CheckTools(form, editor);
                    if (loadingGap != 0) throw new Exception("Loading indicator overlaps the menu or leaves a gap");
                    form.WindowState = FormWindowState.Normal;
                    var split = Field<SplitContainer>(form, "split");
                    split.SplitterDistance = split.Width - split.SplitterWidth - split.Panel2MinSize;
                    await Task.Delay(200);
                    await CheckTools(form, editor);
                    form.WindowState = FormWindowState.Maximized;
                    await Task.Delay(200);
                    await CheckTools(form, editor);
                    string changed = await editor.View.ExecuteScriptAsync(@"(() => {
                        document.querySelector('[data-tb=settings]').click();
                        document.querySelector('[data-tab=custom]').click();
                        document.querySelector('[data-entry=bold] button:last-child').click();
                        const select = document.querySelector('.rw-custom > select');
                        select.value = '+number:Scheme'; select.dispatchEvent(new Event('change'));
                        document.querySelector('[data-tab=keys]').click();
                        document.querySelector('[data-cmd=""number:Scheme""] .rw-keys-key').click();
                        window.dispatchEvent(new KeyboardEvent('keydown',{code:'Digit7',key:'7',ctrlKey:true,altKey:true,shiftKey:true,bubbles:true}));
                        document.querySelector('.rw-set-close').click();
                        return !!document.querySelector('.rw-tb-row [data-tb=""+number:Scheme""]');
                    })()");
                    if (changed != "true") throw new Exception("Toolbar failed to apply a custom action");
                    for (int i = 0; i < 50 && !File.ReadAllText(AppPaths.SettingsFile).Contains("Ctrl+Alt+Shift+7"); i++) await Task.Delay(100);
                    result = 0;
                }
                catch (Exception ex) { Console.Error.WriteLine(ex.Message); }
                finally { form.Close(); }
            };
            Application.Run(form);
        }
        if (result == 0 && !checkSaved)
        {
            var launch = new System.Diagnostics.ProcessStartInfo(Application.ExecutablePath,
                Settings.Current.Language + " --reopen \"" + dir + "\"") { UseShellExecute = false };
            using (var reopened = System.Diagnostics.Process.Start(launch))
            {
                reopened.WaitForExit();
                result = reopened.ExitCode;
            }
        }
        return result;
    }
}
