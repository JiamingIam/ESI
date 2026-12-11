using System;
using System.Drawing;
using System.Linq;
using System.Windows.Forms;

namespace ResearchWorkspace
{
    public partial class MainForm
    {
        sealed class ToolWindow : Form
        {
            protected override bool ShowWithoutActivation { get { return true; } }
        }

        readonly ToolStripMenuItem layoutMenu = new ToolStripMenuItem();
        ToolWindow toolWindow;
        string workspaceDisplay, placedToolDisplay;
        Rectangle placedToolArea;
        bool toolsWhileWriting, arrangingWorkspace;

        void PopulateLayouts()
        {
            while (layoutMenu.DropDownItems.Count != 0) layoutMenu.DropDownItems[0].Dispose();
            var screens = Screen.AllScreens.OrderBy(s => s.Bounds.Left).ThenBy(s => s.Bounds.Top).ToArray();
            var writer = Screen.FromControl(this);
            bool detached = toolWindow != null && toolWindow.Visible;
            bool splitMode = !detached && Settings.Current.WorkspaceLayout != "focus";
            AddChoice(layoutMenu, Strings.T("workspace_left"), splitMode && !Settings.Current.ToolsOnRight,
                delegate { SetWorkspaceLayout("split", "left"); });
            AddChoice(layoutMenu, Strings.T("workspace_right"), splitMode && Settings.Current.ToolsOnRight,
                delegate { SetWorkspaceLayout("split", "right"); });
            AddChoice(layoutMenu, Strings.T("workspace_focus"), Settings.Current.WorkspaceLayout == "focus",
                delegate { SetWorkspaceLayout("focus", ""); });
            layoutMenu.DropDownItems.Add(new ToolStripSeparator());
            AddChoice(layoutMenu, Strings.T("workspace_float"), detached, delegate {
                var destination = screens.FirstOrDefault(s => s.DeviceName == Settings.Current.ToolDisplay) ??
                    screens.FirstOrDefault(s => s.DeviceName != writer.DeviceName) ?? writer;
                SetWorkspaceLayout("dual", destination.DeviceName);
            });
            if (screens.Length < 2) return;
            var toolMenu = new ToolStripMenuItem(Strings.T("workspace_move_tools"));
            var writerMenu = new ToolStripMenuItem(Strings.T("workspace_move_writer"));
            layoutMenu.DropDownItems.Add(toolMenu);
            layoutMenu.DropDownItems.Add(writerMenu);
            foreach (Screen screen in screens)
            {
                var destination = screen;
                string id = screen.DeviceName.Substring(screen.DeviceName.LastIndexOf('\\') + 1);
                string label = Strings.F("workspace_display", id.StartsWith("DISPLAY") ? id.Substring(7) : id)
                    + (screen.Primary ? " · " + Strings.T("workspace_primary") : "")
                    + " · " + screen.Bounds.Width + " × " + screen.Bounds.Height;
                AddChoice(toolMenu, label, detached && Screen.FromControl(toolWindow).DeviceName == screen.DeviceName,
                    delegate { SetWorkspaceLayout("dual", destination.DeviceName); });
                AddChoice(writerMenu, label, writer.DeviceName == screen.DeviceName,
                    delegate { MoveManuscript(destination, false); });
            }
            if (detached && Screen.FromControl(toolWindow).DeviceName != writer.DeviceName)
                AddChoice(layoutMenu, Strings.T("workspace_swap"), false, delegate { MoveManuscript(Screen.FromControl(toolWindow), true); });
        }

        static void AddChoice(ToolStripMenuItem menu, string label, bool selected, Action select)
        {
            var item = new ToolStripMenuItem(label) { Checked = selected };
            item.Click += delegate { select(); };
            menu.DropDownItems.Add(item);
        }

        void SetWorkspaceLayout(string mode, string display)
        {
            if (closing || leavingProject || busy) return;
            if (mode == "focus" && !FinishActive("writing layout")) return;
            toolsWhileWriting = false;
            if (mode == "focus") dock.SelectArchive(false);
            var settings = Settings.Current;
            settings.WorkspaceLayout = mode;
            if (mode == "dual") settings.ToolDisplay = display;
            if (mode == "split" && display.Length != 0) settings.ToolsOnRight = display == "right";
            settings.Save();
            ApplyWorkspaceLayout();
            if (mode == "dual" && toolWindow != null && toolWindow.WindowState == FormWindowState.Minimized)
                toolWindow.WindowState = settings.ToolMaximized ? FormWindowState.Maximized : FormWindowState.Normal;
        }

        void ApplyWorkspaceLayout()
        {
            if (arrangingWorkspace || split == null || closing || IsDisposed || !IsHandleCreated) return;
            workspaceDisplay = Screen.FromControl(this).DeviceName;
            Screen target = null;
            if (project != null && Settings.Current.WorkspaceLayout == "dual")
                target = Screen.AllScreens.FirstOrDefault(s => s.DeviceName == Settings.Current.ToolDisplay);
            bool hidden = project == null || (Settings.Current.WorkspaceLayout == "focus" && !toolsWhileWriting && !dock.ArchiveSelected);
            PlaceWorkspace(target, hidden);
        }

        static Rectangle RelativeBounds(Rectangle bounds, Rectangle area)
        {
            return new Rectangle((int)Math.Round((bounds.X - area.X) * 10000.0 / area.Width),
                (int)Math.Round((bounds.Y - area.Y) * 10000.0 / area.Height),
                (int)Math.Round(bounds.Width * 10000.0 / area.Width), (int)Math.Round(bounds.Height * 10000.0 / area.Height));
        }

        static Rectangle BoundsOnScreen(Rectangle placement, Rectangle area, Size minimum)
        {
            if (placement.Width <= 0 || placement.Height <= 0)
                placement = new Rectangle(1000, 1000, 8000, 8000);
            int width = Math.Min(area.Width, Math.Max(minimum.Width, (int)Math.Round(Math.Min(10000, placement.Width) * area.Width / 10000.0)));
            int height = Math.Min(area.Height, Math.Max(minimum.Height, (int)Math.Round(Math.Min(10000, placement.Height) * area.Height / 10000.0)));
            int x = (int)Math.Round(Math.Max(0, Math.Min(10000, placement.X)) * area.Width / 10000.0);
            int y = (int)Math.Round(Math.Max(0, Math.Min(10000, placement.Y)) * area.Height / 10000.0);
            return new Rectangle(area.Left + Math.Min(x, area.Width - width), area.Top + Math.Min(y, area.Height - height), width, height);
        }

        void MoveManuscript(Screen target, bool swap)
        {
            var source = Screen.FromControl(this);
            if (closing || leavingProject || busy || source.DeviceName == target.DeviceName) return;
            arrangingWorkspace = true;
            try
            {
                bool maximized = WindowState == FormWindowState.Maximized;
                WindowState = FormWindowState.Normal;
                var relative = RelativeBounds(Bounds, source.WorkingArea);
                Bounds = BoundsOnScreen(relative, target.WorkingArea, MinimumSize);
                if (maximized) WindowState = FormWindowState.Maximized;
                if (swap) Settings.Current.ToolDisplay = source.DeviceName;
                Settings.Current.Save();
            }
            finally { arrangingWorkspace = false; }
            ApplyWorkspaceLayout();
        }

        void CreateToolWindow()
        {
            toolWindow = new ToolWindow { Text = Strings.T("workspace_tools"), ShowInTaskbar = true,
                StartPosition = FormStartPosition.Manual, FormBorderStyle = FormBorderStyle.Sizable,
                MinimumSize = new Size(260, 200) };
            toolWindow.FormClosing += delegate(object sender, FormClosingEventArgs e) {
                if (e.CloseReason == CloseReason.UserClosing && !closing) { e.Cancel = true; SetWorkspaceLayout("split", ""); }
            };
            toolWindow.LocationChanged += delegate { dock.Reposition(true); };
            toolWindow.Activated += delegate { dock.OrderToolWindow(); };
            toolWindow.ResizeEnd += delegate { RememberToolPlacement(); };
            toolWindow.SizeChanged += delegate {
                if (!arrangingWorkspace && toolWindow.Visible && toolWindow.WindowState != FormWindowState.Minimized &&
                    Settings.Current.ToolMaximized != (toolWindow.WindowState == FormWindowState.Maximized))
                {
                    Settings.Current.ToolMaximized = toolWindow.WindowState == FormWindowState.Maximized;
                    Settings.Current.Save();
                }
                dock.Reposition(true);
            };
        }

        void RememberToolPlacement()
        {
            if (arrangingWorkspace || closing || !toolWindow.Visible || toolWindow.WindowState == FormWindowState.Minimized) return;
            var screen = Screen.FromControl(toolWindow);
            var settings = Settings.Current;
            settings.ToolDisplay = placedToolDisplay = screen.DeviceName;
            placedToolArea = screen.WorkingArea;
            if (toolWindow.WindowState == FormWindowState.Normal)
                settings.ToolPlacement = RelativeBounds(toolWindow.Bounds, placedToolArea);
            settings.Save();
        }

        void PlaceWorkspace(Screen target, bool hidden)
        {
            arrangingWorkspace = true;
            try
            {
                // Mirroring only the splitter keeps the editor, menus and native tools in their normal reading order.
                split.RightToLeft = Settings.Current.ToolsOnRight ? RightToLeft.Yes : RightToLeft.No;
                if (target != null)
                {
                    if (toolWindow == null) CreateToolWindow();
                    if (!toolWindow.Visible || placedToolDisplay != target.DeviceName || placedToolArea != target.WorkingArea)
                    {
                        toolWindow.WindowState = FormWindowState.Normal;
                        placedToolDisplay = target.DeviceName;
                        placedToolArea = target.WorkingArea;
                        var bounds = BoundsOnScreen(Settings.Current.ToolPlacement, placedToolArea, toolWindow.MinimumSize);
                        toolWindow.Bounds = bounds;
                        if (dock.Parent != toolWindow) toolWindow.Controls.Add(dock);
                        if (!toolWindow.Visible) toolWindow.Show(this);
                        // Creating or crossing a per-monitor DPI window can adjust the initial bounds.
                        if (toolWindow.Bounds != bounds) toolWindow.Bounds = bounds;
                        if (Settings.Current.ToolMaximized) toolWindow.WindowState = FormWindowState.Maximized;
                    }
                }
                else if (dock.Parent != split.Panel1) split.Panel1.Controls.Add(dock);
                split.Panel1Collapsed = hidden || target != null;
                dock.WorkspaceChanged(hidden);
                if (target == null && toolWindow != null) toolWindow.Hide();
                ApplySplit();
            }
            finally { arrangingWorkspace = false; }
        }
    }
}
