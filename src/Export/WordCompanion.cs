using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;

namespace ResearchWorkspace
{
    internal static class WordCompanion
    {
        static readonly Encoding Utf8 = new UTF8Encoding(false);

        internal static string SnapshotDirectory(RwProject project)
        {
            return Path.Combine(project.InternalDir, "exports", "automatic");
        }

        internal static string RecoveryDirectory(RwProject project)
        {
            return Path.Combine(project.InternalDir, "exports", "recovered");
        }

        internal static string Write(RwProject project, DocxWriter writer, string markdown, string diskHash, CancellationToken cancel,
            bool allowLockedAlternate = false, string skippedTarget = null)
        {
            cancel.ThrowIfCancellationRequested();
            string document = Path.GetFullPath(project.DocumentPath);
            if (!document.StartsWith(project.Dir.TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase) ||
                !Path.GetExtension(document).Equals(".md", StringComparison.OrdinalIgnoreCase))
                throw new IOException("The Markdown document is outside the project.");

            string stateDir = Path.Combine(project.InternalDir, "word-copies");
            string key = DocxReader.Fingerprint(Utf8.GetBytes(project.DocumentName.ToUpperInvariant()));
            string state = Path.Combine(stateDir, key + ".json");
            byte[] oldState = File.Exists(state) ? NativeSync.ReadFileSharedOnce(state) : null;
            Dictionary<string, object> owned = null;
            try { if (oldState != null) owned = Json.Read(Utf8.GetString(oldState)); }
            catch (ArgumentException) { }   // A lost ownership record cannot authorize replacing a Word file.
            catch (InvalidOperationException) { }
            if (NativeSync.Sha1(NativeSync.ReadFileSharedOnce(document)) != diskHash)
                throw new OperationCanceledException("The Markdown file changed.");

            string stage = Path.Combine(stateDir, Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(stage);
            try
            {
                string docx = Path.Combine(stage, "document.docx");
                writer.Write(docx);
                cancel.ThrowIfCancellationRequested();
                string expectedWord, target = FindTarget(document, owned, allowLockedAlternate, skippedTarget, out expectedWord);
                var preserved = Json.List(owned, "preserved");
                string oldName = Json.Str(owned, "file"), oldId = Json.Str(owned, "exportId");
                // An earlier Word copy may still be open or contain reviewer edits.
                if (IsExportId(oldId) && oldName.Length > 0 && Path.GetFileName(oldName) == oldName &&
                    !Path.GetFileName(target).Equals(oldName, StringComparison.OrdinalIgnoreCase) &&
                    File.Exists(Path.Combine(Path.GetDirectoryName(document), oldName)))
                    preserved.Add(new Dictionary<string, object> { { "exportId", oldId } });
                string md = Path.Combine(stage, "base.md"), manifest = Path.Combine(stage, "base.json"), stamp = Path.Combine(stage, "copy.json");
                File.WriteAllText(md, markdown, Utf8);
                File.WriteAllText(manifest, Json.Write(writer.SnapshotManifest(target)), Utf8);
                File.WriteAllText(stamp, Json.Write(new { file = Path.GetFileName(target), sha1 = WordImportFiles.HashFile(docx),
                    exportId = writer.ExportId, preserved }), Utf8);
                string snapshots = SnapshotDirectory(project), id = writer.ExportId;
                const int wordIndex = 2;
                var files = new[] {
                    new KeyValuePair<string, string>(md, Path.Combine(snapshots, id + ".md")),
                    new KeyValuePair<string, string>(manifest, Path.Combine(snapshots, id + ".json")),
                    new KeyValuePair<string, string>(docx, target),
                    new KeyValuePair<string, string>(stamp, state)
                };
                try
                {
                    WordImportFiles.Publish(stage, files, new[] { null, null, expectedWord, oldState == null ? null : NativeSync.Sha1(oldState) }, true, delegate
                    {
                        cancel.ThrowIfCancellationRequested();
                        if (NativeSync.Sha1(NativeSync.ReadFileSharedOnce(document)) != diskHash)
                            throw new OperationCanceledException("The Markdown file changed.");
                    });
                }
                catch (IOException ex)
                {
                    string recovered = RecoverAfterRollback(project, writer, markdown, stage, target, wordIndex, ex);
                    if (recovered != null)
                    {
                        Log.Write("automatic Word copy: preserved a concurrent Word edit at " + recovered);
                        if (skippedTarget != null) throw new IOException(Strings.F("word_copy_recovered", recovered), ex);
                        writer.ExportId = Guid.NewGuid().ToString("N");
                        try { return Write(project, writer, markdown, diskHash, cancel, allowLockedAlternate, target); }
                        catch (Exception retry) { throw new IOException(Strings.F("word_copy_recovered", recovered), retry); }
                    }
                    if (!allowLockedAlternate || skippedTarget != null || !CanTryAlternate(ex, target, expectedWord != null)) throw;
                    // Word may open or save the chosen file between target selection and publication.
                    return Write(project, writer, markdown, diskHash, cancel, true, target);
                }
                TrimSnapshots(snapshots, stateDir, Path.GetDirectoryName(document));
                return target;
            }
            finally { WordImportFiles.CleanStage(stage); }
        }

        // Once Word has seen the new document, its edit and the new export baseline must travel together.
        internal static string RecoverAfterRollback(RwProject project, DocxWriter writer, string markdown,
            string stage, string target, int wordIndex, IOException error)
        {
            var rollback = error as WordImportFiles.RollbackFailedException;
            if (rollback == null || !rollback.Targets.Contains(target, StringComparer.OrdinalIgnoreCase)) return null;
            string displaced = WordImportFiles.RollbackCopy(stage, wordIndex);
            bool movedOut = File.Exists(displaced);
            if (!movedOut && !File.Exists(target)) return null;
            string recovered = movedOut ? RecoveryFile(project.DocumentPath) : target;
            string retained = movedOut ? displaced : target;

            string recovery = Path.Combine(stage, "recovery");
            try
            {
                Directory.CreateDirectory(recovery);
                string md = Path.Combine(recovery, "recover.md"), manifest = Path.Combine(recovery, "recover.json");
                File.WriteAllText(md, markdown, Utf8);
                File.WriteAllText(manifest, Json.Write(writer.SnapshotManifest(recovered)), Utf8);
                string snapshots = RecoveryDirectory(project), id = writer.ExportId;
                var files = new[] {
                    new KeyValuePair<string, string>(md, Path.Combine(snapshots, id + ".md")),
                    new KeyValuePair<string, string>(manifest, Path.Combine(snapshots, id + ".json"))
                };
                WordImportFiles.Publish(recovery, files, new string[files.Length], false);
                if (movedOut) File.Move(displaced, recovered);
                string previous = WordImportFiles.Previous(stage, wordIndex);
                if (File.Exists(previous))
                {
                    retained = previous;
                    File.Move(previous, RecoveryFile(project.DocumentPath));
                }
                return recovered;
            }
            catch (IOException ex) { throw new IOException(Strings.F("word_copy_recovery_pending", retained), ex); }
            catch (UnauthorizedAccessException ex) { throw new IOException(Strings.F("word_copy_recovery_pending", retained), ex); }
            finally { if (Directory.Exists(recovery)) WordImportFiles.CleanStage(recovery); }
        }

        static string RecoveryFile(string document)
        {
            string stem = Path.Combine(Path.GetDirectoryName(document), Path.GetFileNameWithoutExtension(document));
            string target = stem + " (Word recovery).docx";
            for (int i = 2; File.Exists(target) || Directory.Exists(target); i++)
                target = stem + " (Word recovery " + i + ").docx";
            return target;
        }

        static string FindTarget(string document, Dictionary<string, object> owned, bool allowLockedAlternate, string skippedTarget, out string expectedHash)
        {
            string stem = Path.Combine(Path.GetDirectoryName(document), Path.GetFileNameWithoutExtension(document));
            string ownedName = Json.Str(owned, "file"), ownedHash = Json.Str(owned, "sha1");
            for (int i = 0; ; i++)
            {
                string suffix = i == 0 ? "" : i == 1 ? " (ESI)" : " (ESI " + i + ")";
                string path = stem + suffix + ".docx";
                if (path.Equals(skippedTarget, StringComparison.OrdinalIgnoreCase) || Directory.Exists(path)) continue;
                expectedHash = null;
                if (!File.Exists(path)) return path;
                if (!Path.GetFileName(path).Equals(ownedName, StringComparison.OrdinalIgnoreCase)) continue;
                if ((File.GetAttributes(path) & FileAttributes.ReadOnly) != 0) continue;
                try
                {
                    FileShare sharing = allowLockedAlternate ? FileShare.None : FileShare.ReadWrite | FileShare.Delete;
                    string current = NativeSync.Sha1(NativeSync.ReadFileSharedOnce(path, sharing));
                    if (current == ownedHash) { expectedHash = current; return path; }
                }
                catch (IOException ex) { if (!allowLockedAlternate || !IsLock(ex)) throw; }
            }
        }

        static bool IsLock(IOException error)
        {
            const int sharingViolation = 32, lockViolation = 33;
            int code = error.HResult & 0xffff;
            return code == sharingViolation || code == lockViolation;
        }

        static bool CanTryAlternate(IOException error, string target, bool replacing)
        {
            var changed = error as WordImportFiles.TargetChangedException;
            if (changed != null) return changed.Target.Equals(target, StringComparison.OrdinalIgnoreCase);
            if (replacing) return IsLock(error);
            const int fileExists = 80, alreadyExists = 183;
            int code = error.HResult & 0xffff;
            return (code == fileExists || code == alreadyExists) && File.Exists(target);
        }

        static bool IsExportId(string value)
        {
            Guid id;
            return Guid.TryParseExact(value, "N", out id);
        }

        static void TrimSnapshots(string path, string stateDir, string documentDir)
        {
            try
            {
                string[] automatic = Directory.GetFiles(path, "*.md");
                if (automatic.Length <= 100) return;
                var keep = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                foreach (string file in Directory.EnumerateFiles(stateDir, "*.json"))
                {
                    var state = Json.Read(File.ReadAllText(file, Utf8));
                    keep.Add(Json.Str(state, "exportId"));
                    foreach (var copy in Json.List(state, "preserved")) keep.Add(Json.Str(copy, "exportId"));
                }
                // Word Save As or a rename preserves the export ID even though the filename is different.
                var adjacent = new HashSet<string>(Directory.EnumerateFiles(documentDir, "*.docx"), StringComparer.OrdinalIgnoreCase);
                foreach (string word in adjacent)
                {
                    if (Path.GetFileName(word).StartsWith("~$", StringComparison.Ordinal)) continue;
                    try { keep.Add(DocxReader.ReadExportId(word)); }
                    catch (FileNotFoundException) { return; }
                    catch (InvalidDataException) { }
                    catch (System.Xml.XmlException) { }
                }
                if (!adjacent.SetEquals(Directory.EnumerateFiles(documentDir, "*.docx"))) return;
                foreach (string file in automatic
                    .Where(file => !keep.Contains(Path.GetFileNameWithoutExtension(file)))
                    .OrderByDescending(File.GetLastWriteTimeUtc).Skip(100))
                {
                    File.Delete(file);
                    File.Delete(Path.ChangeExtension(file, ".json"));
                }
            }
            catch (Exception ex) { Log.Write("automatic Word copy: could not trim snapshots: " + ex.Message); }
        }
    }
}
