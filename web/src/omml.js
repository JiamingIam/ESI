// ESI (Editor Supporting Information) - formulas as real Word equations (decision D26).
// Word keeps an equation in its own format, OMML ("Office Math"), the same thing Insert → Equation makes in Word: fraction
// bars, roots, sums and matrices are real structures that Word's equation tools can edit. Until now the export wrote a
// formula as ordinary text with raised and lowered characters. Here KaTeX (already in the editor to show formulas) reads
// the TeX and gives MathML; this file turns that MathML into OMML. If KaTeX cannot read a formula, texToOmml gives null
// and the export writes the formula as text, as before.
import katex from "katex";

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const val = (name, v) => "<m:" + name + ' m:val="' + esc(v) + '"/>';
// big operators that take limits: Word's n-ary structure (m:nary)
const NARY = new Set(["∑", "∏", "∐", "∫", "∬", "∭", "∮", "∯", "∰", "∱", "∲", "∳", "⋀", "⋁", "⋂", "⋃", "⨀", "⨁", "⨂", "⨄", "⨆", "⨌", "⨍"]);
// invisible operators KaTeX adds (function application, invisible times, …) and zero-width spaces: left out
const INVISIBLE = /[⁡-⁤]/g;
// KaTeX's accent characters → the combining characters Word uses for accents (m:acc)
const ACCENTS = {
  "^": "̂", "ˆ": "̂", "~": "̃", "˜": "̃", "ˉ": "̄", "¯": "̄", "˙": "̇", "¨": "̈",
  "ˊ": "́", "´": "́", "ˋ": "̀", "`": "̀", "˘": "̆", "ˇ": "̌", "˚": "̊", "∘": "̊",
  "⃗": "⃗", "→": "⃗", "←": "⃖", "↔": "⃡",
};
const BARS = new Set(["‾", "¯", "_", "―", "—"]);
const BRACES_TOP = new Set(["⏞", "⏜", "⎴", "︷"]), BRACES_BOT = new Set(["⏟", "⏝", "⎵", "︸"]);
// letters, digits and other characters set in the math font
const FONT = '<w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/></w:rPr>';
// stands in for an empty base, e.g. the nothing before ^{13}C, so Word shows no empty-box placeholder there
const ZW = '<m:r>' + FONT + '<m:t>​</m:t></m:r>';

const kids = (el) => Array.from(el.children).filter((c) => c.localName !== "annotation" && c.localName !== "annotation-xml");
const text = (el) => (el.textContent || "").replace(INVISIBLE, "");
const isEmpty = (el) => !el || (kids(el).length === 0 && !text(el).trim());
const isDelim = (el) => el && el.localName === "mo" && el.getAttribute("fence") === "true" && el.getAttribute("stretchy") !== "false" && el.children.length === 0;
const opText = (el) => (el && el.localName === "mo" && el.children.length === 0 ? text(el).trim() : null);

// one run of math text, with its style (m:rPr): plain (p), bold (b), italic (i), bold italic (bi) and script families
function run(t, el) {
  if (!t) return "";
  const tag = el ? el.localName : "mo";
  if (tag === "mtext" || tag === "ms") {
    // ordinary text inside the formula (\text{...}): Word's "normal text" (m:nor) in the paragraph's font
    const mv = (el && el.getAttribute("mathvariant")) || "";
    const w = (/bold/.test(mv) ? "<w:b/>" : "") + (/italic/.test(mv) ? "<w:i/>" : "");
    return '<m:r><m:rPr><m:nor/></m:rPr>' + (w ? "<w:rPr>" + w + "</w:rPr>" : "") + '<m:t xml:space="preserve">' + esc(t) + "</m:t></m:r>";
  }
  const mv = (el && el.getAttribute("mathvariant")) || "";
  let scr = "", sty = "";
  if (/double-struck/.test(mv)) scr = "double-struck";
  else if (/fraktur/.test(mv)) scr = "fraktur";
  else if (/script/.test(mv)) scr = "script";
  else if (/sans-serif/.test(mv)) scr = "sans-serif";
  else if (/monospace/.test(mv)) scr = "monospace";
  const bold = /bold/.test(mv), italic = /italic/.test(mv);
  if (bold) sty = italic ? "bi" : "b";
  else if (italic) sty = "i";
  else if (mv === "normal" || (scr && scr !== "script" && scr !== "fraktur")) sty = "p";
  // TeX sets a single letter in italics and a word (sin, lim, ln) upright; Word does the same only when told
  else if (!mv && tag === "mi" && Array.from(t).length > 1) sty = "p";
  else if (!mv && tag === "mo" && /\p{L}/u.test(t)) sty = "p";
  const pr = (scr ? val("scr", scr) : "") + (sty ? val("sty", sty) : "");
  return "<m:r>" + (pr ? "<m:rPr>" + pr + "</m:rPr>" : "") + FONT + '<m:t xml:space="preserve">' + esc(t) + "</m:t></m:r>";
}

function space(el) {
  const w = parseFloat(el.getAttribute("width") || "0");
  if (!(w > 0) || el.getAttribute("linebreak")) return "";
  const ch = w >= 1.9 ? "  " : w >= 0.9 ? " " : w >= 0.27 ? " " : w >= 0.2 ? " " : " ";
  return run(ch, null);
}

function arg(el) { return el ? conv(el) : ""; }
function base(el) { return isEmpty(el) ? ZW : conv(el); }

// a big operator (∑, ∫ …), with its limits taken from the script around it
function naryOf(el) {
  const n = el.localName;
  const t = opText(el);
  if (t != null) return NARY.has(t) ? { chr: t, sub: null, sup: null, loc: "subSup" } : null;
  if (!/^(msub|msup|msubsup|munder|mover|munderover)$/.test(n)) return null;
  const c = kids(el), b = opText(c[0]);
  if (b == null || !NARY.has(b)) return null;
  let sub = null, sup = null;
  if (n === "msub" || n === "munder") sub = c[1];
  else if (n === "msup" || n === "mover") sup = c[1];
  else { sub = c[1]; sup = c[2]; }
  return { chr: b, sub, sup, loc: /^(munder|mover|munderover)$/.test(n) ? "undOvr" : "subSup" };
}

// function names (sin, ln, lim, \operatorname): KaTeX marks them with an invisible "function application" after them
const isApply = (el) => el && el.localName === "mo" && el.children.length === 0 && (el.textContent || "") === "\u2061";
function endsInApply(el) {
  if (!el || !/^(msub|msup|msubsup|munder|mover|munderover)$/.test(el.localName)) return false;
  const b = kids(el)[0];
  return !!b && b.localName === "mrow" && isApply(kids(b)[kids(b).length - 1]);
}
function nextBody(nodes, j) {
  while (j < nodes.length && nodes[j].localName === "mspace") j++;
  return j;
}

// a row of elements: big operators and function names take the next element as their body, as Word expects
function list(nodes) {
  let out = "";
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i];
    // Word's function structure (m:func) gives the name its space: "RT ln K", not "RTln K"
    if (!isApply(el) && (isApply(nodes[i + 1]) || endsInApply(el))) {
      const j = nextBody(nodes, isApply(nodes[i + 1]) ? i + 2 : i + 1);
      const body = j < nodes.length ? conv(nodes[j]) : "";
      out += "<m:func><m:fName>" + conv(el) + "</m:fName><m:e>" + (body || ZW) + "</m:e></m:func>";
      i = j < nodes.length ? j : nodes.length;
      continue;
    }
    const nary = naryOf(el);
    if (nary) {
      let j = i + 1;
      while (j < nodes.length && nodes[j].localName === "mspace") j++;
      const body = j < nodes.length ? conv(nodes[j]) : "";
      if (j < nodes.length) i = j;
      out += "<m:nary><m:naryPr>" + val("chr", nary.chr) + val("limLoc", nary.loc) + (nary.sub ? "" : val("subHide", "1")) + (nary.sup ? "" : val("supHide", "1")) + "</m:naryPr>" +
        "<m:sub>" + arg(nary.sub) + "</m:sub><m:sup>" + arg(nary.sup) + "</m:sup><m:e>" + (body || ZW) + "</m:e></m:nary>";
      continue;
    }
    // a pre-script on nothing followed by an element ({}^{13}_{6}C): Word's m:sPre when both scripts are there
    if (el.localName === "msubsup" && isEmpty(kids(el)[0]) && i + 1 < nodes.length) {
      const c = kids(el);
      out += "<m:sPre><m:sub>" + arg(c[1]) + "</m:sub><m:sup>" + arg(c[2]) + "</m:sup><m:e>" + conv(nodes[i + 1]) + "</m:e></m:sPre>";
      i++;
      continue;
    }
    out += conv(el);
  }
  return out;
}

// a row in \left( … \middle| … \right): Word's delimiter (m:d), which grows with its content
function delimited(c) {
  const open = isDelim(c[0]) ? c[0] : null, close = c.length > 1 && isDelim(c[c.length - 1]) ? c[c.length - 1] : null;
  const inner = c.slice(open ? 1 : 0, close ? c.length - 1 : c.length);
  const parts = [[]];
  let sep = null;
  for (const x of inner) {
    if (isDelim(x)) { if (sep == null) sep = text(x).trim(); parts.push([]); }
    else parts[parts.length - 1].push(x);
  }
  return "<m:d><m:dPr>" + val("begChr", open ? text(open).trim() : "") + (sep != null ? val("sepChr", sep) : "") + val("endChr", close ? text(close).trim() : "") + "</m:dPr>" +
    parts.map((p) => "<m:e>" + list(p) + "</m:e>").join("") + "</m:d>";
}

function table(el) {
  const rows = kids(el).filter((r) => r.localName === "mtr" || r.localName === "mlabeledtr");
  const cells = rows.map((r) => { const c = kids(r).filter((d) => d.localName === "mtd"); return r.localName === "mlabeledtr" ? c.slice(1) : c; });
  const n = Math.max(1, ...cells.map((c) => c.length));
  const aligns = (el.getAttribute("columnalign") || "").split(/\s+/).filter(Boolean);
  const jc = (j) => { const a = aligns[Math.min(j, aligns.length - 1)] || "center"; return a === "left" || a === "right" ? a : "center"; };
  let mcs = "";
  for (let j = 0; j < n;) {
    let k = j; while (k < n && jc(k) === jc(j)) k++;
    mcs += "<m:mc><m:mcPr>" + val("count", String(k - j)) + val("mcJc", jc(j)) + "</m:mcPr></m:mc>";
    j = k;
  }
  return "<m:m><m:mPr><m:mcs>" + mcs + "</m:mcs></m:mPr>" +
    cells.map((c) => "<m:mr>" + Array.from({ length: n }, (_, j) => "<m:e>" + (c[j] ? list(kids(c[j])) : "") + "</m:e>").join("") + "</m:mr>").join("") + "</m:m>";
}

function conv(el) {
  const n = el.localName, c = kids(el);
  switch (n) {
    case "math": case "semantics": case "mstyle": case "mpadded": case "mtd": case "maction": case "merror":
      return list(c);
    case "mrow":
      if (c.length && (isDelim(c[0]) || isDelim(c[c.length - 1]))) return delimited(c);
      return list(c);
    case "mi": case "mn": case "mo": case "mtext": case "ms":
      // KaTeX sometimes nests structures in an mo (\overset, \stackrel)
      if (c.length) return list(c);
      return run(text(el), el);
    case "mspace": return space(el);
    case "msup": return "<m:sSup><m:e>" + base(c[0]) + "</m:e><m:sup>" + arg(c[1]) + "</m:sup></m:sSup>";
    case "msub": return "<m:sSub><m:e>" + base(c[0]) + "</m:e><m:sub>" + arg(c[1]) + "</m:sub></m:sSub>";
    case "msubsup": return "<m:sSubSup><m:e>" + base(c[0]) + "</m:e><m:sub>" + arg(c[1]) + "</m:sub><m:sup>" + arg(c[2]) + "</m:sup></m:sSubSup>";
    case "mfrac": {
      const lt = el.getAttribute("linethickness");
      const pr = lt != null && parseFloat(lt) === 0 ? "<m:fPr>" + val("type", "noBar") + "</m:fPr>" : el.getAttribute("bevelled") === "true" ? "<m:fPr>" + val("type", "skw") + "</m:fPr>" : "";
      return "<m:f>" + pr + "<m:num>" + arg(c[0]) + "</m:num><m:den>" + arg(c[1]) + "</m:den></m:f>";
    }
    case "msqrt": return "<m:rad><m:radPr>" + val("degHide", "1") + "</m:radPr><m:deg/><m:e>" + list(c) + "</m:e></m:rad>";
    case "mroot": return "<m:rad><m:deg>" + arg(c[1]) + "</m:deg><m:e>" + arg(c[0]) + "</m:e></m:rad>";
    case "mover": {
      const o = opText(c[1]);
      if (o != null && BARS.has(o)) return "<m:bar><m:barPr>" + val("pos", "top") + "</m:barPr><m:e>" + arg(c[0]) + "</m:e></m:bar>";
      if (o != null && el.getAttribute("accent") === "true" && ACCENTS[o]) return "<m:acc><m:accPr>" + val("chr", ACCENTS[o]) + "</m:accPr><m:e>" + arg(c[0]) + "</m:e></m:acc>";
      if (o != null && BRACES_TOP.has(o)) return "<m:groupChr><m:groupChrPr>" + val("chr", o) + val("pos", "top") + val("vertJc", "bot") + "</m:groupChrPr><m:e>" + arg(c[0]) + "</m:e></m:groupChr>";
      return "<m:limUpp><m:e>" + arg(c[0]) + "</m:e><m:lim>" + arg(c[1]) + "</m:lim></m:limUpp>";
    }
    case "munder": {
      const u = opText(c[1]);
      if (u != null && BARS.has(u)) return "<m:bar><m:barPr>" + val("pos", "bot") + "</m:barPr><m:e>" + arg(c[0]) + "</m:e></m:bar>";
      if (u != null && BRACES_BOT.has(u)) return "<m:groupChr><m:groupChrPr>" + val("chr", u) + "</m:groupChrPr><m:e>" + arg(c[0]) + "</m:e></m:groupChr>";
      return "<m:limLow><m:e>" + arg(c[0]) + "</m:e><m:lim>" + arg(c[1]) + "</m:lim></m:limLow>";
    }
    case "munderover":
      return "<m:limUpp><m:e><m:limLow><m:e>" + arg(c[0]) + "</m:e><m:lim>" + arg(c[1]) + "</m:lim></m:limLow></m:e><m:lim>" + arg(c[2]) + "</m:lim></m:limUpp>";
    case "mtable": return table(el);
    case "mphantom": return "<m:phant><m:phantPr>" + val("show", "0") + "</m:phantPr><m:e>" + list(c) + "</m:e></m:phant>";
    case "menclose": {
      const nt = el.getAttribute("notation") || "";
      if (/box|circle/.test(nt)) return "<m:borderBox><m:e>" + list(c) + "</m:e></m:borderBox>";
      // in the order Word's schema lists them
      const strikes = (/horizontalstrike/.test(nt) ? val("strikeH", "1") : "") + (/updiagonalstrike/.test(nt) ? val("strikeBLTR", "1") : "") + (/downdiagonalstrike/.test(nt) ? val("strikeTLBR", "1") : "");
      if (!strikes) return list(c);
      return "<m:borderBox><m:borderBoxPr>" + val("hideTop", "1") + val("hideBot", "1") + val("hideLeft", "1") + val("hideRight", "1") + strikes + "</m:borderBoxPr><m:e>" + list(c) + "</m:e></m:borderBox>";
    }
    case "annotation": case "annotation-xml": case "mglyph": return "";
    default: return list(c);
  }
}

// TeX → the inside of an m:oMath element, or null if KaTeX cannot read it (the export then writes plain text)
export function texToOmml(tex, display) {
  const src = String(tex || "").trim();
  if (!src) return null;
  let html;
  try { html = katex.renderToString(src, { output: "mathml", displayMode: !!display, throwOnError: true, strict: "ignore", trust: false }); }
  catch (_) { return null; }
  const doc = new DOMParser().parseFromString(html, "text/html");
  const math = doc.querySelector("math");
  if (!math) return null;
  try {
    return mergeRuns(conv(math)) || null;
  } catch (_) { return null; }
}

// next to each other, runs with the same style become one run ("H" "z" → "Hz"), as Word itself stores them
const SAME_RUNS = /(<m:r>((?:<m:rPr>(?:(?!<\/m:rPr>).)*<\/m:rPr>)?(?:<w:rPr>(?:(?!<\/w:rPr>).)*<\/w:rPr>)?)<m:t xml:space="preserve">)([^<]*)<\/m:t><\/m:r><m:r>\2<m:t xml:space="preserve">/g;
function mergeRuns(xml) {
  for (let k = 0; k < 50; k++) {
    const next = xml.replace(SAME_RUNS, "$1$3");
    if (next === xml) break;
    xml = next;
  }
  return xml;
}
