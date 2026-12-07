// ESI (Editor Supporting Information) - raw NMR data import: recognise the dataset, copy it completely into the project's data\
// folder, verify every file by hash, mark the copies read-only. The original is only read, never changed.
// From the verification lab (rounds 2, 3, 6, 7); finding datasets inside dropped folders and reusing earlier
// copies added in M2. C# 5.
using System;
using System.Collections.Generic;
using System.IO;
using System.Security.Cryptography;
using System.Text;

namespace ResearchWorkspace
{
    public class ImportResult
    {
        public string Vendor, Source, Dest, OpenPath;
        public int Files, Mismatches;
        public long Bytes;
        public bool Reused;      // an earlier copy in the project was used (nothing copied)
        public bool InProject;   // the dataset already was inside the project
    }

    // What a path is, without copying anything.
    public class DatasetInfo
    {
        public string Vendor;    // "Bruker", "Agilent/Varian", "JEOL"
        public string ExpDir;    // experiment folder (null for a single JEOL file)
        public string MainFile;  // fid / ser / .jdf
        public string OpenRel;   // what Mnova opens, relative to the copy
        public string TargetRel; // folder name of the copy inside data\
        public string Path;      // the path that was looked at
        public string Label;     // short human name, for example "jmz-1031-C-c/12"
        public string OrigName;  // the "original name" of the naming rules (D22): Bruker "<sample>-<expno>", Agilent the
                                 // folder without ".fid", JEOL the file without ".jdf"
    }

    public static class RawData
    {
        // Returns null if the path is not a recognised raw dataset.
        public static DatasetInfo Describe(string path)
        {
            if (string.IsNullOrWhiteSpace(path)) return null;
            path = new DirectoryInfo(path).FullName;
            if (path.Length > Path.GetPathRoot(path).Length) path = path.TrimEnd(Path.DirectorySeparatorChar);
            DatasetInfo d = new DatasetInfo();
            d.Path = path;
            if (File.Exists(path))
            {
                string name = Path.GetFileName(path).ToLowerInvariant();
                string parent = Path.GetDirectoryName(path);
                if ((name == "fid" || name == "ser") && File.Exists(Path.Combine(parent, "acqus")))
                { d.Vendor = "Bruker"; d.ExpDir = parent; d.OpenRel = Path.GetFileName(path); d.TargetRel = BrukerTarget(parent); }
                else if (name == "fid" && File.Exists(Path.Combine(parent, "procpar")))
                { d.Vendor = "Agilent/Varian"; d.ExpDir = parent; d.OpenRel = "fid"; d.TargetRel = Path.GetFileName(parent); }
                else if (name.EndsWith(".jdf"))
                { d.Vendor = "JEOL"; d.OpenRel = Path.GetFileName(path); d.TargetRel = Path.GetFileNameWithoutExtension(path); }
                else if (name == "acqus" || name == "procpar")
                    return Describe(parent);
                else return null;
            }
            else if (Directory.Exists(path))
            {
                if (File.Exists(Path.Combine(path, "acqus")) && (File.Exists(Path.Combine(path, "fid")) || File.Exists(Path.Combine(path, "ser"))))
                { d.Vendor = "Bruker"; d.ExpDir = path; d.OpenRel = File.Exists(Path.Combine(path, "fid")) ? "fid" : "ser"; d.TargetRel = BrukerTarget(path); }
                else if (File.Exists(Path.Combine(path, "procpar")) && File.Exists(Path.Combine(path, "fid")))
                { d.Vendor = "Agilent/Varian"; d.ExpDir = path; d.OpenRel = "fid"; d.TargetRel = Path.GetFileName(path); }
                else return null;
            }
            else return null;
            d.MainFile = d.ExpDir != null ? Path.Combine(d.ExpDir, d.OpenRel) : path;
            d.Label = d.TargetRel.Replace('\\', '/');
            if (d.Vendor == "Bruker") d.OrigName = d.TargetRel.Replace('\\', '-');
            else if (d.Vendor == "JEOL") d.OrigName = Path.GetFileNameWithoutExtension(d.Path);
            else
            {
                string n = Path.GetFileName(d.ExpDir);
                d.OrigName = n.EndsWith(".fid", StringComparison.OrdinalIgnoreCase) ? n.Substring(0, n.Length - 4) : n;
            }
            return d;
        }

        // Everything in 'path' that can become a figure: a dataset itself, a .mnova file, or the datasets and .mnova
        // files inside a dropped folder (Bruker sample folders hold one folder per experiment). Stops at 'max'.
        public static void FindDatasets(string path, List<string> found, int max)
        {
            FindIn(path.TrimEnd('\\'), found, max, 0);
        }

        static void FindIn(string path, List<string> found, int max, int depth)
        {
            if (found.Count >= max) return;
            if (File.Exists(path))
            {
                if (path.EndsWith(".mnova", StringComparison.OrdinalIgnoreCase)) { Add(found, path); return; }
                DatasetInfo d = Describe(path);
                if (d != null) Add(found, d.ExpDir ?? path);
                return;
            }
            if (!Directory.Exists(path)) return;
            DatasetInfo here = Describe(path);
            if (here != null) { Add(found, here.ExpDir); return; }
            if (depth >= 4) return;
            string name = Path.GetFileName(path).ToLowerInvariant();
            if (name == "pdata" || name == "lists" || name.StartsWith(".")) return;
            string[] files, dirs;
            try { files = Directory.GetFiles(path); dirs = Directory.GetDirectories(path); }
            catch (Exception ex) { Log.Write("find data: cannot list " + path + ": " + ex.Message); return; }
            Array.Sort(files, StringComparer.OrdinalIgnoreCase);
            Array.Sort(dirs, NumberAwareCompare);
            foreach (string f in files)
            {
                string n = Path.GetFileName(f).ToLowerInvariant();
                if (n.EndsWith(".jdf") || n.EndsWith(".mnova")) FindIn(f, found, max, depth + 1);
            }
            foreach (string sub in dirs) FindIn(sub, found, max, depth + 1);
        }

        static void Add(List<string> found, string p)
        {
            foreach (string f in found) if (string.Equals(f, p, StringComparison.OrdinalIgnoreCase)) return;
            found.Add(p);
        }

        // Bruker experiment folders are numbers: 2 before 10.
        static int NumberAwareCompare(string a, string b)
        {
            string na = Path.GetFileName(a), nb = Path.GetFileName(b);
            int ia, ib;
            if (int.TryParse(na, out ia) && int.TryParse(nb, out ib)) return ia.CompareTo(ib);
            return string.Compare(na, nb, StringComparison.OrdinalIgnoreCase);
        }

        // Copies the dataset into the project (or finds that it is already there): see ImportOrReuse.
        public static ImportResult Import(string path, string projectDataDir)
        {
            DatasetInfo d = Describe(path);
            if (d == null) return null;
            return Copy(d, projectDataDir);
        }

        static ImportResult Copy(DatasetInfo d, string projectDataDir)
        {
            string dest = Path.Combine(projectDataDir, d.TargetRel);
            if (Directory.Exists(dest) || File.Exists(dest))
            {
                string batch = DateTime.Now.ToString("yyyyMMdd-HHmmss");
                dest = Path.Combine(projectDataDir, batch, d.TargetRel);
                for (int n = 2; Directory.Exists(dest) || File.Exists(dest); n++)
                    dest = Path.Combine(projectDataDir, batch + "-" + n, d.TargetRel);
            }
            return CopyDataset(d, dest, d.ExpDir == null ? d.OpenRel : "");
        }

        // Legacy projects keep all raw copies inside directories, including single JEOL files.
        public static ImportResult ImportOrReuse(string path, string projectDir)
        {
            DatasetInfo d = Describe(path);
            if (d == null) return null;
            string dataDir = Path.Combine(projectDir, "data");
            string src = Path.GetFullPath(d.ExpDir ?? d.Path);
            if (IsInside(src, projectDir))
            {
                ImportResult here = new ImportResult();
                here.Vendor = d.Vendor; here.Source = src; here.Dest = src; here.OpenPath = d.ExpDir != null ? Path.Combine(d.ExpDir, d.OpenRel) : d.Path;
                here.InProject = true;
                return here;
            }
            FileInfo main = new FileInfo(d.MainFile);
            string stamp = main.Length + "\t" + main.LastWriteTimeUtc.Ticks;
            string record = RecordPath(projectDir);
            string earlier = FindRecord(record, src, stamp);
            if (earlier != null)
            {
                string destDir = Path.Combine(projectDir, earlier.Replace('/', '\\'));
                string open = Path.Combine(destDir, d.OpenRel);
                if (IsInside(destDir, dataDir) && DatasetMatches(d, d.ExpDir == null ? open : destDir))
                {
                    ImportResult again = new ImportResult();
                    again.Vendor = d.Vendor; again.Source = src; again.Dest = destDir; again.OpenPath = open; again.Reused = true;
                    Log.Write("import (" + d.Vendor + "): " + src + " was copied before (" + earlier + "), verified dataset contents; using that copy");
                    return again;
                }
            }
            ImportResult r = Copy(d, dataDir);
            Record(projectDir, src, Rel(r.Dest, projectDir), stamp);
            return r;
        }

        // Format 2 (D22): copy into parentDir under baseName, keeping what the programs need to open it:
        //   Bruker   <baseName>\<expno>\{fid, acqus, pdata, ...}   (TopSpin needs the numbered experiment folder)
        //   Agilent  <baseName>.fid\{fid, procpar, ...}
        //   JEOL     <baseName>.jdf
        // Dest is the top folder or the file. Verified by hash, read-only.
        public static ImportResult CopyInto(DatasetInfo d, string parentDir, string baseName)
        {
            if (d.Vendor == "Bruker")
                return CopyDataset(d, Naming.FreeDir(parentDir, baseName, "", null), Path.GetFileName(d.ExpDir));
            if (d.Vendor == "JEOL")
                return CopyDataset(d, Naming.FreeFile(parentDir, baseName, ".jdf", null), "");
            return CopyDataset(d, Naming.FreeDir(parentDir, baseName, ".fid", null), "");
        }

        // Format 2, data kept without a figure (File menu "store the data Mnova uses").
        public static ImportResult KeepOnce(string path, RwProject project)
        {
            DatasetInfo d = Describe(path);
            if (d == null) return null;
            string src = Path.GetFullPath(d.ExpDir ?? d.Path);
            if (IsInside(src, project.Dir))
            {
                ImportResult here = new ImportResult();
                here.Vendor = d.Vendor; here.Source = src; here.Dest = src; here.OpenPath = d.MainFile; here.InProject = true;
                return here;
            }
            FileInfo main = new FileInfo(d.MainFile);
            string stamp = main.Length + "\t" + main.LastWriteTimeUtc.Ticks;
            string record = RecordPath(project.Dir);
            string earlier = FindRecord(record, src, stamp);
            if (earlier != null)
            {
                string dest = project.Abs(earlier);
                string data = d.Vendor == "Bruker" ? Path.Combine(dest, Path.GetFileName(d.ExpDir)) : dest;
                if (IsInside(dest, project.DataDir) && DatasetMatches(d, data))
                {
                    ImportResult again = new ImportResult();
                    again.Vendor = d.Vendor; again.Source = src; again.Dest = dest; again.Reused = true;
                    again.OpenPath = d.ExpDir == null ? data : Path.Combine(data, d.OpenRel);
                    Log.Write("keep (" + d.Vendor + "): verified earlier copy (" + earlier + ")");
                    return again;
                }
            }
            ImportResult r = CopyInto(d, project.DataDir, d.OrigName);
            Record(project.Dir, src, project.Rel(r.Dest), stamp);
            return r;
        }

        static void Record(string projectDir, string src, string rel, string stamp)
        {
            try
            {
                string record = RecordPath(projectDir);
                Directory.CreateDirectory(Path.GetDirectoryName(record));
                File.AppendAllText(record, src + "\t" + rel + "\t" + stamp + "\t" + DateTime.Now.ToString("s") + "\r\n", new UTF8Encoding(false));
            }
            catch (Exception ex) { Log.Write("import: could not record the copy: " + ex.Message); }
        }

        // Format 2: a figure's raw data copy follows the figure's new name ("<name>-<original name>"). Returns the new
        // project-relative path (the old one when nothing had to change).
        public static string RenameCopy(RwProject project, RawCopy rc, string newBase)
        {
            string abs = project.Abs(rc.Rel);
            bool isFile = File.Exists(abs);
            if (!isFile && !Directory.Exists(abs)) return rc.Rel;
            string parent = Path.GetDirectoryName(abs);
            string ending = isFile ? Path.GetExtension(abs) : (abs.EndsWith(".fid", StringComparison.OrdinalIgnoreCase) ? ".fid" : "");
            string target = isFile ? Naming.FreeFile(parent, newBase, ending, abs) : Naming.FreeDir(parent, newBase, ending, abs);
            if (string.Equals(Path.GetFullPath(target), Path.GetFullPath(abs), StringComparison.OrdinalIgnoreCase)) return rc.Rel;
            if (isFile) File.Move(abs, target); else Directory.Move(abs, target);
            string rel = project.Rel(target);
            // the record of copies made for "store the data Mnova uses" points to the new name too
            try
            {
                string record = RecordPath(project.Dir);
                if (File.Exists(record))
                {
                    string[] lines = File.ReadAllLines(record, Encoding.UTF8);
                    bool changed = false;
                    for (int i = 0; i < lines.Length; i++)
                    {
                        string[] f = lines[i].Split('\t');
                        if (f.Length >= 2 && string.Equals(f[1], rc.Rel, StringComparison.OrdinalIgnoreCase)) { f[1] = rel; lines[i] = string.Join("\t", f); changed = true; }
                    }
                    if (changed) File.WriteAllLines(record, lines, new UTF8Encoding(false));
                }
            }
            catch (Exception ex) { Log.Write("rename: record not updated: " + ex.Message); }
            Log.Write("rename: " + rc.Rel + " -> " + rel);
            return rel;
        }

        public static string RecordPath(string projectDir) { return Path.Combine(projectDir, ".rw", "raw-sources.tsv"); }

        static string FindRecord(string record, string src, string stamp)
        {
            if (!File.Exists(record)) return null;
            string found = null;
            try
            {
                foreach (string line in File.ReadAllLines(record, Encoding.UTF8))
                {
                    string[] f = line.Split('\t');
                    if (f.Length < 4) continue;
                    if (string.Equals(f[0], src, StringComparison.OrdinalIgnoreCase) && f[2] + "\t" + f[3] == stamp) found = f[1];
                }
            }
            catch (Exception ex) { Log.Write("import: could not read " + record + ": " + ex.Message); }
            return found;
        }

        public static bool IsInside(string path, string dir)
        {
            string p = Path.GetFullPath(path).TrimEnd('\\') + "\\", d = Path.GetFullPath(dir).TrimEnd('\\') + "\\";
            return p.StartsWith(d, StringComparison.OrdinalIgnoreCase);
        }

        // Project-relative path with forward slashes (as written in object.json and the Markdown).
        public static string Rel(string path, string projectDir)
        {
            string p = Path.GetFullPath(path), d = Path.GetFullPath(projectDir).TrimEnd('\\') + "\\";
            if (!p.StartsWith(d, StringComparison.OrdinalIgnoreCase)) return p;
            return p.Substring(d.Length).Replace('\\', '/');
        }

        // Bruker: keep "<dataset>\<experiment number>" so experiments of one sample stay together.
        static string BrukerTarget(string expDir)
        {
            string parent = Path.GetDirectoryName(expDir);
            string set = parent == null ? "" : Path.GetFileName(parent);
            return string.IsNullOrEmpty(set) ? Path.GetFileName(expDir) : Path.Combine(set, Path.GetFileName(expDir));
        }

        // Stage on the destination volume, verify, then publish in one move. No incomplete copy can
        // acquire a figure's final name or be picked up from the record during a later import.
        static ImportResult CopyDataset(DatasetInfo d, string dest, string relativeData)
        {
            if (d.ExpDir != null && IsInside(dest, d.ExpDir))
                throw new IOException("Cannot copy a dataset inside its source folder: " + d.ExpDir);
            string parent = Path.GetDirectoryName(dest);
            Directory.CreateDirectory(parent);
            string stage = Path.Combine(parent, ".esi-import-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(stage);
            string payload = Path.Combine(stage, "data");
            string data = Path.Combine(payload, relativeData);
            ImportResult result = new ImportResult();
            result.Vendor = d.Vendor; result.Source = d.ExpDir ?? d.Path;
            try
            {
                if (d.ExpDir == null) CopyFile(d.Path, data, result);
                else CopyTree(d.ExpDir, data, result);
                if (!DatasetMatches(d, data)) throw new IOException(Strings.F("err_copy_mismatch", 1));
                if (Directory.Exists(payload)) Directory.Move(payload, dest);
                else File.Move(payload, dest);
                result.Dest = dest;
                result.OpenPath = Path.Combine(dest, relativeData);
                if (d.ExpDir != null) result.OpenPath = Path.Combine(result.OpenPath, d.OpenRel);
                Log.Write("import (" + d.Vendor + "): verified " + result.Files + " file(s), " + result.Bytes + " bytes");
                return result;
            }
            finally
            {
                try
                {
                    foreach (string file in Directory.GetFiles(stage, "*", SearchOption.AllDirectories))
                        File.SetAttributes(file, FileAttributes.Normal);
                    Directory.Delete(stage, true);
                }
                catch (IOException ex) { Log.Write("raw import staging cleanup: " + ex.Message); }
                catch (UnauthorizedAccessException ex) { Log.Write("raw import staging cleanup: " + ex.Message); }
            }
        }

        static void CheckLink(string path)
        {
            if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
                throw new IOException("Linked files and folders cannot be archived as raw data: " + path);
        }

        static void CopyTree(string from, string to, ImportResult result)
        {
            CheckLink(from);
            Directory.CreateDirectory(to);
            foreach (string dir in Directory.GetDirectories(from))
                CopyTree(dir, Path.Combine(to, Path.GetFileName(dir)), result);
            foreach (string file in Directory.GetFiles(from))
                CopyFile(file, Path.Combine(to, Path.GetFileName(file)), result);
        }

        static void CopyFile(string from, string to, ImportResult result)
        {
            CheckLink(from);
            Directory.CreateDirectory(Path.GetDirectoryName(to));
            File.Copy(from, to);
            File.SetAttributes(to, File.GetAttributes(to) | FileAttributes.ReadOnly);
            result.Files++;
            result.Bytes += new FileInfo(to).Length;
        }

        // Both current and legacy records contain only a main-file timestamp. Use it as a fast
        // candidate lookup, then verify every file (including parameters and processing history).
        static bool DatasetMatches(DatasetInfo source, string copy)
        {
            return source.ExpDir == null ? SameFile(source.Path, copy) : SameTree(source.ExpDir, copy);
        }

        static bool SameTree(string source, string copy)
        {
            CheckLink(source);
            if (!Directory.Exists(copy) || (File.GetAttributes(copy) & FileAttributes.ReparsePoint) != 0) return false;
            string[] sourceEntries = Directory.GetFileSystemEntries(source);
            if (sourceEntries.Length != Directory.GetFileSystemEntries(copy).Length) return false;
            foreach (string entry in sourceEntries)
            {
                string other = Path.Combine(copy, Path.GetFileName(entry));
                if (Directory.Exists(entry) ? !SameTree(entry, other) : !SameFile(entry, other)) return false;
            }
            return true;
        }

        static bool SameFile(string source, string copy)
        {
            CheckLink(source);
            if (!File.Exists(copy) || (File.GetAttributes(copy) & FileAttributes.ReparsePoint) != 0) return false;
            using (FileStream a = File.OpenRead(source))
            using (FileStream b = File.OpenRead(copy))
            using (SHA256 hash = SHA256.Create())
                return a.Length == b.Length && Convert.ToBase64String(hash.ComputeHash(a)) == Convert.ToBase64String(hash.ComputeHash(b));
        }
    }
}
