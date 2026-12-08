// ESI (Editor Supporting Information) - one figure object of a project. C# 5.
// Layout 1 (projects made before 2026-11-15): objects\<Caption>_<id8>\{object.ole, <Caption>.mnova|.cdx, preview.png,
//   preview.emf, object.json}.
// Layout 2 (decision D22): the program's own files in the hidden .rw\objects\<Caption>_<id8>\{object.ole, preview.png,
//   preview.emf, object.json}; the user's files in named folders (see Naming): the editable file (nativeFile), the
//   original file of a dropped ChemDraw file or picture (originalFile), the raw data copies (rawCopies). The caption
//   text is the figure's name; the files follow it.
// Format "rw-object/1" (also reads the verification builds' "rw-object/0.1").
using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;

namespace ResearchWorkspace
{
    // A copy of raw data that belongs to a figure: project-relative path and the original name it was made from.
    public class RawCopy
    {
        public string Rel = "", Orig = "";
        public RawCopy() { }
        public RawCopy(string rel, string orig) { Rel = rel ?? ""; Orig = orig ?? ""; }
    }

    public class ObjectInfo
    {
        public string Id = "", Caption = "", Kind = "", DirName = "", NativeName = "", NativeSha1 = "", PreviewSha1 = "", PreviewEmfSha1 = "", UpdatedBy = "", UpdatedAt = "", Created = "";
        public int PageCount;   // > 1: several Mnova pages in one object; the document shows page 1 with an "N pages" label (decision C)
        public string Dir = "", ProjectDir = "";
        public int Layout = 1;
        // Layout 2: the figure's name (caption text), the editable file and the original file (project-relative, "/"),
        // the name of the dropped original, the preview file in Dir.
        public string Name = "", NativeFile = "", OriginalFile = "", OrigName = "", PreviewFile = "preview.png";
        // The name was set by hand (right-click menu, decision D23): caption changes no longer rename the files.
        public bool NameFixed;
        // Where the figure's data came from (M2): the original dataset(s) and the copies inside the project.
        public string Source = "", RawData = "";
        public string WordConflictOf = "", WordConflictHash = "";
        public readonly List<RawCopy> RawCopies = new List<RawCopy>();
        // Data files the figure's spectra were made from, as reported by Mnova after a paste (not stored).
        public readonly List<string> DataFound = new List<string>();

        public string NativePath
        {
            get
            {
                if (Layout >= 2 && NativeFile.Length > 0) return Abs(NativeFile);
                return Path.Combine(Dir, NativeName);
            }
        }
        public string OriginalPath { get { return OriginalFile.Length > 0 ? Abs(OriginalFile) : null; } }
        public string OlePath { get { return Path.Combine(Dir, "object.ole"); } }
        public string JsonPath { get { return Path.Combine(Dir, "object.json"); } }
        public string PreviewPng { get { return Path.Combine(Dir, "preview.png"); } }
        public string RelDir { get { return (Layout >= 2 ? ".rw/objects/" : "objects/") + DirName; } }
        public string PreviewSrc { get { return RelDir + "/" + (string.IsNullOrEmpty(PreviewFile) ? "preview.png" : PreviewFile); } }
        public string NativeLink { get { return Layout >= 2 && NativeFile.Length > 0 ? NativeFile : RelDir + "/" + NativeName; } }
        public string Version { get { return string.IsNullOrEmpty(PreviewSha1) ? "0" : PreviewSha1.Substring(0, Math.Min(8, PreviewSha1.Length)); } }
        public string ShortId { get { return Id.Length >= 8 ? Id.Substring(0, 8) : Id; } }
        public bool IsPicture { get { return Kind == "Image"; } }
        public string DrawingProgId = "";

        public string Abs(string rel) { return Path.Combine(ProjectDir, (rel ?? "").Replace('/', '\\')); }

        public static string SafeName(string caption)
        {
            string s = Regex.Replace(caption ?? "Figure", @"[^\p{L}\p{N}]+", "-").Trim('-');
            return s.Length == 0 ? "Figure" : s;
        }

        public static string ExtFor(string kind) { return DrawingAdapter.UsesStorage(kind) ? ".ole" : kind == "ChemDraw" ? ".cdx" : ".mnova"; }

        // The base of the editable file's name: the figure's name, or "Figure-7" while it has none.
        public string FileBase { get { return Name.Length > 0 ? Name : SafeName(Caption); } }

        public static ObjectInfo Load(string dir, string projectDir)
        {
            Dictionary<string, object> d = Json.Read(File.ReadAllText(Path.Combine(dir, "object.json"), Encoding.UTF8));
            ObjectInfo o = new ObjectInfo();
            o.Dir = dir; o.DirName = Path.GetFileName(dir); o.ProjectDir = projectDir;
            o.Id = Json.Str(d, "id"); o.Caption = Json.Str(d, "caption"); o.Kind = Json.Str(d, "kind"); o.NativeName = Json.Str(d, "native");
            o.NativeSha1 = Json.Str(d, "nativeSha1"); o.PreviewSha1 = Json.Str(d, "previewSha1");
            o.PreviewEmfSha1 = Json.Str(d, "previewEmfSha1");
            o.UpdatedBy = Json.Str(d, "updatedBy"); o.UpdatedAt = Json.Str(d, "updatedAt"); o.Created = Json.Str(d, "created");
            o.PageCount = Json.Int(d, "pageCount");
            o.Source = Json.Str(d, "source"); o.RawData = Json.Str(d, "rawData");
            o.DrawingProgId = Json.Str(d, "drawingProgId");
            o.WordConflictOf = Json.Str(d, "wordConflictOf"); o.WordConflictHash = Json.Str(d, "wordConflictHash");
            o.Layout = Math.Max(1, Json.Int(d, "layout"));
            o.Name = Json.Str(d, "name"); o.NativeFile = Json.Str(d, "nativeFile"); o.OriginalFile = Json.Str(d, "originalFile");
            o.OrigName = Json.Str(d, "origName");
            o.NameFixed = Json.Str(d, "nameFixed") == "1";
            string pf = Json.Str(d, "previewFile"); if (pf.Length > 0) o.PreviewFile = pf;
            object rawCopies;
            if (d.TryGetValue("rawCopies", out rawCopies) && rawCopies is string)
            {
                foreach (string part in ((string)rawCopies).Split(new char[] { ';' }, StringSplitOptions.RemoveEmptyEntries))
                {
                    string[] f = part.Split('|');
                    if (f[0].Trim().Length > 0) o.RawCopies.Add(new RawCopy(f[0].Trim(), f.Length > 1 ? f[1].Trim() : ""));
                }
            }
            else foreach (var record in Json.List(d, "rawCopies"))
            {
                string path = Json.Str(record, "path");
                if (path.Length > 0) o.RawCopies.Add(new RawCopy(path, Json.Str(record, "original")));
            }
            if (o.Layout >= 2 && o.NativeFile.Length > 0) o.NativeName = Path.GetFileName(o.NativeFile);
            if (o.Id.Length == 0) throw new InvalidDataException("object.json without id in " + dir);
            return o;
        }

        public void Save(int retries = NativeSync.FileWriteRetries)
        {
            var raws = new List<Dictionary<string, object>>();
            foreach (RawCopy rc in RawCopies)
                raws.Add(new Dictionary<string, object> { { "path", rc.Rel }, { "original", rc.Orig } });
            if (Layout >= 2)
            {
                List<string> rels = new List<string>();
                foreach (RawCopy rc in RawCopies) rels.Add(rc.Rel);
                RawData = string.Join("; ", rels.ToArray());
            }
            string[,] kv = {
                { "format", "rw-object/1" }, { "layout", Layout.ToString() }, { "id", Id }, { "caption", Caption }, { "name", Name }, { "nameFixed", NameFixed ? "1" : "" }, { "kind", Kind },
                { "native", NativeName }, { "nativeFile", NativeFile }, { "nativeSha1", NativeSha1 },
                { "originalFile", OriginalFile }, { "origName", OrigName },
                { "previewFile", PreviewFile }, { "previewPng", "preview.png" }, { "previewEmf", "preview.emf" },
                { "previewSha1", PreviewSha1 }, { "previewEmfSha1", PreviewEmfSha1 }, { "pageCount", PageCount > 0 ? PageCount.ToString() : "" },
                { "source", Source ?? "" }, { "rawData", RawData ?? "" },
                { "drawingProgId", DrawingProgId },
                { "wordConflictOf", WordConflictOf }, { "wordConflictHash", WordConflictHash },
                { "created", Created }, { "updatedBy", UpdatedBy }, { "updatedAt", UpdatedAt } };
            StringBuilder sb = new StringBuilder("{\r\n");
            for (int i = 0; i < kv.GetLength(0); i++)
                sb.Append("  ").Append(Json.Write(kv[i, 0])).Append(": ").Append(Json.Write(kv[i, 1])).Append(",\r\n");
            sb.Append("  \"rawCopies\": ").Append(Json.Write(raws)).Append("\r\n}\r\n");
            NativeSync.WriteFileInPlace(JsonPath, new UTF8Encoding(false).GetBytes(sb.ToString()), retries);
        }

        public void Touch(string who)
        {
            UpdatedBy = who; UpdatedAt = DateTime.Now.ToString("s");
        }

        internal ObjectInfo ForStaging(string directory)
        {
            ObjectInfo copy = (ObjectInfo)MemberwiseClone();
            copy.Dir = directory;
            return copy;
        }

        // What the editor page needs to show this figure.
        public Dictionary<string, object> ToEditorMeta()
        {
            Dictionary<string, object> m = new Dictionary<string, object>();
            m["id"] = Id; m["src"] = PreviewSrc; m["v"] = Version; m["pages"] = PageCount; m["kind"] = Kind; m["caption"] = Caption;
            m["file"] = NativeLink; m["name"] = Name; m["nameFixed"] = NameFixed;
            if (IsPicture && Source == "clipboard") m["pastedPicture"] = true;
            return m;
        }

        // The three Markdown lines of a figure (identity line for other editors, the picture, the caption).
        // captionText: already escaped Markdown that follows "**Figure N.**" (the figure's name).
        public string FigureMarkdown(string captionText = "", double widthPct = 0)
        {
            return FigureBlockMarkdown(widthPct) + "\n\n" + "**" + Caption + ".** " + (captionText ?? "") + "\n";
        }
        // the figure without a caption line (a figure that came from Word: its caption, if any, is Word's paragraph)
        public string FigureBlockMarkdown(double widthPct = 0)
        {
            return "<!-- rw-object id=" + Id + " kind=" + Kind + (widthPct > 0 ? " width=" + widthPct.ToString("R", System.Globalization.CultureInfo.InvariantCulture) + "%" : "") + " file=" + NativeLink + " -->\n\n" +
                   "![" + Caption + " (" + Kind + ")](" + PreviewSrc.Replace(" ", "%20") + " \"rw:" + Id + "\")";
        }

        // Plain text as Markdown text (characters that would start formatting are escaped).
        public static string EscapeMd(string s)
        {
            StringBuilder sb = new StringBuilder();
            foreach (char c in s ?? "")
            {
                if ("\\`*_[]<>|~#".IndexOf(c) >= 0) sb.Append('\\');
                sb.Append(c == '\r' || c == '\n' ? ' ' : c);
            }
            return sb.ToString();
        }
    }
}
