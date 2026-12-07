// ESI (Editor Supporting Information) - keyboard shortcuts the user can change (decision D27, Jenny 2026-11-16: "增加一个快捷键功能，让用户
// 自定义，可以ctrl 或者alt或者是shift，任意两个或者三个，加个字母或者数字连用"). Every command below has a default (Word's
// where Word has one: Ctrl+E centres, Ctrl+K makes a link, Ctrl+Enter starts a new page); in the settings dialog any
// command gets Ctrl / Alt / Shift (one, two or all three) with a letter, a digit, F1-F12 or a punctuation key. The
// choices are kept in the program's settings (settings.json, "editor"), so they are the same in every project.
// Copy, paste, cut, select all, undo, redo, open, new and save keep their usual keys.

// [id, group, default]
export const COMMANDS = [
  ["bold", "text", "Ctrl+B"], ["italic", "text", "Ctrl+I"], ["underline", "text", "Ctrl+U"], ["strike", "text", "Ctrl+Alt+X"],
  ["sub", "text", "Ctrl+="], ["sup", "text", "Ctrl+Shift+="], ["formula", "text", "Ctrl+Shift+F"], ["color", "text", "Ctrl+Shift+C"],
  ["clear", "text", "Ctrl+\\"], ["code", "text", ""],
  ["normal", "para", "Ctrl+Alt+0"], ["h1", "para", "Ctrl+Alt+1"], ["h2", "para", "Ctrl+Alt+2"], ["h3", "para", "Ctrl+Alt+3"],
  ["h4", "para", "Ctrl+Alt+4"], ["h5", "para", "Ctrl+Alt+5"], ["h6", "para", "Ctrl+Alt+6"],
  ["bullet", "para", "Ctrl+Alt+8"], ["ordered", "para", "Ctrl+Alt+7"], ["quote", "para", "Ctrl+Shift+B"], ["codeBlock", "para", "Ctrl+Alt+C"],
  ["alignLeft", "para", "Ctrl+L"], ["alignCenter", "para", "Ctrl+E"], ["alignRight", "para", "Ctrl+R"], ["alignJustify", "para", "Ctrl+J"],
  ["link", "insert", "Ctrl+K"], ["comment", "insert", "Ctrl+Alt+M"], ["pagebreak", "insert", "Ctrl+Enter"], ["math", "insert", ""],
  ["imath", "insert", ""], ["table", "insert", ""], ["symbols", "insert", ""], ["files", "insert", ""], ["toc", "insert", ""], ["hr", "insert", ""],
  ["find", "file", "Ctrl+F"], ["replace", "file", "Ctrl+H"], ["exportWord", "file", ""], ["exportPdf", "file", ""], ["importWord", "file", ""],
  ["pageSetup", "file", ""], ["styles", "file", ""], ["settings", "file", ""],
  ["customize", "file", ""], ["numberAll", "number", ""],
];
export const GROUPS = ["text", "para", "insert", "number", "file"];
// keys that stay what they are everywhere
export const FIXED = ["Ctrl+C", "Ctrl+X", "Ctrl+V", "Ctrl+A", "Ctrl+Z", "Ctrl+Y", "Ctrl+Shift+Z", "Ctrl+O", "Ctrl+N", "Ctrl+S", "Ctrl+P", "Ctrl+W",
  "Alt+F4", "Ctrl+Tab", "Ctrl+Shift+Tab", "F3", "Shift+F3", "F5", "Shift+Insert", "Ctrl+Insert", "Shift+Delete"];
// the editor's own keys for these commands: when such a key is given to nothing (any more), it does nothing
const EDITOR_KEYS = ["Ctrl+B", "Ctrl+I", "Ctrl+U", "Ctrl+E", "Ctrl+Alt+X", "Ctrl+Shift+B", "Ctrl+Alt+C", "Ctrl+=", "Ctrl+Shift+=",
  "Ctrl+Alt+0", "Ctrl+Alt+1", "Ctrl+Alt+2", "Ctrl+Alt+3", "Ctrl+Alt+4", "Ctrl+Alt+5", "Ctrl+Alt+6", "Ctrl+Alt+7", "Ctrl+Alt+8", "Ctrl+R"];
const DEFAULT = new Map(COMMANDS.map(([id, , d]) => [id, d]));
export function setNumberSeries(names) {
  for (let n = COMMANDS.length - 1; n >= 0; n--) if (COMMANDS[n][0].startsWith("number:")) {
    DEFAULT.delete(COMMANDS[n][0]); COMMANDS.splice(n, 1);
  }
  for (const name of names) {
    const id = "number:" + name;
    COMMANDS.push([id, "number", ""]); DEFAULT.set(id, "");
  }
}
export function commandLabel(T, id) { return id.startsWith("number:") ? T("number_one").replace("{s}", id.slice(7)) : T("cmd_" + id); }

// The key of a key press as text ("Ctrl+Shift+F"), or "" for a key that cannot be a shortcut. The key is read from
// its place on the keyboard (e.code), so Ctrl+Shift+1 stays "Ctrl+Shift+1" (not "!") and a Chinese input method does
// not change it.
const CODE_KEYS = {
  Equal: "=", Minus: "-", BracketLeft: "[", BracketRight: "]", Backslash: "\\", Semicolon: ";", Quote: "'", Comma: ",",
  Period: ".", Slash: "/", Backquote: "`", Enter: "Enter", NumpadEnter: "Enter", Space: "Space", NumpadAdd: "+", NumpadSubtract: "-",
  Insert: "Insert", Delete: "Delete", Home: "Home", End: "End", PageUp: "PageUp", PageDown: "PageDown", Tab: "Tab",
};
export function keyName(e) {
  const c = e.code || "";
  let m = /^Key([A-Z])$/.exec(c);
  if (m) return m[1];
  m = /^(?:Digit|Numpad)(\d)$/.exec(c);
  if (m) return m[1];
  m = /^F(\d{1,2})$/.exec(c);
  if (m && Number(m[1]) >= 1 && Number(m[1]) <= 12) return c;
  if (CODE_KEYS[c]) return CODE_KEYS[c];
  // no code (some remote keyboards): the key itself
  const k = e.key || "";
  if (/^[a-z]$/i.test(k)) return k.toUpperCase();
  if (/^[0-9]$/.test(k)) return k;
  if (/^F\d{1,2}$/.test(k)) return k;
  return "";
}
export function comboOf(e) {
  const k = keyName(e);
  if (!k || ["Control", "Alt", "Shift", "Meta"].includes(e.key)) return "";
  const parts = [];
  if (e.ctrlKey || e.metaKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  parts.push(k);
  return parts.join("+");
}
// Whether a key can be given to a command: Ctrl or Alt with a key (Shift may be added), or F1-F12 with or without them.
export function usable(combo) {
  if (!combo) return "none";
  if (FIXED.includes(combo)) return "fixed";
  const parts = combo.split("+"), k = parts[parts.length - 1];
  const mods = parts.slice(0, -1);
  if (/^F\d{1,2}$/.test(k)) return "ok";
  if (!mods.includes("Ctrl") && !mods.includes("Alt") && !(mods.includes("Shift") && /^[A-Z0-9]$/.test(k))) return "mod";
  if (["Tab", "Space"].includes(k) && mods.length === 1) return "fixed";
  return "ok";
}

let custom = {};   // id -> combo ("" = none); only what differs from the defaults
export function setShortcuts(saved) {
  custom = {};
  if (saved && typeof saved === "object") for (const id in saved) if (DEFAULT.has(id) && typeof saved[id] === "string") custom[id] = saved[id];
}
export function shortcutsSaved() { return { ...custom }; }
export function shortcutOf(id) { return Object.prototype.hasOwnProperty.call(custom, id) ? custom[id] : DEFAULT.get(id) || ""; }
export function keymap() {
  const m = new Map();
  for (const [id] of COMMANDS) { const c = shortcutOf(id); if (c && !m.has(c)) m.set(c, id); }
  return m;
}
export function commandOf(combo) { return keymap().get(combo) || ""; }
// gives a command a key (taking it from a command that had it); "" takes the key away
export function assign(id, combo) {
  if (combo) for (const [other] of COMMANDS) if (other !== id && shortcutOf(other) === combo) put(other, "");
  put(id, combo);
}
function put(id, combo) { if (combo === (DEFAULT.get(id) || "")) delete custom[id]; else custom[id] = combo; }
export function resetShortcuts() { custom = {}; }
// "Ctrl+Shift+F" as shown (Chinese and English keyboards print the same names)
export function showCombo(c) { return c ? c.replace(/\+Space$/, "+空格").replace(/^Space$/, "空格") : ""; }

// ---- the dispatcher: a key press in the document (or anywhere for find, export, settings) runs its command
// host: { run(id, e) -> true when done, T, editable(target) }
let host = null, recording = null;
export function initKeys(h) { host = h; }
export function recordInto(fn) { recording = fn; }
const ANYWHERE = new Set(["find", "replace", "exportWord", "exportPdf", "importWord", "pageSetup", "styles", "settings", "customize", "files"]);
function onKey(e) {
  if (recording) { if (!["Control", "Alt", "Shift", "Meta"].includes(e.key)) { e.preventDefault(); e.stopPropagation(); const fn = recording; fn(e); } return; }
  if (!host || e.isComposing || e.keyCode === 229 || document.querySelector(".rw-set-shade, .rw-dialog")) return;
  const combo = comboOf(e);
  if (!combo || combo.indexOf("+") < 0 && !/^F\d/.test(combo)) return;
  const id = commandOf(combo);
  const inDoc = host.inEditor(e.target);
  if (!inDoc && /^Shift\+[A-Z0-9]$/.test(combo) && e.target.closest?.("input,textarea,[contenteditable=true]")) return;
  if (!id) {
    // the editor's own key for something now on another key (or none): nothing happens
    if (inDoc && EDITOR_KEYS.includes(combo)) { e.preventDefault(); e.stopPropagation(); }
    return;
  }
  if (!inDoc && !ANYWHERE.has(id)) return;
  if (host.run(id, e) === false) return;   // not here (Ctrl+Enter in a table: the table's own key)
  e.preventDefault(); e.stopPropagation();
}
window.addEventListener("keydown", onKey, true);

// ---- the list in the settings dialog
// host: { T, save() }
export function shortcutPanel(h) {
  const T = h.T;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const box = el("div", "rw-keys-panel");
  const hint = el("div", "rw-keys-hint", T("keys_hint"));
  const listEl = el("div", "rw-keys-list");
  const msg = el("div", "rw-keys-msg");
  msg.hidden = true;
  const foot = el("div", "rw-keys-foot");
  const resetAll = el("button", "rw-ps-link", T("keys_reset_all")); resetAll.type = "button";
  foot.appendChild(resetAll);
  box.append(hint, listEl, msg, foot);
  const rows = new Map();
  let waiting = "";
  function stop() { waiting = ""; recordInto(null); for (const [, r] of rows) r.row.classList.remove("rec"); }
  function say(text, kind) { msg.textContent = text; msg.className = "rw-keys-msg" + (kind ? " " + kind : ""); msg.hidden = !text; }
  function render() {
    for (const [id, r] of rows) {
      const c = shortcutOf(id);
      r.key.textContent = waiting === id ? T("keys_press") : (c ? showCombo(c) : T("keys_none"));
      r.key.classList.toggle("none", !c && waiting !== id);
      r.clear.hidden = !c || waiting === id;
      r.def.hidden = c === (DEFAULT.get(id) || "") || waiting === id;
      r.row.classList.toggle("changed", c !== (DEFAULT.get(id) || ""));
    }
  }
  for (const g of GROUPS) {
    listEl.appendChild(el("div", "rw-keys-group", T("keys_g_" + g)));
    for (const [id, group] of COMMANDS) {
      if (group !== g) continue;
      const row = el("div", "rw-keys-row");
      row.setAttribute("data-cmd", id);
      const name = el("span", "rw-keys-name", commandLabel(T, id));
      const key = el("button", "rw-keys-key"); key.type = "button"; key.title = T("keys_change_t");
      const clear = el("button", "rw-keys-x", "×"); clear.type = "button"; clear.title = T("keys_clear_t");
      const def = el("button", "rw-keys-def", T("keys_default")); def.type = "button"; def.title = T("keys_default_t").replace("{k}", showCombo(DEFAULT.get(id)) || T("keys_none"));
      row.append(name, key, clear, def);
      listEl.appendChild(row);
      rows.set(id, { row, key, clear, def });
      key.addEventListener("click", () => {
        if (waiting === id) { stop(); render(); say(""); return; }
        stop(); waiting = id; row.classList.add("rec"); say(T("keys_press_long"), "info"); render();
        recordInto((e) => {
          if (e.key === "Escape") { stop(); render(); say(""); return; }
          if ((e.key === "Backspace" || e.key === "Delete") && !e.ctrlKey && !e.altKey) { assign(id, ""); stop(); render(); h.save(); say(""); return; }
          const combo = comboOf(e), ok = usable(combo);
          if (ok === "fixed") { say(T("keys_fixed").replace("{k}", showCombo(combo)), "warn"); return; }
          if (ok !== "ok") { say(T("keys_need_mod"), "warn"); return; }
          const other = commandOf(combo);
          assign(id, combo);
          stop(); render(); h.save();
          const message = other && other !== id ? T("keys_moved").replace("{k}", showCombo(combo)).replace("{c}", commandLabel(T, other)) : "";
          say([message, /^Shift\+[A-Z0-9]$/.test(combo) ? T("shift_typing") : ""].filter(Boolean).join(" "), "info");
        });
      });
      clear.addEventListener("click", () => { assign(id, ""); stop(); render(); h.save(); say(""); });
      def.addEventListener("click", () => {
        const d = DEFAULT.get(id) || "", other = d ? commandOf(d) : "";
        assign(id, d); stop(); render(); h.save();
        say(other && other !== id ? T("keys_moved").replace("{k}", showCombo(d)).replace("{c}", commandLabel(T, other)) : "", other && other !== id ? "info" : "");
      });
    }
  }
  resetAll.addEventListener("click", () => { resetShortcuts(); stop(); render(); h.save(); say(T("keys_reset_done"), "info"); });
  render();
  return { el: box, close: () => { stop(); }, refresh: render };
}
