// ESI (Editor Supporting Information) - a project is a plain folder. The Markdown file is the only source of truth for the text. C# 5.
// Format 1 (before 2026-11-15): <name>.md, project.json, objects\, data\, "对象清单 Objects.md", .rw\backups\.
// Format 2 (decision D22, Jenny's layout; new projects): <name>.md; NMR-<name>\{MNOVA-NMR-<name>, FID-NMR-<name>};
//   STRUCTURE-<name>\{CHEMDRAW-STRUCTURE-<name>, ORIGINAL-STRUCTURE-<name>}; IMAGE-<name>\ORIGINAL-IMAGE-<name>;
//   the program's own files (project.json, objects, backups, records) hidden: project.json and .rw\.
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace ResearchWorkspace
{
    public class RwProject : IDisposable
    {
        public const string FormatId = "research-workspace-project/1";
        public const string FormatV2 = "research-workspace-project/2";
        public string Dir { get; private set; }
        public string DocumentName { get; private set; }
        public string DocumentPath { get; private set; }
        public string Title { get; private set; }
        public bool V2 { get; private set; }
        // The name in the folder names (NMR-<Name> ...): the project's name when it was created.
        public string Name { get; private set; }
        // Page orientation of the document: "portrait" or "landscape" (D24); paper size and margins (D26). Used by the export.
        public string Orientation { get { return Page.Landscape ? "landscape" : "portrait"; } }
        public PageSetup Page = new PageSetup();
        public string InternalDir { get { return Path.Combine(Dir, ".rw"); } }
        public string ObjectsDir { get { return V2 ? Path.Combine(InternalDir, "objects") : Path.Combine(Dir, "objects"); } }
        public string OldObjectsDir { get { return Path.Combine(Dir, "objects"); } }
        public string NmrDir { get { return Path.Combine(Dir, "NMR-" + Name); } }
        public string MnovaDir { get { return Path.Combine(NmrDir, "MNOVA-NMR-" + Name); } }
        public string FidDir { get { return Path.Combine(NmrDir, "FID-NMR-" + Name); } }
        public string StructureDir { get { return Path.Combine(Dir, "STRUCTURE-" + Name); } }
        public string ChemDrawDir { get { return Path.Combine(StructureDir, "CHEMDRAW-STRUCTURE-" + Name); } }
        public string StructureOriginalDir { get { return Path.Combine(StructureDir, "ORIGINAL-STRUCTURE-" + Name); } }
        public string ImageDir { get { return Path.Combine(Dir, "IMAGE-" + Name); } }
        public string ImageOriginalDir { get { return Path.Combine(ImageDir, "ORIGINAL-IMAGE-" + Name); } }
        // Where raw NMR data is copied: FID-NMR-<name> (format 2) or data\ (format 1).
        public string DataDir { get { return V2 ? FidDir : Path.Combine(Dir, "data"); } }
        public string BackupDir { get { return Path.Combine(Dir, ".rw", "backups"); } }

        // Folder of the editable files of one kind (format 2).
        public string KindDir(string kind)
        {
            if (kind == "ChemDraw") return ChemDrawDir;
            if (kind == "Image") return ImageOriginalDir;
            if (DrawingAdapter.UsesStorage(kind)) return Path.Combine(Dir, kind + "-" + Name);
            return MnovaDir;
        }

        public string Rel(string path)
        {
            string p = Path.GetFullPath(path), d = Dir.TrimEnd('\\') + "\\";
            if (!p.StartsWith(d, StringComparison.OrdinalIgnoreCase)) return p;
            return p.Substring(d.Length).Replace('\\', '/');
        }

        public string Abs(string rel) { return Path.Combine(Dir, (rel ?? "").Replace('/', '\\')); }

        // A new figure's editable file in its kind's folder, named baseName (free name; the folder is created).
        public void AssignNativeFile(ObjectInfo o, string baseName, ISet<string> reserved = null)
        {
            if (!V2) return;
            string dir = KindDir(o.Kind);
            Directory.CreateDirectory(dir);
            string path = Naming.FreeFile(dir, baseName, ObjectInfo.ExtFor(o.Kind), null, reserved);
            o.NativeFile = Rel(path);
            o.NativeName = Path.GetFileName(path);
        }

        static void Hide(string path)
        {
            try
            {
                if (Directory.Exists(path)) new DirectoryInfo(path).Attributes |= FileAttributes.Hidden;
                else if (File.Exists(path)) File.SetAttributes(path, File.GetAttributes(path) | FileAttributes.Hidden);
            }
            catch (Exception ex) { Log.Write("project: could not hide " + path + ": " + ex.Message); }
        }
        public readonly Dictionary<string, ObjectInfo> Objects = new Dictionary<string, ObjectInfo>(StringComparer.OrdinalIgnoreCase);

        public sealed class DiskChange
        {
            public readonly string Text, Hash;
            public readonly bool LocalVersionWritten;
            internal readonly string PendingConflictPath;
            internal DiskChange(byte[] bytes, bool localVersionWritten = false, string pendingConflictPath = null)
            {
                Text = Decode(bytes);
                Hash = NativeSync.Sha1(bytes);
                LocalVersionWritten = localVersionWritten;
                PendingConflictPath = pendingConflictPath;
            }
        }
        public event Action<DiskChange> ExternalChange;

        sealed class DocumentResolution
        {
            public string Markdown, ExpectedDiskHash;
            public HashSet<string> PendingNames;
        }

        string documentHash;
        DocumentResolution resolution;
        DateTime lastBackup = DateTime.MinValue;
        FileSystemWatcher watcher;
        System.Windows.Forms.Timer debounce;

        // ---------- open / create ----------
        public static RwProject Open(string path)
        {
            string dir, doc = null, primary = null;
            if (Directory.Exists(path)) dir = path;
            else if (File.Exists(path))
            {
                dir = Path.GetDirectoryName(Path.GetFullPath(path));
                if (path.EndsWith(".md", StringComparison.OrdinalIgnoreCase)) doc = Path.GetFileName(path);
            }
            else throw new FileNotFoundException(path);
            RwProject p = new RwProject();
            p.Dir = Path.GetFullPath(dir).TrimEnd('\\');
            string pj = Path.Combine(p.Dir, "project.json");
            if (File.Exists(pj))
            {
                Dictionary<string, object> d = Json.Read(File.ReadAllText(pj, Encoding.UTF8));
                primary = Json.Str(d, "document");
                if (doc == null) doc = primary;
                p.Title = Json.Str(d, "title");
                p.V2 = Json.Str(d, "format") == FormatV2;
                p.Name = Json.Str(d, "name");
                p.Page = PageSetup.FromProject(d);
                object so; p.Styles = d.TryGetValue("styles", out so) ? so as Dictionary<string, object> : null;
            }
            if (string.IsNullOrEmpty(p.Name)) p.Name = Path.GetFileName(p.Dir);
            if (string.IsNullOrEmpty(doc) || !File.Exists(Path.Combine(p.Dir, doc)))
            {
                doc = Directory.GetFiles(p.Dir, "*.md").Select(f => Path.GetFileName(f))
                    .Where(n => !n.StartsWith(".") && n.IndexOf("Objects.md", StringComparison.OrdinalIgnoreCase) < 0)
                    .OrderBy(n => n, StringComparer.OrdinalIgnoreCase).FirstOrDefault();
            }
            if (doc == null) throw new FileNotFoundException("no Markdown document in " + p.Dir);
            p.DocumentName = doc;
            p.DocumentPath = Path.Combine(p.Dir, doc);
            if (string.IsNullOrEmpty(p.Title) || (!string.IsNullOrEmpty(primary) && !string.Equals(doc, primary, StringComparison.OrdinalIgnoreCase)))
                p.Title = Path.GetFileNameWithoutExtension(doc);
            p.LoadObjects();
            return p;
        }

        // mdPath comes from a save dialog: <parent>\<name>.md -> creates <parent>\<name>\<name>.md
        public static RwProject Create(string mdPath) { return Create(mdPath, null); }
        // styles: the text styles chosen as the default for new projects (D27), or null
        public static RwProject Create(string mdPath, Dictionary<string, object> styles) { return Create(mdPath, styles, false); }
        public static RwProject Create(string mdPath, Dictionary<string, object> styles, bool withOutline)
        {
            string name = Path.GetFileNameWithoutExtension(mdPath).Trim();
            if (name.Length == 0) throw new ArgumentException("empty name");
            string folderName = Naming.Sanitize(name);
            if (folderName.Length == 0) throw new ArgumentException("empty name");
            string dir = Path.Combine(Path.GetDirectoryName(mdPath), folderName);
            if (Directory.Exists(dir) && Directory.EnumerateFileSystemEntries(dir).Any())
                throw new IOException(Strings.F("dlg_project_exists", dir));
            Directory.CreateDirectory(dir);
            // format 2: the user's folders appear when the first figure needs them; the program's files are hidden
            string rw = Path.Combine(dir, ".rw");
            Directory.CreateDirectory(Path.Combine(rw, "objects"));
            Hide(rw);
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["format"] = FormatV2; d["app"] = Program.FullName + " " + Program.Version; d["created"] = DateTime.Now.ToString("s");
            d["title"] = name; d["name"] = folderName; d["document"] = folderName + ".md";
            if (styles != null && styles.Count > 0) d["styles"] = styles;
            string pj = Path.Combine(dir, "project.json");
            File.WriteAllText(pj, Json.Write(d), new UTF8Encoding(false));
            Hide(pj);
            string markdown = "# " + name + "\n\n";
            if (withOutline)
                markdown += "## General Information\n\n## Experimental Procedures\n\n## Compound Characterization\n\n## NMR Spectra\n\n";
            File.WriteAllText(Path.Combine(dir, folderName + ".md"), markdown, new UTF8Encoding(false));
            Log.Write("project created (format 2): " + dir);
            RwProject project = Open(dir);
            foreach (string assetFolder in new[] { project.MnovaDir, project.FidDir, project.ChemDrawDir, project.StructureOriginalDir, project.ImageOriginalDir })
                Directory.CreateDirectory(assetFolder);
            return project;
        }

        // The automatic Word writer runs off the UI thread. It uses its own view of the project and figure paths.
        internal RwProject SnapshotForExport()
        {
            var snapshot = new RwProject { Dir = Dir, DocumentName = DocumentName, DocumentPath = DocumentPath, Name = Name, Title = Title, Page = Page.Clone() };
            foreach (var entry in Objects) snapshot.Objects.Add(entry.Key, entry.Value.ForStaging(entry.Value.Dir));
            return snapshot;
        }

        // Page setup chosen in the document (orientation D24, paper and margins D26), kept in project.json (other entries
        // unchanged). project.json is hidden: File.WriteAllText cannot open hidden files, so it is rewritten in place.
        public void SetOrientation(string value)
        {
            PageSetup p = Page.Clone();
            p.Landscape = value == "landscape";
            SetPage(p);
        }
        public void SetPage(PageSetup value)
        {
            if (value == null || value.Same(Page)) return;
            Page = value;
            UpdateProjectFile(delegate(Dictionary<string, object> d) { Page.WriteTo(d); });
            Log.Write("project: page " + Page.Describe());
        }
        // The text styles chosen in the document (D27): kept as the page sends them.
        public Dictionary<string, object> Styles;
        public void SetStyles(Dictionary<string, object> value)
        {
            if (value == null) return;
            if (Styles != null && Json.Write(Styles) == Json.Write(value)) return;
            Styles = value;
            UpdateProjectFile(delegate(Dictionary<string, object> d) { d["styles"] = value; });
            Log.Write("project: text styles changed");
        }
        // rewrites project.json in place with one change (other entries unchanged; the file is hidden)
        void UpdateProjectFile(Action<Dictionary<string, object>> change)
        {
            string pj = Path.Combine(Dir, "project.json");
            Dictionary<string, object> d = File.Exists(pj) ? Json.Read(File.ReadAllText(pj, Encoding.UTF8)) : new Dictionary<string, object>();
            if (d == null) d = new Dictionary<string, object>();
            change(d);
            byte[] bytes = new UTF8Encoding(false).GetBytes(Json.Write(d));
            using (FileStream fs = new FileStream(pj, FileMode.OpenOrCreate, FileAccess.Write, FileShare.Read))
            {
                fs.SetLength(0);
                fs.Write(bytes, 0, bytes.Length);
            }
        }

        // ---------- the document ----------
        public string ReadDocument()
        {
            DiskChange version = ReadDiskVersion();
            AcceptDiskVersion(version);
            return version.Text;
        }

        internal string ReadDocumentForEditor(out bool hasPendingChoice)
        {
            string path = DocumentResolutionPath;
            if (File.Exists(path))
            {
                try
                {
                    var data = Json.Read(Decode(NativeSync.ReadFileSharedOnce(path)));
                    object markdown;
                    string expected = Json.Str(data, "expectedDiskHash");
                    if (!data.TryGetValue("markdown", out markdown) || !(markdown is string) ||
                        !Regex.IsMatch(expected, @"\A[0-9a-f]{40}\z"))
                        throw new IOException("Invalid document conflict choice.");
                    resolution = new DocumentResolution
                    {
                        Markdown = (string)markdown,
                        ExpectedDiskHash = expected,
                        PendingNames = new HashSet<string>(Json.List(data, "pending")
                            .Select(item => Json.Str(item, "name")), StringComparer.OrdinalIgnoreCase)
                    };
                }
                catch (Exception ex) { Log.Write("document: could not read pending choice: " + ex.Message); }
            }
            hasPendingChoice = resolution != null;
            if (!hasPendingChoice) return ReadDocument();
            documentHash = resolution.ExpectedDiskHash;
            try
            {
                // The selected draft is available even if the other program still has the document locked.
                var disk = new DiskChange(NativeSync.ReadFileSharedOnce(DocumentPath));
                // A newly edited disk version must still go through the usual conflict prompt.
                if (disk.Text == resolution.Markdown) AcceptDiskVersion(disk);
            }
            catch (IOException ex) { Log.Write("document: pending choice loaded before disk verification: " + ex.Message); }
            catch (UnauthorizedAccessException ex) { Log.Write("document: pending choice loaded before disk verification: " + ex.Message); }
            return resolution.Markdown;
        }

        internal DiskChange ReadDiskVersion() { return new DiskChange(NativeSync.ReadFileShared(DocumentPath)); }
        internal DiskChange ReadKnownDiskVersion()
        {
            DiskChange version = ReadDiskVersion();
            if (version.Hash != documentHash || resolution != null || PendingReplacements().Any())
                throw new IOException(Strings.T("import_project_changed"));
            return version;
        }
        internal DiskChange PendingDiskVersion()
        {
            if (!File.Exists(DocumentPath)) return null;
            DiskChange version = ReadDiskVersion();
            return version.Hash == documentHash ? null : version;
        }
        public void AcceptDiskVersion(DiskChange version) { documentHash = version.Hash; }

        static string Decode(byte[] b)
        {
            int start = (b.Length >= 3 && b[0] == 0xEF && b[1] == 0xBB && b[2] == 0xBF) ? 3 : 0;
            return Encoding.UTF8.GetString(b, start, b.Length - start);
        }

        // Atomic write (temporary file, then replace) with a backup of the previous version now and then.
        public bool WriteDocument(string markdown, out string error, out DiskChange conflict)
        {
            return WriteDocument(markdown, out error, out conflict, File.Replace);
        }

        internal bool WriteDocument(string markdown, out string error, out DiskChange conflict,
            Action<string, string, string, bool> replaceFile)
        {
            error = null;
            conflict = null;
            byte[] data = new UTF8Encoding(false).GetBytes(markdown);
            string hash = NativeSync.Sha1(data);
            string tmp = Path.Combine(Dir, Guid.NewGuid().ToString("N") + ".rwtmp");
            bool written = false;
            string replacedPath = null;
            string verifyingPath = null;
            try
            {
                File.WriteAllBytes(tmp, data);
                for (int attempt = 0; ; attempt++)
                {
                    try
                    {
                        // After a successful replace, retry checking the displaced file without replacing again.
                        if (!written)
                        {
                            if (resolution != null && resolution.Markdown != markdown)
                                StoreConflictChoice(markdown, documentHash, resolution.PendingNames);
                            foreach (string pending in PendingReplacements())
                            {
                                if (resolution != null && resolution.PendingNames.Contains(Path.GetFileName(pending))) continue;
                                verifyingPath = pending;
                                conflict = VerifyReplacement(pending);
                                verifyingPath = null;
                                if (conflict != null) return false;
                            }
                            if (!File.Exists(DocumentPath)) File.Move(tmp, DocumentPath);
                            else
                            {
                                DiskChange beforeReplace = new DiskChange(NativeSync.ReadFileSharedOnce(DocumentPath));
                                if (beforeReplace.Hash != documentHash)
                                {
                                    conflict = beforeReplace;
                                    return false;
                                }
                                if (resolution == null || beforeReplace.Hash != hash)
                                {
                                    // Keep the expected hash with the displaced bytes so another save can verify them after reopening.
                                    string backup = BackupName("pending." + beforeReplace.Hash, true);
                                    replaceFile(tmp, DocumentPath, backup, true);
                                    replacedPath = backup;
                                }
                            }
                            documentHash = hash;
                            written = true;
                        }
                        if (resolution != null)
                        {
                            if (resolution.ExpectedDiskHash != hash)
                                StoreConflictChoice(markdown, hash, resolution.PendingNames);
                            CompleteDocumentResolution();
                        }
                        if (replacedPath != null)
                        {
                            verifyingPath = replacedPath;
                            conflict = VerifyReplacement(replacedPath);
                            verifyingPath = null;
                        }
                        break;
                    }
                    catch (IOException)
                    {
                        if (attempt >= 8 || (!written && !File.Exists(tmp))) throw;
                    }
                    catch (UnauthorizedAccessException)
                    {
                        if (attempt >= 8 || (!written && !File.Exists(tmp))) throw;
                    }
                    Thread.Sleep(150);
                }
                documentHash = hash;
                return true;
            }
            catch (Exception ex)
            {
                if (verifyingPath == null) error = Strings.F("status_save_failed", ex.Message);
                else error = Strings.F(replacedPath == null ? "status_previous_save_verification" : "status_save_verification",
                    verifyingPath, ex.Message);
                Log.Write("document: save incomplete: " + error);
                return false;
            }
            finally { try { File.Delete(tmp); } catch { } }
        }

        static string ExtendedPath(string path)
        {
            path = Path.GetFullPath(path);
            if (path.StartsWith(@"\\?\", StringComparison.Ordinal)) return path;
            if (path.StartsWith(@"\\", StringComparison.Ordinal)) return @"\\?\UNC\" + path.Substring(2);
            return @"\\?\" + path;
        }

        string BackupPrefix()
        {
            return NativeSync.Sha1(Encoding.UTF8.GetBytes(DocumentName.ToUpperInvariant())).Substring(0, 8) + ".";
        }

        string BackupName(string tag, bool sibling = false)
        {
            return Path.Combine(ExtendedPath(sibling ? Dir : BackupDir),
                BackupPrefix() + Guid.NewGuid().ToString("N") + "." + tag + (sibling ? ".rwbak" : ".md"));
        }

        IEnumerable<string> PendingReplacements()
        {
            string prefix = BackupPrefix();
            var name = new Regex(@"\A" + Regex.Escape(prefix) + @"[0-9a-f]{32}\.pending\.[0-9a-f]{40}\.rwbak\z",
                RegexOptions.IgnoreCase);
            return Directory.GetFiles(ExtendedPath(Dir), prefix + "*.pending.*.rwbak")
                .Where(path => name.IsMatch(Path.GetFileName(path)));
        }

        DiskChange VerifyReplacement(string pending)
        {
            string name = Path.GetFileNameWithoutExtension(pending);
            string expected = name.Substring(name.LastIndexOf('.') + 1);
            var displaced = new DiskChange(NativeSync.ReadFileSharedOnce(pending), true, pending);
            if (!string.Equals(displaced.Hash, expected, StringComparison.OrdinalIgnoreCase)) return displaced;
            string verified = BackupName("replaced", true);
            File.Move(pending, verified);
            KeepPeriodicBackup(verified);
            return null;
        }

        string DocumentResolutionPath { get { return Path.Combine(ExtendedPath(Dir), BackupPrefix() + "resolution.rwchoice"); } }

        internal bool HasDocumentResolution { get { return resolution != null; } }

        internal bool RememberConflictChoice(DiskChange conflict, string selected)
        {
            if (conflict.PendingConflictPath == null && resolution == null) return true;
            var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            if (resolution != null) names.UnionWith(resolution.PendingNames);
            if (conflict.PendingConflictPath != null) names.Add(Path.GetFileName(conflict.PendingConflictPath));
            string expected = conflict.LocalVersionWritten ? documentHash : conflict.Hash;
            try
            {
                StoreConflictChoice(selected, expected, names);
                return true;
            }
            catch (Exception ex)
            {
                Log.Write("document: could not retain conflict choice: " + ex.Message);
                return false;
            }
        }

        void StoreConflictChoice(string selected, string expected, HashSet<string> names)
        {
            string path = DocumentResolutionPath;
            string temp = path + "." + Guid.NewGuid().ToString("N") + ".rwtmp";
            try
            {
                var data = new Dictionary<string, object>
                {
                    { "markdown", selected }, { "expectedDiskHash", expected },
                    { "pending", names.Select(name => new Dictionary<string, object> { { "name", name } }).ToArray() }
                };
                File.WriteAllText(temp, Json.Write(data), new UTF8Encoding(false));
                if (File.Exists(path)) File.Replace(temp, path, null, true);
                else File.Move(temp, path);
                resolution = new DocumentResolution { Markdown = selected, ExpectedDiskHash = expected, PendingNames = names };
            }
            finally { try { File.Delete(temp); } catch { } }
        }

        void CompleteDocumentResolution()
        {
            // The selected Markdown has been committed. Now retire the acknowledged recovery markers.
            foreach (string pending in PendingReplacements())
            {
                if (!resolution.PendingNames.Contains(Path.GetFileName(pending))) continue;
                string archived = BackupName("replaced", true);
                File.Move(pending, archived);
                Log.Write("document: concurrent replacement preserved at " + ArchiveBackup(archived, "replaced"));
            }
            File.Delete(DocumentResolutionPath);
            resolution = null;
        }

        string ArchiveBackup(string backup, string tag)
        {
            try
            {
                Directory.CreateDirectory(ExtendedPath(BackupDir));
                string archived = BackupName(tag);
                File.Move(backup, archived);
                return archived;
            }
            catch (Exception ex) { Log.Write("document: could not archive backup at " + backup + ": " + ex.Message); }
            return backup;
        }
        // The old filename uses the source machine's calendar. Era years can be shorter than four digits.
        static readonly Regex LegacyBackupName = new Regex(
            @"\A.*\.(?!0{2,5}[0-9]{4}-)[0-9]{2,5}(?:0[1-9]|1[0-3])(?:0[1-9]|[12][0-9]|3[01])-(?:[01][0-9]|2[0-3])[0-5][0-9][0-5][0-9]\.md\z",
            RegexOptions.IgnoreCase);

        void KeepPeriodicBackup(string backup)
        {
            try
            {
                DateTime now = DateTime.UtcNow;
                if ((now - lastBackup).TotalMinutes < 10) { File.Delete(backup); return; }
                // File.Replace and File.Move retain the original Markdown's timestamps.
                File.SetLastWriteTimeUtc(backup, now);
                if (ArchiveBackup(backup, "save") == backup)
                {
                    string fallback = BackupName("save", true);
                    File.Move(backup, fallback);
                    Log.Write("document: periodic backup retained at " + fallback);
                }
                lastBackup = now;
                var snapshots = Directory.GetFiles(ExtendedPath(Dir), "*.save.rwbak")
                    .Where(path => Regex.IsMatch(Path.GetFileName(path), @"\A[0-9a-f]{8}\.[0-9a-f]{32}\.save\.rwbak\z", RegexOptions.IgnoreCase)).ToList();
                try
                {
                    snapshots.AddRange(Directory.GetFiles(ExtendedPath(BackupDir), "*.md").Where(path =>
                        path.EndsWith(".save.md", StringComparison.OrdinalIgnoreCase) || LegacyBackupName.IsMatch(Path.GetFileName(path))));
                }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
                // Old backups were already sorted by UTC write time, which survives a change of region.
                foreach (string snapshot in snapshots.OrderByDescending(File.GetLastWriteTimeUtc).Skip(30))
                {
                    try { File.Delete(snapshot); } catch { }
                }
            }
            catch (Exception ex) { Log.Write("document: backup failed: " + ex.Message); }
        }

        // Keep a copy of a version that is about to be replaced (used when the user resolves a conflict).
        public bool BackupText(string text, string tag)
        {
            try
            {
                string backup = BackupName(tag, true);
                File.WriteAllText(backup, text, new UTF8Encoding(false));
                ArchiveBackup(backup, tag);
                return true;
            }
            catch (Exception ex) { Log.Write("document: backup failed: " + ex.Message); }
            return false;
        }

        // Before a figure takes another version (from Word): a copy of all its files in .rw\backups\objects (never lost).
        public string BackupObject(ObjectInfo o, string tag)
        {
            string dir = Path.Combine(InternalDir, "backups", "objects", o.DirName + "-" + DateTime.Now.ToString("yyyyMMdd-HHmmss") + "-" + Guid.NewGuid().ToString("N") + "-" + tag);
            Directory.CreateDirectory(dir);
            foreach (string f in Directory.GetFiles(o.Dir)) File.Copy(f, Path.Combine(dir, Path.GetFileName(f)), true);
            if (File.Exists(o.NativePath)) File.Copy(o.NativePath, Path.Combine(dir, Path.GetFileName(o.NativePath)), true);
            return dir;
        }

        // ---------- watching for edits by other programs ----------
        public void StartWatching(ISynchronizeInvoke ui)
        {
            debounce = new System.Windows.Forms.Timer();
            debounce.Interval = 700;
            debounce.Tick += delegate { debounce.Stop(); CheckExternal(); };
            watcher = new FileSystemWatcher(Dir);
            watcher.IncludeSubdirectories = false;
            watcher.NotifyFilter = NotifyFilters.LastWrite | NotifyFilters.FileName | NotifyFilters.Size;
            watcher.SynchronizingObject = ui;
            FileSystemEventHandler onChange = delegate(object s, FileSystemEventArgs e) { if (Same(e.FullPath)) { debounce.Stop(); debounce.Start(); } };
            watcher.Changed += onChange;
            watcher.Created += onChange;
            watcher.Renamed += delegate(object s, RenamedEventArgs e) { if (Same(e.FullPath)) { debounce.Stop(); debounce.Start(); } };
            watcher.EnableRaisingEvents = true;
        }

        // the folder came back (restored after being moved or deleted): watch it again
        public void Rewatch(ISynchronizeInvoke ui) { Dispose(); StartWatching(ui); }

        bool Same(string p) { return string.Equals(Path.GetFullPath(p), DocumentPath, StringComparison.OrdinalIgnoreCase); }

        internal void CheckExternal()
        {
            try
            {
                DiskChange version = PendingDiskVersion();
                if (version == null) return;
                Log.Write("document: changed by another program");
                Action<DiskChange> ev = ExternalChange;
                if (ev != null) ev(version);
            }
            catch (Exception ex) { Log.Write("document: external check failed: " + ex.Message); }
        }

        public void Dispose()
        {
            if (watcher != null) { watcher.EnableRaisingEvents = false; watcher.Dispose(); watcher = null; }
            if (debounce != null) { debounce.Stop(); debounce.Dispose(); debounce = null; }
        }

        // ---------- objects ----------
        public void LoadObjects()
        {
            Objects.Clear();
            foreach (string root in new string[] { OldObjectsDir, Path.Combine(InternalDir, "objects") })
            {
                if (!Directory.Exists(root)) continue;
                foreach (string d in Directory.GetDirectories(root))
                {
                    if (!File.Exists(Path.Combine(d, "object.json"))) continue;
                    try { ObjectInfo o = ObjectInfo.Load(d, Dir); Objects[o.Id] = o; }
                    catch (Exception ex) { Log.Write("project: skipped object folder " + d + ": " + ex.Message); }
                }
            }
        }

        public ObjectInfo FindObject(string id, string src)
        {
            ObjectInfo o;
            if (!string.IsNullOrEmpty(id) && Objects.TryGetValue(id, out o)) return o;
            if (string.IsNullOrEmpty(src)) return null;
            string s = Uri.UnescapeDataString(src).Replace('\\', '/');
            int q = s.IndexOf('?'); if (q >= 0) s = s.Substring(0, q);
            Match m = Regex.Match(s, @"objects/([^/]+)/");
            if (!m.Success) return null;
            foreach (ObjectInfo x in Objects.Values) if (string.Equals(x.DirName, m.Groups[1].Value, StringComparison.OrdinalIgnoreCase)) return x;
            return null;
        }

        public string NextCaption(int reserved = 0)
        {
            int max = 0;
            foreach (ObjectInfo o in Objects.Values)
            {
                Match m = Regex.Match(o.Caption ?? "", @"^Figure\s+(\d+)$");
                if (m.Success) max = Math.Max(max, int.Parse(m.Groups[1].Value));
            }
            return "Figure " + (max + 1 + reserved);
        }

        public ObjectInfo NewObject(string caption, bool createDirectory = true)
        {
            ObjectInfo o = new ObjectInfo();
            o.Id = Guid.NewGuid().ToString();
            o.Caption = caption;
            o.DirName = ObjectInfo.SafeName(caption) + "_" + o.ShortId;
            o.Dir = Path.Combine(ObjectsDir, o.DirName);
            o.ProjectDir = Dir;
            o.Layout = V2 ? 2 : 1;
            o.Created = DateTime.Now.ToString("s");
            if (createDirectory) Directory.CreateDirectory(o.Dir);
            return o;
        }

        public void AddObject(ObjectInfo o) { Objects[o.Id] = o; }

        // A figure copied inside the document becomes an independent object: a full copy of its folder with a new id.
        // copyOle writes object.ole (the caller may copy it from an open storage); null = plain file copy.
        internal ObjectInfo PrepareDuplicate(ObjectInfo src, string newId, string newDirName, Action<string> copyOle,
            string stage, List<KeyValuePair<string, string>> files, ISet<string> reserved)
        {
            Guid g;
            if (!Guid.TryParseExact(newId, "D", out g) || Objects.ContainsKey(newId)) throw new ArgumentException("bad id " + newId);
            if (string.IsNullOrEmpty(newDirName) || newDirName.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || newDirName.Contains(".."))
                throw new ArgumentException("bad folder name " + newDirName);
            // the copy's own files go next to the original's (format 1: objects\, format 2: .rw\objects\)
            string dir = Path.Combine(Path.GetDirectoryName(src.Dir), newDirName);
            if (Directory.Exists(dir) || !reserved.Add(dir)) throw new IOException("folder exists: " + dir);
            foreach (string f in Directory.GetFiles(src.Dir))
            {
                string name = Path.GetFileName(f);
                if (name.EndsWith(".tmp", StringComparison.OrdinalIgnoreCase) || name.EndsWith(".rwtmp", StringComparison.OrdinalIgnoreCase) || name.EndsWith(".bak", StringComparison.OrdinalIgnoreCase)) continue;
                string staged = Path.Combine(stage, name);
                if (name.Equals("object.ole", StringComparison.OrdinalIgnoreCase) && copyOle != null) copyOle(staged);
                else File.Copy(f, staged);
                File.SetAttributes(staged, File.GetAttributes(staged) & ~FileAttributes.ReadOnly);
            }
            ObjectInfo o = ObjectInfo.Load(stage, Dir);
            o.Id = newId; o.DirName = newDirName;
            o.WordConflictOf = o.WordConflictHash = "";
            o.Created = DateTime.Now.ToString("s");
            if (o.Layout >= 2)
            {
                // format 2: the copy gets its own editable file ("S2-H (2).mnova"); raw data and originals are shared
                string folder = Path.GetDirectoryName(src.NativePath);
                string copy = Naming.FreeFile(folder, src.FileBase, Path.GetExtension(src.NativePath), null, reserved);
                reserved.Add(copy);
                string editable = Path.Combine(Path.GetDirectoryName(stage), Guid.NewGuid().ToString("N") + ".editable");
                File.Copy(src.NativePath, editable);
                File.SetAttributes(editable, File.GetAttributes(editable) & ~FileAttributes.ReadOnly);
                files.Add(new KeyValuePair<string, string>(editable, copy));
                o.NativeFile = Rel(copy); o.NativeName = Path.GetFileName(copy);
            }
            o.Touch("ESI (copy of " + src.Caption + ", " + src.ShortId + ")");
            o.Save();
            foreach (string staged in Directory.GetFiles(stage))
                files.Add(new KeyValuePair<string, string>(staged, Path.Combine(dir, Path.GetFileName(staged))));
            o.Dir = dir;
            return o;
        }

        public List<Dictionary<string, object>> EditorMeta()
        {
            List<Dictionary<string, object>> r = new List<Dictionary<string, object>>();
            foreach (ObjectInfo o in Objects.Values) r.Add(o.ToEditorMeta());
            return r;
        }

        // For other Markdown editors: which editable file belongs to which figure.
        public void WriteObjectList()
        {
            try
            {
                StringBuilder sb = new StringBuilder();
                sb.Append("# 对象清单 / Object list\n\n");
                sb.Append("正文里的每张图都有自己的专业文件；不开 ESI 时，用对应软件打开它、修改、保存即可。下次用 ESI 打开项目时，预览会自动更新。\n");
                sb.Append("Every figure has its own editable file. Without ESI, open it in its program, edit and save; the preview is refreshed the next time the project is opened in ESI.\n\n");
                string history = Path.Combine(BackupDir, "objects");
                var snapshots = (Directory.Exists(history) ? Directory.GetDirectories(history) : new string[0])
                    .Select(p => new { Path = p, Match = Regex.Match(Path.GetFileName(p), @"^(.+)-(\d{8}-\d{6})-[a-fA-F0-9]{32}-.+$") })
                    .Where(item => item.Match.Success).OrderByDescending(item => item.Match.Groups[2].Value, StringComparer.Ordinal)
                    .ThenBy(item => item.Path, StringComparer.Ordinal).ToLookup(item => item.Match.Groups[1].Value, StringComparer.OrdinalIgnoreCase);
                sb.Append("| 图 Figure | 名称 Name | 软件 App | 专业文件 Editable file | 原始数据 Project originals | 备份 Backups | 页数 Pages | 编号 ID |\n|---|---|---|---|---|---|---|---|\n");
                foreach (ObjectInfo o in Objects.Values.OrderBy(x => x.DirName, StringComparer.OrdinalIgnoreCase))
                {
                    var originals = new[] { o.OriginalFile }.Concat(o.RawCopies.Select(raw => raw.Rel))
                        .Where(p => !string.IsNullOrEmpty(p) && !Path.IsPathRooted(p)).Distinct(StringComparer.OrdinalIgnoreCase);
                    var backups = snapshots[o.DirName].Select(item => ObjectListLink(Rel(item.Path), item.Match.Groups[2].Value));
                    sb.Append("| ").Append(ObjectInfo.EscapeMd(o.Caption)).Append(" | ").Append(ObjectInfo.EscapeMd(o.Name))
                      .Append(" | ").Append(o.Kind).Append(" | ").Append(ObjectListLink(o.NativeLink, Path.GetFileName(o.NativeLink)))
                      .Append(" | ").Append(string.Join(", ", originals.Select(p => ObjectListLink(p, Path.GetFileName(p)))))
                      .Append(" | ").Append(string.Join(", ", backups))
                      .Append(" | ").Append(o.PageCount > 1 ? o.PageCount.ToString() : "1").Append(" | ").Append(o.Id).Append(" |\n");
                }
                // format 2: the folders already say which file is which; the list stays with the program's files
                string path = V2 ? Path.Combine(InternalDir, "对象清单 Objects.md") : Path.Combine(Dir, "对象清单 Objects.md");
                Directory.CreateDirectory(Path.GetDirectoryName(path));
                byte[] data = new UTF8Encoding(false).GetBytes(sb.ToString());
                if (File.Exists(path) && NativeSync.Sha1(File.ReadAllBytes(path)) == NativeSync.Sha1(data)) return;
                NativeSync.WriteFileInPlace(path, data);
            }
            catch (Exception ex) { Log.Write("project: object list not written: " + ex.Message); }
        }

        // V2 keeps the index inside .rw; recorded asset paths are relative to the project root.
        string ObjectListLink(string relative, string label)
        {
            string url = string.Join("/", relative.Replace('\\', '/').Split('/').Select(Uri.EscapeDataString))
                .Replace("(", "%28").Replace(")", "%29");
            return "[" + ObjectInfo.EscapeMd(label) + "](" + (V2 ? "../" : "") + url + ")";
        }
    }
}
