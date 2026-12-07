// ESI (Editor Supporting Information) - comments beside the text (decision D26; Jenny chose that Word comments come back and are shown
// next to the text they are about). A comment is a mark on the words (saved as <mark title="…">); its card sits in a
// column on the right of the page, level with the words. Cards can be answered or deleted, and new comments added
// (select words, then right-click → Add comment, or Ctrl+Alt+M). They go back to Word as Word comments on export.
import { Plugin, PluginKey, TextSelection } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";

export const commentKey = new PluginKey("rw-comments");
let H = null;          // host: { view(), T(key), userName(), toast(text) }
let box = null, pending = null, frame = 0, observer = null;

export function initComments(host) { H = host; }

const pad = (n) => String(n).padStart(2, "0");
export function stamp(d) { d = d || new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes()); }
export function commentLine(text, name, when) { return (name || "?") + " (" + (when || stamp()) + "): " + String(text || "").replace(/\s*\r?\n\s*/g, " ").trim(); }
// "Author (2026-11-16 10:30): text" → { author, date, text }; anything else → { text }
export function parseLine(line) {
  const m = /^(.+?) \((\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?)\):\s?([\s\S]*)$/.exec(line);
  return m ? { author: m[1], date: m[2], text: m[3] } : { author: "", date: "", text: line };
}

// The comments in the document: stretches of text with the same comment mark next to each other (other formatting
// or a paragraph break inside does not split one).
export function collectComments(doc) {
  const open = new Map(), out = [];
  doc.descendants((node, pos) => {
    if (!node.isText) return;
    for (const m of node.marks) {
      if (m.type.name !== "comment") continue;
      const { title, importId } = m.attrs;
      const key = JSON.stringify([title, importId]);
      const cur = open.get(key);
      // only node boundaries (a paragraph break, other formatting) between: the same comment goes on
      if (cur && (cur.to === pos || !doc.textBetween(cur.to, pos, "", ""))) cur.to = pos + node.nodeSize;
      else { const c = { title, importId, from: pos, to: pos + node.nodeSize }; open.set(key, c); out.push(c); }
    }
  });
  return out.sort((a, b) => a.from - b.from);
}

function setCommentTitle(view, c, title) {
  const type = view.state.schema.marks.comment;
  let tr = view.state.tr;
  view.state.doc.nodesBetween(c.from, c.to, (node, pos) => {
    if (!node.isText) return;
    const m = node.marks.find((x) => x.type === type && x.attrs.title === c.title && x.attrs.importId === c.importId);
    if (!m) return;
    const from = Math.max(pos, c.from), to = Math.min(pos + node.nodeSize, c.to);
    tr = tr.removeMark(from, to, m);
    if (title != null) tr = tr.addMark(from, to, type.create({ ...m.attrs, title }));
  });
  if (tr.docChanged) view.dispatch(tr.scrollIntoView());
}
export function deleteComment(view, c) { setCommentTitle(view, c, null); }
export function replyComment(view, c, text) { if (String(text || "").trim()) setCommentTitle(view, c, c.title + "\n" + commentLine(text, H.userName())); }
export function addComment(view, text, from, to) {
  const type = view.state.schema.marks.comment;
  if (!type || from >= to || !String(text || "").trim()) return false;
  view.dispatch(view.state.tr.addMark(from, to, type.create({ title: commentLine(text, H.userName()) })));
  return true;
}

// Ctrl+Alt+M / the menus: a new card next to the selected words
export function startComment(view) {
  const { from, to, empty } = view.state.selection;
  if (empty || !view.state.doc.textBetween(from, to, " ", " ").trim()) { H.toast(H.T("cmt_select_first")); return; }
  pending = { from, to };
  render(view, true);
}

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function editor(onSave, onCancel, saveLabel) {
  const wrap = el("div", "rw-cmt-edit");
  const ta = el("textarea", "rw-cmt-input"); ta.rows = 3; ta.placeholder = H.T("cmt_placeholder");
  const row = el("div", "rw-cmt-row");
  const cancel = el("button", "rw-cmt-btn", H.T("cancel")); cancel.type = "button";
  const save = el("button", "rw-cmt-btn rw-cmt-primary", saveLabel); save.type = "button";
  cancel.addEventListener("click", (e) => { e.stopPropagation(); onCancel(); });
  save.addEventListener("click", (e) => { e.stopPropagation(); onSave(ta.value); });
  ta.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); onSave(ta.value); }
    else if (e.key === "Escape") { e.preventDefault(); onCancel(); }
  });
  row.append(cancel, save);
  wrap.append(ta, row);
  setTimeout(() => ta.focus(), 0);
  return wrap;
}

function card(view, c, active) {
  const d = el("div", "rw-cmt-card" + (active ? " active" : ""));
  const lines = String(c.title || "").split("\n").filter((l) => l.trim());
  lines.forEach((line, k) => {
    const p = parseLine(line);
    const item = el("div", k ? "rw-cmt-item rw-cmt-reply" : "rw-cmt-item");
    if (p.author) {
      const head = el("div", "rw-cmt-head");
      head.append(el("span", "rw-cmt-author", p.author), el("span", "rw-cmt-date", p.date));
      item.appendChild(head);
    }
    item.appendChild(el("div", "rw-cmt-text", p.text));
    d.appendChild(item);
  });
  const acts = el("div", "rw-cmt-actions");
  const reply = el("button", "rw-cmt-link", H.T("cmt_reply")); reply.type = "button";
  const del = el("button", "rw-cmt-link", H.T("cmt_delete")); del.type = "button";
  acts.append(reply, del);
  d.appendChild(acts);
  reply.addEventListener("click", (e) => {
    e.stopPropagation();
    acts.replaceWith(editor((text) => { replyComment(view, c, text); view.focus(); }, () => render(view, true), H.T("cmt_reply")));
  });
  del.addEventListener("click", (e) => { e.stopPropagation(); deleteComment(view, c); view.focus(); });
  d.addEventListener("mousedown", (e) => { if (e.target.closest("button, textarea")) return; e.preventDefault(); });
  d.addEventListener("click", (e) => {
    if (e.target.closest("button, textarea")) return;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, c.from)).scrollIntoView());
    view.focus();
  });
  return d;
}

function render(view, now) {
  if (!now) { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => render(view, true)); return; }
  if (!view || !view.dom || !view.dom.isConnected) return;
  const list = collectComments(view.state.doc);
  const show = list.length > 0 || !!pending;
  document.body.classList.toggle("rw-has-comments", show);
  const host = view.dom.parentElement;
  if (!show) { if (box) box.replaceChildren(); return; }
  if (!box || box.parentElement !== host) {
    box = el("div", "rw-comments");
    host.classList.add("rw-comments-host");
    host.appendChild(box);
    if (!observer && window.ResizeObserver) { observer = new ResizeObserver(() => render(view)); observer.observe(view.dom); }
  }
  // the editor may be busy with its own text input; keep a card that is being written
  if (box.querySelector(".rw-cmt-input:focus")) return;
  const hostTop = host.getBoundingClientRect().top;
  const head = view.state.selection.head;
  const cards = [];
  for (const c of list) cards.push({ node: card(view, c, head >= c.from && head <= c.to), at: c.from });
  if (pending) {
    const p = pending;
    const d = el("div", "rw-cmt-card active rw-cmt-new");
    d.appendChild(editor((text) => { pending = null; addComment(view, text, p.from, p.to); view.focus(); render(view); }, () => { pending = null; render(view); view.focus(); }, H.T("cmt_add")));
    cards.push({ node: d, at: p.from });
  }
  cards.sort((a, b) => a.at - b.at);
  box.replaceChildren(...cards.map((x) => x.node));
  let bottom = 0;
  for (const x of cards) {
    let top = 0;
    try { top = view.coordsAtPos(Math.min(x.at, view.state.doc.content.size)).top - hostTop; } catch (_) { top = bottom; }
    top = Math.max(top - 4, bottom);
    x.node.style.top = top + "px";
    bottom = top + x.node.offsetHeight + 8;
  }
}

export const commentsPlugin = $prose(() => new Plugin({
  key: commentKey,
  props: {
    // the comment whose card is active is marked more strongly in the text
    decorations(state) {
      const head = state.selection.head;
      const c = collectComments(state.doc).find((x) => head >= x.from && head <= x.to);
      return c ? DecorationSet.create(state.doc, [Decoration.inline(c.from, c.to, { class: "rw-comment-active" })]) : null;
    },
  },
  view: (view) => {
    render(view);
    const onResize = () => render(view);
    window.addEventListener("resize", onResize);
    return {
      update: (v, prev) => { if (v.state.doc !== prev.doc || v.state.selection !== prev.selection) render(v); },
      destroy: () => { window.removeEventListener("resize", onResize); if (box) { box.remove(); box = null; } document.body.classList.remove("rw-has-comments"); },
    };
  },
}));

export const commentTest = {
  list: () => collectComments(H.view().state.doc).map((c) => ({ title: c.title, from: c.from, to: c.to, text: H.view().state.doc.textBetween(c.from, c.to, " ", " ") })),
  add: (text, from, to) => addComment(H.view(), text, from, to),
  reply: (k, text) => replyComment(H.view(), collectComments(H.view().state.doc)[k], text),
  del: (k) => deleteComment(H.view(), collectComments(H.view().state.doc)[k]),
  start: () => startComment(H.view()),
  cards: () => Array.from(document.querySelectorAll(".rw-comments .rw-cmt-card")).map((d) => ({ text: d.textContent, top: parseFloat(d.style.top) || 0 })),
};
