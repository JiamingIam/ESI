// Store command IDs, so switching the UI language or upgrading cannot rename a preference.
export const surfaces = ["toolbar", "tableTools", "figureMenu", "textMenu", "tableMenu", "overlayMenu"];
const textRows = {
  "use-selection": "name_selection", follow: "menu_follow", "set-caption": "name_set_caption", series: "caption_series",
  format: "custom_format", colorMenu: "menu_color", formula: "cmd_formula", symbols: "cmd_symbols",
  clear: "cmd_clear", link: "cmd_link", comment: "cmd_comment", cut: "menu_cut", copy: "menu_copy", paste: "menu_paste",
};
export const menuRows = {
  figureMenu: { "compound-archive": "menu_compound_archive", "paste-default": "paste_width", "show-below": "menu_show_below", "show-above": "menu_show_above", "use-copied": "name_copied",
    rename: "menu_rename", follow: "menu_follow", series: "caption_series", layout: "menu_layout",
    "overlay-up": "menu_overlay_up", "overlay-down": "menu_overlay_down", sizes: "menu_size", "size-custom": "size_custom",
    "copy-figure": "menu_copy_figure", "cut-figure": "menu_cut_figure", "delete-figure": "menu_delete_figure", reveal: "menu_reveal", edit: "menu_edit" },
  overlayMenu: { edit: "menu_edit", sizes: "menu_size", "size-custom": "size_custom", detach: "menu_detach", "delete-overlay": "menu_delete_overlay", reveal: "menu_reveal" },
  textMenu: textRows,
  tableMenu: { tableInsert: "tm_insert", tableDelete: "tm_delete", borders: "tm_borders", tableStyles: "tm_styles", tableAlign: "tm_align", ...textRows },
};
import { COMMANDS, commandLabel } from "./keys.js";
export function withOptionalCommands(base, scope, T) {
  const ids = new Set(base.map(item => item.id));
  const objectMenu = scope === "figureMenu" || scope === "overlayMenu";
  return base.concat(COMMANDS.filter(([id, group]) => {
    if (ids.has(id) || (ids.has("renumber") && id === "numberAll")) return false;
    if (scope.endsWith("Menu") && id === "customize") return false;
    return !objectMenu || group === "file" || group === "number";
  }).map(([id]) => ({ id: "+" + id, label: commandLabel(T, id), optional: true })));
}

export function arranged(catalog, pref) {
  const rank = new Map((Array.isArray(pref?.order) ? pref.order : []).map((key, i) => [key, i]));
  return catalog.map(item => ({ ...item, visible: typeof pref?.visible?.[item.id] === "boolean" ? pref.visible[item.id] : !item.optional }))
    .sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity));
}

export function customizationPanel(host, start) {
  const { T } = host;
  function el(tag, text) { const e = document.createElement(tag); if (text) e.textContent = text; return e; }
  const panel = el("div"), top = el("div"), scope = el("select"), add = el("select"), reset = el("button", T("custom_reset")), list = el("div");
  panel.className = "rw-custom"; top.className = "rw-custom-top"; list.className = "rw-custom-list";
  scope.setAttribute("aria-label", T("set_tab_custom")); add.setAttribute("aria-label", T("custom_add")); reset.type = "button";
  for (const key of surfaces) scope.add(new Option(T("surface_" + key), key));
  top.append(scope, reset); panel.append(top, el("p", T("custom_hint")), add, list);
  let dragging = "";
  function draw(focusId) {
    dragging = ""; list.replaceChildren(); add.replaceChildren(new Option(T("custom_add"), ""));
    const key = scope.value, pref = host.preference(key) || {}, rows = arranged(host.catalog(key), pref);
    const shown = rows.filter(r => r.visible);
    function save(change, focus) { host.setPreference(key, { ...pref, ...change }); draw(focus); }
    function move(id, target) {
      const order = shown.map(r => r.id), old = order.indexOf(id);
      if (old < 0 || target < 0 || target >= order.length || target === old) return;
      order.splice(old, 1); order.splice(target, 0, id); save({ order }, id);
    }
    for (const r of rows) if (!r.visible) add.add(new Option(r.label, r.id));
    add.hidden = add.options.length === 1;
    add.onchange = () => { const id = add.value; if (id) save({ order: [...shown.map(r => r.id), id], visible: { ...pref.visible, [id]: true } }, id); };
    shown.forEach((r, i) => {
      const row = el("div"); row.className = "rw-custom-row"; row.draggable = true; row.dataset.entry = r.id;
      const grip = el("span", "⠿"); grip.setAttribute("aria-hidden", "true");
      row.append(grip, el("span", r.label));
      const action = (text, tip, fn, disabled) => {
        const b = el("button", text); b.type = "button"; b.title = T(tip); b.setAttribute("aria-label", T(tip) + " · " + r.label);
        b.disabled = !!disabled; b.onclick = fn; row.append(b);
      };
      action("↑", "custom_up", () => move(r.id, i - 1), !i);
      action("↓", "custom_down", () => move(r.id, i + 1), i === shown.length - 1);
      action("−", "custom_hide", () => save({ visible: { ...pref.visible, [r.id]: false } }, shown[i + 1]?.id || shown[i - 1]?.id));
      row.ondragstart = e => { dragging = r.id; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", r.id); };
      row.ondragover = e => { if (dragging) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; row.classList.add("over"); } };
      row.ondragleave = () => row.classList.remove("over");
      row.ondrop = e => { if (dragging) { e.preventDefault(); e.stopPropagation(); row.classList.remove("over"); move(dragging, i); } };
      row.ondragend = () => { dragging = ""; list.querySelectorAll(".over").forEach(n => n.classList.remove("over")); };
      list.append(row);
      if (focusId === r.id) row.querySelector("button:not(:disabled)")?.focus();
    });
    reset.disabled = !host.preference(key);
  }
  function select(key) { if (surfaces.includes(key)) scope.value = key; draw(); }
  reset.onclick = () => { host.setPreference(scope.value, null); draw(); };
  scope.onchange = () => draw(); select(start);
  return { el: panel, select };
}
