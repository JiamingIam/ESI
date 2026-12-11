// Reference the packaged ESI.exe and run beside it in an isolated test directory.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using ResearchWorkspace;

static class DrawingSyncTest
{
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(System.Drawing.Point point);
    [DllImport("user32.dll")] static extern void mouse_event(uint flags, uint x, uint y, uint data, UIntPtr extra);
    const BindingFlags Private = BindingFlags.Instance | BindingFlags.NonPublic;
    static T Field<T>(MainForm form, string name) { return (T)typeof(MainForm).GetField(name, Private).GetValue(form); }
    static object Call(MainForm form, string method, params object[] args)
    {
        var m = typeof(MainForm).GetMethods(Private).Single(f => f.Name == method && f.GetParameters().Length == args.Length);
        return m.Invoke(form, args);
    }
    static async Task Wait(Func<bool> ready, string what)
    {
        var timer = Stopwatch.StartNew();
        while (!ready()) { if (timer.Elapsed.TotalSeconds > 42) throw new Exception("Timeout: " + what); await Task.Delay(100); }
    }
    static void Check(bool ok, string name) { if (!ok) throw new Exception(name); Console.WriteLine("PASS " + name); }
    static bool DockedOnDisplay(MainForm form, Screen target, AppAdapter app)
    {
        var dock = Field<AppDock>(form, "dock");
        var pin = typeof(AppDock).GetMethod("Find", Private).Invoke(dock, new object[] { app });
        if (pin == null) return false;
        var handle = (IntPtr)pin.GetType().GetField("Hwnd").GetValue(pin);
        RECT frame;
        if (!Native.IsWindowVisible(handle) || !Native.GetWindowRect(handle, out frame)) return false;
        var pane = dock.Area.RectangleToScreen(dock.Area.ClientRectangle);
        return pane.Width > 0 && pane.Height > 0 && Screen.FromHandle(handle).DeviceName == target.DeviceName &&
            Math.Abs(frame.left - pane.Left) + Math.Abs(frame.top - pane.Top) +
            Math.Abs(frame.right - pane.Right) + Math.Abs(frame.bottom - pane.Bottom) <= 2;
    }
    sealed class SaveFocus : IDisposable
    {
        readonly Native.WinEventProc callback;
        readonly IntPtr hook;
        internal int Changes;
        public SaveFocus(IntPtr editor, string process)
        {
            Check(Native.GetForegroundWindow() == editor, "writing window owns the keyboard before save");
            callback = delegate(IntPtr token, uint ev, IntPtr hwnd, int obj, int child, uint thread, uint time) {
                uint pid;
                Native.GetWindowThreadProcessId(hwnd, out pid);
                try
                {
                    using (var p = Process.GetProcessById((int)pid))
                        if (p.ProcessName.Equals(process, StringComparison.OrdinalIgnoreCase))
                        {
                            Changes++;
                            Console.WriteLine("Foreground event " + time + " (" + DateTime.Now.ToString("HH:mm:ss.fff") +
                                ") " + AppAdapter.Describe(hwnd) + ", owner " + Native.GetWindowLongPtr(hwnd, Native.GWLP_HWNDPARENT));
                        }
                }
                catch (ArgumentException) { }
            };
            hook = Native.SetWinEventHook(Native.EVENT_SYSTEM_FOREGROUND, Native.EVENT_SYSTEM_FOREGROUND, IntPtr.Zero, callback, 0, 0, 0);
            if (hook == IntPtr.Zero) throw new Exception("Foreground observer unavailable");
        }
        public void Dispose() { Native.UnhookWinEvent(hook); GC.KeepAlive(callback); }
    }
    static byte[] Entry(ZipArchiveEntry entry)
    {
        using (var input = entry.Open()) using (var bytes = new MemoryStream()) { input.CopyTo(bytes); return bytes.ToArray(); }
    }
    static bool WordMatches(string docx, ObjectInfo figure)
    {
        try
        {
            byte[] ole = File.ReadAllBytes(figure.OlePath), emf = File.ReadAllBytes(Path.Combine(figure.Dir, "preview.emf"));
            using (var file = File.OpenRead(docx)) using (var zip = new ZipArchive(file))
                return zip.Entries.Any(e => e.FullName.StartsWith("word/embeddings/") && Entry(e).SequenceEqual(ole)) &&
                    zip.Entries.Any(e => e.FullName.StartsWith("word/media/") && Entry(e).SequenceEqual(emf));
        }
        catch (IOException) { return false; }
    }
    static void MakeVisio(string path)
    {
        object owned = Activator.CreateInstance(Type.GetTypeFromProgID("Visio.InvisibleApp", true));
        dynamic visio = owned;
        try
        {
            dynamic doc = visio.Documents.Add("");
            doc.Pages[1].DrawRectangle(1, 1, 4, 3).Text = "ESI sync fixture";
            doc.SaveAs(path); doc.Close();
        }
        finally { visio.Quit(); Marshal.FinalReleaseComObject(owned); }
    }
    static void EditOrigin()
    {
        // The object's editing window hosts a separate Origin application. Only touch the
        // graph with our fixture label, even if another Origin session is open.
        object session = Activator.CreateInstance(Type.GetTypeFromProgID("Origin.ApplicationSI", true));
        dynamic app = session;
        try
        {
            string marker = app.LTStr["ESIMarker.text$"];
            Check(marker == "Original_ESI_fixture", "editing the project's own embedded Origin graph");
            Check((bool)app.Execute("ESIMarker.text$ = Edited_ESI_for_Word;"), "changed the Origin graph label");
            Check((string)app.LTStr["ESIMarker.text$"] == "Edited_ESI_for_Word", "Origin confirms the new label");
        }
        finally { Marshal.FinalReleaseComObject(session); }
    }
    static void MakeOrigin(string path)
    {
        dynamic app = Activator.CreateInstance(Type.GetTypeFromProgID("Origin.Application", true));
        try
        {
            Check((bool)app.Execute("newbook; col(A)={1,2,3,4}; col(B)={1,4,9,16}; plotxy iy:=(1,2) plot:=200;"),
                "created a four-point graph in an independent Origin session");
            Check((bool)app.Execute("label -n ESIMarker Original_ESI_fixture;"), "added a known Origin graph label");
            Check((bool)app.Execute("save -i \"" + path + "\";") && File.Exists(path), "saved a native Origin graph page");
        }
        finally { app.Exit(); Marshal.FinalReleaseComObject((object)app); }
    }
    static void CheckWordOrigin(string docx, string root)
    {
        string compound = Path.Combine(root, "Word-embedding.ole"), graph = Path.Combine(root, "Word-embedding.oggu");
        using (var file = File.OpenRead(docx))
        using (var zip = new ZipArchive(file))
        {
            var entry = zip.Entries.Single(e => e.FullName.StartsWith("word/embeddings/"));
            File.WriteAllBytes(compound, Entry(entry));
            Check(zip.Entries.Where(e => e.FullName.EndsWith(".emf", StringComparison.OrdinalIgnoreCase))
                .Any(e => System.Text.Encoding.Unicode.GetString(Entry(e)).Contains("Edited_ESI_for_Word")),
                "Word picture contains the edited Origin label");
        }
        IStorage storage;
        Marshal.ThrowExceptionForHR(Native.StgOpenStorage(compound, null, Native.STGM_SHARE_EXCLUSIVE, IntPtr.Zero, 0, out storage));
        try { File.WriteAllBytes(graph, NativeSync.ReadStream(storage, "Contents")); }
        finally { Marshal.ReleaseComObject(storage); }
        dynamic app = Activator.CreateInstance(Type.GetTypeFromProgID("Origin.Application", true));
        try
        {
            app.LoadPage(graph, 2);
            Check((string)app.LTStr["ESIMarker.text$"] == "Edited_ESI_for_Word", "a fresh Origin session reads the edited label from the Word object");
        }
        finally { app.Exit(); Marshal.FinalReleaseComObject((object)app); }
    }
    [STAThread]
    static int Main(string[] args)
    {
        if (args.Length > 0 && args[0].StartsWith("--")) return Program.Main(args);
        string layout = args.Length > 2 ? args[2] : "single";
        if (args.Length == 0 || args.Length > 3 || !new[] { "Visio", "Origin", "ChemDraw", "Mnova" }.Contains(args[0]) ||
            !new[] { "single", "right", "detach", "dual" }.Contains(layout))
        { Console.Error.WriteLine("DrawingSyncTest Visio|Origin|ChemDraw|Mnova [fixture-path] [single|right|detach|dual]"); return 2; }
        Native.SetProcessDpiAwarenessContext(new IntPtr(-4));
        if (layout == "dual" && Screen.AllScreens.Length < 2)
        {
            Console.Error.WriteLine("NOT RUN: dual-display verification requires two active extended displays.");
            return 2;
        }
        string kind = args[0];
        // Origin.ApplicationSI can attach to another open session. Never use it to drive
        // a user's Origin project. This restriction applies only to the automation test.
        if (kind == "Origin" && AppAdapter.ForKind(kind).IsRunning())
        {
            Console.Error.WriteLine("Origin automation test needs an idle desktop with no existing Origin session.");
            return 2;
        }
        string root = Directory.CreateDirectory(Path.Combine(Path.GetTempPath(), "esi-sync-" + Guid.NewGuid().ToString("N"))).FullName;
        Console.WriteLine("Test project " + root);
        AppPaths.AppDir = AppPaths.Root = Path.GetDirectoryName(typeof(MainForm).Assembly.Location);
        AppPaths.WebDir = Path.Combine(AppPaths.Root, "web", "editor");
        AppPaths.ScriptsDir = Path.Combine(AppPaths.Root, "scripts");
        if (kind == "Mnova")
        {
            var fixtureScripts = Directory.CreateDirectory(Path.Combine(root, "scripts")).FullName;
            File.WriteAllText(Path.Combine(fixtureScripts, "rw_mnova.qs"),
                File.ReadAllText(Path.Combine(AppPaths.ScriptsDir, "rw_mnova.qs")) + Environment.NewLine +
                File.ReadAllText(Path.Combine(AppPaths.Root, "drawing-sync.qs")));
            AppPaths.ScriptsDir = fixtureScripts;
        }
        AppPaths.DataDir = AppPaths.LogDir = AppPaths.MnovaDir = AppPaths.RecoveryDir = root;
        AppPaths.SettingsFile = Path.Combine(root, "settings.json");
        AppPaths.GuardFile = Path.Combine(root, "guard.txt");
        AppPaths.MnovaStateFile = Path.Combine(root, "mnova.txt");
        AppPaths.WebViewDataDir = Path.Combine(root, "WebView2");
        Log.Init("sync"); Settings.Current.Language = "en"; Strings.Apply("en");
        Native.OleInitialize(IntPtr.Zero);
        Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false);
        string document;
        using (var project = RwProject.Create(Path.Combine(root, "Manuscript.md"))) document = project.DocumentPath;
        string source = args.Length > 1 ? args[1] : Path.Combine(root, kind == "Origin" ? "ESIFixture.oggu" : "Drawing.vsdx");
        if (kind == "Visio" && args.Length == 1) MakeVisio(source);
        if (kind == "Origin" && args.Length == 1) MakeOrigin(source);
        int result = 1;
        using (var form = new MainForm(document))
        {
            form.Shown += async delegate
            {
                try
                {
                    await Wait(() => Field<bool>(form, "editorLoaded"), "editor");
                    Screen writer = Screen.FromControl(form), target = null;
                    if (layout == "dual")
                    {
                        target = Screen.AllScreens.First(s => s.DeviceName != writer.DeviceName);
                        Call(form, "SetWorkspaceLayout", "dual", target.DeviceName);
                        Form tools = Field<Form>(form, "toolWindow");
                        Check(tools != null && tools.Visible && Screen.FromControl(tools).DeviceName == target.DeviceName &&
                            Screen.FromControl(form).DeviceName == writer.DeviceName && Field<SplitContainer>(form, "split").Panel1Collapsed,
                            "writing and tool windows occupy separate displays through the normal layout setting");
                        Call(form, "MoveManuscript", target, true);
                        Check(Screen.FromControl(form).DeviceName == target.DeviceName && Screen.FromControl(tools).DeviceName == writer.DeviceName,
                            "swap moves manuscript and tools to each other's display");
                        Call(form, "MoveManuscript", writer, true);
                        var third = Screen.AllScreens.FirstOrDefault(s => s.DeviceName != writer.DeviceName && s.DeviceName != target.DeviceName);
                        if (third != null)
                        {
                            Call(form, "SetWorkspaceLayout", "dual", third.DeviceName);
                            Check(Screen.FromControl(tools).DeviceName == third.DeviceName && Screen.FromControl(form).DeviceName == writer.DeviceName,
                                "tools can use a third display independently");
                            Call(form, "SetWorkspaceLayout", "dual", target.DeviceName);
                        }
                        Check(Screen.FromControl(form).DeviceName == writer.DeviceName && Screen.FromControl(tools).DeviceName == target.DeviceName,
                            "returning from the display swap restores the requested layout");
                        Console.WriteLine("Writer {0} {1} ({2} dpi); tools {3} {4} ({5} dpi)", writer.DeviceName, form.Bounds,
                            Native.GetDpiForWindow(form.Handle), target.DeviceName, tools.Bounds, Native.GetDpiForWindow(tools.Handle));
                    }
                    else if (layout == "detach")
                    {
                        var screen = Screen.AllScreens.FirstOrDefault(s => s.DeviceName != Screen.FromControl(form).DeviceName);
                        if (screen == null) Console.WriteLine("Single physical display: placing the second window on the same screen for this test");
                        Call(form, "SetWorkspaceLayout", "dual", (screen ?? Screen.FromControl(form)).DeviceName);
                        if (screen == null)
                        {
                            var area = Screen.FromControl(form).WorkingArea;
                            form.WindowState = FormWindowState.Normal;
                            form.SetBounds(area.X, area.Y, area.Width / 2, area.Height);
                            Field<Form>(form, "toolWindow").SetBounds(area.X + area.Width / 2, area.Y, area.Width / 2, area.Height);
                        }
                    }
                    var project = Field<RwProject>(form, "project");
                    Call(form, "MakeFigures", new List<string> { source }, "test");
                    Check(project.Objects.Count == 1, "normal file import created one " + kind + " figure");
                    var figure = project.Objects.Values.Single();
                    string word = Path.ChangeExtension(document, ".docx");
                    await Wait(() => WordMatches(word, figure), "initial automatic Word image and embedded object");
                    string before = figure.PreviewSha1, nativeBefore = figure.NativeSha1;
                    Call(form, "OpenObject", figure.Id, figure.PreviewSrc);
                    await Wait(() => Field<OleObject>(form, "active") != null && !Field<bool>(form, "busy"), "native editing");
                    if (layout == "right" && (kind == "ChemDraw" || kind == "Mnova"))
                    {
                        var split = Field<SplitContainer>(form, "split");
                        var objectBeforeSwap = Field<OleObject>(form, "active");
                        Call(form, "SetWorkspaceLayout", "split", "right");
                        await Wait(() => split.Panel1.Left > split.Panel2.Left &&
                            DockedOnDisplay(form, writer, AppAdapter.ForKind(kind)), "active native frame moves to the right pane");
                        Check(Field<OleObject>(form, "active") == objectBeforeSwap, "switching sides keeps the same open native object");
                    }
                    if (layout == "detach" && (kind == "ChemDraw" || kind == "Mnova"))
                    {
                        var tools = Field<Form>(form, "toolWindow");
                        tools.SetBounds(tools.Left + 10, tools.Top + 10, tools.Width - 60, tools.Height - 50);
                        await Wait(() => DockedOnDisplay(form, Screen.FromControl(tools), AppAdapter.ForKind(kind)), "native frame follows the resized tool pane");
                        Console.WriteLine("PASS resized detached native frame matches the tool pane");
                    }
                    if (target != null && (kind == "ChemDraw" || kind == "Mnova"))
                    {
                        await Wait(() => DockedOnDisplay(form, target, AppAdapter.ForKind(kind)), kind + " frame on the tool display");
                        Console.WriteLine("PASS " + kind + " editing frame matches the tool pane on " + target.DeviceName);
                    }
                    var active = Field<OleObject>(form, "active");
                    if (kind == "Visio")
                    {
                        dynamic embedded = active.Obj;
                        dynamic page = embedded.Pages[1];
                        Check((string)page.Shapes[1].Text == "ESI sync fixture", "editing the project's own embedded Visio drawing");
                        page.Shapes[1].Text = "Edited for Word";
                        page.DrawOval(2, 4, 5, 6).Text = "New shape";
                    }
                    else if (kind == "Origin") EditOrigin();
                    else if (kind == "Mnova")
                    {
                        var app = AppAdapter.Get<MnovaAdapter>();
                        string note = "changed ESI test spectrum";
                        string reply = app.RunScript("rwSyncFixture", new[] { AppPaths.MnovaStateFile, figure.ShortId, note }, "edit fixture", 6000, "fixture note ");
                        Check(reply.Contains(note), "changed the native spectrum note");
                    }
                    else if (kind == "ChemDraw")
                    {
                        dynamic embedded = active.Obj;
                        dynamic objects = embedded.Objects;
                        Console.WriteLine("ChemDraw objects: " + objects.Count);
                        dynamic atom = embedded.Atoms[1];
                        atom.ElementNumber = atom.ElementNumber == 35 ? 17 : 35;
                    }
                    var current = Native.GetForegroundWindow();
                    uint pid;
                    Native.GetWindowThreadProcessId(current, out pid);
                    using (var p = Process.GetProcessById((int)pid))
                    {
                        Console.WriteLine("Before returning to writing: " + p.ProcessName);
                        if (p.Id == Process.GetCurrentProcess().Id || p.ProcessName.Equals(AppAdapter.ForKind(kind).ProcessName, StringComparison.OrdinalIgnoreCase))
                        {
                            var method = typeof(Native).GetMethod("TransferForeground", BindingFlags.Static | BindingFlags.NonPublic);
                            method.Invoke(null, new object[] { current, form.Handle });
                        }
                    }
                    form.Activate();
                    if (Native.GetForegroundWindow() != form.Handle || Environment.GetEnvironmentVariable("ESI_TEST_CLICK_WRITER") == "1")
                    {
                        form.TopMost = true;
                        Native.ShowWindow(form.Handle, Native.SW_SHOW);
                        await Task.Delay(160);
                        RECT bounds;
                        Native.GetWindowRect(form.Handle, out bounds);
                        var caption = new System.Drawing.Point((bounds.left + bounds.right) / 2, bounds.top + 16);
                        if (WindowFromPoint(caption) == form.Handle)
                        {
                            var original = Cursor.Position;
                            Cursor.Position = caption;
                            if (WindowFromPoint(caption) == form.Handle)
                            {
                                mouse_event(2, 0, 0, 0, UIntPtr.Zero);
                                mouse_event(4, 0, 0, 0, UIntPtr.Zero);
                                await Task.Delay(100);
                            }
                            Cursor.Position = original;
                        }
                        form.TopMost = false;
                    }
                    Field<EditorHost>(form, "editor").View.Focus(); await Task.Delay(150);
                    using (var focus = new SaveFocus(form.Handle, AppAdapter.ForKind(kind).ProcessName))
                    {
                        Call(form, "FinishWhenFree", "fixture saved", 0);
                        await Wait(() => Field<OleObject>(form, "active") == null, "finish native editing");
                        Check(figure.NativeSha1 != nativeBefore, kind + " editable data changed");
                        Check(figure.PreviewSha1 != before, kind + " manuscript preview changed");
                        var editor = Field<EditorHost>(form, "editor");
                        string preview = "";
                        for (int i = 0; i < 60 && preview != "true"; i++)
                        {
                            await Task.Delay(100);
                            preview = await editor.View.ExecuteScriptAsync("Array.from(document.images).some(i => i.complete && i.naturalWidth && i.src.includes('" + figure.Version + "'))");
                        }
                        Check(preview == "true", "editor displays the current saved figure");
                        await Wait(() => WordMatches(word, figure), "updated Word image and editable object");
                        Check(focus.Changes == 0, kind + " did not take keyboard focus during save and Word synchronization");
                        if (target != null)
                            Check(Native.GetForegroundWindow() == form.Handle && Screen.FromControl(form).DeviceName == writer.DeviceName,
                                "writing window kept the keyboard on its original display");
                    }
                    Check(File.ReadAllText(document).Contains(figure.Id), "saved manuscript and automatic Word copy reference the updated figure");
                    if (kind == "Origin") CheckWordOrigin(word, root);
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
