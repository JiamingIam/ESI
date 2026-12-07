// ESI (Editor Supporting Information) - Word equations (OMML) back to TeX, for bringing a Word file back (decision D26).
// An equation exported from here and not touched in Word gets its original TeX back: the export keeps each
// equation's "skeleton" (its structure and text, without formatting details Word may rewrite) next to its TeX, and an
// equation with the same skeleton is the same equation. Equations written or changed in Word are converted here.
// C# 5.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Xml;

namespace ResearchWorkspace
{
    public static class OmmlText
    {
        public const string M = "http://schemas.openxmlformats.org/officeDocument/2006/math";
        public const string W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

        // ---------------- skeleton: structure + text, independent of run splits and run formatting ----------------
        static readonly HashSet<string> KeyProps = new HashSet<string> { "chr", "begChr", "sepChr", "endChr", "type", "pos", "degHide" };
        public static string Skeleton(XmlNode n)
        {
            StringBuilder s = new StringBuilder();
            Skel(n, s);
            return s.ToString();
        }
        public static string Skeleton(string ommlInner)
        {
            XmlDocument d = Parse(ommlInner);
            return d == null ? "" : Skeleton(d.DocumentElement);
        }
        static void Skel(XmlNode n, StringBuilder s)
        {
            foreach (XmlNode c in n.ChildNodes)
            {
                if (c.NodeType != XmlNodeType.Element || c.NamespaceURI != M) continue;
                string ln = c.LocalName;
                if (ln == "t") { s.Append(Clean(c.InnerText)); continue; }
                if (ln == "r") { Skel(c, s); continue; }
                if (ln.EndsWith("Pr", StringComparison.Ordinal))
                {
                    if (ln == "rPr") continue;
                    string owner = ln.Substring(0, ln.Length - 2);
                    foreach (XmlNode p in c.ChildNodes)
                        if (p.NodeType == XmlNodeType.Element && p.NamespaceURI == M && KeyProps.Contains(p.LocalName))
                        {
                            // Word leaves out what is the default when it saves ("(" and ")" around, ∫ for a big operator …)
                            string v = Val(p);
                            if (p.LocalName == "degHide") v = v == "" || v == "1" || v == "on" || v == "true" ? "1" : "0";
                            string def;
                            if (Defaults.TryGetValue(owner + "." + p.LocalName, out def) && v == def) continue;
                            s.Append("[" + p.LocalName + "=" + v + "]");
                        }
                    continue;
                }
                s.Append("<" + ln + ">");
                Skel(c, s);
                s.Append("</>");
            }
        }
        static readonly Dictionary<string, string> Defaults = new Dictionary<string, string>
        {
            { "d.begChr", "(" }, { "d.endChr", ")" }, { "d.sepChr", "|" }, { "nary.chr", "\u222B" }, { "f.type", "bar" },
            { "bar.pos", "bot" }, { "groupChr.pos", "bot" }, { "groupChr.chr", "\u23DF" }, { "acc.chr", "\u0302" }, { "rad.degHide", "0" },
        };
        // and writes the minus sign as "-" (shown as a minus in an equation)
        static string Clean(string t) { return (t ?? "").Replace("\u200B", "").Replace("\u2061", "").Replace(" ", "").Replace('\u2212', '-'); }
        static string Val(XmlNode p) { XmlAttribute a = p.Attributes != null ? p.Attributes["val", M] : null; return a != null ? a.Value : ""; }

        public static XmlDocument Parse(string inner)
        {
            try
            {
                XmlDocument d = new XmlDocument();
                d.XmlResolver = null;
                XmlReaderSettings rs = new XmlReaderSettings();
                rs.DtdProcessing = DtdProcessing.Prohibit;
                rs.XmlResolver = null;
                using (XmlReader r = XmlReader.Create(new StringReader("<m:oMath xmlns:m=\"" + M + "\" xmlns:w=\"" + W + "\">" + inner + "</m:oMath>"), rs)) d.Load(r);
                return d;
            }
            catch (XmlException) { return null; }
        }

        // ---------------- OMML → TeX ----------------
        public static string ToTex(XmlNode n) { return Trim(Conv(n, false)); }

        static string Trim(string s) { return System.Text.RegularExpressions.Regex.Replace(s ?? "", @"\s+", " ").Trim(); }
        static XmlNode Child(XmlNode n, string name)
        {
            foreach (XmlNode c in n.ChildNodes) if (c.NodeType == XmlNodeType.Element && c.NamespaceURI == M && c.LocalName == name) return c;
            return null;
        }
        static string PropVal(XmlNode n, string pr, string name, string fallback)
        {
            XmlNode p = Child(n, pr);
            XmlNode v = p != null ? Child(p, name) : null;
            if (v == null) return fallback;
            XmlAttribute a = v.Attributes != null ? v.Attributes["val", M] : null;
            return a != null ? a.Value : (name.EndsWith("Hide", StringComparison.Ordinal) ? "1" : fallback);
        }
        static string Arg(XmlNode n, string name, bool arr) { XmlNode c = Child(n, name); return c != null ? Conv(c, arr) : ""; }
        static string Group(string s)
        {
            s = Trim(s);
            if (s.Length == 0) return "{}";
            if (s.Length == 1 || System.Text.RegularExpressions.Regex.IsMatch(s, @"^\\[A-Za-z]+$")) return s;
            return "{" + s + "}";
        }

        static string Conv(XmlNode n, bool arr)
        {
            StringBuilder s = new StringBuilder();
            foreach (XmlNode c in n.ChildNodes)
            {
                if (c.NodeType != XmlNodeType.Element) continue;
                if (c.NamespaceURI != M) continue;
                string ln = c.LocalName;
                if (ln.EndsWith("Pr", StringComparison.Ordinal)) continue;
                switch (ln)
                {
                    case "oMath": case "e": case "num": case "den": case "sub": case "sup": case "deg": case "lim": case "fName": case "box":
                        s.Append(Conv(c, arr)); break;
                    case "r": s.Append(Run(c, arr)); break;
                    case "f":
                        {
                            string type = PropVal(c, "fPr", "type", "bar"), num = Arg(c, "num", arr), den = Arg(c, "den", arr);
                            if (type == "lin") s.Append(Group(num) + "/" + Group(den));
                            else if (type == "noBar") s.Append("\\genfrac{}{}{0pt}{}{" + num + "}{" + den + "}");
                            else s.Append("\\frac{" + num + "}{" + den + "}");
                            break;
                        }
                    case "sSup": s.Append(Group(Arg(c, "e", arr)) + "^{" + Arg(c, "sup", arr) + "}"); break;
                    case "sSub": s.Append(Group(Arg(c, "e", arr)) + "_{" + Arg(c, "sub", arr) + "}"); break;
                    case "sSubSup": s.Append(Group(Arg(c, "e", arr)) + "_{" + Arg(c, "sub", arr) + "}^{" + Arg(c, "sup", arr) + "}"); break;
                    case "sPre": s.Append("{}_{" + Arg(c, "sub", arr) + "}^{" + Arg(c, "sup", arr) + "}" + Group(Arg(c, "e", arr))); break;
                    case "rad":
                        {
                            string deg = Trim(Arg(c, "deg", arr));
                            bool hide = PropVal(c, "radPr", "degHide", "0") == "1" || PropVal(c, "radPr", "degHide", "0") == "on" || deg.Length == 0;
                            s.Append(hide ? "\\sqrt{" + Arg(c, "e", arr) + "}" : "\\sqrt[" + deg + "]{" + Arg(c, "e", arr) + "}");
                            break;
                        }
                    case "nary":
                        {
                            string chr = PropVal(c, "naryPr", "chr", "∫");
                            string op = Nary(chr);
                            bool subHide = IsOn(PropVal(c, "naryPr", "subHide", "0")), supHide = IsOn(PropVal(c, "naryPr", "supHide", "0"));
                            string sub = Trim(Arg(c, "sub", arr)), sup = Trim(Arg(c, "sup", arr));
                            s.Append(op);
                            if (!subHide && sub.Length > 0) s.Append("_{" + sub + "}");
                            if (!supHide && sup.Length > 0) s.Append("^{" + sup + "}");
                            s.Append(" " + Arg(c, "e", arr) + " ");
                            break;
                        }
                    case "d":
                        {
                            string beg = PropVal(c, "dPr", "begChr", "("), end = PropVal(c, "dPr", "endChr", ")"), sep = PropVal(c, "dPr", "sepChr", "|");
                            List<string> parts = new List<string>();
                            foreach (XmlNode e in c.ChildNodes) if (e.NodeType == XmlNodeType.Element && e.NamespaceURI == M && e.LocalName == "e") parts.Add(Conv(e, arr));
                            s.Append("\\left" + Delim(beg) + " " + string.Join(" \\middle" + Delim(sep) + " ", parts) + " \\right" + Delim(end));
                            break;
                        }
                    case "func":
                        {
                            XmlNode fn = Child(c, "fName");
                            string name = fn != null ? FuncName(fn, arr) : "";
                            s.Append(name + " " + Group(Arg(c, "e", arr)) + " ");
                            break;
                        }
                    case "limLow":
                        {
                            string e = Trim(Arg(c, "e", arr));
                            if (e == "\\lim" || e == "\\mathrm{lim}" || e == "lim" || e == "\\max" || e == "\\min" || e == "\\sup" || e == "\\inf")
                                s.Append((e.StartsWith("\\", StringComparison.Ordinal) && e != "\\mathrm{lim}" ? e : "\\lim") + "_{" + Arg(c, "lim", arr) + "}");
                            else s.Append("\\underset{" + Arg(c, "lim", arr) + "}{" + e + "}");
                            break;
                        }
                    case "limUpp": s.Append("\\overset{" + Arg(c, "lim", arr) + "}{" + Arg(c, "e", arr) + "}"); break;
                    case "acc": s.Append(Accent(PropVal(c, "accPr", "chr", "̂")) + "{" + Arg(c, "e", arr) + "}"); break;
                    case "bar": s.Append((PropVal(c, "barPr", "pos", "bot") == "top" ? "\\overline{" : "\\underline{") + Arg(c, "e", arr) + "}"); break;
                    case "groupChr":
                        {
                            string chr = PropVal(c, "groupChrPr", "chr", "⏟"), pos = PropVal(c, "groupChrPr", "pos", "bot");
                            if (chr == "⏞" || chr == "⏜") s.Append("\\overbrace{" + Arg(c, "e", arr) + "}");
                            else if (chr == "⏟" || chr == "⏝") s.Append("\\underbrace{" + Arg(c, "e", arr) + "}");
                            else s.Append((pos == "top" ? "\\overset{" : "\\underset{") + Chars(chr, false) + "}{" + Arg(c, "e", arr) + "}");
                            break;
                        }
                    case "borderBox":
                        {
                            XmlNode pr = Child(c, "borderBoxPr");
                            bool strike = pr != null && (Child(pr, "strikeBLTR") != null || Child(pr, "strikeTLBR") != null || Child(pr, "strikeH") != null);
                            s.Append((strike ? "\\cancel{" : "\\boxed{") + Arg(c, "e", arr) + "}");
                            break;
                        }
                    case "phant": s.Append("\\phantom{" + Arg(c, "e", arr) + "}"); break;
                    case "m":
                        {
                            List<string> rows = new List<string>();
                            foreach (XmlNode mr in c.ChildNodes)
                            {
                                if (mr.NodeType != XmlNodeType.Element || mr.LocalName != "mr") continue;
                                List<string> cells = new List<string>();
                                foreach (XmlNode e in mr.ChildNodes) if (e.NodeType == XmlNodeType.Element && e.LocalName == "e") cells.Add(Trim(Conv(e, arr)));
                                rows.Add(string.Join(" & ", cells));
                            }
                            s.Append("\\begin{matrix} " + string.Join(" \\\\ ", rows) + " \\end{matrix}");
                            break;
                        }
                    case "eqArr":
                        {
                            List<string> rows = new List<string>();
                            foreach (XmlNode e in c.ChildNodes) if (e.NodeType == XmlNodeType.Element && e.LocalName == "e") rows.Add(Trim(Conv(e, true)));
                            s.Append("\\begin{aligned} " + string.Join(" \\\\ ", rows) + " \\end{aligned}");
                            break;
                        }
                    default: s.Append(Conv(c, arr)); break;
                }
            }
            return s.ToString();
        }
        static bool IsOn(string v) { return v == "1" || v == "on" || v == "true"; }

        static readonly Dictionary<string, string> Funcs = new Dictionary<string, string>
        {
            { "sin", "\\sin" }, { "cos", "\\cos" }, { "tan", "\\tan" }, { "cot", "\\cot" }, { "sec", "\\sec" }, { "csc", "\\csc" },
            { "arcsin", "\\arcsin" }, { "arccos", "\\arccos" }, { "arctan", "\\arctan" }, { "sinh", "\\sinh" }, { "cosh", "\\cosh" }, { "tanh", "\\tanh" },
            { "ln", "\\ln" }, { "log", "\\log" }, { "lg", "\\lg" }, { "exp", "\\exp" }, { "lim", "\\lim" }, { "max", "\\max" }, { "min", "\\min" },
            { "det", "\\det" }, { "sup", "\\sup" }, { "inf", "\\inf" }, { "arg", "\\arg" }, { "deg", "\\deg" }, { "dim", "\\dim" }, { "gcd", "\\gcd" },
        };
        static string FuncName(XmlNode fn, bool arr)
        {
            // a plain name: \sin, \ln …, else \operatorname{…}; a name with limits (lim under it) is converted as it is
            string text = "";
            bool plainRuns = true;
            foreach (XmlNode c in fn.ChildNodes)
            {
                if (c.NodeType != XmlNodeType.Element || c.NamespaceURI != M || c.LocalName.EndsWith("Pr", StringComparison.Ordinal)) continue;
                if (c.LocalName == "r") { XmlNode t = Child(c, "t"); text += t != null ? t.InnerText : ""; }
                else plainRuns = false;
            }
            if (plainRuns)
            {
                text = text.Trim();
                string f;
                if (Funcs.TryGetValue(text, out f)) return f;
                return "\\operatorname{" + Esc(text) + "}";
            }
            string inner = Trim(Conv(fn, arr));
            foreach (KeyValuePair<string, string> kv in Funcs) inner = inner.Replace("\\mathrm{" + kv.Key + "}", kv.Value);
            return inner;
        }

        static string Run(XmlNode r, bool arr)
        {
            XmlNode pr = Child(r, "rPr");
            bool nor = pr != null && Child(pr, "nor") != null;
            string sty = pr != null ? PropVal(r, "rPr", "sty", "") : "", scr = pr != null ? PropVal(r, "rPr", "scr", "") : "";
            StringBuilder text = new StringBuilder();
            foreach (XmlNode c in r.ChildNodes)
            {
                if (c.NodeType != XmlNodeType.Element) continue;
                if (c.LocalName == "t") text.Append(c.InnerText);
                else if (c.LocalName == "br") text.Append(" ");
            }
            string t = text.ToString().Replace("​", "").Replace("⁡", "");
            if (t.Length == 0) return "";
            if (nor) return "\\text{" + EscText(t) + "}";
            string body = Chars(t, arr);
            bool letters = System.Text.RegularExpressions.Regex.IsMatch(t, @"[A-Za-z]");
            string wrap = null;
            if (scr == "double-struck") wrap = "\\mathbb";
            else if (scr == "script") wrap = "\\mathcal";
            else if (scr == "fraktur") wrap = "\\mathfrak";
            else if (scr == "sans-serif") wrap = "\\mathsf";
            else if (scr == "monospace") wrap = "\\mathtt";
            else if (sty == "b") wrap = "\\mathbf";
            else if (sty == "bi") wrap = "\\boldsymbol";
            else if (sty == "p" && letters)
            {
                string f;
                if (Funcs.TryGetValue(t.Trim(), out f)) return f + " ";
                wrap = "\\mathrm";
            }
            return wrap != null ? wrap + "{" + body + "}" : body;
        }

        static readonly Dictionary<char, string> Sym = new Dictionary<char, string>
        {
            { 'α', "\\alpha" }, { 'β', "\\beta" }, { 'γ', "\\gamma" }, { 'δ', "\\delta" }, { 'ε', "\\varepsilon" }, { 'ϵ', "\\epsilon" }, { 'ζ', "\\zeta" },
            { 'η', "\\eta" }, { 'θ', "\\theta" }, { 'ϑ', "\\vartheta" }, { 'ι', "\\iota" }, { 'κ', "\\kappa" }, { 'λ', "\\lambda" }, { 'μ', "\\mu" },
            { 'ν', "\\nu" }, { 'ξ', "\\xi" }, { 'π', "\\pi" }, { 'ρ', "\\rho" }, { 'σ', "\\sigma" }, { 'ς', "\\varsigma" }, { 'τ', "\\tau" },
            { 'υ', "\\upsilon" }, { 'φ', "\\varphi" }, { 'ϕ', "\\phi" }, { 'χ', "\\chi" }, { 'ψ', "\\psi" }, { 'ω', "\\omega" },
            { 'Γ', "\\Gamma" }, { 'Δ', "\\Delta" }, { 'Θ', "\\Theta" }, { 'Λ', "\\Lambda" }, { 'Ξ', "\\Xi" }, { 'Π', "\\Pi" }, { 'Σ', "\\Sigma" },
            { 'Υ', "\\Upsilon" }, { 'Φ', "\\Phi" }, { 'Ψ', "\\Psi" }, { 'Ω', "\\Omega" },
            { '×', "\\times" }, { '·', "\\cdot" }, { '⋅', "\\cdot" }, { '±', "\\pm" }, { '∓', "\\mp" }, { '÷', "\\div" }, { '≤', "\\le" }, { '≥', "\\ge" },
            { '≠', "\\ne" }, { '≈', "\\approx" }, { '≡', "\\equiv" }, { '∼', "\\sim" }, { '∝', "\\propto" }, { '∞', "\\infty" }, { '∂', "\\partial" },
            { '∇', "\\nabla" }, { '→', "\\rightarrow" }, { '←', "\\leftarrow" }, { '↔', "\\leftrightarrow" }, { '⇌', "\\rightleftharpoons" },
            { '⇒', "\\Rightarrow" }, { '⇔', "\\Leftrightarrow" }, { '↑', "\\uparrow" }, { '↓', "\\downarrow" }, { '∈', "\\in" }, { '∉', "\\notin" },
            { '⊂', "\\subset" }, { '⊆', "\\subseteq" }, { '∪', "\\cup" }, { '∩', "\\cap" }, { '∀', "\\forall" }, { '∃', "\\exists" }, { '…', "\\ldots" },
            { '⋯', "\\cdots" }, { '‡', "\\ddagger" }, { '†', "\\dagger" }, { '°', "^{\\circ}" }, { '∘', "\\circ" }, { '′', "'" }, { '″', "''" }, { '−', "-" },
            { 'ℏ', "\\hbar" }, { '≪', "\\ll" }, { '≫', "\\gg" }, { '⟨', "\\langle" }, { '⟩', "\\rangle" }, { '∑', "\\sum" }, { '∏', "\\prod" }, { '∫', "\\int" },
            { '√', "\\surd" }, { '∥', "\\parallel" }, { '⊥', "\\perp" }, { '∠', "\\angle" }, { 'Å', "\\text{Å}" },
            { ' ', "\\quad " }, { ' ', "\\enspace " }, { ' ', "\\, " }, { ' ', "\\; " }, { ' ', "\\: " }, { ' ', "~" },
        };
        static string Chars(string t, bool arr)
        {
            StringBuilder s = new StringBuilder();
            foreach (char ch in t)
            {
                string m;
                if (Sym.TryGetValue(ch, out m)) { s.Append(m); if (m.Length > 1 && char.IsLetter(m[m.Length - 1])) s.Append(' '); continue; }
                switch (ch)
                {
                    case '&': s.Append(arr ? "&" : "\\&"); break;
                    case '#': s.Append("\\#"); break;
                    case '$': s.Append("\\$"); break;
                    case '%': s.Append("\\%"); break;
                    case '_': s.Append("\\_"); break;
                    case '{': s.Append("\\{"); break;
                    case '}': s.Append("\\}"); break;
                    case '~': s.Append("\\sim "); break;
                    case '^': s.Append("\\hat{}"); break;
                    case '\\': s.Append("\\backslash "); break;
                    default: s.Append(ch); break;
                }
            }
            return s.ToString();
        }
        static string EscText(string t) { return t.Replace("\\", "\\textbackslash{}").Replace("{", "\\{").Replace("}", "\\}").Replace("$", "\\$").Replace("&", "\\&").Replace("#", "\\#").Replace("%", "\\%").Replace("_", "\\_"); }
        static string Esc(string t) { return Chars(t, false); }

        static string Nary(string chr)
        {
            switch (chr)
            {
                case "∑": return "\\sum"; case "∏": return "\\prod"; case "∐": return "\\coprod"; case "∫": return "\\int"; case "∬": return "\\iint";
                case "∭": return "\\iiint"; case "∮": return "\\oint"; case "⋃": return "\\bigcup"; case "⋂": return "\\bigcap"; case "⋁": return "\\bigvee";
                case "⋀": return "\\bigwedge"; case "⨁": return "\\bigoplus"; case "⨂": return "\\bigotimes"; case "⨀": return "\\bigodot";
                default: return chr.Length > 0 ? Chars(chr, false) : "\\int";
            }
        }
        static string Delim(string c)
        {
            switch (c)
            {
                case "": return ".";
                case "{": return "\\{"; case "}": return "\\}"; case "‖": return "\\|"; case "∥": return "\\|"; case "∣": return "|";
                case "⟨": return "\\langle"; case "⟩": return "\\rangle"; case "〈": return "\\langle"; case "〉": return "\\rangle";
                case "⌊": return "\\lfloor"; case "⌋": return "\\rfloor"; case "⌈": return "\\lceil"; case "⌉": return "\\rceil";
                default: return c;
            }
        }
        static string Accent(string c)
        {
            switch (c)
            {
                case "̂": return "\\hat"; case "̃": return "\\tilde"; case "̄": case "̅": case "¯": return "\\bar"; case "̇": return "\\dot";
                case "̈": return "\\ddot"; case "⃗": case "⃑": return "\\vec"; case "́": return "\\acute"; case "̀": return "\\grave";
                case "̆": return "\\breve"; case "̌": return "\\check"; case "̊": return "\\mathring";
                default: return "\\hat";
            }
        }
    }
}
