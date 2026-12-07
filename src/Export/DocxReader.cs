// ESI (Editor Supporting Information) - reading a Word file back into the document's Markdown (decision D26).
// Jenny 2026-11-15: "还不能从 Word 导回，这是一个亮点". The usual way: the document is exported, others edit it in Word
// (Track Changes, comments), and it comes back here. Read as Word shows it with all changes accepted (Jenny chose
// that), comments kept beside their words, figures recognised by the identity the export gave them (alt text
// "rw:<id>" and a hidden bookmark), never by their position or text. Equations exported from here and unchanged get
// their own TeX back; others are converted. The page then merges this with the document (web/src/wordimport.js).
// C# 5.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Xml;

namespace ResearchWorkspace
{
    public class DocxReader
    {
        const string W = OmmlText.W, M = OmmlText.M;
        const string R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
        const string WP = "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing";
        const string WP14 = "http://schemas.microsoft.com/office/word/2010/wordprocessingDrawing";
        const string A = "http://schemas.openxmlformats.org/drawingml/2006/main";
        const string V = "urn:schemas-microsoft-com:vml";
        const string O = "urn:schemas-microsoft-com:office:office";
        const string MC = "http://schemas.openxmlformats.org/markup-compatibility/2006";
        const string W14 = "http://schemas.microsoft.com/office/word/2010/wordml";
        const string W15 = "http://schemas.microsoft.com/office/word/2012/wordml";

        readonly RwProject project;
        public string ExportId = "", ExportProject = "", Markdown = "";
        public int HeadingTop;
        public int Revisions, Comments, PicturesAdded, EquationsKept, EquationsConverted, ChangedObjects, MergedCells, Footnotes, TextBoxes;
        public readonly List<string> Warnings = new List<string>();
        // pictures added in Word: written into the project only when the import goes ahead (relative path → bytes)
        public readonly Dictionary<string, byte[]> NewFiles = new Dictionary<string, byte[]>();
        internal readonly Dictionary<string, string> ExportedPictureHashes = new Dictionary<string, string>();
        internal readonly Dictionary<string, string> ExportedPictureSourceHashes = new Dictionary<string, string>();
        internal readonly Dictionary<string, Dictionary<string, object>> ExportedPictureAliases = new Dictionary<string, Dictionary<string, object>>();

        // Structures and spectra from Word (ESI 0.2; Jenny 2026-11-16: "真正做到 word 和 ESI 可以互通"). The program applies
        // them when the import goes ahead (MainForm.ApplyWordObjects): nothing in the project is changed while reading.
        public class WordObject
        {
            public string Id = "", Kind = "", ConflictOf = "", Placeholder = "", ConflictNote = "", LocalNativeHash;
            public string IncomingNativeHash;
            public ObjectInfo ExistingConflictCopy;
            public byte[] Ole;            // the object's storage as Word saved it (the same format as object.ole)
            public byte[] Emf;            // its picture in Word (an EMF; a WMF is turned into one), or null
            public string FallbackRel = "", FallbackMd = "";   // if it cannot become a figure: its picture, as a picture added in Word
            public int WidthPct;          // a new one: its width in Word, in % of the text width (0: not known / the full width)
            public byte[] FallbackPng;
        }
        // exported here, edited in Word (its structure / spectrum differs): this figure takes Word's version
        public readonly List<WordObject> ChangedFromWord = new List<WordObject>();
        // pasted into Word, or edited in Word and here since the export: a new figure (in the Markdown as Placeholder)
        public readonly List<WordObject> NewFromWord = new List<WordObject>();
        public readonly List<string> ReusedConflictIds = new List<string>();
        public int ObjectsAdded, ObjectsOnBothSides;
        readonly Dictionary<string, string> exportedNativeHashes = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        readonly Dictionary<string, string> managedPictureHashes = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        readonly Dictionary<string, string> managedPictureSourceHashes = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        readonly List<WordObject> afterCaption = new List<WordObject>();
        readonly List<string> picturesAfterCaption = new List<string>();
        readonly Dictionary<string, WordObject> reusedConflicts = new Dictionary<string, WordObject>();
        readonly HashSet<string> seenFigures = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        double textWidthPt = 451.3;   // the page's text width (A4 with 2.54 cm margins until the document says otherwise)

        ZipArchive zip;
        Dictionary<string, string> rels;
        readonly Dictionary<string, Dictionary<string, string>> noteRels = new Dictionary<string, Dictionary<string, string>>();
        bool readingNote, hasNoteBookmarks;
        readonly Dictionary<string, string> styleNames = new Dictionary<string, string>();
        readonly Dictionary<string, string> styleBased = new Dictionary<string, string>();
        readonly Dictionary<string, string> numFormats = new Dictionary<string, string>();   // "numId/ilvl" → numFmt
        readonly Dictionary<string, int> numStarts = new Dictionary<string, int>();
        readonly Dictionary<string, string> commentTitles = new Dictionary<string, string>(); // id → title (with replies)
        readonly HashSet<string> replyComments = new HashSet<string>();
        readonly HashSet<string> placedComments = new HashSet<string>();
        readonly List<Equation> equations = new List<Equation>();
        // footnotes (ESI 0.2): Word's footnotes come back as [^label] with their text at the end of the document; the labels
        // are those of the export (kept with it, in order), new footnotes get the next free number
        readonly Dictionary<string, XmlNode> footnoteNodes = new Dictionary<string, XmlNode>();
        readonly Dictionary<string, int> noteParagraphCounts = new Dictionary<string, int>();
        readonly Dictionary<XmlNode, string> noteReferenceParagraphs = new Dictionary<XmlNode, string>();
        readonly List<string> exportFootnoteLabels = new List<string>();
        readonly Dictionary<string, string> footnoteLabel = new Dictionary<string, string>();   // Word id -> label
        readonly Dictionary<string, int> noteBookmarks = new Dictionary<string, int>();
        readonly Dictionary<string, string> labelText = new Dictionary<string, string>();       // label -> Markdown text
        readonly List<string> footnoteOrder = new List<string>();                                // labels in order, each once
        int footnotesSeen;
        public int FootnotesBack;
        readonly string newPictureDir;
        string documentSource;
        int pictureSequence;
        readonly HashSet<string> pictureIdentities = new HashSet<string>();

        class Equation { public string Skeleton, Tex; public bool Used; }

        public DocxReader(RwProject project)
        {
            this.project = project;
            string name = Naming.Sanitize(project.Name);
            newPictureDir = "IMAGE-" + (name.Length > 0 ? name : "project") + "/FROM-WORD";
        }

        // ---------------- the package ----------------
        public void Read(byte[] docx)
        {
            documentSource = Fingerprint(docx);
            using (MemoryStream ms = new MemoryStream(docx))
            using (zip = new ZipArchive(ms, ZipArchiveMode.Read))
            {
                XmlDocument doc = Load("word/document.xml");
                if (doc == null) throw new InvalidDataException("word/document.xml");
                ReadCustom();
                rels = ReadRels("document");
                ReadStyles();
                ReadNumbering();
                ReadComments();
                ReadManifest();
                ReadNotes("footnote");
                ReadNotes("endnote");
                XmlNode body = doc.DocumentElement != null ? Child(doc.DocumentElement, W, "body") : null;
                if (body == null) throw new InvalidDataException("w:body");
                if (hasNoteBookmarks) ReadNoteBookmarks((XmlElement)body);
                ReadTextWidth(body);
                CountRevisions(doc.DocumentElement);
                Body(body);
                FlushAfterCaption();
                Flush();
                for (int i = 0; i < blocks.Count; i++)
                {
                    WordObject reused;
                    if (!reusedConflicts.TryGetValue(blocks[i], out reused)) continue;
                    var copy = reused.ExistingConflictCopy;
                    // If Word also contains this figure explicitly, keep its explicit location.
                    if (seenFigures.Add(copy.Id))
                    {
                        blocks[i] = copy.FigureBlockMarkdown(reused.WidthPct);
                        ReusedConflictIds.Add(copy.Id);
                    }
                    else blocks[i] = "";
                }
                foreach (string label in footnoteOrder)
                    blocks.Add("[^" + label + "]: " + labelText[label].Replace("\n", "\n    "));
                Markdown = string.Join("\n\n", blocks.Where(b => b.Length > 0)) + "\n";
            }
            zip = null;
        }

        XmlDocument Load(string name) { return Load(zip.GetEntry(name)); }

        static XmlDocument Load(ZipArchiveEntry e)
        {
            if (e == null) return null;
            XmlDocument d = new XmlDocument();
            d.XmlResolver = null;
            d.PreserveWhitespace = true;
            XmlReaderSettings rs = new XmlReaderSettings();
            rs.DtdProcessing = DtdProcessing.Prohibit;
            rs.XmlResolver = null;
            using (Stream s = e.Open())
            using (XmlReader r = XmlReader.Create(s, rs)) d.Load(r);
            return d;
        }

        static IEnumerable<XmlNode> CustomProperties(XmlDocument d)
        {
            if (d == null || d.DocumentElement == null) yield break;
            foreach (XmlNode property in d.DocumentElement.ChildNodes)
                if (property.NodeType == XmlNodeType.Element && property.LocalName == "property") yield return property;
        }

        internal static string ReadExportId(string path)
        {
            using (var file = File.Open(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
            using (var archive = new ZipArchive(file, ZipArchiveMode.Read))
            {
                ZipArchiveEntry entry = archive.GetEntry("docProps/custom.xml");
                if (entry == null || entry.Length > 1024 * 1024) return "";
                foreach (XmlNode property in CustomProperties(Load(entry)))
                    if (Attr(property, "", "name") == "rwExportId") return property.InnerText.Trim();
                return "";
            }
        }
        byte[] Bytes(string name)
        {
            ZipArchiveEntry e = zip.GetEntry(name);
            if (e == null) return null;
            using (Stream s = e.Open())
            using (MemoryStream m = new MemoryStream()) { s.CopyTo(m); return m.ToArray(); }
        }

        void ReadCustom()
        {
            foreach (XmlNode p in CustomProperties(Load("docProps/custom.xml")))
            {
                string name = Attr(p, "", "name"), value = p.InnerText.Trim();
                if (name == "rwExportId") ExportId = value;
                else if (name == "esiNoteBookmarks") hasNoteBookmarks = value == "1";
                else if (name == "rwProject") ExportProject = value;
                else if (name == "rwHeadingTop") int.TryParse(value, out HeadingTop);
            }
        }
        Dictionary<string, string> ReadRels(string part)
        {
            var result = new Dictionary<string, string>();
            XmlDocument d = Load("word/_rels/" + part + ".xml.rels");
            if (d == null) return result;
            foreach (XmlNode r in d.DocumentElement.ChildNodes)
                if (r.NodeType == XmlNodeType.Element) result[Attr(r, "", "Id")] = (Attr(r, "", "TargetMode") == "External" ? "ext:" : "") + Attr(r, "", "Target");
            return result;
        }
        void ReadStyles()
        {
            XmlDocument d = Load("word/styles.xml");
            if (d == null) return;
            foreach (XmlNode s in d.DocumentElement.ChildNodes)
            {
                if (s.NodeType != XmlNodeType.Element || s.LocalName != "style") continue;
                string id = Attr(s, W, "styleId");
                XmlNode n = Child(s, W, "name"), b = Child(s, W, "basedOn");
                if (n != null) styleNames[id] = Attr(n, W, "val").ToLowerInvariant();
                if (b != null) styleBased[id] = Attr(b, W, "val");
            }
        }
        // the style's name (Word's English names, also in a Chinese Word), following "based on" to a known one
        string StyleOf(XmlNode pPr)
        {
            XmlNode ps = pPr != null ? Child(pPr, W, "pStyle") : null;
            string id = ps != null ? Attr(ps, W, "val") : "";
            for (int k = 0; k < 8 && id.Length > 0; k++)
            {
                string name;
                if (!styleNames.TryGetValue(id, out name)) name = id.ToLowerInvariant();
                if (Regex.IsMatch(name, @"^(heading \d|title|caption|quote|intense quote|code|toc heading|toc \d|table of figures|list paragraph|figure|table text)$")) return name;
                string up;
                if (!styleBased.TryGetValue(id, out up)) return name;
                id = up;
            }
            return "";
        }
        void ReadNumbering()
        {
            XmlDocument d = Load("word/numbering.xml");
            if (d == null) return;
            Dictionary<string, XmlNode> abstracts = new Dictionary<string, XmlNode>();
            foreach (XmlNode n in d.DocumentElement.ChildNodes)
                if (n.NodeType == XmlNodeType.Element && n.LocalName == "abstractNum") abstracts[Attr(n, W, "abstractNumId")] = n;
            foreach (XmlNode n in d.DocumentElement.ChildNodes)
            {
                if (n.NodeType != XmlNodeType.Element || n.LocalName != "num") continue;
                string numId = Attr(n, W, "numId");
                XmlNode an = Child(n, W, "abstractNumId");
                XmlNode abs;
                if (an == null || !abstracts.TryGetValue(Attr(an, W, "val"), out abs)) continue;
                foreach (XmlNode lvl in abs.ChildNodes)
                {
                    if (lvl.NodeType != XmlNodeType.Element || lvl.LocalName != "lvl") continue;
                    string il = Attr(lvl, W, "ilvl");
                    XmlNode fmt = Child(lvl, W, "numFmt"), start = Child(lvl, W, "start");
                    numFormats[numId + "/" + il] = fmt != null ? Attr(fmt, W, "val") : "decimal";
                    int st; if (start != null && int.TryParse(Attr(start, W, "val"), out st)) numStarts[numId + "/" + il] = st;
                }
                foreach (XmlNode ov in n.ChildNodes)
                {
                    if (ov.NodeType != XmlNodeType.Element || ov.LocalName != "lvlOverride") continue;
                    XmlNode so = Child(ov, W, "startOverride");
                    int st; if (so != null && int.TryParse(Attr(so, W, "val"), out st)) numStarts[numId + "/" + Attr(ov, W, "ilvl")] = st;
                }
            }
        }
        void ReadComments()
        {
            XmlDocument d = Load("word/comments.xml");
            if (d == null) return;
            Dictionary<string, string> paraToId = new Dictionary<string, string>();
            Dictionary<string, List<string>> lines = new Dictionary<string, List<string>>();
            List<string> order = new List<string>();
            foreach (XmlNode c in d.DocumentElement.ChildNodes)
            {
                if (c.NodeType != XmlNodeType.Element || c.LocalName != "comment") continue;
                string id = Attr(c, W, "id");
                string who = Attr(c, W, "author"), when = Stamp(Attr(c, W, "date"));
                List<string> paras = new List<string>();
                foreach (XmlNode p in c.ChildNodes)
                {
                    if (p.NodeType != XmlNodeType.Element || p.LocalName != "p") continue;
                    string t = PlainText(p).Trim();
                    string pid = Attr(p, W14, "paraId");
                    if (pid.Length > 0) paraToId[pid] = id;
                    if (t.Length > 0) paras.Add(t);
                }
                // the first paragraph is the comment; later paragraphs written as "Author (date): text" are replies
                List<string> ls = new List<string>();
                string head = (who.Length > 0 ? who : "?") + (when.Length > 0 ? " (" + when + ")" : "") + ": ";
                if (paras.Count == 0) ls.Add(head.TrimEnd());
                for (int k = 0; k < paras.Count; k++)
                {
                    if (k == 0) ls.Add(head + paras[k]);
                    else if (Regex.IsMatch(paras[k], @"^.+? \(\d{4}-\d{2}-\d{2}( \d{2}:\d{2})?\): ")) ls.Add(paras[k]);
                    else ls[ls.Count - 1] += " " + paras[k];
                }
                lines[id] = ls;
                order.Add(id);
            }
            // replies made in Word (threads, commentsExtended): their lines go under the comment they answer
            XmlDocument ex = Load("word/commentsExtended.xml");
            if (ex != null)
                foreach (XmlNode ce in ex.DocumentElement.ChildNodes)
                {
                    if (ce.NodeType != XmlNodeType.Element || ce.LocalName != "commentEx") continue;
                    string pid = Attr(ce, W15, "paraId"), parent = Attr(ce, W15, "paraIdParent");
                    string id, pidOwner;
                    if (parent.Length == 0 || !paraToId.TryGetValue(pid, out id) || !paraToId.TryGetValue(parent, out pidOwner) || id == pidOwner) continue;
                    replyComments.Add(id);
                    List<string> mine;
                    if (lines.TryGetValue(pidOwner, out mine) && lines.ContainsKey(id)) mine.AddRange(lines[id]);
                }
            foreach (string id in order) commentTitles[id] = string.Join("\n", lines[id]);
        }
        void ReadNotes(string kind)
        {
            XmlDocument d = Load("word/" + kind + "s.xml");
            if (d == null) return;
            noteRels[kind] = ReadRels(kind + "s");
            foreach (XmlNode fn in d.DocumentElement.ChildNodes)
            {
                if (fn.NodeType != XmlNodeType.Element || fn.LocalName != kind) continue;
                string type = Attr(fn, W, "type");
                if (type.Length > 0 && type != "normal") continue;   // the separator lines
                footnoteNodes[kind + "/" + Attr(fn, W, "id")] = fn;
                string para = NoteParagraphId(fn);
                if (para.Length > 0)
                {
                    string key = kind + "/" + para;
                    int count;
                    noteParagraphCounts.TryGetValue(key, out count);
                    noteParagraphCounts[key] = count + 1;
                }
            }
        }
        // Word can move a bookmark in a note's separate story when an earlier note is inserted.
        // Anchor the label to the reference in the main story and require exactly one reference in the range.
        void ReadNoteBookmarks(XmlElement body)
        {
            XmlNamespaceManager ns = new XmlNamespaceManager(body.OwnerDocument.NameTable);
            ns.AddNamespace("w", W);
            var ranges = new Dictionary<string, Tuple<int, List<string>>>();
            foreach (XmlNode n in body.SelectNodes(".//w:bookmarkStart | .//w:bookmarkEnd | .//w:footnoteReference | .//w:endnoteReference", ns))
            {
                string id = Attr(n, W, "id");
                if (n.LocalName == "bookmarkStart")
                {
                    Match m = Regex.Match(Attr(n, W, "name"), @"^ESINote([1-9][0-9]*)$");
                    int index;
                    if (m.Success && int.TryParse(m.Groups[1].Value, out index))
                        ranges[id] = Tuple.Create(index - 1, new List<string>());
                }
                else if (n.LocalName == "bookmarkEnd")
                {
                    Tuple<int, List<string>> range;
                    if (!ranges.TryGetValue(id, out range)) continue;
                    if (range.Item2.Count == 1) noteBookmarks[range.Item2[0]] = range.Item1;
                    ranges.Remove(id);
                }
                else
                {
                    string key = (n.LocalName == "endnoteReference" ? "endnote/" : "footnote/") + id;
                    foreach (var range in ranges.Values) range.Item2.Add(key);
                }
            }
        }
        string NoteAt(string kind, XmlNode reference)
        {
            string id = Attr(reference, W, "id");
            string key = kind + "/" + id;
            string label;
            if (footnoteLabel.TryGetValue(key, out label)) return label;
            XmlNode fn;
            if (readingNote || !footnoteNodes.TryGetValue(key, out fn)) return null;

            // A hyperlink's relationship ID is local to its part. Comments surrounding the body
            // reference do not apply to the note text.
            var documentRels = rels;
            var bodyComments = new List<string>(openComments);
            openComments.Clear();
            string text, identityText;
            readingNote = true;
            rels = noteRels[kind];
            try { text = FootnoteText(fn, out identityText); }
            finally
            {
                rels = documentRels;
                readingNote = false;
                openComments.Clear();
                openComments.UnionWith(bodyComments);
            }

            int index = -1;
            if (hasNoteBookmarks) { if (!noteBookmarks.TryGetValue(key, out index)) index = -1; }
            else if (kind == "footnote") index = footnotesSeen++;  // older ESI exports stored labels in order
            label = index >= 0 && index < exportFootnoteLabels.Count ? exportFootnoteLabels[index] : null;
            bool end = kind == "endnote";
            string had;
            if (string.IsNullOrEmpty(label) || end != DocxWriter.IsEndnoteLabel(label) ||
                (labelText.TryGetValue(label, out had) && had != text))
            {
                string alternate, stableSite, slot;
                string source = NoteIdentity(kind, fn, reference, id, identityText, out alternate, out stableSite, out slot);
                string prefix = "esi-word-" + kind + "-" + source + "-";
                string suffix = (alternate.Length > 0 ? "-ref-" + alternate : "") +
                    (stableSite.Length > 0 ? "-site-" + stableSite : "") + (slot.Length > 0 ? "-slot-" + slot : "");
                int n = 0;
                do { label = prefix + (++n).ToString(CultureInfo.InvariantCulture) + suffix; }
                while (labelText.ContainsKey(label) || exportFootnoteLabels.Contains(label));
            }
            footnoteLabel[key] = label;
            if (!labelText.ContainsKey(label)) { labelText[label] = text; footnoteOrder.Add(label); FootnotesBack++; }
            return label;
        }

        static string NoteParagraphId(XmlNode note)
        {
            XmlNode paragraph = Child(note, W, "p");
            string id = paragraph == null ? "" : Attr(paragraph, W14, "paraId").ToUpperInvariant();
            return id != "00000000" && Regex.IsMatch(id, "^[0-9A-F]{8}$") ? id : "";
        }

        string NoteIdentity(string kind, XmlNode note, XmlNode reference, string noteId, string text,
            out string alternate, out string stableSite, out string slot)
        {
            alternate = stableSite = slot = "";
            if (!Regex.IsMatch(ExportId, "^[0-9a-f]{32}$")) return documentSource;
            string sharedSite;
            string site = NoteReferenceSite(reference, out sharedSite);
            string compatible = "";
            if (site.Length > 0)
            {
                string prefix = ExportId + "/" + kind + "/reference/", suffix = "/id/" + noteId;
                string version = "/text/" + text;
                compatible = Fingerprint(Encoding.UTF8.GetBytes(prefix + site + suffix + version));
                stableSite = Fingerprint(Encoding.UTF8.GetBytes(prefix + sharedSite + suffix + version));
                // A compatible label still distinguishes independently authored text; this locator
                // connects a possible revision to the existing reference without replacing its definition.
                slot = Fingerprint(Encoding.UTF8.GetBytes(prefix + site + suffix));
            }
            string id = NoteParagraphId(note);
            int count;
            // Word preserves the note paragraph ID across unrelated edits and assigns an ID
            // independently when reviewers on the same export create their own notes.
            if (id.Length > 0 && noteParagraphCounts.TryGetValue(kind + "/" + id, out count) && count == 1)
            {
                alternate = compatible;
                return Fingerprint(Encoding.UTF8.GetBytes(ExportId + "/" + kind + "/" + id));
            }
            return compatible.Length == 0 ? documentSource : compatible;
        }

        string NoteReferenceSite(XmlNode reference, out string sharedSite)
        {
            sharedSite = "";
            XmlNode paragraph = reference.ParentNode;
            while (paragraph != null && (paragraph.NamespaceURI != W || paragraph.LocalName != "p"))
                paragraph = paragraph.ParentNode;
            if (paragraph == null) return "";
            if (noteReferenceParagraphs.Count == 0)
            {
                var doc = paragraph.OwnerDocument;
                var ns = new XmlNamespaceManager(doc.NameTable);
                ns.AddNamespace("w", W);
                var occurrences = new Dictionary<string, int>(StringComparer.Ordinal);
                foreach (XmlNode p in doc.SelectNodes("//w:body//w:p", ns))
                {
                    string paragraphText = PlainText(p);
                    int count;
                    occurrences.TryGetValue(paragraphText, out count);
                    occurrences[paragraphText] = count + 1;
                    noteReferenceParagraphs[p] = Fingerprint(Encoding.UTF8.GetBytes(paragraphText)) + "/" + count.ToString(CultureInfo.InvariantCulture);
                }
            }
            string paragraphKey;
            if (!noteReferenceParagraphs.TryGetValue(paragraph, out paragraphKey)) return "";
            var preceding = new StringBuilder();
            if (!Plain(paragraph, preceding, reference)) return "";
            string offset = "/" + preceding.Length.ToString(CultureInfo.InvariantCulture);
            sharedSite = paragraphKey.Substring(0, paragraphKey.IndexOf('/')) + offset;
            return paragraphKey + offset;
        }
        // Preserve paragraph boundaries as indented Markdown note content.
        string FootnoteText(XmlNode fn, out string identityText)
        {
            List<string> parts = new List<string>();
            foreach (var paragraphs in AcceptedBlocks(fn))
            {
                if (paragraphs[0].LocalName != "p") continue;
                ParaContent pc = new ParaContent();
                foreach (XmlNode p in paragraphs) Inline(p, pc, new Fmt());
                string t = InlineMd(pc.Segs, false).Trim();
                if (t.Length > 0) parts.Add(t);
            }
            // Use the legacy raw rendering for the identity fingerprint.
            identityText = string.Join("\n\n", parts);
            for (int i = 0; i < parts.Count; i++) parts[i] = string.Join("\n", parts[i].Split('\n').Select(BlockStart));
            return string.Join("\n\n", parts);
        }
        // Word writes a comment's local time there, even with a "Z" after it (2026-11-16 08:44 local = "…T08:44:00Z")
        static string Stamp(string iso)
        {
            Match m = Regex.Match(iso ?? "", @"^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})");
            return m.Success ? m.Groups[1].Value + " " + m.Groups[2].Value : "";
        }
        void ReadManifest()
        {
            if (ExportId.Length == 0 || !Regex.IsMatch(ExportId, "^[0-9a-f]{32}$")) return;
            string path = SnapshotPath(".json");
            if (!File.Exists(path)) return;
            try
            {
                Dictionary<string, object> man = Json.Read(File.ReadAllText(path, Encoding.UTF8));
                if (HeadingTop <= 0) HeadingTop = Json.Int(man, "headingTop");
                object fo;
                if (man.TryGetValue("footnotes", out fo) && fo != null && !(fo is string) && fo is System.Collections.IEnumerable)
                    foreach (object x in (System.Collections.IEnumerable)fo) exportFootnoteLabels.Add(Convert.ToString(x, CultureInfo.InvariantCulture));
                foreach (Dictionary<string, object> e in Json.List(man, "equations"))
                    equations.Add(new Equation { Skeleton = Json.Str(e, "skeleton"), Tex = Json.Str(e, "tex") });
                object oo;
                Dictionary<string, object> objs = man.TryGetValue("nativeObjects", out oo) ? oo as Dictionary<string, object> : null;
                if (objs != null) foreach (KeyValuePair<string, object> kv in objs)
                {
                    string hash = Convert.ToString(kv.Value, CultureInfo.InvariantCulture) ?? "";
                    if (Regex.IsMatch(hash, "^[0-9a-f]{40}$")) exportedNativeHashes[kv.Key] = hash;
                }
                ReadPictureDigests(man, "pictureHashes", ExportedPictureHashes);
                ReadPictureDigests(man, "pictureSourceHashes", ExportedPictureSourceHashes);
                ReadPictureDigests(man, "managedPictureHashes", managedPictureHashes);
                ReadPictureDigests(man, "managedPictureSourceHashes", managedPictureSourceHashes);
                var aliases = man.TryGetValue("pictureAliases", out oo) ? oo as Dictionary<string, object> : null;
                if (aliases != null) foreach (var kv in aliases)
                {
                    var alias = kv.Value as Dictionary<string, object>;
                    string origin = Json.Str(alias, "origin");
                    int occurrence = Json.Int(alias, "occurrence");
                    if (kv.Key.Length > 0 && PictureOrigin(kv.Key) == kv.Key &&
                        origin.Length > 0 && PictureOrigin(origin) == origin && occurrence > 1)
                        ExportedPictureAliases[kv.Key] = new Dictionary<string, object>
                            { { "origin", origin }, { "occurrence", occurrence } };
                }
            }
            catch (Exception ex) { Log.Write("word import: manifest: " + ex.Message); }
        }

        static void ReadPictureDigests(Dictionary<string, object> manifest, string name, Dictionary<string, string> result)
        {
            object value;
            var pictures = manifest.TryGetValue(name, out value) ? value as Dictionary<string, object> : null;
            if (pictures == null) return;
            foreach (var picture in pictures)
            {
                string digest = picture.Value as string;
                if (digest != null && Regex.IsMatch(digest, @"\A[0-9a-f]{64}\z")) result[picture.Key] = digest;
            }
        }
        // the Markdown as it was exported, if this file came from this project
        public string BaseMarkdown()
        {
            if (ExportId.Length == 0 || !Regex.IsMatch(ExportId, "^[0-9a-f]{32}$")) return null;
            string path = SnapshotPath(".md");
            return File.Exists(path) ? File.ReadAllText(path, Encoding.UTF8) : null;
        }

        string SnapshotPath(string extension)
        {
            string name = ExportId + extension, manual = Path.Combine(project.InternalDir, "exports", name);
            if (File.Exists(manual)) return manual;
            string recovered = Path.Combine(WordCompanion.RecoveryDirectory(project), name);
            return File.Exists(recovered) ? recovered : Path.Combine(WordCompanion.SnapshotDirectory(project), name);
        }

        void CountRevisions(XmlNode n)
        {
            foreach (XmlNode c in n.ChildNodes)
            {
                if (c.NodeType != XmlNodeType.Element) continue;
                if (c.NamespaceURI == W && (c.LocalName == "ins" || c.LocalName == "del" || c.LocalName == "moveFrom" || c.LocalName == "moveTo" ||
                    c.LocalName == "rPrChange" || c.LocalName == "pPrChange" || c.LocalName == "tblPrChange" || c.LocalName == "tcPrChange" || c.LocalName == "trPrChange")) Revisions++;
                CountRevisions(c);
            }
        }

        // ---------------- blocks ----------------
        readonly List<string> blocks = new List<string>();
        readonly List<string> listLines = new List<string>(), quoteParas = new List<string>(), codeLines = new List<string>();
        readonly List<int> listWidths = new List<int>();
        readonly Dictionary<int, int> listCounters = new Dictionary<int, int>();
        string listNumId = null;
        void Emit(string md) { Flush(); blocks.Add(md); }
        void Flush()
        {
            if (listLines.Count > 0) { blocks.Add(string.Join("\n", listLines)); listLines.Clear(); listWidths.Clear(); listCounters.Clear(); listNumId = null; }
            if (quoteParas.Count > 0) { blocks.Add("> " + string.Join("\n>\n> ", quoteParas.Select(q => q.Replace("\n", "\n> ")))); quoteParas.Clear(); }
            if (codeLines.Count > 0)
            {
                string fence = codeLines.Any(l => l.Contains("```")) ? "~~~~" : "```";
                blocks.Add(fence + "\n" + string.Join("\n", codeLines) + "\n" + fence);
                codeLines.Clear();
            }
        }

        void Body(XmlNode body)
        {
            foreach (var block in AcceptedBlocks(body))
            {
                if (block[0].LocalName == "p") Paragraph(block);
                else if (!SkippingField()) { FlushAfterCaption(); Flush(); Table(block[0]); }
            }
        }

        // A deleted paragraph mark joins the text with the following paragraph, whose properties survive.
        static IEnumerable<List<XmlNode>> AcceptedBlocks(XmlNode container)
        {
            var paragraphs = new List<XmlNode>();
            foreach (XmlNode node in Elements(container, "p", "tbl"))
            {
                if (node.LocalName == "p")
                {
                    paragraphs.Add(node);
                    XmlNode mark = Child(Child(node, W, "pPr"), W, "rPr");
                    if (Child(mark, W, "del") != null || Child(mark, W, "moveFrom") != null) continue;
                }
                if (paragraphs.Count > 0) { yield return paragraphs; paragraphs = new List<XmlNode>(); }
                if (node.LocalName == "tbl") yield return new List<XmlNode> { node };
            }
            if (paragraphs.Count > 0) yield return paragraphs;
        }

        // ---------------- fields (across runs and paragraphs) ----------------
        class Field { public StringBuilder Instr = new StringBuilder(); public bool Result; public bool Toc; public string Link = ""; }
        readonly List<Field> fields = new List<Field>();
        bool SkippingField() { return fields.Any(f => f.Toc || !f.Result); }
        string lastToc = null;
        void FieldChar(string type, List<Seg> segs)
        {
            if (type == "begin") fields.Add(new Field());
            else if (fields.Count > 0)
            {
                Field f = fields[fields.Count - 1];
                if (type == "separate") { f.Result = true; StartField(f, segs); }
                else if (type == "end") { if (!f.Result) StartField(f, segs); fields.RemoveAt(fields.Count - 1); }
            }
        }
        void StartField(Field f, List<Seg> segs)
        {
            string instr = f.Instr.ToString().Trim();
            if (Regex.IsMatch(instr, @"^TOC\b", RegexOptions.IgnoreCase))
            {
                f.Toc = true;
                string marker = Regex.IsMatch(instr, @"\\[cfa]\b") ? "<!-- rw-toc figures -->" : "<!-- rw-toc -->";
                // one marker for the figure and table lists that the export writes one after the other
                if (!(marker == lastToc && blocks.Count > 0 && blocks[blocks.Count - 1] == marker)) pendingToc = marker;
                lastToc = marker;
            }
            else
            {
                // Word rewrites annotated hyperlinks as fields when it saves the document.
                Match link = Regex.Match(instr, @"^HYPERLINK\s+(?:""([^""]+)""|([^\s\\]+))", RegexOptions.IgnoreCase);
                Uri target;
                if (link.Success && Uri.TryCreate(link.Groups[1].Success ? link.Groups[1].Value : link.Groups[2].Value, UriKind.Absolute, out target)
                    && (target.Scheme == "https" || target.Scheme == "http" || target.Scheme == "mailto"))
                    f.Link = target.AbsoluteUri;
            }
        }
        string pendingToc = null;

        // ---------------- paragraphs ----------------
        class Seg
        {
            public string Text = "";
            public bool Raw, B, I, U, S, Sub, Sup, Code;
            public string Link = "", Cmt = "", Color = "";
        }
        class ParaContent
        {
            public readonly List<Seg> Segs = new List<Seg>();
            public readonly List<KeyValuePair<int, string>> Blocks = new List<KeyValuePair<int, string>>();
            public bool PageBreakBefore, PageBreakAfter, HasText;
            public string SeriesMarker = "";

            public void AddBlock(string markdown)
            {
                Blocks.Add(new KeyValuePair<int, string>(Segs.Count, markdown));
            }
        }
        readonly HashSet<string> openComments = new HashSet<string>();
        readonly List<string> openBookmarks = new List<string>();

        void Paragraph(List<XmlNode> paragraphs)
        {
            XmlNode pPr = Child(paragraphs[paragraphs.Count - 1], W, "pPr");
            string style = StyleOf(pPr);
            // Word's version of a figure changed on both sides comes after that figure's caption (or right after it)
            if (style != "caption") FlushAfterCaption();
            bool wasSkipping = SkippingField();
            ParaContent pc = new ParaContent();
            if (pPr != null && Child(pPr, W, "pageBreakBefore") != null && !IsOff(Child(pPr, W, "pageBreakBefore"))) pc.PageBreakBefore = true;
            foreach (XmlNode p in paragraphs) Inline(p, pc, new Fmt());
            if (pendingToc != null) { Emit(pendingToc); pendingToc = null; }
            // the table of contents and its heading are made by the export: they come back as one marker
            if (style == "toc heading" || Regex.IsMatch(style, @"^toc \d$") || style == "table of figures") return;
            // a paragraph in, or where begins or ends, the field of a table of contents
            if ((wasSkipping || SkippingField()) && !pc.HasText && pc.Blocks.Count == 0) return;
            if (pc.PageBreakBefore) Emit("<!-- rw-pagebreak -->");
            // a caption is aligned with its figure by the export: not a setting of its own
            string jc = style == "caption" ? "" : Jc(pPr);
            if (pc.Blocks.Count > 0)
            {
                int start = 0;
                foreach (var block in pc.Blocks)
                {
                    string before = InlineMd(pc.Segs.GetRange(start, block.Key - start), false).Trim();
                    if (before.Length > 0) Emit(BlockStart(before));
                    Emit(block.Value);
                    start = block.Key;
                }
                string rest = InlineMd(pc.Segs.GetRange(start, pc.Segs.Count - start), false).Trim();
                if (rest.Length > 0) Emit(BlockStart(rest));
            }
            else
            {
                string text = InlineMd(pc.Segs, false);
                string trimmed = text.Trim();
                if (trimmed.Length > 0 && style == "caption") trimmed += pc.SeriesMarker;
                XmlNode numPr = pPr != null ? Child(pPr, W, "numPr") : null;
                Match h = Regex.Match(style, @"^heading (\d)$");
                if (trimmed.Length == 0)
                {
                    // the spacer line the export puts after tables, and empty lines (kept as <br />)
                    if (!pc.PageBreakAfter && !pc.PageBreakBefore && !IsSpacer(pPr) && numPr == null) Emit("<br />");
                }
                else if (style == "title") Emit("# " + trimmed + Align(jc));
                else if (h.Success)
                {
                    int level = Math.Max(1, Math.Min(6, int.Parse(h.Groups[1].Value) + (HeadingTop > 0 ? HeadingTop : 1) - 1));
                    Emit(new string('#', level) + " " + trimmed + Align(jc));
                }
                else if (numPr != null && NumId(numPr) != "0") ListItem(numPr, trimmed);
                else if (style == "quote" || style == "intense quote") { if (listLines.Count > 0 || codeLines.Count > 0) Flush(); quoteParas.Add(BlockStart(trimmed)); }
                else if (style == "code") { if (listLines.Count > 0 || quoteParas.Count > 0) Flush(); codeLines.Add(string.Concat(paragraphs.Select(PlainText))); }
                else Emit(BlockStart(trimmed) + Align(jc));
            }
            if (pc.PageBreakAfter) Emit("<!-- rw-pagebreak -->");
            if (style == "caption") FlushAfterCaption();
        }

        // A figure changed in Word and here: Word's version as a new figure after this one, with a comment that says so.
        void FlushAfterCaption()
        {
            foreach (WordObject w in afterCaption)
            {
                Emit(w.Placeholder);
                if (w.ExistingConflictCopy != null) continue;
                string title = Strings.T("import_author") + " (" + DateTime.Now.ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture) + "): " + Strings.T("import_both_versions");
                w.ConflictNote = "\n\n<mark title=\"" + HtmlAttr(title) + "\">" + Strings.T("import_both_versions_mark") + "</mark>";
            }
            afterCaption.Clear();
            foreach (string picture in picturesAfterCaption) Emit(picture);
            picturesAfterCaption.Clear();
        }
        static string HtmlAttr(string s) { return (s ?? "").Replace("&", "&amp;").Replace("\"", "&quot;").Replace("<", "&lt;").Replace(">", "&gt;"); }
        static bool IsOff(XmlNode n) { string v = n != null && n.Attributes != null && n.Attributes["w:val"] != null ? n.Attributes["w:val"].Value : ""; return v == "0" || v == "false" || v == "off"; }
        bool IsSpacer(XmlNode pPr)
        {
            XmlNode sp = pPr != null ? Child(pPr, W, "spacing") : null;
            return sp != null && Attr(sp, W, "line") == "120" && Attr(sp, W, "lineRule") == "exact";
        }
        string Jc(XmlNode pPr)
        {
            XmlNode j = pPr != null ? Child(pPr, W, "jc") : null;
            string v = j != null ? Attr(j, W, "val") : "";
            return v == "center" ? "center" : v == "right" || v == "end" ? "right" : v == "both" || v == "distribute" ? "justify" : "";
        }
        static string Align(string jc) { return jc.Length > 0 ? "<!-- rw-align " + jc + " -->" : ""; }
        string NumId(XmlNode numPr) { XmlNode n = Child(numPr, W, "numId"); return n != null ? Attr(n, W, "val") : "0"; }

        void ListItem(XmlNode numPr, string text)
        {
            if (quoteParas.Count > 0 || codeLines.Count > 0) Flush();
            XmlNode il = Child(numPr, W, "ilvl");
            int level = 0; if (il != null) int.TryParse(Attr(il, W, "val"), out level);
            level = Math.Max(0, Math.Min(8, level));
            string numId = NumId(numPr);
            string fmt;
            if (!numFormats.TryGetValue(numId + "/" + level, out fmt)) fmt = "bullet";
            bool ordered = fmt != "bullet" && fmt != "none";
            if (listNumId != null && level == 0 && listNumId != numId && listLines.Count > 0) Flush();
            if (level == 0) listNumId = numId;
            while (listWidths.Count > level) { listWidths.RemoveAt(listWidths.Count - 1); }
            while (listWidths.Count < level) listWidths.Add(2);
            foreach (int k in listCounters.Keys.Where(k => k > level).ToList()) listCounters.Remove(k);
            int indent = listWidths.Sum();
            string marker;
            if (ordered)
            {
                int n;
                if (!listCounters.TryGetValue(level, out n)) { int st; n = numStarts.TryGetValue(numId + "/" + level, out st) ? st : 1; }
                else n++;
                listCounters[level] = n;
                marker = n + ". ";
            }
            else
            {
                marker = "- ";
                if (text.StartsWith("☑ ", StringComparison.Ordinal)) { marker = "- [x] "; text = text.Substring(2); }
                else if (text.StartsWith("☐ ", StringComparison.Ordinal)) { marker = "- [ ] "; text = text.Substring(2); }
            }
            listWidths.Add(ordered ? marker.Length : 2);
            listLines.Add(new string(' ', indent) + marker + text);
        }

        // ---------------- runs ----------------
        class Fmt
        {
            public bool B, I, U, S, Sub, Sup, Code; public string Link = "", Color = "";
            public Fmt Copy() { return (Fmt)MemberwiseClone(); }
        }
        void Inline(XmlNode n, ParaContent pc, Fmt link)
        {
            foreach (XmlNode c in n.ChildNodes)
            {
                if (c.NodeType != XmlNodeType.Element) continue;
                if (c.NamespaceURI == M)
                {
                    if (c.LocalName == "oMathPara" && !SkippingField())
                    {
                        foreach (XmlNode om in c.ChildNodes)
                        {
                            if (om.NodeType != XmlNodeType.Element || om.LocalName != "oMath" || om.NamespaceURI != M) continue;
                            string tex = Tex(om);
                            if (tex.Length > 0) pc.AddBlock("$$\n" + tex + "\n$$");
                        }
                    }
                    else if (c.LocalName == "oMath" && !SkippingField())
                    {
                        string tex = Tex(c);
                        if (tex.Length > 0) Add(pc, "$" + tex + "$", link, true);
                    }
                    continue;
                }
                if (c.NamespaceURI == MC && c.LocalName == "AlternateContent")
                {
                    XmlNode choice = Child(c, MC, "Choice") ?? Child(c, MC, "Fallback");
                    if (choice != null) Inline(choice, pc, link);
                    continue;
                }
                if (c.NamespaceURI != W) continue;
                switch (c.LocalName)
                {
                    case "r": Run(c, pc, link); break;
                    case "hyperlink":
                        {
                            Fmt l = link.Copy();
                            string rid = Attr(c, R, "id"), target;
                            if (rid.Length > 0 && rels.TryGetValue(rid, out target) && target.StartsWith("ext:", StringComparison.Ordinal)) l.Link = target.Substring(4);
                            Inline(c, pc, l);
                            break;
                        }
                    case "ins": case "moveTo": case "smartTag": case "customXml": case "dir": case "bdo": Inline(c, pc, link); break;
                    case "sdt":
                        XmlNode props = Child(c, W, "sdtPr");
                        string tag = props == null ? "" : Attr(Child(props, W, "tag"), W, "val");
                        Match series = Regex.Match(tag, @"\AESI-caption-(series|table) ([\p{L}\p{N}][\p{L}\p{M}\p{N} .-]{0,39})\z");
                        if (series.Success) pc.SeriesMarker = "<!-- rw-caption-" + series.Groups[1].Value + " " + series.Groups[2].Value + " -->";
                        XmlNode content = Child(c, W, "sdtContent"); if (content != null) Inline(content, pc, link);
                        break;
                    case "fldSimple":
                        {
                            string instr = Attr(c, W, "instr");
                            Field f = new Field { Result = true };
                            f.Instr.Append(instr);
                            fields.Add(f);
                            StartField(f, pc.Segs);
                            Inline(c, pc, link);
                            fields.Remove(f);
                            break;
                        }
                    case "commentRangeStart": { string id = Attr(c, W, "id"); if (!replyComments.Contains(id)) openComments.Add(id); break; }
                    case "commentRangeEnd": openComments.Remove(Attr(c, W, "id")); break;
                    case "bookmarkStart": { string nm = Attr(c, W, "name"); if (nm.StartsWith("_rw", StringComparison.Ordinal)) openBookmarks.Add(nm + "|" + Attr(c, W, "id")); break; }
                    case "bookmarkEnd": { string id = Attr(c, W, "id"); openBookmarks.RemoveAll(b => b.EndsWith("|" + id, StringComparison.Ordinal)); break; }
                    // deleted text, moved-away text and proofing marks: not part of the accepted text
                }
            }
        }

        void Run(XmlNode r, ParaContent pc, Fmt link)
        {
            XmlNode rPr = Child(r, W, "rPr");
            Fmt f = link.Copy();
            if (f.Link.Length == 0)
            {
                Field field = fields.LastOrDefault(x => x.Result && x.Link.Length > 0);
                if (field != null) f.Link = field.Link;
            }
            if (rPr != null)
            {
                f.B = On(rPr, "b"); f.I = On(rPr, "i"); f.S = On(rPr, "strike") || On(rPr, "dstrike");
                XmlNode u = Child(rPr, W, "u"); f.U = u != null && Attr(u, W, "val") != "none";
                XmlNode va = Child(rPr, W, "vertAlign"); string v = va != null ? Attr(va, W, "val") : "";
                f.Sub = v == "subscript"; f.Sup = v == "superscript";
                XmlNode rs = Child(rPr, W, "rStyle"); string rsv = rs != null ? Attr(rs, W, "val") : "";
                XmlNode fonts = Child(rPr, W, "rFonts"); string font = fonts != null ? Attr(fonts, W, "ascii") : "";
                f.Code = Regex.IsMatch(font, "Consolas|Courier|Menlo|Mono", RegexOptions.IgnoreCase) || rsv.IndexOf("Code", StringComparison.OrdinalIgnoreCase) >= 0;
                if (rsv == "Hyperlink" && f.Link.Length == 0) f.U = false;
                // font colour (D27): an RGB colour; "auto", black and a link's own blue are no colour
                XmlNode col = Child(rPr, W, "color"); string cv = col != null ? Attr(col, W, "val").ToUpperInvariant() : "";
                f.Color = Regex.IsMatch(cv, "^[0-9A-F]{6}$") && cv != "000000" && !((f.Link.Length > 0 || rsv == "Hyperlink") && (cv == "0563C1" || cv == "0000FF")) ? cv : "";
            }
            foreach (XmlNode c in r.ChildNodes)
            {
                if (c.NodeType != XmlNodeType.Element) continue;
                if (c.NamespaceURI == MC && c.LocalName == "AlternateContent")
                {
                    XmlNode choice = Child(c, MC, "Choice") ?? Child(c, MC, "Fallback");
                    if (choice != null) foreach (XmlNode x in choice.ChildNodes) if (x.NodeType == XmlNodeType.Element) RunChild(x, f, pc);
                    continue;
                }
                RunChild(c, f, pc);
            }
        }
        void RunChild(XmlNode c, Fmt f, ParaContent pc)
        {
            if (c.NamespaceURI != W) return;
            switch (c.LocalName)
            {
                case "fldChar": FieldChar(Attr(c, W, "fldCharType"), pc.Segs); return;
                case "instrText": if (fields.Count > 0 && !fields[fields.Count - 1].Result) fields[fields.Count - 1].Instr.Append(c.InnerText); return;
            }
            if (SkippingField()) return;
            switch (c.LocalName)
            {
                case "t": Add(pc, c.InnerText, f, false); break;
                case "tab": case "ptab": Add(pc, " ", f, false); break;
                case "noBreakHyphen": Add(pc, "-", f, false); break;
                case "sym":
                    {
                        int code;
                        if (int.TryParse(Attr(c, W, "char"), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out code))
                        {
                            if (code >= 0xF000) code -= 0xF000;
                            Add(pc, char.ConvertFromUtf32(Math.Max(32, code)), f, false);
                        }
                        break;
                    }
                case "br": case "cr":
                    {
                        string type = Attr(c, W, "type");
                        if (type == "page") { if (pc.HasText) pc.PageBreakAfter = true; else pc.PageBreakBefore = true; }
                        else if (type != "column") Add(pc, "\\\n", f, true);
                        break;
                    }
                case "drawing": case "pict": case "object": Picture(c, pc); break;
                case "commentReference":
                    {
                        string id = Attr(c, W, "id");
                        // a comment on no words (only its mark): it goes on the word before it
                        if (!replyComments.Contains(id) && !placedComments.Contains(id) && commentTitles.ContainsKey(id))
                        {
                            Seg last = pc.Segs.LastOrDefault(s => !s.Raw && s.Text.Trim().Length > 0);
                            if (last != null) { last.Cmt = AddId(last.Cmt, id); placedComments.Add(id); Comments++; }
                        }
                        break;
                    }
                case "endnoteReference":
                case "footnoteReference":
                    {
                        string label = NoteAt(c.LocalName == "endnoteReference" ? "endnote" : "footnote", c);
                        if (label != null) Add(pc, "[^" + label + "]", f, true); else Footnotes++;
                        break;
                    }
            }
        }
        static bool On(XmlNode rPr, string name)
        {
            XmlNode n = Child(rPr, W, name);
            if (n == null) return false;
            string v = Attr(n, W, "val");
            return v != "0" && v != "false" && v != "off" && v != "none";
        }
        static string AddId(string list, string id) { List<string> l = (list ?? "").Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries).ToList(); if (!l.Contains(id)) l.Add(id); return string.Join(",", l); }

        void Add(ParaContent pc, string text, Fmt f, bool raw)
        {
            if (string.IsNullOrEmpty(text)) return;
            string cmt = "";
            foreach (string id in openComments)
                if (commentTitles.ContainsKey(id))
                {
                    cmt = AddId(cmt, id);
                    if (placedComments.Add(id)) Comments++;
                }
            Seg s = new Seg { Text = text, Raw = raw, B = f.B, I = f.I, U = f.U, S = f.S, Sub = f.Sub, Sup = f.Sup, Code = f.Code && !raw, Link = f.Link, Cmt = cmt, Color = raw ? "" : f.Color };
            if (text.Trim().Length > 0) pc.HasText = true;
            pc.Segs.Add(s);
        }

        string Tex(XmlNode oMath)
        {
            string sk = OmmlText.Skeleton(oMath);
            Equation e = equations.FirstOrDefault(x => !x.Used && x.Skeleton == sk);
            if (e != null) { e.Used = true; EquationsKept++; return e.Tex.Trim(); }
            string tex = OmmlText.ToTex(oMath);
            if (tex.Length > 0) EquationsConverted++;
            return tex;
        }

        // ---------------- pictures ----------------
        void Picture(XmlNode c, ParaContent pc)
        {
            if (SkippingField()) return;
            string id = null, blip = null;
            bool floating = false, ole = false;
            XmlNode docPr = Find(c, WP, "docPr");
            if (docPr != null) id = RwId(Attr(docPr, "", "descr")) ?? RwId(Attr(docPr, "", "title"));
            XmlNode shape = Find(c, V, "shape");
            if (id == null && shape != null) id = RwId(Attr(shape, "", "alt"));
            if (id == null)
                foreach (string b in openBookmarks)
                {
                    string hex = b.Substring(3, Math.Max(0, b.IndexOf('|') - 3));
                    if (Regex.IsMatch(hex, "^[0-9a-f]{32}$")) id = hex.Substring(0, 8) + "-" + hex.Substring(8, 4) + "-" + hex.Substring(12, 4) + "-" + hex.Substring(16, 4) + "-" + hex.Substring(20);
                }
            floating = Find(c, WP, "anchor") != null || (shape != null && Attr(shape, "", "style").IndexOf("position:absolute", StringComparison.OrdinalIgnoreCase) >= 0);
            XmlNode b2 = Find(c, A, "blip");
            if (b2 != null) blip = Attr(b2, R, "embed");
            XmlNode img = Find(c, V, "imagedata");
            if (blip == null && img != null) blip = Attr(img, R, "id");
            XmlNode oleNode = Find(c, O, "OLEObject");
            ole = oleNode != null;
            if (Find(c, V, "textbox") != null || Find(c, "http://schemas.microsoft.com/office/word/2010/wordprocessingShape", "txbx") != null) { TextBoxes++; return; }
            ObjectInfo obj = id != null ? project.FindObject(id, null) : null;
            // the same figure a second time: a copy made in Word, which becomes a figure of its own (as a copy made here does)
            if (obj != null && !seenFigures.Add(obj.Id)) obj = null;
            if (obj != null)
            {
                WordObject changed = ole ? CheckObject(obj, Attr(oleNode, R, "id"), blip, docPr) : null;
                // a structure laid over a spectrum comes back with its figure, as set here
                if (!floating) pc.AddBlock("<!-- rw-figure-ref id=" + id + " -->");
                if (changed != null && changed.ConflictOf.Length > 0) { changed.WidthPct = WidthPct(c, shape); afterCaption.Add(changed); }
                if (obj.IsPicture && !ole)
                {
                    string replacement = ImportPicture(blip, docPr, obj);
                    if (replacement != null)
                    {
                        picturesAfterCaption.Add(replacement);
                        Warnings.Add(Strings.F(managedPictureHashes.ContainsKey(obj.Id) ? "import_picture_versions" :
                            "import_older_picture_versions", obj.Caption));
                    }
                }
                return;
            }
            // a structure or spectrum pasted into Word: a new figure here, editable like one pasted here
            if (ole)
            {
                WordObject nw = NewObject(oleNode, blip, docPr);
                if (nw != null) { nw.WidthPct = WidthPct(c, shape); pc.AddBlock(nw.Placeholder); return; }
            }
            // a picture added in Word: saved into the project, then shown as a picture
            string picture = ImportPicture(blip, docPr);
            if (picture != null) pc.AddBlock(picture);
        }

        bool MatchesManagedPicture(ObjectInfo picture, byte[] data)
        {
            string incoming = Fingerprint(data), embedded, source;
            if (managedPictureHashes.TryGetValue(picture.Id, out embedded))
            {
                managedPictureSourceHashes.TryGetValue(picture.Id, out source);
                return incoming == embedded || incoming == source;
            }
            // Older exports do not say which picture was embedded. Preserve Word's copy if the bytes differ.
            try
            {
                string local = Path.Combine(picture.Dir, picture.PreviewFile);
                if (!File.Exists(local)) local = picture.PreviewPng;
                return incoming == Fingerprint(NativeSync.ReadFileSharedOnce(local));
            }
            catch (IOException) { return false; }
            catch (UnauthorizedAccessException) { return false; }
        }

        string PictureUnavailable(ObjectInfo managed)
        {
            if (managed != null) Warnings.Add(Strings.F("import_managed_picture_unavailable", managed.Caption));
            return null;
        }

        string ImportPicture(string blip, XmlNode docPr, ObjectInfo managed = null)
        {
            string target;
            if (string.IsNullOrEmpty(blip) || !rels.TryGetValue(blip, out target) || target.StartsWith("ext:", StringComparison.Ordinal))
                return PictureUnavailable(managed);
            string part = "word/" + target.TrimStart('/').Replace("word/", "");
            byte[] data = Bytes(part);
            if (data == null) return PictureUnavailable(managed);
            if (managed != null && MatchesManagedPicture(managed, data)) return null;
            string ext = Path.GetExtension(part).ToLowerInvariant();
            if (ext == ".emf" || ext == ".wmf")
            {
                byte[] png = MetafileToPng(data);
                if (png == null)
                {
                    if (managed != null) return PictureUnavailable(managed);
                    Warnings.Add(Strings.F("import_vector_unavailable", ext));
                    return null;
                }
                data = png; ext = ".png";
            }
            if (ext != ".png" && ext != ".jpg" && ext != ".jpeg" && ext != ".gif" && ext != ".bmp" && ext != ".webp")
                return PictureUnavailable(managed);
            string rel = PicturePath(data, ext);
            NewFiles[rel] = data;
            PicturesAdded++;
            return PictureMarkdown(rel, docPr);
        }

        string PicturePath(byte[] bytes, string extension)
        {
            string stem = newPictureDir + "/" + Fingerprint(bytes);
            for (int copy = 0; ; copy++)
            {
                string relative = stem + (copy == 0 ? "" : "-copy-" + copy.ToString(CultureInfo.InvariantCulture)) + extension;
                string full = project.Abs(relative);
                if (Directory.Exists(full)) continue;
                if (!File.Exists(full)) return relative;
                try { if (NativeSync.ReadFileSharedOnce(full).SequenceEqual(bytes)) return relative; }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
                // An external editor can modify or lock a formerly content-addressed file in place.
            }
        }

        internal static string Fingerprint(byte[] bytes)
        {
            using (SHA256 hash = SHA256.Create())
                return BitConverter.ToString(hash.ComputeHash(bytes)).Replace("-", "").ToLowerInvariant();
        }

        static readonly Regex pictureIdentity = new Regex(@"\A(esi-word-picture-[a-f0-9]{64})(?:-drawing-[a-f0-9]{64}(?:-fallback)?)?\z");

        internal static bool IsPictureIdentity(string title)
        {
            return title != null && pictureIdentity.IsMatch(title);
        }

        internal static string PictureOrigin(string title)
        {
            return pictureIdentity.Match(title ?? "").Groups[1].Value;
        }

        bool UsePictureIdentity(string title)
        {
            Match match = pictureIdentity.Match(title);
            return match.Success && pictureIdentities.Add(match.Groups[1].Value);
        }

        string PictureMarkdown(string relative, XmlNode docPr)
        {
            string marker = docPr == null ? "" : Attr(docPr, "", "title");
            if (!UsePictureIdentity(marker))
            {
                marker = "";
                if (docPr != null && Regex.IsMatch(ExportId, "^[0-9a-f]{32}$"))
                {
                    string anchor = Attr(docPr.ParentNode, WP14, "anchorId").ToUpperInvariant();
                    uint drawingId;
                    string drawing = uint.TryParse(Attr(docPr, "", "id"), NumberStyles.None, CultureInfo.InvariantCulture, out drawingId)
                        ? Fingerprint(Encoding.UTF8.GetBytes(ExportId + "/drawing/" + drawingId.ToString(CultureInfo.InvariantCulture))) : "";
                    if (Regex.IsMatch(anchor, "^[0-9A-F]{8}$") && anchor != "00000000")
                    {
                        marker = "esi-word-picture-" + Fingerprint(Encoding.UTF8.GetBytes(ExportId + "/picture/" + anchor));
                        // Word can add an anchor when it saves an existing drawing.
                        if (drawing.Length > 0) marker += "-drawing-" + drawing;
                    }
                    else if (drawing.Length > 0)
                    {
                        // A drawing number is package-local. Review copies can allocate the same number.
                        string digest = Path.GetFileNameWithoutExtension(relative).Split('-')[0];
                        string occurrence = Fingerprint(Encoding.UTF8.GetBytes(drawing + "/" + digest));
                        marker = "esi-word-picture-" + occurrence + "-drawing-" + drawing + "-fallback";
                    }
                }
                if (!UsePictureIdentity(marker))
                {
                    do { marker = "esi-word-picture-" + Fingerprint(Encoding.UTF8.GetBytes(documentSource + "/occurrence/" + (++pictureSequence))); }
                    while (!pictureIdentities.Add(marker));
                }
            }
            return "![Image](" + (relative.Contains(" ") ? "<" + relative + ">" : relative) + " \"" + marker + "\")";
        }
        static string RwId(string alt)
        {
            Match m = Regex.Match(alt ?? "", @"\brw:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\b", RegexOptions.IgnoreCase);
            return m.Success ? m.Groups[1].Value.ToLowerInvariant() : null;
        }
        // Compare the editable bytes with the bytes embedded at export. Preview bytes cannot
        // distinguish local-only changes or edits that don't affect rendering.
        WordObject CheckObject(ObjectInfo obj, string rid, string blip, XmlNode docPr)
        {
            byte[] data = Part(rid);
            if (data == null) return null;
            byte[] theirs = NativeSync.EditableContent(data, obj.Kind);
            if (theirs == null) return null;
            string incoming = NativeSync.Sha1(theirs), mine = null, atExport;
            try { mine = CurrentNativeHash(obj); } catch (Exception ex) { Log.Write("word import: " + obj.Caption + ": " + ex.Message); }
            bool hasBaseline = exportedNativeHashes.TryGetValue(obj.Id, out atExport);
            if (incoming == mine || (hasBaseline && incoming == atExport)) return null;
            bool conflict = !hasBaseline || mine != atExport;
            if (conflict)
            {
                var candidates = project.Objects.Values.Where(o => o.Kind == obj.Kind &&
                    string.Equals(o.WordConflictOf, obj.Id, StringComparison.OrdinalIgnoreCase) &&
                    o.WordConflictHash == incoming && File.Exists(o.OlePath) && File.Exists(o.NativePath));
                foreach (var copy in candidates)
                {
                    try { if (CurrentNativeHash(copy) != incoming) continue; }
                    catch (Exception ex)
                    {
                        Log.Write("word import: checking " + copy.Caption + ": " + ex.Message);
                        continue;
                    }
                    var reused = new WordObject { ConflictOf = obj.Id, ExistingConflictCopy = copy,
                        Placeholder = "<!-- rw-word-existing id=" + copy.Id + " -->" };
                    reusedConflicts[reused.Placeholder] = reused;
                    return reused;
                }
            }
            ChangedObjects++;
            WordObject w = new WordObject { Id = obj.Id, Kind = obj.Kind, Ole = data, Emf = EmfOf(blip),
                LocalNativeHash = mine, IncomingNativeHash = incoming };
            // A legacy export cannot prove that the existing object is safe to replace.
            if (conflict)
            {
                w.ConflictOf = obj.Id;
                w.Id = Guid.NewGuid().ToString();
                w.Placeholder = "<!-- rw-word-object id=" + w.Id + " -->";
                Fallback(w, blip, docPr);
                NewFromWord.Add(w);
                ObjectsOnBothSides++;
                Log.Write("word import: " + obj.Caption + " has differing native data: both versions stay");
            }
            else ChangedFromWord.Add(w);
            return w;
        }

        internal static string CurrentNativeHash(ObjectInfo obj)
        {
            if (!string.IsNullOrEmpty(obj.NativeName) && File.Exists(obj.NativePath))
            {
                string fileHash = NativeSync.Sha1(NativeSync.ReadFileShared(obj.NativePath));
                if (fileHash != obj.NativeSha1) return fileHash; // a native file edited outside ESI
            }
            byte[] stored = DrawingAdapter.UsesStorage(obj.Kind) ? NativeSync.ReadFileShared(obj.OlePath) :
                NativeSync.ReadStreamOfFile(obj.OlePath, NativeSync.StreamFor(obj.Kind));
            return stored == null ? null : NativeSync.Sha1(stored);
        }

        // A structure or spectrum that came into Word from ChemDraw or Mnova (not from this project): a new figure.
        WordObject NewObject(XmlNode oleNode, string blip, XmlNode docPr)
        {
            string kind = KindOfProgId(Attr(oleNode, "", "ProgID"));
            if (kind.Length == 0) return null;          // another kind of object (a chart, an old equation): its picture, as before
            byte[] data = Part(Attr(oleNode, R, "id"));
            if (data == null || NativeSync.EditableContent(data, kind) == null) return null;
            WordObject w = new WordObject { Id = Guid.NewGuid().ToString(), Kind = kind, Ole = data, Emf = EmfOf(blip) };
            w.Placeholder = "<!-- rw-word-object id=" + w.Id + " -->";
            Fallback(w, blip, docPr);
            NewFromWord.Add(w);
            ObjectsAdded++;
            return w;
        }

        // The page's text width (the body's last section: page width less the left and right margins), for figure sizes.
        void ReadTextWidth(XmlNode body)
        {
            XmlNode sect = Child(body, W, "sectPr");
            XmlNode sz = sect != null ? Child(sect, W, "pgSz") : null, mar = sect != null ? Child(sect, W, "pgMar") : null;
            double w, l, r;
            if (sz == null || !double.TryParse(Attr(sz, W, "w"), NumberStyles.Float, CultureInfo.InvariantCulture, out w)) return;
            if (mar == null || !double.TryParse(Attr(mar, W, "left"), NumberStyles.Float, CultureInfo.InvariantCulture, out l)) l = 1440;
            if (mar == null || !double.TryParse(Attr(mar, W, "right"), NumberStyles.Float, CultureInfo.InvariantCulture, out r)) r = 1440;
            double tw = (w - l - r) / 20.0;
            if (tw > 50) textWidthPt = tw;
        }

        // How wide an object is shown in Word, in % of the text width: the VML shape's style, or a drawing's extent.
        int WidthPct(XmlNode c, XmlNode shape)
        {
            double pt = 0;
            if (shape != null)
            {
                Match m = Regex.Match(Attr(shape, "", "style") ?? "", @"(?:^|;)\s*width:\s*([\d.]+)\s*(pt|in|cm|mm|px)?", RegexOptions.IgnoreCase);
                double v;
                if (m.Success && double.TryParse(m.Groups[1].Value, NumberStyles.Float, CultureInfo.InvariantCulture, out v))
                {
                    string u = m.Groups[2].Value.ToLowerInvariant();
                    pt = u == "in" ? v * 72 : u == "cm" ? v * 72 / 2.54 : u == "mm" ? v * 72 / 25.4 : u == "px" ? v * 0.75 : v;
                }
            }
            if (pt <= 0)
            {
                XmlNode ext = Find(c, WP, "extent");
                double cx;
                if (ext != null && double.TryParse(Attr(ext, "", "cx"), NumberStyles.Float, CultureInfo.InvariantCulture, out cx)) pt = cx / 12700.0;
            }
            if (pt <= 0) return 0;
            int pct = (int)Math.Round(pt / textWidthPt * 100);
            return pct >= 98 ? 0 : Math.Max(5, pct);
        }

        static string KindOfProgId(string progId)
        {
            string p = (progId ?? "").Trim().ToLowerInvariant();
            string drawing = DrawingAdapter.KindOf(p);
            if (drawing.Length > 0) return drawing;
            if (p.StartsWith("chemdraw")) return "ChemDraw";
            if (p.StartsWith("mestrenova") || p.StartsWith("mnova")) return "Mnova";
            try
            {
                Type t = p.Length > 0 ? Type.GetTypeFromProgID(progId) : null;
                AppAdapter a = t != null ? AppAdapter.ForClsid(t.GUID) : null;
                if (a != null) return a.Kind;
            }
            catch { }
            return "";
        }

        // if the object cannot become a figure, its picture comes in as a picture added in Word (nothing is lost)
        void Fallback(WordObject w, string blip, XmlNode docPr)
        {
            byte[] data = Part(blip);
            if (data == null) return;
            byte[] png = w.Emf != null ? MetafileToPng(w.Emf) : MetafileToPng(data);
            if (png == null) return;
            w.FallbackPng = png;
            w.FallbackRel = PicturePath(png, ".png");
            w.FallbackMd = PictureMarkdown(w.FallbackRel, docPr);
        }

        byte[] Part(string rid)
        {
            string target;
            if (string.IsNullOrEmpty(rid) || !rels.TryGetValue(rid, out target) || target.StartsWith("ext:", StringComparison.Ordinal)) return null;
            return Bytes("word/" + target.TrimStart('/').Replace("word/", ""));
        }

        // The picture Word keeps for an object: an EMF as it is, a WMF turned into an EMF; anything else: null.
        byte[] EmfOf(string rid)
        {
            byte[] data = Part(rid);
            if (data == null) return null;
            if (data.Length > 44 && BitConverter.ToInt32(data, 0) == 1 && BitConverter.ToInt32(data, 40) == 0x464D4520) return data;
            return WmfToEmf(data);
        }
        [StructLayout(LayoutKind.Sequential)] struct METAFILEPICT { public int mm, xExt, yExt; public IntPtr hMF; }
        [DllImport("gdi32.dll")] static extern IntPtr SetWinMetaFileBits(uint nSize, byte[] lpMeta16Data, IntPtr hdcRef, ref METAFILEPICT lpMFP);
        [DllImport("gdi32.dll", EntryPoint = "SetWinMetaFileBits")] static extern IntPtr SetWinMetaFileBitsNoSize(uint nSize, byte[] lpMeta16Data, IntPtr hdcRef, IntPtr lpMFP);
        static byte[] WmfToEmf(byte[] wmf)
        {
            try
            {
                int off = 0, w = 0, h = 0;
                if (wmf.Length > 22 && BitConverter.ToUInt32(wmf, 0) == 0x9AC6CDD7)
                {
                    // the "placeable" header: the picture's bounds in units of 1/inch
                    short l = BitConverter.ToInt16(wmf, 6), t = BitConverter.ToInt16(wmf, 8), r = BitConverter.ToInt16(wmf, 10), b = BitConverter.ToInt16(wmf, 12);
                    ushort inch = BitConverter.ToUInt16(wmf, 14);
                    if (inch > 0) { w = (int)((r - l) * 2540L / inch); h = (int)((b - t) * 2540L / inch); }
                    off = 22;
                }
                if (wmf.Length - off < 18 || BitConverter.ToUInt16(wmf, off) > 2) return null;   // not a Windows metafile
                byte[] raw = new byte[wmf.Length - off];
                Buffer.BlockCopy(wmf, off, raw, 0, raw.Length);
                IntPtr hemf;
                if (w > 0 && h > 0) { METAFILEPICT mp = new METAFILEPICT { mm = 8, xExt = w, yExt = h, hMF = IntPtr.Zero }; hemf = SetWinMetaFileBits((uint)raw.Length, raw, IntPtr.Zero, ref mp); }
                else hemf = SetWinMetaFileBitsNoSize((uint)raw.Length, raw, IntPtr.Zero, IntPtr.Zero);
                if (hemf == IntPtr.Zero) return null;
                try
                {
                    uint n = Native.GetEnhMetaFileBits(hemf, 0, null);
                    if (n == 0) return null;
                    byte[] buf = new byte[n];
                    Native.GetEnhMetaFileBits(hemf, n, buf);
                    return buf;
                }
                finally { Native.DeleteEnhMetaFile(hemf); }
            }
            catch { return null; }
        }
        static int IndexOf(byte[] hay, byte[] needle)
        {
            for (int i = 0; i + needle.Length <= hay.Length; i++)
            {
                int k = 0;
                while (k < needle.Length && hay[i + k] == needle[k]) k++;
                if (k == needle.Length) return i;
            }
            return -1;
        }
        static byte[] MetafileToPng(byte[] data)
        {
            try
            {
                using (MemoryStream ms = new MemoryStream(data))
                using (System.Drawing.Imaging.Metafile mf = new System.Drawing.Imaging.Metafile(ms))
                {
                    int w = Math.Max(1, Math.Min(4000, mf.Width)), h = Math.Max(1, Math.Min(4000, mf.Height));
                    using (System.Drawing.Bitmap bmp = new System.Drawing.Bitmap(w, h))
                    using (System.Drawing.Graphics g = System.Drawing.Graphics.FromImage(bmp))
                    using (MemoryStream o = new MemoryStream())
                    {
                        g.Clear(System.Drawing.Color.White);
                        g.DrawImage(mf, 0, 0, w, h);
                        bmp.Save(o, System.Drawing.Imaging.ImageFormat.Png);
                        return o.ToArray();
                    }
                }
            }
            catch { return null; }
        }

        // ---------------- tables ----------------
        void Table(XmlNode tbl)
        {
            List<List<string>> rows = new List<List<string>>();
            List<List<string>> aligns = new List<List<string>>();
            List<List<int[]>> borders = new List<List<int[]>>();   // per cell: top, bottom, left, right
            XmlNode tblPr = Child(tbl, W, "tblPr");
            XmlNode tblB = tblPr != null ? Child(tblPr, W, "tblBorders") : null;
            int rowNo = 0;
            foreach (XmlNode tr in Elements(tbl, "tr"))
            {
                List<string> cells = new List<string>();
                List<string> al = new List<string>();
                List<int[]> bs = new List<int[]>();
                foreach (XmlNode tc in Elements(tr, "tc"))
                {
                    XmlNode tcPr = Child(tc, W, "tcPr");
                    int span = 1;
                    XmlNode gs = tcPr != null ? Child(tcPr, W, "gridSpan") : null;
                    if (gs != null) int.TryParse(Attr(gs, W, "val"), out span);
                    XmlNode vm = tcPr != null ? Child(tcPr, W, "vMerge") : null;
                    bool continued = vm != null && Attr(vm, W, "val") != "restart";
                    if (span > 1 || vm != null) MergedCells++;
                    List<string> paras = new List<string>();
                    string jc = "";
                    foreach (var paragraphs in AcceptedBlocks(tc))
                    {
                        if (paragraphs[0].LocalName != "p") continue;
                        ParaContent pc = new ParaContent();
                        foreach (XmlNode p in paragraphs) Inline(p, pc, new Fmt());
                        // the header row is bold because the export makes it so, not because the text is
                        if (rowNo == 0) foreach (Seg s in pc.Segs) s.B = false;
                        string t = InlineMd(pc.Segs, true).Trim();
                        if (t.Length > 0) paras.Add(t);
                        if (jc.Length == 0) jc = Jc(Child(paragraphs[paragraphs.Count - 1], W, "pPr"));
                    }
                    int[] b = new int[4];
                    XmlNode tcB = tcPr != null ? Child(tcPr, W, "tcBorders") : null;
                    string[] sides = { "top", "bottom", "left", "right" };
                    for (int k = 0; k < 4; k++) b[k] = BorderWeight(tcB != null ? (Child(tcB, W, sides[k]) ?? Child(tcB, W, k == 2 ? "start" : k == 3 ? "end" : sides[k])) : null, -1);
                    cells.Add(continued ? "" : string.Join("<br />", paras));
                    al.Add(jc);
                    bs.Add(b);
                    for (int k = 1; k < span; k++) { cells.Add(""); al.Add(jc); bs.Add((int[])b.Clone()); }
                }
                rows.Add(cells); aligns.Add(al); borders.Add(bs);
                rowNo++;
            }
            if (rows.Count == 0) return;
            int C = rows.Max(r => r.Count), Rn = rows.Count;
            if (C == 0) return;
            foreach (List<string> r in rows) while (r.Count < C) r.Add("");
            // a table needs a header row in Markdown: a one-row table gets an empty body row
            if (Rn == 1) { rows.Add(Enumerable.Repeat("", C).ToList()); aligns.Add(new List<string>()); borders.Add(new List<int[]>()); Rn = 2; }
            int[] tb = new int[6];
            string[] tsides = { "top", "bottom", "left", "right", "insideH", "insideV" };
            for (int k = 0; k < 6; k++) tb[k] = BorderWeight(tblB != null ? Child(tblB, W, tsides[k]) : null, k < 4 ? 0 : 0);
            Func<int, int, int[]> cellB = (r, c) => r < borders.Count && c < borders[r].Count ? borders[r][c] : new[] { -1, -1, -1, -1 };
            int[] H = new int[Rn + 1], Vv = new int[C + 1];
            for (int i = 0; i <= Rn; i++)
            {
                List<int> votes = new List<int>();
                for (int c = 0; c < C; c++)
                {
                    int w = -1;
                    if (i < Rn) w = cellB(i, c)[0];
                    if (w < 0 && i > 0) w = cellB(i - 1, c)[1];
                    if (w < 0) w = i == 0 ? tb[0] : i == Rn ? tb[1] : tb[4];
                    votes.Add(w);
                }
                H[i] = Majority(votes);
            }
            for (int j = 0; j <= C; j++)
            {
                List<int> votes = new List<int>();
                for (int r = 0; r < Rn; r++)
                {
                    int w = -1;
                    if (j < C) w = cellB(r, j)[2];
                    if (w < 0 && j > 0) w = cellB(r, j - 1)[3];
                    if (w < 0) w = j == 0 ? tb[2] : j == C ? tb[3] : tb[5];
                    votes.Add(w);
                }
                Vv[j] = Majority(votes);
            }
            int rowsW = Rn > 2 ? Majority(Enumerable.Range(2, Rn - 2).Select(i => H[i]).ToList()) : (H[0] == 2 && H[Rn] == 2 ? 0 : H[1]);
            int colsW = C > 1 ? Majority(Enumerable.Range(1, C - 1).Select(j => Vv[j]).ToList()) : (Vv[0] == 0 ? 0 : 1);
            StringBuilder spec = new StringBuilder("<!-- rw-table top=" + H[0] + " header=" + H[1] + " bottom=" + H[Rn] + " rows=" + rowsW + " left=" + Vv[0] + " right=" + Vv[C] + " cols=" + colsW);
            bool plain = true;
            for (int i = 2; i < Rn; i++) if (H[i] != rowsW) { spec.Append(" h" + i + "=" + H[i]); plain = false; }
            for (int j = 1; j < C; j++) if (Vv[j] != colsW) { spec.Append(" v" + j + "=" + Vv[j]); plain = false; }
            spec.Append(" -->");
            bool grid = plain && H[0] == 1 && H[1] == 1 && H[Rn] == 1 && rowsW == 1 && Vv[0] == 1 && Vv[C] == 1 && colsW == 1;
            // column alignment: what most cells of the column have
            List<string> colAlign = new List<string>();
            for (int c = 0; c < C; c++)
            {
                List<string> v = new List<string>();
                for (int r = 0; r < aligns.Count; r++) if (c < aligns[r].Count) v.Add(aligns[r][c]);
                colAlign.Add(v.Count == 0 ? "" : v.GroupBy(x => x).OrderByDescending(g => g.Count()).First().Key);
            }
            StringBuilder md = new StringBuilder();
            if (!grid) md.Append(spec).Append("\n\n");
            md.Append("| " + string.Join(" | ", rows[0].Select(x => x.Length == 0 ? " " : x)) + " |\n");
            md.Append("| " + string.Join(" | ", colAlign.Select(a => a == "center" ? ":-:" : a == "right" ? "-:" : a == "justify" ? "-" : "-")) + " |");
            for (int r = 1; r < Rn; r++) md.Append("\n| " + string.Join(" | ", rows[r].Select(x => x.Length == 0 ? " " : x)) + " |");
            Emit(md.ToString());
        }
        static int Majority(List<int> v)
        {
            List<int> known = v.Where(x => x >= 0).ToList();
            if (known.Count == 0) return 0;
            return known.GroupBy(x => x).OrderByDescending(g => g.Count()).ThenByDescending(g => g.Key).First().Key;
        }
        static int BorderWeight(XmlNode b, int missing)
        {
            if (b == null) return missing;
            string val = Attr(b, W, "val");
            if (val == "nil" || val == "none") return 0;
            int sz; if (!int.TryParse(Attr(b, W, "sz"), out sz)) sz = 4;
            if (val == "double" || val == "thick") return 2;
            return sz > 8 ? 2 : 1;
        }

        // ---------------- Markdown text ----------------
        static readonly string[] Keys = { "link", "cmt", "b", "i", "s", "u", "sub", "sup", "color", "code" };
        static string Key(Seg s, int k)
        {
            switch (k)
            {
                case 0: return s.Link; case 1: return s.Cmt; case 2: return s.B ? "1" : ""; case 3: return s.I ? "1" : ""; case 4: return s.S ? "1" : "";
                case 5: return s.U ? "1" : ""; case 6: return s.Sub ? "1" : ""; case 7: return s.Sup ? "1" : ""; case 8: return s.Color; default: return s.Code ? "1" : "";
            }
        }
        string InlineMd(List<Seg> segs, bool cell)
        {
            // neighbours with the same formatting first become one piece
            List<Seg> merged = new List<Seg>();
            foreach (Seg s in segs)
            {
                Seg last = merged.LastOrDefault();
                if (last != null && !last.Raw && !s.Raw && Enumerable.Range(0, Keys.Length).All(k => Key(last, k) == Key(s, k))) { last.Text += s.Text; continue; }
                merged.Add(new Seg { Text = s.Text, Raw = s.Raw, B = s.B, I = s.I, U = s.U, S = s.S, Sub = s.Sub, Sup = s.Sup, Code = s.Code, Link = s.Link, Cmt = s.Cmt, Color = s.Color });
            }
            string md = Group(merged, 0);
            if (cell) md = md.Replace("\\\n", "<br />");
            return md;
        }
        string Group(List<Seg> segs, int k)
        {
            if (k == Keys.Length) return string.Concat(segs.Select(s => s.Raw ? s.Text : Esc(s.Text)));
            StringBuilder sb = new StringBuilder();
            int i = 0;
            while (i < segs.Count)
            {
                string v = Key(segs[i], k);
                int j = i + 1;
                while (j < segs.Count && Key(segs[j], k) == v) j++;
                List<Seg> part = segs.GetRange(i, j - i);
                sb.Append(v.Length == 0 ? Group(part, k + 1) : Wrap(k, v, part));
                i = j;
            }
            return sb.ToString();
        }
        string Wrap(int k, string v, List<Seg> part)
        {
            if (Keys[k] == "code")
            {
                string t = string.Concat(part.Select(s => s.Text));
                string tick = t.Contains("`") ? "``" : "`";
                return tick + (t.StartsWith("`") || t.EndsWith("`") ? " " + t + " " : t) + tick;
            }
            string inner = Group(part, k + 1);
            switch (Keys[k])
            {
                case "link": return "[" + inner + "](" + Uri.EscapeUriString(v).Replace("(", "%28").Replace(")", "%29") + ")";
                case "cmt":
                    {
                        string s = inner;
                        foreach (string id in v.Split(',').Reverse())
                        {
                            string title;
                            if (commentTitles.TryGetValue(id, out title)) s = "<mark title=\"" + AttrEsc(title) + "\">" + s + "</mark>";
                        }
                        return s;
                    }
                case "b": return Emph(inner, "**");
                case "i": return Emph(inner, "*");
                case "s": return Emph(inner, "~~");
                case "u": return "<u>" + inner + "</u>";
                case "sub": return "<sub>" + inner + "</sub>";
                case "sup": return "<sup>" + inner + "</sup>";
                case "color": return "<span style=\"color:#" + v + "\">" + inner + "</span>";
            }
            return inner;
        }
        static string Emph(string inner, string mark)
        {
            string core = inner.Trim();
            if (core.Length == 0) return inner;
            int lead = inner.Length - inner.TrimStart().Length, trail = inner.Length - inner.TrimEnd().Length;
            return inner.Substring(0, lead) + mark + core + mark + inner.Substring(inner.Length - trail);
        }
        static string AttrEsc(string s) { return s.Replace("&", "&amp;").Replace("\"", "&quot;").Replace("<", "&lt;").Replace(">", "&gt;").Replace("\r", "").Replace("\n", "&#10;"); }
        static string Esc(string t)
        {
            StringBuilder s = new StringBuilder();
            for (int i = 0; i < t.Length; i++)
            {
                char c = t[i];
                switch (c)
                {
                    case '\\': case '*': case '_': case '`': case '[': case ']': case '<': case '>': case '|': case '$': case '~':
                        s.Append('\\').Append(c); break;
                    case '&':
                        s.Append(Regex.IsMatch(t.Substring(i), @"^&(#\d+|#x[0-9a-fA-F]+|[A-Za-z][A-Za-z0-9]*);") ? "&amp;" : "&"); break;
                    case '\t': s.Append(' '); break;
                    case '\u00A0': s.Append('\u00A0'); break;
                    default: s.Append(c); break;
                }
            }
            return s.ToString();
        }
        // what would start a list, a heading or a quote at the start of a paragraph is kept as text
        static string BlockStart(string md)
        {
            md = md.TrimStart();
            Match m = Regex.Match(md, @"^(\d{1,9})([.)])(\s|$)");
            if (m.Success) return m.Groups[1].Value + "\\" + md.Substring(m.Groups[1].Length);
            if (Regex.IsMatch(md, @"^[-+](\s|$)") || Regex.IsMatch(md, @"^#") || Regex.IsMatch(md, @"^=+\s*$")) return "\\" + md;
            if (Regex.IsMatch(md, @"^(-\s*){3,}$")) return "\\" + md;
            return md;
        }

        // ---------------- XML helpers ----------------
        static XmlNode Child(XmlNode n, string ns, string name)
        {
            if (n == null) return null;
            foreach (XmlNode c in n.ChildNodes) if (c.NodeType == XmlNodeType.Element && c.LocalName == name && c.NamespaceURI == ns) return c;
            return null;
        }
        static IEnumerable<XmlNode> Elements(XmlNode n, params string[] names)
        {
            foreach (XmlNode c in n.ChildNodes)
            {
                if (c.NodeType != XmlNodeType.Element || c.NamespaceURI != W) continue;
                if (names.Contains(c.LocalName)) yield return c;
                else if (c.LocalName == "sdt") { XmlNode content = Child(c, W, "sdtContent"); if (content != null) foreach (XmlNode x in Elements(content, names)) yield return x; }
                else if (c.LocalName == "customXml" || c.LocalName == "ins" || c.LocalName == "moveTo") foreach (XmlNode x in Elements(c, names)) yield return x;
            }
        }
        static XmlNode Find(XmlNode n, string ns, string name)
        {
            foreach (XmlNode c in n.ChildNodes)
            {
                if (c.NodeType != XmlNodeType.Element) continue;
                if (c.LocalName == name && c.NamespaceURI == ns) return c;
                XmlNode f = Find(c, ns, name);
                if (f != null) return f;
            }
            return null;
        }
        static string Attr(XmlNode n, string ns, string name)
        {
            if (n == null || n.Attributes == null) return "";
            XmlAttribute a = ns.Length == 0 ? n.Attributes[name] : n.Attributes[name, ns];
            return a != null ? a.Value : "";
        }
        static string PlainText(XmlNode p)
        {
            StringBuilder s = new StringBuilder();
            Plain(p, s);
            return s.ToString();
        }
        static bool Plain(XmlNode n, StringBuilder s, XmlNode stop = null)
        {
            foreach (XmlNode c in n.ChildNodes)
            {
                if (c == stop) return true;
                if (c.NodeType != XmlNodeType.Element) continue;
                if (c.NamespaceURI == W && (c.LocalName == "del" || c.LocalName == "moveFrom" || c.LocalName == "instrText" || c.LocalName == "delText")) continue;
                if (c.NamespaceURI == W && c.LocalName == "t") s.Append(c.InnerText);
                else if (c.NamespaceURI == W && (c.LocalName == "tab")) s.Append(' ');
                else if (Plain(c, s, stop)) return true;
            }
            return false;
        }
    }
}
