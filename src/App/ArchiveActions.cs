using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

namespace ResearchWorkspace
{
    public partial class MainForm
    {
        EditorHost archiveHost;
        bool archiveReady;
        int archiveGeneration = -1;
        Dictionary<string, object> pendingArchiveNavigation;

        void ResetArchiveTool()
        {
            pendingArchiveNavigation = null;
            archiveGeneration = -1;
            dock.SelectArchive(false);
            if (archiveHost == null) return;
            archiveHost.SetDocumentFolder(null);
            if (archiveReady) archiveHost.Post(EditorHost.Msg("archiveReset"));
        }

        void ShowArchiveTool(Dictionary<string, object> selection)
        {
            if (!editorLoaded || project == null || leavingProject || closing) return;
            if (busy) { Toast(Strings.T("status_busy"), "info"); return; }
            if (!FinishActive("open compound archive")) return;
            dock.SelectArchive(true);
            ApplyWorkspaceLayout();
            if (selection != null || pendingArchiveNavigation == null)
                pendingArchiveNavigation = selection ?? EditorHost.Msg("archiveDirectory");
            if (archiveHost == null)
            {
                var host = new EditorHost("archive.html");
                archiveHost = host;
                host.Message += OnArchiveMessage;
                host.Failed += delegate(string reason) {
                    if (archiveHost != host || closing) return;
                    Log.Write("compound archive view: " + reason);
                    dock.SelectArchive(false); archiveReady = false; archiveGeneration = -1;
                    archiveHost = null; host.View.Dispose();
                    Toast(Strings.Lang == "zh" ? "谱图档案未能打开，请再次点击谱图档案重试。" : "The archive could not open. Select Spectrum archive to retry.", "error");
                };
                dock.Area.Controls.Add(host.View);
                host.View.BringToFront();
                host.Start(AppPaths.WebDir, Strings.Lang, editor.BrowserEnvironment);
            }
            if (archiveHost == null) return;
            archiveHost.View.Visible = true;
            archiveHost.View.BringToFront();
            SendArchiveNavigation();
        }

        void SendArchiveNavigation()
        {
            if (!archiveReady || pendingArchiveNavigation == null || !dock.ArchiveSelected || project == null) return;
            archiveHost.SetDocumentFolder(project.Dir);
            if (archiveGeneration != docGen)
            {
                archiveGeneration = docGen;
                var init = EditorHost.Msg("archiveInit");
                init["gen"] = docGen; init["lang"] = Strings.Lang;
                init["objects"] = project.EditorMeta();
                archiveHost.Post(init);
            }
            var subscribe = EditorHost.Msg("watchArchive");
            subscribe["gen"] = docGen;
            editor.Post(subscribe);
            pendingArchiveNavigation["gen"] = docGen;
            archiveHost.Post(pendingArchiveNavigation);
            pendingArchiveNavigation = null;
        }

        void OnArchiveMessage(Dictionary<string, object> m, CoreWebView2WebMessageReceivedEventArgs e)
        {
            string type = Json.Str(m, "type");
            if (type == "archiveReady")
            {
                archiveReady = true; archiveGeneration = -1; SendArchiveNavigation(); return;
            }
            if (project == null || !editorLoaded || leavingProject || closing || Json.Int(m, "gen") != docGen) return;
            switch (type)
            {
                case "archive": var source = archiveHost; BeginInvoke((Action)delegate { HandleArchive(m, null, source); }); break;
                case "drop": if (m.ContainsKey("archiveRun")) OnDrop(m, e, archiveHost); break;
                case "openObject": OpenObject(Json.Str(m, "id"), ""); break;
                case "focusManuscript": Activate(); editor.View.Focus(); editor.Post(EditorHost.Msg("focusManuscript")); break;
                case "saveManuscript": editor.Post(EditorHost.Msg("saveManuscript")); break;
            }
        }

        string PickArchiveFile(bool folder)
        {
            if (folder)
                using (var picker = new FolderBrowserDialog { ShowNewFolderButton = false, Description = Strings.Lang == "zh" ? "选择完整的实验数据目录" : "Select the complete experimental dataset" })
                    return picker.ShowDialog(this) == DialogResult.OK ? picker.SelectedPath : null;
            using (var picker = new OpenFileDialog { CheckFileExists = true, RestoreDirectory = true })
                return picker.ShowDialog(this) == DialogResult.OK ? picker.FileName : null;
        }

        void SelectArchiveAtoms(OleObject drawing, HashSet<int> ids)
        {
            try
            {
                dynamic document=drawing.Obj;
                dynamic atoms=document.Atoms, bonds=document.Bonds;
                var selected=new List<object>();
                for(int i=1;i<=atoms.Count;i++)
                {
                    dynamic atom=atoms.Item(i);
                    if(ids.Contains((int)atom.ID))selected.Add(atom);
                }
                if(selected.Count!=ids.Count)throw new InvalidDataException();
                document.Objects.Unselect();
                foreach(dynamic atom in selected)atom.Selected=true;
                for(int i=1;i<=bonds.Count;i++)
                {
                    dynamic bond=bonds.Item(i);
                    if(ids.Contains((int)bond.Atom1.ID) && ids.Contains((int)bond.Atom2.ID))bond.Selected=true;
                }
            }
            catch(Exception ex)
            {
                Log.Write("archive selection: "+ex.Message);
                Toast(Strings.Lang=="zh"?"原图已打开，ChemDraw 未能定位全部选中原子。":"Drawing opened. ChemDraw could not select every linked atom.","info");
            }
        }

        async void HandleArchive(Dictionary<string, object> request, List<string> dropped = null, EditorHost sourceHost = null)
        {
            int generation = Json.Int(request, "gen");
            if (project == null || !editorLoaded || closing || generation != docGen) return;
            var current = project;
            var reply = EditorHost.Msg(dropped == null ? "archiveReply" : "archiveDropped");
            reply["gen"] = generation;
            reply["request"] = Json.Str(request, "request");
            string action = Json.Str(request, "action"), run = Json.Str(request, "run");
            reply["run"] = run;
            try
            {
                var archive = new CompoundArchive(current);
                if (action == "analysis")
                {
                    reply["analysis"] = await ChemDrawAnalysis.Read(Json.Str(request,"format"), Json.Str(request,"data"));
                }
                else if (action == "openStructure")
                {
                    string fig=Json.Str(request,"fig"), key=Json.Str(request,"key");
                    ObjectInfo drawing;
                    bool linked=Json.List(archive.Read(),"links").Any(l=>Json.Str(l,"fig")==fig && Json.Str(l,"key")==key &&
                        Json.Str(l,"compound")==Json.Str(request,"compound"));
                    if (!linked || !current.Objects.TryGetValue(fig,out drawing) || drawing.Kind!="ChemDraw" ||
                        !String.Equals(Json.Str(request,"hash"),NativeSync.Sha1(NativeSync.ReadFileShared(drawing.NativePath)),StringComparison.OrdinalIgnoreCase))
                        throw new IOException(Strings.Lang=="zh"?"原图已更改，请重新选择结构。":"The drawing changed. Select the structure again.");
                    var ids=request["atomIds"] as System.Collections.IList;
                    if (ids==null || ids.Count==0) throw new InvalidDataException("Missing structure atoms.");
                    if (busy) throw new IOException(Strings.T("status_busy"));
                    OpenObject(fig,"",0,new HashSet<int>(ids.Cast<object>().Select(x=>Convert.ToInt32(x))));
                }
                else if (action == "read")
                {
                    reply["catalog"] = archive.Read();
                    reply["root"] = archive.RelativeRoot;
                    if (Json.Str(request, "status") == "True") reply["rawRuns"] = archive.RunsWithRawData().ToArray();
                }
                else if (action == "save")
                {
                    var catalog = request["catalog"] as Dictionary<string, object>;
                    if (catalog == null || !catalog.ContainsKey("compounds") || !catalog.ContainsKey("links")) throw new InvalidDataException();
                    archive.Save(catalog, Json.Int(request, "revision"));
                    reply["catalog"] = catalog;
                }
                else if (action == "addDrawing")
                {
                    using (var d = new OpenFileDialog { RestoreDirectory = true, Filter = "ChemDraw / Images|*.cdx;*.cdxml;*.png;*.jpg;*.jpeg;*.bmp;*.gif;*.tif;*.tiff;*.webp" })
                    {
                        if (d.ShowDialog(this) == DialogResult.OK && current == project && generation == docGen)
                        {
                            if (busy) throw new IOException(Strings.T("status_busy"));
                            busy = true;
                            try
                            {
                                var info = HasExt(d.FileName, ChemDrawExts) ? MakeDrawingFigure(d.FileName, "ChemDraw", false) : MakePictureFigure(d.FileName, false);
                                if (info != null) reply["drawing"] = info.ToEditorMeta();
                            }
                            finally { busy = false; }
                        }
                    }
                }
                else
                {
                    var catalog = archive.Read();
                    bool exists = Json.List(catalog, "compounds").SelectMany(c => Json.List(c, "batches"))
                        .SelectMany(b => Json.List(b, "runs")).Any(r => Json.Str(r, "id") == run);
                    if (!exists) throw new IOException("Unknown measurement.");
                    if (action == "attach" || dropped != null)
                    {
                        var sources = dropped ?? new List<string> { PickArchiveFile(Json.Str(request, "folder") == "True") };
                        await Task.Run(delegate {
                            foreach (string input in sources.Where(p => p != null))
                            {
                                string source = input, role = Json.Str(request, "role");
                                if (dropped != null) role = Directory.Exists(source) ? "raw" : HasExt(source, PictureExts) ? "preview" :
                                    Path.GetExtension(source).Equals(".mnova", StringComparison.OrdinalIgnoreCase) ? "processed" :
                                    RawData.Describe(source) != null ? "raw" : "other";
                                if (role == "raw" && File.Exists(source))
                                {
                                    var dataset = RawData.Describe(source);
                                    if (dataset != null && dataset.ExpDir != null) source = dataset.ExpDir;
                                }
                                archive.AddFile(run, role, source);
                            }
                        });
                    }
                    if (current != project || generation != docGen || closing) return;
                    var files = archive.Files(run).ToList();
                    var selected = files.FirstOrDefault(f => Json.Str(f, "id") == Json.Str(request, "file"));
                    string path = Json.Str(selected, "path");
                    string ext = Path.GetExtension(path).ToLowerInvariant();
                    ObjectInfo figure;
                    current.Objects.TryGetValue(archive.Figure(run), out figure);
                    if (action == "open" && selected != null)
                    {
                        if (File.Exists(path) && new[] { ".mnova", ".png", ".jpg", ".jpeg", ".pdf", ".tif", ".tiff", ".jdf" }.Contains(ext))
                            Process.Start(new ProcessStartInfo(path) { UseShellExecute = true });
                        else Process.Start("explorer.exe", (Directory.Exists(path) ? "" : "/select,") + "\"" + path + "\"");
                    }
                    if (action == "prepare" || action == "insert")
                    {
                        if (busy) throw new IOException(Strings.T("status_busy"));
                        busy = true;
                        try
                        {
                            if (figure == null)
                            {
                                if (selected == null) throw new IOException(Strings.Lang == "zh" ? "请先选择积分谱或谱图图片。" : "Select a processed spectrum or preview image.");
                                if (ext == ".mnova")
                                {
                                    var mnova = AppAdapter.Get<MnovaAdapter>();
                                    if (mnova == null || !mnova.Installed) throw new IOException(Strings.F("dlg_app_not_installed", "Mnova"));
                                    figure = MakeMnovaFigure(mnova, path, Path.GetFileName(path), false);
                                }
                                else if (action == "insert" && HasExt(path, PictureExts))
                                {
                                    figure = MakePictureFigure(path, false);
                                }
                                if (figure == null) throw new IOException(Strings.Lang == "zh" ? "请使用 Mnova 文件或谱图图片。" : "Choose a Mnova file or a spectrum image.");
                                try { archive.Figure(run, figure.Id); }
                                catch { RemoveFailedObject(figure); current.WriteObjectList(); throw; }
                            }
                            if (action == "insert")
                            {
                                var insert = EditorHost.Msg("insertArchiveFigure");
                                insert["gen"] = generation;
                                insert["markdown"] = figure.FigureMarkdown(ObjectInfo.EscapeMd(figure.Name));
                                insert["objects"] = new object[] { figure.ToEditorMeta() };
                                editor.Post(insert);
                            }
                        }
                        finally { busy = false; }
                    }
                    foreach (var f in files) { f["src"] = current.Rel(Json.Str(f, "path")); f.Remove("path"); }
                    reply["files"] = files;
                    if (figure != null) reply["figure"] = figure.ToEditorMeta();
                }
                if (action == "save" || action == "attach" || dropped != null)
                {
                    try { archive.WriteIndex(); }
                    catch (IOException ex) { reply["warning"] = "Index.md: " + ex.Message; }
                    catch (UnauthorizedAccessException ex) { reply["warning"] = "Index.md: " + ex.Message; }
                }
            }
            catch (Exception ex) { reply["error"] = ex.Message; Log.Write("compound archive: " + ex.Message); }
            if (!closing && generation == docGen && current == project && (sourceHost == null || sourceHost == archiveHost))
                (sourceHost ?? editor).Post(reply);
        }
    }
}
