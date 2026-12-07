using System;
using System.IO;

namespace ResearchWorkspace
{
    // Synthetic dataset contents are enough to exercise discovery, copying and reuse.
    internal static class RawDataTest
    {
        public static void Run(string root)
        {
            string source = Path.Combine(root, "raw-fixtures");
            string legacy = Path.Combine(root, "legacy");
            Directory.CreateDirectory(legacy);
            string agilent = Path.Combine(source, "sample.fid");
            Directory.CreateDirectory(agilent);
            string fid = Path.Combine(agilent, "fid");
            string parameters = Path.Combine(agilent, "procpar");
            File.WriteAllText(fid, "test");
            File.WriteAllText(parameters, "first");
            ImportResult first = RawData.ImportOrReuse(agilent, legacy);
            Check(first.Files == 2 && (File.GetAttributes(first.OpenPath) & FileAttributes.ReadOnly) != 0, "Agilent archive copies both files read-only");
            Check(RawData.ImportOrReuse(agilent, legacy).Reused, "unchanged legacy dataset reuses its verified copy");

            File.WriteAllText(parameters, "other");
            ImportResult second = RawData.ImportOrReuse(agilent, legacy);
            Check(!second.Reused && second.Dest != first.Dest && File.ReadAllText(Path.Combine(first.Dest, "procpar")) == "first",
                "an acquisition parameter edit produces a new archive and preserves the old one");
            DateTime timestamp = File.GetLastWriteTimeUtc(fid);
            File.WriteAllText(fid, "edit");
            File.SetLastWriteTimeUtc(fid, timestamp);
            ImportResult third = RawData.ImportOrReuse(agilent, legacy);
            Check(!third.Reused && File.ReadAllText(third.OpenPath) == "edit", "same-length, same-timestamp main-file edit is copied");

            string modern = Path.Combine(root, "modern");
            Directory.CreateDirectory(modern);
            File.WriteAllText(Path.Combine(modern, "project.json"), "{\"format\":\"research-workspace-project/2\",\"document\":\"report.md\"}");
            File.WriteAllText(Path.Combine(modern, "report.md"), "# Test");
            using (RwProject project = RwProject.Open(modern))
            {
                string bruker = Path.Combine(source, "sample", "17");
                Directory.CreateDirectory(bruker);
                File.WriteAllText(Path.Combine(bruker, "ser"), "signal");
                File.WriteAllText(Path.Combine(bruker, "acqus"), "params");
                ImportResult copy = RawData.KeepOnce(bruker, project);
                Check(Path.GetFileName(Path.GetDirectoryName(copy.OpenPath)) == "17" && RawData.KeepOnce(bruker, project).Reused,
                    "format 2 reuses an intact Bruker copy with its experiment folder");
                string copiedParams = Path.Combine(Path.GetDirectoryName(copy.OpenPath), "acqus");
                File.SetAttributes(copiedParams, FileAttributes.Normal);
                File.Delete(copiedParams);
                ImportResult repaired = RawData.KeepOnce(bruker, project);
                Check(!repaired.Reused && File.Exists(Path.Combine(Path.GetDirectoryName(repaired.OpenPath), "acqus")),
                    "an incomplete Bruker archive is copied again");
                string jeol = Path.Combine(source, "test.jdf");
                File.WriteAllText(jeol, "signal");
                Check(File.Exists(RawData.KeepOnce(jeol, project).OpenPath) && RawData.KeepOnce(jeol, project).Reused,
                    "format 2 archives and reuses a single JEOL file");

                var obj = project.NewObject("NMR 2");
                obj.Name = "sample B"; obj.Kind = "Mnova";
                Directory.CreateDirectory(project.MnovaDir);
                string editable = Path.Combine(project.MnovaDir, "sample (B).mnova");
                File.WriteAllText(editable, "editable bytes");
                obj.NativeFile = project.Rel(editable);
                obj.RawCopies.Add(new RawCopy(project.Rel(copy.Dest), "sample"));
                obj.Save(); project.AddObject(obj);
                string snapshot = project.BackupObject(obj, "before-word");
                obj.Caption = "NMR 1"; obj.Name = "revised sample"; obj.Save();
                project.WriteObjectList();
                string index = File.ReadAllText(Path.Combine(project.InternalDir, "对象清单 Objects.md"));
                Check(index.Contains("| NMR 1 | revised sample |") && index.Contains("sample%20%28B%29.mnova") &&
                    File.ReadAllText(Path.Combine(snapshot, "sample (B).mnova")) == "editable bytes",
                    "current caption and name identify the historical copy without rewriting its contents");
                var links = System.Text.RegularExpressions.Regex.Matches(index, @"\]\(([^)]+)\)");
                Check(links.Count == 3, "object list links to the editable file, raw dataset and historical backup");
                foreach (System.Text.RegularExpressions.Match link in links)
                {
                    string target = Path.Combine(project.InternalDir, Uri.UnescapeDataString(link.Groups[1].Value));
                    Check(File.Exists(target) || Directory.Exists(target), "object list target resolves from its own directory");
                }
            }
            Check(File.ReadAllText(fid) == "edit" && (File.GetAttributes(fid) & FileAttributes.ReadOnly) == 0, "import leaves original data writable and intact");
        }

        static void Check(bool condition, string message)
        {
            if (!condition) throw new InvalidOperationException(message);
            Console.WriteLine("PASS " + message);
        }
    }
}
