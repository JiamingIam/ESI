// Reference ESI.exe and WebView2; pass the repository root and (optionally) a native .mnova fixture.
using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Threading.Tasks;
using System.Windows.Forms;
using ResearchWorkspace;

static class CompoundArchiveTest
{
    const BindingFlags Hidden = BindingFlags.Instance | BindingFlags.NonPublic;
    static T Field<T>(MainForm f, string name) { return (T)typeof(MainForm).GetField(name, Hidden).GetValue(f); }
    static void Check(bool ok, string msg) { if (!ok) throw new Exception(msg); Console.WriteLine("PASS " + msg); }
    static Task<string> Js(MainForm f, string script) { return Field<EditorHost>(f,"editor").View.ExecuteScriptAsync(script); }
    static Task<string> ArchiveJs(MainForm f, string script)
    {
        var host=Field<EditorHost>(f,"archiveHost");
        return host==null || host.View.CoreWebView2==null ? Task.FromResult("null") : host.View.ExecuteScriptAsync(script);
    }
    static Task UntilArchive(MainForm f, string script, string description){return Until(f,script,description,true);}
    static async Task Until(MainForm f, string script, string description,bool archive=false)
    {
        for (int i=0; i<140; i++) { if(await (archive?ArchiveJs(f,script):Js(f,script))=="true"){Console.WriteLine("PASS "+description);return;} await Task.Delay(125); }
        throw new Exception(description+"; UI: "+await (archive?ArchiveJs(f,"document.body.innerText.slice(-1400)"):Js(f,"document.body.innerText.slice(-1400)")));
    }
    static string Reaction()
    {
        string parts="";
        for(int i=0;i<3;i++)
        {
            int x=30+i*90, id=10+i*10;
            parts+=string.Format("<fragment id='{0}'><n id='{1}' p='{4} 50'/><n id='{2}' p='{5} 40' Element='{6}'/><b id='{3}' B='{1}' E='{2}'/></fragment>",id,id+1,id+2,id+3,x,x+18,8-i);
        }
        return "<?xml version='1.0'?><CDXML BondLength='18'><page id='1'>"+parts+
            "<t id='72' p='80 48'><s>+</s></t><graphic id='73' GraphicType='Line' ArrowType='FullHead' BoundingBox='191 46 156 46'/></page></CDXML>";
    }
    static async Task Enter(MainForm f, string id = null)
    {
        string selector=id==null?".rw-figure[data-rw-id]":".rw-figure[data-rw-id='"+id+"']";
        await Js(f,"var ai=document.querySelector("+Json.Write(selector)+");ai.scrollIntoView({block:'center'});");
        var controller=Field<EditorHost>(f,"editor").View.CoreWebView2;
        string point=await Js(f,"(()=>{const b=ai.querySelector('img').getBoundingClientRect();return {type:'mouseMoved',x:b.x+b.width/2,y:b.y+b.height/2};})()");
        await controller.CallDevToolsProtocolMethodAsync("Input.dispatchMouseEvent",point);
        await controller.CallDevToolsProtocolMethodAsync("Input.dispatchKeyEvent","{\"type\":\"rawKeyDown\",\"key\":\"Control\",\"code\":\"ControlLeft\",\"modifiers\":2,\"windowsVirtualKeyCode\":17}");
        await controller.CallDevToolsProtocolMethodAsync("Input.dispatchKeyEvent","{\"type\":\"rawKeyDown\",\"key\":\"Alt\",\"code\":\"AltLeft\",\"modifiers\":3,\"windowsVirtualKeyCode\":18}");
        await Until(f,"document.querySelectorAll('.ca-region').length===3","Ctrl+Alt identifies three chemical fragments, excluding plus and arrow");
    }
    static Task<string> Click(MainForm f,string label)
    {
        return ArchiveJs(f,"Array.from(document.querySelectorAll('.ca-panel button')).find(b=>b.textContent==="+Json.Write(label)+").click()");
    }
    static int WordObjects(string path)
    {
        try { using(var zip=new ZipArchive(File.OpenRead(path))) return zip.Entries.Count(e=>e.FullName.StartsWith("word/embeddings/")); }
        catch(IOException){return -1;}
    }
    [STAThread]
    static int Main(string[] args)
    {
        if(args.Length>0 && args[0].StartsWith("--"))return Program.Main(args);
        if(args.Length==0)return 2;
        string root=Path.GetFullPath(args[0]), tmp=Directory.CreateDirectory(Path.Combine(Path.GetTempPath(),"esi-archive-"+Guid.NewGuid().ToString("N"))).FullName;
        Console.WriteLine("Test project: "+tmp);
        string bin=Path.GetDirectoryName(typeof(MainForm).Assembly.Location);
        bool packaged=File.Exists(Path.Combine(bin,"web","editor","index.html"));
        AppPaths.Root=packaged?bin:root; AppPaths.AppDir=packaged?bin:Path.Combine(root,"bin");
        AppPaths.WebDir=Path.Combine(AppPaths.Root,"web","editor"); AppPaths.ScriptsDir=Path.Combine(AppPaths.Root,"scripts");
        AppPaths.DataDir=AppPaths.LogDir=AppPaths.RecoveryDir=AppPaths.MnovaDir=tmp;
        AppPaths.SettingsFile=Path.Combine(tmp,"settings.json"); AppPaths.MnovaStateFile=Path.Combine(tmp,"mnova.txt"); AppPaths.GuardFile=Path.Combine(tmp,"guard.txt"); AppPaths.WebViewDataDir=Path.Combine(tmp,"webview");
        Log.Init("archive");Settings.Current.Language="en";Strings.Apply("en");
        Native.SetProcessDpiAwarenessContext(new IntPtr(-4)); Native.OleInitialize(IntPtr.Zero); Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        string doc;using(var p=RwProject.Create(Path.Combine(tmp,"Manuscript.md")))doc=p.DocumentPath;
        string source=Path.Combine(tmp,"Reaction.cdxml");File.WriteAllText(source,Reaction());
        int exit=1;
        using(var f=new MainForm(doc))
        {
            f.Shown+=async delegate {
                try {
                    for(int i=0;!Field<bool>(f,"editorLoaded")&&i<160;i++)await Task.Delay(100);
                    Check(Field<bool>(f,"editorLoaded"),"opened isolated manuscript");
                    var project=Field<RwProject>(f,"project");
                    Check(Settings.Current.ChemDrawPasteWidth==10,"existing settings use the 10% default");
                    await Js(f,"rw.test.settings('figures');var w=document.querySelector('#chem-paste-width');w.value='101';w.form.requestSubmit()");
                    Check(await Js(f,"!w.validity.valid")=="true","rejects a width above the manuscript");
                    await Js(f,"w.value='23.5';w.form.requestSubmit();rw.test.closeSettings()");
                    for(int i=0;i<40&&Settings.Current.ChemDrawPasteWidth!=23.5;i++)await Task.Delay(100);
                    Settings.Load();
                    Check(Settings.Current.ChemDrawPasteWidth==23.5,"custom 23.5% default survives reloading the saved preferences");
                    var fixture=(ObjectInfo)typeof(MainForm).GetMethod("MakeDrawingFigure",Hidden).Invoke(f,new object[]{source,"ChemDraw",false});
                    var original=new OleObject(f,fixture);
                    try {
                        Check(original.Load(),"opened real ChemDraw object for the clipboard transfer");
                        Check(Native.OleRun(original.Obj)==0,"activated the test drawing's OLE server");
                        System.Runtime.InteropServices.ComTypes.IDataObject transfer;
                        int clipboardHr=original.Obj.GetClipboardData(0,out transfer);
                        if(clipboardHr!=0 || transfer==null || Native.OleQueryCreateFromData(transfer)!=0)
                            transfer=original.Obj as System.Runtime.InteropServices.ComTypes.IDataObject;
                        Check(transfer!=null && Native.OleQueryCreateFromData(transfer)==0,"native ChemDraw data supports an editable OLE paste");
                        typeof(MainForm).GetMethod("PasteObjectData",Hidden).Invoke(f,new object[]{AppAdapter.ForKind("ChemDraw"),transfer,"in-memory ChemDraw clipboard fixture"});
                    } finally {original.Release();}
                    var scheme=project.Objects.Values.Single(o=>o.Id!=fixture.Id);
                    Check(scheme.Kind=="ChemDraw"&&File.Exists(scheme.NativePath),"imported three-fragment drawing through ChemDraw OLE");
                    await Until(f,"!!document.querySelector('.rw-figure[data-rw-id] img')?.naturalWidth","rendered reaction in the manuscript");
                    Check(await Js(f,"rw.test.widths()["+Json.Write(scheme.Id)+"]===23.5")=="true","pasted reaction uses the saved 23.5% default");
                    var dock=Field<AppDock>(f,"dock");
                    var archiveTab=(Button)typeof(AppDock).GetField("archiveTab",Hidden).GetValue(dock);
                    if(archiveTab.Visible)archiveTab.PerformClick();
                    else ((ToolStripMenuItem)typeof(AppDock).GetField("archiveItem",Hidden).GetValue(dock)).PerformClick();
                    await UntilArchive(f,"!!document.querySelector('.ca-shell')","the tool tab opens the archive without selecting a manuscript drawing");
                    await Click(f,"Focus manuscript");
                    Check(await Js(f,"(()=>{const v=rw.test.view(),g=v.state.doc;let pos;g.descendants((n,p)=>{if(n.type.name==='image')pos=p;});const parent=g.resolve(pos).before(1);v.dispatch(v.state.tr.replaceWith(parent,parent+g.nodeAt(parent).nodeSize,v.state.schema.nodes.code_block.create()));return !!document.querySelector('.rw-figure img') && !v.state.doc.toString().includes('code_block');})()")=="true","converting a selected scheme into a code block preserves the figure");
                    await Enter(f);
                    Check(await Js(f,"document.querySelector('.ca-frame').offsetWidth > ai.querySelector('img').offsetWidth")=="true","manuscript figure is enlarged for component selection");
                    await Js(f,"window.dispatchEvent(new KeyboardEvent('keyup',{key:'Alt',ctrlKey:true}))");
                    Check(await Js(f,"!document.querySelector('.ca-picker')")=="true","release closes temporary overlay");
                    await Enter(f);
                    const string dbl="Array.from(document.querySelectorAll('.ca-region')).sort((a,b)=>a.offsetLeft-b.offsetLeft)[1].dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))";
                    await Js(f,dbl);
                    await UntilArchive(f,"!!document.querySelector('.ca-form')","selection opens the binding form in the tool workspace");
                    Check(Field<AppDock>(f,"dock").Area.Contains(Field<EditorHost>(f,"archiveHost").View),"the archive is a child of the tools pane");
                    Check(await Js(f,"!document.querySelector('.ca-panel') && document.querySelector('.ProseMirror').isContentEditable")=="true","the manuscript stays visible and editable while the archive is open");
                    await ArchiveJs(f,"document.querySelector('.ca-form input').value='1b';document.querySelector('.ca-form').requestSubmit()");
                    await UntilArchive(f,"document.querySelector('.ca-panel h1')?.textContent==='1b'","linked middle structure to batch 1");
                    await UntilArchive(f,"document.querySelector('.ca-card img')?.src.includes('/structures/') && document.querySelector('.ca-card img').naturalWidth>0","the first save replaces the inline thumbnail with the portable project image");
                    await UntilArchive(f,"document.querySelector('.ca-analysis dd')?.textContent==='CH5N' && !!document.querySelector('.ca-isotopes i')","Analysis shows ChemDraw methylamine values and isotope peaks for only the selected fragment");
                    await ArchiveJs(f,"document.querySelector('.ca-card.selected').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true}));document.querySelector('.ca-card-menu button').click()");
                    for(int i=0;i<400&&(Field<OleObject>(f,"active")==null || Field<bool>(f,"busy"));i++)await Task.Delay(100);
                    var editing=Field<OleObject>(f,"active");
                    Check(editing!=null && editing.Info.Id==scheme.Id,"the card menu opens the linked editable reaction");
                    dynamic chemical=editing.Obj;
                    Check(chemical.Selection.Atoms.Count==2 && chemical.Selection.Objects.Formula=="CH5N","ChemDraw selects only the linked atoms in the original scheme");
                    typeof(MainForm).GetMethod("ShowArchiveTool",Hidden).Invoke(f,new object[]{null});
                    await UntilArchive(f,"!!document.querySelector('.ca-shell')","returned from ChemDraw to the archive");
                    var place=typeof(MainForm).GetMethod("PlaceWorkspace",Hidden);
                    var second=Screen.AllScreens.FirstOrDefault(s=>s.DeviceName!=Screen.FromControl(f).DeviceName);
                    place.Invoke(f,new object[]{second??Screen.FromControl(f),false});
                    await UntilArchive(f,"document.querySelector('.ca-panel h1')?.textContent==='1b'","detaching the tool window preserves the selected compound");
                    Check(dock.FindForm()!=f && Field<EditorHost>(f,"editor").View.FindForm()==f,
                        second!=null?"archive and writing pane on separate displays":"detached archive and writing pane on separate windows (one display available)");
                    place.Invoke(f,new object[]{null,false});
                    await UntilArchive(f,"document.querySelector('.ca-panel h1')?.textContent==='1b'","returning to split layout preserves the archive");
                    await Click(f,"Focus manuscript");
                    await Js(f,"rw.test.view().dispatch(rw.test.view().state.tr.insertText('Writing alongside the archive',1))");
                    await Until(f,"document.querySelector('.ProseMirror').textContent.includes('Writing alongside the archive')","wrote into the manuscript while the linked record remained open");
                    await UntilArchive(f,"document.querySelector('.ca-panel h1')?.textContent==='1b'","typing on the right preserves the selected compound");
                    await Click(f,"+ Measurement"); await ArchiveJs(f,"document.querySelector('.ca-form').requestSubmit()");
                    await UntilArchive(f,"document.querySelector('.ca-panel h3')?.textContent==='Data files'","created an archive-only proton measurement");
                    string catalog=Directory.GetFiles(Path.Combine(project.Dir,"Compound Archive"),"catalog.json",SearchOption.AllDirectories).Single();
                    var c=Json.List(Json.Read(File.ReadAllText(catalog)),"compounds").Single();var b=Json.List(c,"batches").Single();string run=Json.Str(Json.List(b,"runs").Single(),"id");
                    var storeType=typeof(RwProject).Assembly.GetType("ResearchWorkspace.CompoundArchive");
                    var store=Activator.CreateInstance(storeType,new object[]{project});
                    var add=storeType.GetMethod("AddFile",Hidden);
                    string raw=Directory.CreateDirectory(Path.Combine(tmp,"sample","10")).FullName;
                    File.WriteAllText(Path.Combine(raw,"fid"),"archive-test");File.WriteAllText(Path.Combine(raw,"acqus"),"test");
                    add.Invoke(store,new object[]{run,"raw",raw});
                    string png=Path.Combine(root,"tests","web","fig.png");add.Invoke(store,new object[]{run,"preview",png});
                    if(args.Length>1)add.Invoke(store,new object[]{run,"processed",Path.GetFullPath(args[1])});
                    await Click(f,"Focus manuscript");await Enter(f);await Js(f,dbl);
                    await UntilArchive(f,"document.querySelector('.ca-spectrum')?.naturalWidth>0 && [...document.querySelectorAll('.ca-file')].some(e=>e.textContent.includes('10'))","reopened linked batch with real file preview and complete raw folder");
                    string word=Path.ChangeExtension(doc,".docx");for(int i=0;i<100&&WordObjects(word)!=1;i++)await Task.Delay(150);
                    Check(WordObjects(word)==1,"archive-only run is absent from automatic Word output");
                    using(var zip=new ZipArchive(File.OpenRead(word)))
                    using(var settings=new StreamReader(zip.GetEntry("word/settings.xml").Open()))
                    {
                        string xml=settings.ReadToEnd();
                        Check(xml.Contains("<w:view w:val=\"print\"") && !xml.Contains("<w:updateFields"),
                            "automatic Word companion opens in print layout without requesting a full field refresh");
                    }
                    await Click(f,"Insert into manuscript");
                    await Until(f,"document.querySelectorAll('.rw-figure[data-rw-id]').length===2","inserted selected spectrum into manuscript");
                    string figure=File.ReadAllText(Directory.GetFiles(Path.GetDirectoryName(catalog),"figure.txt",SearchOption.AllDirectories).Single());
                    for(int i=0;i<120&&!File.ReadAllText(doc).Contains(figure);i++)await Task.Delay(150);
                    Check(File.ReadAllText(doc).Contains(figure),"inserted measurement persisted to Markdown");
                    Check(File.ReadAllText(doc).Contains("width=23.5%"),"Markdown preserves the fractional ChemDraw width");
                    await UntilArchive(f,"!!document.querySelector('.ca-shell') && !Array.from(document.querySelectorAll('button')).some(b=>b.textContent==='Insert into manuscript')","insert leaves the archive open and updates the SI status");
                    bool wordOk=false;
                    for(int i=0;i<120&&!wordOk;i++){
                        try{using(var zip=new ZipArchive(File.OpenRead(word))){wordOk=args.Length>1?WordObjects(word)==2:zip.Entries.Count(e=>e.FullName.StartsWith("word/media/"))>=2;}}catch(IOException){}
                        if(!wordOk)await Task.Delay(150);
                    }
                    Check(wordOk,"automatic Word companion contains selected spectrum");
                    Check(File.Exists(Path.Combine(Path.GetDirectoryName(catalog),"Index.md")),"portable Markdown index is present");
                    typeof(MainForm).GetMethod("OpenProject",Hidden).Invoke(f,new object[]{doc});
                    await Task.Delay(800);
                    await Enter(f);await Js(f,dbl);
                    await UntilArchive(f,"document.querySelector('.ca-panel h1')?.textContent==='1b' && document.querySelectorAll('.ca-file').length>=2","project reopen restores structure, batch and measurements");
                    await UntilArchive(f,"document.querySelector('.ca-card img')?.naturalWidth>0","saved thumbnail loads from the project folder");
                    await Click(f,"+ Batch"); await ArchiveJs(f,"document.querySelector('.ca-form input').value='lot-2';document.querySelector('.ca-form').requestSubmit()");
                    await UntilArchive(f,"document.querySelector('.ca-shell main select')?.selectedOptions[0].textContent==='lot-2'","second batch has its own record");
                    Check(await ArchiveJs(f,"!document.querySelector('.ca-file') && document.querySelector('.ca-shell main').textContent.includes('Unconfirmed')")=="true","second batch does not inherit first batch measurements");
                    await Click(f,"Focus manuscript");await Enter(f);await Js(f,dbl);
                    await UntilArchive(f,"document.querySelector('.ca-shell main select')?.selectedOptions[0].textContent==='Batch 1'","reaction still opens the specifically linked batch");
                    await Click(f,"Focus manuscript");
                    typeof(MainForm).GetMethod("MakeFigures",Hidden).Invoke(f,new object[]{new List<string>{png},"manual image test"});
                    await Until(f,"document.querySelectorAll('.rw-figure[data-rw-id]').length===3","imported a plain image for manual tracing");
                    var plain=Field<RwProject>(f,"project").Objects.Values.Single(o=>o.Kind=="Image" && o.Source==png);
                    await Js(f,"rw.test.figureMenu("+Json.Write(plain.Id)+",20,20);document.querySelector('[data-item=compound-archive]').click()");
                    await Until(f,"!!document.querySelector('.ca-frame.drawing')","image context menu enters manual selection");
                    await Js(f,"var fr=document.querySelector('.ca-frame'),br=fr.getBoundingClientRect();window.boxAt=(x,y)=>({type:'mouseMoved',x:br.x+br.width*x,y:br.y+br.height*y});");
                    var core=Field<EditorHost>(f,"editor").View.CoreWebView2;
                    await core.CallDevToolsProtocolMethodAsync("Input.dispatchMouseEvent",await Js(f,"({...boxAt(.15,.15),type:'mousePressed',button:'left',buttons:1,clickCount:1})"));
                    await core.CallDevToolsProtocolMethodAsync("Input.dispatchMouseEvent",await Js(f,"({...boxAt(.80,.80),buttons:1})"));
                    await core.CallDevToolsProtocolMethodAsync("Input.dispatchMouseEvent",await Js(f,"({...boxAt(.80,.80),type:'mouseReleased',button:'left',clickCount:1})"));
                    await UntilArchive(f,"!!document.querySelector('.ca-form')","dragging a manual rectangle opens a binding form");
                    await ArchiveJs(f,"document.querySelector('.ca-form input').value='manual-image';document.querySelector('.ca-form').requestSubmit()");
                    await UntilArchive(f,"document.querySelector('.ca-panel h1')?.textContent==='manual-image'","saved manual region as a separate compound");
                    Check(File.ReadAllText(Path.Combine(Path.GetDirectoryName(catalog),"Index.md")).Contains("measurements/") &&
                        File.ReadAllText(Directory.GetFiles(Path.GetDirectoryName(catalog),"fid",SearchOption.AllDirectories).Single())=="archive-test",
                        "Markdown index links to the portable raw dataset with original FID bytes");
                    await Click(f,"Focus manuscript");
                    var loaded=Field<RwProject>(f,"project").Objects[scheme.Id];
                    string before=loaded.NativeSha1;
                    typeof(MainForm).GetMethod("OpenObject",Hidden,null,new[]{typeof(string),typeof(string)},null)
                        .Invoke(f,new object[]{loaded.Id,loaded.PreviewSrc});
                    for(int i=0;i<420&&(Field<OleObject>(f,"active")==null || Field<bool>(f,"busy"));i++)await Task.Delay(100);
                    Check(Field<OleObject>(f,"active")!=null && !Field<bool>(f,"busy"),"opened editable reaction in the packaged app");
                    dynamic embedded=Field<OleObject>(f,"active").Obj;
                    bool replaced=false;
                    for(int i=1;i<=embedded.Atoms.Count;i++){
                        dynamic atom=embedded.Atoms[i];
                        if(atom.ElementNumber==7){atom.ElementNumber=35;replaced=true;break;}
                    }
                    Check(replaced,"edited only the middle compound in real ChemDraw");
                    typeof(MainForm).GetMethod("FinishWhenFree",Hidden).Invoke(f,new object[]{"finish test edit",0});
                    for(int i=0;i<160&&(loaded.NativeSha1==before||Field<OleObject>(f,"active")!=null);i++)await Task.Delay(100);
                    Check(loaded.NativeSha1!=before,"ESI saved the updated editable reaction");
                    await Enter(f,scheme.Id);await Js(f,dbl);
                    await UntilArchive(f,"!!document.querySelector('.ca-form') && !document.querySelector('.ca-shell')","replacement compound asks for a link instead of opening the old batch");
                    exit=0;
                } catch(Exception ex){Console.Error.WriteLine(ex);}
                f.Close();
            };
            Application.Run(f);
        }
        return exit;
    }
}
