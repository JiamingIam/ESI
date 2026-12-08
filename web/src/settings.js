// ESI (Editor Supporting Information) - the settings dialog (decision D27): keyboard shortcuts, text styles and the chemical formula
// options, on three tabs. Opened from the toolbar's gear button, the style menu ("修改样式…") and the View menu.
import { shortcutPanel } from "./keys.js";
import { stylePanel } from "./styles.js";
import { customizationPanel } from "./customize.js";

// host: { T, saveShortcuts(), styles(), setStyles(s), setDefaultStyles(s), palette(anchor, color, pick), formulaTyping(),
//         setFormulaTyping(on), focusEditor() }
let open = null;
export function settingsOpen() { return !!open; }
export function closeSettings() { if (open) open.close(); }
export function openSettings(host, tab, styleKey) {
  if (open) { open.show(tab || open.tab, styleKey); return; }
  const T = host.T;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const shade = el("div", "rw-set-shade");
  const box = el("div", "rw-set-dialog");
  box.setAttribute("role", "dialog");
  const top = el("div", "rw-set-top");
  const title = el("div", "rw-set-title", T("set_title"));
  const x = el("button", "rw-set-close", "×"); x.type = "button"; x.title = T("set_close");
  top.append(title, x);
  const tabs = el("div", "rw-set-tabs");
  const body = el("div", "rw-set-body");
  box.append(top, tabs, body);
  shade.appendChild(box);
  document.body.appendChild(shade);

  const keys = shortcutPanel({ T, save: host.saveShortcuts });
  const styles = stylePanel({ T, styles: host.styles, setStyles: host.setStyles, setDefault: host.setDefaultStyles, palette: host.palette }, styleKey);
  // the chemical formula
  const chem = el("div", "rw-chem-panel");
  const auto = el("label", "rw-chem-auto");
  const cb = el("input"); cb.type = "checkbox"; cb.checked = host.formulaTyping();
  auto.append(cb, el("span", "", T("chem_auto")));
  cb.addEventListener("change", () => host.setFormulaTyping(cb.checked));
  const ex = el("div", "rw-chem-examples");
  ex.innerHTML = T("chem_examples_html");
  chem.append(el("div", "rw-chem-head", T("chem_head")), auto, el("div", "rw-chem-note", T("chem_auto_note")), ex, el("div", "rw-chem-note", T("chem_button_note")));
  const custom = customizationPanel(host, tab === "custom" ? styleKey : null);
  const figures = el("form","rw-chem-panel");
  const heading = el("label","rw-chem-head",T("paste_width"));
  heading.htmlFor = "chem-paste-width";
  const width = el("input"); width.type = "number"; width.id = heading.htmlFor;
  width.min = "5"; width.max = "100"; width.step = "any"; width.required = true;
  const row = el("div","rw-paste-width");
  const save = el("button","rw-set-tab",T("paste_width_save")); save.type = "submit";
  row.append(width, el("span", "", "%"), save);
  figures.append(heading, row, el("p","rw-chem-note",T("paste_width_hint")));
  figures.onsubmit = e => { e.preventDefault(); if (figures.reportValidity()) host.setPasteWidth(width.valueAsNumber); };
  const panes = { keys: keys.el, styles: styles.el, chem, figures, custom: custom.el };
  const tabBtns = {};
  for (const k of ["styles", "figures", "custom", "keys", "chem"]) {
    const b = el("button", "rw-set-tab", T("set_tab_" + k)); b.type = "button"; b.setAttribute("data-tab", k);
    b.addEventListener("click", () => show(k));
    tabBtns[k] = b; tabs.appendChild(b);
  }
  const state = {
    tab: "styles",
    show(k, sk) { show(k || "styles"); if (sk && k === "styles") styles.select(sk); if (k === "custom") custom.select(sk); },
    close() {
      keys.close();
      shade.remove(); open = null;
      document.removeEventListener("keydown", esc, true);
      host.focusEditor();
    },
  };
  function show(k) {
    keys.close();
    state.tab = panes[k] ? k : "styles";
    for (const t in tabBtns) tabBtns[t].classList.toggle("on", t === state.tab);
    body.innerHTML = "";
    body.appendChild(panes[state.tab]);
    if (state.tab === "styles") styles.refresh();
    if (state.tab === "keys") keys.refresh();
    if (state.tab === "chem") cb.checked = host.formulaTyping();
    if (state.tab === "figures") width.value = String(host.pasteWidth());
  }
  const esc = (e) => { if (e.key === "Escape" && !document.querySelector(".rw-pop")) { e.preventDefault(); e.stopPropagation(); state.close(); } };
  document.addEventListener("keydown", esc, true);
  x.addEventListener("click", () => state.close());
  shade.addEventListener("mousedown", (e) => { if (e.target === shade) state.close(); });
  open = state;
  show(tab || "styles");
  return state;
}
