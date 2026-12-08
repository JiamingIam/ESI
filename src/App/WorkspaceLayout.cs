using System;
using System.Drawing;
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
        string workspaceDisplay;
        bool toolsWhileWriting;

        void PopulateLayouts()
        {
            while (layoutMenu.DropDownItems.Count != 0) layoutMenu.DropDownItems[0].Dispose();
            AddLayoutItem("workspace_split", "split", "");
            AddLayoutItem("workspace_focus", "focus", "");
            Screen editorScreen = Screen.FromControl(this);
            int count = 0;
            foreach (Screen screen in Screen.AllScreens)
            {
                if (screen.DeviceName == editorScreen.DeviceName) continue;
                AddLayoutItem("workspace_dual", "dual", screen.DeviceName);
                count++;
            }
            if (count == 0) layoutMenu.DropDownItems.Add(new ToolStripMenuItem(Strings.T("workspace_connect")) { Enabled = false });
        }

        void AddLayoutItem(string label, string mode, string display)
        {
            var item = new ToolStripMenuItem(Strings.T(label) + (display.Length == 0 ? "" : " · " + display.Substring(display.LastIndexOf('\\') + 1)));
            bool detached = toolWindow != null && toolWindow.Visible;
            item.Checked = mode == "dual" ? detached && Screen.FromControl(toolWindow).DeviceName == display :
                mode == "focus" ? Settings.Current.WorkspaceLayout == "focus" : !detached && Settings.Current.WorkspaceLayout != "focus";
            item.Click += delegate { SetWorkspaceLayout(mode, display); };
            layoutMenu.DropDownItems.Add(item);
        }

        void SetWorkspaceLayout(string mode, string display)
        {
            if (closing || leavingProject || busy) return;
            if (mode == "focus" && !FinishActive("writing layout")) return;
            toolsWhileWriting = false;
            if (mode == "focus") dock.SelectArchive(false);
            Settings.Current.WorkspaceLayout = mode;
            Settings.Current.ToolDisplay = display;
            Settings.Current.Save();
            ApplyWorkspaceLayout();
        }

        void ApplyWorkspaceLayout()
        {
            if (split == null || closing || IsDisposed || !IsHandleCreated) return;
            Screen target = null;
            Screen editorScreen = Screen.FromControl(this);
            workspaceDisplay = editorScreen.DeviceName;
            if (project != null && Settings.Current.WorkspaceLayout == "dual")
            {
                foreach (Screen screen in Screen.AllScreens)
                    if (screen.DeviceName != editorScreen.DeviceName && screen.DeviceName == Settings.Current.ToolDisplay) target = screen;
            }
            bool hidden = project == null || (Settings.Current.WorkspaceLayout == "focus" && !toolsWhileWriting && !dock.ArchiveSelected);
            PlaceWorkspace(target, hidden);
        }

        void PlaceWorkspace(Screen target, bool hidden)
        {
            if (target != null)
            {
                if (toolWindow == null)
                {
                    toolWindow = new ToolWindow { Text = Strings.T("workspace_tools"), ShowInTaskbar = false,
                        StartPosition = FormStartPosition.Manual, FormBorderStyle = FormBorderStyle.FixedToolWindow,
                        MaximizeBox = false, MinimizeBox = false };
                    toolWindow.FormClosing += delegate(object sender, FormClosingEventArgs e) {
                        if (e.CloseReason == CloseReason.UserClosing && !closing) { e.Cancel = true; SetWorkspaceLayout("split", ""); }
                    };
                    toolWindow.LocationChanged += delegate { dock.Reposition(true); };
                    toolWindow.Activated += delegate { dock.OrderToolWindow(); };
                    toolWindow.SizeChanged += delegate { dock.Reposition(true); };
                }
                toolWindow.Bounds = target.WorkingArea;
                if (dock.Parent != toolWindow) toolWindow.Controls.Add(dock);
                if (!toolWindow.Visible) toolWindow.Show(this);
            }
            else if (dock.Parent != split.Panel1) split.Panel1.Controls.Add(dock);
            split.Panel1Collapsed = hidden || target != null;
            dock.WorkspaceChanged(hidden);
            if (target == null && toolWindow != null) toolWindow.Hide();
            ApplySplit();
        }
    }
}
