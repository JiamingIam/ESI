using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace ResearchWorkspace
{
    // Publish validated files within the project. File.Replace keeps the actual displaced
    // versions so a failed multi-file update can be rolled back in reverse order.
    internal static class WordImportFiles
    {
        internal sealed class TargetChangedException : IOException
        {
            internal readonly string Target;

            internal TargetChangedException(string target, string message) : base(message + target) { Target = target; }
        }

        internal sealed class RollbackFailedException : IOException
        {
            internal readonly List<string> Targets;

            internal RollbackFailedException(string staging, Exception failure, Exception rollbackFailure, List<string> targets)
                : base("Could not roll back the Word import. Previous files are kept in " + staging,
                    new AggregateException(failure, rollbackFailure)) { Targets = targets; }
        }

        internal static string HashFile(string path)
        {
            return File.Exists(path) ? NativeSync.Sha1(NativeSync.ReadFileShared(path)) : null;
        }

        internal static string[] CaptureTargets(IList<KeyValuePair<string, string>> files)
        {
            return files.Select(file => HashFile(file.Value)).ToArray();
        }

        internal static void Publish(string staging, IList<KeyValuePair<string, string>> files, string[] expected, bool replace,
            Action validateCommit = null)
        {
            var replaced = new List<bool>();
            string[] published = files.Select(file => HashFile(file.Key)).ToArray();
            try
            {
                for (int i = 0; i < files.Count; i++)
                    Directory.CreateDirectory(Path.GetDirectoryName(files[i].Value));
                for (int i = 0; i < files.Count; i++)
                {
                    string source = files[i].Key, target = files[i].Value;
                    bool existed = expected[i] != null;
                    if (existed && !replace) throw new IOException("The target already exists: " + target);
                    if (existed) File.Replace(source, target, Previous(staging, i), true);
                    else File.Move(source, target);
                    replaced.Add(existed);
                    if (existed && HashFile(Previous(staging, i)) != expected[i])
                        throw new TargetChangedException(target, "The target was edited before replacement: ");
                }
                for (int i = 0; i < replaced.Count; i++)
                {
                    if (HashFile(files[i].Value) != published[i] ||
                        (replaced[i] && HashFile(Previous(staging, i)) != expected[i]))
                        throw new TargetChangedException(files[i].Value, "The target was edited during publication: ");
                }
                if (validateCommit != null) validateCommit();
            }
            catch (Exception error)
            {
                Exception rollbackError = null;
                var rollbackTargets = new List<string>();
                if (replaced.Count < files.Count && File.Exists(Previous(staging, replaced.Count)))
                    replaced.Add(true);
                for (int i = replaced.Count - 1; i >= 0; i--)
                {
                    try
                    {
                        string displaced = RollbackCopy(staging, i);
                        if (!replaced[i])
                        {
                            if (File.Exists(files[i].Value)) File.Move(files[i].Value, displaced);
                        }
                        else if (File.Exists(files[i].Value))
                            File.Replace(Previous(staging, i), files[i].Value, displaced, true);
                        else File.Move(Previous(staging, i), files[i].Value);
                        if (File.Exists(displaced))
                        {
                            if (HashFile(displaced) == published[i]) File.Delete(displaced);
                            else throw new IOException("A concurrent edit was preserved at " + displaced);
                        }
                    }
                    catch (Exception ex) { rollbackError = ex; rollbackTargets.Add(files[i].Value); }
                }
                if (rollbackError != null)
                    throw new RollbackFailedException(staging, error, rollbackError, rollbackTargets);
                throw;
            }

            // A full copy was kept in the project's normal backup location before publication.
            for (int i = 0; i < replaced.Count; i++)
                if (replaced[i]) { try { File.Delete(Previous(staging, i)); } catch { } }
        }

        internal static string Previous(string staging, int index) { return Path.Combine(staging, "previous-" + index); }
        internal static string RollbackCopy(string staging, int index) { return Path.Combine(staging, "during-rollback-" + index); }

        internal static void CleanStage(string staging)
        {
            try
            {
                if (Directory.GetFiles(staging, "previous-*").Length > 0 ||
                    Directory.GetFiles(staging, "during-rollback-*").Length > 0) return;
                foreach (string file in Directory.GetFiles(staging)) File.Delete(file);
                Directory.Delete(staging);
            }
            catch (Exception ex) { Log.Write("word import: staging cleanup: " + ex.Message); }
        }

        // Null means an existing content-addressed picture can be shared.
        internal static string NewPictureTarget(RwProject project, string relative, byte[] data)
        {
            string full = Path.GetFullPath(Path.Combine(project.Dir, relative.Replace('/', Path.DirectorySeparatorChar)));
            string root = Path.GetFullPath(project.Dir).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
            if (!full.StartsWith(root, StringComparison.OrdinalIgnoreCase)) throw new IOException("Invalid picture path: " + relative);
            if (File.Exists(full))
            {
                if (NativeSync.ReadFileShared(full).SequenceEqual(data)) return null;
                throw new IOException("An existing imported picture has different contents: " + relative);
            }
            return full;
        }

        // Returns the path only when this import created it, so rollback skips shared images.
        internal static string WritePicture(RwProject project, string relative, byte[] data)
        {
            string full = NewPictureTarget(project, relative, data);
            if (full == null) return null;
            string parent = Path.GetDirectoryName(full);
            Directory.CreateDirectory(parent);
            string part = Path.Combine(parent, Guid.NewGuid().ToString("N") + ".rwtmp");
            try
            {
                File.WriteAllBytes(part, data);
                try { File.Move(part, full); }
                catch (IOException)
                {
                    if (File.Exists(full) && NativeSync.ReadFileShared(full).SequenceEqual(data)) return null;
                    throw;
                }
                return full;
            }
            finally { try { File.Delete(part); } catch { } }
        }
    }
}
