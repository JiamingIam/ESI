// ESI (Editor Supporting Information) - file names of a project's figures (decision D22, 2026-11-15, Jenny's rules):
//   the caption text of a figure ("**Figure 7.** S2-H") is its name;
//   Mnova file            NMR-<project>\MNOVA-NMR-<project>\<name>.mnova
//   raw NMR data copy     NMR-<project>\FID-NMR-<project>\<name>-<original name>
//   ChemDraw file         STRUCTURE-<project>\CHEMDRAW-STRUCTURE-<project>\<name>.cdx
//   original ChemDraw     STRUCTURE-<project>\ORIGINAL-STRUCTURE-<project>\<name>-<original name>.<ext>
//   original picture      IMAGE-<project>\ORIGINAL-IMAGE-<project>\<name>-<original name>.<ext>
// C# 5.
using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;

namespace ResearchWorkspace
{
    public static class Naming
    {
        static readonly string[] Reserved = { "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9" };

        // A caption as a file name: characters Windows does not allow become "-", spaces are kept, no dots or spaces at
        // the end, at most 80 characters. "" when nothing usable is left.
        public static string Sanitize(string text)
        {
            if (string.IsNullOrEmpty(text)) return "";
            StringBuilder sb = new StringBuilder();
            foreach (char c in text)
            {
                if (c < 32 || "\\/:*?\"<>|".IndexOf(c) >= 0) sb.Append('-');
                else sb.Append(c);
            }
            string s = Regex.Replace(sb.ToString(), @"\s+", " ");
            s = Regex.Replace(s, @"-{2,}", "-").Trim().Trim('-').Trim();
            if (s.Length > 80) s = s.Substring(0, 80).Trim();
            s = s.TrimEnd('.', ' ');
            foreach (string r in Reserved) if (string.Equals(s, r, StringComparison.OrdinalIgnoreCase)) s += "_";
            return s;
        }

        // "<name>-<original name>"; only the original name when there is no name or the name is the original name;
        // only the name when there is no original name.
        public static string WithOriginal(string name, string orig)
        {
            name = name ?? ""; orig = orig ?? "";
            if (name.Length == 0) return orig;
            if (orig.Length == 0 || string.Equals(name, orig, StringComparison.OrdinalIgnoreCase)) return name;
            return name + "-" + orig;
        }

        // A free file path dir\base+ext, else "base (2)"+ext, ... The file's own current path ('keep') counts as free.
        public static string FreeFile(string dir, string baseName, string ext, string keep, ISet<string> reserved = null)
        {
            for (int n = 1; ; n++)
            {
                string p = Path.Combine(dir, (n == 1 ? baseName : baseName + " (" + n + ")") + ext);
                if (keep != null && string.Equals(Path.GetFullPath(p), Path.GetFullPath(keep), StringComparison.OrdinalIgnoreCase)) return p;
                if (!File.Exists(p) && !Directory.Exists(p) && (reserved == null || !reserved.Contains(p))) return p;
            }
        }

        // Same for a folder name with an optional fixed ending (".fid" for Agilent data).
        public static string FreeDir(string parent, string baseName, string ending, string keep)
        {
            return FreeFile(parent, baseName, ending ?? "", keep);
        }
    }
}
