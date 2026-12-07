// ESI (Editor Supporting Information) - find and replace in the document (D26; Jenny 2026-11-15: "Ctrl+F 只能查找，还没有替换 可以继续完善").
// Ctrl+F finds, Ctrl+H also replaces. Every match is highlighted, the current one more strongly; Enter / F3 next,
// Shift+Enter / Shift+F3 previous. Only the text is searched: the hidden identity lines of figures, pictures and
// formulas are not text, so they are never matched or replaced. "Replace all" is one undo step.
import { Plugin, PluginKey, TextSelection } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";

export const findKey = new PluginKey("rw-find");
const EMPTY = { query: "", caseSensitive: false, wholeWord: false, matches: [], index: -1, deco: DecorationSet.empty };

// lower case without changing the length of the text (so that positions stay right)
function fold(s) {
  let out = "";
  for (let k = 0; k < s.length; k++) { const c = s[k], l = c.toLowerCase(); out += l.length === 1 ? l : c; }
  return out;
}
const WORD = /[\p{L}\p{N}_]/u;

// All matches of the query in the text of the document: [{ from, to }], in document order, not overlapping.
export function findMatches(doc, query, caseSensitive, wholeWord) {
  const out = [];
  if (!query) return out;
  const q = caseSensitive ? query : fold(query);
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    let text = "";
    const map = [];
    node.forEach((child, offset) => {
      const p = pos + 1 + offset;
      if (child.isText) for (let k = 0; k < child.text.length; k++) { text += child.text[k]; map.push(p + k); }
      else { text += "￼"; map.push(-1); }   // a picture, formula, line break or hidden note: never part of a match
    });
    const hay = caseSensitive ? text : fold(text);
    let i = 0;
    while (i <= hay.length - q.length && (i = hay.indexOf(q, i)) >= 0) {
      const j = i + q.length;
      let ok = true;
      for (let k = i; k < j; k++) if (map[k] < 0) { ok = false; break; }
      if (ok && wholeWord && ((i > 0 && WORD.test(text[i - 1])) || (j < text.length && WORD.test(text[j])))) ok = false;
      if (ok) { out.push({ from: map[i], to: map[j - 1] + 1 }); i = j; } else i++;
    }
    return false;
  });
  return out;
}

function decorate(doc, matches, index) {
  if (!matches.length) return DecorationSet.empty;
  return DecorationSet.create(doc, matches.map((m, k) => Decoration.inline(m.from, m.to, { class: k === index ? "rw-find-match rw-find-current" : "rw-find-match" })));
}
function computed(doc, query, caseSensitive, wholeWord, near) {
  const matches = findMatches(doc, query, caseSensitive, wholeWord);
  let index = -1;
  if (matches.length) {
    index = 0;
    if (near != null) { index = matches.findIndex((m) => m.to > near); if (index < 0) index = 0; }
  }
  return { query, caseSensitive, wholeWord, matches, index, deco: decorate(doc, matches, index) };
}

export const findPlugin = $prose(() => new Plugin({
  key: findKey,
  state: {
    init: () => EMPTY,
    apply(tr, prev, _old, state) {
      const meta = tr.getMeta(findKey);
      if (meta && meta.clear) return EMPTY;
      if (meta && meta.query != null) return computed(state.doc, meta.query, !!meta.caseSensitive, !!meta.wholeWord, meta.near);
      if (meta && meta.index != null && prev.matches.length) {
        const index = ((meta.index % prev.matches.length) + prev.matches.length) % prev.matches.length;
        return { ...prev, index, deco: decorate(state.doc, prev.matches, index) };
      }
      if (tr.docChanged && prev.query) {
        // the text changed while searching: search again, staying near the current match
        const cur = prev.index >= 0 && prev.matches[prev.index] ? tr.mapping.map(prev.matches[prev.index].from, -1) : null;
        return computed(state.doc, prev.query, prev.caseSensitive, prev.wholeWord, cur == null ? null : cur - 1);
      }
      return prev;
    },
  },
  props: { decorations: (state) => findKey.getState(state).deco },
  view: () => ({ update: () => { if (bar && bar.isConnected) refreshCount(); } }),
}));

// ---------------- the find bar ----------------
let bar = null, inFind = null, inRepl = null, countEl = null, caseBtn = null, wordBtn = null, replRow = null;
let H = null;   // { view(), T(key), toast(text) }
let caseSensitive = false, wholeWord = false;

export function initFind(host) { H = host; }
export function findOpen() { return !!(bar && bar.isConnected && !bar.hidden); }

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function button(cls, html, titleKey, run) {
  const b = el("button", "rw-find-btn " + cls);
  b.type = "button"; b.innerHTML = html; b.title = H.T(titleKey); b.setAttribute("aria-label", H.T(titleKey));
  b.addEventListener("mousedown", (e) => e.preventDefault());
  b.addEventListener("click", run);
  return b;
}
function build() {
  bar = el("div", "rw-find-bar");
  const row1 = el("div", "rw-find-row");
  inFind = el("input", "rw-find-input"); inFind.type = "text"; inFind.placeholder = H.T("find_placeholder"); inFind.spellcheck = false;
  countEl = el("span", "rw-find-count");
  caseBtn = button("rw-find-toggle", "Aa", "find_case", () => { caseSensitive = !caseSensitive; caseBtn.classList.toggle("on", caseSensitive); search(); });
  wordBtn = button("rw-find-toggle", "<u>ab</u>", "find_word", () => { wholeWord = !wholeWord; wordBtn.classList.toggle("on", wholeWord); search(); });
  const prev = button("", "&#8593;", "find_prev", () => step(-1));
  const next = button("", "&#8595;", "find_next", () => step(1));
  const more = button("rw-find-more", "&#8644;", "find_toggle_replace", () => showReplace(replRow.hidden));
  const close = button("", "&#10005;", "find_close", () => closeFind(true));
  row1.append(inFind, countEl, caseBtn, wordBtn, prev, next, more, close);
  replRow = el("div", "rw-find-row");
  inRepl = el("input", "rw-find-input"); inRepl.type = "text"; inRepl.placeholder = H.T("find_replace_placeholder"); inRepl.spellcheck = false;
  const one = el("button", "rw-find-action", H.T("find_replace")); one.type = "button"; one.addEventListener("click", replaceCurrent);
  const all = el("button", "rw-find-action", H.T("find_replace_all")); all.type = "button"; all.addEventListener("click", replaceAll);
  replRow.append(inRepl, one, all);
  replRow.hidden = true;
  bar.append(row1, replRow);
  inFind.addEventListener("input", () => search());
  inFind.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); step(e.shiftKey ? -1 : 1); }
    else if (e.key === "Escape") { e.preventDefault(); closeFind(true); }
  });
  inRepl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); if (e.ctrlKey || e.altKey) replaceAll(); else replaceCurrent(); }
    else if (e.key === "Escape") { e.preventDefault(); closeFind(true); }
  });
  // anywhere else in the bar (a button after "Replace all", say): Esc closes it, and Ctrl+Z / Ctrl+Y undo and redo in
  // the document, as in Word's Find and Replace; inside the two boxes Ctrl+Z still undoes the typing there
  bar.addEventListener("keydown", (e) => {
    const inBox = e.target === inFind || e.target === inRepl;
    const k = (e.key || "").toLowerCase(), mod = (e.ctrlKey || e.metaKey) && !e.altKey;
    if (e.key === "Escape" && !inBox) { e.preventDefault(); e.stopPropagation(); closeFind(true); }
    else if (mod && !inBox && (k === "z" || k === "y")) {
      e.preventDefault(); e.stopPropagation();
      if (H.history) H.history(k === "y" || e.shiftKey ? "redo" : "undo");
    }
  });
  document.body.appendChild(bar);
  window.addEventListener("resize", place);
}
function place() {
  if (!bar) return;
  const tb = document.querySelector(".rw-toolbar");
  bar.style.top = Math.round((tb ? tb.getBoundingClientRect().bottom : 0) + 8) + "px";
}
function showReplace(on) {
  replRow.hidden = !on;
  bar.classList.toggle("rw-find-with-replace", on);
  if (on) inRepl.focus();
}

// Opens the bar (with the replace row for Ctrl+H); a short selection becomes the search text.
export function openFind(withReplace) {
  const view = H && H.view(); if (!view) return;
  if (!bar) build();
  bar.hidden = false;
  document.body.classList.add("rw-find-open");
  place();
  const { from, to, empty } = view.state.selection;
  if (!empty && to - from <= 200) {
    const sel = view.state.doc.textBetween(from, to, " ", " ");
    if (sel && sel.indexOf("\n") < 0) inFind.value = sel;
  }
  showReplace(!!withReplace);
  search(from);
  inFind.focus(); inFind.select();
}
export function closeFind(focusEditor) {
  if (!bar || bar.hidden) return;
  bar.hidden = true;
  document.body.classList.remove("rw-find-open");
  const view = H && H.view(); if (!view) return;
  const st = findKey.getState(view.state);
  const cur = st.index >= 0 ? st.matches[st.index] : null;
  const tr = view.state.tr.setMeta(findKey, { clear: true });
  if (cur) tr.setSelection(TextSelection.create(tr.doc, cur.from, cur.to));
  view.dispatch(tr);
  if (focusEditor) view.focus();
}
function search(near) {
  const view = H && H.view(); if (!view) return;
  if (near == null) { const st = findKey.getState(view.state); near = st.index >= 0 && st.matches[st.index] ? st.matches[st.index].from - 1 : view.state.selection.from - 1; }
  view.dispatch(view.state.tr.setMeta(findKey, { query: inFind.value, caseSensitive, wholeWord, near }).setMeta("addToHistory", false));
  reveal();
}
function step(dir) {
  const view = H && H.view(); if (!view) return;
  const st = findKey.getState(view.state);
  if (!st.matches.length) { search(); return; }
  view.dispatch(view.state.tr.setMeta(findKey, { index: st.index + dir }).setMeta("addToHistory", false));
  reveal();
}
// the current match into view (without taking the keyboard from the find bar)
function reveal() {
  const view = H.view(), st = findKey.getState(view.state);
  refreshCount();
  const m = st.index >= 0 ? st.matches[st.index] : null;
  if (!m) return;
  try {
    const dom = view.domAtPos(m.from);
    const node = dom.node.nodeType === 3 ? dom.node.parentElement : dom.node;
    if (node && node.scrollIntoView) node.scrollIntoView({ block: "center", inline: "nearest" });
  } catch (_) { }
}
function refreshCount() {
  const view = H && H.view(); if (!view || !countEl) return;
  const st = findKey.getState(view.state);
  const n = st.matches.length;
  countEl.textContent = !inFind.value ? "" : n ? (st.index + 1) + " / " + n : H.T("find_none");
  inFind.classList.toggle("rw-find-nothing", !!inFind.value && !n);
}
function replaceCurrent() {
  const view = H && H.view(); if (!view || view.editable === false) return;
  const st = findKey.getState(view.state);
  const m = st.index >= 0 ? st.matches[st.index] : null;
  if (!m) { step(1); return; }
  const tr = view.state.tr;
  if (inRepl.value) tr.insertText(inRepl.value, m.from, m.to); else tr.delete(m.from, m.to);
  view.dispatch(tr);   // the plugin searches again and stays near this place: the next match becomes current
  reveal();
}
function replaceAll() {
  const view = H && H.view(); if (!view || view.editable === false) return;
  const st = findKey.getState(view.state);
  if (!st.matches.length) return;
  const tr = view.state.tr;
  for (let k = st.matches.length - 1; k >= 0; k--) {
    const m = st.matches[k];
    if (inRepl.value) tr.insertText(inRepl.value, m.from, m.to); else tr.delete(m.from, m.to);
  }
  const n = st.matches.length;
  view.dispatch(tr);
  reveal();
  if (H.toast) H.toast(H.T("find_replaced").replace("{n}", n));
}

// for the tests
export const findTest = {
  open: (r) => openFind(r), close: () => closeFind(false),
  set(query, replacement, cs, ww) { caseSensitive = !!cs; wholeWord = !!ww; caseBtn.classList.toggle("on", caseSensitive); wordBtn.classList.toggle("on", wholeWord); inFind.value = query; if (replacement != null) inRepl.value = replacement; search(); },
  next: () => step(1), prev: () => step(-1), replace: () => replaceCurrent(), replaceAll: () => replaceAll(),
  state() { const v = H.view(), st = findKey.getState(v.state); return { n: st.matches.length, index: st.index, count: countEl ? countEl.textContent : "", open: findOpen(), matches: st.matches }; },
};
