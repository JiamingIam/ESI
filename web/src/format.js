// ESI (Editor Supporting Information) - text formatting for science writing (decision D24, Jenny 2026-11-15).
// Subscript, superscript and underline are real text formatting (marks), saved in the Markdown as <sub>…</sub>,
// <sup>…</sup> and <u>…</u>, which Typora, Obsidian, GitHub and Pandoc show the same way. The chemical-formula
// command works like ChemDraw's "CH₂" text style: in "C4H5N6O2" the numbers become subscripts (formatting, not a
// smaller font). Greek letters and symbols: a picker (toolbar.js) and typing "\alpha" followed by a space.
import { $markSchema, $remark, $inputRule, $prose } from "@milkdown/kit/utils";
import { InputRule } from "@milkdown/kit/prose/inputrules";
import { toggleMark } from "@milkdown/kit/prose/commands";
import { Fragment, Slice } from "@milkdown/kit/prose/model";
import { TextSelection, Plugin, PluginKey } from "@milkdown/kit/prose/state";
import { closeHistory } from "@milkdown/kit/prose/history";

// ---------------- Markdown: <sub>, <sup>, <u> ----------------
// The Markdown reader gives inline HTML as separate tag nodes ("<sub>", "2", "</sub>"); pairs of them become one
// node holding what is between them. Unpaired tags stay plain HTML.
// Comments (D26) are <mark title="Author (date): text">commented words</mark>: the title holds the comment and its
// replies, one per line; any Markdown reader shows the words highlighted and the comment as their tooltip.
// Font colour (D27, Jenny 2026-11-16: "已经增加字体的颜色，这个还是挺重要的") is <span style="color:#C00000">…</span>,
// which Typora, Obsidian, VS Code and Pandoc (to HTML) show in colour too.
const TAG_NODE = { sub: "rwSub", sup: "rwSup", u: "rwUnderline", mark: "rwComment", span: "rwColor" };
// "#c00000", "#C00", "rgb(192, 0, 0)", "red" -> "#C00000" ("" when it cannot be read)
export function colorHex(v) {
  const t = String(v || "").trim().toLowerCase();
  let m = /^#([0-9a-f]{6})$/.exec(t);
  if (m) return "#" + m[1].toUpperCase();
  m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(t);
  if (m) return ("#" + m[1] + m[1] + m[2] + m[2] + m[3] + m[3]).toUpperCase();
  m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(t);
  if (m) { if (m[4] != null && Number(m[4]) === 0) return ""; return "#" + [m[1], m[2], m[3]].map((x) => Math.min(255, Number(x)).toString(16).padStart(2, "0")).join("").toUpperCase(); }
  const named = { black: "#000000", white: "#FFFFFF", red: "#FF0000", green: "#008000", blue: "#0000FF", orange: "#FFA500", purple: "#800080", gray: "#808080", grey: "#808080", darkred: "#8B0000", navy: "#000080", maroon: "#800000", teal: "#008080" };
  return named[t] || "";
}
// a colour worth keeping from pasted text: not black, white or a grey (web pages colour all their text)
function pastedColor(v) {
  const h = colorHex(v);
  if (!h) return "";
  const r = parseInt(h.slice(1, 3), 16), g = parseInt(h.slice(3, 5), 16), b = parseInt(h.slice(5, 7), 16);
  return Math.max(r, g, b) - Math.min(r, g, b) < 40 ? "" : h;
}
export function unescAttr(s) {
  return String(s).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}
export function escAttr(s) { return String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\r?\n/g, "&#10;"); }
function tagOf(node) {
  if (!node || node.type !== "html") return null;
  const v = String(node.value || "").trim();
  let m = /^<(\/?)(sub|sup|u)\s*>$/i.exec(v);
  if (m) return { close: !!m[1], name: m[2].toLowerCase() };
  m = /^<mark(\s[^>]*)?>$/i.exec(v);
  if (m) {
    const attr = (name) => unescAttr(new RegExp("(?:^|\\s)" + name + '\\s*=\\s*"([^"]*)"', "i").exec(m[1] || "")?.[1] || "");
    return { close: false, name: "mark", title: attr("title"), importId: attr("data-rw-import-id") };
  }
  if (/^<\/mark\s*>$/i.test(v)) return { close: true, name: "mark" };
  m = /^<span(\s[^>]*)?>$/i.exec(v);
  if (m) { const st = /\bstyle\s*=\s*"([^"]*)"/i.exec(m[1] || ""), c = st ? /(?:^|;)\s*color\s*:\s*([^;]+)/i.exec(unescAttr(st[1])) : null; return { close: false, name: "span", color: c ? colorHex(c[1]) : "" }; }
  if (/^<\/span\s*>$/i.test(v)) return { close: true, name: "span" };
  return null;
}
function pairChildren(children) {
  const out = [];
  for (let i = 0; i < children.length; i++) {
    const t = tagOf(children[i]);
    if (t && !t.close && !(t.name === "span" && !t.color)) {   // a <span> without a colour stays as it is
      let depth = 0, j = i + 1;
      for (; j < children.length; j++) {
        const u = tagOf(children[j]);
        if (!u || u.name !== t.name) continue;
        if (!u.close) depth++;
        else if (depth === 0) break;
        else depth--;
      }
      if (j < children.length) {
        const n = { type: TAG_NODE[t.name], children: pairChildren(children.slice(i + 1, j)) };
        if (t.name === "mark") { n.title = t.title; n.importId = t.importId; }
        if (t.name === "span") n.color = t.color;
        out.push(n);
        i = j;
        continue;
      }
    }
    out.push(children[i]);
  }
  return out;
}
function pairTree(node) {
  if (!node || !Array.isArray(node.children)) return;
  node.children.forEach(pairTree);
  if (node.children.some((c) => c.type === "html")) node.children = pairChildren(node.children);
}
function wrapHandler(tag) {
  return (node, _parent, state, info) => {
    const tracker = state.createTracker(info);
    let value = tracker.move("<" + tag + ">");
    value += tracker.move(state.containerPhrasing(node, { ...tracker.current(), before: value, after: "<" }));
    value += tracker.move("</" + tag + ">");
    return value;
  };
}
function remarkSciFormat() {
  const data = this.data();
  (data.toMarkdownExtensions || (data.toMarkdownExtensions = [])).push({
    handlers: {
      rwSub: wrapHandler("sub"), rwSup: wrapHandler("sup"), rwUnderline: wrapHandler("u"),
      rwColor: (node, _parent, state, info) => {
        const tracker = state.createTracker(info);
        let value = tracker.move('<span style="color:' + (colorHex(node.color) || "#000000") + '">');
        value += tracker.move(state.containerPhrasing(node, { ...tracker.current(), before: value, after: "<" }));
        value += tracker.move("</span>");
        return value;
      },
      rwComment: (node, _parent, state, info) => {
        const tracker = state.createTracker(info);
        const importId = node.importId ? ' data-rw-import-id="' + escAttr(node.importId) + '"' : "";
        let value = tracker.move('<mark title="' + escAttr(node.title || "") + '"' + importId + '>');
        value += tracker.move(state.containerPhrasing(node, { ...tracker.current(), before: value, after: "<" }));
        value += tracker.move("</mark>");
        return value;
      },
    },
  });
  return (tree) => { pairTree(tree); };
}
const sciRemark = $remark("rwSciFormat", () => remarkSciFormat);

function markSchema(name, mdType, tag, extraDom) {
  return $markSchema(name, () => ({
    excludes: name === "underline" ? "underline" : "sub sup",
    parseDOM: [{ tag }, ...(extraDom || [])],
    toDOM: () => [tag, 0],
    parseMarkdown: {
      match: (n) => n.type === mdType,
      runner: (state, node, type) => { state.openMark(type); state.next(node.children); state.closeMark(type); },
    },
    toMarkdown: {
      match: (m) => m.type.name === name,
      runner: (state, mark) => { state.withMark(mark, mdType); },
    },
  }));
}
const subSchema = markSchema("sub", "rwSub", "sub", [{ style: "vertical-align", getAttrs: (v) => (v === "sub" ? null : false) }]);
const supSchema = markSchema("sup", "rwSup", "sup", [{ style: "vertical-align", getAttrs: (v) => (v === "super" ? null : false) }]);
const underlineSchema = markSchema("underline", "rwUnderline", "u", [
  { tag: "ins" },
  { style: "text-decoration", getAttrs: (v) => (/underline/.test(String(v)) ? null : false) },
  { style: "text-decoration-line", getAttrs: (v) => (/underline/.test(String(v)) ? null : false) },
]);

// a comment on text; several comments may cover the same words, and typing at its end does not extend it
const commentSchema = $markSchema("comment", () => ({
  attrs: { title: { default: "" }, importId: { default: "" } },
  inclusive: false,
  excludes: "",
  parseDOM: [{ tag: "mark.rw-comment", getAttrs: (d) => ({
    title: d.getAttribute("data-title") || "", importId: d.getAttribute("data-rw-import-id") || "",
  }) }],
  toDOM: (m) => ["mark", { class: "rw-comment", "data-title": m.attrs.title, "data-rw-import-id": m.attrs.importId || null }, 0],
  parseMarkdown: {
    match: (n) => n.type === "rwComment",
    runner: (state, node, type) => { state.openMark(type, { title: node.title || "", importId: node.importId || "" }); state.next(node.children); state.closeMark(type); },
  },
  toMarkdown: {
    match: (m) => m.type.name === "comment",
    runner: (state, mark) => { state.withMark(mark, "rwComment", undefined, mark.attrs); },
  },
}));

// font colour; typing at its end goes on in the same colour (as in Word); a new colour replaces the old one
const colorSchema = $markSchema("textColor", () => ({
  attrs: { color: { default: "#C00000" } },
  inclusive: true,
  parseDOM: [
    { tag: "span[data-rw-color]", getAttrs: (d) => { const c = colorHex(d.getAttribute("data-rw-color")); return c ? { color: c } : false; } },
    { tag: "font[color]", getAttrs: (d) => { const c = pastedColor(d.getAttribute("color")); return c ? { color: c } : false; } },
    { style: "color", getAttrs: (v) => { const c = pastedColor(v); return c ? { color: c } : false; } },
  ],
  toDOM: (m) => ["span", { "data-rw-color": m.attrs.color, style: "color: " + m.attrs.color }, 0],
  parseMarkdown: {
    match: (n) => n.type === "rwColor",
    runner: (state, node, type) => { state.openMark(type, { color: colorHex(node.color) || "#000000" }); state.next(node.children); state.closeMark(type); },
  },
  toMarkdown: {
    match: (m) => m.type.name === "textColor",
    runner: (state, mark) => { state.withMark(mark, "rwColor", undefined, { color: mark.attrs.color }); },
  },
}));
// Colours the selection (or what is typed next); color "" takes the colour off.
export function applyColor(view, color) {
  const type = view && view.state.schema.marks.textColor;
  if (!type) return false;
  const { state } = view, { from, to, empty } = state.selection, c = colorHex(color);
  if (empty) {
    const marks = type.removeFromSet(state.storedMarks || state.selection.$from.marks());
    view.dispatch(state.tr.setStoredMarks(c ? type.create({ color: c }).addToSet(marks) : marks));
    return true;
  }
  const tr = state.tr.removeMark(from, to, type);
  if (c) tr.addMark(from, to, type.create({ color: c }));
  view.dispatch(tr.scrollIntoView());
  return true;
}
// the colour at the cursor / of the selection's start ("" for none)
export function colorAt(state) {
  const type = state.schema.marks.textColor;
  if (!type) return "";
  const { $from, empty, from, to } = state.selection;
  let m = type.isInSet(empty ? (state.storedMarks || $from.marks()) : $from.marks());
  if (!m && !empty) state.doc.nodesBetween(from, to, (n) => { if (!m && n.isText) m = type.isInSet(n.marks); return !m; });
  return m ? m.attrs.color : "";
}

// ---------------- Greek letters and symbols by name: "\alpha" + space -> α ----------------
export const NAMED = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ϵ", zeta: "ζ", eta: "η", theta: "θ",
  vartheta: "ϑ", iota: "ι", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", omicron: "ο", pi: "π", rho: "ρ",
  sigma: "σ", varsigma: "ς", tau: "τ", upsilon: "υ", phi: "φ", varphi: "ϕ", chi: "χ", psi: "ψ", omega: "ω",
  Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π", Sigma: "Σ", Upsilon: "Υ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
  deg: "°", degC: "°C", pm: "±", mp: "∓", times: "×", cdot: "·", div: "÷", bullet: "•", prime: "′", dprime: "″",
  to: "→", rightarrow: "→", leftarrow: "←", uparrow: "↑", downarrow: "↓", leftrightarrow: "↔",
  rightleftharpoons: "⇌", eqm: "⇌", Rightarrow: "⇒", Leftrightarrow: "⇔",
  approx: "≈", sim: "∼", neq: "≠", ne: "≠", equiv: "≡", leq: "≤", le: "≤", geq: "≥", ge: "≥", ll: "≪", gg: "≫",
  infty: "∞", propto: "∝", partial: "∂", nabla: "∇", sum: "∑", prod: "∏", int: "∫", sqrt: "√",
  dagger: "†", ddagger: "‡", AA: "Å", angstrom: "Å", micro: "µ", hbar: "ℏ", permil: "‰", circ: "∘", star: "⋆",
};
// As in LaTeX the name ends at the first character that is not a letter: a space is used up ("\\Delta G" -> ΔG),
// anything else stays ("\\alpha-helix" -> α-helix). Backspace right after it brings the typed name back.
const namedSymbolRule = $inputRule(() => new InputRule(/\\([A-Za-z]+)([^A-Za-z])$/, (state, match, start, end) => {
  const sym = NAMED[match[1]];
  if (!sym) return null;
  return state.tr.insertText(match[2] === " " ? sym : sym + match[2], start, end);
}, { inCodeMark: false }));

// everything the editor needs (added to the editor after the presets)
export const sciFormat = [sciRemark, subSchema, supSchema, underlineSchema, commentSchema, colorSchema, namedSymbolRule].flat();

// ---------------- commands on the editor view ----------------
export function markActive(state, name) {
  const type = state.schema.marks[name];
  if (!type) return false;
  const { from, to, empty, $from } = state.selection;
  if (empty) return !!type.isInSet(state.storedMarks || $from.marks());
  return state.doc.rangeHasMark(from, to, type);
}
export function toggleNamedMark(view, name) {
  const type = view && view.state.schema.marks[name];
  if (!type) return false;
  return toggleMark(type)(view.state, view.dispatch);
}
// Bold, italic, underline, strikethrough, code, subscript, superscript and colour off (links and comments stay).
export function clearFormatting(view) {
  const { state } = view, { from, to, empty } = state.selection;
  const names = ["strong", "emphasis", "underline", "strike_through", "inlineCode", "sub", "sup", "textColor"];
  const types = names.map((n) => state.schema.marks[n]).filter(Boolean);
  if (empty) { view.dispatch(state.tr.setStoredMarks([])); return true; }
  const tr = state.tr;
  for (const t of types) tr.removeMark(from, to, t);
  view.dispatch(tr);
  return true;
}

// ---------------- chemical formulas ("CH₂") ----------------
const ELEMENTS = new Set(("H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr " +
  "Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir " +
  "Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr").split(" "));
const NONMETALS = new Set("H He B C N O F Ne Si P S Cl Ar As Se Br Kr Te I Xe At Rn".split(" "));
const ISOTOPE_NEXT = /^(NMR|COSY|NOESY|ROESY|TOCSY|HSQC|HMBC|HMQC|HSQMBC|DEPT|INEPT|CPMG|labell?ed|labell?ing|enriched|tagged|\{)/i;
const SIGNS = "+-−–";
// a lone element with this number and a minus is an ion with that charge (oxide O²⁻, sulfide S²⁻, phosphide P³⁻,
// carbide C⁴⁻); other non-metals keep the number as a count (azide N₃⁻, triiodide I₃⁻, O₂⁺)
const ANION_CHARGE = { O: "2", S: "2", Se: "2", Te: "2", P: "3", As: "3", C: "4", Si: "4" };

// The text as the rules read it: full-width digits, letters, signs and brackets (from a Chinese input method:
// "Ca（OH）2", "SO4２－") as their ASCII forms, one character for one so that positions stay the same.
function asciiChar(c) {
  const k = c.charCodeAt(0);
  return k >= 0xFF01 && k <= 0xFF5E ? String.fromCharCode(k - 0xFEE0) : c;
}
// Where a word ends: spaces, ";", and Chinese, Japanese or Korean characters and punctuation - "硫酸亚铜Cu2SO42-溶液"
// holds the word Cu2SO42- (Jenny 2026-11-16). A comma ends a word only before a space, the end or Chinese text,
// so "N6,N6-dimethyl" and "m2,2G" stay whole.
const CJK = /[⺀-⿿　-〿぀-ヿ㄀-ㄯㆠ-ㆿ㐀-䶿一-鿿ꥠ-꥿가-힯豈-﫿︐-︟︰-﹏‘-‟…«»]/;
const FULL_PUNCT = "，；：！？";   // ，；：！？
function wordEndAt(orig, i) {
  const c = orig[i];
  if (c === undefined || /\s/.test(c) || c === ";" || c === "\u0000" || CJK.test(c) || FULL_PUNCT.includes(c)) return true;
  if (c !== ",") return false;
  const n = orig[i + 1];
  return n === undefined || /\s/.test(n) || n === "," || CJK.test(n) || FULL_PUNCT.includes(n);
}
export function wordsOf(orig) {
  // Chinese parentheses around a note end a word ("H2O2（30%）", "（2.50 g）"); around a group they do not ("Ca（OH）2")
  const cut = new Set();
  for (let i = 0; i < orig.length; i++) {
    if (orig[i] !== "\uFF08" || /^[A-Za-z\[(\uFF21-\uFF3A\uFF41-\uFF5A\uFF3B]/.test(orig[i + 1] || "")) continue;
    cut.add(i);
    for (let j = i + 1, d = 1; j < orig.length; j++) {
      if (orig[j] === "\uFF08") d++;
      else if (orig[j] === "\uFF09" && --d === 0) { cut.add(j); break; }
    }
  }
  const words = [];
  let s = -1;
  for (let i = 0; i <= orig.length; i++) {
    if (i === orig.length || cut.has(i) || wordEndAt(orig, i)) { if (s >= 0) words.push({ s, e: i }); s = -1; }
    else if (s < 0) s = i;
  }
  return words;
}

// What the formula command makes of a text: for each character "sub", "sup" or "" (normal), and characters to write
// differently (full-width digits and signs that become sub- or superscripts; a hydrate dot typed as "." or "*").
// Numbers after an element or a bracket become subscripts (C4H5N6O2, Ca(OH)2, DMSO-d6); a number at the start stays
// (2H2O, compound 3a); a charge at the end becomes a superscript ([M+H]+, NH4+, Fe3+, SO42-, Hg22+, Fe(CN)64-,
// [Fe(CN)6]3-); isotope numbers become superscripts (1H NMR, 13C{1H}, 15N-labelled), as do positions in RNA
// modifications (m6A, ac4C, m2,2G) and on N or O in names (N6-methyladenosine); the proton count in NMR data ("2H)")
// stays. One word can hold several species ("Fe3+/Fe2+", "Ca2+-dependent", "Fe3+NO3-Mg2+").
// strict (a selection of several words, and formatting while typing): only words that look like formulas change -
// not "Figure S1", "HEK293", "YTHDC1", "Pd- and Ni-catalysed".
// Returns { marks, repl (Map index -> character), touched (characters the command decided about), text }.
export function formulaAnalysis(orig, strict) {
  const text = orig.split("").map(asciiChar).join("");
  const marks = new Array(text.length).fill(""), touched = new Array(text.length).fill(false), repl = new Map();
  const words = wordsOf(orig);
  words.forEach((w, wi) => {
    const t = text.slice(w.s, w.e);
    const next = wi + 1 < words.length ? text.slice(words[wi + 1].s, words[wi + 1].e) : "";
    const after = text.slice(w.e, w.e + 24);
    const parts = speciesParts(t);
    // right to left, so that an isotope before "/" counts when the one after it does ("1H/13C NMR", "15N/13C-labelled")
    let isoAfter = false;
    for (let k = parts.length - 1; k >= 0; k--) {
      const p = parts[k], last = k === parts.length - 1;
      const chained = !last && t[p.e] === "/" && isoAfter;
      const r = markSpecies(t.slice(p.s, p.e), last ? next : "", chained, strict, last ? after : "");
      isoAfter = r.startsIso;
      for (let i = 0; i < r.marks.length; i++) {
        const at = w.s + p.s + i;
        if (r.marks[i]) marks[at] = r.marks[i];
        if (r.touched[i]) touched[at] = true;
      }
      r.repl.forEach((ch, i) => repl.set(w.s + p.s + i, ch));
    }
  });
  // a decimal point inside a subscript count ("Li0.5") follows it; anywhere else it stays normal
  for (let i = 0; i < text.length; i++) if (text[i] === "." && marks[i] === "sub" && !(marks[i - 1] === "sub" && marks[i + 1] === "sub")) marks[i] = "";
  // full-width digits and signs that are formatted are written the ordinary way ("SO4２－" -> SO₄²⁻)
  for (let i = 0; i < text.length; i++) if (marks[i] && orig[i] !== text[i] && !repl.has(i)) repl.set(i, text[i]);
  return { marks, repl, touched, text };
}
export function formulaMarks(text) { return formulaAnalysis(text, false).marks; }

const STATE_AFTER = /^\((aq|s|l|g)\)/;
// Where one word holds several species: cut at "/" and after a charge that is followed by more of the word. Never
// inside brackets ("[M+H]+", "[M+Na]+" stay whole) and never at a hyphen ("N-Boc", "Fmoc-Lys", "CH2-CH2", "DMSO-d6"):
// a "+" is a charge before "-" ("Ca2+-dependent"), before "(aq)" and the like, or after a number before the next
// species ("Fe3+NO3-"); a "-" only after a number before a species that itself ends in a charge ("NO3-Mg2+"), or
// before "(aq)" and the like ("Cl-(aq)").
function speciesParts(t) {
  const parts = [];
  let start = 0, depth = 0;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === "[" || c === "(" || c === "{") {
      // a state symbol right after a charge belongs to the next part: "Cu2+(aq)"
      if (!(c === "(" && depth === 0 && STATE_AFTER.test(t.slice(i)))) depth++;
      continue;
    }
    if (c === "]" || c === ")" || c === "}") { if (depth > 0) depth--; continue; }
    if (depth > 0) continue;
    if (c === "/") { if (i > start) parts.push({ s: start, e: i }); start = i + 1; continue; }
    if (!SIGNS.includes(c) || i === start || i === t.length - 1) continue;
    const prev = t[i - 1], after = t.slice(i + 1), digitBefore = /\d/.test(prev);
    if (!/[A-Za-z0-9)\]]/.test(prev)) continue;
    let cut = STATE_AFTER.test(after);
    if (!cut && c === "+") cut = /^[\-−–]/.test(after) || (digitBefore && /^[A-Z([]/.test(after));
    else if (!cut) cut = digitBefore && /^[A-Z[]/.test(after) && endsInCharge(after);
    if (cut) { parts.push({ s: start, e: i + 1 }); start = i + 1; }
  }
  if (start < t.length) parts.push({ s: start, e: t.length });
  return parts;
}
// whether the next species (up to "/" or the end of the word) ends in a charge sign
function endsInCharge(rest) {
  const sp = rest.split("/")[0].replace(/[.:!?]+$/, "");
  return sp.length > 1 && SIGNS.includes(sp[sp.length - 1]);
}
function closingOf(t, i) {
  const open = t[i], close = open === "(" ? ")" : open === "[" ? "]" : "}";
  let d = 0;
  for (let j = i; j < t.length; j++) { if (t[j] === open) d++; else if (t[j] === close && --d === 0) return j; }
  return -1;
}

// substituent names after a position on N, O or S ("N6-methyladenosine", "O6-benzylguanine", "N4-Bz") - but not
// "N2-purged" or "O2-saturated", where N2 and O2 are the gases
const LOCANT_NEXT = /^(?:di|tri|tetra)?(?:methyl|ethyl|propyl|isopropyl|butyl|isobutyryl|acetyl|benzyl|benzoyl|formyl|phenyl|hydroxy|amino|alkyl|aryl|allyl|acyl|carbamoyl|threonylcarbamoyl|isopentenyl|methoxy|glycyl|glycosyl|substitut|protect|position|Bz|Boc|Ac|Me|iBu|Pac|Fmoc|\()/i;
// hydrates and solvates written with "." or "*" instead of "·"
const SOLVATE = /^(?:H2O|D2O|NH3|MeOH|EtOH|CH3OH|C2H5OH|MeCN|CH3CN|DMSO|DMF|THF|CH2Cl2|CHCl3|C6H6|HCl|H2O2|Et2O|dioxane|py)/;

// The marks for one species (or a plain word): `next` is the following word ("1H NMR"), `chained` says the species
// after "/" is an isotope, `after` is the text right after the word ("Pd- and Ni-": a hyphen, not a charge).
function markSpecies(t, next, chained, strict, after) {
  const marks = new Array(t.length).fill(""), touched = new Array(t.length).fill(false), repl = new Map();
  const res = { marks, touched, repl, startsIso: false };
  // the formula itself: without sentence punctuation, an unmatched bracket at either end, and brackets around the whole
  // of it ("(Cu2SO42-)" in a sentence)
  let start = 0, end = t.length;
  for (;;) {
    const c = t[end - 1];
    if (end - start > 1 && /[.:!?([{]/.test(c)) { end--; continue; }
    if (end - start > 1 && (c === ")" || c === "]")) {
      const open = c === ")" ? "(" : "[", body = t.slice(start, end);
      if (body.split(open).length - 1 < body.split(c).length - 1) { end--; continue; }
    }
    if (end - start > 2 && t[start] === "(" && closingOf(t.slice(0, end), start) === end - 1) { start++; end--; continue; }
    if (end - start > 1 && (t[start] === "(" || t[start] === "[") && closingOf(t.slice(0, end), start) < 0) { start++; continue; }
    break;
  }
  let core = t.slice(start, end);
  // a state symbol after a charge is not part of the species: "Cu2+(aq)" is read as "Cu2+"
  const state = /[+\-−–]\((aq|s|l|g)\)$/.exec(core);
  if (state) core = core.slice(0, core.length - state[0].length + 1);
  const done = new Array(core.length).fill(false);
  const set = (i, kind) => { marks[start + i] = kind; done[i] = true; };
  for (let i = 0; i < core.length; i++) touched[start + i] = true;
  let special = false, chargeAt = -1;
  const isoAt = new Set();   // isotope numbers: kept even where the word is not a formula

  // RNA modifications: positions are superscripts (m6A, m1A, m5C, m7G, m6Am, ac4C, s4U, i6A, ms2i6A, m2,2G, m1Ψ)
  const rna = /^((?:[a-ce-z][a-z]{0,3}\d{1,2}(?:,\d{1,2})*)+)(?:[ACGUTIX]|Ψ)m?(?=$|[-–])/.exec(core);
  // a position on N, O or S before a substituent: N6-methyladenosine, N6,N6-dimethyl, O6-benzylguanine
  const loc = /^([NOS]\d{1,2}'*(?:,[NOS]?\d{1,2}'*)*)[-–]/.exec(core);
  if (rna) {
    for (let i = 0; i < rna[1].length; i++) if (/\d/.test(core[i])) set(i, "sup");
    special = true;
  } else if (loc && LOCANT_NEXT.test(core.slice(loc[0].length))) {
    for (let i = 0; i < loc[1].length; i++) if (/\d/.test(core[i])) set(i, "sup");
    for (let i = loc[0].length; i < core.length; i++) done[i] = true;   // the rest is a name
    special = true;
  }
  const coefLen = (/^\d+(?:\.\d+)?(?=[A-Z([])/.exec(core) || [""])[0].length;

  // charge at the end
  const s = core.length - 1;
  if (!special && core.length > 1 && SIGNS.includes(core[s]) && !/[\s(\[{=]/.test(core[s - 1])) {
    const e = core[s - 1] === "•" ? s - 1 : s;     // a radical: O2•−
    const dm = /\d+$/.exec(core.slice(coefLen, e));
    let from = e;
    if (dm) {
      const D = dm[0], dAt = e - D.length, body = core.slice(coefLen, dAt);
      if (!body || core[dAt - 1] === "]") from = dAt;                       // "2+" on its own, [Fe(CN)6]3-
      else if (e < s) from = e;                                              // a radical anion: O2•−
      else if (D.length >= 2 && D[D.length - 1] !== "0") {
        // SO42-, Hg22+, UO22+, Fe(CN)64-, B12H122-: the last digit is the charge - but in an organic formula a
        // plausible count is a count (C30H47O12+ is O₁₂ with charge 1+; citrate C6H5O73- is O₇³⁻)
        const hill = /^C(\d*)H/.exec(body);
        if (!(hill && parseInt(D, 10) <= 2 * parseInt(hill[1] || "1", 10) + 12)) from = e - 1;
      } else if (D.length === 1 && ELEMENTS.has(body)) {
        if (!NONMETALS.has(body)) from = dAt;                                // Fe3+, Cu2+, Al3+
        else if (core[s] !== "+" && ANION_CHARGE[body] === D) from = dAt;    // O2-, S2-, P3-
      }
    }
    // while typing or over several words, a lone metal or non-metal with "-" before "and"/"or" is a hyphen:
    // "Pd- and Ni-catalysed", "N- and C-terminal"
    // (but "Cl- and Br- ions" are ions)
    const lone = /^([A-Z][a-z]?)\d*$/.exec(core.slice(coefLen, from));
    const hyphen = strict && core[s] !== "+" && lone && (!/^(F|Cl|Br|I|O|S|Se|N)$/.test(lone[1]) ||
      /^\s*(?:and|or|to|和|或|与|及|、)\s*[A-Z]?[a-z]?\d*[-–](?!离子|阴离子|阳离子)[A-Za-z\u4E00-\u9FFF]/.test(after));
    if (!hyphen) { chargeAt = from; for (let i = from; i <= s; i++) set(i, "sup"); }
  }

  // a hydrate written with "." or "*" ("CuSO4.5H2O", "MgCl2*6H2O"): "·", and the number after it stays normal
  if (!special) {
    const hyd = /([0-9A-Za-z)\]])([.*])(\d+(?:\.\d+)?)?/g;
    let hm;
    while ((hm = hyd.exec(core))) {
      const dot = hm.index + 1, num = hm[3] || "";
      if (!SOLVATE.test(core.slice(dot + 1 + num.length))) continue;
      if (hm[2] === "." && /\d/.test(hm[1]) && /(^|[^\d.])0$/.test(core.slice(0, dot))) continue;   // Li0.5H… is a number
      repl.set(start + dot, "·"); done[dot] = true;
      for (let i = 0; i < num.length; i++) done[dot + 1 + i] = true;
    }
  }

  // isotopes: a number right before an element symbol at the start, or after "{" "(" "[" "-"; "1H NMR", "13C{1H}",
  // "15N-labelled", "1H-1H COSY" - but not the indicated hydrogen of "1H-indole" or "2H-pyran"
  const iso = /(^|[{(\[\-–])(\d{1,3})([A-Z][a-z]?)/g;
  let im;
  while (!special && (im = iso.exec(core))) {
    const from = im.index + im[1].length, num = im[2];
    let el = im[3];
    if (!ELEMENTS.has(el) && el.length === 2 && ELEMENTS.has(el[0])) el = el[0];
    if (!ELEMENTS.has(el)) continue;
    const rest = core.slice(from + num.length + el.length);
    if (/^[a-z]/.test(rest) && el.length === 1) continue;    // "1Hex" is not an isotope
    const isIso = (rest === "" && (ISOTOPE_NEXT.test(next) || chained)) || /^[{}]/.test(rest) || ("[-–".includes(im[1]) && /^\d*\]/.test(rest)) ||
      /^[-–](\d{1,3}[A-Z]|NMR|COSY|NOESY|ROESY|TOCSY|HSQC|HMBC|HMQC|DEPT|label|enrich|tag)/i.test(rest) || (im[1] === "{" && /^\}/.test(rest));
    if (!isIso) continue;
    if (from === 0) res.startsIso = true;
    for (let i = 0; i < num.length; i++) if (!done[from + i]) { set(from + i, "sup"); isoAt.add(from + i); }
  }

  // counts: digits (and a decimal part) right after a letter or a closing bracket
  const cnt = /([A-Za-z)\]}])(\d+(?:\.\d+)?)/g;
  let cm;
  while (!special && (cm = cnt.exec(core))) {
    const from = cm.index + 1;
    for (let i = 0; i < cm[2].length; i++) if (!done[from + i] && /[\d.]/.test(core[from + i])) set(from + i, "sub");
  }

  // while typing or over several words: only what looks like a formula keeps its marks, piece by piece between
  // hyphens ("DEPC-H2O": only H2O); isotopes, positions and "-d6" always do
  if (strict && !special) keepFormulaPieces(core, start, chargeAt, res, isoAt);
  return res;
}

// ---- does a word look like a chemical formula? (for several words at once, and while typing)
const FORMULA_ELEMENTS = new Set([...ELEMENTS, "D"]);
// groups and ligands written in formulas (longest first)
const GROUPS = ["TBDMS", "TBDPS", "Alloc", "Fmoc", "TIPS", "terpy", "tmeda", "TMEDA", "bipy", "phen", "dppf", "dppe", "dppp", "dppm",
  "acac", "hfac", "Bpin", "OTf", "OAc", "OMe", "OEt", "OTs", "OMs", "iPr", "nPr", "nBu", "tBu", "sBu", "iBu", "Mes", "Tol", "Boc",
  "Cbz", "Piv", "TMS", "TBS", "TES", "bpy", "tpy", "dba", "cod", "nbd", "pin", "Me", "Et", "Pr", "Bu", "Ph", "Ac", "Bn", "Bz", "Ts",
  "Ms", "Tf", "Ns", "Cp", "Cy", "Ad", "Ar", "Py", "py", "en", "dd", "d"];
// names that read like formulas but are not: cell lines, plasmid parts, proteins, PDB codes
const NOT_FORMULAS = /^(?:U2OS|SY5Y|SP6|PP7|DH5|C2C12|CD\d+[a-z]?|CDK\d+|SH[23]|NOS\d|KCNH\d+|H2[AB]X?|HSP\d+|H\d+N\d+|CoV\d*|COVID\d*|CB2|P2Y\d+)$/;
const ELEMENT_GASES = /^(H2|D2|N2|O2|O3|F2|Cl2|Br2|I2|S8|C60|C70)$/;
function readFormula(p, allowM) {
  const units = [];
  let i = (/^\d+(?:\.\d+)?(?=[A-Z([])/.exec(p) || [""])[0].length, depth = 0;
  const num = () => { const m = /^\d+(?:\.\d+)?/.exec(p.slice(i)); if (m) i += m[0].length; return m ? m[0] : null; };
  while (i < p.length) {
    const c = p[i];
    if ("([{".includes(c)) { depth++; i++; continue; }
    if (")]}".includes(c)) { depth = Math.max(0, depth - 1); i++; const n = num(); if (n) units.push({ sym: c, count: n }); continue; }
    if ("·•.*".includes(c)) { i++; num(); continue; }
    if (depth > 0 && (SIGNS.includes(c) || /\d/.test(c))) { i++; continue; }   // [M+2H], [2M+Na]
    let sym = GROUPS.find((g) => p.startsWith(g, i)) || null;
    if (!sym) {
      const two = p.substr(i, 2);
      if (/^[A-Z][a-z]$/.test(two) && FORMULA_ELEMENTS.has(two)) sym = two;
      else if (FORMULA_ELEMENTS.has(c)) sym = c;
      else if (c === "M" && (allowM || depth > 0)) sym = "M";
    }
    if (!sym) return null;
    i += sym.length;
    units.push({ sym, count: num() });
  }
  return units;
}
function looksLikeFormula(body, charged) {
  if (/^d\d{1,2}$/.test(body)) return true;                         // DMSO-d6, THF-d8
  if (NOT_FORMULAS.test(body)) return false;
  if (/^\d[A-Z0-9]{3}$/.test(body) && !/^\d(H2O|D2O|CO2|NH3|HCl|H2S|SO2|SO3|NO2|N2O|CH4|O2|H2|N2)$/.test(body)) return false;   // PDB 6O7K
  if (charged && /^\d*e$/.test(body)) return true;                   // e-, 2e-
  const units = readFormula(body, charged);
  if (!units || !units.length) return false;
  if (units.some((u) => u.count === "1")) return false;              // a count of 1 is never written: S1, YTHDC1, H1N1
  if (units.length > 1) return true;
  const u = units[0];
  return charged || ELEMENT_GASES.test(u.sym + (u.count || ""));     // Fe3+, Cl-, NH… ; N2, O2, Cl2 - not S2, C18, U6
}
function keepFormulaPieces(core, start, chargeAt, res, isoAt) {
  // pieces between hyphens that are followed by a letter or a bracket ("DEPC-H2O", "CH2-CH2", "DMSO-d6")
  const cuts = [0];
  for (let i = 1; i < core.length - 1; i++) if (/[-–,]/.test(core[i]) && /[A-Za-z([]/.test(core[i + 1]) && (chargeAt < 0 || i < chargeAt)) cuts.push(i + 1);
  cuts.push(core.length + 1);
  for (let k = 0; k + 1 < cuts.length; k++) {
    const a = cuts[k], b = Math.min(core.length, cuts[k + 1] - 1);
    const lastPiece = k + 2 === cuts.length;
    const charged = lastPiece && chargeAt >= 0;
    const body = core.slice(a, charged ? chargeAt : b);
    if (looksLikeFormula(body, charged)) continue;
    for (let i = a; i < b; i++) if (!isoAt.has(i)) { res.marks[start + i] = ""; res.touched[start + i] = false; res.repl.delete(start + i); }
  }
}

// The characters of the text blocks in [from, to): { block start, chars: [{ pos, ch }] } (other inline content
// counts as a separator).
function textRuns(doc, from, to) {
  const runs = [];
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isTextblock) return true;
    if (node.type.spec.code) return false;
    const chars = [];
    node.forEach((child, offset) => {
      const p = pos + 1 + offset;
      if (child.isText) {
        for (let k = 0; k < child.text.length; k++) if (p + k >= from && p + k < to) chars.push({ pos: p + k, ch: child.text[k] });
      } else if (p >= from && p < to) chars.push({ pos: -1, ch: " " });
    });
    if (chars.length) runs.push(chars);
    return false;
  });
  return runs;
}
// The word the cursor is in ("C4H5N6O2" in "of C4H5N6O2 was", "Cu2SO42-" in "硫酸亚铜Cu2SO42-溶液"), for the formula
// command without a selection.
function tokenAround(state) {
  const $p = state.selection.$from, para = $p.parent;
  if (!para.isTextblock) return null;
  const text = para.textBetween(0, para.content.size, null, "\u0000");
  let a = $p.parentOffset, b = $p.parentOffset;
  while (a > 0 && !wordEndAt(text, a - 1)) a--;
  while (b < text.length && !wordEndAt(text, b)) b++;
  return a < b ? { from: $p.start() + a, to: $p.start() + b } : null;
}
// what the command may change in a text: digits, signs and dots (also full-width)
const FORMULA_CHAR = /^[0-9.+\-−–•·*０-９＋－．]$/;
// Applies the formula style to the selection (or the word at the cursor); applied again, it is taken off. A selection
// of several words changes only the words that look like formulas. Returns "applied", "removed" or "".
export function applyFormula(view) {
  const state = view.state, sub = state.schema.marks.sub, sup = state.schema.marks.sup;
  if (!sub || !sup) return "";
  let { from, to } = state.selection;
  if (from === to) { const w = tokenAround(state); if (!w) return ""; from = w.from; to = w.to; }
  const runs = textRuns(state.doc, from, to);
  const strict = runs.reduce((n, chars) => n + wordsOf(chars.map((c) => c.ch).join("")).length, 0) > 1;
  const wanted = [], repls = [];
  let already = true, any = false;
  for (const chars of runs) {
    const a = formulaAnalysis(chars.map((c) => c.ch).join(""), strict);
    chars.forEach((c, i) => {
      if (c.pos < 0 || !a.touched[i] || !FORMULA_CHAR.test(c.ch)) return;
      const node = state.doc.nodeAt(c.pos);
      const has = node ? (sub.isInSet(node.marks) ? "sub" : sup.isInSet(node.marks) ? "sup" : "") : "";
      wanted.push({ pos: c.pos, kind: a.marks[i], has });
      if (a.marks[i]) any = true;
      if (a.marks[i] !== has) already = false;
      if (a.repl.has(i) && node) { repls.push({ pos: c.pos, ch: a.repl.get(i), marks: node.marks }); any = true; already = false; }
    });
  }
  if (!any) return "";
  const tr = state.tr;
  const off = already;
  // one character for another, so positions stay the same
  if (!off) for (const r of repls) tr.replaceWith(r.pos, r.pos + 1, state.schema.text(r.ch, r.marks));
  for (const w of wanted) {
    const kind = off ? "" : w.kind;
    if (kind === w.has) continue;
    tr.removeMark(w.pos, w.pos + 1, sub).removeMark(w.pos, w.pos + 1, sup);
    if (kind) tr.addMark(w.pos, w.pos + 1, (kind === "sub" ? sub : sup).create());
  }
  if (!tr.docChanged && !tr.steps.length) return "";
  view.dispatch(tr.scrollIntoView());
  return off ? "removed" : "applied";
}

// Formatting a formula while typing (on by default; a setting): when a word is finished with a space, punctuation,
// Chinese text or Enter, and it looks like a formula and has no sub- or superscripts yet, it gets them - one undo step
// of its own, so Ctrl+Z right after takes it back. Returns the transaction or null.
export function formulaForWordBefore(state, pos) {
  const sub = state.schema.marks.sub, sup = state.schema.marks.sup;
  if (!sub || !sup) return null;
  const $p = state.doc.resolve(pos), para = $p.parent;
  if (!para.isTextblock || para.type.spec.code) return null;
  if (state.schema.marks.inlineCode && state.schema.marks.inlineCode.isInSet($p.marks())) return null;
  const text = para.textBetween(0, para.content.size, null, "\u0000");
  const end = $p.parentOffset;
  const words = wordsOf(text);
  const wi = words.findIndex((w) => w.e === end);
  if (wi < 0) return null;
  const a = formulaAnalysis(text, true);
  const ranges = [words[wi]];
  // "1H NMR": the isotope before the word just finished
  if (wi > 0 && ISOTOPE_NEXT.test(text.slice(words[wi].s, words[wi].e))) ranges.push(words[wi - 1]);
  const tr = state.tr, base = $p.start();
  for (const w of ranges) {
    let has = false, change = false;
    for (let i = w.s; i < w.e; i++) {
      const node = state.doc.nodeAt(base + i);
      if (node && (sub.isInSet(node.marks) || sup.isInSet(node.marks) || (state.schema.marks.inlineCode && state.schema.marks.inlineCode.isInSet(node.marks)))) has = true;
      if (a.marks[i] || a.repl.has(i)) change = true;
    }
    if (has || !change) continue;
    for (let i = w.s; i < w.e; i++) {
      const node = state.doc.nodeAt(base + i);
      if (!node || !node.isText) continue;
      if (a.repl.has(i)) tr.replaceWith(base + i, base + i + 1, state.schema.text(a.repl.get(i), node.marks));
      if (a.marks[i]) tr.addMark(base + i, base + i + 1, (a.marks[i] === "sub" ? sub : sup).create());
    }
  }
  return tr.docChanged ? tr : null;
}

// The typing side of it: a plugin that formats the word just finished (see formulaForWordBefore).
let typingOn = true;
export function setFormulaTyping(on) { typingOn = on !== false; }
export function formulaTypingOn() { return typingOn; }
const typingKey = new PluginKey("rw-formula-typing");
function formatWordBefore(view, pos) {
  if (!typingOn || view.isDestroyed || view.composing || pos < 1 || pos > view.state.doc.content.size) return;
  const tr = formulaForWordBefore(view.state, pos);
  if (!tr) return;
  view.dispatch(closeHistory(tr).setMeta(typingKey, "formula"));
  view.dispatch(closeHistory(view.state.tr));   // what is typed next is an undo step of its own again
}
// A period does not end a word (CuSO4.5H2O has one inside), so "CH2." at the end of a sentence used to wait for the next
// space or Enter. Now it is formatted when nothing else is typed for a moment after the period (handover 10.2-1): only
// if the text is unchanged since then, so a formula still being typed ("CuSO4." then "5H2O") is not cut short.
export const PERIOD_PAUSE_MS = 900;
export const formulaTyping = $prose(() => {
  let compStart = -1, periodTimer = 0;
  return new Plugin({
    key: typingKey,
    props: {
      handleTextInput(view, from, _to, text) {
        if (typingOn && text && wordEndAt(text, 0)) setTimeout(() => formatWordBefore(view, from), 0);
        if (typingOn && (text === "." || text === "\uFF0E")) {
          clearTimeout(periodTimer);
          setTimeout(() => {
            const doc = view.state.doc, at = from + text.length;
            periodTimer = setTimeout(() => {
              if (view.isDestroyed || view.state.doc !== doc || view.composing) return;
              formatWordBefore(view, at);
            }, PERIOD_PAUSE_MS);
          }, 0);
        }
        return false;
      },
      handleDOMEvents: {
        keydown(view, e) {
          if (typingOn && (e.key === "Enter" || e.key === "Tab") && !e.ctrlKey && !e.altKey && !e.metaKey && view.state.selection.empty && !view.composing) {
            const pos = view.state.selection.from;
            setTimeout(() => formatWordBefore(view, pos), 0);
          }
          return false;
        },
        compositionstart(view) { compStart = view.state.selection.empty ? view.state.selection.from : -1; return false; },
        compositionend(view) {
          const p = compStart;
          compStart = -1;
          if (p > 0) setTimeout(() => {
            const st = view.state;
            if (p >= st.doc.content.size) return;
            const ch = st.doc.textBetween(p, Math.min(p + 1, st.doc.content.size), "\u0000", "\u0000");
            if (ch && wordEndAt(ch, 0)) formatWordBefore(view, p);
          }, 60);
          return false;
        },
      },
    },
  });
});

// ---------------- symbols ----------------
// A symbol is a string, or a list of [text, "sub" | "sup" | ""] parts for units such as cm⁻¹ or K_d.
export const SYMBOL_GROUPS = [
  { key: "greek", items: "α β γ δ ε ζ η θ ι κ λ μ ν ξ ο π ρ σ τ υ φ χ ψ ω".split(" ") },
  { key: "greek_upper", items: "Γ Δ Θ Λ Ξ Π Σ Υ Φ Ψ Ω ϵ ϑ ϕ ς".split(" ") },
  { key: "math", items: "° ± × ÷ · • ′ ″ ≈ ∼ ≠ ≡ ≤ ≥ ≪ ≫ ∝ ∞ √ ∑ ∏ ∫ ∂ ∇ ‰ Å µ ℏ † ‡ § ∘".split(" ") },
  { key: "arrows", items: "→ ← ↑ ↓ ↔ ⇌ ⇄ ⇒ ⇔ ⟶ ⟵ ↗ ↘".split(" ") },
  {
    key: "units", items: [
      "°C", "μL", "μM", "μmol", "μg", "nm", "Å",
      [["cm", ""], ["−1", "sup"]], [["M", ""], ["−1", "sup"], [" s", ""], ["−1", "sup"]], [["kcal·mol", ""], ["−1", "sup"]],
      [["K", ""], ["d", "sub"]], [["K", ""], ["M", "sub"]], [["k", ""], ["cat", "sub"]], [["k", ""], ["cat", "sub"], ["/K", ""], ["M", "sub"]],
      [["IC", ""], ["50", "sub"]], [["EC", ""], ["50", "sub"]], [["t", ""], ["1/2", "sub"]], [["T", ""], ["m", "sub"]],
      [["pK", ""], ["a", "sub"]], [["λ", ""], ["max", "sub"]], [["[α]", ""], ["D", "sub"], ["20", "sup"]], [["ΔG", ""], ["‡", "sup"]],
      [["δ", ""], ["H", "sub"]], [["δ", ""], ["C", "sub"]], [["R", ""], ["f", "sub"]], [["t", ""], ["R", "sub"]],
    ],
  },
];
export function symbolText(item) { return typeof item === "string" ? item : item.map((p) => p[0]).join(""); }
export function symbolHtml(item) {
  if (typeof item === "string") return escapeHtml(item);
  return item.map((p) => (p[1] ? "<" + p[1] + ">" + escapeHtml(p[0]) + "</" + p[1] + ">" : escapeHtml(p[0]))).join("");
}
function escapeHtml(s) { return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }
export function nameOfSymbol(ch) { for (const k in NAMED) if (NAMED[k] === ch) return k; return ""; }

// Inserts a symbol at the cursor (replacing a selection) in the formatting around it; typing goes on normally.
export function insertSymbol(view, item) {
  const state = view.state, schema = state.schema;
  const base = (state.storedMarks || state.selection.$from.marks()).filter((m) => m.type.name !== "sub" && m.type.name !== "sup");
  const parts = typeof item === "string" ? [[item, ""]] : item;
  const nodes = parts.filter((p) => p[0]).map((p) => {
    const extra = p[1] && schema.marks[p[1]] ? [schema.marks[p[1]].create()] : [];
    let marks = base;
    for (const e of extra) marks = e.addToSet(marks);
    return schema.text(p[0], marks);
  });
  if (!nodes.length) return;
  const tr = state.tr.replaceSelection(new Slice(Fragment.fromArray(nodes), 0, 0));
  tr.setStoredMarks(base);
  view.dispatch(tr.scrollIntoView());
}

// the selection after a command, for tests
export function selectRange(view, from, to) { view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to))); }
