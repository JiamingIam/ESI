import { reactionRegions } from "./reaction.js";
import "./compound-archive.css";

function element(tag, text, cls) {
  const e = document.createElement(tag);
  if (text != null) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}
function button(text, click, cls) {
  const e = element("button", text, cls); e.type = "button"; e.addEventListener("click", click); return e;
}
function select(items, value, change, label) {
  const e = element("select"); e.setAttribute("aria-label", label);
  for (const [id, name] of items) e.add(new Option(name, id));
  e.value = value; e.onchange = () => change(e.value); return e;
}
function safeURL(path) {
  if (!path || /^(?:[a-z]+:|[\\/])|(?:^|[\\/])\.\.(?:[\\/]|$)/i.test(path)) throw Error("Invalid project file");
  return new URL(path.split("/").map(encodeURIComponent).join("/"), document.baseURI).href;
}
const uid = () => crypto.randomUUID();
const kinds = ["¹H NMR", "¹³C NMR", "LC–MS"];
const picture = f => !f.directory && /\.(png|jpe?g|gif|bmp|webp)$/i.test(f.name);
const processed = f => !f.directory && /\.mnova$/i.test(f.name);

async function drawing(meta) {
  const image = new Image(); image.crossOrigin = "anonymous";
  image.src = safeURL(meta.src) + "?archive=" + encodeURIComponent(meta.v || "");
  await image.decode();
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 1400 / Math.max(image.width, image.height));
  canvas.width = Math.max(1, Math.round(image.width * scale)); canvas.height = Math.max(1, Math.round(image.height * scale));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "white"; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const hash = await crypto.subtle.digest("SHA-256", data);
  const version = [...new Uint8Array(hash).slice(0, 12)].map(v => v.toString(16).padStart(2,"0")).join("");
  let regions = [];
  if (meta.kind === "ChemDraw" && meta.file) {
    try {
      const resp = await fetch(safeURL(meta.file), { cache: "no-store" });
      if (resp.ok) regions = await reactionRegions(await resp.arrayBuffer());
    } catch { /* A missing source or an unrecognized drawing can still be linked by hand. */ }
  }
  let l = canvas.width, t = canvas.height, r = 0, b = 0;
  for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) {
    const i = (y * canvas.width + x) * 4;
    if (Math.min(data[i], data[i+1], data[i+2]) >= 215) continue;
    l = Math.min(l,x); r = Math.max(r,x+1); t = Math.min(t,y); b = Math.max(b,y+1);
  }
  if (r > l && b > t) for (const region of regions) {
    const [x,y,right,bottom] = region.rect;
    region.rect = [Math.max(0,(l+x*(r-l)-2)/canvas.width), Math.max(0,(t+y*(b-t)-2)/canvas.height),
      Math.min(1,(l+right*(r-l)+2)/canvas.width), Math.min(1,(t+bottom*(b-t)+2)/canvas.height)];
  }
  return { image, canvas, regions, version };
}

function thumbnail(canvas, rect) {
  const [x,y,r,b] = rect, w = Math.max(1,(r-x)*canvas.width), h = Math.max(1,(b-y)*canvas.height);
  const out = document.createElement("canvas"); out.width = 256; out.height = 132;
  const ctx = out.getContext("2d"), scale = Math.min(240/w,118/h);
  ctx.fillStyle = "#fff"; ctx.fillRect(0,0,256,132);
  ctx.drawImage(canvas,x*canvas.width,y*canvas.height,w,h,(256-w*scale)/2,(132-h*scale)/2,w*scale,h*scale);
  return out.toDataURL("image/png");
}

export function compoundArchive(host) {
  const tr = (zh,en) => host.zh() ? zh : en;
  let catalog, panel, picker, transient, hover, selected, batchId, type, runId, statusFilter = "", query = "";
  let sequence = 0, drawSequence = 0, detailSequence = 0, cache = new Map(), pending = new Map();
  let activeElement, savePending = false, archiveRoot = "", rawRuns = null, surface = false;
  const analyses=new Map();
  let cardMenu=null;
  function dismissCardMenu(){cardMenu?.remove();cardMenu=null;}
  document.addEventListener("pointerdown",e=>{if(cardMenu&&!cardMenu.contains(e.target))dismissCardMenu();},true);
  function syncSurface() {
    const visible=!!(panel||picker);
    if(visible===surface)return;
    surface=visible; host.send({type:"archiveSurface",visible,gen:host.gen()});
  }
  const request = (action, extra = {}) => new Promise((resolve,reject) => {
    const id = uid(); pending.set(id,{resolve,reject});
    host.send({ type:"archive", action, request:id, gen:host.gen(), ...extra });
  });
  function reply(m) {
    const p = pending.get(m.request);
    if (!p || m.gen !== host.gen()) return;
    pending.delete(m.request); if (m.error) p.reject(Error(m.error)); else p.resolve(m);
    if (m.warning) host.notice(m.warning);
  }
  function failed(e) { if (e?.name !== "AbortError") host.notice(e.message || String(e)); }
  const guard = fn => (...args) => Promise.resolve().then(() => fn(...args)).catch(failed);
  async function read(status = false) {
    const res = await request("read",{status});
    catalog = res.catalog; archiveRoot = res.root;
    if(res.rawRuns) rawRuns = new Set(res.rawRuns);
  }
  async function change(fn) {
    if (savePending) throw Error(tr("正在保存，请稍候。","Saving, please wait."));
    const gen = host.gen(), next = structuredClone(catalog); fn(next); savePending = true;
    try { const res = await request("save",{revision:next.revision,catalog:next}); catalog=res.catalog; }
    catch (err) { if (gen === host.gen()) { await read(); if (panel) render(); } throw err; }
    finally { if (gen === host.gen()) savePending=false; }
  }
  function dropPicker() { drawSequence++; picker?.remove(); picker=null; transient=false; syncSurface(); }
  function close() {
    dismissCardMenu();analyses.clear();
    sequence++; detailSequence++; dropPicker(); panel?.remove(); panel=null;
    syncSurface(); if (activeElement?.isConnected) activeElement.focus({preventScroll:true}); activeElement=null;
  }
  function reset() {
    close(); cache.clear(); catalog=null; rawRuns=null; selected=batchId=runId=query=statusFilter=""; hover=null; savePending=false;
    for (const p of pending.values()) p.reject(new DOMException("Project changed","AbortError")); pending.clear();
  }
  function newBatch(name) { return {id:uid(),name,states:{},runs:[]}; }
  const find = () => catalog?.compounds.find(c => c.id === selected);
  const currentBatch = c => c?.batches.find(b => b.id === batchId) || c?.batches[0];
  const currentLink = (fig,key) => catalog?.links.find(l => l.fig === fig && l.key === key);
  function showPanel() {
    dropPicker(); panel?.remove(); panel=element("section",null,"ca-panel"); panel.tabIndex=-1;
    panel.setAttribute("role",host.docked ? "region" : "dialog");
    if (!host.docked) panel.setAttribute("aria-modal","true");
    panel.setAttribute("aria-label",tr("化合物结构目录","Compound archive"));
    document.body.append(panel); syncSurface(); panel.focus({preventScroll:true});
  }
  async function directory() {
    const token=++sequence; activeElement=document.activeElement;
    await read(true); if (token!==sequence) return;
    showPanel(); render();
  }
  function form(title, fields, submit, cancel) {
    const card=element("form",null,"ca-form"); card.append(element("h2",title)); const inputs={};
    for (const f of fields) {
      const label=element("label",f.label), input=f.input || element("input");
      if (!f.input) { input.value=f.value || ""; input.required=!!f.required; input.maxLength=160; }
      label.append(input); card.append(label); inputs[f.key]=input;
    }
    const actions=element("div",null,"ca-actions"), ok=element("button",tr("保存","Save"),"ca-primary");
    actions.append(button(tr("取消","Cancel"),cancel),ok); card.append(actions);
    card.onsubmit=e=>{e.preventDefault();ok.disabled=true;guard(async()=>{try {await submit(inputs);} finally {ok.disabled=false;}})();};
    panel.replaceChildren(card); (card.querySelector("input,select")||card).focus();
  }
  function bind(region, fig, canvas, version, editing=false) {
    if (host.openInTools) {
      const thumb=thumbnail(canvas,region.rect);
      dropPicker();
      host.openInTools({fig,region,version,editing,thumb,drawing:host.meta(fig)});
      return;
    }
    const link=currentLink(fig,region.key), shownVersion=host.meta(fig)?.v;
    if (link && !editing) { selected=link.compound; batchId=link.batch; type=kinds[0]; runId=""; showPanel(); render(); return; }
    showPanel();
    const fresh=tr("新建化合物","New compound"), first=tr("第一批","Batch 1");
    const choice=select([["",fresh],...catalog.compounds.map(c=>[c.id,c.label])],link?.compound||"",sync,tr("化合物","Compound"));
    const batches=element("select"), name=element("input"), batchName=element("input");
    name.maxLength=120; batchName.maxLength=120;
    function sync() {
      const c=catalog.compounds.find(v=>v.id===choice.value);
      name.disabled=!!c; name.required=!c; name.value=c?.label||"";
      batches.replaceChildren(...(c?.batches||[]).map(b=>new Option(b.name,b.id)),new Option(tr("新建批次","New batch"),""));
      if (c?.batches.some(b=>b.id===link?.batch)) batches.value=link.batch;
      syncBatch();
    }
    function syncBatch() { batchName.disabled=!!batches.value; batchName.required=!batches.value; batchName.value=batches.value?"":first; }
    batches.onchange=syncBatch; sync();
    form(tr("关联结构档案","Link compound record"),[
      {key:"compound",label:tr("结构目录","Compound archive"),input:choice},
      {key:"label",label:tr("化合物编号 / 名称","Compound number / name"),input:name},
      {key:"batch",label:tr("本反应使用的批次","Batch used in this reaction"),input:batches},
      {key:"newBatch",label:tr("新批次名称","New batch name"),input:batchName}
    ], async()=>{
      let sid,bid;
      if (host.meta(fig)?.v !== shownVersion) throw Error(tr("反应图已更改，请重新选择结构。","The scheme changed. Select the structure again."));
      await change(next=>{
        let c=next.compounds.find(v=>v.id===choice.value);
        if (!c) {
          const label=name.value.trim(); if (!label) throw Error(tr("请输入编号。","Enter a compound number."));
          if (next.compounds.some(v=>v.label.toLowerCase()===label.toLowerCase())) throw Error(tr("编号已存在，请选择对应档案。","Choose the existing compound with this number."));
          c={id:uid(),label,notes:"",batches:[]}; next.compounds.push(c);
        }
        let b=c.batches.find(v=>v.id===batches.value);
        if (!b) {
          const label=batchName.value.trim(); if (!label) throw Error(tr("请输入批次名称。","Enter a batch name."));
          if (c.batches.some(v=>v.name===label)) throw Error(tr("该批次已存在。","This batch already exists."));
          b=newBatch(label); c.batches.push(b);
        }
        if (!c.thumb) c.thumb=typeof canvas==="string" ? canvas : thumbnail(canvas,region.rect);
        next.links=next.links.filter(l=>{
          if(l.fig!==fig)return true;
          if(l.key===region.key)return false;
          if(region.key.startsWith("frag:") && l.key.split(":").slice(0,2).join(":")===region.key.split(":").slice(0,2).join(":"))return false;
          if(region.key.startsWith("manual:") && l.version===version && l.rect){
            const x=(l.rect[0]+l.rect[2])/2,y=(l.rect[1]+l.rect[3])/2;
            if(x>=region.rect[0]&&x<=region.rect[2]&&y>=region.rect[1]&&y<=region.rect[3])return false;
          }
          return true;
        });
        next.links.push({fig,key:region.key,compound:c.id,batch:b.id,rect:region.rect,version});
        sid=c.id;bid=b.id;
      });
      selected=sid;batchId=bid;type=kinds[0];runId="";render();
    },host.docked ? render : close);
    if(link)panel.querySelector(".ca-form").append(button(tr("解除这个框的关联","Unlink this region"),guard(async()=>{
      await change(next=>{next.links=next.links.filter(l=>!(l.fig===fig && l.key===region.key));});
      if(host.docked)render();else close();
    })));
  }
  async function pick(fig, anchor, held) {
    const m=host.meta(fig); if (!host.editable() || !["ChemDraw","Image"].includes(m?.kind)) return;
    if (picker?.dataset.fig===fig) return;
    dropPicker(); const token=drawSequence;
    transient=held; activeElement=document.activeElement;
    picker=element("section",null,"ca-picker"); picker.dataset.fig=fig; picker.setAttribute("role","dialog");
    const z=picker; z.append(element("span",tr("正在读取结构…","Reading drawing…"))); document.body.append(z);syncSurface();
    const pos=anchor?.getBoundingClientRect();
    try {
      const key=fig+":"+m.v;
      if (!cache.has(key)) { if(cache.size>=5) cache.delete(cache.keys().next().value); cache.set(key,drawing(m).catch(e=>{cache.delete(key);throw e;})); }
      const [drawingData]=await Promise.all([cache.get(key),read()]);
      if (token!==drawSequence) return;
      const {image,canvas,regions,version}=drawingData;
      const title=element("header"); title.append(element("strong",tr("查看结构档案","Inspect structures")),button("×",()=>{dropPicker();if(host.docked)render();}));
      const frame=element("div",null,"ca-frame"), img=element("img"); img.src=image.src;img.draggable=false;frame.append(img);
      const hint=element("small"), manual=button(tr("手动框选 / 合并","Draw / combine regions"),()=>{ manual.classList.toggle("active");frame.classList.toggle("drawing"); transient=false; });
      hint.textContent=tr("双击结构查看档案","Double-click a structure to open its record");
      const foot=element("footer");foot.append(hint,manual); z.replaceChildren(title,frame,foot);
      const w=Math.min(innerWidth-24,Math.max(620,Math.min(860,pos?.width||680)), (innerHeight*.62)*image.width/image.height);
      frame.style.width=Math.max(50,w)+"px"; img.style.aspectRatio=image.width+"/"+image.height;
      const area=z.getBoundingClientRect();
      z.style.left=Math.max(6,Math.min(innerWidth-area.width-6,(pos?.left||0)+(pos?.width||area.width)/2-area.width/2))+"px";
      z.style.top=Math.max(6,Math.min(innerHeight-area.height-6,(pos?.top||0)+(pos?.height||area.height)/2-area.height/2))+"px";
      const drawn=catalog.links.filter(l=>l.fig===fig && l.key.startsWith("manual:"));
      const custom=drawn.filter(l=>l.version===version);
      const inside=(a,b)=>{const x=(a[0]+a[2])/2,y=(a[1]+a[3])/2;return x>=b[0]&&x<=b[2]&&y>=b[1]&&y<=b[3];};
      function box(region) {
        if(region.legacyKey && !currentLink(fig,region.key) && currentLink(fig,region.legacyKey))
          region={...region,key:region.legacyKey};
        const link=currentLink(fig,region.key), c=catalog.compounds.find(v=>v.id===link?.compound), b=c?.batches.find(v=>v.id===link.batch);
        const el=button("",()=>{}, "ca-region"); const [x,y,r,bottom]=region.rect;
        Object.assign(el.style,{left:(100*x)+"%",top:(100*y)+"%",width:(100*(r-x))+"%",height:(100*(bottom-y))+"%"});
        const status=b?.runs.some(run=>run.type===kinds[0])? tr("已测","measured") : b?.states[kinds[0]]==="unmeasured"?tr("未测","not measured"):tr("待确认","unconfirmed");
        const changed=!c && region.key.startsWith("frag:") && catalog.links.some(l=>l.fig===fig && l.key.split(":")[1]===region.key.split(":")[1]);
        el.title=c?c.label+" · "+b?.name+" · ¹H NMR "+status:changed?tr("结构已更改，请重新关联","Structure changed — link again"):tr("关联档案","Link a record");
        if(changed)el.classList.add("ca-changed");
        el.setAttribute("aria-label",el.title);el.append(element("span",c?.label||"+"));
        const open=()=>{
          if(host.meta(fig)?.v!==m.v){dropPicker();host.notice(tr("图已更新，请重新选择结构。","The drawing changed. Select the structure again."));return;}
          bind(region,fig,canvas,version);
        };
        el.ondblclick=e=>{e.preventDefault();e.stopPropagation();open();};
        el.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();open();}};
        el.oncontextmenu=e=>{e.preventDefault();bind(region,fig,canvas,version,true);};frame.append(el);
      }
      regions.filter(r=>!custom.some(c=>inside(r.rect,c.rect))).concat(custom).forEach(box);
      if (!regions.length&&!custom.length) {manual.classList.add("active");frame.classList.add("drawing");hint.textContent=tr("拖出一个框，选择化合物","Drag a box around a compound");}
      if(drawn.length>custom.length)hint.textContent=tr("原图有改动，请重新确认手动框选的结构。","Drawing changed. Recheck manually drawn regions.");
      let start,ghost;
      const point=e=>{const a=frame.getBoundingClientRect();return [Math.max(0,Math.min(1,(e.clientX-a.left)/a.width)),Math.max(0,Math.min(1,(e.clientY-a.top)/a.height))];};
      const coords=end=>[Math.min(start[0],end[0]),Math.min(start[1],end[1]),Math.max(start[0],end[0]),Math.max(start[1],end[1])];
      frame.onpointerdown=e=>{if(!frame.classList.contains("drawing")||e.button!==0)return;e.preventDefault();frame.setPointerCapture(e.pointerId);start=point(e);ghost=element("span",null,"ca-region ca-ghost");frame.append(ghost);};
      frame.onpointermove=e=>{if(!start)return;const [x,y,r,b]=coords(point(e));Object.assign(ghost.style,{left:x*100+"%",top:y*100+"%",width:(r-x)*100+"%",height:(b-y)*100+"%"});};
      frame.onpointercancel=()=>{start=null;ghost?.remove();};
      frame.onpointerup=e=>{if(!start)return;const rect=coords(point(e));start=null;ghost?.remove();if(rect[2]-rect[0]>.012&&rect[3]-rect[1]>.012)bind({key:"manual:"+uid(),rect},fig,canvas,version);};
    } catch(e) { if(token===drawSequence) {dropPicker();failed(e);} }
  }

  function render() {
    if (!panel || !catalog) return;
    dismissCardMenu();
    const epoch=++detailSequence;
    const shell=element("div",null,"ca-shell"), nav=element("nav"), body=element("main");
    const bar=element("header",null,"ca-top");
    bar.append(element("strong",tr("化合物结构目录","Compound archive")),button(tr("回到正文","Focus manuscript"),host.focusManuscript || close));
    nav.append(element("h2",tr("结构目录","Structures")));
    const search=element("input");search.type="search";search.placeholder=tr("搜索编号或名称","Find number or name");search.value=query;
    const filter=select([["",tr("全部批次","All batches")],["unmeasured",tr("氢谱未测","¹H NMR not measured")],["unknown",tr("氢谱待确认","¹H NMR unconfirmed")],["noRaw",tr("已测氢谱 · 缺原始数据","Measured ¹H NMR · raw data missing")]],
      statusFilter,guard(async v=>{if(v==="noRaw")await read(true);statusFilter=v;list();}),tr("筛选批次","Filter batches"));
    const cards=element("div",null,"ca-cards");
    nav.append(search,filter,button(tr("＋ 导入结构","+ Import drawing"),guard(async()=>{
      const res=await request("addDrawing");
      if(!res.drawing || !panel)return;
      host.remember(res.drawing);await pick(res.drawing.id,null,false);
    })),cards);
    function matches(b) {
      if(statusFilter==="noRaw")return b.runs.some(r=>r.type===kinds[0]&&!rawRuns?.has(r.id));
      return !statusFilter || (!b.runs.some(r=>r.type===kinds[0]) && (b.states[kinds[0]]||"unknown")===statusFilter);
    }
    function list() {
      cards.replaceChildren(); for(const c of catalog.compounds) {
        if(!(c.label+" "+(c.notes||"")).toLowerCase().includes(query.toLowerCase()) || !c.batches.some(matches))continue;
        const card=button("",()=>{selected=c.id;batchId=c.batches.find(matches)?.id;type=kinds[0];runId="";render();},"ca-card");
        const showMenu=e=>{
          e.preventDefault();selected=c.id;batchId=currentBatch(c)?.id;runId="";render();
          const link=structureLink(c);
          cardMenu=element("div",null,"ca-card-menu");cardMenu.setAttribute("role","menu");
          const open=button(tr("在 ChemDraw 中打开","Open in ChemDraw"),guard(async()=>{
            dismissCardMenu();const part=await resolveStructure(link);
            await request("openStructure",{fig:link.fig,key:link.key,compound:c.id,atomIds:part.atomIds,hash:part.hash});
          }));
          open.disabled=!link;open.setAttribute("role","menuitem");cardMenu.append(open);panel.append(cardMenu);
          const anchor=panel.querySelector(".ca-card.selected").getBoundingClientRect();
          cardMenu.style.left=Math.max(2,Math.min(innerWidth-cardMenu.offsetWidth-3,e.clientX||anchor.left))+"px";
          cardMenu.style.top=Math.max(2,Math.min(innerHeight-cardMenu.offsetHeight-3,e.clientY||anchor.bottom))+"px";open.focus();
        };
        card.oncontextmenu=showMenu;
        card.onkeydown=e=>{if(e.key==="ContextMenu"||(e.shiftKey&&e.key==="F10"))showMenu(e);};
        if(c.id===selected)card.classList.add("selected");
        if(c.thumb?.startsWith("data:image/png;base64,") || c.thumb?.startsWith("structures/")){
          const img=element("img");img.src=c.thumb.startsWith("data:")?c.thumb:safeURL(archiveRoot+"/"+c.thumb);img.alt=c.label;card.append(img);
        }
        card.append(element("strong",c.label));cards.append(card);
      }
    }
    search.oninput=()=>{query=search.value;list();};
    if(!find())selected=catalog.compounds[0]?.id;
    list();shell.append(nav,body);panel.replaceChildren(bar,shell);
    const c=find();if(!c){body.append(element("h2",tr("建立第一份结构档案","Create your first record")),element("p",tr("回到文稿，将鼠标放在反应图上并按住 Ctrl + Alt，双击其中一个结构即可建档。图片也可以右键手动框选。","Hover over a reaction in the manuscript, hold Ctrl + Alt and double-click a structure. Right-click an image to draw a region by hand.")));return;}
    const b=currentBatch(c);batchId=b.id;
    const head=element("div",null,"ca-actions");head.append(element("h1",c.label),
      select(c.batches.map(v=>[v.id,v.name]),b.id,id=>{batchId=id;runId="";render();},tr("批次","Batch")),
      button(tr("＋ 批次","+ Batch"),()=>form(tr("新建批次","Add batch"),[{key:"name",label:tr("批次名称","Batch name"),required:true}],async f=>{
        const name=f.name.value.trim();if(!name || c.batches.some(v=>v.name===name))throw Error(tr("请填写唯一的批次名称。","Enter a unique batch name."));
        const batch=newBatch(name);await change(n=>n.compounds.find(v=>v.id===c.id).batches.push(batch));batchId=batch.id;runId="";render();
      },render)),
      button(tr("编辑档案","Edit record"),()=>form(tr("编辑化合物","Edit compound"),[
        {key:"label",label:tr("化合物编号 / 名称","Compound number / name"),value:c.label,required:true},
        {key:"notes",label:tr("说明","Notes"),value:c.notes},{key:"batch",label:tr("批次名称","Batch name"),value:b.name,required:true}
      ],async f=>{await change(n=>{
        const target=n.compounds.find(v=>v.id===c.id), label=f.label.value.trim(), batch=f.batch.value.trim();
        if(!label || !batch || n.compounds.some(v=>v.id!==c.id&&v.label.toLowerCase()===label.toLowerCase()) || target.batches.some(v=>v.id!==b.id&&v.name===batch))
          throw Error(tr("编号和批次名称须唯一。","Enter a unique compound and batch name."));
        target.label=label;target.notes=f.notes.value.trim();target.batches.find(v=>v.id===b.id).name=batch;
      });render();},render)));
    body.append(head);if(c.notes)body.append(element("p",c.notes));
    const analysis=element("section",null,"ca-analysis");body.append(analysis);
    analysis.append(element("h2",tr("ChemDraw 结构分析","ChemDraw Analysis")));
    const link=structureLink(c);
    const status=element("small",link?tr("正在读取…","Reading…"):tr("关联 ChemDraw 中的单个结构后可查看分析。","Link an individual ChemDraw structure to view its analysis."));
    analysis.append(status);
    if(link)showAnalysis(link,analysis,status,epoch);
    const usages=[...new Set(catalog.links.filter(l=>l.compound===c.id&&l.batch===b.id).map(l=>l.fig))].map(id=>host.caption(id)).filter(Boolean);
    if(usages.length)body.append(element("small",tr("关联反应图　","Linked schemes　")+usages.join(" · ")));
    const tabs=element("div",null,"ca-tabs"), types=[...new Set([...kinds,...Object.keys(b.states),...b.runs.map(r=>r.type)])];
    if(!types.includes(type))type=types[0];
    for(const k of types){
      const count=b.runs.filter(r=>r.type===k).length;
      const info=count?String(count):b.states[k]==="unmeasured"?tr("未测","not measured"):tr("待确认","unconfirmed");
      tabs.append(button(k+" · "+info,()=>{type=k;runId="";render();},k===type?"active":""));
    }
    const mutateBatch=fn=>change(n=>fn(n.compounds.find(v=>v.id===c.id).batches.find(v=>v.id===b.id)));
    tabs.append(button("+",()=>form(tr("添加谱种","Add technique"),[{key:"name",label:tr("谱种名称","Technique"),required:true}],async f=>{
      const name=f.name.value.trim();if(!name)return;
      await mutateBatch(v=>{if(!v.states[name])v.states[name]="unknown";});type=name;render();
    },render)));body.append(tabs);
    const runs=b.runs.filter(r=>r.type===type);
    const run=runs.find(r=>r.id===runId)||runs[0];runId=run?.id;
    const strip=element("div",null,"ca-actions");
    if(run)strip.append(select(runs.map(r=>[r.id,r.name]),run.id,id=>{runId=id;render();},tr("测量记录","Measurement")));
    else strip.append(select([["unknown",tr("待确认","Unconfirmed")],["unmeasured",tr("未测","Not measured")]],b.states[type]||"unknown",
      guard(async v=>{await mutateBatch(batch=>{batch.states[type]=v;});render();}),tr("测量状态","Measurement status")));
    strip.append(button(tr("＋ 添加测量","+ Measurement"),()=>form(tr("添加测量记录","Add measurement"),[
      {key:"name",label:tr("记录名称","Measurement name"),value:tr("测量 ","Run ")+(runs.length+1),required:true}
    ],async f=>{const name=f.name.value.trim();if(!name)return;const r={id:uid(),type,name};await mutateBatch(v=>v.runs.push(r));runId=r.id;render();},render)));
    body.append(strip);
    if(!run){body.append(element("p",tr("此批次尚无该谱种的测量记录。","This batch has no recorded measurement for this technique.")));return;}
    const details=element("section");body.append(details);
    guard(async()=>{
      const res=await request("files",{run:run.id});
      if(!panel || epoch!==detailSequence)return;
      const files=res.files||[], fig=res.figure;
      if(files.some(f=>f.role==="raw"))rawRuns?.add(run.id);
      const inText=fig&&host.caption(fig.id);
      strip.append(element("span",inText||tr("仅归档","Archive only"),"ca-status"));
      const pictures=files.filter(picture), native=files.filter(processed), preferred=native[0]||pictures[0];
      const preview=fig?.src||pictures[0]?.src;
      if(preview){const image=element("img",null,"ca-spectrum");image.src=safeURL(preview)+"?v="+encodeURIComponent(fig?.v||"");image.alt=type;details.append(image);}
      else if(native.length)details.append(button(tr("生成 Mnova 谱图预览","Generate Mnova preview"),guard(async()=>{await request("prepare",{run:run.id,file:native[0].id});if(epoch===detailSequence)render();})));
      details.append(element("h3",tr("数据文件","Data files")));
      const roles={raw:tr("原始数据","Raw data"),processed:tr("处理后谱图","Processed"),preview:tr("预览图","Preview"),other:tr("附件","Attachment")};
      for(const f of files){
        const row=element("div",null,"ca-file");row.append(element("small",roles[f.role]),element("span",f.name),button(tr("打开","Open"),guard(()=>request("open",{run:run.id,file:f.id}))));details.append(row);
      }
    if(!files.length)details.append(element("p",tr("将原始数据目录、处理后的谱图或预览图拖到这里，也可以使用下方按钮。","Drop raw data folders, processed spectra or previews here, or use the buttons below.")));
      const add=element("div",null,"ca-actions");
      const attach=(label,role,folder)=>button(label,guard(async()=>{await request("attach",{run:run.id,role,folder});if(epoch===detailSequence)render();}));
      add.append(attach(tr("＋ 原始目录 / FID","+ Raw folder / FID"),"raw",true),attach(tr("＋ 原始文件","+ Raw file"),"raw",false),
        attach(tr("＋ 处理后文件","+ Processed file"),"processed",false),attach(tr("＋ 预览图","+ Preview image"),"preview",false));
      details.append(add);
      if(fig||preferred){
        const actions=element("div",null,"ca-actions");
        if(fig?.kind==="Mnova")actions.append(button(tr("编辑关联的 Mnova 谱图","Edit linked Mnova spectrum"),()=>{host.send({type:"openObject",id:fig.id});}));
        if(!inText)actions.append(button(tr("插入到正文","Insert into manuscript"),guard(async()=>{
          await request("insert",{run:run.id,file:preferred?.id||""});if(host.docked)render();else close();
        }),"ca-primary"));
        details.append(actions);
      }
    })();
  }
  function figureAt(target) {
    const el=target?.closest?.(".rw-figure[data-rw-id]");
    return ["ChemDraw","Image"].includes(host.meta(el?.dataset.rwId)?.kind)?el:null;
  }
  function structureLink(c){
    const links=catalog.links.filter(l=>l.compound===c.id && l.key.startsWith("frag:") && host.meta(l.fig)?.kind==="ChemDraw");
    return links.find(l=>l.batch===batchId)||links[0];
  }
  async function resolveStructure(link){
    const m=host.meta(link.fig), res=await fetch(safeURL(m.file),{cache:"no-store"});
    if(!res.ok)throw Error(tr("找不到关联的 ChemDraw 原图。","The linked ChemDraw drawing is unavailable."));
    const bytes=await res.arrayBuffer(), regions=await reactionRegions(bytes,link.key);
    const part=regions.find(r=>r.key===link.key || r.legacyKey===link.key);
    if(!part)throw Error(tr("原图中的结构已变更。请在反应图上重新确认关联。","The source structure changed. Confirm the link on the reaction scheme."));
    part.hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-1",bytes)),x=>x.toString(16).padStart(2,"0")).join("");
    return part;
  }
  async function showAnalysis(link,section,status,epoch){
    const m=host.meta(link.fig), cacheKey=[host.gen(),link.fig,link.key,m.v,m.file].join("/");
    try{
      if(!analyses.has(cacheKey)){
        if(analyses.size>=32)analyses.delete(analyses.keys().next().value);
        const job=resolveStructure(link).then(part=>{
          let binary="";for(let n=0;n<part.data.length;n+=8192)binary+=String.fromCharCode(...part.data.subarray(n,n+8192));
          return request("analysis",{format:part.format,data:btoa(binary)});
        });
        analyses.set(cacheKey,job);job.catch(()=>{if(analyses.get(cacheKey)===job)analyses.delete(cacheKey);});
      }
      const {analysis:a}=await analyses.get(cacheKey);
      if(epoch!==detailSequence || !section.isConnected)return;
      status.remove();const table=element("dl");
      for(const [label,value] of [[tr("分子式","Formula"),a.formula],[tr("精确质量","Exact mass"),a.exact.toFixed(4)],
        [tr("分子量","Mol. wt."),a.weight.toFixed(4)],["m/z",a.mz||tr("当前版本未返回同位素峰","Isotope peaks unavailable")],
        [tr("元素分析","Elemental analysis"),a.elements]]){
        table.append(element("dt",label),element("dd",value));
      }
      section.append(table);
      const peaks=[...String(a.mz||"").matchAll(/(\d+[.,]\d+)\s*\(([\d.,]+)\s*%\)/g)]
        .map(p=>({mass:Number(p[1].replace(",",".")),height:Number(p[2].replace(",","."))})).sort((a,b)=>a.mass-b.mass);
      if(peaks.length){
        const graph=element("div",null,"ca-isotopes");graph.setAttribute("aria-hidden","true");
        const low=peaks[0].mass,span=peaks.at(-1).mass-low;
        for(const peak of peaks){const bar=element("i");bar.style.left=(2+(span?(peak.mass-low)/span*96:48))+"%";
          bar.style.height=Math.min(100,peak.height)+"%";graph.append(bar);}
        section.append(graph);
      }
    }catch(error){if(epoch===detailSequence&&section.isConnected)status.textContent=error.message;}
  }
  document.addEventListener("pointermove",e=>{
    if(panel||picker)return;
    hover=figureAt(e.target);
    if(hover&&e.ctrlKey&&e.altKey)guard(pick)(hover.dataset.rwId,hover,true);
  });
  window.addEventListener("keydown",e=>{
    if(picker && (e.ctrlKey||e.metaKey) && e.altKey && /^[a-z0-9]$/i.test(e.key)){
      e.preventDefault();e.stopImmediatePropagation();return;
    }
    if(cardMenu&&e.key==="Escape"){e.preventDefault();e.stopImmediatePropagation();dismissCardMenu();panel?.querySelector(".ca-card.selected")?.focus();return;}
    if(e.key==="Escape"&&(picker||panel)){e.preventDefault();e.stopImmediatePropagation();
      if(!host.docked)close();else if(picker)dropPicker();else if(panel.querySelector("form"))render();else host.focusManuscript();return;}
    if(panel && !host.docked && e.key==="Tab"){
      const fields=[...panel.querySelectorAll("button,input,select")].filter(el=>!el.disabled);
      if(fields.length && ((e.shiftKey && (document.activeElement===fields[0] || document.activeElement===panel)) ||
        (!e.shiftKey && document.activeElement===fields.at(-1)))){
        e.preventDefault();(e.shiftKey?fields.at(-1):fields[0]).focus();
      }
    }
    if(panel && (e.ctrlKey||e.metaKey) && e.key.toLowerCase()==="s"){
      e.preventDefault();e.stopImmediatePropagation();
      const form=panel.querySelector("form");if(form)form.requestSubmit();else if(host.docked)host.send({type:"saveManuscript"});return;
    }
    if(panel||picker||!hover?.isConnected||!host.editable())return;
    if((e.key==="Control"||e.key==="Alt")&&e.ctrlKey&&e.altKey&&!e.getModifierState("AltGraph")){
      e.preventDefault();e.stopImmediatePropagation();guard(pick)(hover.dataset.rwId,hover,true);
    }
  },true);
  window.addEventListener("keyup",e=>{if(transient&&(!e.ctrlKey||!e.altKey))dropPicker();},true);
  window.addEventListener("blur",()=>{if(transient)dropPicker();hover=null;});
  return {reset,reply,open:guard(directory),pick:(id,anchor)=>guard(pick)(id,anchor,false),
    resume:guard(async()=>{if(!panel)await directory();else if(panel.querySelector(".ca-shell")){const token=++sequence;await read(true);if(token===sequence && panel?.querySelector(".ca-shell"))render();}}),
    navigate:guard(async m=>{
      const token=++sequence;await read(true);if(token!==sequence)return;
      if(host.meta(m.fig)?.v!==m.drawing?.v){
        showPanel();render();throw Error(tr("反应图已更改，请重新选择结构。","The scheme changed. Select the structure again."));
      }
      bind(m.region,m.fig,m.thumb,m.version,m.editing);
    }),
    refresh:()=>{
      if(!panel?.querySelector(".ca-shell")||picker)return;
      const nav=panel.querySelector("nav"), contents=panel.querySelector("main");
      const searching=document.hasFocus() && document.activeElement===nav.querySelector("input");
      const offset=nav.scrollTop, top=contents.scrollTop;
      render();panel.querySelector("nav").scrollTop=offset;panel.querySelector("main").scrollTop=top;
      if(searching)panel.querySelector("nav input").focus({preventScroll:true});
    },
    visible:()=>!!(panel||picker),dropTarget:()=>panel?.querySelector(".ca-shell")?runId:null,
    dropped:m=>{if(m.error||m.warning)host.notice(m.error||m.warning);if(panel && runId===m.run)render();}
  };
}
