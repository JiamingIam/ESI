using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;

namespace ResearchWorkspace
{
    // One portable catalog per manuscript; data directories and filenames survive display-name changes.
    internal sealed class CompoundArchive
    {
        readonly string root;
        public string RelativeRoot { get; private set; }
        public CompoundArchive(RwProject project)
        {
            root = Path.Combine(project.Dir, "Compound Archive", Path.GetFileName(project.DocumentName));
            SafePath(project.Dir, root);
            RelativeRoot = project.Rel(root);
        }

        static void SafePath(string parent, string path)
        {
            parent = Path.GetFullPath(parent).TrimEnd('\\');
            path = Path.GetFullPath(path);
            if (!path.StartsWith(parent + "\\", StringComparison.OrdinalIgnoreCase))
                throw new IOException("Invalid archive path.");
            while (!string.Equals(path, parent, StringComparison.OrdinalIgnoreCase))
            {
                if ((Directory.Exists(path) || File.Exists(path)) && (File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
                    throw new IOException("A linked folder cannot be used for archive storage.");
                path = Path.GetDirectoryName(path);
            }
        }

        string Inside(string rel)
        {
            if (string.IsNullOrEmpty(rel) || rel.IndexOf(':') >= 0 || Path.IsPathRooted(rel)) throw new IOException("Invalid archive path.");
            string path = Path.GetFullPath(Path.Combine(root, rel));
            SafePath(root, path);
            return path;
        }

        internal Dictionary<string, object> Read()
        {
            string file = Inside("catalog.json");
            if (!File.Exists(file)) return Json.Read("{\"version\":1,\"revision\":0,\"compounds\":[],\"links\":[]}");
            byte[] bytes = NativeSync.ReadFileShared(file);
            var catalog = Json.Read(Encoding.UTF8.GetString(bytes));
            if (Json.Int(catalog, "version") != 1 || !catalog.ContainsKey("compounds") || !catalog.ContainsKey("links"))
                throw new InvalidDataException("Unrecognized compound catalog.");
            return catalog;
        }

        internal int Save(Dictionary<string, object> catalog, int expected)
        {
            Directory.CreateDirectory(root);
            using (FileStream gate = new FileStream(Inside("catalog.lock"), FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None))
            {
                if (Json.Int(Read(), "revision") != expected) throw new IOException("档案已在其他窗口更新，请重新打开。 / Reopen the updated catalog.");
                int revision = checked(expected + 1);
                foreach (var compound in Json.List(catalog, "compounds")) StoreThumbnail(compound);
                catalog["revision"] = revision;
                catalog["version"] = 1;
                string file = Inside("catalog.json"), temp = Inside(Guid.NewGuid().ToString("N") + ".tmp");
                try
                {
                    File.WriteAllText(temp, Json.Write(catalog), new UTF8Encoding(false));
                    if (File.Exists(file)) File.Replace(temp, file, Inside("catalog.previous.json"));
                    else File.Move(temp, file);
                }
                finally { if (File.Exists(temp)) File.Delete(temp); }
                return revision;
            }
        }

        void StoreThumbnail(Dictionary<string, object> compound)
        {
            string thumb = Json.Str(compound, "thumb"), prefix = "data:image/png;base64,";
            if (!thumb.StartsWith(prefix, StringComparison.Ordinal)) return;
            Guid id;
            if (thumb.Length > 300000 || !Guid.TryParseExact(Json.Str(compound, "id"), "D", out id))
                throw new InvalidDataException("Invalid structure thumbnail.");
            string rel = "structures/" + id.ToString() + ".png";
            string file = Inside(rel);
            if (!File.Exists(file))
            {
                Directory.CreateDirectory(Path.GetDirectoryName(file));
                byte[] bytes = Convert.FromBase64String(thumb.Substring(prefix.Length));
                if (bytes.Length < 24 || bytes[0] != 137 || bytes[1] != 80 || bytes[2] != 78 || bytes[3] != 71)
                    throw new InvalidDataException("Invalid PNG thumbnail.");
                string temp = Inside(Guid.NewGuid().ToString("N") + ".tmp");
                try { File.WriteAllBytes(temp, bytes); File.Move(temp, file); }
                finally { if (File.Exists(temp)) File.Delete(temp); }
            }
            compound["thumb"] = rel;
        }

        public IEnumerable<string> RunsWithRawData()
        {
            string path = Inside("measurements");
            if (!Directory.Exists(path)) yield break;
            foreach (string child in Directory.EnumerateDirectories(path))
            {
                string run = Path.GetFileName(child);
                Guid id;
                if (Guid.TryParseExact(run, "D", out id) && Files(run).Any(f => Json.Str(f, "role") == "raw")) yield return run;
            }
        }

        static string Text(string value)
        {
            return ObjectInfo.EscapeMd(value).Replace("<", "&lt;").Replace(">", "&gt;");
        }
        static string Link(string rel)
        {
            return string.Join("/", rel.Replace('\\','/').Split('/').Select(Uri.EscapeDataString));
        }
        // A normal Markdown index can be shared or read without ESI, alongside the original files.
        public void WriteIndex()
        {
            using (FileStream gate = new FileStream(Inside("catalog.lock"), FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None))
            {
                var md = new StringBuilder("# 化合物结构目录 · Compound archive\n\n");
                foreach (var c in Json.List(Read(), "compounds"))
                {
                    md.AppendLine("## " + Text(Json.Str(c, "label"))).AppendLine();
                    string thumb = Json.Str(c, "thumb");
                    if (thumb.StartsWith("structures/", StringComparison.Ordinal)) md.AppendLine("![](" + Link(thumb) + ")").AppendLine();
                    md.AppendLine(Text(Json.Str(c, "notes")));
                    foreach (var b in Json.List(c, "batches"))
                    {
                        md.AppendLine("### " + Text(Json.Str(b, "name"))).AppendLine();
                        var runs = Json.List(b, "runs");
                        object states;
                        var values = b.TryGetValue("states", out states) ? states as Dictionary<string, object> : null;
                        foreach (string technique in new[] { "¹H NMR", "¹³C NMR", "LC–MS" }.Union(values == null ? Enumerable.Empty<string>() : values.Keys.AsEnumerable()))
                            if (!runs.Any(r => Json.Str(r, "type") == technique))
                                md.AppendLine("- " + Text(technique) + " — " + (Json.Str(values, technique) == "unmeasured" ? "未测 / not measured" : "待确认 / unconfirmed"));
                        foreach (var run in runs)
                        {
                            md.AppendLine("- " + Text(Json.Str(run, "type")) + " · " + Text(Json.Str(run, "name")));
                            foreach (var f in Files(Json.Str(run, "id")))
                                md.AppendLine("  - " + Json.Str(f, "role") + " · [" + Text(Json.Str(f, "name")) + "](" + Link(Json.Str(f, "path").Substring(root.Length + 1)) + ")");
                        }
                        md.AppendLine();
                    }
                }
                string index = Inside("Index.md"), stage = Inside(Guid.NewGuid().ToString("N") + ".tmp");
                try
                {
                    File.WriteAllText(stage, md.ToString(), new UTF8Encoding(false));
                    if (File.Exists(index)) File.Replace(stage, index, null); else File.Move(stage, index);
                }
                finally { if (File.Exists(stage)) File.Delete(stage); }
            }
        }

        string RunPath(string run)
        {
            Guid id;
            if (!Guid.TryParseExact(run, "D", out id)) throw new IOException("Invalid measurement.");
            return Inside(Path.Combine("measurements", id.ToString()));
        }

        internal void AddFile(string run, string role, string source)
        {
            if (!new[] { "raw", "processed", "preview", "other" }.Contains(role)) throw new IOException("Unknown file type.");
            string parent = Path.Combine(RunPath(run), role);
            SafePath(root, parent);
            source = Path.GetFullPath(source).TrimEnd('\\');
            if (string.IsNullOrEmpty(Path.GetFileName(source)) ||
                (parent + "\\").StartsWith(source + "\\", StringComparison.OrdinalIgnoreCase))
                throw new IOException("Choose the experimental dataset folder.");
            Directory.CreateDirectory(parent);
            string key = Guid.NewGuid().ToString("N");
            string stage = Path.Combine(parent, "." + key);
            Directory.CreateDirectory(stage);
            try
            {
                CopyEntry(source, Path.Combine(stage, Path.GetFileName(source)));
                Directory.Move(stage, Path.Combine(parent, key));
            }
            finally { if (Directory.Exists(stage)) Directory.Delete(stage, true); }
        }

        static void CopyEntry(string source, string target)
        {
            var attrs = File.GetAttributes(source);
            if ((attrs & FileAttributes.ReparsePoint) != 0) throw new IOException("Dataset contains a linked file or directory.");
            if ((attrs & FileAttributes.Directory) == 0)
            {
                using (var input = new FileStream(source, FileMode.Open, FileAccess.Read, FileShare.Read))
                using (var output = new FileStream(target, FileMode.CreateNew, FileAccess.Write, FileShare.None)) input.CopyTo(output);
                return;
            }
            Directory.CreateDirectory(target);
            foreach (string child in Directory.EnumerateFileSystemEntries(source)) CopyEntry(child, Path.Combine(target, Path.GetFileName(child)));
        }

        internal IEnumerable<Dictionary<string, object>> Files(string run)
        {
            string dir = RunPath(run);
            foreach (string role in new[] { "raw", "processed", "preview", "other" })
            {
                string parent = Path.Combine(dir, role);
                SafePath(root, parent);
                if (!Directory.Exists(parent)) continue;
                foreach (string group in Directory.GetDirectories(parent).OrderBy(p => Directory.GetCreationTimeUtc(p)))
                {
                    Guid id;
                    if (!Guid.TryParseExact(Path.GetFileName(group), "N", out id)) continue;
                    SafePath(root, group);
                    foreach (string path in Directory.GetFileSystemEntries(group))
                    {
                        SafePath(root, path);
                        yield return new Dictionary<string, object> { { "id", id.ToString("N") }, { "role", role },
                            { "name", Path.GetFileName(path) }, { "directory", Directory.Exists(path) }, { "path", path } };
                    }
                }
            }
        }

        internal string Figure(string run, string id = null)
        {
            string dir = RunPath(run), path = Path.Combine(dir, "figure.txt");
            SafePath(root, path);
            if (id != null)
            {
                Directory.CreateDirectory(dir);
                NativeSync.WriteFileInPlace(path, Encoding.UTF8.GetBytes(id));
            }
            return File.Exists(path) ? File.ReadAllText(path) : "";
        }
    }
}
