const LABEL_SEP = "[.:：．。、|—–]";
const SERIES = ["Scheme", "NMR", "Table", "Figure", "Fig.", "Chart", "Supplementary Figure", "方案", "图式", "谱图", "表", "图"];
export const commonSeries = ["Figure", "Scheme", "NMR", "Table", "Chart"];
export function cleanSeries(value) {
  if (typeof value !== "string") return "";
  const name = value.trim().replace(/\s+/g, " ");
  return /^[\p{L}\p{N}][\p{L}\p{M}\p{N} .-]{0,39}$/u.test(name) && /\p{L}/u.test(name) ? name : "";
}
export function distinctSeries(names) {
  const seen = new Map();
  for (const value of names) {
    const name = cleanSeries(value), key = name.toLowerCase();
    if (name && !seen.has(key)) seen.set(key, name);
  }
  return [...seen.values()];
}
let canonical, placeholderLabel, customNumber, parsedCaptions;
const ending = "((?:[-‐–.]\\d+)+|[a-z](?![A-Za-z]))?([ \\u00a0]*" + LABEL_SEP + "(?![0-9]))?";
export function configureSeries(custom) {
  const names = distinctSeries([...SERIES, ...custom]);
  canonical = new Map(names.map(s => [s.toLowerCase(), s]));
  const choices = names.sort((a, b) => b.length - a.length).map(s => s.replaceAll(".", "\\.")).join("|");
  const prefix = "^(\\s*)(" + choices + ")([ \\u00a0]*)(S?)";
  placeholderLabel = new RegExp(prefix + "(X)(?=$|\\s|" + LABEL_SEP + "|[\\u3400-\\u9fff])()([ \\u00a0]*" + LABEL_SEP + ")?", "i");
  customNumber = new RegExp(prefix + "(\\d+)" + ending, "i");
  parsedCaptions = new WeakMap();
}
configureSeries([]);
// A caption chosen in ESI remains readable on a computer without that user's preferences.
const portableLabel = new RegExp("^(\\s*)([\\p{L}\\p{N}][\\p{L}\\p{M}\\p{N} .-]{0,39}?)([ \\u00a0]+)([Ss]?)(\\d+|X)" + ending, "u");
export function wordSequence(c) {
  const label = c.series || c.word, base = label.replace(/\.$/, "").replace(/\s+/g, "");
  if (SERIES.includes(label) || /^[A-Za-z][A-Za-z0-9]{0,29}$/.test(label)) return base;
  let hash = 2166136261;
  for (const ch of label.toLowerCase()) hash = Math.imul(hash ^ ch.codePointAt(0), 16777619);
  return "ESI_" + base.replace(/[^A-Za-z0-9]/g, "").slice(0, 20) + "_" + (hash >>> 0).toString(16);
}
const LATIN_LABEL = new RegExp("^(\\s*)([A-Za-z]{2,}\\.?(?:[ \\u00a0]+[A-Za-z]{2,}\\.?)?)([ \\u00a0]*)([Ss]?)(\\d+)((?:[-‐–.]\\d+)+|[a-z](?![A-Za-z]))?([ \\u00a0]*" + LABEL_SEP + "(?![0-9]))?");
const CJK_LABEL = new RegExp("^(\\s*)([\\u3400-\\u9fff]{1,4})([ \\u00a0]*)([Ss]?)(\\d+)((?:[-‐–.]\\d+)+|[a-z](?![A-Za-z]))?([ \\u00a0]*" + LABEL_SEP + "(?![0-9]))?");
export const OBJ_CHAR = "￼";
export function inlineText(para) {
  let text = "";
  const bold = [];
  para.forEach((n) => {
    if (n.isText) {
      const b = n.marks.some((m) => m.type.name === "strong");
      text += n.text;
      for (let k = 0; k < n.text.length; k++) bold.push(b);
    } else {
      text += OBJ_CHAR.repeat(n.nodeSize);
      for (let k = 0; k < n.nodeSize; k++) bold.push(false);
    }
  });
  return { text, bold };
}
function plainOf(n) {   // inline node -> text for names (tags of inline HTML such as <sup>1</sup> dropped)
  if (n.isText) return n.text;
  if (n.type.name === "html") { const v = String(n.attrs.value || ""); return v.startsWith("<!--") ? "" : v.replace(/<[^>]*>/g, ""); }
  if (n.type.name === "image") return "";
  if (/break/i.test(n.type.name)) return " ";
  return n.textContent || "";
}
export function parseCaption(para) {
  if (!para || para.type.name !== "paragraph" || !para.childCount) return null;
  if (!parsedCaptions.has(para)) parsedCaptions.set(para, readCaption(para));
  return parsedCaptions.get(para);
}
function readCaption(para) {
  const { text, bold } = inlineText(para);
  let tag;
  para.forEach(n => { if (n.type.name === "html") tag = /^<!-- rw-caption-(series|table) (.+) -->$/.exec(n.attrs.value) || tag; });
  const tagged = tag && cleanSeries(tag[2]);
  const explicit = tagged && new RegExp("^(\\s*)(" + tagged.replaceAll(".", "\\.") + ")([ \\u00a0]*)(S?)(\\d+|X)" + ending, "i").exec(text);
  const m = explicit || placeholderLabel.exec(text) || customNumber.exec(text) || LATIN_LABEL.exec(text) || CJK_LABEL.exec(text) || portableLabel.exec(text);
  if (!m) return null;
  const placeholder = m[5].toUpperCase() === "X";
  const all = m[0], lead = m[1], word = m[2], sp = m[3], pre = m[4] || "", num = m[5], sub = m[6], punct = m[7];
  const latin = /^[a-z]/i.test(word), series = explicit ? tagged : canonical.get(word.toLowerCase());
  // "Scheme2." (the space lost when a double-clicked word was retyped) counts only as a capitalised word with a full
  // stop or colon, so that "CDCl3. The ..." is not taken for a label; the space is put back when numbering
  if (latin && !sp && !series && (!punct || !/^[A-Z][a-z]+\.?$/.test(word.split(/[ \u00a0]+/).pop()))) return null;
  const wordFrom = lead.length, numFrom = wordFrom + word.length + sp.length + pre.length, numTo = numFrom + num.length;
  const labelEnd = all.length;
  if (para.rangeHasMark(wordFrom, numTo, para.type.schema.marks.inlineCode)) return null;
  const boldLabel = bold.slice(wordFrom, labelEnd).every(Boolean);
  if (placeholder && !punct && text[labelEnd] && !/[\s\u3400-\u9fff]/.test(text[labelEnd]) && text[labelEnd] !== OBJ_CHAR) return null;
  if (placeholder && !series && !boldLabel) return null;
  if (!punct && !placeholder) {
    if (!boldLabel && !(latin && series && (!sp || sub))) return null;
    if (labelEnd < text.length && !/[\s ]/.test(text[labelEnd])) return null;
  }
  let name = "", off = 0;
  para.forEach((n) => {
    const end = off + n.nodeSize;
    if (end > labelEnd) { if (n.isText) name += n.text.slice(Math.max(0, labelEnd - off)); else if (off >= labelEnd) name += plainOf(n); }
    off = end;
  });
  name = name.replace(/[\s ]+/g, " ").replace(/^[\s.:：．。、|—–-]+/, "").replace(/[\s.。]+$/, "").trim();
  return {
    word, sp, pre, num: Number(num), special: !!sub, wordFrom, numFrom, numTo, labelEnd, latin, series,
    placeholder, tagged: !!explicit, needsStop: !punct && !boldLabel && !sub,
    tableSeries: tag ? tag[1] === "table" : series === "Table" || series === "表",
    label: all.trim(), caption: (word + sp + pre + num + (sub || "")).trim(),
    key: word.replace(/\.$/, "").toLowerCase() + "|" + pre.toUpperCase(), name,
  };
}
