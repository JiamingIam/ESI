(() => {
  const picker = document.querySelector("#markdown-file");
  const open = document.querySelector("#open-markdown");
  const save = document.querySelector("#save-markdown");
  const status = document.querySelector("#file-status");
  let name = "Supporting Information.md";
  let saved;
  let busy = false;

  const markdown = () => rw.getMarkdown();
  function updateStatus() {
    status.textContent = saved === markdown() ? name : name + " • Unsaved";
  }

  async function load(text, filename) {
    busy = true;
    open.disabled = save.disabled = true;
    try {
      await rw.load(text, { lang: navigator.language.startsWith("zh") ? "zh" : "en", objects: [] });
      name = filename;
      saved = markdown();
      updateStatus();
    } finally {
      busy = false;
      open.disabled = save.disabled = false;
    }
  }
  open.addEventListener("click", () => {
    if (saved === markdown() || confirm("Open another document and discard unsaved edits?")) picker.click();
  });
  picker.addEventListener("change", async () => {
    const file = picker.files[0];
    picker.value = "";
    if (!file) return;
    try { await load(await file.text(), file.name); }
    catch (error) { status.textContent = String(error); }
  });
  function download() {
    if (busy) return;
    saved = markdown();
    const url = URL.createObjectURL(new Blob([saved], { type: "text/markdown;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = name;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    updateStatus();
  }
  save.addEventListener("click", download);
  document.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      download();
    }
  });
  window.addEventListener("beforeunload", (event) => {
    if (busy || saved === markdown()) return;
    event.preventDefault();
    event.returnValue = "";
  });
  setInterval(() => {
    if (busy) return;
    updateStatus();
    for (const message of rw.outbox.splice(0)) {
      if (message.type === "command" && message.name === "openProject") open.click();
    }
  }, 300);
  load("# Supporting Information\n", name).catch((error) => { status.textContent = String(error); });
})();
