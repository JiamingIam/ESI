// ESI (Editor Supporting Information) - colours, fonts and the flat menu style of the window (decision D24: "简洁，不是简陋").
// The document side has the same palette in web/src/rw.css. C# 5.
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;

namespace ResearchWorkspace
{
    public static class Theme
    {
        public static readonly Color Text = Color.FromArgb(31, 41, 55);
        public static readonly Color Subtle = Color.FromArgb(107, 114, 128);
        public static readonly Color Border = Color.FromArgb(226, 229, 235);
        public static readonly Color Surface = Color.White;
        public static readonly Color Muted = Color.FromArgb(246, 247, 249);
        public static readonly Color Hover = Color.FromArgb(238, 242, 255);
        public static readonly Color Accent = Color.FromArgb(37, 99, 235);
        public static readonly Color Editing = Color.FromArgb(245, 158, 11);
        public static readonly Color EditingText = Color.FromArgb(146, 64, 14);
        public static readonly Color Stage = Color.FromArgb(46, 50, 58);

        // one font object per size and style, shared by the controls (they never dispose fonts given to them)
        const string Family = "Microsoft YaHei UI";
        static readonly Dictionary<string, Font> fonts = new Dictionary<string, Font>();
        public static Font Ui(float size) { return Get(size, FontStyle.Regular); }
        public static Font UiBold(float size) { return Get(size, FontStyle.Bold); }
        static Font Get(float size, FontStyle style)
        {
            string key = size.ToString(System.Globalization.CultureInfo.InvariantCulture) + "|" + style;
            Font f;
            if (!fonts.TryGetValue(key, out f)) { f = new Font(Family, size, style); fonts[key] = f; }
            return f;
        }

        public static ToolStripRenderer Renderer { get { return new FlatRenderer(); } }

        class Colors : ProfessionalColorTable
        {
            public override Color MenuStripGradientBegin { get { return Surface; } }
            public override Color MenuStripGradientEnd { get { return Surface; } }
            public override Color ToolStripDropDownBackground { get { return Surface; } }
            public override Color ImageMarginGradientBegin { get { return Surface; } }
            public override Color ImageMarginGradientMiddle { get { return Surface; } }
            public override Color ImageMarginGradientEnd { get { return Surface; } }
            public override Color MenuBorder { get { return Border; } }
            public override Color MenuItemBorder { get { return Color.Transparent; } }
            public override Color MenuItemSelected { get { return Hover; } }
            public override Color MenuItemSelectedGradientBegin { get { return Hover; } }
            public override Color MenuItemSelectedGradientEnd { get { return Hover; } }
            public override Color MenuItemPressedGradientBegin { get { return Hover; } }
            public override Color MenuItemPressedGradientEnd { get { return Hover; } }
            public override Color SeparatorDark { get { return Border; } }
            public override Color SeparatorLight { get { return Surface; } }
            public override Color StatusStripGradientBegin { get { return Muted; } }
            public override Color StatusStripGradientEnd { get { return Muted; } }
            public override Color ToolStripBorder { get { return Border; } }
        }

        class FlatRenderer : ToolStripProfessionalRenderer
        {
            public FlatRenderer() : base(new Colors()) { RoundedEdges = false; }

            protected override void OnRenderMenuItemBackground(ToolStripItemRenderEventArgs e)
            {
                if (!e.Item.Selected && !e.Item.Pressed) return;
                Rectangle r = new Rectangle(2, 1, e.Item.Width - 4, e.Item.Height - 2);
                e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
                using (GraphicsPath p = Round(r, 5)) using (SolidBrush b = new SolidBrush(Hover)) e.Graphics.FillPath(b, p);
            }

            protected override void OnRenderItemText(ToolStripItemTextRenderEventArgs e)
            {
                var label = e.Item as ToolStripLabel;
                if (e.Item.Enabled && e.TextColor != Subtle && (label == null || !label.IsLink)) e.TextColor = Text;
                base.OnRenderItemText(e);
            }

            protected override void OnRenderToolStripBorder(ToolStripRenderEventArgs e)
            {
                if (e.ToolStrip is ToolStripDropDown) { base.OnRenderToolStripBorder(e); return; }
                using (Pen p = new Pen(Border)) e.Graphics.DrawLine(p, 0, e.ToolStrip.Height - 1, e.ToolStrip.Width, e.ToolStrip.Height - 1);
            }
        }

        public static GraphicsPath Round(Rectangle r, int radius)
        {
            GraphicsPath p = new GraphicsPath();
            int d = radius * 2;
            p.AddArc(r.X, r.Y, d, d, 180, 90);
            p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            p.CloseFigure();
            return p;
        }

        // flat buttons of the left header
        public static void Flat(Button b, Color back, Color fore, Color border, bool bold)
        {
            if (b.FlatStyle != FlatStyle.Flat) b.FlatStyle = FlatStyle.Flat;
            if (b.BackColor != back) b.BackColor = back;
            if (b.ForeColor != fore) b.ForeColor = fore;
            if (b.FlatAppearance.BorderColor != border) b.FlatAppearance.BorderColor = border == Color.Transparent ? back : border;
            b.FlatAppearance.BorderSize = border == Color.Transparent ? 0 : 1;
            b.FlatAppearance.MouseOverBackColor = back == Surface || back == Muted ? Hover : ControlPaint.Light(back, 0.35f);
            b.FlatAppearance.MouseDownBackColor = back == Surface || back == Muted ? Color.FromArgb(224, 231, 255) : ControlPaint.Dark(back, 0.05f);
            Font f = bold ? UiBold(9.5f) : Ui(9.5f);
            if (b.Font != f) b.Font = f;
            b.Cursor = Cursors.Hand;
            b.UseVisualStyleBackColor = false;
        }
    }
}
