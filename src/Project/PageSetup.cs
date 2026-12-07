// ESI (Editor Supporting Information) - page setup of a document (decision D26; Jenny 2026-11-15: "纸张固定 A4、页边距 2.54 cm，改成默认，
// 这个可以需要有自定义功能"). A4 with 2.54 cm margins unless chosen otherwise; kept in project.json and used by the Word
// and PDF export. Sizes in centimetres, the paper size as for portrait. C# 5.
using System;
using System.Collections.Generic;
using System.Globalization;

namespace ResearchWorkspace
{
    public class PageSetup
    {
        public string Paper = "A4";                      // A4, Letter, A5, B5, Legal or Custom
        public double WidthCm = 21.0, HeightCm = 29.7;   // portrait
        public double TopCm = 2.54, BottomCm = 2.54, LeftCm = 2.54, RightCm = 2.54;
        public bool Landscape;
        // page numbers in the footer (ESI 0.2): "" = 1, 2, 3; "S" = S1, S2, S3 (what journals ask of Supporting
        // Information); "none" = no page numbers. Header: a line of text at the top of every page ("" = none).
        public string PageNumbers = "";
        public string Header = "";

        static readonly Dictionary<string, double[]> Papers = new Dictionary<string, double[]>
        {
            { "A4", new[] { 21.0, 29.7 } }, { "Letter", new[] { 21.59, 27.94 } }, { "A5", new[] { 14.8, 21.0 } },
            { "B5", new[] { 18.2, 25.7 } }, { "Legal", new[] { 21.59, 35.56 } },
        };

        public PageSetup Clone() { return (PageSetup)MemberwiseClone(); }

        static double Num(object v, double fallback)
        {
            if (v == null) return fallback;
            double d;
            return double.TryParse(Convert.ToString(v, CultureInfo.InvariantCulture), NumberStyles.Float, CultureInfo.InvariantCulture, out d) && !double.IsNaN(d) ? d : fallback;
        }
        static double Clamp(double v, double lo, double hi) { return v < lo ? lo : v > hi ? hi : v; }
        static string F(double v) { return Math.Round(v, 2).ToString("0.##", CultureInfo.InvariantCulture); }

        // project.json: "orientation", "paper", "pageWidth", "pageHeight", "margins": "top,bottom,left,right" (cm)
        public static PageSetup FromProject(Dictionary<string, object> d)
        {
            PageSetup p = new PageSetup();
            if (d == null) return p;
            p.Landscape = Json.Str(d, "orientation") == "landscape";
            string paper = Json.Str(d, "paper");
            if (paper.Length > 0) p.SetPaper(paper, Num(Get(d, "pageWidth"), p.WidthCm), Num(Get(d, "pageHeight"), p.HeightCm));
            string m = Json.Str(d, "margins");
            if (m.Length > 0)
            {
                string[] parts = m.Split(',');
                if (parts.Length == 4)
                {
                    p.TopCm = Clamp(Num(parts[0], 2.54), 0, 10); p.BottomCm = Clamp(Num(parts[1], 2.54), 0, 10);
                    p.LeftCm = Clamp(Num(parts[2], 2.54), 0, 10); p.RightCm = Clamp(Num(parts[3], 2.54), 0, 10);
                }
            }
            p.PageNumbers = CleanNumbers(Json.Str(d, "pageNumbers"));
            p.Header = CleanHeader(Json.Str(d, "header"));
            p.Fit();
            return p;
        }
        static object Get(Dictionary<string, object> d, string k) { object v; return d != null && d.TryGetValue(k, out v) ? v : null; }
        static string CleanNumbers(string v) { return v == "S" || v == "none" ? v : ""; }
        static string CleanHeader(string v)
        {
            v = (v ?? "").Replace("\r", " ").Replace("\n", " ").Trim();
            return v.Length > 200 ? v.Substring(0, 200) : v;
        }

        public void WriteTo(Dictionary<string, object> d)
        {
            d["orientation"] = Landscape ? "landscape" : "portrait";
            d["paper"] = Paper;
            d["pageWidth"] = F(WidthCm);
            d["pageHeight"] = F(HeightCm);
            d["margins"] = F(TopCm) + "," + F(BottomCm) + "," + F(LeftCm) + "," + F(RightCm);
            if (PageNumbers.Length > 0) d["pageNumbers"] = PageNumbers; else d.Remove("pageNumbers");
            if (Header.Length > 0) d["header"] = Header; else d.Remove("header");
        }

        // the page's "pageSetup" message: { orientation, paper, width, height, margins: { top, bottom, left, right } }
        public static PageSetup FromMessage(Dictionary<string, object> m, PageSetup current)
        {
            PageSetup p = current != null ? current.Clone() : new PageSetup();
            if (m.ContainsKey("orientation")) p.Landscape = Json.Str(m, "orientation") == "landscape";
            string paper = Json.Str(m, "paper");
            if (paper.Length > 0) p.SetPaper(paper, Num(Get(m, "width"), p.WidthCm), Num(Get(m, "height"), p.HeightCm));
            Dictionary<string, object> mg = Get(m, "margins") as Dictionary<string, object>;
            if (mg != null)
            {
                p.TopCm = Clamp(Num(Get(mg, "top"), p.TopCm), 0, 10); p.BottomCm = Clamp(Num(Get(mg, "bottom"), p.BottomCm), 0, 10);
                p.LeftCm = Clamp(Num(Get(mg, "left"), p.LeftCm), 0, 10); p.RightCm = Clamp(Num(Get(mg, "right"), p.RightCm), 0, 10);
            }
            if (m.ContainsKey("pageNumbers")) p.PageNumbers = CleanNumbers(Json.Str(m, "pageNumbers"));
            if (m.ContainsKey("header")) p.Header = CleanHeader(Json.Str(m, "header"));
            p.Fit();
            return p;
        }

        public Dictionary<string, object> ToMessage()
        {
            Dictionary<string, object> mg = new Dictionary<string, object>();
            mg["top"] = TopCm; mg["bottom"] = BottomCm; mg["left"] = LeftCm; mg["right"] = RightCm;
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["paper"] = Paper; d["width"] = WidthCm; d["height"] = HeightCm; d["margins"] = mg;
            d["orientation"] = Landscape ? "landscape" : "portrait";
            d["pageNumbers"] = PageNumbers; d["header"] = Header;
            return d;
        }

        void SetPaper(string paper, double w, double h)
        {
            double[] size;
            if (Papers.TryGetValue(paper, out size)) { Paper = paper; WidthCm = size[0]; HeightCm = size[1]; }
            else { Paper = "Custom"; WidthCm = Clamp(Math.Min(w, h), 5, 60); HeightCm = Clamp(Math.Max(w, h), 5, 60); }
        }
        // at least 2 cm of text in each direction
        void Fit()
        {
            double w = Landscape ? HeightCm : WidthCm, h = Landscape ? WidthCm : HeightCm;
            if (LeftCm + RightCm > w - 2) { double s = (w - 2) / (LeftCm + RightCm); LeftCm *= s; RightCm *= s; }
            if (TopCm + BottomCm > h - 2) { double s = (h - 2) / (TopCm + BottomCm); TopCm *= s; BottomCm *= s; }
        }

        public bool Same(PageSetup o)
        {
            return o != null && o.Paper == Paper && o.Landscape == Landscape && o.PageNumbers == PageNumbers && o.Header == Header && Math.Abs(o.WidthCm - WidthCm) < 0.005 && Math.Abs(o.HeightCm - HeightCm) < 0.005 &&
                Math.Abs(o.TopCm - TopCm) < 0.005 && Math.Abs(o.BottomCm - BottomCm) < 0.005 && Math.Abs(o.LeftCm - LeftCm) < 0.005 && Math.Abs(o.RightCm - RightCm) < 0.005;
        }

        // ---------- in Word's units (twips: 1/1440 inch) ----------
        static int Tw(double cm) { return (int)Math.Round(cm * 1440.0 / 2.54); }
        public int PageWTw { get { return Tw(Landscape ? HeightCm : WidthCm); } }
        public int PageHTw { get { return Tw(Landscape ? WidthCm : HeightCm); } }
        public int TopTw { get { return Tw(TopCm); } }
        public int BottomTw { get { return Tw(BottomCm); } }
        public int LeftTw { get { return Tw(LeftCm); } }
        public int RightTw { get { return Tw(RightCm); } }
        public int TextWTw { get { return PageWTw - LeftTw - RightTw; } }
        public int TextHTw { get { return PageHTw - TopTw - BottomTw; } }
        public string Describe()
        {
            return Paper + " " + F(WidthCm) + "x" + F(HeightCm) + " cm" + (Landscape ? " landscape" : "") + ", margins " + F(TopCm) + "/" + F(BottomCm) + "/" + F(LeftCm) + "/" + F(RightCm) +
                ", page numbers " + (PageNumbers == "none" ? "none" : PageNumbers + "1") + (Header.Length > 0 ? ", header \"" + Header + "\"" : "");
        }
    }
}
