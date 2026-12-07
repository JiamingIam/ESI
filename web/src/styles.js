// ESI (Editor Supporting Information) - text styles that can be changed (decision D27, Jenny 2026-11-16: "heading1，2，3，4，5 这些都没有问题，
// 但是这些大小，加粗，等等这些需要可以自定义"). Normal text, the document title, headings 1-6 and captions each have a font
// (Chinese and Western), size, bold / italic / underline, colour, alignment and spacing. The editor shows them (a style
// sheet made here) and the Word export uses the same values for Word's styles (Normal, Title, Heading n, Caption), so
// the document looks the same in both. They are kept with the project (project.json "styles"); "用作新项目的默认"
// keeps them for new projects too (the program's settings). PDF: printed from the editor, so the same.

export const STYLE_KEYS = ["normal", "title", "h1", "h2", "h3", "h4", "h5", "h6", "caption"];
// The defaults are what the Word export used before (D25/D26): Times New Roman / 宋体, 12 pt text, line 1.25.
const base = { zh: "", en: "", size: 12, b: 0, i: 0, u: 0, color: "", align: "", before: 0, after: 6, line: 1.25 };
export const BUILTIN = {
  normal: { ...base },
  title: { ...base, size: 18, b: 1, align: "center", before: 12, after: 18 },
  h1: { ...base, size: 16, b: 1, before: 18, after: 6 },
  h2: { ...base, size: 14, b: 1, before: 14, after: 6 },
  h3: { ...base, size: 12, b: 1, before: 12, after: 6 },
  h4: { ...base, size: 12, b: 1, i: 1, before: 10, after: 6 },
  h5: { ...base, size: 12, i: 1, before: 10, after: 6 },
  h6: { ...base, size: 12, i: 1, before: 10, after: 6 },
  caption: { ...base, size: 10.5, before: 3, after: 12 },
};
export const ZH_FONTS = ["", "宋体", "黑体", "微软雅黑", "楷体", "仿宋", "等线"];
export const EN_FONTS = ["", "Times New Roman", "Arial", "Calibri", "Cambria", "Georgia", "Palatino Linotype", "Verdana"];
// the names Chinese Word users know the sizes by
export const SIZES = [[42, "初号"], [36, "小初"], [26, "一号"], [24, "小一"], [22, "二号"], [18, "小二"], [16, "三号"], [15, "小三"], [14, "四号"],
  [12, "小四"], [10.5, "五号"], [9, "小五"], [8, ""], [10, ""], [11, ""], [13, ""], [20, ""], [28, ""], [32, ""], [48, ""], [72, ""]];
const CSS_FONT = { "宋体": '"SimSun", "宋体"', "黑体": '"SimHei", "黑体"', "微软雅黑": '"Microsoft YaHei", "微软雅黑"', "楷体": '"KaiTi", "楷体"', "仿宋": '"FangSong", "仿宋"', "等线": '"DengXian", "等线"' };

const num = (v, d, lo, hi) => { const n = Number(v); return isFinite(n) && v !== "" && v !== null ? Math.max(lo, Math.min(hi, n)) : d; };
function clean(st, def) {
  const s = st && typeof st === "object" ? st : {};
  return {
    zh: ZH_FONTS.includes(s.zh) ? s.zh : (typeof s.zh === "string" && s.zh.length < 40 ? s.zh : def.zh),
    en: typeof s.en === "string" && s.en.length < 60 ? s.en : def.en,
    size: num(s.size, def.size, 5, 96),
    b: s.b == null ? def.b : (s.b ? 1 : 0), i: s.i == null ? def.i : (s.i ? 1 : 0), u: s.u == null ? def.u : (s.u ? 1 : 0),
    color: /^#[0-9A-Fa-f]{6}$/.test(s.color || "") ? s.color.toUpperCase() : (s.color === "" ? "" : def.color),
    align: ["", "left", "center", "right", "justify"].includes(s.align) ? s.align : def.align,
    before: num(s.before, def.before, 0, 144), after: num(s.after, def.after, 0, 144), line: num(s.line, def.line, 0.8, 4),
  };
}
// the full set from what was kept (missing or bad values: the defaults)
export function stylesFrom(saved) {
  const out = {};
  for (const k of STYLE_KEYS) out[k] = clean(saved && saved[k], BUILTIN[k]);
  return out;
}
export function sameStyles(a, b) { return JSON.stringify(stylesFrom(a)) === JSON.stringify(stylesFrom(b)); }

// ---- the editor's style sheet
const pt = (v) => Math.round(v * 4 / 3 * 100) / 100 + "px";
function fontList(st, fallback) {
  const parts = [];
  if (st.en) parts.push('"' + st.en.replace(/"/g, "") + '"');
  if (st.zh) parts.push(CSS_FONT[st.zh] || '"' + st.zh.replace(/"/g, "") + '"');
  return parts.length ? parts.join(", ") + ", " + fallback : "";
}
// Word's line spacing ("1.25 lines") shows about 1.2 times as tall in a browser
const cssLine = (m) => Math.round(m * 1.2 * 1000) / 1000;
function rules(sel, st, opts) {
  const r = [];
  const f = fontList(st, opts.fallback);
  if (f) r.push("font-family: " + f);
  r.push("font-size: " + pt(st.size));
  r.push("font-weight: " + (st.b ? 700 : 400));
  r.push("font-style: " + (st.i ? "italic" : "normal"));
  if (st.u) r.push("text-decoration: underline");
  if (st.color) r.push("color: " + st.color);
  if (opts.spacing) { r.push("margin-top: " + pt(st.before)); r.push("margin-bottom: " + pt(st.after)); r.push("padding-top: 0"); r.push("padding-bottom: 0"); }
  if (opts.line) r.push("line-height: " + cssLine(st.line));
  // the alignment of a paragraph set with the alignment button (an inline style) comes before the style's
  return sel + " { " + r.map((x) => x + " !important").join("; ") + ";" + (st.align ? " text-align: " + st.align + ";" : "") + " }";
}
export function stylesCss(styles) {
  const s = stylesFrom(styles), P = ".milkdown .ProseMirror";
  const out = [];
  out.push(rules(P + " > p, " + P + " li > p, " + P + " blockquote > p", s.normal, { fallback: "var(--crepe-font-default)", line: true }));
  // the space after a paragraph: Word's "after"; the editor's own 4 px above and below otherwise
  out.push(P + " > p { padding-top: 0 !important; padding-bottom: " + pt(s.normal.after + s.normal.before) + " !important; }");
  out.push(P + " td p, " + P + " th p { line-height: " + cssLine(Math.min(s.normal.line, 1.15)) + " !important; }");
  out.push(rules(P + " h1.rw-doc-title", s.title, { fallback: "var(--crepe-font-title)", spacing: true }));
  for (let n = 1; n <= 6; n++) out.push(rules(P + " h" + n + ":not(.rw-doc-title)", s["h" + n], { fallback: "var(--crepe-font-title)", spacing: true }));
  out.push(P + " h1, " + P + " h2, " + P + " h3, " + P + " h4, " + P + " h5, " + P + " h6 { line-height: 1.3 !important; }");
  out.push(rules(P + " > p.rw-caption-par", s.caption, { fallback: "var(--crepe-font-default)", line: true }));
  out.push(P + " > p.rw-caption-par { padding-top: " + pt(s.caption.before) + " !important; padding-bottom: " + pt(s.caption.after) + " !important; }");
  return out.join("\n");
}
let sheet = null;
export function applyStylesCss(styles) {
  if (!sheet) { sheet = document.createElement("style"); sheet.id = "rw-user-styles"; document.head.appendChild(sheet); }
  sheet.textContent = stylesCss(styles);
}

// ---- the panel (inside the settings dialog, settings.js)
// host: { T, styles(), setStyles(s), setDefault(s), palette(anchor, current, pick) }
export function stylePanel(host, startKey) {
  const T = host.T;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  let styles = stylesFrom(host.styles());
  let key = STYLE_KEYS.includes(startKey) ? startKey : "normal";
  const box = el("div", "rw-st-panel");
  const list = el("div", "rw-st-list");
  const form = el("div", "rw-st-form");
  box.append(list, form);
  const name = (k) => T("sty_" + k);
  const items = {};
  for (const k of STYLE_KEYS) {
    const b = el("button", "rw-st-item", name(k));
    b.type = "button"; b.setAttribute("data-style", k);
    b.addEventListener("click", () => { key = k; show(); });
    items[k] = b; list.appendChild(b);
  }
  const row = (labelKey) => { const r = el("div", "rw-st-row"); r.appendChild(el("span", "rw-st-label", T(labelKey))); form.appendChild(r); return r; };
  const select = (opts) => { const s = el("select", "rw-st-select"); for (const [v, t] of opts) { const o = el("option", "", t); o.value = String(v); s.appendChild(o); } return s; };
  const head = el("div", "rw-st-head"); form.appendChild(head);
  // fonts
  const fr = row("sty_font");
  const zhSel = select(ZH_FONTS.map((f) => [f, f || T("sty_font_default")]));
  const enSel = select(EN_FONTS.map((f) => [f, f || T("sty_font_default")]));
  const zl = el("span", "rw-st-sub", T("sty_font_zh")), elab = el("span", "rw-st-sub", T("sty_font_en"));
  fr.append(zl, zhSel, elab, enSel);
  // size
  const sr = row("sty_size");
  const sizeSel = select(SIZES.slice().sort((a, b) => a[0] - b[0]).map(([v, n]) => [v, (n ? n + "  " : "") + v + " pt"]));
  sr.appendChild(sizeSel);
  // bold, italic, underline
  const br = row("sty_look");
  const toggle = (k, html) => { const b = el("button", "rw-st-toggle"); b.type = "button"; b.innerHTML = html; b.setAttribute("data-k", k); br.appendChild(b); return b; };
  const bB = toggle("b", "<b>B</b>"), bI = toggle("i", '<i style="font-family:Georgia,serif">I</i>'), bU = toggle("u", "<u>U</u>");
  // colour
  const colorBtn = el("button", "rw-st-color"); colorBtn.type = "button";
  const swatch = el("span", "rw-st-swatch"); const colorName = el("span", "rw-st-colorname");
  colorBtn.append(swatch, colorName);
  br.appendChild(colorBtn);
  // alignment
  const ar = row("sty_align");
  const aligns = {};
  for (const [a, t] of [["", "sty_align_none"], ["left", "al_left"], ["center", "al_center"], ["right", "al_right"], ["justify", "al_justify"]]) {
    const b = el("button", "rw-st-seg", T(t)); b.type = "button"; b.setAttribute("data-a", a); aligns[a] = b; ar.appendChild(b);
    b.addEventListener("click", () => set({ align: a }));
  }
  // spacing
  const pr = row("sty_spacing");
  const numIn = (step) => { const i = el("input", "rw-st-num"); i.type = "number"; i.step = String(step); i.min = "0"; i.max = "144"; return i; };
  const beforeIn = numIn(0.5), afterIn = numIn(0.5);
  pr.append(el("span", "rw-st-sub", T("sty_before")), beforeIn, el("span", "rw-st-unit", "pt"), el("span", "rw-st-sub", T("sty_after")), afterIn, el("span", "rw-st-unit", "pt"));
  const lr = row("sty_line");
  const lineSel = select([[1, T("sty_line_1")], [1.15, "1.15"], [1.25, "1.25"], [1.5, T("sty_line_15")], [2, T("sty_line_2")], [2.5, "2.5"], [3, "3"]]);
  lr.appendChild(lineSel);
  // preview
  const preview = el("div", "rw-st-preview");
  const sample = el("div", "rw-st-sample", T("sty_sample"));
  preview.appendChild(sample);
  form.appendChild(preview);
  const note = el("div", "rw-st-note", T("sty_note"));
  form.appendChild(note);
  const foot = el("div", "rw-st-foot");
  const resetOne = el("button", "rw-ps-link", T("sty_reset_one")); resetOne.type = "button";
  const resetAll = el("button", "rw-ps-link", T("sty_reset_all")); resetAll.type = "button";
  const asDefault = el("button", "rw-ps-link", T("sty_as_default")); asDefault.type = "button";
  foot.append(resetOne, resetAll, asDefault);
  form.appendChild(foot);

  function set(change) {
    styles = stylesFrom({ ...styles, [key]: { ...styles[key], ...change } });
    host.setStyles(styles);
    show();
  }
  function show() {
    const st = styles[key];
    for (const k of STYLE_KEYS) items[k].classList.toggle("on", k === key);
    head.textContent = name(key);
    zhSel.value = ZH_FONTS.includes(st.zh) ? st.zh : "";
    enSel.value = EN_FONTS.includes(st.en) ? st.en : "";
    if (![...sizeSel.options].some((o) => Number(o.value) === st.size)) { const o = el("option", "", st.size + " pt"); o.value = String(st.size); sizeSel.appendChild(o); }
    sizeSel.value = String(st.size);
    bB.classList.toggle("on", !!st.b); bI.classList.toggle("on", !!st.i); bU.classList.toggle("on", !!st.u);
    swatch.style.background = st.color || "#000000";
    colorName.textContent = st.color ? st.color : T("color_auto");
    for (const a in aligns) aligns[a].classList.toggle("on", st.align === a);
    aligns[""].hidden = false;
    beforeIn.value = String(st.before); afterIn.value = String(st.after);
    lr.hidden = key !== "normal" && key !== "caption";
    if (![...lineSel.options].some((o) => Number(o.value) === st.line)) { const o = el("option", "", String(st.line)); o.value = String(st.line); lineSel.appendChild(o); }
    lineSel.value = String(st.line);
    sample.style.cssText = "";
    const f = fontList(st, key === "normal" || key === "caption" ? "var(--crepe-font-default, sans-serif)" : "var(--crepe-font-title, serif)");
    sample.style.fontFamily = f || (key === "normal" || key === "caption" ? '"Noto Sans", Arial, sans-serif' : '"Noto Serif", Cambria, serif');
    sample.style.fontSize = pt(st.size);
    sample.style.fontWeight = st.b ? "700" : "400";
    sample.style.fontStyle = st.i ? "italic" : "normal";
    sample.style.textDecoration = st.u ? "underline" : "none";
    sample.style.color = st.color || "#111827";
    sample.style.textAlign = st.align || "left";
    resetOne.disabled = JSON.stringify(st) === JSON.stringify(BUILTIN[key]);
  }
  zhSel.addEventListener("change", () => set({ zh: zhSel.value }));
  enSel.addEventListener("change", () => set({ en: enSel.value }));
  sizeSel.addEventListener("change", () => set({ size: Number(sizeSel.value) }));
  for (const b of [bB, bI, bU]) b.addEventListener("click", () => { const k = b.getAttribute("data-k"); set({ [k]: styles[key][k] ? 0 : 1 }); });
  colorBtn.addEventListener("click", () => host.palette(colorBtn, styles[key].color, (c) => set({ color: c })));
  for (const [inp, k] of [[beforeIn, "before"], [afterIn, "after"]]) {
    inp.addEventListener("change", () => set({ [k]: Number(inp.value) }));
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); set({ [k]: Number(inp.value) }); } });
  }
  lineSel.addEventListener("change", () => set({ line: Number(lineSel.value) }));
  resetOne.addEventListener("click", () => { styles = stylesFrom({ ...styles, [key]: BUILTIN[key] }); host.setStyles(styles); show(); });
  resetAll.addEventListener("click", () => { styles = stylesFrom(null); host.setStyles(styles); show(); });
  asDefault.addEventListener("click", () => { host.setDefault(styles); });
  show();
  return { el: box, select(k) { if (STYLE_KEYS.includes(k)) { key = k; show(); } }, refresh() { styles = stylesFrom(host.styles()); show(); } };
}
