using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace ResearchWorkspace
{
    internal static class ReviewRegressionTest
    {
        internal static void Run(string area)
        {
            string root = Path.Combine(area, "review-regressions");
            Directory.CreateDirectory(root);
            SaveConflict(root);
            SaveLockedDocument(root);
            LockedDisplacedDocument(root, true);
            LockedDisplacedDocument(root, false);
            SelectedConflictWithLockedDocument(root, false);
            SelectedConflictWithLockedDocument(root, true);
            EditedChoiceWithLockedCleanup(root);
            BackupRetention(root);
            LegacyBackupRetention(root, CultureInfo.InvariantCulture);
            LegacyBackupRetention(root, CultureInfo.GetCultureInfo("th-TH"));
            SaveLongName();
            SaveDeepFolder(root);
            SaveWithUnavailableBackups(root);
            PublishRollback(root);
            PublishCancelledBatch(root);
            PublishConcurrentEdit(root);
            RawCopyPaths(root);
            TrackedParagraphMarks(root);
            WebpWordMedia(root);
            AutomaticWordCopies(root);
            RecoverConcurrentCompanionEdit(root, false);
            RecoverConcurrentCompanionEdit(root, true);
            WordObjects(root);
            WordNoteIdentity(root);
        }

        static void SaveConflict(string root)
        {
            string path = Path.Combine(root, "autosave.md");
            File.WriteAllText(path, "initial");
            using (RwProject p = RwProject.Open(path))
            {
                p.ReadDocument();
                RwProject.DiskChange change;
                string error;
                Check(p.WriteDocument("first ESI save", out error, out change) && change == null, "initial save");
                File.WriteAllText(path, "external editor's draft");
                Check(!p.WriteDocument("second ESI save", out error, out change) && change != null &&
                    change.Text == "external editor's draft" && File.ReadAllText(path) == change.Text,
                    "autosave detects an external write before the watcher and preserves it");
                File.WriteAllText(path, "a newer external draft while the prompt is open");
                change = p.ReadDiskVersion();
                Check(change.Text == "a newer external draft while the prompt is open", "conflict resolution can reload the latest disk version");
                Check(p.BackupText(change.Text, "other-program"), "back up the external draft");
                p.AcceptDiskVersion(change);
                Check(p.WriteDocument("second ESI save", out error, out change) && change == null &&
                    File.ReadAllText(path) == "second ESI save" &&
                    Directory.GetFiles(p.BackupDir, "*.other-program.md").Any(f => File.ReadAllText(f) == "a newer external draft while the prompt is open"),
                    "explicit conflict resolution retains both drafts");
            }
        }

        static void SaveLockedDocument(string root)
        {
            string area = Path.Combine(root, "save-locked");
            Directory.CreateDirectory(area);
            string path = Path.Combine(area, "draft.md");
            File.WriteAllText(path, "original draft");
            using (RwProject project = RwProject.Open(path))
            {
                project.ReadDocument();
                RwProject.DiskChange conflict;
                string error;
                using (File.Open(path, FileMode.Open, FileAccess.ReadWrite, FileShare.None))
                {
                    Stopwatch watch = Stopwatch.StartNew();
                    bool saved = project.WriteDocument("pending draft", out error, out conflict);
                    watch.Stop();
                    Console.WriteLine("Save under exclusive sharing lock: " + watch.ElapsedMilliseconds + " ms");
                    Check(!saved && conflict == null && !string.IsNullOrEmpty(error) && watch.Elapsed < TimeSpan.FromSeconds(5),
                        "an exclusive lock consumes one bounded save retry budget");
                }
                Check(File.ReadAllText(path) == "original draft" && Directory.GetFiles(area, "*.rwtmp").Length == 0 &&
                    project.WriteDocument("pending draft", out error, out conflict) && conflict == null &&
                    File.ReadAllText(path) == "pending draft",
                    "lock failure keeps the old draft and permits a clean retry after the lock is released");

                Task<bool> save;
                bool waitingUnderLock;
                using (File.Open(path, FileMode.Open, FileAccess.ReadWrite, FileShare.None))
                {
                    save = Task.Factory.StartNew(() =>
                    {
                        RwProject.DiskChange busyConflict;
                        string busyError;
                        return project.WriteDocument("one save attempt", out busyError, out busyConflict) && busyConflict == null;
                    });
                    waitingUnderLock = SpinWait.SpinUntil(() => save.IsCompleted ||
                        Directory.GetFiles(area, "*.rwtmp").Length != 0, 2000) && !save.Wait(300);
                }
                Check(save.Wait(5000) && waitingUnderLock && save.Result && File.ReadAllText(path) == "one save attempt",
                    "the same save retries successfully when a temporary lock is released");
            }
        }

        static void BackupRetention(string root)
        {
            string area = Path.Combine(root, "backup-retention");
            Directory.CreateDirectory(area);
            string path = Path.Combine(area, "report.md");
            File.WriteAllText(path, "most recent recovery point");
            DateTime old = DateTime.UtcNow.AddDays(-2);
            File.SetCreationTimeUtc(path, old);
            File.SetLastWriteTimeUtc(path, old);
            using (RwProject p = RwProject.Open(path))
            {
                p.ReadDocument();
                Directory.CreateDirectory(p.BackupDir);
                for (int i = 0; i < 30; i++)
                {
                    string previous = Path.Combine(p.BackupDir, "previous-" + i + ".save.md");
                    File.WriteAllText(previous, "previous recovery point");
                    File.SetCreationTimeUtc(previous, old.AddHours(1));
                    File.SetLastWriteTimeUtc(previous, old.AddMinutes(i));
                }
                Check(p.BackupText("conflict recovery point", "other-program"), "keep a separate conflict backup");
                RwProject.DiskChange change;
                string error;
                Check(p.WriteDocument("updated draft", out error, out change) && change == null, "save with 30 periodic backups");
                string[] backups = Directory.GetFiles(p.BackupDir, "*.save.md");
                Check(backups.Length == 30 && backups.Any(f => File.ReadAllText(f) == "most recent recovery point") &&
                    !File.Exists(Path.Combine(p.BackupDir, "previous-0.save.md")) &&
                    Directory.GetFiles(p.BackupDir, "*.other-program.md").Length == 1,
                    "retention keeps the latest snapshot of an older Markdown file and leaves conflict backups intact");
            }
        }

        static void LockedDisplacedDocument(string root, bool releaseWithinBudget)
        {
            string area = Path.Combine(root, releaseWithinBudget ? "short-displaced-lock" : "long-displaced-lock");
            Directory.CreateDirectory(area);
            string path = Path.Combine(area, "draft.md");
            File.WriteAllText(path, "original");
            using (RwProject project = RwProject.Open(path))
            {
                project.ReadDocument();
                FileStream held = null;
                Task release = null;
                string pendingPath = null;
                int replacements = 0;
                string error;
                RwProject.DiskChange conflict;
                bool saved;
                try
                {
                    saved = project.WriteDocument("local draft", out error, out conflict, (source, dest, backup, ignoreMetadata) =>
                    {
                        replacements++;
                        File.WriteAllText(dest, "late external draft");
                        File.Replace(source, dest, backup, ignoreMetadata);
                        pendingPath = backup;
                        held = File.Open(backup, FileMode.Open, FileAccess.ReadWrite, FileShare.None);
                        if (releaseWithinBudget)
                        {
                            FileStream locked = held;
                            release = Task.Factory.StartNew(() =>
                            {
                                Thread.Sleep(300);
                                locked.Dispose();
                            });
                        }
                    });
                }
                finally
                {
                    if (release != null) release.Wait();
                    if (held != null) held.Dispose();
                }
                Check(replacements == 1 && File.ReadAllText(path) == "local draft",
                    "verification retries never repeat a committed replacement");
                if (releaseWithinBudget)
                {
                    Check(saved && conflict != null && conflict.LocalVersionWritten && conflict.Text == "late external draft",
                        "the same save reports the displaced draft after a short verification lock");
                    return;
                }
                Check(!saved && conflict == null && error.Contains(pendingPath) &&
                    File.ReadAllText(pendingPath) == "late external draft",
                    "a lasting verification lock leaves the committed and displaced drafts recoverable");
                File.WriteAllText(path, "external notification after undo");
                RwProject.DiskChange notification = project.PendingDiskVersion();
                Check(notification != null && notification.Text == "external notification after undo" &&
                    MainForm.EditorNeedsSave("original", "original", !saved) &&
                    !MainForm.EditorNeedsSave("original", "original", false),
                    "an external notification after an incomplete save does not make the undone editor text clean");
                File.WriteAllText(path, "local draft");
            }
            using (RwProject reopened = RwProject.Open(path))
            {
                reopened.ReadDocument();
                string error;
                RwProject.DiskChange conflict;
                Check(!reopened.WriteDocument("original", out error, out conflict) && conflict != null &&
                    conflict.LocalVersionWritten && conflict.Text == "late external draft" && File.ReadAllText(path) == "local draft",
                    "after reopening, the next save reports the pending external conflict before changing the document");
                Check(File.Exists(conflict.PendingConflictPath),
                    "reporting the conflict leaves the displaced draft pending until the user chooses");
            }
            using (RwProject reopened = RwProject.Open(path))
            {
                reopened.ReadDocument();
                string error;
                RwProject.DiskChange conflict;
                Check(!reopened.WriteDocument("original", out error, out conflict) && conflict != null &&
                    conflict.Text == "late external draft" && reopened.RememberConflictChoice(conflict, "original"),
                    "an unacknowledged conflict is reported again after reopening");
                Check(reopened.WriteDocument("original", out error, out conflict) && conflict == null &&
                    !Directory.GetFiles(area, "*.pending.*.rwbak").Any() &&
                    Directory.GetFiles(reopened.BackupDir, "*.replaced.md").Any(f => File.ReadAllText(f) == "late external draft") &&
                    File.ReadAllText(path) == "original",
                    "writing the undo completes the recorded choice and archives the exact external draft");
            }
        }

        static void SelectedConflictWithLockedDocument(string root, bool newerDiskVersion)
        {
            string area = Path.Combine(root, newerDiskVersion ? "choice-newer-disk" : "choice-locked");
            Directory.CreateDirectory(area);
            string path = Path.Combine(area, "draft.md");
            File.WriteAllText(path, "original");
            string pendingPath;
            using (RwProject project = RwProject.Open(path))
            {
                project.ReadDocument();
                string error;
                RwProject.DiskChange conflict;
                Check(project.WriteDocument("local draft", out error, out conflict, (source, dest, backup, ignoreMetadata) =>
                    {
                        File.WriteAllText(dest, "chosen external draft");
                        File.Replace(source, dest, backup, ignoreMetadata);
                    }) && conflict != null && conflict.LocalVersionWritten,
                    "a late external write is presented as a displaced conflict");
                pendingPath = conflict.PendingConflictPath;
                string selected = conflict.Text;
                using (File.Open(path, FileMode.Open, FileAccess.ReadWrite, FileShare.None))
                {
                    Check(project.RememberConflictChoice(conflict, selected) &&
                        !project.WriteDocument(selected, out error, out conflict) && conflict == null,
                        "choosing the external draft does not bypass a document write lock");
                    using (RwProject lockedProject = RwProject.Open(path))
                    {
                        bool hasChoice;
                        Check(lockedProject.ReadDocumentForEditor(out hasChoice) == selected && hasChoice,
                            "reopening while the document is still exclusively locked shows the chosen draft");
                    }
                }
                Check(File.ReadAllText(path) == "local draft" && File.ReadAllText(pendingPath) == selected,
                    "a failed write keeps both the displaced conflict marker and the selected draft");
            }
            if (newerDiskVersion) File.WriteAllText(path, "a newer external draft");
            using (RwProject reopened = RwProject.Open(path))
            {
                bool hasChoice;
                string selected = reopened.ReadDocumentForEditor(out hasChoice);
                string error;
                RwProject.DiskChange conflict;
                Check(hasChoice && selected == "chosen external draft", "reopening restores the previously chosen text for the editor");
                if (newerDiskVersion)
                {
                    Check(!reopened.WriteDocument(selected, out error, out conflict) && conflict != null &&
                        conflict.Text == "a newer external draft" && File.Exists(pendingPath) && File.ReadAllText(path) == conflict.Text,
                        "a newer external version blocks an automatically resumed choice");
                    Check(reopened.RememberConflictChoice(conflict, selected), "the second choice can be recorded safely");
                    reopened.AcceptDiskVersion(conflict);
                }
                Check(reopened.WriteDocument(selected, out error, out conflict) && conflict == null &&
                    !File.Exists(pendingPath) && !Directory.GetFiles(area, "*.rwchoice").Any() &&
                    File.ReadAllText(path) == selected &&
                    Directory.GetFiles(reopened.BackupDir, "*.replaced.md").Any(f => File.ReadAllText(f) == selected),
                    "after the selected version is written the pending conflict is archived and its recorded choice is retired");
            }
        }

        static void EditedChoiceWithLockedCleanup(string root)
        {
            string area = Directory.CreateDirectory(Path.Combine(root, "edited-choice-cleanup")).FullName;
            string path = Path.Combine(area, "draft.md");
            File.WriteAllText(path, "original");
            string edited = "chosen draft with subsequent edits";
            using (RwProject project = RwProject.Open(path))
            {
                project.ReadDocument();
                string error;
                RwProject.DiskChange conflict;
                Check(project.WriteDocument("local draft", out error, out conflict, (source, dest, backup, ignoreMetadata) =>
                    {
                        File.WriteAllText(dest, "chosen draft");
                        File.Replace(source, dest, backup, ignoreMetadata);
                    }) && conflict != null && project.RememberConflictChoice(conflict, conflict.Text),
                    "record a choice before experimenting with cleanup failure");
                string pending = conflict.PendingConflictPath;
                using (File.Open(pending, FileMode.Open, FileAccess.ReadWrite, FileShare.None))
                {
                    Check(!project.WriteDocument(edited, out error, out conflict) && conflict == null &&
                        File.ReadAllText(path) == edited && File.Exists(pending),
                        "a locked conflict archive cannot complete cleanup after writing edited Markdown");
                    using (RwProject lockedProject = RwProject.Open(path))
                    {
                        bool hasChoice;
                        using (File.Open(path, FileMode.Open, FileAccess.ReadWrite, FileShare.None))
                            Check(lockedProject.ReadDocumentForEditor(out hasChoice) == edited && hasChoice,
                                "a lock during reopening still restores the exact committed edit");
                        Check(lockedProject.PendingDiskVersion() == null,
                            "unlocking the committed edit after reopening does not report it as an external change");
                    }
                }
                File.WriteAllText(path, "local draft");
                using (RwProject reopened = RwProject.Open(path))
                {
                    bool hasChoice;
                    Check(reopened.ReadDocumentForEditor(out hasChoice) == edited && hasChoice &&
                        !reopened.WriteDocument(edited, out error, out conflict) && conflict != null &&
                        conflict.Text == "local draft" && File.ReadAllText(path) == "local draft",
                        "an external revert to the old draft still requires confirmation after cleanup failure");
                    Check(reopened.RememberConflictChoice(conflict, edited), "confirm the new external conflict");
                    reopened.AcceptDiskVersion(conflict);
                    Check(
                        reopened.WriteDocument(edited, out error, out conflict) && conflict == null &&
                        !Directory.GetFiles(area, "*.pending.*.rwbak").Any() && !Directory.GetFiles(area, "*.rwchoice").Any(),
                        "retrying completes cleanup of both conflicts after the archive unlocks");
                }
            }
        }

        static void LegacyBackupRetention(string root, CultureInfo culture)
        {
            var japan = new CultureInfo("ja-JP", false);
            japan.DateTimeFormat.Calendar = new JapaneseCalendar();
            var taiwan = new CultureInfo("zh-TW", false);
            taiwan.DateTimeFormat.Calendar = new TaiwanCalendar();
            CultureInfo[] nameCultures = { CultureInfo.InvariantCulture, CultureInfo.GetCultureInfo("th-TH"), japan, taiwan };
            string area = Path.Combine(root, "legacy-backup-retention-" + culture.Name);
            Directory.CreateDirectory(area);
            string path = Path.Combine(area, "report.v1.md");
            File.WriteAllText(path, "previous draft");
            using (RwProject project = RwProject.Open(path))
            {
                project.ReadDocument();
                Directory.CreateDirectory(project.BackupDir);
                DateTime start = DateTime.Now.AddDays(-10);
                var previous = new List<string>();
                for (int i = 0; i < 30; i++)
                {
                    CultureInfo nameCulture = nameCultures[i % nameCultures.Length];
                    string stamp = start.AddMinutes(i).ToString("yyyyMMdd-HHmmss", nameCulture);
                    string backup = Path.Combine(project.BackupDir, "report.v1." + stamp + ".md");
                    File.WriteAllText(backup, "legacy backup " + i);
                    File.SetLastWriteTimeUtc(backup, start.ToUniversalTime().AddMinutes(i));
                    // Copying a project can reset creation times while preserving the file contents and write times.
                    File.SetCreationTimeUtc(backup, DateTime.UtcNow.AddMinutes(-i));
                    previous.Add(backup);
                }
                string recent = Path.Combine(project.BackupDir, "retained.save.md");
                File.WriteAllText(recent, "modern backup");
                string conflictBackup = Path.Combine(project.BackupDir, "report.v1.20260101-080000.other-program.md");
                string invalidDate = Path.Combine(project.BackupDir, "report.v1.20260101-990000.md");
                File.WriteAllText(conflictBackup, "external version");
                File.WriteAllText(invalidDate, "unrecognized file");
                RwProject.DiskChange conflict;
                string error;
                CultureInfo originalCulture = Thread.CurrentThread.CurrentCulture;
                try
                {
                    Thread.CurrentThread.CurrentCulture = culture;
                    Check(project.WriteDocument("updated draft", out error, out conflict) && conflict == null, "save with a mixed backup history");
                }
                finally { Thread.CurrentThread.CurrentCulture = originalCulture; }
                Check(previous.Count(File.Exists) == 28 && !File.Exists(previous[0]) && !File.Exists(previous[1]) &&
                    File.Exists(previous[29]) && Directory.GetFiles(project.BackupDir, "*.save.md").Length == 2 &&
                    File.Exists(conflictBackup) && File.Exists(invalidDate),
                    "copied backups with mixed calendars retain the latest versions (" + culture.EnglishName + ")");
            }
        }

        static void PublishRollback(string root)
        {
            string stage = Path.Combine(root, "stage");
            Directory.CreateDirectory(stage);
            string first = Path.Combine(root, "first"), last = Path.Combine(root, "last");
            string a = Path.Combine(stage, "a"), b = Path.Combine(stage, "b");
            File.WriteAllText(first, "original OLE");
            File.WriteAllText(last, "original native");
            File.WriteAllText(a, "new OLE");
            File.WriteAllText(b, "new native");
            bool failed = false;
            using (File.Open(last, FileMode.Open, FileAccess.Read, FileShare.Read))
            {
                try
                {
                    var files = new[] {
                        new KeyValuePair<string, string>(a, first),
                        new KeyValuePair<string, string>(b, last)
                    };
                    WordImportFiles.Publish(stage, files, WordImportFiles.CaptureTargets(files), true);
                }
                catch (IOException) { failed = true; }
            }
            Check(failed && File.ReadAllText(first) == "original OLE" && File.ReadAllText(last) == "original native",
                "a locked destination rolls back the preceding figure replacement");
            WordImportFiles.CleanStage(stage);
        }

        static void PublishCancelledBatch(string root)
        {
            string stage = Path.Combine(root, "cancelled-batch");
            Directory.CreateDirectory(stage);
            string existing = Path.Combine(root, "kept-figure.ole"), added = Path.Combine(root, "not-added.png");
            string first = Path.Combine(stage, "figure"), second = Path.Combine(stage, "picture");
            string draft = Path.Combine(root, "kept-draft.md"), merged = Path.Combine(stage, "draft.md");
            File.WriteAllText(existing, "previous figure");
            File.WriteAllText(first, "new figure");
            File.WriteAllText(second, "new picture");
            File.WriteAllText(draft, "previous draft");
            File.WriteAllText(merged, "merged draft");
            var files = new[] { new KeyValuePair<string, string>(first, existing), new KeyValuePair<string, string>(second, added),
                new KeyValuePair<string, string>(merged, draft) };
            bool checkedCommit = false, cancelled = false;
            try
            {
                WordImportFiles.Publish(stage, files, WordImportFiles.CaptureTargets(files), true, delegate
                {
                    checkedCommit = File.ReadAllText(existing) == "new figure" && File.Exists(added) && File.ReadAllText(draft) == "merged draft";
                    throw new IOException("Markdown changed during publication.");
                });
            }
            catch (IOException ex) { cancelled = ex.Message == "Markdown changed during publication."; }
            Check(checkedCommit && cancelled && File.ReadAllText(existing) == "previous figure" && !File.Exists(added) &&
                File.ReadAllText(draft) == "previous draft", "a failed Word import rolls back the document and all published assets together");
            WordImportFiles.CleanStage(stage);
        }

        static void SaveLongName()
        {
            string dir = Path.Combine(Path.GetTempPath(), "esi-" + Guid.NewGuid().ToString("N").Substring(0, 8));
            Directory.CreateDirectory(dir);
            int length = Math.Min(205, 254 - dir.Length);
            string path = Path.Combine(dir, new string('a', length) + ".md");
            File.WriteAllText(path, "old draft");
            using (RwProject p = RwProject.Open(path))
            {
                p.ReadDocument();
                RwProject.DiskChange change;
                string error;
                Check(p.WriteDocument("new draft", out error, out change) && change == null && File.ReadAllText(path) == "new draft",
                    "a long but valid Markdown name can still be backed up and saved");
                foreach (string backup in Directory.GetFiles(p.BackupDir)) File.Delete(backup);
                Directory.Delete(p.BackupDir);
                Directory.Delete(p.InternalDir);
            }
            File.Delete(path);
            Directory.Delete(dir);
        }

        static void SaveDeepFolder(string root)
        {
            // Keep the document and temporary file within MAX_PATH while the backup name exceeds it.
            string dir = Path.Combine(root, new string('p', Math.Max(1, 215 - root.Length - 1)));
            Directory.CreateDirectory(dir);
            string path = Path.Combine(dir, "a.md");
            File.WriteAllText(path, "before");
            using (RwProject project = RwProject.Open(path))
            {
                project.ReadDocument();
                RwProject.DiskChange conflict;
                string error;
                Check(project.WriteDocument("after", out error, out conflict) && conflict == null && File.ReadAllText(path) == "after",
                    "a deep project saves even when its backup path exceeds the traditional Windows limit");
                string backups = @"\\?\" + project.BackupDir;
                Check(File.ReadAllText(Directory.GetFiles(backups, "*.save.md").Single()) == "before",
                    "the previous draft is retained after saving in a deep project");
                Check(project.BackupText("external", "other-program") &&
                    File.ReadAllText(Directory.GetFiles(backups, "*.other-program.md").Single()) == "external",
                    "deep projects retain explicit conflict backups as well");
            }
        }

        static void SaveWithUnavailableBackups(string root)
        {
            string area = Path.Combine(root, "unavailable-backups");
            Directory.CreateDirectory(area);
            string path = Path.Combine(area, "draft.md");
            File.WriteAllText(path, "first draft");
            using (RwProject project = RwProject.Open(path))
            {
                project.ReadDocument();
                Directory.CreateDirectory(Path.GetDirectoryName(project.BackupDir));
                File.WriteAllText(project.BackupDir, "unavailable");
                RwProject.DiskChange conflict;
                string error;
                Check(project.WriteDocument("second draft", out error, out conflict) && conflict == null && File.ReadAllText(path) == "second draft",
                    "an unavailable backup directory does not prevent atomic autosave");
                string fallback = Directory.GetFiles(area, "*.save.rwbak").Single();
                Check(File.ReadAllText(fallback) == "first draft" &&
                    project.WriteDocument("third draft", out error, out conflict) && conflict == null &&
                    Directory.GetFiles(area, "*.save.rwbak").Single() == fallback &&
                    Directory.GetFiles(area, "*.replaced.rwbak").Length == 0,
                    "the prior version is recoverable beside the document without leaving a file on every save");
                Check(project.BackupText("external draft", "other-program") &&
                    File.ReadAllText(Directory.GetFiles(area, "*.other-program.rwbak").Single()) == "external draft",
                    "an explicit conflict backup falls back beside the document if needed");
            }
        }

        static void PublishConcurrentEdit(string root)
        {
            string stage = Path.Combine(root, "late-edit-stage");
            Directory.CreateDirectory(stage);
            string target = Path.Combine(root, "latest-figure.cdx");
            string source = Path.Combine(stage, "word-figure.cdx");
            File.WriteAllText(target, "before validation");
            File.WriteAllText(source, "Word changed this");
            var files = new[] { new KeyValuePair<string, string>(source, target) };
            string[] expected = WordImportFiles.CaptureTargets(files);
            File.WriteAllText(target, "saved from ChemDraw after validation");
            bool failed = false;
            try { WordImportFiles.Publish(stage, files, expected, true); }
            catch (WordImportFiles.TargetChangedException ex) { failed = ex.Target == target; }
            Check(failed && File.ReadAllText(target) == "saved from ChemDraw after validation",
                "a concurrent native save after validation is restored from the displaced file");
            WordImportFiles.CleanStage(stage);
        }

        static void WordObjects(string root)
        {
            string path = Path.Combine(root, "figures.md");
            File.WriteAllText(path, "# Figures");
            using (RwProject project = RwProject.Open(path))
            {
                ObjectInfo figure = project.NewObject("Figure 1");
                figure.Kind = "ChemDraw";
                figure.NativeName = "Figure-1.cdx";
                figure.PreviewSha1 = "constant preview";
                File.WriteAllBytes(Path.Combine(figure.Dir, "preview.emf"), new byte[44]);
                project.AddObject(figure);
                Dictionary<string, object> model = Json.Read("{\"blocks\":[{\"t\":\"fig\",\"id\":\"" + figure.Id + "\"}]}");
                string id = Guid.NewGuid().ToString("N");
                string old = Path.Combine(root, "unedited.docx"), edited = Path.Combine(root, "edited.docx");
                SetFigure(figure, "base");
                var writer = new DocxWriter(project, model, true) { ExportId = id };
                writer.Write(old);
                Check(writer.ObjectsWritten[figure.Id] == figure.NativeSha1, "export manifest fingerprints the embedded native stream");
                string automationCopy = Path.Combine(root, "automation-copy.docx");
                DocxWriter.CopyForWordUpdate(old, automationCopy);
                using (var original = new ZipArchive(File.OpenRead(old), ZipArchiveMode.Read))
                using (var working = new ZipArchive(File.OpenRead(automationCopy), ZipArchiveMode.Read))
                using (var fallbackSettings = new StreamReader(original.GetEntry("word/settings.xml").Open()))
                using (var workingSettings = new StreamReader(working.GetEntry("word/settings.xml").Open()))
                {
                    var originalObject = original.Entries.Single(entry => entry.FullName.StartsWith("word/embeddings/"));
                    Check(fallbackSettings.ReadToEnd().Contains("<w:updateFields") && !workingSettings.ReadToEnd().Contains("<w:updateFields") &&
                        working.GetEntry(originalObject.FullName).Length == originalObject.Length,
                        "Word automation gets a full working copy while the fallback retains the original object and update setting");
                }
                const string wordEdit = "Word edited this";
                SetFigure(figure, wordEdit);
                new DocxWriter(project, model, true) { ExportId = id }.Write(edited);
                string exports = Path.Combine(project.InternalDir, "exports");
                Directory.CreateDirectory(exports);
                string manifest = Path.Combine(exports, id + ".json");
                File.WriteAllText(manifest, Json.Write(new { nativeObjects = writer.ObjectsWritten }));
                SetFigure(figure, "ESI edited this");
                Check(Read(project, old).ChangedObjects == 0, "an untouched Word figure does not undo a local native edit");
                Check(Read(project, edited).NewFromWord.Single().ConflictOf == figure.Id,
                    "native-only edits on both sides keep both figures even with an unchanged preview");
                SetFigure(figure, "base");
                Check(Read(project, edited).ChangedFromWord.Single().Id == figure.Id, "Word-only change updates the matching figure");
                File.WriteAllText(figure.NativePath, "saved directly in ChemDraw");
                Check(Read(project, edited).NewFromWord.Single().ConflictOf == figure.Id, "unsynced native edits are also considered");
                SetFigure(figure, "base");
                File.WriteAllText(manifest, "{}");
                DocxReader.WordObject legacyCopy = Read(project, edited).NewFromWord.Single();
                Check(legacyCopy.ConflictOf == figure.Id, "legacy snapshots never overwrite a differing figure");
                ObjectInfo savedCopy = project.NewObject("Word copy");
                savedCopy.Kind = figure.Kind;
                savedCopy.NativeName = "Word copy.cdx";
                SetFigure(savedCopy, wordEdit);
                savedCopy.WordConflictOf = legacyCopy.ConflictOf;
                savedCopy.WordConflictHash = legacyCopy.IncomingNativeHash;
                savedCopy.Save();
                savedCopy = ObjectInfo.Load(savedCopy.Dir, project.Dir);
                project.AddObject(savedCopy);
                DocxReader repeatedLegacy = Read(project, edited);
                Check(repeatedLegacy.NewFromWord.Count == 0 && repeatedLegacy.ReusedConflictIds.Single() == savedCopy.Id &&
                    repeatedLegacy.Markdown.Contains("rw-object id=" + savedCopy.Id),
                    "reimporting an old Word edit reuses its saved conflict copy after reopening");
                SetFigure(savedCopy, "locally edited Word copy");
                DocxReader afterLocalEdit = Read(project, edited);
                Check(afterLocalEdit.ReusedConflictIds.Count == 0 && afterLocalEdit.NewFromWord.Single().ConflictOf == figure.Id &&
                    File.ReadAllText(savedCopy.NativePath) == "locally edited Word copy",
                    "reimport preserves the edited copy and restores the exact Word version separately");

                string image = Path.Combine(root, "image.png");
                using (var bitmap = new Bitmap(4, 4))
                {
                    bitmap.SetPixel(0, 0, Color.Red);
                    bitmap.Save(image, ImageFormat.Png);
                    const string pictureBlock = "{\"t\":\"fig\",\"src\":\"image.png\"}";
                    const string pictureModel = "{\"blocks\":[" + pictureBlock + "," + pictureBlock + "," +
                        "{\"t\":\"p\",\"runs\":[{\"text\":\"Ending before edit\"}]}]}";
                    var picture = new DocxWriter(project, Json.Read(pictureModel), false) { ExportId = id };
                    string first = Path.Combine(root, "picture-first.docx"), second = Path.Combine(root, "picture-second.docx");
                    picture.Write(first);
                    string continued = Path.Combine(root, "picture-continued.docx");
                    new DocxWriter(project, Json.Read(pictureModel.Replace("Ending before edit", "Ending after edit")), false)
                        { ExportId = id }.Write(continued);
                    DocxReader a = Read(project, first), afterTextEdit = Read(project, continued);
                    const string titlePattern = "esi-word-picture-[a-f0-9]{64}";
                    string[] beforeTitles = Regex.Matches(a.Markdown, titlePattern).Cast<Match>().Select(match => match.Value).ToArray();
                    var afterTitles = Regex.Matches(afterTextEdit.Markdown, titlePattern).Cast<Match>().Select(match => match.Value);
                    Check(beforeTitles.Length == 2 && beforeTitles[0] != beforeTitles[1] && afterTextEdit.ExportId == id &&
                        afterTextEdit.Markdown.Contains("Ending after edit") &&
                        beforeTitles.SequenceEqual(afterTitles) &&
                        afterTextEdit.NewFiles.Single().Key == a.NewFiles.Single().Key,
                        "separate DrawingML pictures without anchor IDs retain distinct identities after a text edit");
                    bitmap.SetPixel(0, 0, Color.Blue);
                    bitmap.Save(image, ImageFormat.Png);
                    picture.Write(second);
                    DocxReader b = Read(project, second);
                    var otherTitles = Regex.Matches(b.Markdown, titlePattern).Cast<Match>().Select(match => match.Value);
                    Check(!beforeTitles.Intersect(otherTitles).Any(),
                        "different pictures in review copies do not inherit the same package-local drawing numbers");
                    var x = a.NewFiles.Single(); var y = b.NewFiles.Single();
                    Check(x.Key != y.Key && !x.Value.SequenceEqual(y.Value) && a.Markdown.Contains(x.Key) && b.Markdown.Contains(y.Key),
                        "same-name Word imports use separate paths for different images");
                    string renamed = Path.Combine(root, "renamed.docx");
                    File.Copy(first, renamed);
                    DocxReader repeated = Read(project, renamed);
                    Check(repeated.Markdown == a.Markdown && repeated.NewFiles.Single().Key == x.Key,
                        "importing the same picture again uses the same Markdown identity");
                    string created = WordImportFiles.WritePicture(project, x.Key, x.Value);
                    Check(created != null && WordImportFiles.WritePicture(project, x.Key, x.Value) == null,
                        "verified shared images are reused without being marked as new");
                    string title = beforeTitles[0] + "-drawing-" + new string('a', 64);
                    string block = "{\"t\":\"fig\",\"src\":" + Json.Write(x.Key) + ",\"imageTitle\":" + Json.Write(title) + "}";
                    string reexport = Path.Combine(root, "picture-identity-reexport.docx");
                    new DocxWriter(project, Json.Read("{\"blocks\":[" + block + "," + block + "]}"), false).Write(reexport);
                    DocxReader reimport = Read(project, reexport);
                    string[] titles = Regex.Matches(reimport.Markdown, titlePattern + "(?:-drawing-[a-f0-9]{64})?").Cast<Match>()
                        .Select(match => match.Value).ToArray();
                    Check(DocxReader.IsPictureIdentity(title) && titles.Length == 2 && titles[0] == title && titles[1] != title &&
                        reimport.NewFiles.Single().Key == x.Key && Read(project, reexport).Markdown == reimport.Markdown,
                        "Word exports retain picture identity without conflating two uses of one image");
                    File.WriteAllText(created, "externally changed image");
                    bool rejected = false;
                    try { WordImportFiles.WritePicture(project, x.Key, x.Value); }
                    catch (IOException) { rejected = true; }
                    Check(rejected && File.ReadAllText(created) == "externally changed image",
                        "an existing image with unexpected contents is not overwritten");
                    DocxReader differentCopy = Read(project, first);
                    var alternate = differentCopy.NewFiles.Single();
                    Check(alternate.Key != x.Key && alternate.Value.SequenceEqual(x.Value) &&
                        Regex.Matches(differentCopy.Markdown, titlePattern).Cast<Match>().Select(match => match.Value).SequenceEqual(beforeTitles) &&
                        WordImportFiles.WritePicture(project, alternate.Key, alternate.Value) != null &&
                        File.ReadAllText(created) == "externally changed image",
                        "a modified imported image keeps its bytes while the original Word asset gets a separate path with the same drawing identity");
                    using (File.Open(created, FileMode.Open, FileAccess.ReadWrite, FileShare.None))
                        Check(Read(project, first).NewFiles.Single().Key == alternate.Key,
                            "repeat import reuses the verified alternate path even if the original is locked");
                    string occupied = project.Abs(y.Key);
                    string occupiedAlternate = Path.ChangeExtension(occupied, null) + "-copy-1" + Path.GetExtension(occupied);
                    Directory.CreateDirectory(occupied);
                    Directory.CreateDirectory(occupiedAlternate);
                    var afterDirectoryCollision = Read(project, second).NewFiles.Single();
                    Check(afterDirectoryCollision.Key.EndsWith("-copy-2.png") &&
                        WordImportFiles.WritePicture(project, afterDirectoryCollision.Key, afterDirectoryCollision.Value) != null &&
                        Directory.Exists(occupied) && Directory.Exists(occupiedAlternate),
                        "import finds a free image path when same-name directories occupy two candidates");
                    bitmap.Save(created, ImageFormat.Png);
                    string editedDigest = DocxReader.Fingerprint(File.ReadAllBytes(created));
                    var exported = new DocxWriter(project, Json.Read("{\"blocks\":[" + block + "]}"), false) { ExportId = id };
                    exported.Write(reexport);
                    Check(exported.PictureHashes[x.Key] == editedDigest && editedDigest != DocxReader.Fingerprint(x.Value),
                        "the Word export records the embedded picture digest instead of the digest in its filename");
                    File.WriteAllText(Path.Combine(project.InternalDir, "exports", id + ".json"), Json.Write(
                        new Dictionary<string, object> { { "pictureHashes", exported.PictureHashes } }));
                    Check(Read(project, reexport).ExportedPictureHashes[x.Key] == editedDigest,
                        "the Word reader restores the exported picture fingerprint from the manifest");
                    string inline = "{\"t\":\"p\",\"runs\":[{\"img\":" + Json.Write(x.Key) + ",\"imageTitle\":" + Json.Write(title) +
                        "},{\"text\":\"Picture caption beside it.\"}]}";
                    string aliasDocx = Path.Combine(root, "picture-alias-inline.docx");
                    var aliased = new DocxWriter(project, Json.Read("{\"blocks\":[" + block + "," + inline + "]}"), false) { ExportId = id };
                    aliased.Write(aliasDocx);
                    File.WriteAllText(Path.Combine(project.InternalDir, "exports", id + ".json"), Json.Write(
                        new Dictionary<string, object> { { "pictureHashes", aliased.PictureHashes }, { "pictureAliases", aliased.PictureAliases } }));
                    DocxReader aliasedImport = Read(project, aliasDocx);
                    string[] aliasedTitles = Regex.Matches(aliasedImport.Markdown, titlePattern + "(?:-drawing-[a-f0-9]{64})?")
                        .Cast<Match>().Select(match => match.Value).ToArray();
                    Check(aliasedTitles.Length == 2 && aliasedTitles[0] == title && aliasedTitles[1] != title &&
                        aliasedImport.Markdown.Contains("Picture caption beside it.") && aliasedImport.ExportedPictureAliases.Count == 1 &&
                        (string)aliasedImport.ExportedPictureAliases[aliasedTitles[1]]["origin"] == DocxReader.PictureOrigin(title) &&
                        (int)aliasedImport.ExportedPictureAliases[aliasedTitles[1]]["occurrence"] == 2,
                        "the real DOCX keeps both standalone and inline drawings with a manifest alias for the later occurrence");
                }
            }
        }

        static void WordNoteIdentity(string root)
        {
            string projectFile = Path.Combine(root, "notes.md");
            File.WriteAllText(projectFile, "# Notes");
            using (RwProject project = RwProject.Open(projectFile))
            {
                const string model = "{\"blocks\":[{\"t\":\"p\",\"runs\":[{\"text\":\"ANCHOR\"},{\"fn\":\"1\"},{\"fn\":\"esi-endnote-1\"}]}]," +
                    "\"footnotes\":{\"1\":[{\"text\":\"Equal footnote text\"}],\"esi-endnote-1\":[{\"text\":\"Equal endnote text\"}]}}";
                string first = Path.Combine(root, "note-a.docx"), second = Path.Combine(root, "note-b.docx");
                new DocxWriter(project, Json.Read(model.Replace("ANCHOR", "First anchor")), false).Write(first);
                new DocxWriter(project, Json.Read(model.Replace("ANCHOR", "Other anchor")), false).Write(second);
                DocxReader a = Read(project, first), b = Read(project, second);
                string[] labels = NoteLabels(a.Markdown);
                Check(labels.Length == 2 && labels[0].StartsWith("esi-word-footnote-", StringComparison.Ordinal) &&
                    DocxWriter.IsEndnoteLabel(labels[1]) && !labels.Intersect(NoteLabels(b.Markdown)).Any(),
                    "different Word files never silently share identities for new footnotes or endnotes");
                Check(labels.SequenceEqual(NoteLabels(Read(project, first).Markdown)),
                    "the same Word source always produces the same note identities");
                string roundtrip = Path.Combine(root, "note-identity-reexport.docx");
                string anchoredEndnote = labels[1] + "-ref-" + new string('a', 64) + "-accepted-" + new string('b', 32);
                string source = model.Replace("\"esi-endnote-1\"", "\"" + anchoredEndnote + "\"").Replace("\"1\"", "\"" + labels[0] + "\"");
                new DocxWriter(project, Json.Read(source), false).Write(roundtrip);
                Check(NoteLabels(Read(project, roundtrip).Markdown).Any(DocxWriter.IsEndnoteLabel),
                    "a Word-source endnote with a reference alias is exported back as an endnote");

                const string compatibleModel = "{\"blocks\":[{\"t\":\"p\",\"runs\":[{\"text\":\"Same reference text\"}FIRST]}," +
                    "{\"t\":\"p\",\"runs\":[{\"text\":\"Same reference text\"}SECOND]}," +
                    "{\"t\":\"p\",\"runs\":[{\"text\":\"ENDING\"}]}],\"footnotes\":{\"1\":[{\"text\":\"Footnote\"}]," +
                    "\"esi-endnote-1\":[{\"text\":\"Endnote\"}]}}";
                const string refs = ",{\"fn\":\"1\"},{\"fn\":\"esi-endnote-1\"}";
                string export = Guid.NewGuid().ToString("N");
                string noteAtFirst = compatibleModel.Replace("FIRST", refs).Replace("SECOND", "");
                string initial = Path.Combine(root, "compatible-notes.docx"), edited = Path.Combine(root, "compatible-notes-edited.docx");
                string separate = Path.Combine(root, "compatible-notes-separate.docx");
                new DocxWriter(project, Json.Read(noteAtFirst.Replace("ENDING", "Original ending")), false) { ExportId = export }.Write(initial);
                new DocxWriter(project, Json.Read(noteAtFirst.Replace("ENDING", "Edited unrelated ending")), false) { ExportId = export }.Write(edited);
                new DocxWriter(project, Json.Read(compatibleModel.Replace("FIRST", "").Replace("SECOND", refs).Replace("ENDING", "Original ending")), false)
                    { ExportId = export }.Write(separate);
                string[] compatibleLabels = NoteLabels(Read(project, initial).Markdown);
                DocxReader editedNotes = Read(project, edited);
                Check(compatibleLabels.Length == 2 && compatibleLabels.SequenceEqual(NoteLabels(editedNotes.Markdown)) &&
                    editedNotes.Markdown.Contains("Edited unrelated ending"), "unrelated body edits preserve compatible footnote and endnote identities");
                Check(!compatibleLabels.Intersect(NoteLabels(Read(project, separate).Markdown)).Any(),
                    "compatible notes on different occurrences of identical paragraphs keep distinct identities");
                string shifted = Path.Combine(root, "compatible-notes-shifted.docx");
                string duplicateParagraph = "{\"t\":\"p\",\"runs\":[{\"text\":\"Same reference text\"}]},";
                string withDuplicate = noteAtFirst.Replace("{\"blocks\":[", "{\"blocks\":[" + duplicateParagraph).Replace("ENDING", "Original ending");
                new DocxWriter(project, Json.Read(withDuplicate), false) { ExportId = export }.Write(shifted);
                const string sitePattern = "-site-[a-f0-9]{64}(?=-slot-|$)";
                var sites = compatibleLabels.Select(label => Regex.Match(label, sitePattern).Value).ToArray();
                var shiftedSites = NoteLabels(Read(project, shifted).Markdown).Select(label => Regex.Match(label, sitePattern).Value);
                Check(sites.All(site => site.Length > 0) && sites.SequenceEqual(shiftedSites),
                    "inserting a note-free duplicate paragraph preserves both compatible reference fingerprints");
                string revised = Path.Combine(root, "compatible-notes-revised.docx");
                new DocxWriter(project, Json.Read(noteAtFirst.Replace("ENDING", "Original ending").Replace("Footnote", "Revised footnote")
                    .Replace("Endnote", "Revised endnote")), false) { ExportId = export }.Write(revised);
                string[] revisedLabels = NoteLabels(Read(project, revised).Markdown);
                const string slotPattern = "-slot-[a-f0-9]{64}$";
                var slots = compatibleLabels.Select(label => Regex.Match(label, slotPattern).Value).ToArray();
                Check(slots.All(slot => slot.Length > 0) && slots.SequenceEqual(revisedLabels.Select(label => Regex.Match(label, slotPattern).Value)) &&
                    !compatibleLabels.Intersect(revisedLabels).Any() && DocxWriter.IsEndnoteLabel(revisedLabels[1]),
                    "changing only note text preserves its reference locator while keeping the alternate version distinct");
            }
        }

        static string[] NoteLabels(string markdown)
        {
            return Regex.Matches(markdown, @"^\[\^([^\]]+)\]:", RegexOptions.Multiline).Cast<Match>()
                .Select(match => match.Groups[1].Value).ToArray();
        }

        static void RawCopyPaths(string root)
        {
            string directory = Directory.CreateDirectory(Path.Combine(root, "archive-figure")).FullName;
            var figure = new ObjectInfo { Id = Guid.NewGuid().ToString(), Dir = directory, Layout = 2 };
            const string relative = "RAW-DATA/Batch; control/experiment.fid";
            const string original = "D:/Samples; staging/experiment.fid";
            figure.RawCopies.Add(new RawCopy(relative, original));
            figure.Save();
            RawCopy reopened = ObjectInfo.Load(directory, root).RawCopies.Single();
            Check(reopened.Rel == relative && reopened.Orig == original, "archive paths with semicolons survive an object save and reopen");
            File.WriteAllText(figure.JsonPath, "{\"id\":\"" + figure.Id + "\",\"rawCopies\":\"data/first.fid|D:/first.fid;data/second.fid|D:/second.fid\"}");
            Check(ObjectInfo.Load(directory, root).RawCopies.Select(copy => copy.Rel).SequenceEqual(new[] { "data/first.fid", "data/second.fid" }),
                "older string-based archive links remain readable");
        }

        static void TrackedParagraphMarks(string root)
        {
            string path = Path.Combine(root, "paragraph-revisions.md");
            File.WriteAllText(path, "# Revision fixture");
            string docx = Path.Combine(root, "paragraph-revisions.docx");
            const string deleteMark = "<w:pPr><w:rPr><w:del w:id=\"1\" w:author=\"Review\"/></w:rPr></w:pPr>";
            using (var zip = new ZipArchive(File.Create(docx), ZipArchiveMode.Create))
            {
                using (var entry = new StreamWriter(zip.CreateEntry("word/document.xml").Open()))
                    entry.Write("<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\" " +
                        "xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" " +
                        "xmlns:m=\"http://schemas.openxmlformats.org/officeDocument/2006/math\" " +
                        "xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"><w:body>" +
                        "<w:p>" + deleteMark + "<w:r><w:t>First</w:t></w:r></w:p>" +
                        "<w:p><w:r><w:t xml:space=\"preserve\"> continuation.</w:t></w:r></w:p>" +
                        "<w:p><w:r><w:t>Separate.</w:t></w:r></w:p>" +
                        "<w:p>" + deleteMark + "<w:r><w:t>Before the drawing.</w:t></w:r></w:p>" +
                        "<w:p>" + deleteMark + "<m:oMathPara><m:oMath><m:r><m:t>x+y</m:t></m:r></m:oMath></m:oMathPara></w:p>" +
                        "<w:p><w:r><w:drawing><a:blip r:embed=\"draw\"/></w:drawing><w:t>After the drawing.</w:t></w:r></w:p>" +
                        "<w:tbl><w:tr><w:tc><w:p>" + deleteMark + "<w:r><w:t>Joined</w:t></w:r></w:p>" +
                        "<w:p><w:r><w:t xml:space=\"preserve\"> cell</w:t></w:r></w:p></w:tc></w:tr></w:tbl>" +
                        "</w:body></w:document>");
                using (var entry = new StreamWriter(zip.CreateEntry("word/_rels/document.xml.rels").Open()))
                    entry.Write("<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">" +
                        "<Relationship Id=\"draw\" Target=\"media/draw.png\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/image\"/>" +
                        "</Relationships>");
                using (var picture = zip.CreateEntry("word/media/draw.png").Open())
                using (var bitmap = new Bitmap(2, 2)) bitmap.Save(picture, ImageFormat.Png);
            }
            using (var project = RwProject.Open(path))
            {
                DocxReader import = Read(project, docx);
                Check(import.Revisions == 4 && import.Markdown.Contains("First continuation.\n\nSeparate.") &&
                    import.Markdown.Contains("| Joined cell |"), "accepting tracked paragraph marks joins the body and cell text without losing other boundaries");
                Check(import.EquationsConverted == 1 &&
                    Regex.IsMatch(import.Markdown, @"Before the drawing\.\n\n\$\$\nx\s*\+\s*y\n\$\$\n\n!\[Image\]\([^\n]+\)\n\nAfter the drawing\."),
                    "accepting a paragraph join preserves the display equation and drawing in source order");
            }
        }

        static void WebpWordMedia(string root)
        {
            string path = Path.Combine(root, "webp-export.md");
            File.WriteAllText(path, "# Picture fixture");
            // The decode is exercised in the browser. Here, check the writer's media part and both fingerprints.
            byte[] source = Convert.FromBase64String("UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEAAUAmJQBOgCHwAP7+5rAA");
            File.WriteAllBytes(Path.Combine(root, "sample.webp"), source);
            byte[] png;
            using (var bmp = new Bitmap(2, 3))
            using (var bytes = new MemoryStream())
            {
                bmp.Save(bytes, ImageFormat.Png);
                png = bytes.ToArray();
            }
            using (var project = RwProject.Open(path))
            {
                var writer = new DocxWriter(project, Json.Read("{\"blocks\":[{\"t\":\"fig\",\"src\":\"sample.webp\"}]}"), false);
                writer.PrepareWebpPictures(data =>
                {
                    Check(data.SequenceEqual(source), "Word export sends the original WebP bytes for conversion");
                    return Task.FromResult(png);
                }).GetAwaiter().GetResult();
                string output = Path.Combine(root, "converted-webp.docx");
                writer.Write(output);
                using (var zip = new ZipArchive(File.OpenRead(output), ZipArchiveMode.Read))
                {
                    Check(zip.Entries.Count(entry => entry.FullName.StartsWith("word/media/") && entry.Name.EndsWith(".png")) == 1 &&
                        !zip.Entries.Any(entry => entry.Name.EndsWith(".webp")) &&
                        writer.PictureSourceHashes["sample.webp"] == DocxReader.Fingerprint(source) &&
                        writer.PictureHashes["sample.webp"] == DocxReader.Fingerprint(png),
                        "Word embeds converted PNG media and records both source and output bytes");
                }

                var figure = project.NewObject("Managed WebP");
                figure.Kind = "Image"; figure.PreviewFile = "preview.webp";
                File.WriteAllBytes(Path.Combine(figure.Dir, figure.PreviewFile), source);
                project.AddObject(figure);
                string id = Guid.NewGuid().ToString("N");
                var managed = new DocxWriter(project, Json.Read("{\"blocks\":[{\"t\":\"fig\",\"id\":\"" + figure.Id + "\"}]}"), true) { ExportId = id };
                managed.PrepareWebpPictures(data => Task.FromResult(png)).GetAwaiter().GetResult();
                string word = Path.Combine(root, "managed-webp.docx");
                managed.Write(word);
                string exports = Directory.CreateDirectory(Path.Combine(project.InternalDir, "exports")).FullName;
                string manifest = Path.Combine(exports, id + ".json");
                File.WriteAllText(manifest, Json.Write(new
                {
                    managedPictureHashes = managed.ManagedPictureHashes,
                    managedPictureSourceHashes = managed.ManagedPictureSourceHashes
                }));
                Check(managed.ManagedPictureHashes[figure.Id] == DocxReader.Fingerprint(png) &&
                    managed.ManagedPictureSourceHashes[figure.Id] == DocxReader.Fingerprint(source) &&
                    Read(project, word).NewFiles.Count == 0, "an unchanged managed WebP returns as the original figure");
                using (var file = File.Open(word, FileMode.Open, FileAccess.ReadWrite))
                using (var zip = new ZipArchive(file, ZipArchiveMode.Update))
                {
                    var image = zip.Entries.Single(entry => entry.FullName.StartsWith("word/media/"));
                    string part = image.FullName;
                    image.Delete();
                    using (var updated = zip.CreateEntry(part).Open())
                    using (var bitmap = new Bitmap(3, 2)) bitmap.Save(updated, ImageFormat.Png);
                }
                var incoming = Read(project, word);
                Check(incoming.NewFiles.Count == 1 && incoming.Markdown.Contains("rw-figure-ref id=" + figure.Id) &&
                    incoming.Markdown.Contains(incoming.NewFiles.Single().Key) &&
                    incoming.Warnings.Any(warning => warning.Contains("Managed WebP")) && incoming.Markdown == Read(project, word).Markdown,
                    "a replacement with the same managed drawing ID is reported and imported beside the original with a stable identity");
                File.WriteAllText(manifest, "{}");
                var legacy = Read(project, word);
                Check(legacy.NewFiles.Single().Key == incoming.NewFiles.Single().Key && legacy.Markdown == incoming.Markdown &&
                    legacy.Warnings.Any(warning => warning.Contains("Managed WebP")),
                    "an older Word manifest keeps a separate managed-picture replacement when the local bytes differ");
                figure.PreviewFile = "preview.png";
                File.WriteAllBytes(figure.PreviewPng, incoming.NewFiles.Single().Value);
                var matching = Read(project, word);
                Check(matching.NewFiles.Count == 0 && matching.Warnings.Count == 0,
                    "an older Word manifest does not import a duplicate when the managed picture already matches locally");

                using (var file = File.Open(word, FileMode.Open, FileAccess.ReadWrite))
                using (var zip = new ZipArchive(file, ZipArchiveMode.Update))
                {
                    const string relationships = "word/_rels/document.xml.rels";
                    var media = zip.Entries.Single(entry => entry.FullName.StartsWith("word/media/"));
                    var relations = zip.GetEntry(relationships);
                    string xml;
                    using (var reader = new StreamReader(relations.Open())) xml = reader.ReadToEnd();
                    string target = media.FullName.Substring("word/".Length);
                    relations.Delete(); media.Delete();
                    using (var edited = new StreamWriter(zip.CreateEntry(relationships).Open()))
                        edited.Write(xml.Replace(target, "media/unreadable.emf"));
                    using (var malformed = zip.CreateEntry("word/media/unreadable.emf").Open()) malformed.WriteByte(0xFF);
                }
                string language = Strings.Lang;
                try
                {
                    Strings.Apply("en");
                    var unreadable = Read(project, word);
                    Check(unreadable.NewFiles.Count == 0 && unreadable.Markdown.Contains("rw-figure-ref id=" + figure.Id) &&
                        unreadable.Warnings.Single().StartsWith("The Word picture ") && unreadable.Warnings.Single().Contains(figure.Caption),
                        "an unreadable managed vector picture keeps its original and reports an English warning in English mode");
                }
                finally { Strings.Apply(language); }
            }
        }

        static void AutomaticWordCopies(string root)
        {
            using (RwProject outline = RwProject.Create(Path.Combine(root, "Student SI.md"), null, true))
            {
                Check(outline.ReadDocument().StartsWith("# Student SI") && Regex.Matches(outline.ReadDocument(), "^## .+", RegexOptions.Multiline).Count == 4,
                    "the optional SI outline creates four editable sections under the project title");
                string notes = Path.Combine(outline.Dir, "Lab notes.md");
                File.WriteAllText(notes, "# Lab notes");
                using (RwProject secondary = RwProject.Open(notes))
                    Check(secondary.Title == "Lab notes" && secondary.DocumentPath == notes, "a second manuscript in the same folder has its own window and export title");
            }
            using (RwProject project = RwProject.Create(Path.Combine(root, "Companion project.md")))
            {
                Check(project.ReadDocument().Trim() == "# Companion project", "a blank project contains only its own title");
                Check(new[] { project.MnovaDir, project.FidDir, project.ChemDrawDir, project.StructureOriginalDir, project.ImageOriginalDir }
                    .All(Directory.Exists), "a new project exposes the image, spectrum and structure folders");
                using (var bitmap = new Bitmap(25, 10))
                {
                    bitmap.Save(Path.Combine(project.Dir, "spectrum.png"), ImageFormat.Png);
                    bitmap.Save(Path.Combine(project.Dir, "structure.png"), ImageFormat.Png);
                }
                string original = project.ReadDocument();
                string first = WriteCompanion(project, original, "Initial companion.");
                Check(first == Path.ChangeExtension(project.DocumentPath, ".docx") &&
                    Read(project, first).BaseMarkdown() == original && Read(project, first).Markdown.Contains("Initial companion."),
                    "the first automatic Word file uses the Markdown name and has an importable baseline");
                using (var zip = new ZipArchive(File.OpenRead(first), ZipArchiveMode.Read))
                using (var xml = new StreamReader(zip.GetEntry("word/document.xml").Open()))
                {
                    MatchCollection extents = Regex.Matches(xml.ReadToEnd(), "<wp:extent cx=\"([0-9]+)\"");
                    long spectrum = long.Parse(extents[0].Groups[1].Value), overlay = long.Parse(extents[1].Groups[1].Value);
                    Check(extents.Count == 2 && Math.Abs(overlay - spectrum * 0.235) <= 1,
                        "the generated DOCX uses the exact custom overlay percentage");
                }

                const string saved = "# Companion project\n\nSaved while Word was locked.\n";
                string error;
                RwProject.DiskChange conflict;
                string firstHash = WordImportFiles.HashFile(first);
                using (File.Open(first, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
                {
                    Check(project.WriteDocument(saved, out error, out conflict) && conflict == null, "Markdown saves while the Word copy is locked");
                    bool refused = false;
                    try { WriteCompanion(project, saved, "Saved while Word was locked."); }
                    catch (IOException) { refused = true; }
                    Check(refused && firstHash == WordImportFiles.HashFile(first) &&
                        Directory.GetFiles(WordCompanion.SnapshotDirectory(project), "*.md").Length == 1,
                        "a locked Word file keeps its valid previous version and no partial import baseline");
                }
                Check(WriteCompanion(project, saved, "Saved while Word was locked.") == first &&
                    Read(project, first).BaseMarkdown() == saved, "the same Word file updates after unlock");

                string savedAs = Path.Combine(project.Dir, "Independent Word review.docx");
                File.Copy(first, savedAs);
                EditCompanionText(savedAs, "Saved while Word was locked.", "Changes in a renamed review.");
                string savedAsId = Read(project, savedAs).ExportId;
                WriteCompanion(project, saved, "Draft before the in-place Word edit.");
                string reviewerId = Read(project, first).ExportId;
                EditCompanionText(first, "Draft before the in-place Word edit.", "User edits in Word.");
                string editedHash = WordImportFiles.HashFile(first);
                string alternate = WriteCompanion(project, saved, "Updated companion.");
                Check(Path.GetFileName(alternate) == "Companion project (ESI).docx" && WordImportFiles.HashFile(first) == editedHash &&
                    Read(project, alternate).Markdown.Contains("Updated companion."),
                    "an externally edited DOCX is preserved and its automatic copy receives a separate name");
                Check(WriteCompanion(project, saved, "Latest companion.") == alternate && WordImportFiles.HashFile(first) == editedHash,
                    "later saves update the same automatic alternate and preserve the user's Word file");

                string snapshots = WordCompanion.SnapshotDirectory(project);
                File.SetLastWriteTimeUtc(Path.Combine(snapshots, reviewerId + ".md"), DateTime.UtcNow.AddDays(-10));
                File.SetLastWriteTimeUtc(Path.Combine(snapshots, savedAsId + ".md"), DateTime.UtcNow.AddDays(-10));
                string disposable = Path.Combine(snapshots, Guid.NewGuid().ToString("N") + ".md");
                File.WriteAllText(disposable, "Discardable snapshot");
                File.SetLastWriteTimeUtc(disposable, DateTime.UtcNow.AddDays(-9));
                for (int i = 0; i < 101; i++)
                    File.WriteAllText(Path.Combine(snapshots, Guid.NewGuid().ToString("N") + ".md"), "Rolling snapshot");
                WriteCompanion(project, saved, "New working draft.");
                Check(!File.Exists(disposable) && Read(project, first).BaseMarkdown() == saved &&
                    Read(project, first).Markdown.Contains("User edits in Word."), "rotation keeps the Word-edited companion's real import baseline");
                Check(savedAsId != reviewerId && Read(project, savedAs).BaseMarkdown() == saved &&
                    File.Exists(Path.Combine(snapshots, savedAsId + ".json")) && Read(project, savedAs).Markdown.Contains("Changes in a renamed review."),
                    "rotation keeps a separate Word Save As copy's Markdown and manifest after the original filename is refreshed");

                string latestHash = WordImportFiles.HashFile(alternate);
                const string outgoing = "# Companion project\n\nFinal text with Word still open.\n";
                Check(project.WriteDocument(outgoing, out error, out conflict) && conflict == null, "save the final Markdown before leaving its project");
                string leaving;
                using (File.Open(alternate, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
                {
                    leaving = WriteCompanion(project, outgoing, "Final text with Word still open.", allowLockedAlternate: true);
                    Check(Path.GetFileName(leaving) == "Companion project (ESI 2).docx" && WordImportFiles.HashFile(alternate) == latestHash &&
                        Read(project, leaving).BaseMarkdown() == outgoing && Read(project, leaving).Markdown.Contains("Final text with Word still open."),
                        "leaving the project publishes a complete current alternate while Word holds the prior file");
                }
                latestHash = WordImportFiles.HashFile(leaving);
                string diskBefore = project.ReadKnownDiskVersion().Hash;
                File.AppendAllText(project.DocumentPath, "External Markdown edit.");
                bool stale = false;
                try { WriteCompanion(project, outgoing, "Stale draft.", diskBefore); }
                catch (OperationCanceledException) { stale = true; }
                Check(stale && latestHash == WordImportFiles.HashFile(leaving), "an obsolete Markdown snapshot cannot replace the automatic Word copy");
            }
        }

        static void EditCompanionText(string path, string before, string after)
        {
            using (var file = File.Open(path, FileMode.Open, FileAccess.ReadWrite))
            using (var zip = new ZipArchive(file, ZipArchiveMode.Update))
            {
                var entry = zip.GetEntry("word/document.xml");
                string xml;
                using (var reader = new StreamReader(entry.Open())) xml = reader.ReadToEnd();
                entry.Delete();
                using (var stream = new StreamWriter(zip.CreateEntry("word/document.xml").Open())) stream.Write(xml.Replace(before, after));
            }
        }

        static void RecoverConcurrentCompanionEdit(string root, bool holdNewWordFile)
        {
            string name = holdNewWordFile ? "Concurrent Word held" : "Concurrent Word copy";
            using (RwProject project = RwProject.Create(Path.Combine(root, name + ".md")))
            {
                string target = Path.ChangeExtension(project.DocumentPath, ".docx"), markdown = project.ReadDocument();
                new DocxWriter(project, Json.Read("{\"blocks\":[{\"t\":\"p\",\"runs\":[{\"text\":\"Original Word copy.\"}]}]}"), false).Write(target);
                string stage = Path.Combine(project.InternalDir, "rollback-test");
                Directory.CreateDirectory(stage);
                string incoming = Path.Combine(stage, "new.docx"), md = Path.Combine(stage, "base.md"), json = Path.Combine(stage, "base.json");
                var writer = new DocxWriter(project, Json.Read("{\"blocks\":[{\"t\":\"p\",\"runs\":[{\"text\":\"New Word copy.\"}]}]}"), false)
                    { ExportId = Guid.NewGuid().ToString("N") };
                writer.Write(incoming);
                File.WriteAllText(md, markdown);
                File.WriteAllText(json, Json.Write(writer.SnapshotManifest(target)));
                string snapshots = WordCompanion.SnapshotDirectory(project), id = writer.ExportId;
                var files = new[] {
                    new KeyValuePair<string, string>(md, Path.Combine(snapshots, id + ".md")),
                    new KeyValuePair<string, string>(json, Path.Combine(snapshots, id + ".json")),
                    new KeyValuePair<string, string>(incoming, target)
                };
                FileStream held = null;
                try
                {
                    IOException publicationFailure = null;
                    try
                    {
                        WordImportFiles.Publish(stage, files, WordImportFiles.CaptureTargets(files), true, delegate
                        {
                            EditCompanionText(target, "New Word copy.", "Word saved an edit to the new copy.");
                            if (holdNewWordFile) held = File.Open(target, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
                            throw new IOException("The Markdown changed while Word saved its edit.");
                        });
                    }
                    catch (IOException ex) { publicationFailure = ex; }
                    string recovered = WordCompanion.RecoverAfterRollback(project, writer, markdown, stage, target, 2, publicationFailure);
                    string backup = Path.Combine(project.Dir, name + " (Word recovery).docx");
                    Check(recovered == (holdNewWordFile ? target : backup), "Word recovery has the expected visible filename");
                    var review = Read(project, recovered);
                    Check(Read(project, holdNewWordFile ? backup : target).Markdown.Contains("Original Word copy.") &&
                        review.Markdown.Contains("Word saved an edit to the new copy.") && review.BaseMarkdown() == markdown &&
                        File.Exists(Path.Combine(WordCompanion.RecoveryDirectory(project), id + ".json")),
                        holdNewWordFile ? "a lock during rollback keeps the Word edit in place with a permanent import baseline" :
                            "rollback exposes concurrent edits to the newly published Word file with their matching import baseline");
                }
                finally { if (held != null) held.Dispose(); }
                WordImportFiles.CleanStage(stage);
            }
        }

        static string WriteCompanion(RwProject project, string markdown, string paragraph, string hash = null, bool allowLockedAlternate = false)
        {
            var model = Json.Read("{\"blocks\":[{\"t\":\"p\",\"runs\":[{\"text\":" + Json.Write(paragraph) +
                "}]},{\"t\":\"fig\",\"src\":\"spectrum.png\",\"width\":80,\"overlays\":[{\"src\":\"structure.png\",\"width\":23.5,\"x\":10,\"y\":10}]}]}");
            var writer = new DocxWriter(project.SnapshotForExport(), model, true) { ExportId = Guid.NewGuid().ToString("N"), RequireReadableStorage = true };
            return WordCompanion.Write(project, writer, markdown, hash ?? project.ReadKnownDiskVersion().Hash, CancellationToken.None, allowLockedAlternate);
        }

        static DocxReader Read(RwProject project, string path)
        {
            var reader = new DocxReader(project);
            reader.Read(File.ReadAllBytes(path));
            return reader;
        }

        static void SetFigure(ObjectInfo figure, string content)
        {
            byte[] bytes = Encoding.UTF8.GetBytes(content);
            IStorage storage;
            int hr = Native.StgCreateDocfile(figure.OlePath, Native.STGM_CREATE | Native.STGM_READWRITE |
                Native.STGM_SHARE_EXCLUSIVE, 0, out storage);
            Marshal.ThrowExceptionForHR(hr);
            try
            {
                Marshal.ThrowExceptionForHR(NativeSync.WriteStream(storage, NativeSync.StreamFor(figure.Kind), bytes));
                storage.Commit(0);
            }
            finally { Marshal.ReleaseComObject(storage); }
            File.WriteAllBytes(figure.NativePath, bytes);
            figure.NativeSha1 = NativeSync.Sha1(bytes);
        }

        static void Check(bool passed, string what)
        {
            if (!passed) throw new InvalidOperationException("FAIL " + what);
            Console.WriteLine("PASS " + what);
        }
    }
}
