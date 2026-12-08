import {compoundArchive} from "./compound-archive.js";
import {sendDroppedFiles} from "./file-drop.js";

const bridge=window.chrome.webview;
let gen=-1, language="zh", labels={}, messageTimer;
const objects=new Map(), message=document.getElementById("archive-message");
function send(m){bridge.postMessage(JSON.stringify({gen,...m}));}
function notice(text){
  clearTimeout(messageTimer); message.textContent=text; message.hidden=false;
  messageTimer=setTimeout(()=>{message.hidden=true;},5000);
}
function remember(o){if(o?.id)objects.set(o.id,o);}
function setLanguage(lang){language=lang;document.documentElement.lang=lang==="zh"?"zh-CN":"en";}
const archive=compoundArchive({
  docked:true, send, notice, remember, gen:()=>gen, zh:()=>language==="zh", editable:()=>gen>=0,
  meta:id=>objects.get(id), caption:id=>labels[id], focusManuscript:()=>send({type:"focusManuscript"})
});
function reset(){archive.reset();gen=-1;labels={};objects.clear();message.hidden=true;}
bridge.addEventListener("message",({data:m})=>{
  if(m.type==="archiveReset"){reset();return;}
  if(m.type==="archiveInit"){
    reset();gen=m.gen;setLanguage(m.lang);(m.objects||[]).forEach(remember);return;
  }
  if(m.type==="lang"){setLanguage(m.lang);archive.refresh();return;}
  if(m.gen!==gen || gen<0)return;
  switch(m.type){
    case "archiveDirectory": archive.resume();break;
    case "archiveNavigate":
      if(m.region){remember(m.drawing);archive.navigate(m);}else archive.resume();
      break;
    case "archiveLabels":
      if(JSON.stringify(labels)!==JSON.stringify(m.labels)){labels=m.labels;archive.refresh();}
      break;
    case "preview": remember({...objects.get(m.id),...m});archive.refresh();break;
    case "objectFile":{
      const old=objects.get(m.id);
      if(old && old.file!==m.file){remember({...old,file:m.file});archive.refresh();}
      break;
    }
    case "archiveReply": archive.reply(m);break;
    case "archiveDropped": archive.dropped(m);break;
  }
});
document.addEventListener("dragover",e=>{
  if(e.dataTransfer.types.includes("Files")){e.preventDefault();e.dataTransfer.dropEffect=archive.dropTarget()?"copy":"none";}
});
document.addEventListener("drop",e=>{
  if(!e.dataTransfer.types.includes("Files"))return;
  e.preventDefault();const run=archive.dropTarget();
  if(run)sendDroppedFiles(e.dataTransfer,{type:"drop",archiveRun:run,gen},bridge,send);
  else notice(language==="zh"?"请先选择一次测量。":"Select a measurement first.");
});
send({type:"archiveReady"});
