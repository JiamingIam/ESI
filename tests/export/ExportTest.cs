using System; using System.IO; using System.Text; using System.Collections.Generic;
namespace ResearchWorkspace {
  public static class ExportTest {
    public static void Main(string[] a) {
      if (a[1] == "--review-regressions") {
        ReviewRegressionTest.Run(a[0]);
        return;
      }
      if (a[1] == "--raw-data") {
        RawDataTest.Run(a[0]);
        return;
      }
      if (a[1] == "--word") {
        string error = WordAutomation.Run(a[2], a[3], 90000);
        if (error != null) throw new InvalidOperationException(error);
        return;
      }
      RwProject p = RwProject.Open(a[0]);
      if (a[1] == "--skel") {
        using (var z = new System.IO.Compression.ZipArchive(File.OpenRead(a[2]))) {
          var d = new System.Xml.XmlDocument(); using (var st = z.GetEntry("word/document.xml").Open()) d.Load(st);
          var ns = new System.Xml.XmlNamespaceManager(d.NameTable); ns.AddNamespace("m", OmmlText.M);
          foreach (System.Xml.XmlNode n in d.SelectNodes("//m:oMath", ns)) Console.WriteLine("DOCX " + OmmlText.Skeleton(n));
        }
        var mf = Json.Read(File.ReadAllText(a[3]));
        foreach (var e in Json.List(mf, "equations")) Console.WriteLine("MAN  " + Json.Str(e, "skeleton"));
        return;
      }
      if (a[1] == "--read") {
        DocxReader r = new DocxReader(p);
        r.Read(File.ReadAllBytes(a[2]));
        File.WriteAllText(a[3], r.Markdown, new UTF8Encoding(false));
        string b = r.BaseMarkdown();
        if (b != null) File.WriteAllText(a[3] + ".base", b, new UTF8Encoding(false));
        Console.WriteLine("export " + r.ExportId + " base " + (b != null) + " revisions " + r.Revisions + " comments " + r.Comments + " pictures " + r.PicturesAdded + " eqKept " + r.EquationsKept + " eqConv " + r.EquationsConverted + " objChanged " + r.ChangedObjects + " merged " + r.MergedCells);
        foreach (var kv in r.NewFiles) Console.WriteLine("new file " + kv.Key + " " + kv.Value.Length);
        return;
      }
      Dictionary<string, object> model = Json.Read(File.ReadAllText(a[1]));
      DocxWriter w = new DocxWriter(p, model, true);
      w.AskWordToUpdateFields = a.Length > 3 && a[3] == "ask";
      string id = Guid.NewGuid().ToString("N");
      w.ExportId = id;
      w.Write(a[2]);
      // as the program does after an export: the Markdown and the equations under the export's id
      string md = a[1].Replace(".json", ".md");
      string dir = Path.Combine(p.Dir, ".rw", "exports"); Directory.CreateDirectory(dir);
      File.WriteAllText(Path.Combine(dir, id + ".md"), File.Exists(md) ? File.ReadAllText(md) : "", new UTF8Encoding(false));
      var man = new Dictionary<string, object>(); man["exportId"] = id; man["headingTop"] = w.TopLevel; man["equations"] = w.EquationsWritten.ToArray(); if (w.FootnoteLabels.Count > 0) man["footnotes"] = w.FootnoteLabels.ToArray();
      File.WriteAllText(Path.Combine(dir, id + ".json"), Json.Write(man), new UTF8Encoding(false));
      Console.WriteLine("pictures " + w.Pictures + ", objects " + w.Objects + ", equations " + w.Equations + ", comments " + w.CommentsWritten + ", footnotes " + w.FootnoteLabels.Count + ", export " + id);
      foreach (string s in w.Problems) Console.WriteLine("problem: " + s);
    }
  }
}
