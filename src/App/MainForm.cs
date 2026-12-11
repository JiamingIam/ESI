// ESI (Editor Supporting Information) - main window: real Mnova / ChemDraw on the left (AppDock), the Markdown document on the
// right (EditorHost). Coordinates projects, figure objects (paste, open, live preview, finish, duplicate),
// raw data import and the editor page's messages. C# 5.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using ComTypes = System.Runtime.InteropServices.ComTypes;

namespace ResearchWorkspace
{
    public partial class MainForm : Form, IObjectHost
    {
        readonly SplitContainer split;
        readonly AppDock dock;
        readonly EditorHost editor;
        readonly Label editorStartup;
        readonly MenuStrip menu;
        readonly ToolStripMenuItem mHome;
        readonly ToolStripMenuItem mArchive = new ToolStripMenuItem();
        readonly ToolStripMenuItem mFile, mNew, mNewOutline, mOpen, mImport, mRescue, mExportWord, mExportPdf, mImportWord, mPageSetup, mShowFolder, mRevealWord, mExit, mView, mLang, mLangAuto, mLangZh, mLangEn, mSettings, mHelp, mAbout, mLogs;
#if DEBUG
        readonly ToolStripMenuItem mDevTools, mCrash;
#endif
        readonly ToolStripLabel titleLabel, saveLabel;
        readonly StatusStrip statusStrip;
        readonly ToolStripStatusLabel statusLabel;
        readonly ToolStripStatusLabel wordCopyLabel;
        readonly Timer liveTimer;
        readonly Timer wordCopyTimer;

        RwProject project;
        OleObject active;
        AppAdapter activeApp;
        bool finishingObject;
        string pendingProject;
        bool shellOpenQueued;
        string editorSaved;          // the editor's Markdown that is known to be in the file
        int docGen;                  // generation of the text in the editor (stale "changed" messages are ignored)
        bool editorLoaded, pageReady, busy, closing;
        bool archiveVisible;
        bool closeWhenIdle, closeReady;
        bool leavingProject, wordCopyPending;
        Task wordCopyJob;
        System.Threading.CancellationTokenSource wordCopyCancel;
        string wordCopyError;
        string pendingWordView;
        int pendingWordViewGeneration;
        // the project's folder disappeared (moved, renamed or deleted while open; Jenny 2026-11-16): the text is kept in a
        // copy under the program's own data until the folder is back
        bool folderMissing, unsavedOnDisk;
        string recoveryFile, recoveredText;
        Timer folderTimer;

        public MainForm(string projectPath)
        {
            pendingProject = projectPath;
            SuspendLayout();
            Text = Program.FullName;
            Font = Theme.Ui(9f);
            AutoScaleDimensions = new SizeF(96F, 96F);   // sizes below are written for 96 dpi; Windows Forms scales them (per monitor)
            AutoScaleMode = AutoScaleMode.Dpi;
            StartPosition = FormStartPosition.Manual;
            Rectangle wa = Screen.PrimaryScreen.WorkingArea;
            Settings st = Settings.Current;
            Rectangle vs = SystemInformation.VirtualScreen;
            bool sane = st.WindowW > 400 && st.WindowH > 300 && st.WindowW <= vs.Width && st.WindowH <= vs.Height;
            Rectangle want = sane ? new Rectangle(st.WindowX, st.WindowY, st.WindowW, st.WindowH) : new Rectangle(wa.Left + wa.Width / 20, wa.Top + wa.Height / 20, wa.Width * 9 / 10, wa.Height * 9 / 10);
            bool visible = false;
            foreach (Screen s in Screen.AllScreens) if (s.WorkingArea.IntersectsWith(want)) visible = true;
            Bounds = visible ? want : new Rectangle(wa.Left + wa.Width / 20, wa.Top + wa.Height / 20, wa.Width * 9 / 10, wa.Height * 9 / 10);
            if (st.WindowMaximized) WindowState = FormWindowState.Maximized;
            // the ESI icon with all its sizes (sharp in the taskbar at 175 %); the exe's own icon if that is not there
            try
            {
                using (Stream ico = typeof(MainForm).Assembly.GetManifestResourceStream("ESI.esi.ico"))
                    Icon = ico != null ? new Icon(ico) : Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            }
            catch { }

            dock = new AppDock(this) { RightToLeft = RightToLeft.No };
            dock.DoneClicked += delegate { FinishWhenFree("done button", 0); };
            dock.DockedAppsChanged += ApplySplit;
            dock.ArchiveRequested += delegate { ShowArchiveTool(null); };
            dock.ArchiveHidden += delegate { if (archiveHost != null) archiveHost.View.Visible = false; };
            editor = new EditorHost();
            editor.Message += OnEditorMessage;
            editor.Failed += OnEditorFailed;
            editor.PasteHook = ClipboardPasteHook;

            // right side: menu + editor
            menu = new MenuStrip { Dock = DockStyle.Top, GripStyle = ToolStripGripStyle.Hidden, Padding = new Padding(6, 5, 8, 5), Renderer = Theme.Renderer, BackColor = Theme.Surface, Font = Theme.Ui(9.5f) };
            mFile = new ToolStripMenuItem();
            mHome = new ToolStripMenuItem(); mHome.Click += async delegate { await ReturnHomeAsync(); };
            mNew = new ToolStripMenuItem(); mNew.ShortcutKeys = Keys.Control | Keys.N; mNew.Click += delegate { NewProject(); };
            mNewOutline = new ToolStripMenuItem(); mNewOutline.Click += delegate { NewProject(true); };
            mOpen = new ToolStripMenuItem(); mOpen.ShortcutKeys = Keys.Control | Keys.O; mOpen.Click += delegate { OpenProjectDialog(); };
            mImport = new ToolStripMenuItem(); mImport.Click += delegate { InsertDataDialog(); };
            mRescue = new ToolStripMenuItem(); mRescue.Click += delegate { RescueExternalData(); };
            mExportWord = new ToolStripMenuItem(); mExportWord.Click += delegate { RequestExport("docx"); };
            mExportPdf = new ToolStripMenuItem(); mExportPdf.Click += delegate { RequestExport("pdf"); };
            // a Word file exported from here and edited by others comes back into the document (D26)
            mImportWord = new ToolStripMenuItem(); mImportWord.Click += delegate { if (editorLoaded) editor.Post(EditorHost.Msg("flush")); BeginInvoke((Action)ImportWordDialog); };
            // paper, orientation and margins (D26): the panel in the document
            mPageSetup = new ToolStripMenuItem(); mPageSetup.Click += delegate { if (editorLoaded) editor.Post(EditorHost.Msg("openPageSetup")); };
            mShowFolder = new ToolStripMenuItem(); mShowFolder.Click += delegate { if (project != null) Process.Start("explorer.exe", "\"" + project.Dir + "\""); };
            mRevealWord = new ToolStripMenuItem { Enabled = false }; mRevealWord.Click += delegate { RevealWordCopy(); };
            mExit = new ToolStripMenuItem(); mExit.Click += delegate { Close(); };
            mFile.DropDownItems.AddRange(new ToolStripItem[] { mHome, mNew, mNewOutline, mOpen, new ToolStripSeparator(), mImport, mRescue, new ToolStripSeparator(), mExportWord, mExportPdf, mImportWord, mPageSetup, new ToolStripSeparator(), mRevealWord, mShowFolder, new ToolStripSeparator(), mExit });
            mView = new ToolStripMenuItem();
            mLang = new ToolStripMenuItem();
            mLangAuto = new ToolStripMenuItem(); mLangAuto.Click += delegate { SetLanguage("auto"); };
            mLangZh = new ToolStripMenuItem(); mLangZh.Click += delegate { SetLanguage("zh"); };
            mLangEn = new ToolStripMenuItem(); mLangEn.Click += delegate { SetLanguage("en"); };
            mLang.DropDownItems.AddRange(new ToolStripItem[] { mLangAuto, mLangZh, mLangEn });
            // styles, keyboard shortcuts and chemical formulas (D27): the settings dialog in the document
            mSettings = new ToolStripMenuItem(); mSettings.Click += delegate { if (pageReady) { Dictionary<string, object> sm = EditorHost.Msg("openSettings"); editor.Post(sm); } };
            mArchive.Click += delegate { ShowArchiveTool(null); };
            mView.DropDownItems.AddRange(new ToolStripItem[] { layoutMenu, mArchive, mSettings, mLang });
            layoutMenu.DropDownOpening += delegate { PopulateLayouts(); };
#if DEBUG
            mDevTools = new ToolStripMenuItem(); mDevTools.Click += delegate { editor.OpenDevTools(); };
            // development build only: end abruptly, to check that the guard gives the program windows back
            mCrash = new ToolStripMenuItem(); mCrash.Click += delegate { Log.Write("CRASH TEST: ending abruptly without any clean-up"); Environment.FailFast("ESI crash test"); };
            mView.DropDownItems.AddRange(new ToolStripItem[] { new ToolStripSeparator(), mDevTools, mCrash });
#endif
            mHelp = new ToolStripMenuItem();
            mAbout = new ToolStripMenuItem(); mAbout.Click += delegate { Box(Strings.F("dlg_about", Program.Version), Program.ShortName); };
            mLogs = new ToolStripMenuItem(); mLogs.Click += delegate { Process.Start("explorer.exe", "\"" + AppPaths.LogDir + "\""); };
            mHelp.DropDownItems.AddRange(new ToolStripItem[] { mAbout, mLogs });
            titleLabel = new ToolStripLabel { Font = Theme.UiBold(10.5f), ForeColor = Theme.Text, Margin = new Padding(18, 0, 0, 0) };
            saveLabel = new ToolStripLabel { Alignment = ToolStripItemAlignment.Right, ForeColor = Theme.Subtle, Font = Theme.Ui(9f) };
            menu.Items.AddRange(new ToolStripItem[] { mFile, mView, mHelp, titleLabel, saveLabel });
            // roomier menus (D24): wider top items, taller entries
            foreach (ToolStripMenuItem top in new[] { mFile, mView, mHelp })
            {
                top.Padding = new Padding(9, 2, 9, 2);
                top.DropDown.Padding = new Padding(2, 4, 2, 4);
                foreach (ToolStripItem it in top.DropDownItems) if (it is ToolStripMenuItem) it.Padding = new Padding(4, 4, 8, 4);
                foreach (ToolStripItem it in mLang.DropDownItems) it.Padding = new Padding(4, 4, 8, 4);
            }
            MainMenuStrip = menu;

            split = new SplitContainer { Dock = DockStyle.Fill, SplitterWidth = Math.Max(6, (int)Native.GetDpiForSystem() * 6 / 96), BackColor = Color.FromArgb(214, 218, 225) };
            split.Panel1.RightToLeft = split.Panel2.RightToLeft = RightToLeft.No;
            split.RightToLeft = Settings.Current.ToolsOnRight ? RightToLeft.Yes : RightToLeft.No;
            split.Panel1.Controls.Add(dock);
            Panel right = new Panel { Dock = DockStyle.Fill, BackColor = Color.White, RightToLeft = RightToLeft.No };
            editorStartup = new Label
            {
                Dock = DockStyle.Fill, BackColor = Color.White, ForeColor = Theme.Subtle,
                Text = Strings.T("status_loading_editor"), TextAlign = ContentAlignment.MiddleCenter
            };
            // WinForms docks in reverse child order: reserve the menu height first,
            // then fill the remaining space with the editor and its loading overlay.
            right.Controls.Add(editorStartup);
            right.Controls.Add(editor.View);
            right.Controls.Add(menu);
            split.Panel2.Controls.Add(right);
            split.Panel1Collapsed = string.IsNullOrEmpty(projectPath);
            // Only a drag by the user changes the stored proportion: the splitter also moves while the window is laid
            // out, scaled for DPI or maximized (first test stored 0.76 that way). SplitterMoving fires only for drags.
            split.SplitterMoving += delegate { userMovingSplit = true; };
            split.SplitterMoved += delegate
            {
                if (userMovingSplit && split.Width > 0) Settings.Current.SplitRatio = (double)split.SplitterDistance / split.Width;
                userMovingSplit = false;
                dock.Reposition(false);
            };

            statusStrip = new StatusStrip { Renderer = Theme.Renderer, BackColor = Theme.Muted, SizingGrip = false, Font = Theme.Ui(9f), Padding = new Padding(8, 2, 8, 2) };
            statusLabel = new ToolStripStatusLabel { Spring = true, TextAlign = ContentAlignment.MiddleLeft, ForeColor = Color.FromArgb(75, 85, 99) };
            wordCopyLabel = new ToolStripStatusLabel { Visible = false, ForeColor = statusLabel.ForeColor };
            wordCopyLabel.LinkColor = Theme.Accent;
            wordCopyLabel.Click += delegate { RevealWordCopy(); };
            statusStrip.ShowItemToolTips = true;
            statusStrip.Items.AddRange(new ToolStripItem[] { statusLabel, wordCopyLabel });
            Controls.Add(split);
            Controls.Add(statusStrip);

            liveTimer = new Timer { Interval = 1200 };
            liveTimer.Tick += delegate { LiveTick(); };
            wordCopyTimer = new Timer();
            wordCopyTimer.Tick += delegate { WordCopyTick(); };

            Load += delegate { editor.Start(AppPaths.WebDir, Strings.Lang); };
            Shown += delegate { ApplySplit(); };
            Shown += delegate { ApplyWorkspaceLayout(); };
            Move += delegate {
                if (Visible && !arrangingWorkspace && !closing && WindowState != FormWindowState.Minimized && workspaceDisplay != Screen.FromControl(this).DeviceName) ApplyWorkspaceLayout();
            };
            Move += delegate { if (WindowState == FormWindowState.Normal) lastNormalBounds = Bounds; dock.Reposition(false); };
            Resize += delegate
            {
                if (WindowState == FormWindowState.Normal) lastNormalBounds = Bounds;
                if (WindowState != FormWindowState.Minimized) ApplySplit();
                dock.Reposition(false);
            };
            ApplyTexts();
            SetStatus(Strings.T("status_loading_editor"));
            ResumeLayout(false);
            PerformLayout();
        }

        // The left/right proportion is kept when the window is resized or maximized.
        bool userMovingSplit, applyingSplit;
        Rectangle lastNormalBounds;
        void ApplySplit()
        {
            if (applyingSplit || closing || split == null || !IsHandleCreated || WindowState == FormWindowState.Minimized) return;
            applyingSplit = true;
            try
            {
                int dpi = (int)Native.GetDpiForWindow(Handle);
                if (dpi == 0) dpi = 96;
                // Mnova's ribbon and document view require more room than the compact ESI toolbar.
                int left = (dock.HasDockedMnova ? 260 : 130) * dpi / 96;
                int right = 200 * dpi / 96;
                int minimumWidth = left + right + split.SplitterWidth;
                Size minimum = SizeFromClientSize(new Size(split.Panel1Collapsed ? right : minimumWidth, 285 * dpi / 96));
                if (MinimumSize != minimum) MinimumSize = minimum;
                if (split.Panel1Collapsed || split.Width < minimumWidth) return;
                if (split.Panel1MinSize > left) split.Panel1MinSize = left;
                if (split.Panel2MinSize > right) split.Panel2MinSize = right;
                if (split.Panel1MinSize != left) split.Panel1MinSize = left;
                if (split.Panel2MinSize != right) split.Panel2MinSize = right;
                int want = Math.Max(left, Math.Min(split.Width - split.SplitterWidth - right, (int)(split.Width * Settings.Current.SplitRatio)));
                if (want != split.SplitterDistance) split.SplitterDistance = want;
            }
            finally { applyingSplit = false; }
        }

        void ApplyTexts()
        {
            mFile.Text = Strings.T("menu_file"); mNew.Text = Strings.T("menu_new"); mOpen.Text = Strings.T("menu_open");
            mNewOutline.Text = Strings.T("menu_new_outline"); mRevealWord.Text = Strings.T("menu_reveal_word");
            if (wordCopyLabel.IsLink) wordCopyLabel.Text = Strings.T("status_word_current");
            else if (wordCopyLabel.Visible) wordCopyLabel.Text = Strings.T(wordCopyError == null ? "status_word_waiting" : "status_word_retry");
            mImport.Text = Strings.T("menu_import"); mRescue.Text = Strings.T("menu_rescue"); mShowFolder.Text = Strings.T("menu_show_folder"); mExit.Text = Strings.T("menu_exit");
            mExportWord.Text = Strings.T("menu_export_word"); mExportPdf.Text = Strings.T("menu_export_pdf"); mPageSetup.Text = Strings.T("menu_page_setup"); mImportWord.Text = Strings.T("menu_import_word");
            mView.Text = Strings.T("menu_view"); mLang.Text = Strings.T("menu_language");
            mLangAuto.Text = Strings.T("lang_auto"); mLangZh.Text = Strings.T("lang_zh"); mLangEn.Text = Strings.T("lang_en");
            mLangAuto.Checked = Settings.Current.Language == "auto"; mLangZh.Checked = Settings.Current.Language == "zh"; mLangEn.Checked = Settings.Current.Language == "en";
            mSettings.Text = Strings.T("menu_settings");
            mArchive.Text = Strings.Lang == "zh" ? "化合物结构目录" : "Compound archive";
            mArchive.Enabled = project != null;
#if DEBUG
            mDevTools.Text = Strings.T("menu_devtools"); mCrash.Text = Strings.T("menu_crash");
#endif
            mSettings.Enabled = project != null;
            mHelp.Text = Strings.T("menu_help"); mAbout.Text = Strings.T("menu_about"); mLogs.Text = Strings.T("menu_logs");
            bool hasProject = project != null;
            mHome.Text = Strings.T("menu_home"); mHome.Enabled = hasProject;
            layoutMenu.Text = Strings.T("menu_workspace_layout"); layoutMenu.Enabled = hasProject;
            if (layoutMenu.DropDownItems.Count == 0) layoutMenu.DropDownItems.Add("…");
            if (toolWindow != null) toolWindow.Text = Strings.T("workspace_tools");
            mImport.Enabled = hasProject; mRescue.Enabled = hasProject; mShowFolder.Enabled = hasProject;
            mExportWord.Enabled = hasProject; mExportPdf.Enabled = hasProject; mPageSetup.Enabled = hasProject; mImportWord.Enabled = hasProject;
            titleLabel.Text = hasProject ? project.Title : "";
            Text = hasProject ? project.Title + " - " + Program.ShortName : Program.FullName;
            dock.ApplyTexts();
        }

        void SetStatus(string s) { statusLabel.Text = s; Log.Write("status: " + s); }

        // ESI's own message boxes belong to this window, like the program windows pinned on the left, and could come up
        // under them (seen once on Jenny's computer: the "folder is gone" box half under ChemDraw, while ChemDraw was in
        // front). Right after a box appears it is put on top of the other windows; it stays an ordinary box of ours.
        DialogResult Box(string text, string caption, MessageBoxButtons buttons = MessageBoxButtons.OK,
            MessageBoxIcon icon = MessageBoxIcon.None, MessageBoxDefaultButton def = MessageBoxDefaultButton.Button1)
        {
            Timer up = new Timer { Interval = 50 };
            int tries = 0;
            up.Tick += delegate
            {
                IntPtr box = OwnDialogBox();
                if (box != IntPtr.Zero)
                    Native.SetWindowPos(box, Native.HWND_TOP, 0, 0, 0, 0, Native.SWP_NOMOVE | Native.SWP_NOSIZE | Native.SWP_NOACTIVATE);
                if (box != IntPtr.Zero || ++tries >= 40) up.Stop();
            };
            up.Start();
            try { return MessageBox.Show(this, text, caption, buttons, icon, def); }
            finally { up.Stop(); up.Dispose(); }
        }

        // the visible dialog box (window class #32770) of this thread that belongs to this window
        IntPtr OwnDialogBox()
        {
            IntPtr found = IntPtr.Zero, me = Handle;
            Native.EnumThreadWindows(Native.GetCurrentThreadId(), delegate(IntPtr h, IntPtr l)
            {
                StringBuilder cls = new StringBuilder(32);
                Native.GetClassName(h, cls, cls.Capacity);
                if (cls.ToString() == "#32770" && Native.IsWindowVisible(h) && Native.GetWindowLongPtr(h, Native.GWLP_HWNDPARENT) == me)
                { found = h; return false; }
                return true;
            }, IntPtr.Zero);
            return found;
        }

        // ---------------- IObjectHost ----------------
        public string ContainerName { get { return NativeSync.HostApp; } }
        public IntPtr HostWindow { get { return dock.Area.Handle; } }
        public RECT HostRect() { return new RECT(0, 0, dock.Area.ClientSize.Width, dock.Area.ClientSize.Height); }
        public void RunOnUi(Action a) { if (IsHandleCreated && !IsDisposed) BeginInvoke(a); }

        public void OnServerWindowShown(OleObject o)
        {
            if (o != active || activeApp == null || activeApp is DrawingAdapter) return;
            if (!dock.IsPinned(activeApp)) dock.ShowApp(activeApp, false, false);
        }

        // The program closed the object by itself (for example the user closed its document in Mnova).
        public void OnServerClosed(OleObject o)
        {
            if (o != active || finishingObject) return;
            FinishWhenFree("closed in the program", 0);
        }

        public void OnPreviewChanged(OleObject o)
        {
            Dictionary<string, object> m = EditorHost.Msg("preview");
            m["id"] = o.Info.Id; m["src"] = o.Info.PreviewSrc; m["v"] = o.Info.Version; m["pages"] = o.Info.PageCount; m["kind"] = o.Info.Kind;
            m["gen"] = docGen; m["file"] = o.Info.NativeLink;
            editor.Post(m);
            if (archiveReady && archiveGeneration==docGen) archiveHost.Post(m);
        }

        void PostObjectState(string id, string state)
        {
            Dictionary<string, object> m = EditorHost.Msg("objectState");
            m["id"] = id; m["state"] = state;
            editor.Post(m);
        }

        // ---------------- projects ----------------
        internal bool QueueShellOpen(string path)
        {
            if (shellOpenQueued || closing || closeWhenIdle || IsDisposed || !IsHandleCreated ||
                busy || leavingProject || resolvingDocumentConflict || !Native.IsWindowEnabled(Handle)) return false;
            shellOpenQueued = true;
            BeginInvoke((Action)delegate { OpenShellRequest(path); });
            return true;
        }

        async void OpenShellRequest(string path)
        {
            try
            {
                // A dialog or save can start between receiving the shell message and processing the posted callback.
                while (!IsDisposed && !closing && !closeWhenIdle &&
                    (busy || leavingProject || resolvingDocumentConflict || !Native.IsWindowEnabled(Handle))) await Task.Delay(100);
                if (IsDisposed || closing || closeWhenIdle) return;
                if (WindowState == FormWindowState.Minimized) Native.ShowWindow(Handle, Native.SW_RESTORE);
                Activate();
                if (path.Length == 0) { await ReturnHomeAsync(); return; }
                if (project != null && string.Equals(project.DocumentPath, path, StringComparison.OrdinalIgnoreCase)) return;
                if (!(Directory.Exists(path) || (File.Exists(path) &&
                    (path.EndsWith(".md", StringComparison.OrdinalIgnoreCase) || string.Equals(Path.GetFileName(path), "project.json", StringComparison.OrdinalIgnoreCase)))))
                {
                    Box(Strings.F("dlg_open_failed", path), Program.ShortName);
                    return;
                }
                if (!pageReady) pendingProject = path;
                else OpenProject(path);
            }
            finally { shellOpenQueued = false; }
        }

        void NewProject(bool withOutline = false)
        {
            if (busy || leavingProject || closing) { SetStatus(Strings.T("status_busy")); return; }
            using (SaveFileDialog d = new SaveFileDialog())
            {
                d.Title = Strings.T(withOutline ? "dlg_outline_title" : "dlg_new_title"); d.Filter = Strings.T("dlg_new_filter"); d.OverwritePrompt = false;
                d.InitialDirectory = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
                d.FileName = Strings.Lang == "en" ? "My project" : "我的项目";
                if (d.ShowDialog(this) != DialogResult.OK) return;
                try
                {
                    string dir;
                    using (RwProject p = RwProject.Create(d.FileName, DefaultStyles(), withOutline)) dir = p.Dir;
                    OpenProject(dir);
                }
                catch (Exception ex) { Box(Strings.F("dlg_open_failed", ex.Message), Program.ShortName); }
            }
        }

        async Task ReturnHomeAsync()
        {
            if (busy || leavingProject || resolvingDocumentConflict || closing) return;
            pendingProject = null;
            if (project == null) return;
            try
            {
                if (!await CloseProjectAsync()) return;
                ShowWelcome();
                ApplyTexts();
            }
            catch (Exception ex) { Log.Write("project: return home failed: " + ex); SetStatus(ex.Message); }
        }

        // the text styles chosen as the default for new projects (D27), from the settings
        static Dictionary<string, object> DefaultStyles()
        {
            object o;
            return Settings.Current.Editor != null && Settings.Current.Editor.TryGetValue("defaultStyles", out o) ? o as Dictionary<string, object> : null;
        }

        void OpenProjectDialog()
        {
            if (busy || leavingProject || closing) { SetStatus(Strings.T("status_busy")); return; }
            using (OpenFileDialog d = new OpenFileDialog())
            {
                d.Title = Strings.T("dlg_open_title"); d.Filter = Strings.T("dlg_open_filter");
                if (project != null) d.InitialDirectory = Path.GetDirectoryName(project.Dir);
                if (d.ShowDialog(this) != DialogResult.OK) return;
                OpenProject(d.FileName);
            }
        }

        async void OpenProject(string path)
        {
            if (closing || leavingProject) return;
            try { if (!await CloseProjectAsync()) return; }
            catch (Exception ex) { Log.Write("project: close failed: " + ex); SetStatus(ex.Message); return; }
            folderMissing = false; unsavedOnDisk = false; recoveryFile = null; recoveredText = null; editorSaved = null;
            string markdown;
            try
            {
                project = RwProject.Open(path);
                markdown = project.ReadDocumentForEditor(out unsavedOnDisk);
            }
            catch (Exception ex)
            {
                Log.Write("project: open failed: " + ex);
                if (project != null) project.Dispose();
                project = null;
                Box(Strings.F("dlg_open_failed", ex.Message), Program.ShortName);
                ShowWelcome();
                ApplyTexts();
                return;
            }
            Log.Write("project: opened " + project.Dir + " (document " + project.DocumentName + ", " + project.Objects.Count + " object(s))");
            StartFolderCheck();
            ApplyWorkspaceLayout();
            ApplySplit();
            editor.SetDocumentFolder(project.Dir);
            LoadDocumentIntoEditor(markdown);
            project.ExternalChange += OnExternalChange;
            project.StartWatching(this);
            if (markdown != null)
            {
                Settings.Current.ForgetDocument(path);
                Settings.Current.RememberDocument(project.DocumentPath);
                Settings.Current.Save();
            }
            ApplyTexts();
            SetStatus(Strings.F("status_opened", project.Dir));
            BeginInvoke(new Action(SyncExternalEdits));
        }

        void LoadDocumentIntoEditor(string markdown)
        {
            archiveVisible = false;
            if (!pageReady) return;   // the page asks again when it is ready
            if (markdown == null)
            {
                ShowWelcome();
                SetStatus(Strings.T("status_document_read_unavailable"));
                return;
            }
            docGen++;
            ResetArchiveTool();
            ResetWordCopy();
            editorLoaded = false; editorSaved = null;
            Dictionary<string, object> m = EditorHost.Msg("load");
            m["markdown"] = markdown; m["docBase"] = "https://" + EditorHost.DocHost + "/"; m["objects"] = project.EditorMeta();
            m["lang"] = Strings.Lang; m["readOnly"] = false; m["gen"] = docGen;
            m["names"] = project.V2;   // file names follow captions (D22) and can be set by hand (D23)
            m["orientation"] = project.Orientation;   // page orientation (D24)
            m["page"] = project.Page.ToMessage();     // paper and margins (D26)
            m["userName"] = UserName();               // who writes comments and replies (D26)
            m["styles"] = project.Styles;             // the project's text styles (D27); null: the defaults
            m["editorSettings"] = Settings.Current.Editor;   // shortcuts, formulas while typing, styles of new projects (D27)
            editor.Post(m);
        }

        void ShowWelcome()
        {
            if (!pageReady) return;
            docGen++;
            ResetArchiveTool();
            ResetWordCopy();
            editorLoaded = false;
            Dictionary<string, object> m = EditorHost.Msg("load");
            m["welcome"] = project == null;
            if (project == null)
            {
                ApplyWorkspaceLayout();
                saveLabel.Text = "";
                editor.SetDocumentFolder(null);
                m["recentDocuments"] = Settings.Current.RecentDocuments.ToArray();
            }
            m["markdown"] = project == null ? "" : Strings.T("status_document_read_unavailable");
            m["objects"] = new object[0]; m["lang"] = Strings.Lang; m["readOnly"] = true; m["gen"] = docGen;
            m["editorSettings"] = Settings.Current.Editor;
            editor.Post(m);
        }

        async Task<bool> CloseProjectAsync()
        {
            if (project == null) return true;
            if (leavingProject) return false;
            leavingProject = true;
            editor.View.Enabled = false;
            try
            {
                // Leave the close event before waiting for WebView2 callbacks.
                await Task.Yield();
                if (!PrepareProjectClose()) return false;
                await FlushWordCopy();
                string wordPending = Strings.T("dlg_word_pending_leave") + (wordCopyError == null ? "" : "\n\n" + wordCopyError);
                if (wordCopyPending && WordCopyCanStart &&
                    Box(wordPending, Program.ShortName, MessageBoxButtons.YesNo,
                        MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) != DialogResult.Yes)
                {
                    StartFolderCheck();
                    return false;
                }
                DetachProject();
                return true;
            }
            finally
            {
                leavingProject = false;
                editor.View.Enabled = true;
                if (wordCopyPending) ArmWordCopy(900);
            }
        }

        bool PrepareProjectClose()
        {
            FlushEditor();
            if (!FinishActive("project closed")) return false;
            if (folderTimer != null) folderTimer.Stop();
            if (folderMissing && recoveryFile != null && File.Exists(recoveryFile))
                Box(Strings.F("dlg_folder_gone_close", project.Dir, recoveryFile), Program.ShortName, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            if (renameTimer != null) renameTimer.Stop();
            ApplyPendingRenames();
            pendingNames.Clear();
            FlushEditor();
            return true;
        }

        void DetachProject()
        {
            ResetWordCopy();
            project.ExternalChange -= OnExternalChange;
            project.Dispose();
            project = null;
            editorLoaded = false;
        }

        void FlushEditor()
        {
            if (project == null || !editorLoaded) return;
            string md = editor.FlushSync(2000);
            if (md == null) return;
            if (resolvingDocumentConflict)
            {
                if (EditorNeedsSave(md, editorSaved, unsavedOnDisk)) SaveRecovery(md);
            }
            else SaveDocument(md);
        }

        bool resolvingDocumentConflict;
        RwProject externalRecheck;

        void SaveDocument(string md, bool explicitSave = false)
        {
            if (resolvingDocumentConflict || project == null || md == null || (!explicitSave && !EditorNeedsSave(md, editorSaved, unsavedOnDisk))) return;
            RwProject proj = project;
            RwProject.DiskChange conflict;
            WriteDocumentVersion(md, out conflict);
            if (conflict != null) ResolveDocumentConflict(proj, conflict, md);
        }

        internal static bool EditorNeedsSave(string markdown, string savedMarkdown, bool saveIncomplete)
        {
            return markdown != null && (saveIncomplete || markdown != savedMarkdown);
        }

        void QueueWordCopy()
        {
            if (project == null || !editorLoaded) return;
            if (wordCopyCancel != null) wordCopyCancel.Cancel();
            wordCopyPending = true;
            wordCopyLabel.Visible = true;
            SetWordCopyTarget(null);
            wordCopyError = null;
            wordCopyLabel.Text = Strings.T("status_word_waiting");
            ArmWordCopy(900);
        }

        void ArmWordCopy(int interval)
        {
            if (closing || leavingProject || IsDisposed) return;
            wordCopyTimer.Stop();
            wordCopyTimer.Interval = interval;
            wordCopyTimer.Start();
        }

        void ResetWordCopy()
        {
            wordCopyTimer.Stop();
            if (wordCopyCancel != null) wordCopyCancel.Cancel();
            wordCopyPending = false;
            wordCopyError = null;
            wordCopyLabel.Visible = false;
            SetWordCopyTarget(null);
        }

        void SetWordCopyTarget(string path)
        {
            wordCopyLabel.Tag = path;
            wordCopyLabel.IsLink = mRevealWord.Enabled = path != null;
            wordCopyLabel.ToolTipText = path ?? "";
        }

        void RevealWordCopy()
        {
            string path = wordCopyLabel.Tag as string;
            if (path == null || project == null) return;
            if (!File.Exists(path)) { QueueWordCopy(); return; }
            try { Process.Start("explorer.exe", "/select,\"" + path + "\""); }
            catch (Exception ex) { SetStatus(ex.Message); }
        }

        bool WordCopyCanStart
        {
            get
            {
                return project != null && editorLoaded && editorSaved != null && !unsavedOnDisk &&
                    !folderMissing && !resolvingDocumentConflict && !busy && active == null;
            }
        }

        bool WritingWordCopy { get { return wordCopyJob != null && !wordCopyJob.IsCompleted; } }

        void WordCopyTick()
        {
            wordCopyTimer.Stop();
            if (!wordCopyPending || leavingProject || closing) return;
            if (!WordCopyCanStart || WritingWordCopy) { ArmWordCopy(1200); return; }
            wordCopyJob = UpdateWordCopy();
        }

        async Task UpdateWordCopy(bool allowLockedAlternate = false)
        {
            RwProject proj = project;
            int generation = docGen;
            string markdown = editorSaved;
            var cancel = new System.Threading.CancellationTokenSource();
            wordCopyCancel = cancel;
            wordCopyPending = false;
            int retryInterval = 900;
            try
            {
                var data = await editor.CaptureWordCopy(generation);
                cancel.Token.ThrowIfCancellationRequested();
                if (proj != project || generation != docGen || !WordCopyCanStart || editorSaved != markdown ||
                    Json.Int(data, "gen") != generation || Json.Str(data, "markdown") != markdown)
                    throw new OperationCanceledException();
                object value;
                var model = data.TryGetValue("model", out value) ? value as Dictionary<string, object> : null;
                if (model == null) throw new OperationCanceledException();
                string hash = proj.ReadKnownDiskVersion().Hash;
                RwProject snapshot = proj.SnapshotForExport();
                // Caption values are already saved, and the writer marks contents fields dirty individually.
                // Asking Word to refresh every field on opening can disrupt documents with embedded ChemDraw objects.
                var writer = new DocxWriter(snapshot, model, true) {
                    ExportId = Guid.NewGuid().ToString("N"), RequireReadableStorage = true, AskWordToUpdateFields = false
                };
                await writer.PrepareWebpPictures(editor.ConvertWebpToPng);
                cancel.Token.ThrowIfCancellationRequested();
                string target = await Task.Run(() => WordCompanion.Write(snapshot, writer, markdown, hash, cancel.Token, allowLockedAlternate));
                if (proj == project && generation == docGen && !cancel.IsCancellationRequested)
                {
                    wordCopyError = null;
                    SetWordCopyTarget(target);
                    wordCopyLabel.Text = Strings.T("status_word_current");
                    if (writer.Problems.Count > 0) wordCopyLabel.ToolTipText += "\n" + string.Join("\n", writer.Problems);
                }
            }
            catch (OperationCanceledException)
            {
                if (proj == project && generation == docGen) wordCopyPending = true;
            }
            catch (Exception ex)
            {
                if (proj == project && generation == docGen && !cancel.IsCancellationRequested)
                {
                    retryInterval = 4000;
                    wordCopyPending = true;
                    if (wordCopyError != ex.Message) Log.Write("automatic Word copy: " + ex.Message);
                    wordCopyError = ex.Message;
                    wordCopyLabel.Text = Strings.T("status_word_retry");
                    wordCopyLabel.ToolTipText = ex.Message;
                }
            }
            finally
            {
                wordCopyCancel = null;
                cancel.Dispose();
                if (wordCopyPending) ArmWordCopy(retryInterval);
            }
        }

        async Task FlushWordCopy()
        {
            if (!WordCopyCanStart) return;
            wordCopyTimer.Stop();
            if (WritingWordCopy) await wordCopyJob;
            if (wordCopyPending && WordCopyCanStart)
            {
                wordCopyJob = UpdateWordCopy(true);
                await wordCopyJob;
            }
        }

        bool WriteDocumentVersion(string md, out RwProject.DiskChange conflict)
        {
            conflict = null;
            string err;
            if (!Directory.Exists(project.Dir)) { FolderGone(md); return false; }
            if (project.WriteDocument(md, out err, out conflict))
            {
                editorSaved = md;
                unsavedOnDisk = conflict != null;
                saveLabel.Text = "✓ " + Strings.F("status_saved", DateTime.Now.ToString("HH:mm:ss"));
                if (conflict == null) QueueWordCopy();
                return true;
            }
            unsavedOnDisk = true;
            if (!Directory.Exists(project.Dir)) { FolderGone(md); return false; }
            if (conflict != null) return false;
            string copy = SaveRecovery(md);
            SetStatus(err + (copy != null ? "  " + Strings.F("status_copy_kept", copy) : ""));
            return false;
        }

        // ---------------- the project folder disappeared (D27) ----------------
        void StartFolderCheck()
        {
            if (folderTimer == null)
            {
                folderTimer = new Timer { Interval = 2500 };
                folderTimer.Tick += delegate { CheckFolder(); };
            }
            folderTimer.Start();
        }
        void CheckFolder()
        {
            if (project == null || closing) return;
            bool there = Directory.Exists(project.Dir);
            if (!there && !folderMissing)
            {
                string md = editorLoaded ? editor.FlushSync(1500) : null;
                if (project == null) return;
                FolderGone(md ?? editorSaved ?? "");
            }
            else if (there && folderMissing) FolderBack();
        }
        void FolderGone(string md)
        {
            unsavedOnDisk = true;
            string copy = string.IsNullOrEmpty(md) ? recoveryFile : SaveRecovery(md);
            saveLabel.Text = "⚠ " + Strings.T("status_not_saved");
            SetStatus(Strings.F("status_folder_gone", project.Dir));
            if (folderMissing) return;
            folderMissing = true;
            Log.Write("project: the folder is gone: " + project.Dir + (copy != null ? "; the text is kept in " + copy : ""));
            string dir = project.Dir;
            BeginInvoke((Action)delegate
            {
                if (project == null || !folderMissing || closing) return;
                DialogResult r = Box(Strings.F("dlg_folder_gone", dir, recoveryFile ?? "-"), Program.ShortName, MessageBoxButtons.YesNo, MessageBoxIcon.Warning);
                if (r == DialogResult.Yes && recoveryFile != null && File.Exists(recoveryFile))
                    try { Process.Start("explorer.exe", "/select,\"" + recoveryFile + "\""); } catch (Exception ex) { Log.Write("recovery: could not show the file: " + ex.Message); }
            });
        }
        void FolderBack()
        {
            folderMissing = false;
            Log.Write("project: the folder is back: " + project.Dir);
            try { project.Rewatch(this); } catch (Exception ex) { Log.Write("project: watching again failed: " + ex.Message); }
            editorSaved = null;      // write what the editor holds now
            FlushEditor();
            if (!unsavedOnDisk) { SetStatus(Strings.T("status_folder_back")); recoveryFile = null; recoveredText = null; }
        }
        // A copy of the text in %LOCALAPPDATA%\ESI\recovery (one file while the folder is gone, always the
        // latest text; the last 50 such files are kept).
        string SaveRecovery(string md)
        {
            if (project == null || md == null) return null;
            try
            {
                string dir = AppPaths.RecoveryDir;
                Directory.CreateDirectory(dir);
                if (recoveryFile == null)
                {
                    recoveryFile = Path.Combine(dir, Naming.Sanitize(project.Name.Length > 0 ? project.Name : "document") + "-" + DateTime.Now.ToString("yyyyMMdd-HHmmss") + ".md");
                    string[] old = Directory.GetFiles(dir, "*.md");
                    if (old.Length > 50) foreach (string f in old.OrderBy(f => File.GetLastWriteTimeUtc(f)).Take(old.Length - 50)) { try { File.Delete(f); } catch { } }
                }
                if (md != recoveredText) { File.WriteAllText(recoveryFile, md, new UTF8Encoding(false)); recoveredText = md; }
                return recoveryFile;
            }
            catch (Exception ex) { Log.Write("recovery: could not keep a copy: " + ex.Message); return null; }
        }

        void OnExternalChange(RwProject.DiskChange change) { ReadExternalChange(change, 2); }

        void ReadExternalChange(RwProject.DiskChange change, int retries)
        {
            if (project == null || closing) return;
            if (resolvingDocumentConflict) { externalRecheck = project; return; }
            RwProject proj = project;
            int gen = docGen;
            string mine;
            resolvingDocumentConflict = true;
            try { mine = editorLoaded ? editor.FlushSync(2000) : null; }
            finally { FinishDocumentConflictCheck(); }
            if (proj != project || gen != docGen) return;
            if (mine == null && (editorLoaded || unsavedOnDisk))
            {
                SetStatus(Strings.T("status_external_sync_failed"));
                if (retries > 0) Later(750, delegate
                {
                    if (proj != project || gen != docGen || closing) return;
                    RwProject.DiskChange retry;
                    try { retry = proj.PendingDiskVersion(); }
                    catch (Exception ex) { Log.Write("document: retry external check: " + ex.Message); return; }
                    if (retry != null) ReadExternalChange(retry, retries - 1);
                });
                return;
            }
            if (EditorNeedsSave(mine, editorSaved, unsavedOnDisk)) ResolveDocumentConflict(proj, change, mine);
            else ReloadDiskVersion(proj, change);
        }

        void ReloadDiskVersion(RwProject proj, RwProject.DiskChange change)
        {
            proj.AcceptDiskVersion(change);
            unsavedOnDisk = false;
            LoadDocumentIntoEditor(change.Text);
            SetStatus(Strings.T("status_external_reload"));
        }

        void ResolveDocumentConflict(RwProject proj, RwProject.DiskChange change, string mine, int retries = 2)
        {
            if (proj != project || resolvingDocumentConflict) return;
            resolvingDocumentConflict = true;
            try
            {
                if (!closing && editorLoaded)
                {
                    int gen = docGen;
                    string latest = editor.FlushSync(2000);
                    if (proj != project || gen != docGen) return;
                    if (latest == null)
                    {
                        SaveRecovery(mine);
                        SetStatus(Strings.T("status_external_sync_failed"));
                        if (retries > 0) Later(750, delegate
                        {
                            if (proj == project && gen == docGen && !closing)
                                ResolveDocumentConflict(proj, change, mine, retries - 1);
                        });
                        return;
                    }
                    mine = latest;
                }
                while (true)
                {
                    if (!proj.BackupText(mine, "this-program") || !proj.BackupText(change.Text, "other-program"))
                    {
                        unsavedOnDisk = true;
                        string copy = SaveRecovery(mine);
                        SetStatus(Strings.T("status_external_backup_failed") + (copy == null ? "" : "  " + Strings.F("status_copy_kept", copy)));
                        return;
                    }
                    DialogResult choice = Box(Strings.T("dlg_external_conflict"), Program.ShortName,
                        MessageBoxButtons.YesNo, MessageBoxIcon.Question);
                    if (proj != project || (choice != DialogResult.Yes && choice != DialogResult.No)) return;
                    // In the late race, File.Replace has already written the local version.
                    if (choice == DialogResult.Yes && !change.LocalVersionWritten && !proj.HasDocumentResolution)
                    {
                        try { ReloadDiskVersion(proj, proj.ReadDiskVersion()); }
                        catch (Exception ex)
                        {
                            Log.Write("document: external reload: " + ex.Message);
                            SetStatus(Strings.T("status_external_sync_failed"));
                        }
                        return;
                    }
                    string selected = choice == DialogResult.Yes ? change.Text : mine;
                    if (!proj.RememberConflictChoice(change, selected))
                    {
                        unsavedOnDisk = true;
                        string copy = SaveRecovery(selected);
                        SetStatus(Strings.T("status_external_choice_failed") + (copy != null ? "  " + Strings.F("status_copy_kept", copy) : ""));
                        if (choice == DialogResult.Yes && !closing) LoadDocumentIntoEditor(selected);
                        return;
                    }
                    if (!change.LocalVersionWritten) proj.AcceptDiskVersion(change);
                    RwProject.DiskChange next;
                    WriteDocumentVersion(selected, out next);
                    if (choice == DialogResult.Yes && !closing) LoadDocumentIntoEditor(selected);
                    mine = selected;
                    if (next != null) { change = next; continue; }
                    return;
                }
            }
            finally { FinishDocumentConflictCheck(); }
        }

        void FinishDocumentConflictCheck()
        {
            resolvingDocumentConflict = false;
            RwProject pending = externalRecheck;
            externalRecheck = null;
            if (pending != null && pending == project && !closing)
                BeginInvoke((Action)delegate { if (pending == project && !closing) pending.CheckExternal(); });
        }

        // Figures whose editable file (.mnova / .cdx) was changed outside ESI: rebuild object and preview.
        void SyncExternalEdits()
        {
            if (project == null) return;
            foreach (ObjectInfo o in new List<ObjectInfo>(project.Objects.Values))
            {
                if (active != null && active.Info == o) continue;
                AppAdapter a = AppAdapter.ForKind(o.Kind);
                if (a == null || !a.IsRunning()) continue;   // rebuilt when the figure is opened, or when the program runs
                if (SyncObject(o)) OnPreviewChangedInfo(o);
            }
        }

        bool SyncObject(ObjectInfo o)
        {
            try
            {
                if (!File.Exists(o.NativePath) || !File.Exists(o.OlePath)) return false;
                byte[] native = NativeSync.ReadFileShared(o.NativePath);
                string h = NativeSync.Sha1(native);
                if (h == o.NativeSha1) return false;
                if (DrawingAdapter.UsesStorage(o.Kind)) return SyncDrawing(o, native, h);
                Log.Write(o.Caption + ": " + o.NativeName + " was changed outside ESI; rebuilding the object");
                string hostName = o.Kind == "Mnova" ? "rw-sync " + o.ShortId : null;
                byte[] emf;
                using (new AppAdapter.EditorForeground(AppAdapter.ForKind(o.Kind)))
                    emf = NativeSync.RebuildFromNative(o.OlePath, native, o.Kind, true, delegate(string m) { Log.Write(o.Caption + ": " + m); }, hostName);
                if (emf == null) return false;
                o.PreviewSha1 = NativeSync.WritePreview(o.Dir, emf, 1600);
                o.PreviewEmfSha1 = NativeSync.Sha1(emf);
                o.NativeSha1 = h; o.Touch("ESI (external edit)"); o.Save();
                return true;
            }
            catch (Exception ex) { Log.Write(o.Caption + ": external edit not applied: " + ex.Message); return false; }
        }

        bool SyncDrawing(ObjectInfo o, byte[] native, string hash)
        {
            string stage = Directory.CreateDirectory(Path.Combine(o.Dir, "sync-" + Guid.NewGuid().ToString("N"))).FullName;
            try
            {
                var copy = o.ForStaging(stage);
                var files = new[] { "object.ole", "preview.png", "preview.emf", "object.json" }
                    .Select(name => new KeyValuePair<string, string>(Path.Combine(stage, name), Path.Combine(o.Dir, name))).ToList();
                var expected = WordImportFiles.CaptureTargets(files);
                File.WriteAllBytes(copy.OlePath, native);
                IStorage storage;
                if (Native.StgOpenStorage(copy.OlePath, null, Native.STGM_READ | Native.STGM_SHARE_DENY_WRITE, IntPtr.Zero, 0, out storage) != 0) return false;
                try
                {
                    ComTypes.STATSTG stat;
                    if (storage.Stat(out stat, 1) < 0 || DrawingAdapter.KindForClass(stat.clsid) != o.Kind) return false;
                    copy.DrawingProgId = DrawingAdapter.ProgramId(stat.clsid);
                }
                finally { Marshal.ReleaseComObject(storage); }
                byte[] picture;
                using (new AppAdapter.EditorForeground(AppAdapter.ForKind(o.Kind)))
                    picture = NativeSync.RenderStorageFile(copy.OlePath, Log.Write);
                if (picture == null) return false;
                copy.PreviewSha1 = NativeSync.WritePreview(stage, picture, 1600);
                copy.PreviewEmfSha1 = NativeSync.Sha1(picture);
                copy.NativeSha1 = hash; copy.Touch("ESI (external edit)"); copy.Save();
                WordImportFiles.Publish(stage, files, expected, true, delegate {
                    if (WordImportFiles.HashFile(o.NativePath) != hash) throw new IOException("Drawing changed during synchronization.");
                });
                o.PreviewSha1 = copy.PreviewSha1; o.PreviewEmfSha1 = copy.PreviewEmfSha1; o.NativeSha1 = hash;
                o.DrawingProgId = copy.DrawingProgId; o.UpdatedAt = copy.UpdatedAt; o.UpdatedBy = copy.UpdatedBy;
                return true;
            }
            finally { WordImportFiles.CleanStage(stage); }
        }

        void OnPreviewChangedInfo(ObjectInfo o)
        {
            Dictionary<string, object> m = EditorHost.Msg("preview");
            m["id"] = o.Id; m["src"] = o.PreviewSrc; m["v"] = o.Version + "." + Environment.TickCount; m["pages"] = o.PageCount; m["kind"] = o.Kind;
            m["gen"] = docGen;
            editor.Post(m);
            m["file"] = o.NativeLink;
            if (archiveReady && archiveGeneration == docGen) archiveHost.Post(m);
            QueueWordCopy();
        }

        // ---------------- editor page messages ----------------
        void OnEditorMessage(Dictionary<string, object> m, CoreWebView2WebMessageReceivedEventArgs e)
        {
            string type = Json.Str(m, "type");
            switch (type)
            {
                case "archiveSurface":
                    if (Json.Int(m, "gen") == docGen) archiveVisible = Json.Str(m, "visible") == "True";
                    break;
                case "archiveNavigate":
                    if (Json.Int(m, "gen") == docGen) ShowArchiveTool(m);
                    break;
                case "archiveLabels":
                    if (archiveReady && Json.Int(m, "gen") == docGen) archiveHost.Post(m);
                    break;
                case "archive":
                    BeginInvoke((Action)delegate { HandleArchive(m); });
                    break;
                case "ready":
                    pageReady = true;
                    if (pendingProject != null) { string p = pendingProject; pendingProject = null; OpenProject(p); }
                    else if (project != null) LoadDocumentIntoEditor(ReadDocumentOrCopy());
                    else ShowWelcome();
                    break;
                case "loaded":
                    if (Json.Int(m, "gen") != docGen) return;
                    editorStartup.Hide();
                    editorLoaded = project != null && Json.Str(m, "readOnly") != "True";
                    // repaired by the page while opening (D25: a page break sharing a line with text): not what is in the file
                    editorSaved = Json.Str(m, "repaired") == "True" || unsavedOnDisk ? null : Json.Str(m, "markdown");
                    if (editorLoaded) QueueWordCopy();
                    else if (project == null) SetStatus(Strings.T("status_ready"));
                    break;
                case "changed":
                    {
                        int gen = Json.Int(m, "gen");
                        if (gen != docGen || !editorLoaded) return;
                        // A conflict can show a modal dialog. Leave the WebView2 callback first.
                        BeginInvoke((Action)delegate
                        {
                            if (gen != docGen || project == null || !editorLoaded || closing) return;
                            string markdown = Json.Str(m, "markdown");
                            bool explicitSave = Json.Str(m, "explicitSave") == "True";
                            SaveDocument(markdown, explicitSave);
                            if (explicitSave && gen == docGen && !resolvingDocumentConflict && !unsavedOnDisk && editorSaved == markdown)
                                Toast(Strings.F("status_saved", DateTime.Now.ToString("HH:mm:ss")), "info");
                            if (gen == docGen && !closing) OnCaptions(Json.List(m, "captions"));
                        });
                    }
                    break;
                case "finishEditing":
                    // Jenny's choice (2026-11-15): a click or typing in the document, Esc or the button on the frame ends editing
                    FinishWhenFree("document: " + Json.Str(m, "reason"), 0);
                    break;
                case "openObject":
                    OpenObject(Json.Str(m, "id"), Json.Str(m, "src"));
                    break;
                case "duplicateObjects":
                    DuplicateObjects(m);
                    break;
                case "pasteRequest":
                    PasteFromClipboard("paste command");
                    break;
                // right-click menu (D23)
                case "setName":
                    SetManualName(Json.Str(m, "id"), Json.Str(m, "name"));
                    break;
                case "followCaption":
                    FollowCaption(Json.Str(m, "id"), Json.Str(m, "name"));
                    break;
                case "revealFile":
                    RevealFile(Json.Str(m, "id"));
                    break;
                case "menuPaste":
                    MenuPaste();
                    break;
                // toolbar of the document (D24)
                case "pageSetup":
                    if (Json.Int(m, "gen") != docGen) break;
                    if (project != null) { try { project.SetPage(PageSetup.FromMessage(m, project.Page)); QueueWordCopy(); } catch (Exception ex) { Log.Write("page setup: " + ex.Message); } }
                    break;
                // D27: the project's text styles, and the page's settings kept by the program
                case "styles":
                    {
                        if (Json.Int(m, "gen") != docGen) break;
                        object so; Dictionary<string, object> st = m.TryGetValue("styles", out so) ? so as Dictionary<string, object> : null;
                        if (project != null && st != null) { try { project.SetStyles(st); QueueWordCopy(); } catch (Exception ex) { Log.Write("styles: " + ex.Message); } }
                    }
                    break;
                case "editorSettings":
                    {
                        object so; Dictionary<string, object> st = m.TryGetValue("settings", out so) ? so as Dictionary<string, object> : null;
                        if (st != null) { Settings.Current.Editor = st; Settings.Current.Save(); Log.Write("settings: editor settings saved"); }
                    }
                    break;
                case "importDone":
                    Log.Write("word import: done (" + (Json.Str(m, "ok") == "True" ? "changed=" + Json.Str(m, "changed") + ", from Word " + Json.Str(m, "fromWord") + ", conflicts " + Json.Str(m, "conflicts") + ", kept " + Json.Str(m, "kept") : "failed: " + Json.Str(m, "error")) + ")");
                    break;
                case "wordImportView":
                    if (pendingWordView != null && pendingWordView == Json.Str(m, "requestId"))
                    {
                        pendingWordView = null;
                        int importGen = pendingWordViewGeneration;
                        if (Json.Str(m, "applied") == "True" && importGen == docGen) QueueWordCopy();
                        if (Json.Str(m, "applied") != "True" && importGen == docGen && project != null && !closing)
                            BeginInvoke((Action)delegate
                            {
                                if (importGen == docGen && project != null && !closing)
                                    LoadDocumentIntoEditor(ReadDocumentOrCopy());
                            });
                    }
                    break;
                case "command":
                    {
                        string name = Json.Str(m, "name");
                        if (name == "insertFiles") BeginInvoke((Action)InsertDataDialog);
                        // Ctrl+O / Ctrl+N pressed while typing in the document (D25): the menu does not see those keys
                        else if (name == "openProject") BeginInvoke((Action)OpenProjectDialog);
                        else if (name == "openRecent" || name == "forgetRecent")
                        {
                            string path = Json.Str(m, "path");
                            int gen = Json.Int(m, "gen");
                            BeginInvoke((Action)delegate
                            {
                                if (project != null || docGen != gen || closing || !Settings.Current.RecentDocuments.Contains(path)) return;
                                if (name == "forgetRecent")
                                {
                                    Settings.Current.ForgetDocument(path);
                                    Settings.Current.Save();
                                    ShowWelcome();
                                }
                                else if (File.Exists(path) || Directory.Exists(path)) OpenProject(path);
                                else Box(Strings.F("dlg_recent_missing", path), Program.ShortName);
                            });
                        }
                        else if (name == "newProject" || name == "newOutline") BeginInvoke((Action)delegate { NewProject(name == "newOutline"); });
                        else if (name == "importWord") BeginInvoke((Action)ImportWordDialog);
                    }
                    break;
                case "drop":
                    OnDrop(m, e);
                    break;
                // export to Word / PDF (D25): the page sends the document as data (blocks and text runs)
                case "export":
                    {
                        int gen = Json.Int(m, "gen"), revision = Json.Int(m, "layoutRevision");
                        RwProject proj = project;
                        if (proj == null || gen != docGen || !editorLoaded) break;
                        object mo, po;
                        Dictionary<string, object> model = m.TryGetValue("model", out mo) ? mo as Dictionary<string, object> : null;
                        Dictionary<string, object> page = m.TryGetValue("page", out po) ? po as Dictionary<string, object> : null;
                        if (model == null || page == null) break;
                        PageSetup pageSnapshot = PageSetup.FromMessage(page, proj.Page);
                        string format = Json.Str(m, "format"), markdown = Json.Str(m, "markdown");
                        BeginInvoke((Action)delegate { ExportDocument(proj, gen, revision, pageSnapshot, format, model, markdown); });
                    }
                    break;
                case "notice":
                    if (Json.Str(m, "key") == "paste_pictures_skipped") SetStatus(Strings.T("status_pictures_skipped"));
                    break;
                case "log":
                    Log.Write("page: " + Json.Str(m, "text"));
                    break;
            }
        }

        // ---------------- export to Word and PDF (D25) ----------------
        // Jenny 2026-11-15: "我没有尝试去导出word格式，也没有尝试导出pdf，因为我没有找到这个选项". File menu and the
        // toolbar's 导出 button. The page sends its document as data; DocxWriter makes the .docx (Mnova / ChemDraw figures
        // embedded, so they open in Mnova / ChemDraw from Word too); a hidden Word of our own then fills in the contents,
        // caption numbers and pages, and writes the PDF. Without Word the PDF is printed from the editor page.
        bool exporting;
        string lastExportDir, lastExportProject;

        void RequestExport(string format)
        {
            if (project == null || !pageReady) return;
            if (!FinishActive("export")) return;
            Dictionary<string, object> m = EditorHost.Msg("requestExport");
            m["format"] = format;
            m["gen"] = docGen;
            editor.Post(m);
        }

        async void ExportDocument(RwProject proj, int exportGeneration, int revision, PageSetup pageSnapshot,
            string format, Dictionary<string, object> model, string markdown)
        {
            if (proj != project || exportGeneration != docGen || !editorLoaded || closing) return;
            if (exporting) { SetStatus(Strings.T("status_exporting")); return; }
            if (active != null) { RequestExport(format); return; }
            bool pdf = format == "pdf";
            string ext = pdf ? ".pdf" : ".docx";
            string target;
            using (SaveFileDialog d = new SaveFileDialog())
            {
                d.Title = Strings.T(pdf ? "export_pdf_title" : "export_word_title");
                d.Filter = Strings.T(pdf ? "export_pdf_filter" : "export_word_filter");
                d.DefaultExt = ext.TrimStart('.');
                d.AddExtension = true;
                d.OverwritePrompt = true;
                d.InitialDirectory = lastExportProject == proj.Dir && lastExportDir != null && Directory.Exists(lastExportDir) ? lastExportDir : proj.Dir;
                d.FileName = SafeFileName(proj.Title) + ext;
                if (d.ShowDialog(this) != DialogResult.OK) return;
                target = Path.GetFullPath(d.FileName);
            }
            if (proj != project || exportGeneration != docGen || !editorLoaded || closing || active != null)
            {
                SetStatus(Strings.T("export_document_changed"));
                return;
            }
            // only ever a .docx / .pdf, and never one of the project's own files
            if (!target.EndsWith(ext, StringComparison.OrdinalIgnoreCase)) target += ext;
            string own = Path.GetFullPath(proj.Dir).TrimEnd('\\') + "\\";
            if (string.Equals(target, Path.GetFullPath(proj.DocumentPath), StringComparison.OrdinalIgnoreCase) ||
                target.StartsWith(own + ".rw\\", StringComparison.OrdinalIgnoreCase) || target.StartsWith(own + "objects\\", StringComparison.OrdinalIgnoreCase))
            {
                Box(Strings.T("export_own_file"), Program.ShortName, MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            exporting = true;
            string exportId = null;
            DocxWriter snapshotWriter = null;
            List<string> notes = new List<string>();
            string error = null;
            string tempDir = Path.Combine(Path.GetTempPath(), "ESI", "export");
            string temp = Path.Combine(tempDir, Guid.NewGuid().ToString("N") + ".docx");
            string tempPdf = Path.ChangeExtension(temp, ".pdf");
            string wordCopy = Path.ChangeExtension(temp, ".word.docx");
            try
            {
                SetStatus(Strings.T("status_exporting"));
                Directory.CreateDirectory(tempDir);
                bool word = WordAutomation.Available;
                Log.Write("export: " + format + " to " + target + (word ? " (with Word)" : " (Word not found)"));
                if (pdf && !word)
                {
                    if (await PrintExportFallback(proj, exportGeneration, revision, markdown, pageSnapshot, tempPdf)) { CopyOver(tempPdf, target); notes.Add(Strings.T("export_pdf_from_editor")); }
                    else error = Strings.T("export_print_failed");
                }
                else
                {
                    DocxWriter w = new DocxWriter(proj, model, true, pageSnapshot);
                    w.AskWordToUpdateFields = !pdf;
                    await w.PrepareWebpPictures(editor.ConvertWebpToPng);
                    if (proj != project || exportGeneration != docGen || !editorLoaded || closing || active != null)
                        throw new IOException(Strings.T("export_document_changed"));
                    // a Word file can come back (D26): it carries an id, the Markdown as exported is kept under that id
                    if (!pdf) { exportId = Guid.NewGuid().ToString("N"); w.ExportId = exportId; snapshotWriter = w; }
                    w.Write(temp);
                    foreach (string p in w.Problems) if (!notes.Contains(p)) notes.Add(p);
                    Log.Write("export: document written, " + w.Pictures + " pictures, " + w.Objects + " embedded objects, " + w.Equations + " Word equations");
                    string werr = null;
                    if (word)
                    {
                        SetStatus(Strings.T("status_exporting_word"));
                        string pdfOut = pdf ? tempPdf : null;
                        // Word may save over its input before reporting an error. Keep the complete original for fallback.
                        string wordInput = pdf ? temp : wordCopy;
                        if (!pdf) DocxWriter.CopyForWordUpdate(temp, wordInput);
                        werr = await Task.Run(() => WordAutomation.Run(wordInput, pdfOut, 180000));
                        if (werr != null) Log.Write("export: Word: " + werr);
                    }
                    if (pdf)
                    {
                        if (werr == null && File.Exists(tempPdf)) CopyOver(tempPdf, target);
                        else if (await PrintExportFallback(proj, exportGeneration, revision, markdown, pageSnapshot, tempPdf)) { CopyOver(tempPdf, target); notes.Add(Strings.T("export_pdf_from_editor_word_failed")); }
                        else error = Strings.T("export_print_failed") + (werr != null ? " (Word: " + werr + ")" : "");
                    }
                    else
                    {
                        if (word && werr != null) notes.Add(Strings.F("export_word_failed", werr));
                        else if (!word) notes.Add(Strings.T("export_no_word_docx"));
                        CopyOver(word && werr == null ? wordCopy : temp, target);
                    }
                }
            }
            catch (IOException ex) { error = IsSharingViolation(ex) ? Strings.T("export_file_busy") : ex.Message; Log.Write("export: " + ex.Message); }
            catch (UnauthorizedAccessException ex) { error = File.Exists(target) ? Strings.T("export_file_busy") : ex.Message; Log.Write("export: " + ex.Message); }
            catch (Exception ex) { error = ex.Message; Log.Write("export: " + ex); }
            finally
            {
                exporting = false;
                try { if (File.Exists(temp)) File.Delete(temp); } catch { }
                try { if (File.Exists(tempPdf)) File.Delete(tempPdf); } catch { }
                try { if (File.Exists(wordCopy)) File.Delete(wordCopy); } catch { }
            }
            if (error != null)
            {
                SetStatus(Strings.T("status_export_failed"));
                Box(Strings.F("dlg_export_failed", error), Program.ShortName, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }
            if (exportId != null && snapshotWriter != null) SaveExportSnapshot(proj, exportId, markdown, snapshotWriter, target);
            lastExportProject = proj.Dir;
            lastExportDir = Path.GetDirectoryName(target);
            SetStatus(Strings.F("status_exported", Path.GetFileName(target)));
            string text = Strings.F("dlg_exported", target) + (notes.Count > 0 ? Strings.F("dlg_exported_notes", "• " + string.Join("\n• ", notes)) : "");
            if (Box(text, Program.ShortName, MessageBoxButtons.YesNo, notes.Count > 0 ? MessageBoxIcon.Information : MessageBoxIcon.None) == DialogResult.Yes)
                try { Process.Start(new ProcessStartInfo(target) { UseShellExecute = true }); } catch (Exception ex) { Log.Write("export: open: " + ex.Message); }
        }

        async Task<bool> PrintExportFallback(RwProject proj, int generation, int revision, string markdown, PageSetup page, string path)
        {
            if (!await ExportPageMatches(proj, generation, revision, markdown))
                throw new InvalidOperationException(Strings.T("export_pdf_page_changed"));
            bool printed = await editor.PrintToPdf(path, page);
            if (!await ExportPageMatches(proj, generation, revision, markdown))
                throw new InvalidOperationException(Strings.T("export_pdf_page_changed"));
            return printed;
        }

        async Task<bool> ExportPageMatches(RwProject proj, int generation, int revision, string markdown)
        {
            if (project != proj || docGen != generation || !editorLoaded) return false;
            bool matches = await editor.MatchesExportView(generation, revision, markdown);
            return project == proj && docGen == generation && editorLoaded && !closing && matches;
        }

        // ---------------- bringing a Word file back (D26) ----------------
        // The Markdown as exported (the base for merging Word's changes with later ones here), and what is needed to
        // recognise the exported equations; kept in the project's hidden .rw folder, the last 100 exports.
        void SaveExportSnapshot(RwProject proj, string exportId, string markdown, DocxWriter w, string target)
        {
            try
            {
                string dir = Path.Combine(proj.Dir, ".rw", "exports");
                Directory.CreateDirectory(dir);
                UTF8Encoding utf8 = new UTF8Encoding(false);
                File.WriteAllText(Path.Combine(dir, exportId + ".md"), markdown ?? "", utf8);
                File.WriteAllText(Path.Combine(dir, exportId + ".json"), Json.Write(w.SnapshotManifest(target)), utf8);
                string[] all = Directory.GetFiles(dir, "*.md").OrderByDescending(f => File.GetLastWriteTimeUtc(f)).ToArray();
                for (int i = 100; i < all.Length; i++)
                {
                    try { File.Delete(all[i]); string j = Path.ChangeExtension(all[i], ".json"); if (File.Exists(j)) File.Delete(j); } catch { }
                }
                Log.Write("export: kept as " + exportId + " for bringing it back (" + w.EquationsWritten.Count + " equations, " + w.CommentsWritten + " comments)");
            }
            catch (Exception ex) { Log.Write("export: snapshot: " + ex.Message); }
        }

        async void ImportWordDialog()
        {
            RwProject proj = project;
            if (proj == null || !editorLoaded || busy) return;
            int importGeneration = docGen;
            // a figure open on the left is finished first: Word's version of it may come in
            if (!FinishActive("bringing back from Word")) return;
            string path;
            using (OpenFileDialog d = new OpenFileDialog())
            {
                d.Title = Strings.T("import_word_title");
                d.Filter = Strings.T("import_word_filter");
                d.InitialDirectory = lastExportProject == proj.Dir && lastExportDir != null && Directory.Exists(lastExportDir) ? lastExportDir : proj.Dir;
                if (d.ShowDialog(this) != DialogResult.OK) return;
                path = d.FileName;
            }
            SetStatus(Strings.T("status_importing"));
            byte[] bytes;
            // read even while Word still has it open
            try { bytes = NativeSync.ReadFileShared(path); }
            catch (Exception ex) { Log.Write("word import: read: " + ex.Message); Box(Strings.F("import_read_failed", ex.Message), Program.ShortName, MessageBoxButtons.OK, MessageBoxIcon.Warning); SetStatus(""); return; }
            DocxReader r = new DocxReader(proj);
            try { r.Read(bytes); }
            catch (Exception ex) { Log.Write("word import: " + ex); Box(Strings.F("import_not_docx", ex.Message), Program.ShortName, MessageBoxButtons.OK, MessageBoxIcon.Warning); SetStatus(""); return; }
            string baseMd = r.BaseMarkdown();
            Log.Write("word import: " + path + " (export " + (r.ExportId.Length > 0 ? r.ExportId : "none") + (baseMd != null ? ", base found" : ", no base") + "): " +
                r.Revisions + " revisions, " + r.Comments + " comments, " + r.PicturesAdded + " new pictures, " + r.EquationsKept + " equations kept, " + r.EquationsConverted + " converted, " + r.ChangedObjects + " objects changed");
            if (baseMd == null)
            {
                string msg = r.ExportProject.Length > 0 && r.ExportProject != proj.Name ? Strings.F("import_other_project", r.ExportProject) : Strings.T("import_no_base");
                if (Box(msg, Program.ShortName, MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2) != DialogResult.Yes) { SetStatus(""); return; }
            }
            if (proj != project || docGen != importGeneration || closing) return;
            try { await ImportWordChanges(proj, importGeneration, r, baseMd, Path.GetFileName(path)); }
            catch (Exception ex)
            {
                Log.Write("word import: " + ex);
                if (!closing && proj == project)
                {
                    Box(Strings.F("import_assets_failed", ex.Message), Program.ShortName, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                    SetStatus("");
                }
            }
        }

        async Task ImportWordChanges(RwProject proj, int importGeneration, DocxReader r, string baseMd, string fileName)
        {
            List<string> warnings = new List<string>(r.Warnings);
            Dictionary<string, object> rep = new Dictionary<string, object>();
            string batch = Path.Combine(proj.InternalDir, "word-import", Guid.NewGuid().ToString("N"));
            var stages = new List<string>();
            string request = Guid.NewGuid().ToString("N");
            bool committed = false;
            busy = true;
            try
            {
                Directory.CreateDirectory(batch);
                WordImportBatch prepared = PrepareWordBatch(proj, importGeneration, r, warnings, rep, batch, stages);
                if (r.MergedCells > 0) warnings.Add(Strings.T("import_merged_cells"));
                if (r.Footnotes > 0) warnings.Add(Strings.F("import_footnotes", r.Footnotes));
                if (r.TextBoxes > 0) warnings.Add(Strings.F("import_text_boxes", r.TextBoxes));
                rep["revisions"] = r.Revisions; rep["comments"] = r.Comments; rep["pictures"] = r.PicturesAdded;
                rep["equationsConverted"] = r.EquationsConverted; rep["warnings"] = warnings.ToArray();
                Dictionary<string, object> m = EditorHost.Msg("importWord");
                m["markdown"] = r.Markdown; m["base"] = baseMd; m["report"] = rep;
                m["objects"] = prepared.Added.ToArray(); m["requestId"] = request;
                m["exportId"] = r.ExportId;
                m["reusedConflictIds"] = r.ReusedConflictIds.ToArray();
                m["basePictureHashes"] = r.ExportedPictureHashes;
                m["basePictureSourceHashes"] = r.ExportedPictureSourceHashes;
                m["pictureAliases"] = r.ExportedPictureAliases;
                m["checkPictureFiles"] = true;
                m["gen"] = importGeneration;
                Dictionary<string, object> reply = await editor.RequestReplyAsync(m, "wordImportReady", 20000);
                CheckWordImportProject(proj, importGeneration, true);
                if (Json.Str(reply, "ok") != "True") throw new IOException(Json.Str(reply, "error"));
                string before = Json.Str(reply, "before"), after = Json.Str(reply, "markdown");
                // Finish any normal save triggered by the page's flush before accepting the import.
                SaveDocument(before);
                if (unsavedOnDisk || resolvingDocumentConflict || editorSaved != before || !await editor.IsWordImportReady(request))
                    throw new IOException(Strings.T("import_project_changed"));
                CheckWordImportProject(proj, importGeneration, true);
                PublishWordBatch(proj, importGeneration, prepared, batch, before, after);
                committed = true;
                pendingWordView = request;
                pendingWordViewGeneration = importGeneration;
                SetStatus(Strings.F("status_imported", fileName));
            }
            finally
            {
                if (!closing)
                {
                    var complete = EditorHost.Msg("completeWordImport");
                    complete["requestId"] = request;
                    complete["commit"] = committed;
                    editor.Post(complete);
                }
                foreach (string stage in stages) WordImportFiles.CleanStage(stage);
                WordImportFiles.CleanStage(batch);
                busy = false;
            }
        }

        // Structures and spectra from Word (ESI 0.2; Jenny 2026-11-16: "真正做到 word 和 ESI 可以互通"). A figure edited in
        // Word takes Word's version (all its files here are copied to .rw\backups\objects first). One pasted into Word, or
        // changed both in Word and here since the export, becomes a new figure, editable like one pasted here (in the
        // Markdown in place of the reader's placeholder). An object that cannot be loaded comes in as its picture.
        sealed class WordImportBatch
        {
            public List<PreparedWordFigure> Figures;
            public List<Dictionary<string, object>> Added;
            public List<KeyValuePair<string, string>> Files;
            public List<string> Expected;
            public List<KeyValuePair<string, byte[]>> SharedPictures;
        }

        WordImportBatch PrepareWordBatch(RwProject proj, int generation, DocxReader r, List<string> warnings,
            Dictionary<string, object> rep, string batch, List<string> stages)
        {
            List<Dictionary<string, object>> added = new List<Dictionary<string, object>>();
            var figures = new List<PreparedWordFigure>();
            var reserved = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var pictures = new Dictionary<string, byte[]>(r.NewFiles, StringComparer.OrdinalIgnoreCase);
            int updated = 0, fromWord = 0, both = 0, failed = 0, noPicture = 0;
            foreach (DocxReader.WordObject w in r.ChangedFromWord)
            {
                CheckWordImportProject(proj, generation);
                ObjectInfo info = proj.FindObject(w.Id, null);
                if (info == null) continue;
                try
                {
                    PreparedWordFigure figure = PrepareWordFigure(info, w, "changed in Word", true, CreateFigureStage(batch, stages));
                    if (figure.Files.Any(file => reserved.Contains(file.Value)))
                        throw new IOException("The figure occurs more than once with different replacements.");
                    figures.Add(figure);
                    foreach (var file in figure.Files) reserved.Add(file.Value);
                    updated++;
                }
                catch (Exception ex)
                {
                    failed++;
                    warnings.Add(info.Caption + ": " + ex.Message);
                    Log.Write("word import: " + info.Caption + " not updated: " + ex.Message);
                }
            }
            string md = r.Markdown;
            foreach (DocxReader.WordObject w in r.NewFromWord)
            {
                CheckWordImportProject(proj, generation);
                try
                {
                    ObjectInfo of = w.ConflictOf.Length > 0 ? proj.FindObject(w.ConflictOf, null) : null;
                    ObjectInfo info = proj.NewObject(proj.NextCaption(added.Count), false);
                    info.Kind = w.Kind;
                    if (of != null)
                    {
                        info.WordConflictOf = of.Id;
                        info.WordConflictHash = w.IncomingNativeHash;
                    }
                    proj.AssignNativeFile(info, of != null ? of.FileBase + " (Word)" : info.FileBase, reserved);
                    PreparedWordFigure figure = PrepareWordFigure(info, w, of != null ? "changed in Word and here" : "pasted into Word",
                        false, CreateFigureStage(batch, stages));
                    info = figure.Info;
                    figures.Add(figure);
                    foreach (var file in figure.Files) reserved.Add(file.Value);
                    md = md.Replace(w.Placeholder, info.FigureBlockMarkdown(w.WidthPct) + w.ConflictNote);
                    added.Add(info.ToEditorMeta());
                    if (info.PreviewSha1.Length == 0) noPicture++;
                    if (of != null) both++; else fromWord++;
                }
                catch (Exception ex)
                {
                    failed++;
                    Log.Write("word import: a " + w.Kind + " object from Word: " + ex.Message);
                    string instead = "";
                    if (w.FallbackPng != null)
                    {
                        pictures[w.FallbackRel] = w.FallbackPng;
                        instead = w.FallbackMd + w.ConflictNote;
                    }
                    md = md.Replace(w.Placeholder, instead);
                }
            }
            CheckWordImportProject(proj, generation);
            var files = figures.SelectMany(figure => figure.Files).ToList();
            var expected = figures.SelectMany(figure => figure.Expected).ToList();
            var sharedPictures = new List<KeyValuePair<string, byte[]>>();
            foreach (var picture in pictures)
            {
                string target = WordImportFiles.NewPictureTarget(proj, picture.Key, picture.Value);
                if (target == null) { sharedPictures.Add(picture); continue; }
                string staged = Path.Combine(batch, Guid.NewGuid().ToString("N") + ".picture");
                File.WriteAllBytes(staged, picture.Value);
                files.Add(new KeyValuePair<string, string>(staged, target));
                expected.Add(null);
            }

            r.Markdown = md;
            if (failed > 0) warnings.Add(Strings.F("import_object_failed", failed));
            if (noPicture > 0) warnings.Add(Strings.F("import_object_no_picture", noPicture));
            rep["objectsUpdated"] = updated; rep["objectsAdded"] = fromWord; rep["objectsBoth"] = both;
            return new WordImportBatch { Figures = figures, Added = added, Files = files, Expected = expected, SharedPictures = sharedPictures };
        }

        void PublishWordBatch(RwProject proj, int generation, WordImportBatch prepared, string batch, string before, string after)
        {
            // The editor holds the accepted draft read-only. Publish the Markdown in the same rollback batch as its files.
            CheckWordImportProject(proj, generation, true);
            RwProject.DiskChange expectedDocument = proj.ReadKnownDiskVersion();
            RwProject.DiskChange publishedDocument = null;
            if (before != after)
            {
                byte[] data = new UTF8Encoding(false).GetBytes(after);
                publishedDocument = new RwProject.DiskChange(data);
                string staged = Path.Combine(batch, "document.md");
                File.WriteAllBytes(staged, data);
                prepared.Files.Add(new KeyValuePair<string, string>(staged, proj.DocumentPath));
                prepared.Expected.Add(expectedDocument.Hash);
            }
            if (prepared.Files.Count > 0) proj.BackupText(expectedDocument.Text, "before-word-import");
            foreach (PreparedWordFigure figure in prepared.Figures)
                if (figure.Original != null) proj.BackupObject(figure.Original, "before-word");
            CheckWordImportProject(proj, generation, true);
            WordImportFiles.Publish(batch, prepared.Files, prepared.Expected.ToArray(), true, delegate
            {
                CheckWordImportProject(proj, generation, publishedDocument == null);
                foreach (var picture in prepared.SharedPictures)
                    if (WordImportFiles.NewPictureTarget(proj, picture.Key, picture.Value) != null)
                        throw new IOException(Strings.F("import_picture_unavailable", picture.Key));
            });
            if (publishedDocument != null)
            {
                proj.AcceptDiskVersion(publishedDocument);
                editorSaved = after;
                unsavedOnDisk = false;
            }
            foreach (PreparedWordFigure figure in prepared.Figures)
            {
                proj.AddObject(figure.Info);
                if (figure.Original != null) OnPreviewChangedInfo(figure.Info);
                Log.Write("word import: published " + figure.Info.Caption + " -> " + figure.Info.DirName);
            }
            if (prepared.Figures.Count > 0) proj.WriteObjectList();
        }

        void CheckWordImportProject(RwProject proj, int generation, bool checkDisk = false)
        {
            if (proj != project || docGen != generation || !editorLoaded || closing ||
                (checkDisk && (!File.Exists(proj.DocumentPath) || proj.PendingDiskVersion() != null)))
                throw new IOException(Strings.T("import_project_changed"));
        }

        static string CreateFigureStage(string batch, List<string> stages)
        {
            string path = Path.Combine(batch, "figure-" + stages.Count.ToString(CultureInfo.InvariantCulture));
            Directory.CreateDirectory(path);
            stages.Add(path);
            return path;
        }

        sealed class PreparedWordFigure
        {
            public ObjectInfo Info, Original;
            public List<KeyValuePair<string, string>> Files;
            public string[] Expected;
        }

        // Build a complete object away from the live paths before replacing any project file.
        PreparedWordFigure PrepareWordFigure(ObjectInfo info, DocxReader.WordObject w, string why, bool replace, string stage)
        {
            string liveDir = info.Dir, liveNative = info.NativePath;
            string originalMetadata = replace ? WordImportFiles.HashFile(info.JsonPath) : null;
            ObjectInfo prepared = info.ForStaging(stage);
            string nativeStage = Path.Combine(stage, "editable" + ObjectInfo.ExtFor(w.Kind));
            File.WriteAllBytes(prepared.OlePath, w.Ole);
            // A server can save during loading. Its editable file must also be inside the stage.
            ObjectInfo working = prepared.ForStaging(stage);
            working.NativeFile = "";
            working.NativeName = Path.GetFileName(nativeStage);
            var o = new OleObject(this, working);
            byte[] native, emf;
            try
            {
                if (!o.Load() || o.Kind != w.Kind) throw new IOException("The embedded figure could not be loaded.");
                native = DrawingAdapter.UsesStorage(o.Kind) ? w.Ole : NativeSync.ReadStream(o.Storage, NativeSync.StreamFor(o.Kind));
                if (DrawingAdapter.UsesStorage(o.Kind)) prepared.DrawingProgId = working.DrawingProgId;
                if (native == null || native.Length == 0) throw new IOException("The embedded figure has no editable data.");
                emf = w.Emf;
                if (emf == null) { string source; emf = o.TryGetEmf(out source); }
            }
            finally { o.Release(); }
            File.WriteAllBytes(nativeStage, native);
            prepared.NativeSha1 = NativeSync.Sha1(native);
            prepared.PreviewFile = "preview.png";
            prepared.PreviewSha1 = emf == null ? "" : NativeSync.WritePreview(stage, emf, 1600);
            prepared.PreviewEmfSha1 = emf == null ? "" : NativeSync.Sha1(emf);
            bool hasPreview = prepared.PreviewSha1.Length > 0;
            if (replace && !hasPreview) throw new IOException("Could not render the Word figure.");
            if (prepared.NativeName.Length == 0)
                prepared.NativeName = ObjectInfo.SafeName(prepared.Caption) + ObjectInfo.ExtFor(w.Kind);
            prepared.PageCount = 0;
            if (w.Kind == "Mnova")
            {
                try
                {
                    MnovaFileInfo description = AppAdapter.Get<MnovaAdapter>().Describe(nativeStage, prepared.Caption);
                    if (description.Ok) prepared.PageCount = description.Pages;
                }
                catch (Exception ex) { Log.Write("word import: Mnova metadata: " + ex.Message); }
            }
            prepared.Touch("ESI (" + why + ")");
            prepared.Save();
            if (replace && (info.Dir != liveDir || info.NativePath != liveNative ||
                WordImportFiles.HashFile(info.JsonPath) != originalMetadata))
                throw new IOException("The figure metadata changed while the Word version was being prepared.");
            var files = new List<KeyValuePair<string, string>> {
                new KeyValuePair<string, string>(prepared.OlePath, info.OlePath)
            };
            if (hasPreview)
            {
                files.Add(new KeyValuePair<string, string>(prepared.PreviewPng, info.PreviewPng));
                files.Add(new KeyValuePair<string, string>(Path.Combine(stage, "preview.emf"), Path.Combine(info.Dir, "preview.emf")));
            }
            files.Add(new KeyValuePair<string, string>(prepared.JsonPath, info.JsonPath));
            prepared.Dir = info.Dir;
            files.Insert(0, new KeyValuePair<string, string>(nativeStage, prepared.NativePath));
            string[] expected = WordImportFiles.CaptureTargets(files);
            if (replace)
            {
                if (expected[expected.Length - 1] != originalMetadata)
                    throw new IOException("The figure metadata changed while the Word version was being prepared.");
                if (DocxReader.CurrentNativeHash(info) != w.LocalNativeHash)
                    throw new IOException("The figure changed locally while the Word version was being prepared.");
            }
            else if (expected.Any(hash => hash != null))
                throw new IOException("Files already exist for the new Word figure.");
            return new PreparedWordFigure { Info = prepared, Original = replace ? info : null, Files = files, Expected = expected };
        }

        // the name for new comments and replies: Office's user name, else the Windows user name
        static string UserName()
        {
            try
            {
                using (Microsoft.Win32.RegistryKey k = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Office\Common\UserInfo"))
                {
                    string v = k != null ? k.GetValue("UserName") as string : null;
                    if (!string.IsNullOrEmpty(v)) return v;
                }
            }
            catch { }
            return Environment.UserName;
        }

        static void CopyOver(string from, string to)
        {
            // through a temporary name next to the target, so that a half-written file never takes the target's place
            string part = to + ".rwpart";
            File.Copy(from, part, true);
            try
            {
                if (File.Exists(to)) File.Replace(part, to, null, true);
                else File.Move(part, to);
            }
            catch { try { File.Delete(part); } catch { } throw; }
        }

        static bool IsSharingViolation(IOException ex)
        {
            int code = Marshal.GetHRForException(ex) & 0xFFFF;
            return code == 32 || code == 33;
        }

        static string SafeFileName(string name)
        {
            string s = string.IsNullOrEmpty(name) ? "Document" : name;
            foreach (char c in Path.GetInvalidFileNameChars()) s = s.Replace(c, '_');
            return s.Trim().TrimEnd('.');
        }

        void OnEditorFailed(string why)
        {
            if (why == "runtime-missing")
            {
                editorStartup.Text = Strings.T("status_editor_unavailable");
                if (Box(Strings.T("dlg_webview_missing"), Program.ShortName, MessageBoxButtons.OKCancel, MessageBoxIcon.Warning) == DialogResult.OK)
                    try { Process.Start(new ProcessStartInfo("https://go.microsoft.com/fwlink/p/?LinkId=2124703") { UseShellExecute = true }); } catch { }
                return;
            }
            if (why.StartsWith("process-failed"))
            {
                pageReady = false; editorLoaded = false;
                editorStartup.Text = Strings.T("status_loading_editor");
                editorStartup.Show();
                editor.ReloadPage();   // the document itself is safe in the file; the page reloads it when ready
            }
            else editorStartup.Text = Strings.T("status_editor_unavailable");
        }

        // ---------------- paste ----------------
        // Ctrl+V / Shift+Insert in the editor: only Mnova / ChemDraw objects are handled here; anything else goes to the page.
        bool ClipboardPasteHook()
        {
            if (archiveVisible) return false;
            AppAdapter app = ClipboardObjectApp();
            if (app != null) { BeginInvoke(new Action(delegate { PasteFromClipboard("Ctrl+V"); })); return true; }
            // a picture alone (for example a screenshot) becomes a picture figure with its own file (D22)
            if (project != null && editorLoaded && ClipboardHasOnlyPicture()) { BeginInvoke(new Action(PastePicture)); return true; }
            return false;
        }

        static AppAdapter ClipboardObjectApp()
        {
            ComTypes.IDataObject data = null;
            try
            {
                if (Native.OleGetClipboard(out data) != 0 || data == null) return null;
                if (Native.OleQueryCreateFromData(data) != 0) return null;
                AppAdapter byDescriptor = null;
                try
                {
                    IDataObject d = Clipboard.GetDataObject();
                    MemoryStream ms = d == null ? null : d.GetData("Object Descriptor") as MemoryStream;
                    if (ms != null && ms.Length >= 20)
                    {
                        byte[] b = ms.ToArray(), g = new byte[16];
                        Buffer.BlockCopy(b, 4, g, 0, 16);
                        byDescriptor = AppAdapter.ForClsid(new Guid(g));
                    }
                }
                catch { }
                if (byDescriptor != null) return byDescriptor;
                IntPtr owner = Native.GetClipboardOwner();
                if (owner == IntPtr.Zero) return null;
                uint pid; Native.GetWindowThreadProcessId(owner, out pid);
                try { using (Process p = Process.GetProcessById((int)pid)) return AppAdapter.ForProcess(p.ProcessName); } catch { return null; }
            }
            finally { if (data != null) Marshal.ReleaseComObject(data); }
        }

        void PasteFromClipboard(string reason)
        {
            if (busy) { SetStatus(Strings.T("status_busy")); return; }
            if (project == null) { Box(Strings.T("dlg_need_project"), Program.ShortName); return; }
            AppAdapter app = ClipboardObjectApp();
            if (app == null) { SetStatus(Strings.T("status_paste_not_object")); return; }
            ComTypes.IDataObject data;
            if (Native.OleGetClipboard(out data) != 0 || data == null) return;
            try { PasteObjectData(app, data, reason); }
            finally { Marshal.ReleaseComObject(data); }
        }

        void PasteObjectData(AppAdapter app, ComTypes.IDataObject data, string reason)
        {
            busy = true;
            ObjectInfo info = null;
            try
            {
                SetStatus(Strings.T("status_pasting"));
                Stopwatch sw = Stopwatch.StartNew();
                info = project.NewObject(project.NextCaption());
                info.Kind = app.Kind;
                project.AssignNativeFile(info, info.FileBase);   // format 2: MNOVA-NMR-<project>\Figure-N.mnova until it gets a name
                OleObject o = new OleObject(this, info);
                using (new AppAdapter.EditorForeground(app))
                try
                {
                    if (!o.CreateFromData(data)) throw new Exception("OleCreateFromData failed");
                    if (o.Kind != app.Kind) throw new IOException("Unexpected embedded object class: " + o.Kind);
                    info.Kind = o.Kind;
                    string src; byte[] emf = o.TryGetEmf(out src);
                    if (emf != null)
                    {
                        o.ApplyPreview(emf, "pasted picture");
                        if (string.IsNullOrEmpty(info.PreviewSha1)) throw new IOException(Strings.F("status_preview_write_failed", info.Caption));
                    }
                    else if (app is DrawingAdapter) throw new IOException(Strings.F("status_preview_write_failed", info.Caption));
                }
                finally { o.Release(); }
                info.Touch("ESI (pasted from " + info.Kind + ")");
                info.Save();
                project.AddObject(info);
                AppAdapter a = AppAdapter.ForKind(info.Kind);
                if (a != null) a.AfterPaste(info);
                project.WriteObjectList();
                Dictionary<string, object> m = EditorHost.Msg("insertFigure");
                m["markdown"] = info.FigureMarkdown(widthPct: info.Kind == "ChemDraw" ? Settings.Current.ChemDrawPasteWidth : 0);
                m["objects"] = new object[] { info.ToEditorMeta() };
                editor.Post(m);
                Log.Write("paste (" + reason + "): " + info.Caption + " (" + info.Kind + ", " + info.PageCount + " page(s)) in " + sw.ElapsedMilliseconds + " ms -> " + info.DirName);
                SetStatus(Strings.F("status_pasted", info.Caption));
                int kept = KeepRawData(info);
                if (kept > 0) SetStatus(Strings.F("status_pasted_data", info.Caption, kept));
                FocusDocument();
            }
            catch (Exception ex)
            {
                Log.Write("paste failed: " + ex);
                if (info != null) RemoveFailedObject(info);
                Box(Strings.F("dlg_paste_failed", ex.Message), Program.ShortName);
            }
            finally { busy = false; }
        }

        // ---------------- editing a figure on the left ----------------
        void OpenObject(string id, string src) { OpenObject(id, src, 0); }

        async void OpenObject(string id, string src, int attempt, HashSet<int> atoms = null)
        {
            if (leavingProject || closing) return;
            if (busy)
            {
                if (attempt < 16) Later(250, delegate { OpenObject(id, src, attempt + 1, atoms); });
                else SetStatus(Strings.T("status_busy"));
                return;
            }
            if (project == null) return;
            ObjectInfo info = project.FindObject(id, src);
            if (info == null) { Box(Strings.F("dlg_obj_missing", string.IsNullOrEmpty(id) ? src : id), Program.ShortName); return; }
            if (info.IsPicture)
            {
                // a picture: open its file in the program Windows uses for it
                string f = info.NativePath;
                if (File.Exists(f)) { try { Process.Start(new ProcessStartInfo(f) { UseShellExecute = true }); } catch (Exception ex) { SetStatus(ex.Message); } }
                else Box(Strings.F("dlg_obj_missing", f), Program.ShortName);
                return;
            }
            if (active != null && active.Info.Id == info.Id && activeApp != null)
            {
                if (activeApp is DrawingAdapter) active.DoVerb(Native.OLEIVERB_OPEN);
                else dock.ShowApp(activeApp, false);
                if (atoms != null) SelectArchiveAtoms(active,atoms);
                return;
            }
            AppAdapter app = AppAdapter.ForKind(info.Kind);
            bool externalDrawing = app is DrawingAdapter;
            if (app == null || (externalDrawing ? Type.GetTypeFromProgID(info.DrawingProgId) == null : !app.Installed))
            { Box(Strings.F("dlg_app_not_installed", info.Kind), Program.ShortName); return; }
            if (app.HasModalDialog()) { Box(Strings.T("dlg_mnova_dialog_open"), Program.ShortName); return; }
            uint? input = Native.LastInputTime();
            bool takeKeyboard = IsHandleCreated && Native.GetForegroundWindow() == Handle;
            OleObject opening = null;
            busy = true;
            try
            {
                using (new AppAdapter.EditorForeground(activeApp))
                    if (!FinishActiveCore("another figure opened")) return;
                if (!File.Exists(info.OlePath)) { Box(Strings.F("dlg_obj_missing", info.OlePath), Program.ShortName); return; }
                if (!externalDrawing) dock.SelectArchive(false);
                if (Settings.Current.WorkspaceLayout == "focus")
                {
                    toolsWhileWriting = true;
                    ApplyWorkspaceLayout();
                }
                SetStatus(Strings.F("status_opening_obj", info.Caption, app.DisplayName));
                if (!externalDrawing && (app.IsStarting || (!app.IsRunning() && dock.StartDocked(app))))
                {
                    Stopwatch startup = Stopwatch.StartNew();
                    while (!closing && !leavingProject && startup.ElapsedMilliseconds < 25000 &&
                        (app.IsStarting || (app.FindMainWindow() == IntPtr.Zero && app.FindHiddenMainWindow() == IntPtr.Zero)))
                        await Task.Delay(150);
                    if (closing || leavingProject || IsDisposed) return;
                    if (app.IsStarting) { SetStatus(Strings.F("dock_starting", app.DisplayName)); return; }
                }
                if (app.HasModalDialog()) { Box(Strings.T("dlg_mnova_dialog_open"), Program.ShortName); return; }
                QueueWordCopy();
                using (new AppAdapter.EditorForeground(app, !takeKeyboard))
                {
                    if (!externalDrawing) dock.ShowApp(app, false, false);
                    dock.EndLaunch();
                    if (SyncObject(info)) OnPreviewChangedInfo(info);
                    opening = new OleObject(this, info);
                    if (!opening.Load()) throw new IOException("OleLoad");
                    active = opening; activeApp = app;
                    Stopwatch verb = Stopwatch.StartNew();
                    int hr = opening.DoVerb(externalDrawing ? Native.OLEIVERB_OPEN : Native.OLEIVERB_PRIMARY);
                    Log.Write("open " + info.Caption + ": DoVerb took " + verb.ElapsedMilliseconds + " ms");
                    OleObject.CheckResult(hr, "DoVerb");
                    if (!externalDrawing && !dock.IsPinned(app)) dock.ShowApp(app, false, false);
                    app.AfterOpen(opening);
                    if (atoms != null) SelectArchiveAtoms(opening,atoms);
                    if (app.ArrangesPanels) dock.ArrangePanels(app);
                }
                PostObjectState(info.Id, "editing");
                dock.SetEditing(info.Caption, app.DisplayName);
                liveTimer.Start();
                SetStatus(Strings.F("dock_editing", info.Caption, app.DisplayName));
                if (takeKeyboard && input.HasValue && Native.LastInputTime() == input) dock.FocusReadyApp(app);
            }
            catch (Exception ex)
            {
                if (opening != null && active == opening) { active = null; activeApp = null; opening.Release(); }
                Log.Write("open failed: " + ex);
                Box(Strings.F("dlg_obj_open_failed", ex.Message), Program.ShortName);
            }
            finally
            {
                busy = false;
                if (active == null && toolsWhileWriting) { toolsWhileWriting = false; ApplyWorkspaceLayout(); }
            }
            ApplyPendingRenames();   // a figure whose editing just ended may still have to follow its caption
        }

        bool FinishActive(string reason)
        {
            if (active == null) return true;
            if (busy) { SetStatus(Strings.T("status_busy")); return false; }
            busy = true;
            bool finished;
            try { using (new AppAdapter.EditorForeground(activeApp)) finished = FinishActiveCore(reason); }
            finally { busy = false; }
            ApplyPendingRenames();
            return finished;
        }

        // From the document: wait for a running step (for example a live picture update) instead of ignoring the request.
        void FinishWhenFree(string reason, int attempt)
        {
            if (active == null) return;
            if (busy)
            {
                OleObject pending = active;
                if (attempt < 20) Later(250, delegate { if (active == pending) FinishWhenFree(reason, attempt + 1); });
                return;
            }
            bool returnFromTools = reason == "done button" && toolWindow != null && toolWindow.Visible &&
                Native.GetForegroundWindow() == toolWindow.Handle;
            if (returnFromTools) Native.TransferForeground(toolWindow.Handle, Handle);
            if (!FinishActive(reason)) return;
            // the user was working in the document: the keyboard stays there (Mnova's scripts take it while closing).
            // A figure left selected is safe: the page sends typing to a new line after it.
            FocusDocument();
        }

        static void Later(int ms, Action a)
        {
            Timer t = new Timer { Interval = Math.Max(1, ms) };
            t.Tick += delegate { t.Stop(); t.Dispose(); a(); };
            t.Start();
        }

        bool FinishActiveCore(string reason)
        {
            if (active == null) return true;
            OleObject o = active; AppAdapter app = activeApp;
            SetStatus(Strings.F("status_finishing", o.Info.Caption));
            Stopwatch sw = Stopwatch.StartNew();
            finishingObject = true;
            try
            {
                using (dock.GuardSaveForeground(app))
                {
                    if (app != null) app.CloseObject(o);
                    else { o.SaveBeforeClose(); o.Release(); }
                }
            }
            catch (Exception ex)
            {
                Log.Write("finish " + o.Info.Caption + " failed: " + ex.Message);
                string message = Strings.F("status_figure_save_failed", o.Info.Caption);
                SetStatus(message); Toast(message, "error");
                PostObjectState(o.Info.Id, "editing");
                return false;
            }
            finally { finishingObject = false; }
            active = null; activeApp = null;
            liveTimer.Stop();
            Log.Write("finish " + o.Info.Caption + " (" + reason + ") in " + sw.ElapsedMilliseconds + " ms");
            dock.Repaint(app);
            PostObjectState(o.Info.Id, "idle");
            dock.SetEditing(null, null);
            if (toolsWhileWriting && reason != "another figure opened")
            { toolsWhileWriting = false; ApplyWorkspaceLayout(); }
            if (project != null) project.WriteObjectList();
            SetStatus(Strings.F("status_finished", o.Info.Caption));
            QueueWordCopy();
            return true;
        }

        void LiveTick()
        {
            if (active == null || busy || activeApp == null) return;
            OleObject o = active;
            try
            {
                if (activeApp.PollsLivePreview && o.ServerWindowShown && !o.ClosedByServer) o.LivePull();
                else o.RetryPendingPreview();
                // keep the object's data on disk close behind the picture (protects against crashes)
                if (o.IsRunning && o.LastPreviewChange > o.LastDataSave && (DateTime.Now - o.LastSaveAttempt).TotalSeconds >= 5 && (DateTime.Now - o.LastPreviewChange).TotalSeconds >= 1.5)
                    o.SaveNow("autosave", true);
            }
            catch (Exception ex) { Log.Write("live update error: " + ex.Message); }
        }

        // ---------------- copies made inside the document ----------------
        void DuplicateObjects(Dictionary<string, object> message)
        {
            var reply = EditorHost.Msg("duplicatesDone");
            reply["requestId"] = Json.Str(message, "requestId");
            reply["ok"] = false;
            int generation = Json.Int(message, "gen");
            RwProject proj = project;
            if (proj == null || generation != docGen || !editorLoaded || closing || busy)
            {
                reply["error"] = Strings.T("status_busy");
                editor.Post(reply);
                return;
            }
            string batch = Path.Combine(proj.InternalDir, "figure-copy", Guid.NewGuid().ToString("N"));
            var stages = new List<string>();
            var files = new List<KeyValuePair<string, string>>();
            var copies = new List<ObjectInfo>();
            var reserved = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var ids = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            busy = true;
            try
            {
                Directory.CreateDirectory(batch);
                foreach (var pair in Json.List(message, "pairs"))
                {
                    string from = Json.Str(pair, "from"), to = Json.Str(pair, "to");
                    if (!ids.Add(to)) throw new IOException("Duplicate figure copy id: " + to);
                    ObjectInfo src = proj.FindObject(from, null);
                    if (src == null) throw new IOException(Strings.F("dlg_obj_missing", from));
                    Action<string> copyOle = null;
                    if (active != null && active.Info.Id == src.Id)
                    {
                        OleObject a = active;
                        if (!a.SaveNow("before copy", true)) throw new IOException(Strings.F("status_figure_save_failed", src.Caption));
                        copyOle = delegate(string path) { if (!a.CopyStorageTo(path)) throw new IOException("Could not copy the saved figure storage."); };
                    }
                    copies.Add(proj.PrepareDuplicate(src, to, Json.Str(pair, "toDir"), copyOle,
                        CreateFigureStage(batch, stages), files, reserved));
                }
                if (copies.Count == 0) throw new IOException("No figures to copy.");
                WordImportFiles.Publish(batch, files, new string[files.Count], false, delegate
                {
                    if (proj != project || generation != docGen || closing)
                        throw new IOException(Strings.T("import_project_changed"));
                });
                foreach (ObjectInfo copy in copies) proj.AddObject(copy);
                proj.WriteObjectList();
                reply["objects"] = copies.Select(copy => copy.ToEditorMeta()).ToArray();
                reply["ok"] = true;
                SetStatus(Strings.F("status_dup", string.Join(", ", copies.Select(copy => copy.DirName))));
            }
            catch (Exception ex)
            {
                Log.Write("copy failed: " + ex);
                SetStatus(ex.Message);
                reply["error"] = ex.Message;
                foreach (ObjectInfo copy in copies)
                {
                    // Publication can have created an empty target folder before a later file failed.
                    try { Directory.Delete(copy.Dir); } catch (IOException) { } catch (UnauthorizedAccessException) { }
                }
            }
            finally
            {
                foreach (string stage in stages) WordImportFiles.CleanStage(stage);
                WordImportFiles.CleanStage(batch);
                busy = false;
                editor.Post(reply);
            }
        }

        // ---------------- NMR data -> figures (drop on the document, File menu) ----------------
        // Decision D21 (M2): NMR data dropped on the DOCUMENT becomes a figure at the drop point. A copy of the data is
        // kept in data\ (verified, read-only), Mnova makes the figure without showing anything, double-click edits
        // it in Mnova. Data dropped on Mnova on the left stays plain Mnova (copy it there, paste it here).
        void OnDrop(Dictionary<string, object> m, CoreWebView2WebMessageReceivedEventArgs e, EditorHost source = null)
        {
            List<string> paths = new List<string>();
            int count = 0;
            List<string> kinds = new List<string>();
            try
            {
                IReadOnlyList<object> objs = e.AdditionalObjects;
                if (objs != null)
                    foreach (object o in objs)
                    {
                        count++;
                        string p = null, how = "?";
                        // The SDK wraps File objects; folder and file handles arrive as plain COM objects (first test:
                        // "0 path(s)"), so ask them through the runtime's interfaces.
                        CoreWebView2File f = o as CoreWebView2File;
                        if (f != null) { p = f.Path; how = "file"; }
                        else
                        {
                            IWebViewFileSystemHandle rh = o as IWebViewFileSystemHandle;
                            if (rh != null)
                            {
                                string hp; int kind;
                                if (rh.GetPath(out hp) == 0) p = hp;
                                how = rh.GetKind(out kind) == 0 && kind == 1 ? "folder handle" : "file handle";
                            }
                            else
                            {
                                IWebViewFile rf = o as IWebViewFile;
                                string fp;
                                if (rf != null) { if (rf.GetPath(out fp) == 0) p = fp; how = "raw file"; }
                                else
                                {
                                    CoreWebView2FileSystemHandle h = o as CoreWebView2FileSystemHandle;
                                    if (h != null) { p = h.Path; how = "wrapped handle"; }
                                    else how = o == null ? "null" : o.GetType().FullName;
                                }
                            }
                        }
                        kinds.Add(how);
                        if (string.IsNullOrEmpty(p)) continue;
                        bool dup = false;
                        foreach (string q in paths) if (string.Equals(q, p, StringComparison.OrdinalIgnoreCase)) dup = true;
                        if (!dup) paths.Add(p);
                    }
            }
            catch (Exception ex) { Log.Write("drop: could not read the dropped items: " + ex.Message); }
            Log.Write("drop (" + Json.Str(m, "via") + ", " + count + " object(s): " + string.Join(", ", kinds.ToArray()) + "): " + paths.Count + " path(s): " + string.Join(" | ", paths.ToArray()));
            if (paths.Count == 0) { Toast(Strings.T("status_drop_nothing"), "error"); SetStatus(Strings.T("status_drop_nothing")); return; }
            if (m.ContainsKey("archiveRun"))
            {
                m["action"] = "attachDrop"; m["run"] = Json.Str(m, "archiveRun");
                BeginInvoke((Action)delegate { HandleArchive(m, paths, source); });
                return;
            }
            BeginInvoke(new Action(delegate { MakeFigures(paths, "drop"); }));
        }

        void InsertDataDialog()
        {
            if (project == null) return;
            using (OpenFileDialog d = new OpenFileDialog())
            {
                d.Title = Strings.T("dlg_import_title"); d.Filter = Strings.T("dlg_import_filter"); d.Multiselect = true;
                if (d.ShowDialog(this) != DialogResult.OK) return;
                MakeFigures(new List<string>(d.FileNames), "menu");
            }
        }

        static readonly string[] PictureExts = { ".png", ".jpg", ".jpeg", ".gif", ".bmp", ".tif", ".tiff", ".webp" };
        static readonly string[] ChemDrawExts = { ".cdx", ".cdxml" };
        static readonly string[] DrawingExts = { ".vsdx", ".vsd", ".oggu" };
        static bool HasExt(string p, string[] exts) { return Array.IndexOf(exts, Path.GetExtension(p).ToLowerInvariant()) >= 0; }

        // Files dropped on the document or chosen in the File menu: NMR data (D21), pictures and ChemDraw files (D22).
        void MakeFigures(List<string> paths, string how)
        {
            if (project == null || !editorLoaded) { Box(Strings.T("dlg_need_project"), Program.ShortName); return; }
            if (busy) { SetStatus(Strings.T("status_busy")); Toast(Strings.T("status_busy"), "info"); return; }
            List<string> sets = new List<string>(), pictures = new List<string>(), structures = new List<string>(), unknown = new List<string>();
            foreach (string p in paths)
            {
                if (File.Exists(p) && HasExt(p, PictureExts)) { pictures.Add(p); continue; }
                if (File.Exists(p) && (HasExt(p, ChemDrawExts) || HasExt(p, DrawingExts))) { structures.Add(p); continue; }
                int before = sets.Count;
                RawData.FindDatasets(p, sets, 200);
                if (sets.Count == before) unknown.Add(Path.GetFileName(p.TrimEnd('\\')));
            }
            int total = sets.Count + pictures.Count + structures.Count;
            Log.Write("make figures (" + how + "): " + sets.Count + " NMR dataset(s), " + pictures.Count + " picture(s), " + structures.Count + " ChemDraw file(s)" +
                      (unknown.Count > 0 ? "; not usable: " + string.Join(", ", unknown.ToArray()) : ""));
            if (total == 0)
            {
                string msg = Strings.F("status_not_nmr", string.Join(", ", unknown.ToArray()));
                SetStatus(msg); Toast(msg, "error");
                return;
            }
            if (total > 6 && Box(Strings.F("dlg_many_datasets", total), Program.ShortName, MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return;
            MnovaAdapter mnova = AppAdapter.Get<MnovaAdapter>();
            if (sets.Count > 0)
            {
                if (mnova == null || !mnova.Installed) { Box(Strings.F("dlg_app_not_installed", "Mnova"), Program.ShortName); return; }
                if (mnova.HasModalDialog()) { Box(Strings.T("dlg_mnova_dialog_open"), Program.ShortName); return; }
            }
            bool wasRunning = mnova != null && mnova.IsRunning();
            busy = true;
            int made = 0, n = 0;
            string last = "";
            try
            {
                foreach (string set in sets)
                {
                    string label = DatasetLabel(set);
                    string text = total > 1 ? Strings.F("toast_making_n", ++n, total, label) : Strings.F("toast_making", label);
                    if (!wasRunning) text += Strings.T("toast_mnova_starting");
                    Toast(text, "busy"); SetStatus(text);
                    ObjectInfo o = MakeMnovaFigure(mnova, set, label);
                    if (o != null) { made++; last = o.Caption; }
                    // Mnova was started for this: put its window on the left instead of over everything
                    if (!wasRunning && mnova.IsRunning()) { dock.ShowApp(mnova, false, false); wasRunning = true; }
                }
                foreach (string pic in pictures)
                {
                    string text = total > 1 ? Strings.F("toast_inserting_n", ++n, total, Path.GetFileName(pic)) : Strings.F("toast_inserting", Path.GetFileName(pic));
                    Toast(text, "busy"); SetStatus(text);
                    ObjectInfo o = MakePictureFigure(pic);
                    if (o != null) { made++; last = o.Caption; }
                }
                foreach (string cdx in structures)
                {
                    string text = total > 1 ? Strings.F("toast_inserting_n", ++n, total, Path.GetFileName(cdx)) : Strings.F("toast_inserting", Path.GetFileName(cdx));
                    Toast(text, "busy"); SetStatus(text);
                    string ext = Path.GetExtension(cdx).ToLowerInvariant();
                    string kind = ext == ".oggu" ? "Origin" : (ext == ".vsd" || ext == ".vsdx") ? "Visio" : "ChemDraw";
                    ObjectInfo o = MakeDrawingFigure(cdx, kind);
                    if (o != null) { made++; last = o.Caption; }
                }
            }
            finally { busy = false; }
            FocusDocument();
            string done = made == 0 ? Strings.T("toast_made_none") : made == 1 ? Strings.F("toast_made_one", last) : Strings.F("toast_made_n", made);
            if (unknown.Count > 0) done += " " + Strings.F("status_not_nmr", string.Join(", ", unknown.ToArray()));
            Toast(done, made == 0 ? "error" : "info");
            SetStatus(done);
        }

        // One dataset (or .mnova file) -> one new Mnova figure inserted at the cursor. Null when it did not work.
        // Format 2: the raw data copy is FID-NMR-<project>\<original name>, the Mnova file MNOVA-NMR-<project>\<original
        // name>.mnova, the caption (= the figure's name) the original name; changing the caption renames both.
        ObjectInfo MakeMnovaFigure(MnovaAdapter mnova, string dataset, string label, bool insert = true)
        {
            Stopwatch sw = Stopwatch.StartNew();
            ObjectInfo info = null;
            string tmp = null;
            Action<string> log = delegate(string s) { Log.Write("[make " + label + "] " + s); };
            try
            {
                bool isMnovaFile = File.Exists(dataset) && dataset.EndsWith(".mnova", StringComparison.OrdinalIgnoreCase);
                DatasetInfo d = isMnovaFile ? null : RawData.Describe(dataset);
                string orig = isMnovaFile ? Path.GetFileNameWithoutExtension(dataset) : (d != null ? d.OrigName : Path.GetFileName(dataset));
                string name = Naming.Sanitize(orig);
                string caption = project.NextCaption();
                ImportResult raw = null;
                MnovaFileInfo fi;
                byte[] native;
                if (isMnovaFile)
                {
                    // a Mnova document: the figure gets its own copy, the file itself is only read
                    native = NativeSync.ReadFileShared(dataset);
                    fi = mnova.Describe(dataset, caption);
                    if (!fi.Ok) throw new Exception(fi.Error);
                }
                else
                {
                    if (d == null) throw new Exception(Strings.F("status_not_nmr", label));
                    ImportResult r = null;
                    Exception copyError = null;
                    RunPumped(delegate
                    {
                        try { r = project.V2 ? RawData.CopyInto(d, project.FidDir, Naming.WithOriginal(name, d.OrigName)) : RawData.ImportOrReuse(dataset, project.Dir); }
                        catch (Exception ex) { copyError = ex; }
                    });
                    if (copyError != null) throw new Exception(Strings.F("err_copy", copyError.Message));
                    if (r == null) throw new Exception(Strings.F("status_not_nmr", label));
                    if (r.Mismatches > 0) throw new Exception(Strings.F("err_copy_mismatch", r.Mismatches));
                    raw = r;
                    tmp = Path.Combine(AppPaths.MnovaDir, "make-" + Guid.NewGuid().ToString("N").Substring(0, 12) + ".mnova");
                    fi = mnova.MakeFigureFile(raw.OpenPath, tmp, caption);
                    if (!fi.Ok) throw new Exception(fi.Error);
                    if (!File.Exists(tmp) || new FileInfo(tmp).Length == 0) throw new Exception("Mnova did not write the figure file");
                    native = File.ReadAllBytes(tmp);
                }
                long tMnova = sw.ElapsedMilliseconds;
                info = project.NewObject(caption);
                info.Kind = "Mnova";
                info.OrigName = orig;
                if (project.V2) { info.Name = name; project.AssignNativeFile(info, name.Length > 0 ? name : info.FileBase); }
                else info.NativeName = ObjectInfo.SafeName(caption) + ".mnova";
                // Mnova opens a hidden document to draw and save the object (named, so it can be told apart in Mnova)
                string hostName = "rw-make " + info.ShortId;
                byte[] emf;
                using (new AppAdapter.EditorForeground(mnova)) emf = NativeSync.CreateMnovaObject(info.OlePath, native, log, hostName);
                if (emf == null) throw new Exception(Strings.T("err_mnova_draw"));
                byte[] saved = NativeSync.ReadStreamOfFile(info.OlePath, NativeSync.StreamFor("Mnova")) ?? native;
                NativeSync.WriteFileInPlace(info.NativePath, saved);
                info.NativeSha1 = NativeSync.Sha1(saved);
                info.PreviewSha1 = NativeSync.WritePreview(info.Dir, emf, 1600);
                info.PreviewEmfSha1 = NativeSync.Sha1(emf);
                info.PageCount = fi.Pages;
                info.Source = isMnovaFile ? dataset : raw.Source;
                if (raw != null)
                {
                    if (project.V2) info.RawCopies.Add(new RawCopy(project.Rel(raw.Dest), d.OrigName));
                    else info.RawData = RawData.Rel(raw.Dest, project.Dir);
                }
                info.Touch("ESI (made from " + (isMnovaFile ? "a Mnova file" : "raw data") + ")");
                info.Save();
                project.AddObject(info);
                project.WriteObjectList();
                if (insert)
                {
                    Dictionary<string, object> m = EditorHost.Msg("insertFigure");
                    m["markdown"] = info.FigureMarkdown(ObjectInfo.EscapeMd(orig)); m["objects"] = new object[] { info.ToEditorMeta() };
                    editor.Post(m);
                }
                if (isMnovaFile && insert)
                {
                    // like a paste: keep the raw data its spectra came from, if it is on this computer
                    info.DataFound.AddRange(fi.DataFiles);
                    KeepRawData(info);
                }
                Log.Write("made " + info.Caption + " from " + dataset + " -> " + info.NativeLink + (raw != null ? ", data " + (raw.InProject ? "already in the project" : raw.Reused ? "copied before" : "copied") + " (" + (project.V2 ? project.Rel(raw.Dest) : info.RawData) + ")" : "") +
                          ": " + info.PageCount + " page(s), Mnova " + tMnova + " ms, total " + sw.ElapsedMilliseconds + " ms");
                return info;
            }
            catch (Exception ex)
            {
                Log.Write("make figure from " + dataset + " failed: " + ex);
                if (info != null) RemoveFailedObject(info);
                Box(Strings.F("dlg_make_failed", label, ex.Message), Program.ShortName);
                return null;
            }
            finally { if (tmp != null) { try { File.Delete(tmp); } catch { } } }
        }

        // "jmz-1031-C-c/12", "sample.fid", "spectrum" (.jdf / .mnova without extension)
        static string DatasetLabel(string dataset)
        {
            DatasetInfo d = File.Exists(dataset) && dataset.EndsWith(".mnova", StringComparison.OrdinalIgnoreCase) ? null : RawData.Describe(dataset);
            if (d != null) return d.Label;
            return Path.GetFileNameWithoutExtension(dataset.TrimEnd('\\'));
        }

        // A picture file dropped on the document (D22): the original is kept as IMAGE-<project>\ORIGINAL-IMAGE-<project>\
        // <original name>.<ext>; the caption is its name ("<name>-<original name>.<ext>" after a rename).
        ObjectInfo MakePictureFigure(string path, bool insert = true)
        {
            ObjectInfo info = null;
            try
            {
                string orig = Path.GetFileNameWithoutExtension(path);
                info = project.NewObject(project.NextCaption());
                info.Kind = "Image";
                info.OrigName = orig;
                info.Source = path;
                if (project.V2) info.Name = Naming.Sanitize(orig);
                StorePicture(info, NativeSync.ReadFileShared(path), Path.GetExtension(path).ToLowerInvariant(), Naming.WithOriginal(info.Name, orig));
                InsertNewFigure(info, ObjectInfo.EscapeMd(orig), "picture " + path, insert);
                return info;
            }
            catch (Exception ex)
            {
                Log.Write("picture " + path + " not inserted: " + ex);
                if (info != null) RemoveFailedObject(info);
                Box(Strings.F("dlg_make_failed", Path.GetFileName(path), ex.Message), Program.ShortName);
                return null;
            }
        }

        // A picture pasted with Ctrl+V (for example a screenshot): no original name; the caption names it later.
        void PastePicture()
        {
            if (busy) { SetStatus(Strings.T("status_busy")); return; }
            if (project == null || !editorLoaded) { Box(Strings.T("dlg_need_project"), Program.ShortName); return; }
            byte[] png = ClipboardPng();
            if (png == null) { SetStatus(Strings.T("status_paste_not_object")); return; }
            busy = true;
            ObjectInfo info = null;
            try
            {
                info = project.NewObject(project.NextCaption());
                info.Kind = "Image";
                info.Source = "clipboard";
                StorePicture(info, png, ".png", info.FileBase);
                InsertNewFigure(info, "", "pasted picture");
            }
            catch (Exception ex)
            {
                Log.Write("picture paste failed: " + ex);
                if (info != null) RemoveFailedObject(info);
                Box(Strings.F("dlg_paste_failed", ex.Message), Program.ShortName);
            }
            finally { busy = false; }
            FocusDocument();
        }

        static bool ClipboardHasOnlyPicture()
        {
            try
            {
                IDataObject d = Clipboard.GetDataObject();
                if (d == null) return false;
                bool pic = d.GetDataPresent("PNG") || d.GetDataPresent(DataFormats.Bitmap) || d.GetDataPresent(DataFormats.Dib);
                bool text = d.GetDataPresent(DataFormats.UnicodeText) || d.GetDataPresent(DataFormats.Html) || d.GetDataPresent(DataFormats.Rtf);
                return pic && !text;
            }
            catch { return false; }
        }

        static byte[] ClipboardPng()
        {
            try
            {
                IDataObject d = Clipboard.GetDataObject();
                if (d == null) return null;
                MemoryStream ms = d.GetData("PNG") as MemoryStream;
                if (ms != null && ms.Length > 8) return ms.ToArray();
                using (Image img = Clipboard.GetImage())
                {
                    if (img == null) return null;
                    using (MemoryStream o = new MemoryStream()) { img.Save(o, System.Drawing.Imaging.ImageFormat.Png); return o.ToArray(); }
                }
            }
            catch (Exception ex) { Log.Write("clipboard picture: " + ex.Message); return null; }
        }

        // The picture's own file (format 2: in ORIGINAL-IMAGE-<project>, read-only like raw data) and its preview.
        void StorePicture(ObjectInfo info, byte[] data, string ext, string baseName)
        {
            string target;
            if (project.V2)
            {
                Directory.CreateDirectory(project.ImageOriginalDir);
                target = Naming.FreeFile(project.ImageOriginalDir, baseName.Length > 0 ? baseName : info.FileBase, ext, null);
                File.WriteAllBytes(target, data);
                if (NativeSync.Sha1(File.ReadAllBytes(target)) != NativeSync.Sha1(data)) throw new IOException("the copy of the picture does not match the original");
                File.SetAttributes(target, File.GetAttributes(target) | FileAttributes.ReadOnly);
                info.NativeFile = project.Rel(target);
            }
            else
            {
                target = Path.Combine(info.Dir, "original" + ext);
                File.WriteAllBytes(target, data);
            }
            info.NativeName = Path.GetFileName(target);
            info.NativeSha1 = NativeSync.Sha1(data);
            // the page shows the usual web formats as they are; TIFF (and anything else) as a PNG
            string preview;
            if (ext == ".png" || ext == ".jpg" || ext == ".jpeg" || ext == ".gif" || ext == ".webp" || ext == ".bmp")
            {
                preview = "preview" + ext;
                File.WriteAllBytes(Path.Combine(info.Dir, preview), data);
                info.PreviewSha1 = NativeSync.Sha1(data);
            }
            else
            {
                preview = "preview.png";
                using (MemoryStream ms = new MemoryStream(data))
                using (Image img = Image.FromStream(ms))
                {
                    int w = img.Width, h = img.Height;
                    if (w > 2400) { h = Math.Max(1, h * 2400 / w); w = 2400; }
                    using (Bitmap bmp = new Bitmap(img, new Size(w, h)))
                    using (MemoryStream o = new MemoryStream())
                    {
                        bmp.Save(o, System.Drawing.Imaging.ImageFormat.Png);
                        File.WriteAllBytes(Path.Combine(info.Dir, preview), o.ToArray());
                        info.PreviewSha1 = NativeSync.Sha1(o.ToArray());
                    }
                }
            }
            info.PreviewFile = preview;
        }

        // A ChemDraw file dropped on the document (D22): ChemDraw reads it into a new embedded structure; the original
        // is kept in ORIGINAL-STRUCTURE-<project>, the structure to edit is CHEMDRAW-STRUCTURE-<project>\<name>.cdx.
        ObjectInfo MakeChemDrawFigure(string path)
        {
            return MakeDrawingFigure(path, "ChemDraw");
        }

        ObjectInfo MakeDrawingFigure(string path, string kind, bool insert = true)
        {
            ObjectInfo info = null;
            try
            {
                AppAdapter app = AppAdapter.ForKind(kind);
                var drawing = app as DrawingAdapter;
                if (app == null || !(drawing != null ? drawing.AvailableForFileImport : app.Installed))
                    throw new Exception(Strings.F("dlg_app_not_installed", kind));
                string orig = Path.GetFileNameWithoutExtension(path);
                info = project.NewObject(project.NextCaption());
                info.Kind = kind;
                info.OrigName = orig;
                info.Source = path;
                if (project.V2)
                {
                    info.Name = Naming.Sanitize(orig);
                    string originals = kind == "ChemDraw" ? project.StructureOriginalDir : Path.Combine(project.KindDir(kind), "Originals");
                    Directory.CreateDirectory(originals);
                    string keep = Naming.FreeFile(originals, Naming.WithOriginal(info.Name, orig), Path.GetExtension(path).ToLowerInvariant(), null);
                    byte[] data = NativeSync.ReadFileShared(path);
                    File.WriteAllBytes(keep, data);
                    File.SetAttributes(keep, File.GetAttributes(keep) | FileAttributes.ReadOnly);
                    info.OriginalFile = project.Rel(keep);
                    project.AssignNativeFile(info, info.Name.Length > 0 ? info.Name : info.FileBase);
                }
                OleObject o = new OleObject(this, info);
                try
                {
                    bool ok;
                    using (new AppAdapter.EditorForeground(app)) ok = o.CreateFromFile(path);
                    if (!ok || o.Kind != kind)
                        throw new IOException(ok ? kind + ": unexpected object class " + o.Kind : kind + ": " + Path.GetFileName(path));
                    string src; byte[] emf = o.TryGetEmf(out src);
                    if (emf != null) o.ApplyPreview(emf, "made from a file");
                }
                finally { o.Release(); }
                if (string.IsNullOrEmpty(info.PreviewSha1)) throw new IOException(Strings.F("status_preview_write_failed", info.Caption));
                InsertNewFigure(info, ObjectInfo.EscapeMd(orig), kind + " file " + path, insert);
                return info;
            }
            catch (Exception ex)
            {
                Log.Write(kind + " file " + path + " not inserted: " + ex);
                if (info != null) RemoveFailedObject(info);
                Box(Strings.F("dlg_make_failed", Path.GetFileName(path), ex.Message), Program.ShortName);
                return null;
            }
        }

        void InsertNewFigure(ObjectInfo info, string captionText, string what, bool insert = true)
        {
            info.Touch("ESI (" + what + ")");
            info.Save();
            project.AddObject(info);
            project.WriteObjectList();
            if (!insert) return;
            Dictionary<string, object> m = EditorHost.Msg("insertFigure");
            m["markdown"] = info.FigureMarkdown(captionText); m["objects"] = new object[] { info.ToEditorMeta() };
            editor.Post(m);
            Log.Write("inserted " + info.Caption + " (" + info.Kind + ", " + what + ") -> " + info.NativeLink);
        }

        // A figure that could not be made leaves nothing behind (its own folder and the files just made for it).
        void RemoveFailedObject(ObjectInfo info)
        {
            project.Objects.Remove(info.Id);
            try { Directory.Delete(info.Dir, true); } catch { }
            if (info.Layout >= 2)
            {
                foreach (string rel in new string[] { info.NativeFile, info.OriginalFile })
                {
                    if (string.IsNullOrEmpty(rel)) continue;
                    try { string f = project.Abs(rel); if (File.Exists(f)) { File.SetAttributes(f, FileAttributes.Normal); File.Delete(f); } } catch { }
                }
            }
        }

        // Pasted Mnova figure: copy the datasets its spectra came from into the project (only those that are on this
        // computer and not already in it). Format 2: FID-NMR-<project>\<name>-<original name>, one copy per figure.
        // Returns how many datasets are now kept for it.
        int KeepRawData(ObjectInfo info)
        {
            if (project == null || info.DataFound.Count == 0) return 0;
            List<string> sets = new List<string>(), rels = new List<string>(), sources = new List<string>();
            foreach (string src in info.DataFound)
            {
                string ds = MnovaAdapter.DatasetPathFor(src);
                if (ds == null) { Log.Write(info.Caption + ": data file not on this computer: " + src); continue; }
                bool dup = false;
                foreach (string s in sets) if (string.Equals(s, ds, StringComparison.OrdinalIgnoreCase)) dup = true;
                if (!dup) sets.Add(ds);
            }
            if (sets.Count == 0) return 0;
            SetStatus(Strings.T("status_copying_raw"));
            foreach (string ds in sets)
            {
                ImportResult r = null; Exception err = null;
                DatasetInfo d = RawData.Describe(ds);
                if (d == null) { Log.Write(info.Caption + ": " + ds + " is not raw data ESI can keep"); continue; }
                if (project.V2 && RawData.IsInside(ds, project.Dir))
                {
                    // already in the project (for example the copy of a figure made from dropped data): use it
                    string top = TopFolderUnder(ds, project.FidDir) ?? ds;
                    info.RawCopies.Add(new RawCopy(project.Rel(top), d.OrigName));
                    rels.Add(project.Rel(top)); sources.Add(ds);
                    continue;
                }
                RunPumped(delegate
                {
                    try { r = project.V2 ? RawData.CopyInto(d, project.FidDir, Naming.WithOriginal(info.Name, d.OrigName)) : RawData.ImportOrReuse(ds, project.Dir); }
                    catch (Exception ex) { err = ex; }
                });
                if (err != null) { Log.Write(info.Caption + ": raw data not copied (" + ds + "): " + err.Message); continue; }
                if (r == null) { Log.Write(info.Caption + ": " + ds + " is not raw data ESI can keep"); continue; }
                if (r.Mismatches > 0) { Log.Write(info.Caption + ": copy of " + ds + " has " + r.Mismatches + " mismatching file(s)"); continue; }
                string rel = project.V2 ? project.Rel(r.Dest) : RawData.Rel(r.Dest, project.Dir);
                if (project.V2) info.RawCopies.Add(new RawCopy(rel, d.OrigName));
                rels.Add(rel);
                sources.Add(r.Source);
            }
            info.DataFound.Clear();
            if (rels.Count == 0) return 0;
            if (!project.V2) info.RawData = string.Join("; ", rels.ToArray());
            info.Source = string.Join("; ", sources.ToArray());
            info.Save();
            Log.Write(info.Caption + ": raw data kept in the project: " + string.Join("; ", rels.ToArray()));
            return rels.Count;
        }

        // The folder directly under 'parent' that contains 'path' (null when path is not under parent).
        static string TopFolderUnder(string path, string parent)
        {
            string p = Path.GetFullPath(path), d = Path.GetFullPath(parent).TrimEnd('\\') + "\\";
            if (!p.StartsWith(d, StringComparison.OrdinalIgnoreCase)) return null;
            string rest = p.Substring(d.Length);
            int i = rest.IndexOf('\\');
            return d + (i < 0 ? rest : rest.Substring(0, i));
        }

        // Data dropped straight onto Mnova never reaches us: ask Mnova which data its documents use and copy what is
        // outside the project into it (read-only, verified, once per dataset).
        void RescueExternalData()
        {
            if (project == null || busy) return;
            MnovaAdapter mnova = AppAdapter.Get<MnovaAdapter>();
            if (mnova == null || !mnova.IsRunning()) return;
            busy = true;
            try
            {
                List<string> paths = new List<string>();
                foreach (string src in mnova.FindExternalData(project.DataDir))
                {
                    string ds = MnovaAdapter.DatasetPathFor(src);
                    if (ds != null && !paths.Contains(ds) && !RawData.IsInside(ds, project.Dir)) paths.Add(ds);
                }
                Log.Write("rescue: " + paths.Count + " dataset(s) outside the project");
                int copied = 0;
                foreach (string ds in paths)
                {
                    ImportResult r = null; Exception err = null;
                    RunPumped(delegate { try { r = project.V2 ? RawData.KeepOnce(ds, project) : RawData.ImportOrReuse(ds, project.Dir); } catch (Exception ex) { err = ex; } });
                    if (err != null) Log.Write("rescue: " + ds + " not copied: " + err.Message);
                    else if (r != null && r.Mismatches == 0) copied++;
                }
                SetStatus(Strings.F("status_rescued", copied));
            }
            finally { busy = false; }
        }

        // ---------------- names: the caption under a figure is its name (D22) ----------------
        // A changed caption renames the figure's files 2.5 s after the typing stops; a figure being edited is renamed
        // when its editing ends.
        readonly Dictionary<string, string> pendingNames = new Dictionary<string, string>();
        Timer renameTimer;

        void OnCaptions(List<Dictionary<string, object>> caps)
        {
            if (project == null || caps == null) return;
            bool listChanged = false;
            foreach (Dictionary<string, object> c in caps)
            {
                ObjectInfo o = project.FindObject(Json.Str(c, "id"), null);
                if (o == null) continue;
                // the label as the document shows it ("Scheme 2"), for messages and the object list (D23)
                string cap = Json.Str(c, "caption").Trim();
                if (cap.Length > 0 && cap.Length <= 60 && cap != o.Caption)
                {
                    o.Caption = cap;
                    try { o.Save(); listChanged = true; } catch (Exception ex) { Log.Write("caption " + cap + ": " + ex.Message); }
                }
                // a name set by hand is left alone, unless it is a part of the caption the page follows (D24)
                if (!project.V2 || o.Layout < 2 || (o.NameFixed && Json.Str(c, "mode") != "part")) continue;
                string text = Json.Str(c, "name"); if (text.Length == 0) text = Json.Str(c, "text");
                string name = Naming.Sanitize(text);
                if (name.Length == 0 || name == o.Name) { pendingNames.Remove(o.Id); continue; }
                pendingNames[o.Id] = name;
            }
            if (listChanged) { try { project.WriteObjectList(); } catch { } }
            if (pendingNames.Count == 0) return;
            StartRenameTimer();
        }

        void StartRenameTimer()
        {
            if (renameTimer == null)
            {
                renameTimer = new Timer { Interval = 2500 };
                renameTimer.Tick += delegate { renameTimer.Stop(); ApplyPendingRenames(); };
            }
            renameTimer.Stop(); renameTimer.Start();
        }

        // Right-click menu: a name chosen by hand; caption changes no longer rename this figure's files.
        void SetManualName(string id, string text)
        {
            if (project == null) return;
            ObjectInfo o = project.FindObject(id, null);
            string name = Naming.Sanitize(text);
            if (o == null || name.Length == 0) return;
            o.NameFixed = true;
            try { o.Save(); } catch { }
            Log.Write(o.Caption + ": name set by hand: \"" + name + "\"");
            if (!project.V2 || o.Layout < 2) { PostObjectFile(o); return; }
            if (name == o.Name) { pendingNames.Remove(o.Id); PostObjectFile(o); SetStatus(Strings.F("status_name_fixed", o.Caption, name)); return; }
            pendingNames[o.Id] = name;
            PostObjectFile(o);
            if (busy) StartRenameTimer(); else ApplyPendingRenames();
        }

        // Right-click menu: the file name follows the caption again (the caption's current name is applied).
        void FollowCaption(string id, string text)
        {
            if (project == null) return;
            ObjectInfo o = project.FindObject(id, null);
            if (o == null) return;
            o.NameFixed = false;
            try { o.Save(); } catch { }
            Log.Write(o.Caption + ": name follows the caption again");
            string name = Naming.Sanitize(text);
            if (!project.V2 || o.Layout < 2 || name.Length == 0 || name == o.Name) { PostObjectFile(o); SetStatus(Strings.F("status_name_follows", o.Caption)); return; }
            pendingNames[o.Id] = name;
            PostObjectFile(o);
            if (busy) StartRenameTimer(); else ApplyPendingRenames();
        }

        // Right-click menu: the figure's editable file selected in File Explorer.
        void RevealFile(string id)
        {
            if (project == null) return;
            ObjectInfo o = project.FindObject(id, null);
            if (o == null) return;
            try
            {
                string f = o.NativePath;
                if (File.Exists(f)) Process.Start("explorer.exe", "/select,\"" + f + "\"");
                else if (Directory.Exists(o.Dir)) Process.Start("explorer.exe", "\"" + o.Dir + "\"");
            }
            catch (Exception ex) { SetStatus(ex.Message); }
        }

        // Right-click menu "Paste": a figure from Mnova / ChemDraw or a picture as with Ctrl+V, otherwise the text.
        void MenuPaste()
        {
            if (ClipboardPasteHook()) return;
            string t = "";
            try { if (Clipboard.ContainsText()) t = Clipboard.GetText(); } catch { }
            if (t.Length == 0) return;
            Dictionary<string, object> m = EditorHost.Msg("insertText");
            m["text"] = t;
            editor.Post(m);
        }

        void ApplyPendingRenames()
        {
            if (project == null || pendingNames.Count == 0) return;
            if (busy) { if (renameTimer != null) { renameTimer.Stop(); renameTimer.Start(); } return; }
            foreach (KeyValuePair<string, string> kv in new List<KeyValuePair<string, string>>(pendingNames))
            {
                ObjectInfo o;
                if (!project.Objects.TryGetValue(kv.Key, out o)) { pendingNames.Remove(kv.Key); continue; }
                if (active != null && active.Info.Id == o.Id) { SetStatus(Strings.F("status_rename_later", o.Caption)); continue; }
                pendingNames.Remove(kv.Key);
                RenameObject(o, kv.Value);
            }
        }

        void RenameObject(ObjectInfo o, string name)
        {
            List<string> renamed = new List<string>();
            string oldName = o.Name;
            try
            {
                o.Name = name;
                // the editable file (a picture's is its own original: "<name>-<original name>.<ext>")
                string cur = o.NativePath;
                if (File.Exists(cur))
                {
                    string baseName = o.IsPicture ? Naming.WithOriginal(name, o.OrigName) : name;
                    string target = Naming.FreeFile(Path.GetDirectoryName(cur), baseName, Path.GetExtension(cur), cur);
                    if (!SamePath(target, cur)) { File.Move(cur, target); o.NativeFile = project.Rel(target); o.NativeName = Path.GetFileName(target); renamed.Add(o.NativeName); }
                }
                // the original of a dropped ChemDraw file
                string origPath = o.OriginalPath;
                if (!o.IsPicture && origPath != null && File.Exists(origPath))
                {
                    string target = Naming.FreeFile(Path.GetDirectoryName(origPath), Naming.WithOriginal(name, o.OrigName), Path.GetExtension(origPath), origPath);
                    if (!SamePath(target, origPath)) { File.Move(origPath, target); o.OriginalFile = project.Rel(target); renamed.Add(Path.GetFileName(target)); }
                }
                // raw data copies in FID-NMR-<project> that belong to this figure only
                foreach (RawCopy rc in o.RawCopies)
                {
                    if (!RawData.IsInside(project.Abs(rc.Rel), project.FidDir)) continue;
                    if (SharedCopy(o, rc.Rel)) { Log.Write(o.Caption + ": " + rc.Rel + " is shared with another figure; not renamed"); continue; }
                    string nr = RawData.RenameCopy(project, rc, Naming.WithOriginal(name, rc.Orig));
                    if (nr != rc.Rel) { rc.Rel = nr; renamed.Add(Path.GetFileName(nr)); }
                }
                o.Touch("ESI (renamed after its caption)");
                o.Save();
                project.WriteObjectList();
                PostObjectFile(o);
                if (renamed.Count > 0) SetStatus(Strings.F(o.NameFixed ? "status_renamed_manual" : "status_renamed", o.Caption, string.Join("、", renamed.ToArray())));
                Log.Write("rename " + o.Caption + " -> \"" + name + "\": " + (renamed.Count > 0 ? string.Join(" | ", renamed.ToArray()) : "nothing to move"));
            }
            catch (Exception ex)
            {
                // usually a file held open by another program: what moved is recorded, the rest is tried again the
                // next time renames are applied (after the next caption change, editing or closing the project)
                Log.Write("rename " + o.Caption + " failed: " + ex);
                o.Name = oldName;   // not done yet: the same caption still counts as a change
                try { o.Save(); } catch { }
                try { project.WriteObjectList(); PostObjectFile(o); } catch { }
                pendingNames[o.Id] = name;
                SetStatus(Strings.F("status_rename_failed", o.Caption, ex.Message));
            }
        }

        bool SharedCopy(ObjectInfo o, string rel)
        {
            foreach (ObjectInfo x in project.Objects.Values)
            {
                if (x == o) continue;
                foreach (RawCopy rc in x.RawCopies) if (string.Equals(rc.Rel, rel, StringComparison.OrdinalIgnoreCase)) return true;
            }
            return false;
        }

        static bool SamePath(string a, string b) { return string.Equals(Path.GetFullPath(a), Path.GetFullPath(b), StringComparison.OrdinalIgnoreCase); }

        // The figure's identity line in the document names its editable file.
        void PostObjectFile(ObjectInfo o)
        {
            Dictionary<string, object> m = EditorHost.Msg("objectFile");
            m["id"] = o.Id; m["file"] = o.NativeLink; m["name"] = o.Name; m["fixed"] = o.NameFixed;
            editor.Post(m);
            m["gen"]=docGen;
            if(archiveReady && archiveGeneration==docGen)archiveHost.Post(m);
        }

        // Mnova keeps a hidden document for every figure it drew or rebuilt for us ("ESI - rw-make <id>"). They are NOT
        // closed by script: that cannot work and closed the user's own active Mnova document instead (Jenny's computer,
        // 2026-11-16, see rw_mnova.qs). They disappear when Mnova quits; Mnova does not ask anything about them.

        // Work that only touches files (copying raw data) runs on a helper thread; the window keeps painting.
        static void RunPumped(Action work)
        {
            System.Threading.Thread t = new System.Threading.Thread(delegate() { work(); });
            t.IsBackground = true;
            t.Start();
            while (!t.Join(20)) Application.DoEvents();
        }

        // The keyboard back into the document (after a paste or new figures the user goes on writing).
        void FocusDocument()
        {
            try { if (Form.ActiveForm == this || Native.GetForegroundWindow() == Handle) editor.View.Focus(); } catch { }
        }

        // A short message at the top of the document ("busy" stays until replaced).
        void Toast(string text, string kind)
        {
            Dictionary<string, object> m = EditorHost.Msg("toast");
            m["text"] = text ?? ""; m["kind"] = kind ?? "";
            editor.Post(m);
        }

        // the document's text from its file; when the file cannot be read (the folder is gone), the last text known
        string ReadDocumentOrCopy()
        {
            try
            {
                bool pendingChoice;
                string markdown = project.ReadDocumentForEditor(out pendingChoice);
                if (pendingChoice) unsavedOnDisk = true;
                return markdown;
            }
            catch (Exception ex)
            {
                Log.Write("document: could not read " + project.DocumentPath + ": " + ex.Message);
                if (!Directory.Exists(project.Dir)) FolderGone(recoveredText ?? editorSaved ?? "");
                return recoveredText ?? editorSaved;
            }
        }

        // ---------------- language ----------------
        void SetLanguage(string setting)
        {
            Settings.Current.Language = setting;
            Settings.Current.Save();
            Strings.Apply(setting);
            ApplyTexts();
            if (project == null) { ShowWelcome(); return; }
            // The editor owns the current draft, including while a disk conflict is being resolved.
            var message = EditorHost.Msg("lang");
            message["lang"] = Strings.Lang;
            editor.Post(message);
            if (archiveReady) archiveHost.Post(message);
        }

        // ---------------- window ----------------
        protected override void WndProc(ref Message m)
        {
            base.WndProc(ref m);
            if (m.Msg == 0x007e && IsHandleCreated && !IsDisposed) BeginInvoke((Action)ApplyWorkspaceLayout);
            if (m.Msg == Native.WM_DPICHANGED) BeginInvoke(new Action(delegate { ApplySplit(); dock.Reposition(true); }));
        }

        async void CloseWhenIdle()
        {
            closeWhenIdle = true;
            SetStatus(Strings.T("status_close_wait"));
            while (busy && !IsDisposed) await Task.Delay(100);
            closeWhenIdle = false;
            if (!IsDisposed && !closing) Close();
        }

        async void CloseAfterSave()
        {
            if (closing || IsDisposed) return;
            closing = true;
            dock.Enabled = false;
            try
            {
                if (await CloseProjectAsync())
                {
                    SetStatus(Strings.T("status_closing_tools"));
                    await dock.CloseStartedToolsAsync();
                    closeReady = true;
                    Close();
                    return;
                }
            }
            catch (Exception ex) { Log.Write("closing: " + ex); SetStatus(ex.Message); }
            closing = false;
            dock.Enabled = true;
            if (wordCopyPending) ArmWordCopy(900);
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (leavingProject || (closing && !closeReady)) { e.Cancel = true; return; }
            if (busy && e.CloseReason == CloseReason.UserClosing)
            {
                e.Cancel = true;
                if (!closeWhenIdle) CloseWhenIdle();
                return;
            }
            if (!closeReady && e.CloseReason == CloseReason.UserClosing)
            {
                e.Cancel = true;
                BeginInvoke((Action)CloseAfterSave);
                return;
            }
            closing = true;
            try
            {
                if (project != null)
                {
                    if (!PrepareProjectClose()) { closing = false; e.Cancel = true; return; }
                    DetachProject();
                }
            }
            catch (Exception ex)
            {
                closing = false; e.Cancel = true;
                Log.Write("closing: " + ex.Message); SetStatus(ex.Message);
                return;
            }
            try { dock.ReleaseAll(); } catch (Exception ex) { Log.Write("closing: release failed: " + ex.Message); }
            Settings s = Settings.Current;
            s.WindowMaximized = WindowState == FormWindowState.Maximized;
            // RestoreBounds of a maximized window came back as 18416 x 9733 (first test): use the last normal bounds we saw
            if (WindowState == FormWindowState.Normal) lastNormalBounds = Bounds;
            if (lastNormalBounds.Width > 0) { s.WindowX = lastNormalBounds.X; s.WindowY = lastNormalBounds.Y; s.WindowW = lastNormalBounds.Width; s.WindowH = lastNormalBounds.Height; }
            s.Save();
            Log.Write("closed");
            base.OnFormClosing(e);
        }
    }
}
