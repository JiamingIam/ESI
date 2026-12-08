// File-system handles are required for whole FID directories. Older runtimes may accept only files.
export function sendDroppedFiles(transfer, drop, host, send) {
  const items = Array.from(transfer.items || []).filter(i => i.kind === "file");
  const files = Array.from(transfer.files || []);
  const names = files.map(f => f.name);
  const handles = items.map(i => i.getAsFileSystemHandle?.().catch(() => null));
  Promise.all(handles).then(results => {
    const objects = results.filter(Boolean);
    if (!host?.postMessageWithAdditionalObjects) { send({...drop, via:"none", names}); return; }
    for (const [via,list] of [["handles+files",objects.concat(files)],["handles",objects],["files",files]]) {
      if (!list.length) continue;
      try { host.postMessageWithAdditionalObjects(JSON.stringify({...drop,via,names,count:list.length}),list); return; }
      catch (error) { send({type:"log",text:"drop: sending "+via+" failed: "+error.message}); }
    }
    send({...drop,via:"nothing",names});
  });
}
