// ESI (Editor Supporting Information) - Word (.docx) export (decision D25, Jenny 2026-11-15: "导出 word 格式 ... 导出 pdf").
// The editor page sends the document as plain data (blocks and text runs, see web/src/main.js exportModel); this
// writes a normal Word document from it: styles (Title, Heading 1-3, Caption, ...), lists, tables with their lines,
// pictures at their sizes (vector EMF where the program has one), Mnova / ChemDraw figures as embedded objects that
// open in Mnova / ChemDraw on double-click in Word, structures laid over spectra as floating objects, captions with
// SEQ fields, table of contents fields, page breaks, page numbers, page orientation. C# 5.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Text;
using System.Xml;
using System.Text.RegularExpressions;
using System.Threading.Tasks;

namespace ResearchWorkspace
{
    public class DocxWriter
    {
        // page: A4, 2.54 cm margins (twips); EMU = English metric units (914400 per inch, 635 per twip)
        // the page: the project's page setup (D26; A4 with 2.54 cm margins unless chosen otherwise), in twips
        readonly PageSetup page;
        const long EmuPerTwip = 635;

        readonly RwProject project;
        readonly Dictionary<string, object> model;
        readonly bool embedObjects;
        readonly bool landscape;
        readonly StringBuilder body = new StringBuilder();
        readonly List<string> rels = new List<string>();
        readonly Dictionary<string, byte[]> media = new Dictionary<string, byte[]>();   // part name -> bytes
        readonly List<string> numbering = new List<string>();
        int relId = 10, picId = 1, oleId = 1, numId = 2, shapeId = 1025;
        bool shapeTypeWritten;
        public int Pictures, Objects, Equations, CommentsWritten;
        // for bringing the file back (D26): the export's identity, and each equation's skeleton next to its TeX
        public string ExportId = "";
        internal bool RequireReadableStorage;
        public int TopLevel { get { return topLevel; } }
        public readonly List<Dictionary<string, object>> EquationsWritten = new List<Dictionary<string, object>>();
        readonly List<string> commentXml = new List<string>();
        // Word's reply threads (ESI 0.2, handover 10.3): every reply is a comment of its own, tied to the one it answers in
        // commentsExtended.xml through the w14:paraId of their paragraphs
        readonly List<string> commentExXml = new List<string>();
        readonly Dictionary<int, List<int>> commentReplies = new Dictionary<int, List<int>>();
        int commentId, bookmarkId, paraIdSeq;
        // footnotes (ESI 0.2): [^label] in the Markdown -> Word footnotes, numbered by Word; the label of each Word footnote
        // in order is kept with the export (FootnoteLabels) so that bringing the file back gives the same labels
        readonly List<string> footnoteXml = new List<string>();
        readonly List<string> endnoteXml = new List<string>();
        readonly List<string> footnoteRels = new List<string>(), endnoteRels = new List<string>();
        internal const string EndnotePrefix = "esi-endnote-";
        internal static bool IsEndnoteLabel(string label)
        {
            return Regex.IsMatch(label, "^(?:" + EndnotePrefix + "[1-9][0-9]*|esi-word-endnote-[a-f0-9]{64}-[1-9][0-9]*(?:-ref-[a-f0-9]{64})?(?:-site-[a-f0-9]{64})?(?:-slot-[a-f0-9]{64})?(?:-accepted-[a-f0-9]{32})?)$");
        }
        public readonly List<string> FootnoteLabels = new List<string>();
        // the structures and spectra embedded as objects, with their picture then (ESI 0.2: kept with the export, so that bringing
        // the file back can tell a figure changed here since the export from one only changed in Word)
        public readonly Dictionary<string, string> ObjectsWritten = new Dictionary<string, string>();
        internal readonly Dictionary<string, string> PictureHashes = new Dictionary<string, string>();
        internal readonly Dictionary<string, string> PictureSourceHashes = new Dictionary<string, string>();
        internal readonly Dictionary<string, string> ManagedPictureHashes = new Dictionary<string, string>();
        internal readonly Dictionary<string, string> ManagedPictureSourceHashes = new Dictionary<string, string>();
        sealed class PreparedPicture { public byte[] Png; public string SourceHash; }
        readonly Dictionary<string, PreparedPicture> convertedPictures = new Dictionary<string, PreparedPicture>(StringComparer.OrdinalIgnoreCase);
        internal readonly Dictionary<string, Dictionary<string, object>> PictureAliases = new Dictionary<string, Dictionary<string, object>>();
        readonly Dictionary<string, int> pictureOccurrences = new Dictionary<string, int>();
        public readonly List<string> Problems = new List<string>();

        readonly bool chinese;                                  // the document's own language, for "目录" / "Contents"
        int topLevel = 9;                                       // the smallest heading level used (becomes Heading 1)
        readonly List<string> seqs = new List<string>();        // caption kinds (SEQ names) in document order

        public DocxWriter(RwProject project, Dictionary<string, object> model, bool embedObjects, PageSetup pageSnapshot = null)
        {
            this.project = project;
            this.model = model;
            this.embedObjects = embedObjects;
            page = (pageSnapshot ?? project.Page ?? new PageSetup()).Clone();
            landscape = page.Landscape;
            int cjk = 0, latin = 0;
            foreach (Dictionary<string, object> b in Blocks(model, "blocks")) Survey(b, ref cjk, ref latin);
            chinese = cjk * 3 > latin;
            if (topLevel > 6) topLevel = 1;
        }

        internal Dictionary<string, object> SnapshotManifest(string target)
        {
            var manifest = new Dictionary<string, object>
            {
                { "exportId", ExportId }, { "time", DateTime.Now.ToString("yyyy-MM-ddTHH:mm:ss", CultureInfo.InvariantCulture) },
                { "file", target }, { "project", project.Name }, { "headingTop", TopLevel }, { "equations", EquationsWritten.ToArray() }
            };
            if (FootnoteLabels.Count > 0) manifest["footnotes"] = FootnoteLabels.ToArray();
            if (ObjectsWritten.Count > 0) manifest["nativeObjects"] = ObjectsWritten;
            if (PictureHashes.Count > 0) manifest["pictureHashes"] = PictureHashes;
            if (PictureSourceHashes.Count > 0) manifest["pictureSourceHashes"] = PictureSourceHashes;
            if (ManagedPictureHashes.Count > 0) manifest["managedPictureHashes"] = ManagedPictureHashes;
            if (ManagedPictureSourceHashes.Count > 0) manifest["managedPictureSourceHashes"] = ManagedPictureSourceHashes;
            if (PictureAliases.Count > 0) manifest["pictureAliases"] = PictureAliases;
            return manifest;
        }

        void Survey(Dictionary<string, object> b, ref int cjk, ref int latin)
        {
            if (Json.Str(b, "t") == "h") topLevel = Math.Min(topLevel, Math.Max(1, Json.Int(b, "level")));
            if (Json.Str(b, "t") == "caption")
            {
                string seq = Json.Str(b, "seq");
                if (seq.Length > 0 && Json.Str(b, "special") != "True" && !seqs.Contains(seq)) seqs.Add(seq);
            }
            foreach (string key in new[] { "runs", "before", "after" })
                foreach (Dictionary<string, object> r in Json.List(b, key))
                    foreach (char c in Json.Str(r, "text"))
                    {
                        if (c >= '一' && c <= '鿿') cjk++;
                        else if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')) latin++;
                    }
            foreach (Dictionary<string, object> c in Blocks(b, "blocks")) Survey(c, ref cjk, ref latin);
            foreach (Dictionary<string, object> item in Json.List(b, "items"))
                foreach (Dictionary<string, object> c in Blocks(item, "blocks")) Survey(c, ref cjk, ref latin);
        }

        long TextWidthEmu { get { return (long)page.TextWTw * EmuPerTwip; } }
        long TextHeightEmu { get { return (long)page.TextHTw * EmuPerTwip; } }

        // ---------------- writing the package ----------------
        public void Write(string path)
        {
            body.Length = 0; rels.Clear(); media.Clear(); numbering.Clear();
            relId = 10; picId = 1; oleId = 1; numId = 2; shapeId = 1025; shapeTypeWritten = false; Pictures = 0; Objects = 0; Problems.Clear();
            Equations = 0; CommentsWritten = 0; EquationsWritten.Clear(); commentXml.Clear(); commentExXml.Clear(); commentReplies.Clear(); commentId = 0; bookmarkId = 0; paraIdSeq = 0;
            footnoteXml.Clear(); endnoteXml.Clear(); footnoteRels.Clear(); endnoteRels.Clear(); FootnoteLabels.Clear(); ObjectsWritten.Clear();
            PictureHashes.Clear(); PictureSourceHashes.Clear();
            ManagedPictureHashes.Clear(); ManagedPictureSourceHashes.Clear();
            PictureAliases.Clear(); pictureOccurrences.Clear();
            List<Dictionary<string, object>> blocks = Json.List(model, "blocks");
            // empty lines at the very end are not kept
            int last = blocks.Count;
            while (last > 0 && Json.Str(blocks[last - 1], "t") == "p" && Json.List(blocks[last - 1], "runs").Count == 0) last--;
            for (int i = 0; i < last; i++)
            {
                // an empty line at the top of a new page is never meant
                if (i > 0 && Json.Str(blocks[i - 1], "t") == "pagebreak" && Json.Str(blocks[i], "t") == "p" && Json.List(blocks[i], "runs").Count == 0) continue;
                Block(blocks[i], 0);
                // after a table a little space (6 pt), which also keeps two tables apart (Word would join them), unless
                // its caption follows
                bool captionBelow = i + 1 < last && Json.Str(blocks[i + 1], "t") == "caption" && Json.Str(blocks[i + 1], "side") == "below";
                if (Json.Str(blocks[i], "t") == "table" && !captionBelow)
                    body.Append("<w:p><w:pPr><w:spacing w:before=\"0\" w:after=\"0\" w:line=\"120\" w:lineRule=\"exact\"/></w:pPr></w:p>");
            }
            string doc = DocumentXml();
            string tmp = path + ".rwtmp";
            if (File.Exists(tmp)) File.Delete(tmp);
            using (FileStream fs = new FileStream(tmp, FileMode.CreateNew))
            using (ZipArchive zip = new ZipArchive(fs, ZipArchiveMode.Create))
            {
                Add(zip, "[Content_Types].xml", ContentTypes());
                Add(zip, "_rels/.rels", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">" +
                    "<Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"word/document.xml\"/>" +
                    "<Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties\" Target=\"docProps/core.xml\"/>" +
                    "<Relationship Id=\"rId3\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties\" Target=\"docProps/app.xml\"/>" +
                    "<Relationship Id=\"rId4\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties\" Target=\"docProps/custom.xml\"/></Relationships>");
                Add(zip, "docProps/custom.xml", CustomXml());
                if (commentXml.Count > 0)
                    Add(zip, "word/comments.xml", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:comments " + NS + " " + W14NS + " mc:Ignorable=\"w14\">" + string.Join("", commentXml) + "</w:comments>");
                WriteNotes(zip, "footnote", footnoteXml, footnoteRels);
                WriteNotes(zip, "endnote", endnoteXml, endnoteRels);
                if (commentExXml.Count > 0)
                    Add(zip, "word/commentsExtended.xml", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w15:commentsEx xmlns:w15=\"http://schemas.microsoft.com/office/word/2012/wordml\" " +
                        "xmlns:mc=\"http://schemas.openxmlformats.org/markup-compatibility/2006\" mc:Ignorable=\"w15\">" + string.Join("", commentExXml) + "</w15:commentsEx>");
                Add(zip, "word/document.xml", doc);
                Add(zip, "word/_rels/document.xml.rels", DocumentRels());
                Add(zip, "word/styles.xml", StylesXml());
                Add(zip, "word/numbering.xml", NumberingXml());
                Add(zip, "word/settings.xml", SettingsXml());
                if (page.PageNumbers != "none") Add(zip, "word/footer1.xml", FooterXml(page.PageNumbers));
                if (page.Header.Length > 0) Add(zip, "word/header1.xml", HeaderXml(page.Header));
                Add(zip, "docProps/core.xml", CoreXml());
                Add(zip, "docProps/app.xml", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Properties xmlns=\"http://schemas.openxmlformats.org/officeDocument/2006/extended-properties\"><Application>" + X(Program.FullName) + "</Application></Properties>");
                foreach (KeyValuePair<string, byte[]> kv in media)
                {
                    ZipArchiveEntry e = zip.CreateEntry(kv.Key, CompressionLevel.Optimal);
                    using (Stream s = e.Open()) s.Write(kv.Value, 0, kv.Value.Length);
                }
            }
            if (File.Exists(path)) File.Delete(path);
            File.Move(tmp, path);
        }

        static void WriteNotes(ZipArchive zip, string kind, List<string> notes, List<string> links)
        {
            if (notes.Count == 0) return;
            string root = kind + "s";
            StringBuilder xml = new StringBuilder("<w:" + root + " " + NS + ">");
            foreach (string separator in new[] { "separator", "continuationSeparator" })
            {
                string id = separator == "separator" ? "-1" : "0";
                xml.Append("<w:" + kind + " w:type=\"" + separator + "\" w:id=\"" + id + "\"><w:p><w:r><w:" + separator + "/></w:r></w:p></w:" + kind + ">");
            }
            Add(zip, "word/" + root + ".xml", xml + string.Join("", notes) + "</w:" + root + ">");
            if (links.Count > 0) Add(zip, "word/_rels/" + root + ".xml.rels",
                "<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">" + string.Join("", links) + "</Relationships>");
        }

        static void Add(ZipArchive zip, string name, string xml)
        {
            ZipArchiveEntry e = zip.CreateEntry(name, CompressionLevel.Optimal);
            using (Stream s = e.Open())
            {
                byte[] b = new UTF8Encoding(false).GetBytes(xml);
                s.Write(b, 0, b.Length);
            }
        }

        const string NS = "xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\" " +
            "xmlns:wp=\"http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing\" xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" " +
            "xmlns:pic=\"http://schemas.openxmlformats.org/drawingml/2006/picture\" xmlns:v=\"urn:schemas-microsoft-com:vml\" xmlns:o=\"urn:schemas-microsoft-com:office:office\" " +
            "xmlns:w10=\"urn:schemas-microsoft-com:office:word\" xmlns:m=\"" + MathNs + "\"";
        const string MathNs = "http://schemas.openxmlformats.org/officeDocument/2006/math", WordNs = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

        // A formula's Word equation (OMML) made by the page (D26): used only if it is well-formed and holds nothing but
        // equation (m:) and run (w:) elements; otherwise the formula is written as text, as before.
        static string Omml(string xml)
        {
            if (string.IsNullOrEmpty(xml) || xml.Length > 400000) return null;
            try
            {
                XmlReaderSettings rs = new XmlReaderSettings();
                rs.DtdProcessing = DtdProcessing.Prohibit;
                rs.XmlResolver = null;
                using (XmlReader r = XmlReader.Create(new StringReader("<m:oMath xmlns:m=\"" + MathNs + "\" xmlns:w=\"" + WordNs + "\">" + xml + "</m:oMath>"), rs))
                {
                    while (r.Read())
                        if (r.NodeType == XmlNodeType.Element && r.NamespaceURI != MathNs && r.NamespaceURI != WordNs) return null;
                }
                return xml;
            }
            catch (XmlException) { return null; }
        }

        string DocumentXml()
        {
            int w = page.PageWTw, h = page.PageHTw;
            return "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:document " + NS + "><w:body>" + body +
                "<w:sectPr>" + (page.Header.Length > 0 ? "<w:headerReference w:type=\"default\" r:id=\"rIdHeader\"/>" : "") +
                (page.PageNumbers != "none" ? "<w:footerReference w:type=\"default\" r:id=\"rIdFooter\"/>" : "") + "<w:pgSz w:w=\"" + w + "\" w:h=\"" + h + "\"" + (landscape ? " w:orient=\"landscape\"" : "") + "/>" +
                "<w:pgMar w:top=\"" + page.TopTw + "\" w:right=\"" + page.RightTw + "\" w:bottom=\"" + page.BottomTw + "\" w:left=\"" + page.LeftTw + "\" w:header=\"" + Math.Min(720, page.TopTw / 2) + "\" w:footer=\"" + Math.Min(567, page.BottomTw / 2) + "\" w:gutter=\"0\"/>" +
                "<w:cols w:space=\"425\"/></w:sectPr></w:body></w:document>";
        }

        string ContentTypes()
        {
            return "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\">" +
                "<Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/>" +
                "<Default Extension=\"png\" ContentType=\"image/png\"/><Default Extension=\"jpg\" ContentType=\"image/jpeg\"/><Default Extension=\"jpeg\" ContentType=\"image/jpeg\"/>" +
                "<Default Extension=\"gif\" ContentType=\"image/gif\"/><Default Extension=\"bmp\" ContentType=\"image/bmp\"/><Default Extension=\"emf\" ContentType=\"image/x-emf\"/>" +
                "<Default Extension=\"bin\" ContentType=\"application/vnd.openxmlformats-officedocument.oleObject\"/>" +
                "<Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/>" +
                "<Override PartName=\"/word/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml\"/>" +
                "<Override PartName=\"/word/numbering.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml\"/>" +
                "<Override PartName=\"/word/settings.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml\"/>" +
                (page.PageNumbers != "none" ? "<Override PartName=\"/word/footer1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml\"/>" : "") +
                (page.Header.Length > 0 ? "<Override PartName=\"/word/header1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml\"/>" : "") +
                "<Override PartName=\"/docProps/core.xml\" ContentType=\"application/vnd.openxmlformats-package.core-properties+xml\"/>" +
                "<Override PartName=\"/docProps/app.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.extended-properties+xml\"/>" +
                "<Override PartName=\"/docProps/custom.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.custom-properties+xml\"/>" +
                (commentXml.Count > 0 ? "<Override PartName=\"/word/comments.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml\"/>" : "") +
                (endnoteXml.Count > 0 ? "<Override PartName=\"/word/endnotes.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.endnotes+xml\"/>" : "") +
                (footnoteXml.Count > 0 ? "<Override PartName=\"/word/footnotes.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml\"/>" : "") +
                (commentExXml.Count > 0 ? "<Override PartName=\"/word/commentsExtended.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.commentsExtended+xml\"/>" : "") + "</Types>";
        }

        string DocumentRels()
        {
            StringBuilder sb = new StringBuilder("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">");
            sb.Append("<Relationship Id=\"rIdStyles\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles\" Target=\"styles.xml\"/>");
            sb.Append("<Relationship Id=\"rIdNumbering\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering\" Target=\"numbering.xml\"/>");
            sb.Append("<Relationship Id=\"rIdSettings\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings\" Target=\"settings.xml\"/>");
            if (page.PageNumbers != "none") sb.Append("<Relationship Id=\"rIdFooter\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer\" Target=\"footer1.xml\"/>");
            if (page.Header.Length > 0) sb.Append("<Relationship Id=\"rIdHeader\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/header\" Target=\"header1.xml\"/>");
            if (commentXml.Count > 0) sb.Append("<Relationship Id=\"rIdComments\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments\" Target=\"comments.xml\"/>");
            if (endnoteXml.Count > 0) sb.Append("<Relationship Id=\"rIdEndnotes\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/endnotes\" Target=\"endnotes.xml\"/>");
            if (footnoteXml.Count > 0) sb.Append("<Relationship Id=\"rIdFootnotes\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes\" Target=\"footnotes.xml\"/>");
            if (commentExXml.Count > 0) sb.Append("<Relationship Id=\"rIdCommentsEx\" Type=\"http://schemas.microsoft.com/office/2011/relationships/commentsExtended\" Target=\"commentsExtended.xml\"/>");
            foreach (string r in rels) sb.Append(r);
            sb.Append("</Relationships>");
            return sb.ToString();
        }

        // which export of which project this is, so that the edited file can come back (D26); Word keeps these
        string CustomXml()
        {
            const string F = "{D5CDD505-2E9C-101B-9397-08002B2CF9AE}";
            return "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Properties xmlns=\"http://schemas.openxmlformats.org/officeDocument/2006/custom-properties\" " +
                "xmlns:vt=\"http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes\">" +
                "<property fmtid=\"" + F + "\" pid=\"2\" name=\"rwExportId\"><vt:lpwstr>" + X(ExportId) + "</vt:lpwstr></property>" +
                "<property fmtid=\"" + F + "\" pid=\"3\" name=\"rwProject\"><vt:lpwstr>" + X(project.Name) + "</vt:lpwstr></property>" +
                "<property fmtid=\"" + F + "\" pid=\"5\" name=\"esiNoteBookmarks\"><vt:lpwstr>1</vt:lpwstr></property>" +
                "<property fmtid=\"" + F + "\" pid=\"4\" name=\"rwHeadingTop\"><vt:lpwstr>" + topLevel + "</vt:lpwstr></property></Properties>";
        }

        string CoreXml()
        {
            string now = DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ssZ", CultureInfo.InvariantCulture);
            return "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><cp:coreProperties xmlns:cp=\"http://schemas.openxmlformats.org/package/2006/metadata/core-properties\" " +
                "xmlns:dc=\"http://purl.org/dc/elements/1.1/\" xmlns:dcterms=\"http://purl.org/dc/terms/\" xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\">" +
                "<dc:title>" + X(project.Title) + "</dc:title><dc:creator>" + X(Program.FullName) + "</dc:creator>" +
                "<dcterms:created xsi:type=\"dcterms:W3CDTF\">" + now + "</dcterms:created><dcterms:modified xsi:type=\"dcterms:W3CDTF\">" + now + "</dcterms:modified></cp:coreProperties>";
        }

        // The fields (table of contents, caption numbers) are brought up to date by Word: by this program when Word is
        // installed (WordExport), otherwise Word asks when the document is opened.
        const string UpdateFieldsOnOpen = "<w:updateFields w:val=\"true\"/>";
        public bool AskWordToUpdateFields = true;

        internal static void CopyForWordUpdate(string source, string destination)
        {
            File.Copy(source, destination);
            using (var file = File.Open(destination, FileMode.Open, FileAccess.ReadWrite))
            using (var zip = new ZipArchive(file, ZipArchiveMode.Update))
            {
                const string name = "word/settings.xml";
                ZipArchiveEntry entry = zip.GetEntry(name);
                string settings;
                using (var reader = new StreamReader(entry.Open(), Encoding.UTF8)) settings = reader.ReadToEnd();
                entry.Delete();
                Add(zip, name, settings.Replace(UpdateFieldsOnOpen, ""));
            }
        }
        string SettingsXml()
        {
            // in the order Word's schema wants: ... defaultTabStop, characterSpacingControl, updateFields, footnotePr, compat
            return "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:settings " + NS + ">" +
                "<w:view w:val=\"print\"/><w:defaultTabStop w:val=\"420\"/><w:characterSpacingControl w:val=\"compressPunctuation\"/>" +
                (AskWordToUpdateFields ? UpdateFieldsOnOpen : "") +
                (footnoteXml.Count > 0 ? "<w:footnotePr><w:footnote w:id=\"-1\"/><w:footnote w:id=\"0\"/></w:footnotePr>" : "") +
                (endnoteXml.Count > 0 ? "<w:endnotePr><w:endnote w:id=\"-1\"/><w:endnote w:id=\"0\"/></w:endnotePr>" : "") +
                "<w:compat><w:compatSetting w:name=\"compatibilityMode\" w:uri=\"http://schemas.microsoft.com/office/word\" w:val=\"15\"/></w:compat></w:settings>";
        }

        // the page number at the bottom of every page: 1, 2, 3 - or S1, S2, S3 for Supporting Information (ESI 0.2)
        static string FooterXml(string prefix)
        {
            return "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:ftr " + NS + "><w:p><w:pPr><w:pStyle w:val=\"Footer\"/><w:jc w:val=\"center\"/></w:pPr>" +
                (string.IsNullOrEmpty(prefix) ? "" : "<w:r><w:t xml:space=\"preserve\">" + X(prefix) + "</w:t></w:r>") +
                "<w:r><w:fldChar w:fldCharType=\"begin\"/></w:r><w:r><w:instrText xml:space=\"preserve\"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType=\"separate\"/></w:r>" +
                "<w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType=\"end\"/></w:r></w:p></w:ftr>";
        }

        // a line of text at the top right of every page, for example "Supporting Information" (ESI 0.2)
        static string HeaderXml(string text)
        {
            return "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:hdr " + NS + "><w:p><w:pPr><w:pStyle w:val=\"Header\"/><w:jc w:val=\"right\"/></w:pPr>" +
                "<w:r><w:t xml:space=\"preserve\">" + X(text) + "</w:t></w:r></w:p></w:hdr>";
        }

        // ---- text styles (D27): the page sends the document's styles (styles.js); Word's styles get the same values
        class TextStyle
        {
            public string Zh = "", En = "", Color = "", Align = "";
            public double Size = 12, Before = 0, After = 6, Line = 1.25;
            public bool B, I, U;
            public TextStyle With(double size, bool b, bool i, double before, double after, string align)
            { TextStyle t = (TextStyle)MemberwiseClone(); t.Size = size; t.B = b; t.I = i; t.Before = before; t.After = after; t.Align = align; return t; }
        }
        static readonly Dictionary<string, TextStyle> BuiltinStyles = new Dictionary<string, TextStyle>
        {
            { "normal", new TextStyle() },
            { "title", new TextStyle().With(18, true, false, 12, 18, "center") },
            { "h1", new TextStyle().With(16, true, false, 18, 6, "") },
            { "h2", new TextStyle().With(14, true, false, 14, 6, "") },
            { "h3", new TextStyle().With(12, true, false, 12, 6, "") },
            { "h4", new TextStyle().With(12, true, true, 10, 6, "") },
            { "h5", new TextStyle().With(12, false, true, 10, 6, "") },
            { "h6", new TextStyle().With(12, false, true, 10, 6, "") },
            { "caption", new TextStyle().With(10.5, false, false, 3, 12, "") },
        };
        TextStyle StyleOf(string key)
        {
            TextStyle def = BuiltinStyles[key], t = (TextStyle)def.With(def.Size, def.B, def.I, def.Before, def.After, def.Align);
            object so, ko;
            Dictionary<string, object> all = model != null && model.TryGetValue("styles", out so) ? so as Dictionary<string, object> : null;
            Dictionary<string, object> d = all != null && all.TryGetValue(key, out ko) ? ko as Dictionary<string, object> : null;
            if (d == null) return t;
            Func<string, double, double, double, double> num = delegate(string k, double dv, double lo, double hi)
            {
                double v; return double.TryParse(Json.Str(d, k), NumberStyles.Float, CultureInfo.InvariantCulture, out v) ? Math.Max(lo, Math.Min(hi, v)) : dv;
            };
            Func<string, bool, bool> flag = delegate(string k, bool dv) { string v = Json.Str(d, k); return v == "" ? dv : v != "0" && v != "False" && v != "false"; };
            t.Zh = Json.Str(d, "zh").Trim(); t.En = Json.Str(d, "en").Trim();
            string c = Json.Str(d, "color").TrimStart('#').ToUpperInvariant();
            t.Color = Regex.IsMatch(c, "^[0-9A-F]{6}$") ? c : "";
            string a = Json.Str(d, "align");
            t.Align = a == "left" || a == "center" || a == "right" || a == "justify" ? a : "";
            t.Size = num("size", def.Size, 5, 96); t.Before = num("before", def.Before, 0, 144); t.After = num("after", def.After, 0, 144); t.Line = num("line", def.Line, 0.8, 4);
            t.B = flag("b", def.B); t.I = flag("i", def.I); t.U = flag("u", def.U);
            return t;
        }
        static string Twips(double pt) { return ((int)Math.Round(pt * 20)).ToString(CultureInfo.InvariantCulture); }
        static string HalfPoints(double pt) { return ((int)Math.Round(pt * 2)).ToString(CultureInfo.InvariantCulture); }
        static string FontsXml(TextStyle t)
        {
            if (t.En.Length == 0 && t.Zh.Length == 0) return "";
            string f = "<w:rFonts";
            if (t.En.Length > 0) f += " w:ascii=\"" + X(t.En) + "\" w:hAnsi=\"" + X(t.En) + "\" w:cs=\"" + X(t.En) + "\"";
            if (t.Zh.Length > 0) f += " w:eastAsia=\"" + X(t.Zh) + "\"";
            return f + "/>";
        }
        // run properties of a style (rFonts, b, i, color, sz, u - in the schema's order); what the normal text has and this
        // style has not is switched off (headings do not take the text's colour or bold in the editor either)
        static string StyleRPr(TextStyle t, bool size, TextStyle normal)
        {
            bool b = normal != null && normal.B && !t.B, i = normal != null && normal.I && !t.I, u = normal != null && normal.U && !t.U;
            bool c = normal != null && normal.Color.Length > 0 && t.Color.Length == 0;
            string r = FontsXml(t) + (t.B ? "<w:b/><w:bCs/>" : b ? "<w:b w:val=\"0\"/><w:bCs w:val=\"0\"/>" : "") + (t.I ? "<w:i/><w:iCs/>" : i ? "<w:i w:val=\"0\"/><w:iCs w:val=\"0\"/>" : "") +
                (t.Color.Length > 0 ? "<w:color w:val=\"" + t.Color + "\"/>" : c ? "<w:color w:val=\"auto\"/>" : "") +
                (size ? "<w:sz w:val=\"" + HalfPoints(t.Size) + "\"/><w:szCs w:val=\"" + HalfPoints(t.Size) + "\"/>" : "") + (t.U ? "<w:u w:val=\"single\"/>" : u ? "<w:u w:val=\"none\"/>" : "");
            return r.Length > 0 ? "<w:rPr>" + r + "</w:rPr>" : "";
        }
        static string StyleJc(TextStyle t) { return t.Align.Length == 0 ? "" : "<w:jc w:val=\"" + (t.Align == "justify" ? "both" : t.Align) + "\"/>"; }

        string StylesXml()
        {
            TextStyle normal = StyleOf("normal");
            // the defaults: the normal text's fonts (Times New Roman / 宋体 unless chosen), size and spacing
            TextStyle defFont = new TextStyle { En = normal.En.Length > 0 ? normal.En : "Times New Roman", Zh = normal.Zh.Length > 0 ? normal.Zh : "宋体" };
            string font = "<w:rFonts w:ascii=\"" + X(defFont.En) + "\" w:eastAsia=\"" + X(defFont.Zh) + "\" w:hAnsi=\"" + X(defFont.En) + "\" w:cs=\"" + X(defFont.En) + "\"/>";
            StringBuilder s = new StringBuilder("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:styles " + NS + ">");
            s.Append("<w:docDefaults><w:rPrDefault><w:rPr>" + font + "<w:sz w:val=\"" + HalfPoints(normal.Size) + "\"/><w:szCs w:val=\"" + HalfPoints(normal.Size) + "\"/><w:lang w:val=\"en-US\" w:eastAsia=\"zh-CN\"/></w:rPr></w:rPrDefault>" +
                "<w:pPrDefault><w:pPr><w:spacing w:before=\"" + Twips(normal.Before) + "\" w:after=\"" + Twips(normal.After) + "\" w:line=\"" + ((int)Math.Round(normal.Line * 240)).ToString(CultureInfo.InvariantCulture) + "\" w:lineRule=\"auto\"/></w:pPr></w:pPrDefault></w:docDefaults>");
            string normalPPr = StyleJc(normal);
            TextStyle normalLook = (TextStyle)normal.With(normal.Size, normal.B, normal.I, normal.Before, normal.After, normal.Align); normalLook.En = ""; normalLook.Zh = "";
            s.Append("<w:style w:type=\"paragraph\" w:default=\"1\" w:styleId=\"Normal\"><w:name w:val=\"Normal\"/><w:qFormat/>" + (normalPPr.Length > 0 ? "<w:pPr>" + normalPPr + "</w:pPr>" : "") + StyleRPr(normalLook, false, null) + "</w:style>");
            s.Append("<w:style w:type=\"character\" w:default=\"1\" w:styleId=\"DefaultParagraphFont\"><w:name w:val=\"Default Paragraph Font\"/><w:uiPriority w:val=\"1\"/><w:semiHidden/><w:unhideWhenUsed/></w:style>");
            TextStyle title = StyleOf("title");
            s.Append("<w:style w:type=\"paragraph\" w:styleId=\"Title\"><w:name w:val=\"Title\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"Normal\"/><w:qFormat/>" +
                "<w:pPr><w:spacing w:before=\"" + Twips(title.Before) + "\" w:after=\"" + Twips(title.After) + "\"/>" + StyleJc(title) + "</w:pPr>" + StyleRPr(title, true, normal) + "</w:style>");
            // Word's Heading n is the n-th heading level the document uses: it looks like that level in the editor
            for (int i = 1; i <= 6; i++)
            {
                TextStyle h = StyleOf("h" + Math.Min(6, i + topLevel - 1));
                s.Append("<w:style w:type=\"paragraph\" w:styleId=\"Heading" + i + "\"><w:name w:val=\"heading " + i + "\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"Normal\"/><w:uiPriority w:val=\"9\"/><w:qFormat/>" +
                    "<w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before=\"" + Twips(h.Before) + "\" w:after=\"" + Twips(h.After) + "\"/>" + StyleJc(h) + "<w:outlineLvl w:val=\"" + (i - 1) + "\"/></w:pPr>" +
                    StyleRPr(h, true, normal) + "</w:style>");
            }
            TextStyle cap = StyleOf("caption");
            s.Append("<w:style w:type=\"paragraph\" w:styleId=\"Caption\"><w:name w:val=\"caption\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"Normal\"/><w:uiPriority w:val=\"35\"/><w:unhideWhenUsed/><w:qFormat/>" +
                "<w:pPr><w:spacing w:before=\"" + Twips(cap.Before) + "\" w:after=\"" + Twips(cap.After) + "\" w:line=\"" + ((int)Math.Round(cap.Line * 240)).ToString(CultureInfo.InvariantCulture) + "\" w:lineRule=\"auto\"/>" + StyleJc(cap) + "</w:pPr>" + StyleRPr(cap, true, null) + "</w:style>");
            // no space above: a structure laid over a spectrum is placed from the top of this paragraph = the top of the picture
            s.Append("<w:style w:type=\"paragraph\" w:styleId=\"Figure\"><w:name w:val=\"Figure\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"Caption\"/><w:qFormat/>" +
                "<w:pPr><w:keepNext/><w:spacing w:before=\"0\" w:after=\"60\" w:line=\"240\" w:lineRule=\"auto\"/></w:pPr></w:style>");
            s.Append("<w:style w:type=\"paragraph\" w:styleId=\"TOCHeading\"><w:name w:val=\"TOC Heading\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"Normal\"/><w:uiPriority w:val=\"39\"/><w:unhideWhenUsed/><w:qFormat/>" +
                "<w:pPr><w:keepNext/><w:spacing w:before=\"240\" w:after=\"120\"/></w:pPr><w:rPr><w:b/><w:sz w:val=\"28\"/><w:szCs w:val=\"28\"/></w:rPr></w:style>");
            for (int i = 1; i <= 3; i++)
                s.Append("<w:style w:type=\"paragraph\" w:styleId=\"TOC" + i + "\"><w:name w:val=\"toc " + i + "\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"Normal\"/><w:uiPriority w:val=\"39\"/><w:unhideWhenUsed/>" +
                    "<w:pPr><w:tabs><w:tab w:val=\"right\" w:leader=\"dot\" w:pos=\"" + (page.TextWTw - 10) + "\"/></w:tabs><w:spacing w:after=\"60\"/><w:ind w:left=\"" + ((i - 1) * 420) + "\"/></w:pPr></w:style>");
            s.Append("<w:style w:type=\"paragraph\" w:styleId=\"TableofFigures\"><w:name w:val=\"table of figures\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"Normal\"/><w:uiPriority w:val=\"99\"/><w:unhideWhenUsed/>" +
                "<w:pPr><w:tabs><w:tab w:val=\"right\" w:leader=\"dot\" w:pos=\"" + (page.TextWTw - 10) + "\"/></w:tabs><w:spacing w:after=\"60\"/></w:pPr></w:style>");
            s.Append("<w:style w:type=\"paragraph\" w:styleId=\"Quote\"><w:name w:val=\"Quote\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"Normal\"/><w:qFormat/>" +
                "<w:pPr><w:pBdr><w:left w:val=\"single\" w:sz=\"18\" w:space=\"8\" w:color=\"BFBFBF\"/></w:pBdr><w:ind w:left=\"567\"/></w:pPr><w:rPr><w:color w:val=\"404040\"/></w:rPr></w:style>");
            s.Append("<w:style w:type=\"paragraph\" w:styleId=\"Code\"><w:name w:val=\"Code\"/><w:basedOn w:val=\"Normal\"/><w:qFormat/>" +
                "<w:pPr><w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"F3F4F6\"/><w:spacing w:after=\"0\" w:line=\"240\" w:lineRule=\"auto\"/></w:pPr>" +
                "<w:rPr><w:rFonts w:ascii=\"Consolas\" w:hAnsi=\"Consolas\" w:cs=\"Consolas\"/><w:sz w:val=\"20\"/><w:szCs w:val=\"20\"/></w:rPr></w:style>");
            s.Append("<w:style w:type=\"paragraph\" w:styleId=\"ListParagraph\"><w:name w:val=\"List Paragraph\"/><w:basedOn w:val=\"Normal\"/><w:uiPriority w:val=\"34\"/><w:qFormat/>" +
                "<w:pPr><w:spacing w:after=\"60\"/><w:ind w:left=\"420\"/><w:contextualSpacing/></w:pPr></w:style>");
            s.Append("<w:style w:type=\"paragraph\" w:styleId=\"FootnoteText\"><w:name w:val=\"footnote text\"/><w:basedOn w:val=\"Normal\"/><w:uiPriority w:val=\"99\"/><w:unhideWhenUsed/>" +
                "<w:pPr><w:spacing w:before=\"0\" w:after=\"0\" w:line=\"240\" w:lineRule=\"auto\"/></w:pPr><w:rPr><w:sz w:val=\"18\"/><w:szCs w:val=\"18\"/></w:rPr></w:style>");
            s.Append("<w:style w:type=\"character\" w:styleId=\"FootnoteReference\"><w:name w:val=\"footnote reference\"/><w:basedOn w:val=\"DefaultParagraphFont\"/><w:uiPriority w:val=\"99\"/><w:unhideWhenUsed/>" +
                "<w:rPr><w:vertAlign w:val=\"superscript\"/></w:rPr></w:style>");
            s.Append("<w:style w:type=\"paragraph\" w:styleId=\"Header\"><w:name w:val=\"header\"/><w:basedOn w:val=\"Normal\"/><w:uiPriority w:val=\"99\"/><w:unhideWhenUsed/>" +
                "<w:pPr><w:spacing w:after=\"0\"/></w:pPr><w:rPr><w:color w:val=\"595959\"/><w:sz w:val=\"18\"/><w:szCs w:val=\"18\"/></w:rPr></w:style>");
            s.Append("<w:style w:type=\"paragraph\" w:styleId=\"Footer\"><w:name w:val=\"footer\"/><w:basedOn w:val=\"Normal\"/><w:uiPriority w:val=\"99\"/><w:unhideWhenUsed/>" +
                "<w:pPr><w:spacing w:after=\"0\"/></w:pPr><w:rPr><w:sz w:val=\"18\"/><w:szCs w:val=\"18\"/></w:rPr></w:style>");
            s.Append("<w:style w:type=\"paragraph\" w:styleId=\"TableText\"><w:name w:val=\"Table Text\"/><w:basedOn w:val=\"Normal\"/><w:qFormat/>" +
                "<w:pPr><w:spacing w:before=\"40\" w:after=\"40\" w:line=\"240\" w:lineRule=\"auto\"/></w:pPr><w:rPr><w:sz w:val=\"21\"/><w:szCs w:val=\"21\"/></w:rPr></w:style>");
            s.Append("<w:style w:type=\"character\" w:styleId=\"Hyperlink\"><w:name w:val=\"Hyperlink\"/><w:basedOn w:val=\"DefaultParagraphFont\"/><w:uiPriority w:val=\"99\"/><w:unhideWhenUsed/>" +
                "<w:rPr><w:color w:val=\"0563C1\"/><w:u w:val=\"single\"/></w:rPr></w:style>");
            s.Append("<w:style w:type=\"table\" w:default=\"1\" w:styleId=\"TableNormal\"><w:name w:val=\"Normal Table\"/><w:uiPriority w:val=\"99\"/><w:semiHidden/><w:unhideWhenUsed/>" +
                "<w:tblPr><w:tblInd w:w=\"0\" w:type=\"dxa\"/><w:tblCellMar><w:top w:w=\"0\" w:type=\"dxa\"/><w:left w:w=\"108\" w:type=\"dxa\"/><w:bottom w:w=\"0\" w:type=\"dxa\"/><w:right w:w=\"108\" w:type=\"dxa\"/></w:tblCellMar></w:tblPr></w:style>");
            s.Append("<w:style w:type=\"numbering\" w:default=\"1\" w:styleId=\"NoList\"><w:name w:val=\"No List\"/><w:uiPriority w:val=\"99\"/><w:semiHidden/><w:unhideWhenUsed/></w:style>");
            s.Append("</w:styles>");
            return s.ToString();
        }

        string NumberingXml()
        {
            StringBuilder s = new StringBuilder("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:numbering " + NS + ">");
            string[] bullets = { "•", "◦", "▪" };
            s.Append("<w:abstractNum w:abstractNumId=\"1\"><w:multiLevelType w:val=\"hybridMultilevel\"/>");
            for (int l = 0; l < 9; l++)
                s.Append("<w:lvl w:ilvl=\"" + l + "\"><w:start w:val=\"1\"/><w:numFmt w:val=\"bullet\"/><w:lvlText w:val=\"" + bullets[l % 3] + "\"/><w:lvlJc w:val=\"left\"/>" +
                    "<w:pPr><w:ind w:left=\"" + (420 * (l + 1)) + "\" w:hanging=\"420\"/></w:pPr><w:rPr><w:rFonts w:ascii=\"Arial\" w:hAnsi=\"Arial\" w:hint=\"default\"/></w:rPr></w:lvl>");
            s.Append("</w:abstractNum>");
            string[] fmts = { "decimal", "lowerLetter", "lowerRoman" };
            s.Append("<w:abstractNum w:abstractNumId=\"2\"><w:multiLevelType w:val=\"hybridMultilevel\"/>");
            for (int l = 0; l < 9; l++)
                s.Append("<w:lvl w:ilvl=\"" + l + "\"><w:start w:val=\"1\"/><w:numFmt w:val=\"" + fmts[l % 3] + "\"/><w:lvlText w:val=\"%" + (l + 1) + (l % 3 == 0 ? "." : ")") + "\"/><w:lvlJc w:val=\"left\"/>" +
                    "<w:pPr><w:ind w:left=\"" + (420 * (l + 1)) + "\" w:hanging=\"420\"/></w:pPr></w:lvl>");
            s.Append("</w:abstractNum>");
            s.Append("<w:num w:numId=\"1\"><w:abstractNumId w:val=\"1\"/></w:num>");
            foreach (string n in numbering) s.Append(n);
            s.Append("</w:numbering>");
            return s.ToString();
        }

        // ---------------- blocks ----------------
        static IEnumerable<Dictionary<string, object>> Blocks(Dictionary<string, object> d, string key)
        {
            return Json.List(d, key);
        }
        static object[] Arr(Dictionary<string, object> d, string key)
        {
            object v;
            if (d == null || !d.TryGetValue(key, out v) || v == null) return new object[0];
            object[] a = v as object[];
            if (a != null) return a;
            System.Collections.ArrayList l = v as System.Collections.ArrayList;
            return l != null ? l.ToArray() : new object[0];
        }
        static List<Dictionary<string, object>> Runs(Dictionary<string, object> d, string key)
        {
            return Json.List(d, key);
        }
        static string Jc(string align)
        {
            switch (align) { case "center": return "<w:jc w:val=\"center\"/>"; case "right": return "<w:jc w:val=\"right\"/>"; case "justify": return "<w:jc w:val=\"both\"/>"; default: return ""; }
        }

        void Block(Dictionary<string, object> b, int listLevel)
        {
            string t = Json.Str(b, "t");
            switch (t)
            {
                case "title": Para("Title", Jc(Json.Str(b, "align")), RunsXml(Runs(b, "runs"))); break;
                case "h": { int l = Math.Max(1, Math.Min(6, Json.Int(b, "level") - topLevel + 1)); Para("Heading" + l, Jc(Json.Str(b, "align")), RunsXml(Runs(b, "runs"))); break; }
                case "p": Para(null, Jc(Json.Str(b, "align")), RunsXml(Runs(b, "runs"))); break;
                case "caption": Caption(b); break;
                case "fig": Figure(b); break;
                case "table": Table(b); break;
                case "list": List(b, listLevel); break;
                case "quote": foreach (Dictionary<string, object> c in Blocks(b, "blocks")) QuoteBlock(c); break;
                case "code":
                    foreach (string line in Json.Str(b, "text").Replace("\r", "").Split('\n')) Para("Code", "", Run(line, ""));
                    break;
                case "math":
                    {
                        // a real Word equation on its own line (D26), centred; text if the page could not make one
                        string om = Omml(Json.Str(b, "omml"));
                        if (om != null) { body.Append("<w:p><m:oMathPara><m:oMathParaPr><m:jc m:val=\"center\"/></m:oMathParaPr><m:oMath>" + om + "</m:oMath></m:oMathPara></w:p>"); Equations++; Remember(om, Json.Str(b, "tex"), true); }
                        else Para(null, "<w:jc w:val=\"center\"/>", RunsXml(TexRuns(Json.Str(b, "tex"))));
                    }
                    break;
                case "hr": body.Append("<w:p><w:pPr><w:pBdr><w:bottom w:val=\"single\" w:sz=\"6\" w:space=\"1\" w:color=\"A6A6A6\"/></w:pBdr></w:pPr></w:p>"); break;
                case "pagebreak": body.Append("<w:p><w:r><w:br w:type=\"page\"/></w:r></w:p>"); break;
                case "toc": Toc(Json.Str(b, "kind")); break;
            }
        }

        void Para(string style, string ppr, string runs)
        {
            body.Append("<w:p>");
            if (style != null || ppr.Length > 0) body.Append("<w:pPr>" + (style != null ? "<w:pStyle w:val=\"" + style + "\"/>" : "") + ppr + "</w:pPr>");
            body.Append(runs);
            body.Append("</w:p>");
        }

        void QuoteBlock(Dictionary<string, object> c)
        {
            string t = Json.Str(c, "t");
            if (t == "p" || t == "h") Para("Quote", Jc(Json.Str(c, "align")), RunsXml(Runs(c, "runs")));
            else Block(c, 0);
        }

        void List(Dictionary<string, object> b, int level)
        {
            bool ordered = Json.Str(b, "ordered") == "True";
            int id = 1;
            if (ordered)
            {
                id = numId++;
                int start = Math.Max(1, Json.Int(b, "start"));
                numbering.Add("<w:num w:numId=\"" + id + "\"><w:abstractNumId w:val=\"2\"/><w:lvlOverride w:ilvl=\"0\"><w:startOverride w:val=\"" + start + "\"/></w:lvlOverride></w:num>");
            }
            foreach (Dictionary<string, object> item in Json.List(b, "items"))
            {
                bool first = true;
                string check = Json.Str(item, "checked");
                string box = check == "True" ? "☑ " : check == "False" ? "☐ " : "";
                foreach (Dictionary<string, object> c in Blocks(item, "blocks"))
                {
                    string t = Json.Str(c, "t");
                    if (t == "list") { List(c, level + 1); continue; }
                    if (t == "p" || t == "h")
                    {
                        string num = first ? "<w:numPr><w:ilvl w:val=\"" + Math.Min(8, level) + "\"/><w:numId w:val=\"" + id + "\"/></w:numPr>" : "";
                        string ind = first ? "" : "<w:ind w:left=\"" + (420 * (level + 1)) + "\"/>";
                        Para("ListParagraph", num + ind + Jc(Json.Str(c, "align")), (first && box.Length > 0 ? Run(box, "") : "") + RunsXml(Runs(c, "runs")));
                        first = false;
                    }
                    else Block(c, level + 1);
                }
            }
        }

        // Word's own table of contents (headings 1-3) and list of figures (one list per caption kind: Figure S, Scheme S,
        // Table S, ...); Word fills them in and keeps the page numbers right.
        void Toc(string kind)
        {
            bool figures = kind == "figures";
            string title = figures ? (chinese ? "图表目录" : "List of Figures") : (chinese ? "目录" : "Contents");
            body.Append("<w:p><w:pPr><w:pStyle w:val=\"TOCHeading\"/></w:pPr>" + Run(title, "") + "</w:p>");
            if (!figures) { TocField(" TOC \\o \"1-3\" \\h \\z \\u "); return; }
            if (seqs.Count == 0) TocField(" TOC \\h \\z \\c \"Figure\" ");
            foreach (string seq in seqs) TocField(" TOC \\h \\z \\c \"" + seq + "\" ");
        }
        void TocField(string instr)
        {
            body.Append("<w:p><w:pPr><w:pStyle w:val=\"TOC1\"/></w:pPr><w:r><w:fldChar w:fldCharType=\"begin\" w:dirty=\"true\"/></w:r><w:r><w:instrText xml:space=\"preserve\">" + X(instr) + "</w:instrText></w:r>" +
                "<w:r><w:fldChar w:fldCharType=\"separate\"/></w:r>" + Run(chinese ? "（在 Word 中更新域即可生成）" : "(Word fills this in when fields are updated)", "<w:color w:val=\"808080\"/>") +
                "<w:r><w:fldChar w:fldCharType=\"end\"/></w:r></w:p>");
        }

        // "Figure S" + SEQ field + ". name": Word can renumber captions and list them
        void Caption(Dictionary<string, object> b)
        {
            StringBuilder r = new StringBuilder();
            string before = RunsXml(Runs(b, "before"));
            string tag = Json.Str(b, "seriesTag");
            if (tag.Length > 0)
                before = "<w:sdt><w:sdtPr><w:tag w:val=\"ESI-caption-" + X(tag) + "\"/></w:sdtPr><w:sdtContent>" +
                    before + "</w:sdtContent></w:sdt>";
            r.Append(before);
            List<Dictionary<string, object>> num = Runs(b, "num");
            string numText = "";
            foreach (Dictionary<string, object> n in num) numText += Json.Str(n, "text");
            if (Json.Str(b, "special") == "True" || numText.Length == 0) r.Append(RunsXml(num));
            else
            {
                string rpr = num.Count > 0 ? RunProps(num[0]) : "";
                string seq = Json.Str(b, "seq");
                if (seq.Length == 0) seq = "Figure";
                r.Append("<w:r>" + rpr + "<w:fldChar w:fldCharType=\"begin\"/></w:r><w:r>" + rpr + "<w:instrText xml:space=\"preserve\"> SEQ " + X(seq) + " \\* ARABIC </w:instrText></w:r>" +
                    "<w:r>" + rpr + "<w:fldChar w:fldCharType=\"separate\"/></w:r><w:r>" + rpr + "<w:t>" + X(numText) + "</w:t></w:r><w:r>" + rpr + "<w:fldChar w:fldCharType=\"end\"/></w:r>");
            }
            r.Append(RunsXml(Runs(b, "after")));
            bool above = Json.Str(b, "side") == "above";
            Para("Caption", (above ? "<w:keepNext/>" : "") + Jc(Json.Str(b, "align")), r.ToString());
        }

        // ---------------- figures ----------------
        class Pic { public string Rel; public long W, H; public string OleRel, ProgId; public long OrigW, OrigH; public string Id, ImportTitle; }

        internal async Task PrepareWebpPictures(Func<byte[], Task<byte[]>> convert)
        {
            foreach (var input in PictureInputs(model))
            {
                ObjectInfo ignored;
                string file = PictureFile(input.Key, input.Value, out ignored);
                if (file == null || !Path.GetExtension(file).Equals(".webp", StringComparison.OrdinalIgnoreCase) ||
                    convertedPictures.ContainsKey(file)) continue;
                byte[] source = File.ReadAllBytes(file);
                byte[] png = await convert(source);
                if (png == null || png.Length < 33 || png[0] != 137 || png[1] != 'P' || png[2] != 'N' || png[3] != 'G')
                    throw new InvalidDataException("WebP could not be converted for Word: " + Path.GetFileName(file));
                convertedPictures[file] = new PreparedPicture { Png = png, SourceHash = DocxReader.Fingerprint(source) };
            }
        }

        static IEnumerable<KeyValuePair<string, string>> PictureInputs(object value)
        {
            var block = value as Dictionary<string, object>;
            if (block != null)
            {
                string source = Json.Str(block, "src");
                string id = Json.Str(block, "id");
                if (source.Length > 0 || id.Length > 0) yield return new KeyValuePair<string, string>(id, source);
                string inline = Json.Str(block, "img");
                if (inline.Length > 0) yield return new KeyValuePair<string, string>("", inline);
                foreach (object child in block.Values)
                    foreach (var input in PictureInputs(child)) yield return input;
            }
            else if (value is IEnumerable && !(value is string))
                foreach (object child in (IEnumerable)value)
                    foreach (var input in PictureInputs(child)) yield return input;
        }

        // The vector preview takes precedence for native objects. Ordinary pictures use their project files.
        string PictureFile(string id, string src, out ObjectInfo o)
        {
            o = project.FindObject(id, src);
            string emf = o != null && !o.IsPicture ? Path.Combine(o.Dir, "preview.emf") : null;
            string shown = o != null ? Path.Combine(o.Dir, string.IsNullOrEmpty(o.PreviewFile) ? "preview.png" : o.PreviewFile) : null;
            string file = null;
            if (emf != null && File.Exists(emf)) file = emf;
            else if (shown != null && File.Exists(shown)) file = shown;
            else if (o != null && File.Exists(o.PreviewPng)) file = o.PreviewPng;
            else if (!string.IsNullOrEmpty(src) && src.IndexOf("://", StringComparison.Ordinal) < 0)
            {
                try
                {
                    string full = Path.GetFullPath(Path.Combine(project.Dir, src.Replace('/', Path.DirectorySeparatorChar)));
                    string root = project.Dir.TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
                    if (full.StartsWith(root, StringComparison.OrdinalIgnoreCase) && File.Exists(full)) file = full;
                }
                catch { }
            }
            return file;
        }

        Pic Picture(string id, string src)
        {
            ObjectInfo o;
            string file = PictureFile(id, src, out o);
            if (file == null)
            {
                string what = o != null && o.Caption.Length > 0 ? o.Caption : !string.IsNullOrEmpty(src) ? src : id;
                Problems.Add(Strings.F("export_missing_picture", what));
                return null;
            }
            string ext = Path.GetExtension(file).ToLowerInvariant();
            byte[] bytes;
            if (ext == ".webp")
            {
                PreparedPicture prepared;
                if (!convertedPictures.TryGetValue(file, out prepared))
                    throw new InvalidDataException("Prepare the WebP image for Word export: " + Path.GetFileName(file));
                bytes = prepared.Png;
                ext = ".png";
                if (o == null && !string.IsNullOrEmpty(src)) PictureSourceHashes[src] = prepared.SourceHash;
                else if (o != null && o.IsPicture) ManagedPictureSourceHashes[o.Id] = prepared.SourceHash;
            }
            else bytes = File.ReadAllBytes(file);
            if (o == null && !string.IsNullOrEmpty(src)) PictureHashes[src] = DocxReader.Fingerprint(bytes);
            else if (o != null && o.IsPicture) ManagedPictureHashes[o.Id] = DocxReader.Fingerprint(bytes);
            long w, h;
            if (!SizeOf(bytes, ext, out w, out h)) { w = 4 * 914400; h = 3 * 914400; }
            Pic pic = new Pic { W = w, H = h, OrigW = w, OrigH = h, Id = o != null ? o.Id.ToLowerInvariant() : null };
            ext = ext.TrimStart('.');
            if (ext == "jpeg") ext = "jpg";
            string part = "word/media/image" + picId + "." + ext;
            media[part] = bytes;
            pic.Rel = "rIdImg" + (relId++);
            rels.Add("<Relationship Id=\"" + pic.Rel + "\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/image\" Target=\"media/image" + picId + "." + ext + "\"/>");
            picId++;
            Pictures++;
            // the object itself, so that Word opens it in Mnova / ChemDraw (only with a vector picture: Word shows it)
            if (embedObjects && o != null && !o.IsPicture && ext == "emf" && File.Exists(o.OlePath))
            {
                try
                {
                    byte[] ole = File.ReadAllBytes(o.OlePath);
                    string olePart = "word/embeddings/oleObject" + oleId + ".bin";
                    media[olePart] = ole;
                    pic.OleRel = "rIdOle" + (relId++);
                    rels.Add("<Relationship Id=\"" + pic.OleRel + "\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/oleObject\" Target=\"embeddings/oleObject" + oleId + ".bin\"/>");
                    oleId++;
                    pic.ProgId = DrawingAdapter.UsesStorage(o.Kind) ? o.DrawingProgId : ProgIdOf(o.Kind);
                    Objects++;
                    byte[] content = NativeSync.EditableContent(ole, o.Kind);
                    if (content != null) ObjectsWritten[o.Id] = NativeSync.Sha1(content);
                }
                catch (Exception ex)
                {
                    if (RequireReadableStorage) throw new IOException(o.Caption + ": " + ex.Message, ex);
                    Problems.Add(o.Caption + ": " + ex.Message);
                }
            }
            return pic;
        }

        static string ProgIdOf(string kind)
        {
            Guid clsid = kind == "ChemDraw" ? Native.CLSID_ChemDraw : Native.CLSID_Mnova;
            try
            {
                using (Microsoft.Win32.RegistryKey k = Microsoft.Win32.Registry.ClassesRoot.OpenSubKey("CLSID\\{" + clsid.ToString().ToUpperInvariant() + "}\\ProgID"))
                {
                    string v = k != null ? k.GetValue("") as string : null;
                    if (!string.IsNullOrEmpty(v)) return v;
                }
            }
            catch { }
            return kind == "ChemDraw" ? "ChemDraw.Document.6.0" : "MestReNova.Document.1";
        }

        // natural size in EMU: EMF frame (0.01 mm) or PNG pixels at their resolution (96 dpi when not given)
        static bool SizeOf(byte[] b, string ext, out long w, out long h)
        {
            w = h = 0;
            try
            {
                if (ext == ".emf" && b.Length > 40 && BitConverter.ToInt32(b, 0) == 1)
                {
                    int l = BitConverter.ToInt32(b, 24), t = BitConverter.ToInt32(b, 28), r = BitConverter.ToInt32(b, 32), btm = BitConverter.ToInt32(b, 36);
                    w = (long)(r - l) * 360; h = (long)(btm - t) * 360;
                    return w > 0 && h > 0;
                }
                if (ext == ".png" && b.Length > 33 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G')
                {
                    long pw = BE(b, 16), ph = BE(b, 20);
                    double dpiX = 96, dpiY = 96;
                    int i = 8;
                    while (i + 12 <= b.Length)
                    {
                        long len = BE(b, i);
                        string type = Encoding.ASCII.GetString(b, i + 4, 4);
                        if (type == "pHYs" && len >= 9 && b[i + 16] == 1) { dpiX = BE(b, i + 8) * 0.0254; dpiY = BE(b, i + 12) * 0.0254; }
                        if (type == "IDAT" || type == "IEND") break;
                        i += (int)len + 12;
                    }
                    if (dpiX < 30) dpiX = 96; if (dpiY < 30) dpiY = 96;
                    w = (long)(pw / dpiX * 914400); h = (long)(ph / dpiY * 914400);
                    return w > 0 && h > 0;
                }
                using (MemoryStream ms = new MemoryStream(b))
                using (System.Drawing.Image img = System.Drawing.Image.FromStream(ms))
                {
                    w = (long)(img.Width / (img.HorizontalResolution > 1 ? img.HorizontalResolution : 96) * 914400);
                    h = (long)(img.Height / (img.VerticalResolution > 1 ? img.VerticalResolution : 96) * 914400);
                    return w > 0 && h > 0;
                }
            }
            catch { return false; }
        }
        static long BE(byte[] b, int i) { return ((long)b[i] << 24) | ((long)b[i + 1] << 16) | ((long)b[i + 2] << 8) | b[i + 3]; }

        void Figure(Dictionary<string, object> b)
        {
            string align = Json.Str(b, "align");
            Pic pic = Picture(Json.Str(b, "id"), Json.Str(b, "src"));
            if (pic == null) { Para(null, Jc(align), Run("[" + Json.Str(b, "alt") + "]", "")); return; }
            SetPictureIdentity(pic, Json.Str(b, "imageTitle"));
            // size: the width set in the document (percent of the text width), else the share of the column it takes in the
            // editor, else its natural size; never wider than the text or taller than most of a page
            double pct = Num(b, "width");
            if (pct <= 0) pct = Num(b, "shown");
            double ratio = (double)pic.H / pic.W;
            long w = pct > 0 ? (long)(TextWidthEmu * Math.Min(100, pct) / 100) : Math.Min(pic.W, TextWidthEmu);
            long h = (long)(w * ratio);
            long maxH = (long)(TextHeightEmu * 0.85);
            if (h > maxH) { h = maxH; w = (long)(h / ratio); }
            pic.W = w; pic.H = h;
            StringBuilder runs = new StringBuilder(Marked(pic, PictureRun(pic, null)));
            // the structures laid over it: floating, positioned on the picture
            long left = align == "center" ? (TextWidthEmu - w) / 2 : align == "right" ? TextWidthEmu - w : 0;
            int z = 0;
            foreach (object x in Arr(b, "overlays"))
            {
                Dictionary<string, object> ov = x as Dictionary<string, object>;
                if (ov == null) continue;
                Pic op = Picture(Json.Str(ov, "id"), Json.Str(ov, "src"));
                if (op == null) continue;
                double ox = Num(ov, "x"), oy = Num(ov, "y"), ow = Num(ov, "width");
                if (ow <= 0 || double.IsNaN(ow) || double.IsInfinity(ow)) ow = 30;
                double aspect = (double)op.H / op.W;
                double overlayWidth = Math.Min(int.MaxValue / Math.Max(1, aspect), w * (ow / 100));
                long opw = Math.Max(1, (long)Math.Round(overlayWidth)), oph = Math.Max(1, (long)Math.Min(int.MaxValue, Math.Round(overlayWidth * aspect)));
                op.W = opw; op.H = oph;
                runs.Append(Marked(op, PictureRun(op, new long[] { left + (long)(w * ox / 100), (long)(h * oy / 100), ++z })));
            }
            Para("Figure", Jc(align), runs.ToString());
        }
        void SetPictureIdentity(Pic pic, string title)
        {
            string origin = DocxReader.PictureOrigin(title);
            if (pic.Id != null || origin.Length == 0) return;
            int count;
            pictureOccurrences.TryGetValue(origin, out count);
            pictureOccurrences[origin] = ++count;
            if (count == 1 || ExportId.Length == 0) { pic.ImportTitle = title; return; }
            string alias = "esi-word-picture-" + DocxReader.Fingerprint(Encoding.UTF8.GetBytes(
                ExportId + "/" + origin + "/" + count.ToString(CultureInfo.InvariantCulture)));
            pic.ImportTitle = alias;
            PictureAliases[alias] = new Dictionary<string, object> { { "origin", origin }, { "occurrence", count } };
        }

        static double Num(Dictionary<string, object> d, string k)
        {
            double v; return double.TryParse(Json.Str(d, k), NumberStyles.Float, CultureInfo.InvariantCulture, out v) ? v : 0;
        }

        // The figure's identity for bringing the file back (D26): its alt text "rw:<id>" and a hidden bookmark around it
        // ("_rw" + the id without dashes); Word keeps both when the text around is edited.
        static string Alt(Pic p)
        {
            if (p.Id != null) return " descr=\"rw:" + X(p.Id) + "\"";
            return p.ImportTitle == null ? "" : " title=\"" + X(p.ImportTitle) + "\"";
        }
        string Marked(Pic p, string run)
        {
            if (p.Id == null) return run;
            int b = bookmarkId++;
            return "<w:bookmarkStart w:id=\"" + (9000 + b) + "\" w:name=\"_rw" + p.Id.Replace("-", "") + "\"/>" + run + "<w:bookmarkEnd w:id=\"" + (9000 + b) + "\"/>";
        }
        void Remember(string omml, string tex, bool display)
        {
            Dictionary<string, object> e = new Dictionary<string, object>();
            e["skeleton"] = OmmlText.Skeleton(omml); e["tex"] = tex; e["display"] = display;
            EquationsWritten.Add(e);
        }

        // pos: null = in line with the text; { x, y, z } = floating in front of the text (EMU from the column / paragraph)
        string PictureRun(Pic p, long[] pos)
        {
            if (p.OleRel != null) return OleRun(p, pos);
            int id = shapeId++;
            string graphic = "<a:graphic><a:graphicData uri=\"http://schemas.openxmlformats.org/drawingml/2006/picture\"><pic:pic><pic:nvPicPr><pic:cNvPr id=\"" + id + "\" name=\"Picture " + id + "\"/><pic:cNvPicPr/></pic:nvPicPr>" +
                "<pic:blipFill><a:blip r:embed=\"" + p.Rel + "\"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>" +
                "<pic:spPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"" + p.W + "\" cy=\"" + p.H + "\"/></a:xfrm><a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>";
            if (pos == null)
                return "<w:r><w:drawing><wp:inline distT=\"0\" distB=\"0\" distL=\"0\" distR=\"0\"><wp:extent cx=\"" + p.W + "\" cy=\"" + p.H + "\"/><wp:effectExtent l=\"0\" t=\"0\" r=\"0\" b=\"0\"/>" +
                    "<wp:docPr id=\"" + id + "\" name=\"Picture " + id + "\"" + Alt(p) + "/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect=\"1\"/></wp:cNvGraphicFramePr>" + graphic + "</wp:inline></w:drawing></w:r>";
            return "<w:r><w:drawing><wp:anchor distT=\"0\" distB=\"0\" distL=\"0\" distR=\"0\" simplePos=\"0\" relativeHeight=\"" + (251659264 + pos[2]) + "\" behindDoc=\"0\" locked=\"0\" layoutInCell=\"1\" allowOverlap=\"1\">" +
                "<wp:simplePos x=\"0\" y=\"0\"/><wp:positionH relativeFrom=\"column\"><wp:posOffset>" + pos[0] + "</wp:posOffset></wp:positionH>" +
                "<wp:positionV relativeFrom=\"paragraph\"><wp:posOffset>" + pos[1] + "</wp:posOffset></wp:positionV><wp:extent cx=\"" + p.W + "\" cy=\"" + p.H + "\"/>" +
                "<wp:effectExtent l=\"0\" t=\"0\" r=\"0\" b=\"0\"/><wp:wrapNone/><wp:docPr id=\"" + id + "\" name=\"Picture " + id + "\"" + Alt(p) + "/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect=\"1\"/></wp:cNvGraphicFramePr>" +
                graphic + "</wp:anchor></w:drawing></w:r>";
        }

        // an embedded Mnova / ChemDraw object (VML, as Word itself writes them); double-click in Word opens the program
        string OleRun(Pic p, long[] pos)
        {
            int id = shapeId++;
            string shapeName = pos == null ? "_x0000_i" + id : "_x0000_s" + id;
            double wpt = p.W / 12700.0, hpt = p.H / 12700.0;
            string style = pos == null
                ? "width:" + F(wpt) + "pt;height:" + F(hpt) + "pt"
                : "position:absolute;margin-left:" + F(pos[0] / 12700.0) + "pt;margin-top:" + F(pos[1] / 12700.0) + "pt;width:" + F(wpt) + "pt;height:" + F(hpt) + "pt;z-index:" + (251659264 + pos[2]) +
                  ";mso-position-horizontal-relative:text;mso-position-vertical-relative:text";
            StringBuilder s = new StringBuilder("<w:r><w:object w:dxaOrig=\"" + (p.OrigW / EmuPerTwip) + "\" w:dyaOrig=\"" + (p.OrigH / EmuPerTwip) + "\">");
            if (!shapeTypeWritten)
            {
                s.Append("<v:shapetype id=\"_x0000_t75\" coordsize=\"21600,21600\" o:spt=\"75\" o:preferrelative=\"t\" path=\"m@4@5l@4@11@9@11@9@5xe\" filled=\"f\" stroked=\"f\"><v:stroke joinstyle=\"miter\"/>" +
                    "<v:formulas><v:f eqn=\"if lineDrawn pixelLineWidth 0\"/><v:f eqn=\"sum @0 1 0\"/><v:f eqn=\"sum 0 0 @1\"/><v:f eqn=\"prod @2 1 2\"/><v:f eqn=\"prod @3 21600 pixelWidth\"/>" +
                    "<v:f eqn=\"prod @3 21600 pixelHeight\"/><v:f eqn=\"sum @0 0 1\"/><v:f eqn=\"prod @6 1 2\"/><v:f eqn=\"prod @7 21600 pixelWidth\"/><v:f eqn=\"sum @8 21600 0\"/>" +
                    "<v:f eqn=\"prod @7 21600 pixelHeight\"/><v:f eqn=\"sum @10 21600 0\"/></v:formulas><v:path o:extrusionok=\"f\" gradientshapeok=\"t\" o:connecttype=\"rect\"/>" +
                    "<o:lock v:ext=\"edit\" aspectratio=\"t\"/></v:shapetype>");
                shapeTypeWritten = true;
            }
            s.Append("<v:shape id=\"" + shapeName + "\" type=\"#_x0000_t75\" style=\"" + style + "\" o:ole=\"\"" + (p.Id != null ? " alt=\"rw:" + X(p.Id) + "\"" : "") + "><v:imagedata r:id=\"" + p.Rel + "\" o:title=\"\"/></v:shape>");
            s.Append("<o:OLEObject Type=\"Embed\" ProgID=\"" + X(p.ProgId) + "\" ShapeID=\"" + shapeName + "\" DrawAspect=\"Content\" ObjectID=\"_" + (1800000000 + id) + "\" r:id=\"" + p.OleRel + "\"/>");
            s.Append("</w:object></w:r>");
            return s.ToString();
        }
        static string F(double v) { return v.ToString("0.##", CultureInfo.InvariantCulture); }

        // ---------------- tables ----------------
        void Table(Dictionary<string, object> b)
        {
            object[] rows = Arr(b, "rows");
            if (rows.Length == 0) return;
            object[] align = Arr(b, "align");
            Dictionary<string, int> spec = BorderSpec(Json.Str(b, "borders"));
            int R = rows.Length, C = 0;
            foreach (object r in rows) { object[] cells = r as object[]; if (cells != null) C = Math.Max(C, cells.Length); }
            if (C == 0) return;
            int width = page.TextWTw, colW = width / C;
            StringBuilder s = new StringBuilder("<w:tbl><w:tblPr><w:tblW w:w=\"5000\" w:type=\"pct\"/><w:jc w:val=\"center\"/><w:tblLayout w:type=\"autofit\"/>" +
                "<w:tblCellMar><w:left w:w=\"85\" w:type=\"dxa\"/><w:right w:w=\"85\" w:type=\"dxa\"/></w:tblCellMar><w:tblLook w:val=\"04A0\" w:firstRow=\"1\" w:lastRow=\"0\" w:firstColumn=\"0\" w:lastColumn=\"0\" w:noHBand=\"1\" w:noVBand=\"1\"/></w:tblPr><w:tblGrid>");
            for (int c = 0; c < C; c++) s.Append("<w:gridCol w:w=\"" + colW + "\"/>");
            s.Append("</w:tblGrid>");
            for (int r = 0; r < R; r++)
            {
                object[] cells = rows[r] as object[] ?? new object[0];
                s.Append("<w:tr>" + (r == 0 ? "<w:trPr><w:tblHeader/></w:trPr>" : "<w:trPr><w:cantSplit/></w:trPr>"));
                for (int c = 0; c < C; c++)
                {
                    List<Dictionary<string, object>> runs = new List<Dictionary<string, object>>();
                    object[] cellRuns = c < cells.Length ? cells[c] as object[] : null;
                    if (cellRuns != null) foreach (object x in cellRuns) { Dictionary<string, object> d = x as Dictionary<string, object>; if (d != null) runs.Add(d); }
                    string a = c < align.Length ? Convert.ToString(align[c]) : "left";
                    s.Append("<w:tc><w:tcPr><w:tcW w:w=\"" + colW + "\" w:type=\"dxa\"/><w:tcBorders>" +
                        Border("top", LineH(spec, r, R)) + Border("left", LineV(spec, c, C)) + Border("bottom", LineH(spec, r + 1, R)) + Border("right", LineV(spec, c + 1, C)) +
                        "</w:tcBorders><w:vAlign w:val=\"center\"/></w:tcPr>");
                    s.Append("<w:p><w:pPr><w:pStyle w:val=\"TableText\"/>" + Jc(a) + "</w:pPr>" + RunsXml(runs, r == 0 ? "<w:b/>" : "") + "</w:p></w:tc>");
                }
                s.Append("</w:tr>");
            }
            s.Append("</w:tbl>");
            body.Append(s);
        }
        static string Border(string side, int w)
        {
            if (w <= 0) return "<w:" + side + " w:val=\"nil\"/>";
            return "<w:" + side + " w:val=\"single\" w:sz=\"" + (w >= 2 ? 12 : 6) + "\" w:space=\"0\" w:color=\"000000\"/>";
        }
        // the hidden table line of the editor: "<!-- rw-table top=2 header=1 ... h3=1 v2=0 -->" (web/src/tables.js)
        static Dictionary<string, int> BorderSpec(string v)
        {
            Dictionary<string, int> d = new Dictionary<string, int>();
            foreach (string k in new[] { "top", "header", "bottom", "rows", "left", "right", "cols" }) d[k] = 1;
            foreach (System.Text.RegularExpressions.Match m in System.Text.RegularExpressions.Regex.Matches(v ?? "", @"\b([a-z]+|[hv]\d+)=(\d)"))
                d[m.Groups[1].Value] = Math.Max(0, Math.Min(2, int.Parse(m.Groups[2].Value)));
            return d;
        }
        static int LineH(Dictionary<string, int> s, int i, int R)
        {
            int w; if (s.TryGetValue("h" + i, out w)) return w;
            if (i == 0) return s["top"]; if (i == R) return s["bottom"]; if (i == 1) return s["header"]; return s["rows"];
        }
        static int LineV(Dictionary<string, int> s, int j, int C)
        {
            int w; if (s.TryGetValue("v" + j, out w)) return w;
            if (j == 0) return s["left"]; if (j == C) return s["right"]; return s["cols"];
        }

        // ---------------- text ----------------
        string RunsXml(List<Dictionary<string, object>> runs) { return RunsXml(runs, ""); }
        string RunsXml(List<Dictionary<string, object>> runs, string extra, List<string> noteRels = null)
        {
            StringBuilder s = new StringBuilder();
            string openComment = null;
            int openId = -1;
            foreach (Dictionary<string, object> r in runs)
            {
                if (r.ContainsKey("img"))
                {
                    if (noteRels != null) continue;
                    string title = Json.Str(r, "imageTitle");
                    if (!DocxReader.IsPictureIdentity(title)) continue;
                    Pic pic = Picture("", Json.Str(r, "img"));
                    if (pic == null) continue;
                    SetPictureIdentity(pic, title);
                    double scale = Math.Min(1.0, (double)TextWidthEmu / pic.W);
                    pic.W = (long)(pic.W * scale);
                    pic.H = (long)(pic.H * scale);
                    s.Append(PictureRun(pic, null));
                    continue;
                }
                // comments (D26): the words they are on become a Word comment range
                string ct = FirstComment(r);
                if (ct != openComment)
                {
                    if (openComment != null) s.Append(CommentEnd(openId));
                    openComment = ct;
                    if (ct != null) { openId = commentId++; commentXml.Add(CommentXml(openId, ct)); s.Append(CommentStart(openId)); }
                }
                if (Json.Str(r, "br") != "") { s.Append("<w:r><w:br/></w:r>"); continue; }
                if (r.ContainsKey("fn"))
                {
                    string label = Json.Str(r, "fn");
                    // Word forbids a note reference inside a note. Preserve the literal reference there.
                    s.Append(noteRels == null ? NoteRef(label) : Run("[^" + label + "]", ""));
                    continue;
                }
                if (Json.Str(r, "math") != "")
                {
                    // (a comment range may start right before it: see above)
                    string om = Omml(Json.Str(r, "omml"));
                    if (om != null) { s.Append("<m:oMath>" + om + "</m:oMath>"); Equations++; Remember(om, Json.Str(r, "math"), false); }
                    else s.Append(RunsXml(TexRuns(Json.Str(r, "math")), extra, noteRels));
                    continue;
                }
                string text = Json.Str(r, "text");
                if (text.Length == 0) continue;
                string rpr = RunProps(r, extra);
                string link = Json.Str(r, "link");
                if (link.Length > 0 && Uri.IsWellFormedUriString(link, UriKind.Absolute))
                {
                    string rid = "rIdLink" + (relId++);
                    (noteRels ?? rels).Add("<Relationship Id=\"" + rid + "\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink\" Target=\"" + X(link) + "\" TargetMode=\"External\"/>");
                    s.Append("<w:hyperlink r:id=\"" + rid + "\" w:history=\"1\">" + TextRuns(text, "<w:rPr><w:rStyle w:val=\"Hyperlink\"/>" + rpr.Replace("<w:rPr>", "").Replace("</w:rPr>", "") + "</w:rPr>") + "</w:hyperlink>");
                }
                else s.Append(TextRuns(text, rpr));
            }
            if (openComment != null) s.Append(CommentEnd(openId));
            return s.ToString();
        }
        static string FirstComment(Dictionary<string, object> r)
        {
            object v;
            if (!r.TryGetValue("comments", out v) || v == null) return null;
            System.Collections.IEnumerable list = v as System.Collections.IEnumerable;
            if (list == null || v is string) return null;
            foreach (object x in list) { string t = Convert.ToString(x); if (!string.IsNullOrEmpty(t)) return t; }
            return null;
        }
        string NoteRef(string label)
        {
            bool end = IsEndnoteLabel(label);
            string kind = end ? "endnote" : "footnote";
            List<string> notes = end ? endnoteXml : footnoteXml;
            int id = notes.Count + 1;
            FootnoteLabels.Add(label);
            int index = FootnoteLabels.Count;
            int bookmark = 9000 + bookmarkId++;
            object definitions;
            var all = model.TryGetValue("footnotes", out definitions) ? definitions as Dictionary<string, object> : null;
            var runs = all == null ? new List<Dictionary<string, object>>() : Json.List(all, label);
            string rPr = "<w:rPr><w:rStyle w:val=\"FootnoteReference\"/></w:rPr>";
            const string paragraphStart = "<w:p><w:pPr><w:pStyle w:val=\"FootnoteText\"/></w:pPr>";
            var relationships = end ? endnoteRels : footnoteRels;
            var content = new StringBuilder("<w:" + kind + " w:id=\"" + id + "\">");
            content.Append(paragraphStart).Append("<w:r>").Append(rPr).Append("<w:").Append(kind)
                .Append("Ref/></w:r><w:r><w:t xml:space=\"preserve\"> </w:t></w:r>");
            var paragraph = new List<Dictionary<string, object>>();
            foreach (var run in runs)
            {
                if (!run.ContainsKey("paragraphBreak")) { paragraph.Add(run); continue; }
                content.Append(RunsXml(paragraph, "", relationships)).Append("</w:p>").Append(paragraphStart);
                paragraph.Clear();
            }
            content.Append(RunsXml(paragraph, "", relationships)).Append("</w:p></w:").Append(kind).Append(">");
            notes.Add(content.ToString());
            return "<w:bookmarkStart w:id=\"" + bookmark + "\" w:name=\"ESINote" + index + "\"/><w:r>" + rPr +
                "<w:" + kind + "Reference w:id=\"" + id + "\"/></w:r><w:bookmarkEnd w:id=\"" + bookmark + "\"/>";
        }
        const string W14NS = "xmlns:w14=\"http://schemas.microsoft.com/office/word/2010/wordml\" xmlns:mc=\"http://schemas.openxmlformats.org/markup-compatibility/2006\"";
        // a comment's range starts (and those of its replies, at the same place, as Word writes them)
        string CommentStart(int id)
        {
            StringBuilder s = new StringBuilder("<w:commentRangeStart w:id=\"" + id + "\"/>");
            List<int> replies;
            if (commentReplies.TryGetValue(id, out replies)) foreach (int r in replies) s.Append("<w:commentRangeStart w:id=\"" + r + "\"/>");
            return s.ToString();
        }
        string CommentEnd(int id)
        {
            StringBuilder s = new StringBuilder("<w:commentRangeEnd w:id=\"" + id + "\"/><w:r><w:commentReference w:id=\"" + id + "\"/></w:r>");
            List<int> replies;
            if (commentReplies.TryGetValue(id, out replies)) foreach (int r in replies) s.Append("<w:commentRangeEnd w:id=\"" + r + "\"/><w:r><w:commentReference w:id=\"" + r + "\"/></w:r>");
            return s.ToString();
        }
        static readonly System.Text.RegularExpressions.Regex CommentHead = new System.Text.RegularExpressions.Regex(@"^(.+?) \((\d{4}-\d{2}-\d{2})(?: (\d{2}:\d{2}))?\):\s?([\s\S]*)$");
        // "Author (2026-11-16 10:30): text" is the comment; every later line in that form is a reply, which becomes a comment
        // of its own in Word's reply thread (other lines belong to the comment or reply before them). Before ESI 0.2 replies
        // were further paragraphs of the same comment; reading a Word file back understands both.
        string CommentXml(int id, string title)
        {
            CommentsWritten++;
            List<string> parts = new List<string>();
            foreach (string line in title.Replace("\r", "").Split('\n'))
            {
                if (line.Trim().Length == 0) continue;
                if (parts.Count == 0 || CommentHead.IsMatch(line)) parts.Add(line);
                else parts[parts.Count - 1] += "\n" + line;
            }
            if (parts.Count == 0) parts.Add("");
            string parentPara = NextParaId();
            StringBuilder c = new StringBuilder(OneComment(id, parts[0], parentPara));
            commentExXml.Add("<w15:commentEx w15:paraId=\"" + parentPara + "\" w15:done=\"0\"/>");
            for (int k = 1; k < parts.Count; k++)
            {
                int rid = commentId++;
                List<int> list;
                if (!commentReplies.TryGetValue(id, out list)) commentReplies[id] = list = new List<int>();
                list.Add(rid);
                string para = NextParaId();
                c.Append(OneComment(rid, parts[k], para));
                commentExXml.Add("<w15:commentEx w15:paraId=\"" + para + "\" w15:paraIdParent=\"" + parentPara + "\" w15:done=\"0\"/>");
            }
            return c.ToString();
        }
        string NextParaId() { return (0x10000001 + paraIdSeq++).ToString("X8"); }
        string OneComment(int id, string text, string paraId)
        {
            System.Text.RegularExpressions.Match m = CommentHead.Match(text);
            string author = m.Success ? m.Groups[1].Value : Program.ShortName;
            string date = m.Success ? m.Groups[2].Value + "T" + (m.Groups[3].Success ? m.Groups[3].Value : "00:00") + ":00" : DateTime.Now.ToString("yyyy-MM-ddTHH:mm:ss", CultureInfo.InvariantCulture);
            string body = m.Success ? m.Groups[4].Value : text;
            string initials = "";
            foreach (string part in author.Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries)) if (initials.Length < 3) initials += char.ToUpperInvariant(part[0]);
            StringBuilder c = new StringBuilder("<w:comment w:id=\"" + id + "\" w:author=\"" + X(author) + "\" w:date=\"" + date + "\" w:initials=\"" + X(initials) + "\">");
            string[] paras = body.Split('\n');
            for (int k = 0; k < paras.Length; k++)
            {
                // the last paragraph carries the id Word uses for threads (it ties replies with that paragraph's id)
                c.Append("<w:p" + (k == paras.Length - 1 ? " w14:paraId=\"" + paraId + "\" w14:textId=\"77777777\"" : "") + ">");
                if (k == 0) c.Append("<w:r><w:annotationRef/></w:r>");
                c.Append("<w:r><w:t xml:space=\"preserve\">" + X(paras[k]) + "</w:t></w:r></w:p>");
            }
            c.Append("</w:comment>");
            return c.ToString();
        }
        // ---------------- a little TeX ($...$ and LaTeX blocks): Greek letters and symbols, ^{...} raised, _{...} lowered,
        // \frac{a}{b} as a/b, \mathrm{...} and \text{...} upright, single letters in italics as TeX sets them
        static readonly Dictionary<string, string> TexSym = new Dictionary<string, string>
        {
            { "alpha", "α" }, { "beta", "β" }, { "gamma", "γ" }, { "delta", "δ" }, { "epsilon", "ε" }, { "varepsilon", "ε" }, { "zeta", "ζ" }, { "eta", "η" },
            { "theta", "θ" }, { "iota", "ι" }, { "kappa", "κ" }, { "lambda", "λ" }, { "mu", "μ" }, { "nu", "ν" }, { "xi", "ξ" }, { "pi", "π" }, { "rho", "ρ" },
            { "sigma", "σ" }, { "tau", "τ" }, { "upsilon", "υ" }, { "phi", "φ" }, { "varphi", "φ" }, { "chi", "χ" }, { "psi", "ψ" }, { "omega", "ω" },
            { "Gamma", "Γ" }, { "Delta", "Δ" }, { "Theta", "Θ" }, { "Lambda", "Λ" }, { "Xi", "Ξ" }, { "Pi", "Π" }, { "Sigma", "Σ" }, { "Phi", "Φ" }, { "Psi", "Ψ" }, { "Omega", "Ω" },
            { "times", "×" }, { "cdot", "·" }, { "pm", "±" }, { "mp", "∓" }, { "div", "÷" }, { "approx", "≈" }, { "sim", "~" }, { "neq", "≠" }, { "ne", "≠" },
            { "leq", "≤" }, { "le", "≤" }, { "geq", "≥" }, { "ge", "≥" }, { "ll", "≪" }, { "gg", "≫" }, { "infty", "∞" }, { "propto", "∝" }, { "partial", "∂" },
            { "rightarrow", "→" }, { "to", "→" }, { "leftarrow", "←" }, { "leftrightarrow", "↔" }, { "rightleftharpoons", "⇌" }, { "Rightarrow", "⇒" },
            { "uparrow", "↑" }, { "downarrow", "↓" }, { "degree", "°" }, { "circ", "°" }, { "prime", "′" }, { "AA", "Å" }, { "angstrom", "Å" },
            { "sum", "∑" }, { "int", "∫" }, { "sqrt", "√" }, { "ldots", "…" }, { "cdots", "⋯" }, { "dots", "…" }, { "%", "%" }, { "&", "&" }, { "_", "_" }, { "#", "#" },
            { "{", "{" }, { "}", "}" }, { ",", "\u2009" }, { ";", " " }, { ":", " " }, { "!", "" }, { "quad", "\u2003" }, { "qquad", "\u2003\u2003" }, { " ", " " },
            { "left", "" }, { "right", "" }, { "big", "" }, { "Big", "" }, { "displaystyle", "" }, { "limits", "" }, { "ce", "" },
        };
        static readonly string[] TexOps = { "ln", "log", "lg", "exp", "sin", "cos", "tan", "cot", "sinh", "cosh", "tanh", "arcsin", "arccos", "arctan",
            "lim", "max", "min", "sup", "inf", "det", "arg", "deg", "gcd", "dim", "ker", "Pr" };
        static List<Dictionary<string, object>> TexRuns(string tex)
        {
            List<Dictionary<string, object>> runs = new List<Dictionary<string, object>>();
            int i = 0;
            TexPart(tex ?? "", ref i, runs, false, false, false, -1);
            return runs;
        }
        static void TexAdd(List<Dictionary<string, object>> runs, string text, bool italic, bool sup, bool sub)
        {
            if (text.Length == 0) return;
            Dictionary<string, object> last = runs.Count > 0 ? runs[runs.Count - 1] : null;
            if (last != null && (Json.Str(last, "i") != "") == italic && (Json.Str(last, "sup") != "") == sup && (Json.Str(last, "sub") != "") == sub)
            { last["text"] = Json.Str(last, "text") + text; return; }
            Dictionary<string, object> r = new Dictionary<string, object>();
            r["text"] = text;
            if (italic) r["i"] = 1; if (sup) r["sup"] = 1; if (sub) r["sub"] = 1;
            runs.Add(r);
        }
        // reads until the end, or until the closing brace of a group (depth >= 0); one item only with depth == -2
        static void TexPart(string s, ref int i, List<Dictionary<string, object>> runs, bool upright, bool sup, bool sub, int depth)
        {
            bool single = depth == -2;
            while (i < s.Length)
            {
                char c = s[i];
                if (c == '}') { i++; if (depth >= 0) return; continue; }
                if (c == '{') { i++; TexPart(s, ref i, runs, upright, sup, sub, 0); if (single) return; continue; }
                if (c == '^' || c == '_')
                {
                    i++;
                    while (i < s.Length && s[i] == ' ') i++;
                    TexPart(s, ref i, runs, upright, c == '^' || sup, c == '_' || sub, -2);
                    if (single) return;
                    continue;
                }
                if (c == '\\')
                {
                    int st = ++i;
                    if (i < s.Length && !char.IsLetter(s[i])) i++;
                    else while (i < s.Length && char.IsLetter(s[i])) i++;
                    string name = s.Substring(st, i - st);
                    if (name.Length > 0 && char.IsLetter(name[0])) while (i < s.Length && s[i] == ' ') i++;   // TeX drops spaces after a control word
                    string sym;
                    if (name == "frac" || name == "dfrac" || name == "tfrac")
                    {
                        TexAdd(runs, "(", false, sup, sub); TexPart(s, ref i, runs, upright, sup, sub, -2);
                        TexAdd(runs, ")/(", false, sup, sub); TexPart(s, ref i, runs, upright, sup, sub, -2);
                        TexAdd(runs, ")", false, sup, sub);
                    }
                    else if (name == "mathrm" || name == "text" || name == "textrm" || name == "rm" || name == "mathbf" || name == "textbf" || name == "operatorname" || name == "mbox" || name == "mathsf")
                    {
                        if (name == "rm") upright = true;
                        else TexPart(s, ref i, runs, true, sup, sub, -2);
                    }
                    else if (name == "mathit" || name == "textit") TexPart(s, ref i, runs, false, sup, sub, -2);
                    else if (TexSym.TryGetValue(name, out sym)) TexAdd(runs, sym, false, sup, sub);
                    else if (Array.IndexOf(TexOps, name) >= 0) TexAdd(runs, name + "\u2009", false, sup, sub);   // ln K, sin x
                    else TexAdd(runs, name, false, sup, sub);
                    if (single) return;
                    continue;
                }
                i++;
                if (c == '~') c = ' ';
                else if (c == '-') c = '\u2212';
                bool letter = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');
                TexAdd(runs, c.ToString(), letter && !upright, sup, sub);
                if (single) return;
            }
        }

        static string RunProps(Dictionary<string, object> r) { return RunProps(r, ""); }
        static string RunProps(Dictionary<string, object> r, string extra)
        {
            // order as the schema wants it: rFonts, b, i, strike, color, sz, u, shd, vertAlign
            StringBuilder p = new StringBuilder();
            bool code = Json.Str(r, "code") != "";
            if (code) p.Append("<w:rFonts w:ascii=\"Consolas\" w:hAnsi=\"Consolas\" w:cs=\"Consolas\"/>");
            if (Json.Str(r, "b") != "" || extra.Contains("<w:b/>")) p.Append("<w:b/>");
            if (Json.Str(r, "i") != "" || extra.Contains("<w:i/>")) p.Append("<w:i/>");
            if (Json.Str(r, "s") != "") p.Append("<w:strike/>");
            string color = Json.Str(r, "color").ToUpperInvariant();   // font colour (D27)
            if (Regex.IsMatch(color, "^[0-9A-F]{6}$")) p.Append("<w:color w:val=\"" + color + "\"/>");
            if (code) p.Append("<w:sz w:val=\"21\"/>");
            if (Json.Str(r, "u") != "") p.Append("<w:u w:val=\"single\"/>");
            if (code) p.Append("<w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"F3F4F6\"/>");
            if (Json.Str(r, "sub") != "") p.Append("<w:vertAlign w:val=\"subscript\"/>");
            else if (Json.Str(r, "sup") != "") p.Append("<w:vertAlign w:val=\"superscript\"/>");
            return p.Length > 0 ? "<w:rPr>" + p + "</w:rPr>" : "";
        }
        static string Run(string text, string rprInner) { return TextRuns(text, rprInner.Length > 0 ? "<w:rPr>" + rprInner + "</w:rPr>" : ""); }
        // text with line breaks and tabs as Word wants them
        static string TextRuns(string text, string rpr)
        {
            StringBuilder s = new StringBuilder();
            string[] lines = text.Replace("\r", "").Split('\n');
            for (int i = 0; i < lines.Length; i++)
            {
                if (i > 0) s.Append("<w:r>" + rpr + "<w:br/></w:r>");
                string[] parts = lines[i].Split('\t');
                for (int k = 0; k < parts.Length; k++)
                {
                    if (k > 0) s.Append("<w:r>" + rpr + "<w:tab/></w:r>");
                    if (parts[k].Length > 0) s.Append("<w:r>" + rpr + "<w:t xml:space=\"preserve\">" + X(parts[k]) + "</w:t></w:r>");
                }
            }
            return s.ToString();
        }
        static string X(string s)
        {
            if (string.IsNullOrEmpty(s)) return "";
            StringBuilder b = new StringBuilder(s.Length);
            foreach (char c in s)
            {
                if (c == '&') b.Append("&amp;"); else if (c == '<') b.Append("&lt;"); else if (c == '>') b.Append("&gt;"); else if (c == '"') b.Append("&quot;");
                else if (c < 0x20 && c != '\t' && c != '\n' && c != '\r') continue;
                else if (c == '￾' || c == '￿') continue;
                else b.Append(c);
            }
            return b.ToString();
        }
    }
}
