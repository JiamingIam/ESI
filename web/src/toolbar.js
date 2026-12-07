// ESI (Editor Supporting Information) - the toolbar at the top of the document and the symbol picker (decision D24).
// Everything here works on the editor through the small "host" object main.js passes in, so this file does not
// depend on main.js. C# side: none (the toolbar sends "command" / "pageSetup" messages through main.js).
import { markActive, toggleNamedMark, applyFormula, clearFormatting, insertSymbol, SYMBOL_GROUPS, symbolHtml, symbolText, nameOfSymbol, applyColor, colorAt, colorHex } from "./format.js";

const svg = (body, extra) => '<svg viewBox="0 0 24 24" aria-hidden="true"' + (extra || "") + ">" + body + "</svg>";
export const ICONS = {
  undo: svg('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
  redo: svg('<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>'),
  bullet: svg('<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.2" fill="currentColor"/><circle cx="4.5" cy="12" r="1.2" fill="currentColor"/><circle cx="4.5" cy="18" r="1.2" fill="currentColor"/>'),
  ordered: svg('<path d="M10 6h10M10 12h10M10 18h10"/><path d="M4 4.5h1.5V9M3.6 9h3.2M3.6 14.2c.4-.7 1-1 1.7-1 .9 0 1.5.6 1.5 1.3 0 1.2-1.8 1.8-3.2 3.5h3.3" stroke-width="1.4"/>'),
  quote: svg('<path d="M7 7h4v4c0 3-1.5 5-4 6M15 7h4v4c0 3-1.5 5-4 6"/>'),
  code: svg('<path d="m9 8-5 4 5 4M15 8l5 4-5 4"/>'),
  find: svg('<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/>'),
  table: svg('<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 9.5h17M3.5 14.5h17M9.5 4.5v15M15 4.5v15"/>'),
  link: svg('<path d="M10 14a4.5 4.5 0 0 0 6.4 0l2.8-2.8a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-2.8 2.8a4.5 4.5 0 0 0 6.4 6.4l1-1"/>'),
  hr: svg('<path d="M4 12h16"/><path d="M8 7h8M8 17h8" opacity=".35"/>'),
  clear: svg('<path d="M5 6h12M11 6l-3 13M4 20h7"/><path d="m15 14 5 5M20 14l-5 5"/>'),
  insert: svg('<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="m3.5 16 5-5 4 4 2.5-2.5 5.5 5.5"/><circle cx="15.5" cy="9" r="1.5"/>'),
  portrait: svg('<rect x="6.5" y="3.5" width="11" height="17" rx="1.5"/><path d="M9 8h6M9 11h6M9 14h4" opacity=".5"/>'),
  landscape: svg('<rect x="3.5" y="6.5" width="17" height="11" rx="1.5"/><path d="M6.5 10h11M6.5 13h8" opacity=".5"/>'),
  caret: svg('<path d="m7 10 5 5 5-5"/>'),
  gear: svg('<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v2.4M12 18.8v2.4M21.2 12h-2.4M5.2 12H2.8M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7M18.5 18.5l-1.7-1.7M7.2 7.2 5.5 5.5"/><circle cx="12" cy="12" r="6.3"/>'),
};
// Crepe's own selection toolbar takes SVG icons (it fills them)
const glyph = (main, small, low) => {
  const wide = main.length > 1, size = wide ? 12 : 15, x = wide ? 0.5 : 4, sx = wide ? 17.5 : 12.5;
  return '<svg viewBox="0 0 24 24"><text x="' + x + '" y="' + (low ? 15 : 18) + '" font-size="' + size + '" font-family="Segoe UI, sans-serif" fill="currentColor">' + main +
    '</text><text x="' + sx + '" y="' + (low ? 20.5 : 10) + '" font-size="' + (wide ? 8.5 : 10) + '" font-family="Segoe UI, sans-serif" fill="currentColor">' + small + "</text></svg>";
};
export const SELECTION_ICONS = { sub: glyph("x", "2", true), sup: glyph("x", "2", false), formula: glyph("CH", "2", true) };

function el(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
function keep(e) { e.addEventListener("mousedown", (ev) => { ev.preventDefault(); }); return e; }   // the editor keeps its selection

// ---------------- the toolbar ----------------
// host: { view(), readonly(), call(cmd, payload), T(key), toast(text), orientation(), setOrientation(o), align(a),
//         currentAlign(state), insert(kind), exportAs(format), tableInfo(state), tableCmd(cmd, arg), insertTable(r, c) }
const ALIGN_ICONS = {
  left: svg('<path d="M4 6h16M4 10h10M4 14h16M4 18h10"/>'),
  center: svg('<path d="M4 6h16M7 10h10M4 14h16M7 18h10"/>'),
  right: svg('<path d="M4 6h16M10 10h10M4 14h16M10 18h10"/>'),
  justify: svg('<path d="M4 6h16M4 10h16M4 14h16M4 18h16"/>'),
};
// export: an arrow going out of the tray (Jenny 2026-11-16: "export是输出，你的那个标志是输入，因该把箭头改过来");
// bringing a Word file back: an arrow coming in
const EXPORT_ICON = svg('<path d="M12 15V3.8M7.6 8.2 12 3.8l4.4 4.4"/><path d="M4.5 13.5v4.2A1.8 1.8 0 0 0 6.3 19.5h11.4a1.8 1.8 0 0 0 1.8-1.8v-4.2"/>');
const IMPORT_ICON = svg('<path d="M12 3.8V15M7.6 10.6 12 15l4.4-4.4"/><path d="M4.5 13.5v4.2A1.8 1.8 0 0 0 6.3 19.5h11.4a1.8 1.8 0 0 0 1.8-1.8v-4.2"/>');
// font colour (D27): Word's standard colours and a row of darker ones
export const COLORS = [
  ["#C00000", "c_darkred"], ["#FF0000", "c_red"], ["#FFC000", "c_orange"], ["#FFFF00", "c_yellow"], ["#92D050", "c_lightgreen"],
  ["#00B050", "c_green"], ["#00B0F0", "c_lightblue"], ["#0070C0", "c_blue"], ["#002060", "c_darkblue"], ["#7030A0", "c_purple"],
  ["#000000", "c_black"], ["#404040", "c_darkgray"], ["#7F7F7F", "c_gray"], ["#BFBFBF", "c_lightgray"], ["#833C0B", "c_brown"],
  ["#375623", "c_darkgreen"], ["#1F4E79", "c_navy"], ["#2F5597", "c_steel"], ["#C55A11", "c_rust"], ["#CC00CC", "c_magenta"],
];
const TABLE_ICONS = {
  rowAbove: svg('<rect x="4" y="11" width="16" height="8" rx="1.5"/><path d="M12 3.5v5M9.5 6h5"/>'),
  rowBelow: svg('<rect x="4" y="5" width="16" height="8" rx="1.5"/><path d="M12 15.5v5M9.5 18h5"/>'),
  colLeft: svg('<rect x="11" y="4" width="8" height="16" rx="1.5"/><path d="M3.5 12h5M6 9.5v5"/>'),
  colRight: svg('<rect x="5" y="4" width="8" height="16" rx="1.5"/><path d="M15.5 12h5M18 9.5v5"/>'),
  deleteRow: svg('<rect x="4" y="8" width="16" height="8" rx="1.5"/><path d="m10 10 4 4M14 10l-4 4"/>'),
  deleteCol: svg('<rect x="8" y="4" width="8" height="16" rx="1.5"/><path d="m10 10 4 4M14 10l-4 4"/>'),
  deleteTable: svg('<rect x="4" y="5" width="16" height="14" rx="1.5"/><path d="M4 10h16M10 5v14" opacity=".45"/><path d="m14.5 12.5 5 5M19.5 12.5l-5 5" stroke-width="2"/>'),
  borders: svg('<rect x="4" y="4" width="16" height="16" rx="1"/><path d="M4 12h16M12 4v16" opacity=".35" stroke-dasharray="2 2"/>'),
};
const BORDER_ITEMS = [
  ["bottom", "tb_b_bottom", '<path d="M5 19h14" stroke-width="2.6"/><path d="M5 5h14M5 5v14M19 5v14M5 12h14M12 5v14" opacity=".25" stroke-dasharray="2 2"/>'],
  ["top", "tb_b_top", '<path d="M5 5h14" stroke-width="2.6"/><path d="M5 19h14M5 5v14M19 5v14M5 12h14M12 5v14" opacity=".25" stroke-dasharray="2 2"/>'],
  ["left", "tb_b_left", '<path d="M5 5v14" stroke-width="2.6"/><path d="M5 5h14M5 19h14M19 5v14M5 12h14M12 5v14" opacity=".25" stroke-dasharray="2 2"/>'],
  ["right", "tb_b_right", '<path d="M19 5v14" stroke-width="2.6"/><path d="M5 5h14M5 19h14M5 5v14M5 12h14M12 5v14" opacity=".25" stroke-dasharray="2 2"/>'],
  ["clear", "tb_b_none", '<path d="M5 5h14M5 19h14M5 5v14M19 5v14M5 12h14M12 5v14" opacity=".35" stroke-dasharray="2 2"/>'],
  ["all", "tb_b_all", '<path d="M5 5h14M5 19h14M5 5v14M19 5v14M5 12h14M12 5v14"/>'],
  ["outsideSel", "tb_b_outside_sel", '<path d="M5 5h14M5 19h14M5 5v14M19 5v14"/><path d="M5 12h14M12 5v14" opacity=".25" stroke-dasharray="2 2"/>'],
  ["inside", "tb_b_inside", '<path d="M5 12h14M12 5v14"/><path d="M5 5h14M5 19h14M5 5v14M19 5v14" opacity=".25" stroke-dasharray="2 2"/>'],
  ["insideH", "tb_b_inside_h", '<path d="M5 12h14"/><path d="M5 5h14M5 19h14M5 5v14M19 5v14M12 5v14" opacity=".25" stroke-dasharray="2 2"/>'],
  ["insideV", "tb_b_inside_v", '<path d="M12 5v14"/><path d="M5 5h14M5 19h14M5 5v14M19 5v14M5 12h14" opacity=".25" stroke-dasharray="2 2"/>'],
];
const TABLE_STYLES = [
  ["three", "tb_b_three", '<path d="M4 6h16" stroke-width="2.6"/><path d="M4 10h16" stroke-width="1.2"/><path d="M4 18h16" stroke-width="2.6"/>'],
  ["grid", "tb_b_grid", '<rect x="4" y="5" width="16" height="14"/><path d="M4 10h16M4 14.5h16M9.5 5v14M14.5 5v14"/>'],
  ["outside", "tb_b_outside", '<rect x="4" y="5" width="16" height="14"/>'],
  ["none", "tb_b_nolines", '<rect x="4" y="5" width="16" height="14" opacity=".3" stroke-dasharray="2 2"/>'],
];

import { arranged, withOptionalCommands } from "./customize.js";

export function createToolbar(host, commands) {
  const bar = el("div", "rw-toolbar");
  bar.setAttribute("role", "toolbar");
  const main = el("div", "rw-tb-row");
  const tableRow = el("div", "rw-tb-row rw-tb-table");
  tableRow.hidden = true;
  bar.append(main, tableRow);
  const buttons = [];
  const group = (row) => { const g = el("div", "rw-tb-group"); (row || main).appendChild(g); return g; };
  const button = (g, key, html, run, opts) => {
    const b = keep(el("button", "rw-tb-btn" + (opts && opts.cls ? " " + opts.cls : ""), html));
    b.type = "button";
    b.setAttribute("data-tb", key);
    b.addEventListener("click", (e) => { e.preventDefault(); const v = host.view(); if (!v && !(opts && opts.noView)) return; run(v, b); if (v && !(opts && opts.keepFocus)) v.focus(); });
    buttons.push({ b, key, group: g, scope: g.parentNode === main ? "toolbar" : "tableTools", opts: opts || {} });
    g.appendChild(b);
    return b;
  };
  const at = (b) => { const r = b.getBoundingClientRect(); return [r.left, r.bottom + 4]; };

  let g = group();
  button(g, "undo", ICONS.undo, () => host.call(commands.undo));
  button(g, "redo", ICONS.redo, () => host.call(commands.redo));

  g = group();
  const styleBtn = button(g, "style", '<span class="rw-tb-style-name"></span>' + ICONS.caret, (v, b) => openStyleMenu(b), { cls: "rw-tb-style" });

  g = group();
  button(g, "bold", "<b>B</b>", () => host.call(commands.bold));
  button(g, "italic", '<i style="font-family:Georgia,serif">I</i>', () => host.call(commands.italic));
  button(g, "underline", "<u>U</u>", (v) => toggleNamedMark(v, "underline"));
  button(g, "strike", "<s>S</s>", () => host.call(commands.strike));

  g = group();
  // (sub / sup inside a span: in the flex button itself they would not be raised or lowered)
  button(g, "sub", "<span>x<sub>2</sub></span>", (v) => toggleNamedMark(v, "sub"), { cls: "rw-tb-script" });
  button(g, "sup", "<span>x<sup>2</sup></span>", (v) => toggleNamedMark(v, "sup"), { cls: "rw-tb-script" });
  button(g, "formula", "<span>CH<sub>2</sub></span>", (v) => formula(v, host), { cls: "rw-tb-script rw-tb-wide" });
  button(g, "symbols", '<span class="rw-tb-omega">Ω</span>', (v, b) => { const [x, y] = at(b); openSymbols(x, y, host); });
  // font colour: the letter applies the colour last used (as in Word), the arrow opens the colours
  const colorBtn = button(g, "color", '<span class="rw-tb-color-a">A<span class="rw-tb-color-bar"></span></span>', (v) => { applyColor(v, currentColor()); }, { cls: "rw-tb-color" });
  button(g, "colorMenu", ICONS.caret, (v, b) => openColorPalette(colorBtn, colorAt(v.state), (c) => { const vv = host.view(); if (vv) { if (c) setCurrentColor(c); applyColor(vv, c); vv.focus(); } }, host), { cls: "rw-tb-color-caret", keepFocus: true });
  button(g, "clear", ICONS.clear, (v) => clearFormatting(v));

  g = group();
  const alignBtn = button(g, "align", '<span class="rw-tb-align-icon"></span>' + ICONS.caret, (v, b) => openAlignMenu(b), { cls: "rw-tb-drop" });
  button(g, "bullet", ICONS.bullet, () => host.call(commands.bullet));
  button(g, "ordered", ICONS.ordered, () => host.call(commands.ordered));

  g = group();
  button(g, "table", ICONS.table, (v, b) => openTableGrid(b), { keepFocus: true });

  main.appendChild(el("div", "rw-tb-spacer"));
  g = group();
  const optionalLabel = '<span class="rw-tb-label"></span>';
  button(g, "renumber", optionalLabel, () => host.renumber(), { cls: "rw-tb-text", label: "number_label" });
  button(g, "numberMenu", ICONS.caret, (v, b) => {
    const items = [{ id: "number-all", label: host.T("cmd_numberAll"), run: () => host.renumber() }, "-"];
    for (const name of host.series()) items.push({ id: "number-" + name, label: host.T("number_one").replace("{s}", name), run: () => host.renumber(name) });
    items.push("-", { id: "number-auto", label: host.T("number_auto"), active: host.automatic(), icon: host.automatic() ? "✓" : "", run: host.toggleAutomatic });
    menuOf(b, "rw-number-menu", items);
  }, { keepFocus: true });
  button(g, "find", ICONS.find + optionalLabel, () => host.openFind(false), { cls: "rw-tb-text rw-tb-optional-label", label: "tb_find_label", noView: true, keepFocus: true });
  button(g, "insert", ICONS.insert + '<span class="rw-tb-label"></span>' + ICONS.caret, (v, b) => openInsertMenu(b), { cls: "rw-tb-text", noView: true, keepFocus: true });
  button(g, "export", EXPORT_ICON + '<span class="rw-tb-label"></span>' + ICONS.caret, (v, b) => openExportMenu(b), { cls: "rw-tb-text", noView: true, keepFocus: true });
  button(g, "orientation", '<span class="rw-tb-orient"></span>' + optionalLabel, (v, b) => openPageSetup(b), { cls: "rw-tb-text rw-tb-optional-label", label: "tb_page", noView: true, keepFocus: true });
  button(g, "settings", ICONS.gear + optionalLabel, () => host.openSettings(), { cls: "rw-tb-text rw-tb-optional-label", label: "tb_settings_label", noView: true, keepFocus: true });

  // the table tools (shown while the cursor is in a table)
  const tlabel = el("span", "rw-tb-row-label"); tableRow.appendChild(tlabel);
  const tcmd = (cmd, arg) => () => host.tableCmd(cmd, arg);
  g = group(tableRow);
  for (const k of ["rowAbove", "rowBelow", "colLeft", "colRight"]) button(g, "t-" + k, TABLE_ICONS[k], tcmd(k));
  g = group(tableRow);
  for (const k of ["deleteRow", "deleteCol", "deleteTable"]) button(g, "t-" + k, TABLE_ICONS[k], tcmd(k));
  g = group(tableRow);
  button(g, "t-borders", TABLE_ICONS.borders + '<span class="rw-tb-label"></span>' + ICONS.caret, (v, b) => openBorderMenu(b), { cls: "rw-tb-text" });
  for (const [k, t, path] of TABLE_STYLES.slice(0, 2)) button(g, "t-style-" + k, svg(path) + '<span class="rw-tb-label">' + "</span>", tcmd("borders", { kind: k }), { cls: "rw-tb-text", label: t });
  g = group(tableRow);
  for (const a of ["left", "center", "right"]) button(g, "t-align-" + a, ALIGN_ICONS[a], tcmd("align", a));

  const titles = {
    renumber: "number_hint", numberMenu: "number_scope",
    undo: "tb_undo", redo: "tb_redo", style: "tb_style", bold: "tb_bold", italic: "tb_italic", underline: "tb_underline", strike: "tb_strike",
    sub: "tb_sub", sup: "tb_sup", formula: "tb_formula", symbols: "tb_symbols", clear: "tb_clear", bullet: "tb_bullet", ordered: "tb_ordered",
    align: "tb_align", table: "tb_table", insert: "tb_insert_menu", export: "tb_export", orientation: "tb_page", find: "tb_find",
    color: "tb_color", colorMenu: "tb_color_menu", settings: "tb_settings",
    "t-rowAbove": "tm_row_above_t", "t-rowBelow": "tm_row_below_t", "t-colLeft": "tm_col_left_t", "t-colRight": "tm_col_right_t",
    "t-deleteRow": "tm_del_row_t", "t-deleteCol": "tm_del_col_t", "t-deleteTable": "tm_del_table_t", "t-borders": "tm_borders_t",
    "t-style-three": "tb_b_three_t", "t-style-grid": "tb_b_grid_t", "t-align-left": "tm_align_left", "t-align-center": "tm_align_center", "t-align-right": "tm_align_right",
  };

  function blockStyle(state) {
    const $f = state.selection.$from;
    for (let d = $f.depth; d > 0; d--) {
      const n = $f.node(d);
      if (n.type.name === "heading") return "h" + n.attrs.level;
      if (n.type.name === "code_block") return "code";
      if (n.type.name === "blockquote") return "quote";
    }
    return "text";
  }
  function inList(state, name) {
    const $f = state.selection.$from;
    for (let d = $f.depth; d > 0; d--) {
      const t = $f.node(d).type.name;
      if (t === "bullet_list" || t === "ordered_list") return t === name;
    }
    return false;
  }
  const STYLES = [["text", "st_text"], ["h1", "st_h1"], ["h2", "st_h2"], ["h3", "st_h3"], ["h4", "st_h4"], ["h5", "st_h5"], ["h6", "st_h6"], ["quote", "st_quote"], ["code", "st_code"]];
  function menuOf(anchor, cls, items) {
    closePopups();
    const menu = el("div", "rw-pop rw-drop-menu " + (cls || ""));
    for (const it of items) {
      if (it === "-") { menu.appendChild(el("div", "rw-drop-sep")); continue; }
      if (it.head) { menu.appendChild(el("div", "rw-drop-head", "")).textContent = it.head; continue; }
      const b = keep(el("button", "rw-drop-item" + (it.cls ? " " + it.cls : "") + (it.active ? " active" : ""), (it.icon || "") + '<span class="rw-drop-text"></span>' + (it.hint ? '<span class="rw-drop-hint"></span>' : "")));
      b.type = "button";
      b.querySelector(".rw-drop-text").textContent = it.label;
      if (it.hint) b.querySelector(".rw-drop-hint").textContent = it.hint;
      if (it.id) b.setAttribute("data-item", it.id);
      b.addEventListener("click", (e) => { e.preventDefault(); if (!it.stay) closePopups(); it.run(b); const v = host.view(); if (v && !it.noFocus) v.focus(); });
      menu.appendChild(b);
    }
    const [x, y] = at(anchor);
    showPopup(menu, x, y);
    return menu;
  }
  function openStyleMenu(anchor) {
    const v = host.view(); if (!v) return;
    const cur = blockStyle(v.state);
    const items = STYLES.map(([key, label]) => ({
      id: key, label: host.T(label), cls: "rw-style-item rw-style-" + key, active: key === cur, hint: host.shortcut(key === "text" ? "normal" : key === "code" ? "codeBlock" : key),
      run: () => {
        if (key === "text") host.call(commands.text);
        else if (key === "quote") host.call(commands.quote);
        else if (key === "code") host.call(commands.codeBlock);
        else host.call(commands.heading, Number(key.slice(1)));
      },
    }));
    items.push("-", { id: "modify", label: host.T("st_modify"), run: () => host.openSettings("styles", cur === "text" ? "normal" : /^h[1-6]$/.test(cur) ? cur : "normal"), noFocus: true });
    menuOf(anchor, "rw-style-menu", items);
  }
  function openAlignMenu(anchor) {
    const v = host.view(); if (!v) return;
    const cur = host.currentAlign(v.state);
    menuOf(anchor, "", ["left", "center", "right", "justify"].map((a) => ({ id: "align-" + a, icon: ALIGN_ICONS[a], label: host.T("al_" + a), active: a === cur, run: () => host.align(a) })));
  }
  function openInsertMenu(anchor) {
    const ro = host.readonly();
    menuOf(anchor, "", [
      { id: "files", icon: ICONS.insert, label: host.T("in_files"), run: () => host.insert("files"), noFocus: true },
      "-",
      { id: "table", icon: ICONS.table, label: host.T("in_table"), run: () => openTableGrid(anchor), stay: true, noFocus: true },
      { id: "toc", icon: svg('<path d="M5 6h3M5 12h3M5 18h3M11 6h8M11 12h8M11 18h8"/>'), label: host.T("in_toc"), run: () => host.insert("toc") },
      { id: "figures", icon: svg('<rect x="4" y="5" width="7" height="6" rx="1"/><path d="M14 7h6M14 10h4M4 15h16M4 19h10"/>'), label: host.T("in_figures"), run: () => host.insert("figures") },
      { id: "pagebreak", icon: svg('<path d="M6 4v5h12V4M6 20v-5h12v5"/><path d="M3 12h3M9 12h2M13 12h2M18 12h3" />'), label: host.T("in_pagebreak"), run: () => host.insert("pagebreak") },
      { id: "comment", icon: svg('<path d="M5 5h14v10H10l-4 4v-4H5z"/>'), label: host.T("in_comment"), run: () => host.insert("comment") },
      { id: "footnote", icon: '<span class="rw-drop-glyph">x<sup>1</sup></span>', label: host.T("in_footnote"), run: () => host.insert("footnote") },
      { id: "endnote", icon: '<span class="rw-drop-glyph">x<sup>E1</sup></span>', label: host.T("in_endnote"), run: () => host.insert("endnote") },
      "-",
      { id: "math", icon: '<span class="rw-drop-glyph">∑</span>', label: host.T("in_math"), run: () => host.insert("math") },
      { id: "imath", icon: '<span class="rw-drop-glyph"><i>x</i></span>', label: host.T("in_imath"), run: () => host.call(commands.math) },
      { id: "link", icon: ICONS.link, label: host.T("in_link"), run: () => host.call(commands.link) },
      { id: "hr", icon: ICONS.hr, label: host.T("in_hr"), run: () => host.call(commands.hr) },
    ].filter((it) => it === "-" || !ro || it.id === "files"));
  }
  function openExportMenu(anchor) {
    menuOf(anchor, "", [
      { id: "docx", icon: '<span class="rw-drop-glyph rw-glyph-w">W</span>', label: host.T("ex_docx"), hint: ".docx", run: () => host.exportAs("docx"), noFocus: true },
      { id: "pdf", icon: '<span class="rw-drop-glyph rw-glyph-pdf">PDF</span>', label: host.T("ex_pdf"), hint: ".pdf", run: () => host.exportAs("pdf"), noFocus: true },
      "-",
      // D26: a Word file exported from here and edited by others comes back into this document
      { id: "import", icon: IMPORT_ICON, label: host.T("ex_import_word"), hint: ".docx", run: () => host.importWord(), noFocus: true },
    ]);
  }
  let pen = 1;
  function openBorderMenu(anchor) {
    const items = BORDER_ITEMS.map(([k, t, path]) => ({ id: "b-" + k, icon: svg(path), label: host.T(t), run: () => host.tableCmd("borders", { kind: k, pen }) }));
    items.push("-");
    for (const [k, t, path] of TABLE_STYLES) items.push({ id: "b-" + k, icon: svg(path), label: host.T(t), run: () => host.tableCmd("borders", { kind: k }) });
    items.push("-");
    items.push({ id: "pen", icon: svg(pen === 2 ? '<path d="M4 12h16" stroke-width="3.2"/>' : '<path d="M4 12h16" stroke-width="1.2"/>'), label: host.T(pen === 2 ? "tb_pen_thick" : "tb_pen_thin"), hint: host.T("tb_pen_switch"), stay: true,
      run: (b) => { pen = pen === 2 ? 1 : 2; b.querySelector("svg").outerHTML = svg(pen === 2 ? '<path d="M4 12h16" stroke-width="3.2"/>' : '<path d="M4 12h16" stroke-width="1.2"/>'); b.querySelector(".rw-drop-text").textContent = host.T(pen === 2 ? "tb_pen_thick" : "tb_pen_thin"); } });
    menuOf(anchor, "rw-border-menu", items);
  }
  // Word's table size picker: move over the grid, click
  function openTableGrid(anchor) {
    const v = host.view(); if (!v) return;
    closePopups();
    const box = el("div", "rw-pop rw-table-grid");
    const label = el("div", "rw-grid-label"); label.textContent = host.T("grid_hint");
    const grid = el("div", "rw-grid");
    const R = 8, C = 10;
    const cells = [];
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      const cell = el("span", "rw-grid-cell"); cell.setAttribute("data-r", r + 1); cell.setAttribute("data-c", c + 1);
      cells.push(cell); grid.appendChild(cell);
    }
    const mark = (rr, cc) => { for (const cell of cells) cell.classList.toggle("on", Number(cell.getAttribute("data-r")) <= rr && Number(cell.getAttribute("data-c")) <= cc); label.textContent = rr && cc ? host.T("grid_size").replace("{r}", rr).replace("{c}", cc) : host.T("grid_hint"); };
    grid.addEventListener("mouseover", (e) => { const t = e.target.closest(".rw-grid-cell"); if (t) mark(Number(t.getAttribute("data-r")), Number(t.getAttribute("data-c"))); });
    grid.addEventListener("mousedown", (e) => { e.preventDefault(); });
    grid.addEventListener("click", (e) => {
      const t = e.target.closest(".rw-grid-cell"); if (!t) return;
      closePopups();
      host.insertTable(Math.max(2, Number(t.getAttribute("data-r"))), Number(t.getAttribute("data-c")));
      const vv = host.view(); if (vv) vv.focus();
    });
    // or typed: any number of rows and columns (Jenny 2026-11-15: "插入的时候有选项，直接写数字")
    const typed = el("div", "rw-grid-typed");
    const num = (value, min, max, key) => {
      const i = document.createElement("input");
      i.type = "number"; i.min = String(min); i.max = String(max); i.value = String(value); i.className = "rw-grid-num";
      i.title = host.T(key); i.setAttribute("aria-label", host.T(key));
      return i;
    };
    const rowsIn = num(4, 2, 200, "grid_rows_t"), colsIn = num(3, 1, 30, "grid_cols_t");
    const go = el("button", "rw-grid-go"); go.type = "button"; go.textContent = host.T("grid_insert");
    const insertTyped = () => {
      const r = Math.min(200, Math.max(2, Math.round(Number(rowsIn.value) || 0))), c = Math.min(30, Math.max(1, Math.round(Number(colsIn.value) || 0)));
      closePopups();
      host.insertTable(r, c);
      const vv = host.view(); if (vv) vv.focus();
    };
    go.addEventListener("click", insertTyped);
    for (const i of [rowsIn, colsIn]) i.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); insertTyped(); } else if (e.key === "Escape") { e.preventDefault(); closePopups(); const vv = host.view(); if (vv) vv.focus(); } });
    const lr = el("span", "rw-grid-unit"); lr.textContent = host.T("grid_rows");
    const lx = el("span", "rw-grid-unit"); lx.textContent = "×";
    const lc = el("span", "rw-grid-unit"); lc.textContent = host.T("grid_cols");
    const lt = el("span", "rw-grid-or"); lt.textContent = host.T("grid_or");
    typed.append(lt, rowsIn, lr, lx, colsIn, lc, go);
    const note = el("div", "rw-grid-note"); note.textContent = host.T("grid_note");
    box.append(label, grid, typed, note);
    const [x, y] = at(anchor);
    showPopup(box, x, y);
  }

  // ---------------- page setup (D26): paper, orientation, margins; A4 and 2.54 cm unless chosen otherwise ----------------
  const PAPERS = [["A4", 21, 29.7], ["Letter", 21.59, 27.94], ["A5", 14.8, 21], ["B5", 18.2, 25.7], ["Legal", 21.59, 35.56]];
  const MARGINS = [["normal", 2.54, 2.54, 2.54, 2.54], ["narrow", 1.27, 1.27, 1.27, 1.27], ["moderate", 2.54, 2.54, 1.91, 1.91], ["wide", 2.54, 2.54, 5.08, 5.08]];
  function openPageSetup(anchor) {
    anchor = anchor || bar.querySelector('[data-tb="orientation"]');
    closePopups();
    const cur = host.page();
    const box = el("div", "rw-pop rw-page-setup");
    const title = el("div", "rw-ps-title"); title.textContent = host.T("ps_title");
    const field = (labelKey) => { const r = el("div", "rw-ps-row"); const l = el("span", "rw-ps-label"); l.textContent = host.T(labelKey); r.appendChild(l); return r; };
    const numIn = (value, min, max) => { const i = document.createElement("input"); i.type = "number"; i.step = "0.01"; i.min = String(min); i.max = String(max); i.value = String(Math.round(value * 100) / 100); i.className = "rw-ps-num"; return i; };
    const unit = () => { const u = el("span", "rw-ps-unit"); u.textContent = "cm"; return u; };
    // paper
    const paperRow = field("ps_paper");
    const sel = document.createElement("select"); sel.className = "rw-ps-select";
    for (const [id] of PAPERS) { const o = document.createElement("option"); o.value = id; o.textContent = host.T("ps_paper_" + id); sel.appendChild(o); }
    const oc = document.createElement("option"); oc.value = "Custom"; oc.textContent = host.T("ps_paper_custom"); sel.appendChild(oc);
    sel.value = PAPERS.some((p) => p[0] === cur.paper) ? cur.paper : "Custom";
    paperRow.appendChild(sel);
    const sizeRow = field("ps_size");
    const wIn = numIn(cur.width, 5, 60), hIn = numIn(cur.height, 5, 60);
    const times = el("span", "rw-ps-unit"); times.textContent = "×";
    sizeRow.append(wIn, times, hIn, unit());
    // orientation
    const orRow = field("ps_orientation");
    const seg = el("div", "rw-ps-seg");
    const orBtn = (o) => { const b = el("button", "rw-ps-segbtn"); b.type = "button"; b.innerHTML = (o === "portrait" ? ICONS.portrait : ICONS.landscape) + "<span>" + host.T(o === "portrait" ? "tb_portrait" : "tb_landscape") + "</span>"; b.setAttribute("data-o", o); return b; };
    const pb = orBtn("portrait"), lb = orBtn("landscape");
    seg.append(pb, lb); orRow.appendChild(seg);
    // margins
    const mRow = field("ps_margins");
    const presets = el("div", "rw-ps-presets");
    for (const [id] of MARGINS) { const b = el("button", "rw-ps-preset"); b.type = "button"; b.textContent = host.T("ps_m_" + id); b.setAttribute("data-m", id); presets.appendChild(b); }
    mRow.appendChild(presets);
    const mGrid = el("div", "rw-ps-mgrid");
    const mIns = {};
    for (const side of ["top", "bottom", "left", "right"]) {
      const cell = el("label", "rw-ps-mcell"); const l = el("span", "rw-ps-mlabel"); l.textContent = host.T("ps_" + side);
      const i = numIn(cur.margins[side], 0, 10); mIns[side] = i;
      cell.append(l, i, unit()); mGrid.appendChild(cell);
    }
    // page numbers and header (ESI 0.2): S1, S2, S3 as journals ask for Supporting Information
    const pnRow = field("ps_pagenum");
    const pnSel = document.createElement("select"); pnSel.className = "rw-ps-select";
    for (const [v, k] of [["", "ps_pagenum_1"], ["S", "ps_pagenum_S"], ["none", "ps_pagenum_none"]]) { const o = document.createElement("option"); o.value = v; o.textContent = host.T(k); pnSel.appendChild(o); }
    pnRow.appendChild(pnSel);
    const hdRow = field("ps_header");
    const hdIn = document.createElement("input"); hdIn.type = "text"; hdIn.className = "rw-ps-text"; hdIn.maxLength = 200; hdIn.placeholder = host.T("ps_header_ph");
    hdRow.appendChild(hdIn);
    const note = el("div", "rw-ps-note"); note.textContent = host.T("ps_note");
    const foot = el("div", "rw-ps-foot");
    const reset = el("button", "rw-ps-link"); reset.type = "button"; reset.textContent = host.T("ps_reset");
    const done = el("button", "rw-ps-done"); done.type = "button"; done.textContent = host.T("ps_done");
    foot.append(reset, done);
    box.append(title, paperRow, sizeRow, orRow, mRow, mGrid, pnRow, hdRow, note, foot);

    let orientation = cur.orientation === "landscape" ? "landscape" : "portrait";
    const read = () => {
      const paper = sel.value, preset = PAPERS.find((p) => p[0] === paper);
      const width = preset ? preset[1] : Math.max(5, Math.min(60, Number(wIn.value) || 21)), height = preset ? preset[2] : Math.max(5, Math.min(60, Number(hIn.value) || 29.7));
      const m = {}; for (const k in mIns) m[k] = Math.max(0, Math.min(10, Number(mIns[k].value) || 0));
      return { orientation, paper, width, height, margins: m, pageNumbers: pnSel.value, header: hdIn.value.trim() };
    };
    const show = (p) => {
      sel.value = PAPERS.some((x) => x[0] === p.paper) ? p.paper : "Custom";
      wIn.value = String(Math.round(p.width * 100) / 100); hIn.value = String(Math.round(p.height * 100) / 100);
      wIn.disabled = hIn.disabled = sel.value !== "Custom";
      pb.classList.toggle("on", orientation === "portrait"); lb.classList.toggle("on", orientation === "landscape");
      for (const k in mIns) mIns[k].value = String(Math.round(p.margins[k] * 100) / 100);
      pnSel.value = p.pageNumbers === "S" || p.pageNumbers === "none" ? p.pageNumbers : "";
      if (document.activeElement !== hdIn) hdIn.value = p.header || "";
      for (const b of presets.children) { const mm = MARGINS.find((x) => x[0] === b.getAttribute("data-m")); b.classList.toggle("on", Math.abs(mm[1] - p.margins.top) < 0.005 && Math.abs(mm[2] - p.margins.bottom) < 0.005 && Math.abs(mm[3] - p.margins.left) < 0.005 && Math.abs(mm[4] - p.margins.right) < 0.005); }
    };
    const apply = () => { const p = read(); host.setPage(p); show(host.page()); };
    show(cur);
    sel.addEventListener("change", () => { const preset = PAPERS.find((p) => p[0] === sel.value); if (preset) { wIn.value = String(preset[1]); hIn.value = String(preset[2]); } apply(); });
    pnSel.addEventListener("change", apply);
    hdIn.addEventListener("change", apply);
    hdIn.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); apply(); hdIn.blur(); } else if (e.key === "Escape") { e.preventDefault(); closePopups(); } });
    for (const i of [wIn, hIn, ...Object.values(mIns)]) {
      i.addEventListener("change", apply);
      i.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); apply(); } else if (e.key === "Escape") { e.preventDefault(); closePopups(); } });
    }
    pb.addEventListener("click", () => { orientation = "portrait"; apply(); });
    lb.addEventListener("click", () => { orientation = "landscape"; apply(); });
    presets.addEventListener("click", (e) => { const b = e.target.closest(".rw-ps-preset"); if (!b) return; const mm = MARGINS.find((x) => x[0] === b.getAttribute("data-m")); mIns.top.value = mm[1]; mIns.bottom.value = mm[2]; mIns.left.value = mm[3]; mIns.right.value = mm[4]; apply(); });
    reset.addEventListener("click", () => { orientation = "portrait"; sel.value = "A4"; wIn.value = "21"; hIn.value = "29.7"; for (const k in mIns) mIns[k].value = "2.54"; apply(); });
    done.addEventListener("click", () => { closePopups(); const v = host.view(); if (v) v.focus(); });
    const [x, y] = at(anchor);
    showPopup(box, x, y);
  }

  const park = el("div"); park.hidden = true; bar.append(park);
  const fileGroup = buttons.find(item => item.key === "renumber").group;
  const extras = new Map();
  function catalog(scope) {
    const base = buttons.filter(it => it.scope === scope).map(it => ({ id: it.key, label: host.T(it.opts.label || titles[it.key]) }));
    return withOptionalCommands(base, scope, host.T);
  }
  function layout(scope, preference) {
    const row = scope === "toolbar" ? main : tableRow;
    const native = new Map(buttons.filter(it => it.scope === scope).map(it => [it.key, it]));
    for (const { b } of native.values()) park.append(b);
    row.replaceChildren();
    if (row === tableRow) row.append(tlabel);
    let previous = null, wrapper, spaced = false;
    for (const item of arranged(catalog(scope), preference)) {
      if (!item.visible) continue;
      const entry = native.get(item.id), section = entry?.group || "+";
      if (section !== previous) {
        if (!spaced && section === fileGroup) { row.append(el("div", "rw-tb-spacer")); spaced = true; }
        wrapper = el("div", "rw-tb-group"); row.append(wrapper); previous = section;
      }
      if (entry) { wrapper.append(entry.b); continue; }
      const id = item.id.slice(1), k = scope + item.id;
      let b = extras.get(k);
      if (!b) {
        b = keep(el("button", "rw-tb-btn rw-tb-text")); b.type = "button"; b.dataset.tb = item.id;
        b.onclick = () => host.runExtra(id); extras.set(k, b);
      }
      b.textContent = item.label; b.title = item.label; wrapper.append(b);
    }
  }
  bar.addEventListener("contextmenu", e => { e.preventDefault(); host.openSettings("custom", tableRow.contains(e.target) ? "tableTools" : "toolbar"); });
  return {
    catalog, layout,
    el: bar,
    openPageSetup: () => openPageSetup(null),
    applyTexts() {
      const CMD = { bold: "bold", italic: "italic", underline: "underline", strike: "strike", sub: "sub", sup: "sup", formula: "formula", clear: "clear",
        bullet: "bullet", ordered: "ordered", find: "find", color: "color", settings: "settings", symbols: "symbols", orientation: "pageSetup" };
      for (const { b, key, opts } of buttons) {
        if (!titles[key]) continue;
        const k = CMD[key] && host.shortcut ? host.shortcut(CMD[key]) : "";
        b.title = host.T(titles[key]) + (k ? "  (" + k + ")" : ""); b.setAttribute("aria-label", host.T(titles[key]));
        if (opts.label) b.querySelector(".rw-tb-label").textContent = host.T(opts.label);
      }
      bar.querySelector('[data-tb="insert"] .rw-tb-label').textContent = host.T("tb_insert_label");
      bar.querySelector('[data-tb="export"] .rw-tb-label').textContent = host.T("tb_export_label");
      bar.querySelector('[data-tb="t-borders"] .rw-tb-label').textContent = host.T("tm_borders_label");
      tlabel.textContent = host.T("tm_row_label");
      this.update(null);
    },
    update(state) {
      const ro = !state || host.readonly();
      for (const b of extras.values()) b.disabled = ro && b.dataset.tb !== "+customize";
      const portrait = host.orientation() !== "landscape";
      bar.querySelector(".rw-tb-orient").innerHTML = portrait ? ICONS.portrait : ICONS.landscape;
      const ob = bar.querySelector('[data-tb="orientation"]');
      const pg = host.page ? host.page() : null;
      ob.title = host.T("tb_page") + " · " + (pg ? (pg.paper === "Custom" ? pg.width + " × " + pg.height + " cm" : pg.paper) + " · " : "") + host.T(portrait ? "tb_portrait" : "tb_landscape");
      const inTable = !ro && !!host.tableInfo(state);
      tableRow.hidden = !inTable;
      for (const { b, key, opts } of buttons) {
        b.disabled = ro && !opts.noView;
        if (ro || !state) { b.classList.remove("active"); continue; }
        let on = false;
        switch (key) {
          case "bold": on = markActive(state, "strong"); break;
          case "italic": on = markActive(state, "emphasis"); break;
          case "underline": on = markActive(state, "underline"); break;
          case "strike": on = markActive(state, "strike_through"); break;
          case "sub": on = markActive(state, "sub"); break;
          case "sup": on = markActive(state, "sup"); break;
          case "bullet": on = inList(state, "bullet_list"); break;
          case "ordered": on = inList(state, "ordered_list"); break;
        }
        b.classList.toggle("active", on);
      }
      const cur = state ? blockStyle(state) : "text";
      const label = STYLES.find((s) => s[0] === cur);
      styleBtn.querySelector(".rw-tb-style-name").textContent = host.T(label ? label[1] : "st_text");
      alignBtn.querySelector(".rw-tb-align-icon").innerHTML = ALIGN_ICONS[state && !ro ? host.currentAlign(state) : "left"] || ALIGN_ICONS.left;
      colorBtn.querySelector(".rw-tb-color-bar").style.background = currentColor();
    },
  };
}

// ---------------- font colour (D27) ----------------
const COLOR_KEY = "rw.fontColor", RECENT_COLORS = "rw.recentColors";
let lastColor = "";
export function currentColor() {
  if (!lastColor) { try { lastColor = colorHex(localStorage.getItem(COLOR_KEY)) || ""; } catch (_) { } }
  return lastColor || "#C00000";
}
export function setCurrentColor(c) {
  const h = colorHex(c); if (!h) return;
  lastColor = h;
  try { localStorage.setItem(COLOR_KEY, h); } catch (_) { }
  document.querySelectorAll(".rw-tb-color-bar").forEach((b) => { b.style.background = h; });
}
function recentColors() { try { const a = JSON.parse(localStorage.getItem(RECENT_COLORS) || "[]"); return Array.isArray(a) ? a.map(colorHex).filter(Boolean).slice(0, 10) : []; } catch (_) { return []; } }
function rememberColor(c) {
  if (COLORS.some(([x]) => x === c)) return;
  try { localStorage.setItem(RECENT_COLORS, JSON.stringify([c].concat(recentColors().filter((x) => x !== c)).slice(0, 10))); } catch (_) { }
}
// The colours: "自动" (no colour), Word's colours, the colours chosen before, and any other colour.
// pick(colour) gets "#RRGGBB" or "" (automatic).
export function openColorPalette(anchor, current, pick, host) {
  const box = el("div", "rw-pop rw-palette");
  const auto = keep(el("button", "rw-pal-auto")); auto.type = "button";
  auto.innerHTML = '<span class="rw-pal-sw" style="background:#000"></span><span></span>';
  auto.lastChild.textContent = host.T("color_auto");
  if (!current) auto.classList.add("on");
  auto.addEventListener("click", (e) => { e.preventDefault(); closePopups(); pick(""); });
  box.appendChild(auto);
  const grid = el("div", "rw-pal-grid");
  const sw = (c, title) => {
    const b = keep(el("button", "rw-pal-c")); b.type = "button"; b.style.background = c; b.title = title + "  " + c; b.setAttribute("data-color", c);
    if (current && current.toUpperCase() === c) b.classList.add("on");
    b.addEventListener("click", (e) => { e.preventDefault(); closePopups(); pick(c); });
    return b;
  };
  for (const [c, t] of COLORS) grid.appendChild(sw(c, host.T(t)));
  box.appendChild(grid);
  const rec = recentColors();
  if (rec.length) {
    box.appendChild(el("div", "rw-pal-head", host.T("color_recent")));
    const r = el("div", "rw-pal-grid");
    for (const c of rec) r.appendChild(sw(c, host.T("color_recent")));
    box.appendChild(r);
  }
  const more = el("label", "rw-pal-more");
  const input = document.createElement("input"); input.type = "color"; input.value = current || currentColor();
  more.append(input, document.createTextNode(host.T("color_more")));
  input.addEventListener("change", () => { const c = colorHex(input.value); if (!c) return; rememberColor(c); closePopups(); pick(c); });
  box.appendChild(more);
  const r = anchor.getBoundingClientRect();
  showPopup(box, r.left, r.bottom + 4);
  return box;
}

export function formula(view, host) {
  const r = applyFormula(view);
  if (!r) host.toast(host.T("formula_none"));
  return r;
}

// ---------------- popups (style menu, symbol picker) ----------------
let popup = null;
export function closePopups() { if (popup) { popup.remove(); popup = null; } }
function showPopup(node, x, y) {
  closePopups();
  document.body.appendChild(node);
  const r = node.getBoundingClientRect();
  node.style.left = Math.max(6, Math.min(x, window.innerWidth - r.width - 6)) + "px";
  node.style.top = Math.max(6, Math.min(y, window.innerHeight - r.height - 6)) + "px";
  popup = node;
}
document.addEventListener("mousedown", (e) => { if (popup && !popup.contains(e.target) && !(e.target.closest && e.target.closest('[data-tb="style"],[data-tb="symbols"]'))) closePopups(); }, true);
document.addEventListener("keydown", (e) => { if (popup && e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closePopups(); } }, true);
window.addEventListener("blur", () => closePopups());

const RECENT_KEY = "rw.recentSymbols";
function recent() { try { const a = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]"); return Array.isArray(a) ? a.slice(0, 14) : []; } catch (_) { return []; } }
function remember(item) {
  try {
    const k = JSON.stringify(item);
    const list = recent().filter((x) => JSON.stringify(x) !== k);
    list.unshift(item);
    localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 14)));
  } catch (_) { }
}

// The picker stays open, so several symbols can go in one after the other (Esc or a click outside closes it).
export function openSymbols(x, y, host) {
  const box = el("div", "rw-pop rw-symbols");
  box.appendChild(el("div", "rw-sym-title", host.T("sym_title")));
  const groups = [];
  const rec = recent();
  if (rec.length) groups.push({ key: "recent", items: rec });
  groups.push(...SYMBOL_GROUPS);
  for (const gr of groups) {
    box.appendChild(el("div", "rw-sym-head", host.T("sym_" + gr.key)));
    const grid = el("div", "rw-sym-grid" + (gr.key === "units" ? " rw-sym-wide" : ""));
    for (const item of gr.items) {
      const b = keep(el("button", "rw-sym" + (typeof item === "string" && item.length <= 1 ? "" : " rw-sym-text"), symbolHtml(item)));
      b.type = "button";
      const name = typeof item === "string" ? nameOfSymbol(item) : "";
      b.title = symbolText(item) + (name ? "    \\" + name : "");
      b.addEventListener("click", (e) => {
        e.preventDefault();
        const v = host.view(); if (!v || host.readonly()) return;
        insertSymbol(v, item);
        remember(item);
      });
      grid.appendChild(b);
    }
    box.appendChild(grid);
  }
  box.appendChild(el("div", "rw-sym-hint", host.T("sym_hint")));
  showPopup(box, x, y);
  return box;
}
