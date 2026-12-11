// ESI (Editor Supporting Information) - the left side: the real Mnova / ChemDraw main window is "pinned" over this area.
// Pinning (verified rounds 1-7): the program keeps its own top-level window (menus, toolbars, dialogs untouched);
// we only remove its caption and frame, make it owned by our main window and keep it exactly over the area.
// Its floating panels are kept inside the area. Releasing restores style, owner and placement.
// If our program dies, the guard process (WindowGuard) restores the windows from the record file. C# 5.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace ResearchWorkspace
{
    public class AppDock : UserControl
    {
        class Pin
        {
            public AppAdapter App; public IntPtr Hwnd; public uint Pid;
            public IntPtr Style, ExStyle, Owner;
            public Native.WINDOWPLACEMENT Placement;
            public Rectangle RequestedBounds;
            public DateTime RetryLayoutAt;
        }

        public readonly Panel Area;
        readonly Panel header;
        readonly FlowLayoutPanel tabsPanel, buttonsPanel;
        readonly Label statusLabel, placeholder;
        readonly Button btnDone, btnRelease, btnTools;
        readonly ContextMenuStrip toolsMenu;
        readonly ToolStripMenuItem toolsDone, toolsRelease;
        readonly Dictionary<AppAdapter, Button> tabs = new Dictionary<AppAdapter, Button>();
        readonly Button archiveTab;
        readonly ToolStripMenuItem archiveItem;
        internal bool ArchiveSelected { get; private set; }
        internal event Action ArchiveRequested;
        internal event Action ArchiveHidden;
        readonly Dictionary<AppAdapter, ToolStripMenuItem> toolTabs = new Dictionary<AppAdapter, ToolStripMenuItem>();
        readonly List<Pin> pins = new List<Pin>();
        readonly HashSet<IntPtr> movedPanels = new HashSet<IntPtr>();
        // where a program's floating panel was before we moved it; put back when the program is released
        readonly Dictionary<IntPtr, RECT> panelHome = new Dictionary<IntPtr, RECT>();
        readonly Form owner;
        readonly Timer timer, procTimer, launchTimer, layoutTimer;
        AppAdapter front, waitingFor;
        AppAdapter.EditorForeground launchForeground;
        ToolActivation launchActivation;
        DateTime waitUntil, launchSettledAt;
        DateTime checkLayoutUntil;
        bool refreshFrame, layoutPanels;
        string editingText = "";
        // the program's processes seen so far, and processes that appeared after it was pinned (when, by app): a short-lived
        // one is the program started again from the desktop handing over to the running one (D27, Jenny 2026-11-16)
        readonly Dictionary<AppAdapter, HashSet<uint>> seenPids = new Dictionary<AppAdapter, HashSet<uint>>();
        readonly Dictionary<uint, DateTime> newcomers = new Dictionary<uint, DateTime>();
        readonly HashSet<uint> ownWindow = new HashSet<uint>();
        static readonly uint MyPid = (uint)System.Diagnostics.Process.GetCurrentProcess().Id;
        readonly Dictionary<AppAdapter, DateTime> handedOver = new Dictionary<AppAdapter, DateTime>();
        // windows let go while our window is minimized (see Park), and those on their way back (see Unpark)
        class Parked { public Pin Old; public bool WasFront; public DateTime Since; }
        readonly List<Parked> parked = new List<Parked>();
        readonly List<Parked> restoring = new List<Parked>();
        readonly Timer restoreTimer;
        // which window is in front, followed through a window event (ESI 0.2, handover 10.1-1)
        readonly Native.WinEventProc fgProc;   // kept here: Windows calls it for as long as the hook exists
        IntPtr fgHook, lastFg;
        uint lastFgPid;
        string restoredNote;   // shown in the status line once the windows on their way back are pinned again

        public event Action DoneClicked;
        public event Action DockedAppsChanged;

        public AppDock(Form ownerForm)
        {
            owner = ownerForm;
            Dock = DockStyle.Fill;
            BackColor = Theme.Stage;

            // header (D24): program tabs on the left, what is being edited, "done" (primary) and "release" on the right
            header = new Panel { Dock = DockStyle.Top, Height = 42, BackColor = Theme.Surface, Padding = new Padding(8, 6, 8, 6) };
            header.Paint += delegate(object sender, PaintEventArgs e) { using (Pen pen = new Pen(Theme.Border)) e.Graphics.DrawLine(pen, 0, header.Height - 1, header.Width, header.Height - 1); };
            tabsPanel = new FlowLayoutPanel { Dock = DockStyle.Left, AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, WrapContents = false, FlowDirection = FlowDirection.LeftToRight, Padding = new Padding(0) };
            buttonsPanel = new FlowLayoutPanel { Dock = DockStyle.Right, AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, WrapContents = false, FlowDirection = FlowDirection.LeftToRight, Padding = new Padding(0) };
            statusLabel = new Label { Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleLeft, AutoEllipsis = true, Padding = new Padding(12, 0, 0, 0), ForeColor = Theme.EditingText, Font = Theme.UiBold(9.5f) };
            toolsMenu = new ContextMenuStrip { Renderer = Theme.Renderer };
            foreach (AppAdapter a in AppAdapter.All)
            {
                AppAdapter app = a;
                // Optional drawing servers are opened through their document's OLE verb.
                // They own their own windows and may already have unrelated drawings open.
                if (app is DrawingAdapter) continue;
                Button b = new Button { AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, Margin = new Padding(0, 0, 6, 0), Padding = new Padding(10, 1, 10, 1), Dock = DockStyle.None };
                Theme.Flat(b, Theme.Surface, Theme.Text, Theme.Border, false);
                b.Click += delegate { ShowApp(app, true, false); };
                tabs[app] = b;
                tabsPanel.Controls.Add(b);
                ToolStripMenuItem pick = new ToolStripMenuItem();
                pick.Click += delegate { ShowApp(app, true, false); };
                toolTabs[app] = pick;
                toolsMenu.Items.Add(pick);
            }
            archiveTab = new Button { AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, Margin = new Padding(0, 0, 6, 0), Padding = new Padding(10, 1, 10, 1) };
            archiveItem = new ToolStripMenuItem();
            archiveTab.Click += delegate { if (ArchiveRequested != null) ArchiveRequested(); };
            archiveItem.Click += delegate { if (ArchiveRequested != null) ArchiveRequested(); };
            tabsPanel.Controls.Add(archiveTab);
            toolsMenu.Items.Add(archiveItem);
            btnDone = new Button { AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, Enabled = false, Visible = false, Margin = new Padding(6, 0, 0, 0), Padding = new Padding(14, 1, 14, 1) };
            Theme.Flat(btnDone, Theme.Editing, Theme.Text, Color.Transparent, true);
            btnDone.Click += delegate { Action h = DoneClicked; if (h != null) h(); };
            btnRelease = new Button { AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, Enabled = false, Visible = false, Margin = new Padding(6, 0, 0, 0), Padding = new Padding(10, 1, 10, 1) };
            Theme.Flat(btnRelease, Theme.Surface, Theme.Subtle, Theme.Border, false);
            btnRelease.Click += delegate { if (front != null) Release(front, true); };
            buttonsPanel.Controls.Add(btnDone);
            buttonsPanel.Controls.Add(btnRelease);
            toolsDone = new ToolStripMenuItem();
            toolsRelease = new ToolStripMenuItem();
            toolsDone.Click += delegate { Action h = DoneClicked; if (h != null) h(); };
            toolsRelease.Click += delegate { if (front != null) Release(front, true); };
            toolsMenu.Items.AddRange(new ToolStripItem[] { new ToolStripSeparator(), toolsDone, toolsRelease });
            btnTools = new Button { Dock = DockStyle.Left, AutoEllipsis = true, Padding = new Padding(10, 1, 10, 1), Visible = false };
            Theme.Flat(btnTools, Theme.Surface, Theme.Text, Theme.Border, false);
            btnTools.Click += delegate { toolsMenu.Show(btnTools, new Point(0, btnTools.Height)); };
            header.Controls.Add(statusLabel);
            header.Controls.Add(buttonsPanel);
            header.Controls.Add(tabsPanel);
            header.Controls.Add(btnTools);
            header.SizeChanged += delegate { FitHeader(); };

            Area = new Panel { Dock = DockStyle.Fill, BackColor = Theme.Stage };
            placeholder = new Label { Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleCenter, BackColor = Theme.Muted, ForeColor = Theme.Subtle, Padding = new Padding(10), Font = Theme.Ui(10.5f) };
            Area.Controls.Add(placeholder);
            Area.Resize += delegate { Reposition(false); };
            Area.LocationChanged += delegate { Reposition(false); };
            Controls.Add(Area);
            Controls.Add(header);

            timer = new Timer { Interval = 700 };
            timer.Tick += delegate { Tick(); };
            timer.Start();
            layoutTimer = new Timer { Interval = 24 };
            layoutTimer.Tick += delegate { ApplyDockLayout(); };
            launchTimer = new Timer { Interval = 25 };
            launchTimer.Tick += delegate
            {
                if (OwnerMinimized || DateTime.UtcNow >= launchSettledAt) EndLaunch();
                else
                {
                    if (waitingFor != null && waitingFor.LaunchedTool != null)
                    {
                        try { if (launchActivation != null) launchActivation.AttachLaunchedThread(); }
                        finally { waitingFor.ReleaseToolStartup(); }
                    }
                    launchForeground.RestoreCurrent();
                }
            };
            owner.Resize += delegate { ParkOrUnpark(); };
            // the program started again from outside lives well under a second (Mnova hands over and ends): looked for
            // ten times a second, only while something is pinned (first test 2026-11-16: missed at 0.7 s, once at 0.25 s);
            // the foreground event below sees it too when the program comes to the front by itself
            procTimer = new Timer { Interval = 100 };
            procTimer.Tick += delegate { if (pins.Count > 0 || seenPids.Count > 0) { try { WatchOutsideStarts(); } catch (Exception ex) { Log.Write("dock: watching starts failed: " + ex.Message); procTimer.Stop(); } } };
            procTimer.Start();
            restoreTimer = new Timer { Interval = 100 };
            restoreTimer.Tick += delegate { RestoreTick(); };
            fgProc = OnWinEvent;
            try { fgHook = Native.SetWinEventHook(Native.EVENT_SYSTEM_FOREGROUND, Native.EVENT_SYSTEM_FOREGROUND, IntPtr.Zero, fgProc, 0, 0, Native.WINEVENT_OUTOFCONTEXT); }
            catch (Exception ex) { Log.Write("dock: no foreground events: " + ex.Message); }
            ApplyTexts();
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                StopWaiting();
                timer.Dispose(); procTimer.Dispose(); restoreTimer.Dispose(); launchTimer.Dispose(); layoutTimer.Dispose();
                toolsMenu.Dispose();
            }
            if (fgHook != IntPtr.Zero) { try { Native.UnhookWinEvent(fgHook); } catch { } fgHook = IntPtr.Zero; }
            base.Dispose(disposing);
        }

        public void ApplyTexts()
        {
            foreach (KeyValuePair<AppAdapter, Button> kv in tabs)
            {
                kv.Value.Text = kv.Key.Installed ? kv.Key.DisplayName : Strings.F("dock_not_installed", kv.Key.DisplayName);
                kv.Value.Enabled = kv.Key.Installed;
                toolTabs[kv.Key].Text = kv.Value.Text;
                toolTabs[kv.Key].Enabled = kv.Value.Enabled;
            }
            btnDone.Text = Strings.T("dock_done");
            archiveTab.Text = archiveItem.Text = Strings.Lang == "zh" ? "谱图档案" : "Spectrum archive";
            btnRelease.Text = Strings.T("dock_release");
            toolsDone.Text = btnDone.Text;
            toolsRelease.Text = btnRelease.Text;
            btnTools.Text = Strings.T("dock_tools") + " ▾";
            placeholder.Text = waitingFor == null ? Strings.T("dock_placeholder") : Strings.F("dock_starting", waitingFor.DisplayName);
            UpdateState();
        }

        public void SetEditing(string caption, string kind)
        {
            editingText = caption == null ? "" : Strings.F("dock_editing", caption, kind);
            btnDone.Enabled = caption != null;
            btnDone.Visible = caption != null;
            UpdateState();
        }

        public void SetMessage(string text) { statusLabel.Text = text; }

        static readonly Color TabOnBack = Color.FromArgb(224, 231, 255), TabOnText = Color.FromArgb(29, 78, 216), TabOnBorder = Color.FromArgb(165, 180, 252);
        void UpdateState()
        {
            statusLabel.Text = editingText;
            foreach (KeyValuePair<AppAdapter, Button> kv in tabs)
            {
                bool isFront = !ArchiveSelected && kv.Key == front && Find(kv.Key) != null;
                bool pinned = Find(kv.Key) != null;
                Theme.Flat(kv.Value, isFront ? TabOnBack : Theme.Surface, isFront ? TabOnText : (pinned || kv.Key.Installed ? Theme.Text : Theme.Subtle), isFront ? TabOnBorder : Theme.Border, isFront);
                toolTabs[kv.Key].Checked = isFront;
            }
            btnRelease.Enabled = !ArchiveSelected && front != null && Find(front) != null;
            btnRelease.Visible = btnRelease.Enabled;
            toolsDone.Enabled = btnDone.Enabled;
            toolsRelease.Enabled = btnRelease.Enabled;
            archiveItem.Checked = ArchiveSelected;
            Theme.Flat(archiveTab, ArchiveSelected ? TabOnBack : Theme.Surface, ArchiveSelected ? TabOnText : Theme.Text,
                ArchiveSelected ? TabOnBorder : Theme.Border, ArchiveSelected);
            placeholder.Visible = !ArchiveSelected && pins.Count == 0;
            FitHeader();
        }

        void FitHeader()
        {
            int available = header.ClientSize.Width - header.Padding.Horizontal;
            int needed = ButtonWidth(archiveTab);
            foreach (Button tab in tabs.Values) needed += ButtonWidth(tab);
            if (btnDone.Enabled) needed += ButtonWidth(btnDone);
            if (btnRelease.Enabled) needed += ButtonWidth(btnRelease);
            bool compact = available < needed;
            foreach (var tab in tabs.Values) tab.Visible = !compact;
            buttonsPanel.Visible = !compact;
            tabsPanel.Visible = !compact || available >= ButtonWidth(archiveTab) + btnTools.GetPreferredSize(Size.Empty).Width;
            btnTools.Visible = compact;
            if (compact) btnTools.Width = Math.Max(0, Math.Min(available, btnTools.GetPreferredSize(Size.Empty).Width));
        }

        static int ButtonWidth(Button button) { return button.GetPreferredSize(Size.Empty).Width + button.Margin.Horizontal; }

        Pin Find(AppAdapter app) { foreach (Pin p in pins) if (p.App == app) return p; return null; }
        public bool IsPinned(AppAdapter app) { return Find(app) != null; }
        internal bool HasDockedMnova
        {
            get
            {
                if (IsPinned(AppAdapter.Get<MnovaAdapter>())) return true;
                foreach (Parked window in parked) if (window.Old.App is MnovaAdapter) return true;
                foreach (Parked window in restoring) if (window.Old.App is MnovaAdapter) return true;
                return false;
            }
        }

        void OnDockedAppsChanged() { Action changed = DockedAppsChanged; if (changed != null) changed(); }

        // Show a program on the left: pin its main window (start it first if asked and needed) and bring it to the front.
        // activate = false: shown, but the keyboard stays where it is (for example in the document).
        public void ShowApp(AppAdapter app, bool launchIfNeeded) { ShowApp(app, launchIfNeeded, true); }
        public void ShowApp(AppAdapter app, bool launchIfNeeded, bool activate)
        {
            SelectArchive(false);
            // A new tool selection supersedes the one saved when opening the archive.
            foreach (Parked k in restoring) k.WasFront = k.Old.App == app;
            Pin current = Find(app);
            if (current == null && app.IsStarting)
            {
                if (waitingFor != app) WaitFor(app, 25);
                statusLabel.Text = Strings.F("dock_starting", app.DisplayName);
                return;
            }
            var returning = restoring.Find(k => k.Old.App == app && Native.IsWindow(k.Old.Hwnd));
            IntPtr h = current != null && Native.IsWindow(current.Hwnd) ? current.Hwnd :
                returning != null ? returning.Old.Hwnd : app.FindMainWindow();
            if (h == IntPtr.Zero && app.IsRunning())
            {
                // running, but its main window hidden (see FindHiddenMainWindow): show that one instead of starting again
                IntPtr hidden = app.FindHiddenMainWindow();
                if (hidden != IntPtr.Zero)
                {
                    Log.Write("dock: found the hidden " + app.Kind + " frame " + AppAdapter.Describe(hidden));
                    h = hidden;
                }
            }
            if (h == IntPtr.Zero)
            {
                if (!launchIfNeeded) { WaitFor(app, 60); return; }
                if (!app.Installed) { MessageBox.Show(owner, Strings.F("dlg_app_not_installed", app.DisplayName), Program.ShortName); return; }
                if (!StartDocked(app)) { statusLabel.Text = Strings.F("dock_start_failed", app.DisplayName); return; }
                statusLabel.Text = Strings.F("dock_starting", app.DisplayName);
                return;
            }
            PinWindow(app, h);
            BringToFront(app);
            if (waitingFor == app) StopWaiting(true);
            if (activate) FocusReadyApp(app);
        }

        // Wait for startup to finish and for the program's frame to be available.
        public void WaitFor(AppAdapter app, int seconds)
        {
            if (waitingFor != app) StopWaiting();
            waitingFor = app;
            waitUntil = DateTime.Now.AddSeconds(seconds);
            timer.Interval = 100;
            placeholder.Text = Strings.F("dock_starting", app.DisplayName);
        }

        internal bool StartDocked(AppAdapter app)
        {
            if (waitingFor == app && launchForeground != null) return true;
            WaitFor(app, 25);
            if (app.IsRunning() && !app.CanWakeHeadless) return true;
            lastFg = Native.GetForegroundWindow();
            Native.GetWindowThreadProcessId(lastFg, out lastFgPid);
            launchForeground = new AppAdapter.EditorForeground(app);
            if (owner.IsHandleCreated) launchActivation = ToolActivation.ForEditor(app, owner.Handle);
            launchSettledAt = DateTime.UtcNow.AddSeconds(25);
            launchTimer.Start();
            if (app.Launch()) return true;
            StopWaiting();
            return false;
        }

        void StopWaiting(bool waitForActivation = false)
        {
            AppAdapter app = waitingFor;
            waitingFor = null;
            if (app != null) app.ReleaseToolStartup();
            timer.Interval = 700;
            placeholder.Text = Strings.T("dock_placeholder");
            if (waitForActivation && launchForeground != null)
                launchSettledAt = DateTime.UtcNow.AddMilliseconds(app is MnovaAdapter ? 1800 : 200);
            else EndLaunch();
        }

        internal void EndLaunch()
        {
            launchTimer.Stop();
            if (launchActivation != null) { launchActivation.Dispose(); launchActivation = null; }
            if (launchForeground == null) return;
            launchForeground.Dispose();
            launchForeground = null;
        }

        void PinWindow(AppAdapter app, IntPtr h)
        {
            Pin existing = Find(app);
            if (existing != null)
            {
                if (existing.Hwnd == h && Native.IsWindow(h)) return;
                Unpin(existing, Native.IsWindow(existing.Hwnd));
            }
            Pin p = new Pin();
            p.App = app; p.Hwnd = h;
            Native.GetWindowThreadProcessId(h, out p.Pid);
            p.Style = Native.GetWindowLongPtr(h, Native.GWL_STYLE);
            p.ExStyle = Native.GetWindowLongPtr(h, Native.GWL_EXSTYLE);
            p.Owner = Native.GetWindowLongPtr(h, Native.GWLP_HWNDPARENT);
            p.Placement = new Native.WINDOWPLACEMENT();
            p.Placement.length = Marshal.SizeOf(typeof(Native.WINDOWPLACEMENT));
            Native.GetWindowPlacement(h, ref p.Placement);
            p.Style = new IntPtr(p.Style.ToInt64() & ~Native.WS_MINIMIZE);   // never let go as minimized
            var returning = restoring.Find(k => k.Old.App == app && k.Old.Hwnd == h);
            if (returning != null)
            {
                p.Style = returning.Old.Style; p.ExStyle = returning.Old.ExStyle;
                p.Owner = returning.Old.Owner; p.Placement = returning.Old.Placement;
                restoring.Remove(returning);
            }
            pins.Add(p);
            WriteGuardFile();
            long oldStyle = Native.GetWindowLongPtr(h, Native.GWL_STYLE).ToInt64();
            bool restore = (oldStyle & (Native.WS_MINIMIZE | Native.WS_MAXIMIZE)) != 0;
            long st = oldStyle & ~(Native.WS_CAPTION | Native.WS_THICKFRAME | Native.WS_MINIMIZEBOX | Native.WS_MAXIMIZEBOX | Native.WS_MINIMIZE | Native.WS_MAXIMIZE);
            Native.SetWindowLongPtr(h, Native.GWL_STYLE, new IntPtr(st));
            // The writing window remains the owner on either display. The existing
            // save guard recognises this exact owner and editor/frame pair.
            Native.SetWindowLongPtr(h, Native.GWLP_HWNDPARENT, owner.Handle);
            if (restore) Native.ShowWindowAsync(h, Native.SW_SHOWNOACTIVATE);
            Reposition(true);
            Log.Write("dock: pinned " + app.Kind + " " + AppAdapter.Describe(h) + " (window DPI " + Native.GetDpiForWindow(h) + ")");
            UpdateState();
            OnDockedAppsChanged();
        }

        // A released window must not hang over the taskbar or off the screen (first test: Mnova came back
        // reaching below the taskbar, from the placement it had before it was pinned).
        static void KeepInsideWorkArea(IntPtr h)
        {
            RECT r; Native.GetWindowRect(h, out r);
            Rectangle wa = Screen.FromHandle(h).WorkingArea;
            int w = Math.Min(r.Width, wa.Width), ht = Math.Min(r.Height, wa.Height);
            int x = Math.Max(wa.Left, Math.Min(r.left, wa.Right - w)), y = Math.Max(wa.Top, Math.Min(r.top, wa.Bottom - ht));
            if (x != r.left || y != r.top || w != r.Width || ht != r.Height)
                Native.SetWindowPos(h, IntPtr.Zero, x, y, w, ht, Native.SWP_NOZORDER | Native.SWP_NOACTIVATE);
        }

        // ChemDraw does not repaint the area of a closed figure document while it is pinned (first test): ask for a repaint.
        // The program removes the figure's window a little after the close call returns, so repaint now and twice later.
        public void Repaint(AppAdapter app)
        {
            Pin p = app == null ? null : Find(app);
            if (p == null) return;
            IntPtr h = p.Hwnd;
            // A plain repaint request was not enough for ChemDraw (second test); a size change makes it lay out and
            // redraw everything, as dragging the divider did. So shrink the window by one pixel and restore it.
            Action paint = delegate
            {
                if (Find(app) != p || OwnerMinimized || !Native.IsWindow(h)) return;
                RECT r; Native.GetWindowRect(h, out r);
                Native.SetWindowPos(h, IntPtr.Zero, r.left, r.top, r.Width - 1, r.Height, Native.SWP_NOZORDER | Native.SWP_NOACTIVATE);
                Native.SetWindowPos(h, IntPtr.Zero, r.left, r.top, r.Width, r.Height, Native.SWP_NOZORDER | Native.SWP_NOACTIVATE);
                Native.RedrawWindow(h, IntPtr.Zero, IntPtr.Zero, Native.RDW_INVALIDATE | Native.RDW_ERASE | Native.RDW_FRAME | Native.RDW_ALLCHILDREN | Native.RDW_UPDATENOW);
            };
            foreach (int ms in new int[] { 300, 1200 })
            {
                Timer t = new Timer { Interval = ms };
                t.Tick += delegate { t.Stop(); t.Dispose(); paint(); };
                t.Start();
            }
        }

        void BringToFront(AppAdapter app)
        {
            Pin p = Find(app);
            if (p == null) return;
            front = app;
            // A hidden frame should be placed inside ESI in the same request that shows it.
            Rectangle pane = Native.IsWindowVisible(p.Hwnd) ? Rectangle.Empty : PaneBounds();
            uint flags = Native.SWP_NOACTIVATE | Native.SWP_SHOWWINDOW | Native.SWP_ASYNCWINDOWPOS;
            if (pane.IsEmpty) flags |= Native.SWP_NOMOVE | Native.SWP_NOSIZE;
            Native.SetWindowPos(p.Hwnd, Native.HWND_TOP, pane.X, pane.Y, pane.Width, pane.Height, flags);
            Reposition(false);
            UpdateState();
        }

        internal void FocusReadyApp(AppAdapter app)
        {
            EndLaunch();
            Pin p = Find(app);
            if (p != null && owner.IsHandleCreated && Native.GetForegroundWindow() == owner.Handle)
                Native.TransferForeground(owner.Handle, p.Hwnd);
        }

        internal IDisposable GuardSaveForeground(AppAdapter app)
        {
            if (app == null || !owner.IsHandleCreated) return null;
            Pin p = Find(app);
            return p == null ? null : ToolActivation.ForPinnedWindow(app, owner.Handle, p.Hwnd, p.Pid);
        }

        // The "release" button: the window becomes a normal window right where it is, in front, without taking the
        // keyboard (Jenny 2026-11-15: releasing jumped to another window and back, because the window was put back to
        // its old place - often maximized - and activated).
        public void Release(AppAdapter app, bool announce)
        {
            Pin p = Find(app);
            if (p == null) return;
            if (announce) app.KeepOpen(p.Pid);
            Unpin(p, true, true);
            if (announce) statusLabel.Text = Strings.F("dock_released", app.DisplayName);
        }

        internal async Task CloseStartedToolsAsync()
        {
            timer.Stop();
            procTimer.Stop();
            foreach (Parked k in parked)
                if (Native.IsWindowVisible(k.Old.Hwnd) && !Native.IsIconic(k.Old.Hwnd)) k.Old.App.KeepOpen(k.Old.Pid);

            var watch = Stopwatch.StartNew();
            var requested = new HashSet<uint>();
            long exitDeadline = 0;
            while (true)
            {
                bool waitingForWindow = false, waitingForExit = false;
                int sent = requested.Count;
                foreach (AppAdapter app in AppAdapter.All)
                {
                    try
                    {
                        ToolCloseState state = app.RequestCloseOwnedTool(requested);
                        waitingForWindow |= state == ToolCloseState.WaitingForWindow;
                        waitingForExit |= state == ToolCloseState.Closing;
                    }
                    catch (Exception ex) { Log.Write(app.Kind + ": close request: " + ex.Message); }
                }
                if (requested.Count != sent) exitDeadline = watch.ElapsedMilliseconds + 800;
                if ((!waitingForWindow || watch.ElapsedMilliseconds >= 9000) &&
                    (!waitingForExit || watch.ElapsedMilliseconds >= exitDeadline)) return;
                await Task.Delay(60);
            }
        }

        // When the program closes: every window back to where it was before it was pinned.
        public void ReleaseAll()
        {
            StopWaiting();
            if (fgHook != IntPtr.Zero) { try { Native.UnhookWinEvent(fgHook); } catch { } fgHook = IntPtr.Zero; }
            restoreTimer.Stop();
            layoutTimer.Stop();
            parked.AddRange(restoring); restoring.Clear();
            foreach (Pin p in pins.ToArray()) Unpin(p, true, false);
            // let go while our window was minimized: they stay minimized on the taskbar, but come back where they were
            // before they were pinned (maximized again if they were)
            foreach (Parked k in parked.ToArray())
            {
                IntPtr h = k.Old.Hwnd;
                if (!Native.IsWindow(h)) continue;
                if (!Native.IsIconic(h)) { KeepInsideWorkArea(h); continue; }   // shown again meanwhile: a normal window where it is
                Native.WINDOWPLACEMENT wp = k.Old.Placement;
                if (wp.showCmd == Native.SW_MAXIMIZE) wp.flags |= 2;   // WPF_RESTORETOMAXIMIZED
                wp.showCmd = 7;   // SW_SHOWMINNOACTIVE
                Native.SetWindowPlacement(h, ref wp);
            }
            parked.Clear();
            try { if (File.Exists(AppPaths.GuardFile)) File.Delete(AppPaths.GuardFile); } catch { }
        }

        void Unpin(Pin p, bool restore) { Unpin(p, restore, false, false); }
        void Unpin(Pin p, bool restore, bool keepInPlace) { Unpin(p, restore, keepInPlace, false); }
        // minimized: let go in place and minimized to the taskbar, without showing it first (parking, see Park)
        void Unpin(Pin p, bool restore, bool keepInPlace, bool minimized)
        {
            pins.Remove(p);
            if (restore && Native.IsWindow(p.Hwnd))
            {
                IntPtr h = p.Hwnd;
                // a program that hid its window meanwhile (Mnova without documents) keeps it hidden; but while our
                // window is minimized Windows hides every window it owns, so then it is shown again (D25: released hidden
                // after our window was closed minimized, and nowhere to be found)
                bool visible = !minimized && (Native.IsWindowVisible(h) || (owner.IsHandleCreated && Native.IsIconic(owner.Handle)));
                RECT now; Native.GetWindowRect(h, out now);
                Native.SetWindowLongPtr(h, Native.GWLP_HWNDPARENT, p.Owner);
                long style = p.Style.ToInt64();
                if (keepInPlace) style &= ~(Native.WS_MAXIMIZE | Native.WS_MINIMIZE);
                if (!visible) style &= ~Native.WS_VISIBLE;
                Native.SetWindowLongPtr(h, Native.GWL_STYLE, new IntPtr(style));
                Native.SetWindowLongPtr(h, Native.GWL_EXSTYLE, p.ExStyle);
                if (keepInPlace)
                {
                    Native.SetWindowPos(h, Native.HWND_TOP, now.left, now.top, now.Width, now.Height,
                        Native.SWP_NOACTIVATE | Native.SWP_FRAMECHANGED | (visible ? Native.SWP_SHOWWINDOW : 0u));
                    KeepInsideWorkArea(h);
                    if (minimized) Native.ShowWindow(h, 7);   // SW_SHOWMINNOACTIVE
                    if ((visible || minimized) && p.Owner == IntPtr.Zero) Native.AddTaskbarButton(h);
                }
                else
                {
                    Native.SetWindowPos(h, IntPtr.Zero, 0, 0, 0, 0, Native.SWP_NOZORDER | Native.SWP_NOMOVE | Native.SWP_NOSIZE | Native.SWP_NOACTIVATE | Native.SWP_FRAMECHANGED);
                    Native.WINDOWPLACEMENT wp = p.Placement;
                    bool max = wp.showCmd == Native.SW_MAXIMIZE;
                    wp.showCmd = !visible ? Native.SW_HIDE : max ? Native.SW_MAXIMIZE : Native.SW_SHOWNOACTIVATE;
                    Native.SetWindowPlacement(h, ref wp);
                    if (visible && !max) KeepInsideWorkArea(h);
                    if (visible && p.Owner == IntPtr.Zero) Native.AddTaskbarButton(h);
                }
                Log.Write("dock: released " + p.App.Kind + " " + AppAdapter.Describe(h) + (keepInPlace ? " (kept in place)" : "") + (minimized ? " (minimized)" : visible ? "" : " (hidden)") +
                          (p.Owner != IntPtr.Zero ? " (owner " + p.Owner.ToString("X") + ")" : ""));
                int back = 0;
                foreach (KeyValuePair<IntPtr, RECT> kv in new List<KeyValuePair<IntPtr, RECT>>(panelHome))
                {
                    uint pid; Native.GetWindowThreadProcessId(kv.Key, out pid);
                    if (pid != p.Pid) continue;
                    panelHome.Remove(kv.Key); movedPanels.Remove(kv.Key);
                    if (!Native.IsWindow(kv.Key)) continue;
                    Native.SetWindowPos(kv.Key, IntPtr.Zero, kv.Value.left, kv.Value.top, 0, 0, Native.SWP_NOSIZE | Native.SWP_NOZORDER | Native.SWP_NOACTIVATE);
                    back++;
                }
                if (back > 0) Log.Write("dock: put " + back + " panel(s) of " + p.App.Kind + " back where they were");
            }
            if (front == p.App) front = pins.Count > 0 ? pins[pins.Count - 1].App : null;
            WriteGuardFile();
            UpdateState();
            OnDockedAppsChanged();
        }

        // WinForms can move several ancestors in one layout. Read the final pane bounds on the next timer tick.
        public void Reposition(bool force)
        {
            if (layoutTimer == null || pins.Count == 0 || OwnerMinimized || !Area.IsHandleCreated) return;
            refreshFrame |= force;
            layoutPanels = true;
            checkLayoutUntil = DateTime.UtcNow.AddMilliseconds(480);
            layoutTimer.Start();
        }

        void ApplyDockLayout()
        {
            Rectangle pane = PaneBounds();
            if (pins.Count == 0 || OwnerMinimized || pane.IsEmpty) { layoutTimer.Stop(); return; }
            bool recheck = false;
            DateTime now = DateTime.UtcNow;
            foreach (Pin p in pins)
            {
                RECT actual;
                if (!Native.GetWindowRect(p.Hwnd, out actual)) continue;
                bool aligned = Math.Abs(actual.left - pane.Left) + Math.Abs(actual.top - pane.Top) +
                    Math.Abs(actual.right - pane.Right) + Math.Abs(actual.bottom - pane.Bottom) <= 2;
                if (refreshFrame || p.RequestedBounds != pane || (!aligned && now >= p.RetryLayoutAt))
                {
                    // Send the latest request even if the current frame already matches. An older resize may be queued.
                    Native.SetWindowPos(p.Hwnd, IntPtr.Zero, pane.X, pane.Y, pane.Width, pane.Height,
                        Native.SWP_NOACTIVATE | Native.SWP_NOZORDER | Native.SWP_NOOWNERZORDER |
                        Native.SWP_ASYNCWINDOWPOS | Native.SWP_NOSENDCHANGING | (refreshFrame ? Native.SWP_FRAMECHANGED : 0u));
                    p.RequestedBounds = pane;
                    p.RetryLayoutAt = now.AddMilliseconds(72);
                    recheck = true;
                }
                else if (!aligned) recheck = true;
            }
            refreshFrame = false;
            if (layoutPanels)
            {
                layoutPanels = false;
                ClampPanels(VisibleArea(pane));
            }
            if (!recheck || now >= checkLayoutUntil) layoutTimer.Stop();
        }

        Rectangle PaneBounds()
        {
            RECT rect;
            POINT origin = new POINT();
            if (!Area.IsHandleCreated || !Native.GetClientRect(Area.Handle, out rect) || rect.Width <= 0 || rect.Height <= 0 ||
                !Native.ClientToScreen(Area.Handle, ref origin)) return Rectangle.Empty;
            return new Rectangle(origin.x, origin.y, rect.Width, rect.Height);
        }

        // the part of the area that is on the screen (our window can reach past the screen's edge)
        Rectangle VisibleArea(Rectangle a)
        {
            Rectangle v = Rectangle.Intersect(a, Screen.FromControl(Area).WorkingArea);
            return v.Width > 0 && v.Height > 0 ? v : a;
        }

        // ChemDraw's floating palettes (Analysis, Colors, ...) land over the middle of its canvas in the narrower left pane.
        // Once per opening they are lined up at the bottom right of the area, where the drawing usually is not (the
        // drawing is brought to the middle). Dialogs (class #32770) and large windows stay where they are.
        public void ArrangePanels(AppAdapter app)
        {
            Pin pin = null;
            foreach (Pin p in pins) if (p.App == app && Native.IsWindow(p.Hwnd)) pin = p;
            if (pin == null || !Area.IsHandleCreated) return;
            Rectangle area = VisibleArea(PaneBounds());
            if (area.Width <= 0 || area.Height <= 0) return;
            List<IntPtr> list = new List<IntPtr>();
            Native.EnumWindowsProc cb = delegate(IntPtr h, IntPtr l)
            {
                if (h == pin.Hwnd || !Native.IsWindowVisible(h) || Native.IsIconic(h)) return true;
                uint pid; Native.GetWindowThreadProcessId(h, out pid);
                if (pid != pin.Pid || !FollowsFrame(h, pin.Hwnd)) return true;
                StringBuilder c = new StringBuilder(64); Native.GetClassName(h, c, 64);
                if (c.ToString() == "#32770") return true;
                RECT r; Native.GetWindowRect(h, out r);
                if (r.Width <= 0 || r.Height <= 0 || r.Width > area.Width / 2 || r.Height > area.Height / 2) return true;
                list.Add(h);
                return true;
            };
            Native.EnumWindows(cb, IntPtr.Zero);
            GC.KeepAlive(cb);
            if (list.Count == 0) return;
            list.Sort(delegate(IntPtr a, IntPtr b) { RECT ra, rb; Native.GetWindowRect(a, out ra); Native.GetWindowRect(b, out rb); return ra.top != rb.top ? ra.top.CompareTo(rb.top) : ra.left.CompareTo(rb.left); });
            int x = area.Right - 4, y = area.Bottom - 4, colW = 0, n = 0;
            foreach (IntPtr h in list)
            {
                RECT r; Native.GetWindowRect(h, out r);
                if (y - r.Height < area.Top + area.Height / 4 && colW > 0) { x -= colW + 4; y = area.Bottom - 4; colW = 0; }
                int nx = Math.Max(area.Left, x - r.Width), ny = Math.Max(area.Top, y - r.Height);
                if (!panelHome.ContainsKey(h)) panelHome[h] = r;
                Native.SetWindowPos(h, IntPtr.Zero, nx, ny, 0, 0, Native.SWP_NOSIZE | Native.SWP_NOZORDER | Native.SWP_NOACTIVATE);
                movedPanels.Add(h);
                y = ny - 4; colW = Math.Max(colW, r.Width); n++;
            }
            Log.Write("dock: lined up " + n + " floating panel(s) of " + app.Kind + " at the bottom right of the left area");
        }

        // Keep real tools and dialogs inside the pane when they fit. Menus and independent documents place themselves.
        void ClampPanels(Rectangle area)
        {
            if (pins.Count == 0) return;
            Dictionary<uint, IntPtr> mainByPid = new Dictionary<uint, IntPtr>();
            foreach (Pin p in pins) if (Native.IsWindow(p.Hwnd)) mainByPid[p.Pid] = p.Hwnd;
            Native.EnumWindowsProc cb = delegate(IntPtr h, IntPtr l)
            {
                if (!Native.IsWindowVisible(h) || Native.IsIconic(h)) return true;
                uint pid; Native.GetWindowThreadProcessId(h, out pid);
                IntPtr main;
                if (!mainByPid.TryGetValue(pid, out main) || h == main || !FollowsFrame(h, main)) return true;
                RECT r; Native.GetWindowRect(h, out r);
                int w = r.Width, ht = r.Height;
                if (w <= 0 || ht <= 0 || w > area.Width || ht > area.Height) return true;
                int nx = Math.Max(area.Left, Math.Min(r.left, area.Right - w));
                int ny = Math.Max(area.Top, Math.Min(r.top, area.Bottom - ht));
                if (nx != r.left || ny != r.top)
                {
                    if (!panelHome.ContainsKey(h)) panelHome[h] = r;
                    Native.SetWindowPos(h, IntPtr.Zero, nx, ny, 0, 0, Native.SWP_NOSIZE | Native.SWP_NOZORDER | Native.SWP_NOACTIVATE | Native.SWP_ASYNCWINDOWPOS);
                    if (movedPanels.Add(h)) Log.Write("dock: kept a window of the program inside the left area: " + AppAdapter.Describe(h));
                }
                return true;
            };
            Native.EnumWindows(cb, IntPtr.Zero);
            GC.KeepAlive(cb);
        }

        static bool FollowsFrame(IntPtr window, IntPtr frame)
        {
            // Temporary popups such as the Qt ribbon dropdown are positioned by the application.
            long style = Native.GetWindowLongPtr(window, Native.GWL_STYLE).ToInt64();
            if ((style & Native.WS_CAPTION) != Native.WS_CAPTION) return false;
            IntPtr parent = Native.GetWindowLongPtr(window, Native.GWLP_HWNDPARENT);
            if (parent == IntPtr.Zero)
                return (Native.GetWindowLongPtr(window, Native.GWL_EXSTYLE).ToInt64() & Native.WS_EX_TOOLWINDOW) != 0;
            for (; parent != IntPtr.Zero; parent = Native.GetWindowLongPtr(parent, Native.GWLP_HWNDPARENT))
                if (parent == frame) return true;
            return false;
        }

        bool paneHidden;
        internal void WorkspaceChanged(bool hidden)
        {
            paneHidden = hidden;
            ParkOrUnpark();
            if (!hidden)
            {
                OrderToolWindow();
                Reposition(true);
            }
        }
        internal void OrderToolWindow()
        {
            Form host = FindForm();
            Pin pin = front == null ? null : Find(front);
            if (host != null && host != owner && host.IsHandleCreated && pin != null && Native.IsWindowVisible(pin.Hwnd))
                Native.SetWindowPos(host.Handle, pin.Hwnd, 0, 0, 0, 0,
                    Native.SWP_NOMOVE | Native.SWP_NOSIZE | Native.SWP_NOACTIVATE);
        }
        internal void SelectArchive(bool selected)
        {
            if (ArchiveSelected == selected) return;
            ArchiveSelected = selected;
            if (selected && waitingFor != null) StopWaiting();
            if (!selected && ArchiveHidden != null) ArchiveHidden();
            ParkOrUnpark();
            UpdateState();
        }
        bool OwnerMinimized
        {
            get
            {
                Form host = FindForm();
                return paneHidden || ArchiveSelected || (host != null && host != owner && host.WindowState == FormWindowState.Minimized) ||
                    owner.WindowState == FormWindowState.Minimized || (owner.IsHandleCreated && Native.IsIconic(owner.Handle));
            }
        }

        void Tick()
        {
            // A pinned window that was closed is let go. Another window of the program is never taken in its place: it may be
            // one the user opened for other work (2026-11-16: with our window minimized - which hides the pinned windows -
            // a ChemDraw window opened from the desktop was taken in, the pinned one let go, and back and forth, so ChemDraw
            // could not be closed). A pinned window that is merely hidden (our window minimized, or Mnova without documents)
            // stays pinned.
            foreach (Pin p in pins.ToArray())
                if (!Native.IsWindow(p.Hwnd)) { Log.Write("dock: " + p.App.Kind + " window is gone"); Unpin(p, false); }
            ParkOrUnpark();
            // Mnova can create the frame before its startup script finishes configuring it.
            // Attaching it sooner lets that initialization move it or activate our shared input queue.
            if (waitingFor != null && !OwnerMinimized)
            {
                if (DateTime.Now > waitUntil)
                {
                    // it did not come: say nothing more about starting it
                    Log.Write("dock: " + waitingFor.Kind + " did not show a main window in time");
                    StopWaiting();
                    statusLabel.Text = editingText;
                }
                else if (!waitingFor.IsStarting)
                {
                    IntPtr h = waitingFor.FindMainWindow();
                    if (h == IntPtr.Zero) h = waitingFor.FindHiddenMainWindow();
                    if (h != IntPtr.Zero)
                    {
                        AppAdapter app = waitingFor;
                        // Keep the startup foreground guard until the new frame is positioned inside ESI.
                        try { PinWindow(app, h); BringToFront(app); }
                        finally { StopWaiting(true); }
                        statusLabel.Text = editingText;
                    }
                }
            }
            Reposition(false);
        }

        // While our window is minimized Windows hides every window it owns, so a pinned program could not show itself
        // when it was asked for from outside (Jenny 2026-11-16: "双击打开MNOVA软件，竟然不可以，这个时候需要跳出窗口才对呀";
        // Mnova runs once: the second start hands over to the running Mnova, which brings back its main window - hidden
        // here). So while our window is minimized the pinned windows are let go in place and minimized to the taskbar as
        // normal windows ("parked"): started again from the desktop, Mnova comes back by itself, and both can be reached
        // and closed from the taskbar. When our window comes back they are pinned again - except one the user brought up
        // meanwhile, which stays a normal window (the status line says how to put it back).
        void ParkOrUnpark()
        {
            if (!owner.IsHandleCreated) return;
            if (OwnerMinimized) { if (pins.Count > 0) Park(); }
            else if (parked.Count > 0) Unpark();
        }

        void Park()
        {
            AppAdapter selected = front;
            foreach (Pin p in pins.ToArray())
            {
                if (!Native.IsWindow(p.Hwnd)) continue;
                parked.Add(new Parked { Old = p, WasFront = selected == p.App, Since = DateTime.Now });
                Log.Write("dock: our window is minimized: " + p.App.Kind + " let go to the taskbar for now");
                Unpin(p, true, true, true);
            }
        }

        // Our window is back from the taskbar: the parked windows are shown again (ShowWindowAsync: ChemDraw takes about 2 s
        // to restore itself, and a waiting ShowWindow froze our window that long, handover 10.1-2) and pinned as soon as
        // they are restored (RestoreTick). One the user brought up meanwhile stays a normal window.
        void Unpark()
        {
            Parked[] list = parked.ToArray();
            parked.Clear();
            string note = null;
            foreach (Parked k in list)
            {
                IntPtr h = k.Old.Hwnd; AppAdapter app = k.Old.App;
                if (Find(app) != null) continue;
                if (!Native.IsWindow(h)) { Log.Write("dock: " + app.Kind + " was closed while our window was minimized"); continue; }
                if (!Native.IsIconic(h))
                {
                    app.KeepOpen(k.Old.Pid);
                    Log.Write("dock: " + app.Kind + " was brought up while our window was minimized; it stays a normal window");
                    note = Strings.F("dock_released_outside", app.DisplayName);
                    continue;
                }
                Native.ShowWindowAsync(h, Native.SW_SHOWNOACTIVATE);
                k.Since = DateTime.Now;
                restoring.Add(k);
            }
            if (restoring.Count > 0) { restoredNote = note; restoreTimer.Start(); }
            if (note != null) statusLabel.Text = note;
            OnDockedAppsChanged();
        }

        void RestoreTick()
        {
            AppAdapter frontApp = front;
            bool repinned = false;
            foreach (Parked k in restoring.ToArray())
            {
                IntPtr h = k.Old.Hwnd; AppAdapter app = k.Old.App;
                if (!Native.IsWindow(h)) { restoring.Remove(k); continue; }
                if (OwnerMinimized)
                {
                    // our window was minimized again before this one came back: it goes back to the taskbar, still parked
                    restoring.Remove(k); parked.Add(k);
                    Native.ShowWindowAsync(h, 7);   // SW_SHOWMINNOACTIVE
                    continue;
                }
                double waited = (DateTime.Now - k.Since).TotalSeconds;
                if (Native.IsIconic(h) && waited < 8) continue;
                restoring.Remove(k);
                if (Find(app) != null) continue;
                PinWindow(app, h);
                Pin np = Find(app);
                if (np != null && np.Hwnd == h)
                {
                    // released at the end as it was before it was first pinned
                    np.Style = k.Old.Style; np.ExStyle = k.Old.ExStyle; np.Owner = k.Old.Owner; np.Placement = k.Old.Placement;
                    WriteGuardFile();
                    if (k.WasFront || frontApp == null) frontApp = app;
                    repinned = true;
                    Log.Write("dock: " + app.Kind + " back on the left after " + ((int)(waited * 1000)) + " ms");
                }
            }
            if (repinned && frontApp != null) BringToFront(frontApp);
            if (restoring.Count == 0)
            {
                restoreTimer.Stop();
                OnDockedAppsChanged();
                if (restoredNote != null) { statusLabel.Text = restoredNote; restoredNote = null; }   // after the updates above, which show the editing caption
            }
        }

        // The program was started again from outside (desktop, Start menu, taskbar, a file double-clicked) while its window
        // is pinned here. Mnova runs once: the new start hands over to the running Mnova and ends, and the running one shows
        // its main window - the one pinned here. With our window minimized the pinned windows are parked (normal windows,
        // see Park), so Mnova simply comes up. Otherwise (ESI 0.2, handover 10.1-1) our window is brought to the front
        // with the program on the left, and the status line says how to take it out ("释放窗口"); before, the window was
        // let go, and when our window was behind others nothing seemed to happen if the hand-over was missed. A program
        // that opens a new window of its own for it (a second ChemDraw) is left alone.
        void WatchOutsideStarts()
        {
            // one look at the running processes for all programs
            Dictionary<uint, uint> parents = new Dictionary<uint, uint>();
            Dictionary<string, HashSet<uint>> byName = Native.ProcessesByName(parents);
            foreach (AppAdapter app in AppAdapter.All)
            {
                Pin pin = Find(app);
                if (pin == null) { seenPids.Remove(app); continue; }
                HashSet<uint> now;
                if (!byName.TryGetValue(app.ProcessName, out now)) now = new HashSet<uint>();
                HashSet<uint> seen;
                if (!seenPids.TryGetValue(app, out seen)) { seenPids[app] = now; continue; }   // first look after pinning
                foreach (uint pid in now)
                {
                    if (seen.Contains(pid) || pid == pin.Pid || waitingFor == app) continue;
                    // started by us: our Mnova script runs (save, close, page count, data import) are a second Mnova
                    // that hands over and ends, just like a start from the desktop - but must not count
                    uint parent;
                    if (parents.TryGetValue(pid, out parent) && parent == MyPid) continue;
                    newcomers[pid] = DateTime.Now;
                    Log.Write("dock: " + app.Kind + " started again from outside (process " + pid + ")");
                }
                foreach (uint pid in new List<uint>(newcomers.Keys))
                {
                    if (now.Contains(pid))
                    {
                        // a second ChemDraw shows a window of its own: the user's, nothing to hand over (device test
                        // 2026-11-16: that window closed after 27 s was taken for a hand-over)
                        if (!ownWindow.Contains(pid) && app.ShowsOwnWindow(pid)) { ownWindow.Add(pid); Log.Write("dock: " + app.Kind + " process " + pid + " opened a window of its own; left alone"); }
                        continue;
                    }
                    if (!seen.Contains(pid)) continue;
                    // gone again soon without a window of its own: it handed over to the running program
                    if (!ownWindow.Contains(pid) && (DateTime.Now - newcomers[pid]).TotalSeconds <= 10)
                    {
                        handedOver[app] = DateTime.Now;
                        Log.Write("dock: " + app.Kind + " process " + pid + " handed over after " + (int)(DateTime.Now - newcomers[pid]).TotalMilliseconds + " ms");
                    }
                    newcomers.Remove(pid); ownWindow.Remove(pid);
                }
                seenPids[app] = now;
                DateTime when;
                if (handedOver.TryGetValue(app, out when) && (DateTime.Now - when).TotalMilliseconds >= 400)
                {
                    handedOver.Remove(app);
                    // a new window of its own for the user: nothing to do
                    IntPtr other = app.FindMainWindow();
                    if (other != IntPtr.Zero && other != pin.Hwnd) { Log.Write("dock: " + app.Kind + " opened a window of its own " + AppAdapter.Describe(other) + "; the pinned one stays"); continue; }
                    app.KeepOpen(pin.Pid);
                    ShowAskedFromOutside(app, "a new start that handed over");
                }
            }
        }

        // Windows tells us whenever another window comes to the front. When it is a pinned window and the window in front
        // before was not ours (nor the program's), the program brought itself up: asked for from outside. A click by the
        // user on the visible part of the pinned window (our window behind others) only brings our window up with it.
        void OnWinEvent(IntPtr hook, uint ev, IntPtr hwnd, int idObject, int idChild, uint thread, uint time)
        {
            try
            {
                if (ev != Native.EVENT_SYSTEM_FOREGROUND || hwnd == IntPtr.Zero) return;
                uint pid; Native.GetWindowThreadProcessId(hwnd, out pid);
                IntPtr prev = lastFg; uint prevPid = lastFgPid;
                lastFg = hwnd; lastFgPid = pid;
                if (launchForeground != null && waitingFor != null && !OwnerMinimized &&
                    (prevPid == MyPid || prevPid == pid) && waitingFor.ProcessIds().Contains(pid))
                {
                    ToolActivation.HideSplash(waitingFor, hwnd);
                    launchForeground.RestoreCurrent();
                    return;
                }
                Pin p = null;
                foreach (Pin x in pins) if (x.Hwnd == hwnd) p = x;
                if (p == null || prev == IntPtr.Zero || OwnerMinimized || waitingFor == p.App || !owner.IsHandleCreated) return;
                if (prevPid == MyPid || prevPid == p.Pid) return;
                foreach (Pin x in pins) if (x.Pid == prevPid) return;
                if (CursorOver(hwnd))
                {
                    // most likely a click on the part of it that showed (on her computer also a click 11 s after the first
                    // one, the mouse no longer pressed): our window comes up with it, nothing is said
                    RaiseOwnerUnder(p);
                    Log.Write("dock: " + p.App.Kind + " came to the front under the mouse while our window was behind " + AppAdapter.Describe(prev) + "; our window brought up with it");
                    return;
                }
                Log.Write("dock: " + p.App.Kind + " came to the front by itself after " + AppAdapter.Describe(prev));
                ShowAskedFromOutside(p.App, "it came to the front by itself");
            }
            catch (Exception ex) { Log.Write("dock: foreground event: " + ex.Message); }
        }

        // the mouse is over the window (the user clicked it, or at least is working right there)
        static bool CursorOver(IntPtr h)
        {
            POINT pt; RECT r;
            if (!Native.GetCursorPos(out pt) || !Native.GetWindowRect(h, out r)) return false;
            return pt.x >= r.left && pt.x < r.right && pt.y >= r.top && pt.y < r.bottom;
        }

        // our window directly under the pinned one (both in front of everything else), without taking the keyboard
        void RaiseOwnerUnder(Pin p)
        {
            if (!owner.IsHandleCreated || Native.IsIconic(owner.Handle)) return;
            Native.SetWindowPos(owner.Handle, p.Hwnd, 0, 0, 0, 0, Native.SWP_NOMOVE | Native.SWP_NOSIZE | Native.SWP_NOACTIVATE);
        }

        // A pinned program was asked for from outside: our window comes to the front with it on the left, and it gets
        // the keyboard (the user wanted that program). The status line says how to use it as a separate window.
        void ShowAskedFromOutside(AppAdapter app, string how)
        {
            Pin p = Find(app);
            if (p == null || OwnerMinimized) return;
            Log.Write("dock: " + app.Kind + " was asked for from outside (" + how + "): our window comes to the front with it on the left");
            RaiseOwnerUnder(p);
            if (Native.GetForegroundWindow() != p.Hwnd)
            {
                // a program in the background may not simply take the foreground: joined to the input of the window in front
                IntPtr fg = Native.GetForegroundWindow();
                uint dummy, fgThread = fg != IntPtr.Zero ? Native.GetWindowThreadProcessId(fg, out dummy) : 0, me = Native.GetCurrentThreadId();
                bool joined = fgThread != 0 && fgThread != me && Native.AttachThreadInput(me, fgThread, true);
                try { Native.BringWindowToTop(owner.Handle); Native.SetForegroundWindow(p.Hwnd); }
                finally { if (joined) Native.AttachThreadInput(me, fgThread, false); }
                RaiseOwnerUnder(p);
            }
            front = app;
            UpdateState();
            statusLabel.Text = Strings.F("dock_shown_outside", app.DisplayName);
        }

        // Record of pinned windows for the guard process: hwnd|pid|style|exstyle|owner|showCmd|left|top|right|bottom
        void WriteGuardFile()
        {
            try
            {
                StringBuilder sb = new StringBuilder();
                foreach (Pin p in pins)
                {
                    RECT n = p.Placement.rcNormalPosition;
                    sb.Append(p.Hwnd.ToInt64()).Append('|').Append(p.Pid).Append('|').Append(p.Style.ToInt64()).Append('|').Append(p.ExStyle.ToInt64()).Append('|')
                      .Append(p.Owner.ToInt64()).Append('|').Append(p.Placement.showCmd).Append('|').Append(n.left).Append('|').Append(n.top).Append('|').Append(n.right).Append('|').Append(n.bottom).Append("\r\n");
                }
                if (sb.Length == 0) { if (File.Exists(AppPaths.GuardFile)) File.Delete(AppPaths.GuardFile); return; }
                string tmp = AppPaths.GuardFile + ".tmp";
                File.WriteAllText(tmp, sb.ToString());
                if (File.Exists(AppPaths.GuardFile)) File.Delete(AppPaths.GuardFile);
                File.Move(tmp, AppPaths.GuardFile);
            }
            catch (Exception ex) { Log.Write("dock: guard record not written: " + ex.Message); }
        }
    }
}
