// ESI (Editor Supporting Information) - tables as in Word (decision D25, Jenny 2026-11-15: "插入 column、插入 row、减去 row、减去 column，
// 以及表格的线，上下左右，加粗线等等").
// The table itself stays a plain Markdown (GFM) table, so any editor and any AI can read it. Its lines are kept in
// a hidden line right before it:
//   <!-- rw-table top=2 header=1 bottom=2 rows=0 left=0 right=0 cols=0 -->        (a three-line table)
// 0 = no line, 1 = thin, 2 = thick; top / header (under the first row) / bottom / rows (the other lines between
// rows) / left / right / cols (lines between columns); h3=1 or v2=0 set one line by number. Without that line a
// table has thin lines everywhere (Word's "table grid").
// Rows and columns are added and removed by rebuilding the table, so the first row always stays the header row
// that Markdown requires.
import { Plugin, PluginKey, TextSelection } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";
import { selectedRect, isInTable } from "@milkdown/kit/prose/tables";
import { $prose } from "@milkdown/kit/utils";
import { parseCaption } from "./captions.js";

const PREFIX = "<!-- rw-table";
export const DEFAULT = { top: 1, header: 1, bottom: 1, rows: 1, left: 1, right: 1, cols: 1 };
export const PRESETS = {
  grid: { top: 1, header: 1, bottom: 1, rows: 1, left: 1, right: 1, cols: 1 },
  three: { top: 2, header: 1, bottom: 2, rows: 0, left: 0, right: 0, cols: 0 },
  outside: { top: 1, header: 0, bottom: 1, rows: 0, left: 1, right: 1, cols: 0 },
  none: { top: 0, header: 0, bottom: 0, rows: 0, left: 0, right: 0, cols: 0 },
};
const KEYS = ["top", "header", "bottom", "rows", "left", "right", "cols"];

export function isSpecBlock(n) {
  return !!n && n.type.name === "paragraph" && n.childCount === 1 && n.firstChild.type.name === "html" &&
    String(n.firstChild.attrs.value || "").startsWith(PREFIX);
}
export function parseSpec(value) {
  const spec = { ...DEFAULT, h: {}, v: {} };
  const re = /\b([a-z]+|[hv]\d+)=(\d)/g;
  let m;
  while ((m = re.exec(String(value || "")))) {
    const k = m[1], w = Math.max(0, Math.min(2, Number(m[2])));
    if (KEYS.includes(k)) spec[k] = w;
    else if (/^h\d+$/.test(k)) spec.h[Number(k.slice(1))] = w;
    else if (/^v\d+$/.test(k)) spec.v[Number(k.slice(1))] = w;
  }
  return spec;
}
export function specValue(spec) {
  const parts = KEYS.map((k) => k + "=" + (spec[k] | 0));
  for (const i of Object.keys(spec.h || {}).sort((a, b) => a - b)) parts.push("h" + i + "=" + spec.h[i]);
  for (const j of Object.keys(spec.v || {}).sort((a, b) => a - b)) parts.push("v" + j + "=" + spec.v[j]);
  return PREFIX + " " + parts.join(" ") + " -->";
}
// weight of horizontal line i (0 = top, R = bottom) and vertical line j (0 = left, C = right)
export function weightH(spec, i, R) {
  if (spec.h && spec.h[i] != null) return spec.h[i];
  if (i === 0) return spec.top;
  if (i === R) return spec.bottom;
  if (i === 1) return spec.header;
  return spec.rows;
}
export function weightV(spec, j, C) {
  if (spec.v && spec.v[j] != null) return spec.v[j];
  if (j === 0) return spec.left;
  if (j === C) return spec.right;
  return spec.cols;
}
export function presetOf(spec) {
  const plain = !Object.keys(spec.h || {}).length && !Object.keys(spec.v || {}).length;
  if (!plain) return "";
  for (const name of Object.keys(PRESETS)) if (KEYS.every((k) => (spec[k] | 0) === PRESETS[name][k])) return name;
  return "";
}

// the spec of a table node: the hidden line right before it in the same parent
function specBefore(parent, index) {
  const prev = index > 0 ? parent.child(index - 1) : null;
  return isSpecBlock(prev) ? parseSpec(prev.firstChild.attrs.value) : { ...DEFAULT, h: {}, v: {} };
}

// ---------------- drawing the lines ----------------
const LINE = ["1px dashed #dde1e7", "1px solid #374151", "2px solid #111827"];
function cellStyle(t, b, l, r) {
  return "border-top:" + LINE[t] + ";border-bottom:" + LINE[b] + ";border-left:" + LINE[l] + ";border-right:" + LINE[r];
}
const borderKey = new PluginKey("rw-table-borders");
function buildDecorations(doc) {
  const decos = [];
  doc.descendants((node, pos, parent, index) => {
    if (node.type.name !== "table") return true;
    const spec = specBefore(parent, index);
    const R = node.childCount, C = node.firstChild ? node.firstChild.childCount : 0;
    let r = 0;
    node.forEach((row, rowOff) => {
      let c = 0;
      row.forEach((cell, cellOff) => {
        const p = pos + 1 + rowOff + 1 + cellOff;
        decos.push(Decoration.node(p, p + cell.nodeSize, {
          style: cellStyle(weightH(spec, r, R), weightH(spec, r + 1, R), weightV(spec, c, C), weightV(spec, c + 1, C)),
        }));
        c++;
      });
      r++;
    });
    return false;
  });
  return DecorationSet.create(doc, decos);
}
// A spec line whose table is gone (deleted, or text put between them) is removed; the cursor never stays in one.
export const tableBorders = $prose(() => new Plugin({
  key: borderKey,
  state: {
    init: (_, state) => buildDecorations(state.doc),
    apply: (tr, old) => (tr.docChanged ? buildDecorations(tr.doc) : old),
  },
  props: {
    decorations: (state) => borderKey.getState(state),
    handleDOMEvents: {
      // Tab in the last cell adds a row and goes to its first cell, as in Word (before the editor's own Tab handling)
      keydown(view, e) {
        if (e.key !== "Tab" || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return false;
        if (!tabFromLastCell(view)) return false;
        e.preventDefault();
        return true;
      },
    },
  },
  appendTransaction(trs, oldState, newState) {
    if (!trs.some((t) => t.docChanged)) return null;
    const orphans = [];
    newState.doc.descendants((node, pos, parent, index) => {
      if (!isSpecBlock(node)) return node.isBlock && !node.isTextblock;
      const next = index + 1 < parent.childCount ? parent.child(index + 1) : null;
      if (!next || next.type.name !== "table") orphans.push({ pos, size: node.nodeSize });
      return false;
    });
    if (!orphans.length) return null;
    const tr = newState.tr;
    for (const o of orphans.reverse()) tr.delete(o.pos, o.pos + o.size);
    return tr.setMeta("addToHistory", false);
  },
}));

// ---------------- the table at the cursor ----------------
export function tableInfo(state) {
  if (!isInTable(state)) return null;
  let rect;
  try { rect = selectedRect(state); } catch (_) { return null; }
  const tablePos = rect.tableStart - 1, $t = state.doc.resolve(tablePos);
  const parent = $t.parent, index = $t.index(), table = rect.table;
  const prev = index > 0 ? parent.child(index - 1) : null;
  const hasSpec = isSpecBlock(prev);
  return {
    table, tablePos, parent, index, rect, R: table.childCount, C: table.firstChild.childCount,
    spec: hasSpec ? parseSpec(prev.firstChild.attrs.value) : { ...DEFAULT, h: {}, v: {} },
    specPos: hasSpec ? tablePos - prev.nodeSize : -1,
  };
}
function readRows(table) {
  const rows = [], align = [];
  table.forEach((row, _o, r) => {
    const cells = [];
    row.forEach((cell, _p, c) => { cells.push(cell.content); if (r === 0) align[c] = cell.attrs.alignment || "left"; });
    rows.push(cells);
  });
  return { rows, align };
}
function buildTable(schema, rows, align) {
  const T = schema.nodes;
  const out = rows.map((cells, r) => {
    const cellType = r === 0 ? T.table_header : T.table_cell, rowType = r === 0 ? T.table_header_row : T.table_row;
    return rowType.create(null, cells.map((content, c) => cellType.createAndFill({ alignment: align[c] || "left" }, content || null) ||
      cellType.createAndFill({ alignment: align[c] || "left" })));
  });
  return T.table.create(null, out);
}
function cellTextPos(table, tablePos, r, c) {
  let p = tablePos + 1;
  for (let i = 0; i < r; i++) p += table.child(i).nodeSize;
  p += 1;
  const row = table.child(r);
  for (let j = 0; j < c; j++) p += row.child(j).nodeSize;
  return p + 2;   // inside the cell and its paragraph
}
// replaces the table (and writes its spec), cursor to cell (r, c); one undo step
function replaceTable(view, info, rows, align, spec, r, c) {
  const schema = view.state.schema, table = buildTable(schema, rows, align);
  const tr = view.state.tr.replaceWith(info.tablePos, info.tablePos + info.table.nodeSize, table);
  writeSpec(tr, schema, info, spec);
  const tablePos = tr.mapping.map(info.tablePos, 1);
  const at = Math.max(0, Math.min(r, table.childCount - 1)), ac = Math.max(0, Math.min(c, table.firstChild.childCount - 1));
  const tp = tr.doc.nodeAt(tablePos) && tr.doc.nodeAt(tablePos).type.name === "table" ? tablePos : findTableNear(tr.doc, tablePos);
  if (tp != null) { try { tr.setSelection(TextSelection.create(tr.doc, cellTextPos(tr.doc.nodeAt(tp), tp, at, ac))); } catch (_) { } }
  view.dispatch(tr.scrollIntoView());
}
function findTableNear(doc, pos) {
  let found = null;
  doc.nodesBetween(Math.max(0, pos - 2), Math.min(doc.content.size, pos + 4), (n, p) => { if (found == null && n.type.name === "table") found = p; return found == null; });
  return found;
}
function writeSpec(tr, schema, info, spec) {
  if (!spec) return;
  const isDefault = presetOf(spec) === "grid";
  if (info.specPos >= 0) {
    const pos = tr.mapping.map(info.specPos), node = tr.doc.nodeAt(pos);
    if (!node || !isSpecBlock(node)) return;
    if (isDefault) tr.delete(pos, pos + node.nodeSize);
    else tr.setNodeMarkup(pos + 1, null, { ...node.firstChild.attrs, value: specValue(spec) });
  } else if (!isDefault) {
    const pos = tr.mapping.map(info.tablePos, -1);
    tr.insert(pos, schema.nodes.paragraph.create(null, schema.nodes.html.create({ value: specValue(spec) })));
  }
}
function shift(map, at, delta) {
  const out = {};
  for (const k of Object.keys(map || {})) { const i = Number(k); if (delta < 0 && i === at) continue; out[i >= at ? i + delta : i] = map[k]; }
  return out;
}

// ---------------- commands ----------------
// returns "" or the key of a message for the user
export function tabFromLastCell(view) {
  const info = tableInfo(view.state);
  if (!info || !view.state.selection.empty) return false;
  const { rect, R, C } = info;
  if (rect.bottom !== R || rect.right !== C) return false;
  const { rows, align } = readRows(info.table);
  const spec = { ...info.spec, h: { ...info.spec.h }, v: { ...info.spec.v } };
  rows.push(Array.from({ length: C }, () => null));
  spec.h = shift(spec.h, R + 1, 1);
  replaceTable(view, info, rows, align, spec, R, 0);
  return true;
}
export function tableCommand(view, cmd, arg) {
  const info = tableInfo(view.state);
  if (!info) return "table_none";
  const { rect, R, C } = info;
  const { rows, align } = readRows(info.table);
  const spec = { ...info.spec, h: { ...info.spec.h }, v: { ...info.spec.v } };
  const empty = () => null;
  switch (cmd) {
    case "rowAbove": case "rowBelow": {
      const at = cmd === "rowAbove" ? rect.top : rect.bottom;
      rows.splice(at, 0, Array.from({ length: C }, empty));
      spec.h = shift(spec.h, at + (cmd === "rowAbove" ? 0 : 1), 1);
      replaceTable(view, info, rows, align, spec, at, rect.left);
      return "";
    }
    case "colLeft": case "colRight": {
      const at = cmd === "colLeft" ? rect.left : rect.right;
      for (const row of rows) row.splice(at, 0, null);
      align.splice(at, 0, "left");
      spec.v = shift(spec.v, at + (cmd === "colLeft" ? 0 : 1), 1);
      replaceTable(view, info, rows, align, spec, rect.top, at);
      return "";
    }
    case "deleteRow": {
      const n = rect.bottom - rect.top;
      if (R - n < 2) return "table_min_rows";
      rows.splice(rect.top, n);
      for (let k = 0; k < n; k++) spec.h = shift(spec.h, rect.top + 1, -1);
      replaceTable(view, info, rows, align, spec, Math.min(rect.top, R - n - 1), rect.left);
      return "";
    }
    case "deleteCol": {
      const n = rect.right - rect.left;
      if (C - n < 1) return "table_min_cols";
      for (const row of rows) row.splice(rect.left, n);
      align.splice(rect.left, n);
      for (let k = 0; k < n; k++) spec.v = shift(spec.v, rect.left + 1, -1);
      replaceTable(view, info, rows, align, spec, rect.top, Math.min(rect.left, C - n - 1));
      return "";
    }
    case "deleteTable": {
      const tr = view.state.tr;
      let from = info.specPos >= 0 ? info.specPos : info.tablePos;
      let to = info.tablePos + info.table.nodeSize;
      const beforeIndex = info.index - (info.specPos >= 0 ? 2 : 1);
      const before = info.parent.maybeChild(beforeIndex), after = info.parent.maybeChild(info.index + 1);
      if (parseCaption(before)?.tableSeries) from -= before.nodeSize;
      else if (parseCaption(after)?.tableSeries && tableCaptionSide(info.parent, info.index + 1) === "below") to += after.nodeSize;
      tr.delete(from, to);
      const p = Math.min(from, tr.doc.content.size);
      try { tr.setSelection(TextSelection.near(tr.doc.resolve(p))); } catch (_) { }
      view.dispatch(tr.scrollIntoView());
      return "";
    }
    case "align": {
      for (let c = rect.left; c < rect.right; c++) align[c] = arg || "left";
      replaceTable(view, info, rows, align, null, rect.top, rect.left);
      return "";
    }
    case "borders": {
      applyBorders(spec, arg.kind, arg.pen || 1, rect, R, C);
      const tr = view.state.tr;
      writeSpec(tr, view.state.schema, info, spec);
      view.dispatch(tr);
      return "";
    }
  }
  return "";
}

// Word's border buttons on the selected cells (or the cell with the cursor); pressed again, the lines go away.
function applyBorders(spec, kind, pen, rect, R, C) {
  if (PRESETS[kind]) { Object.assign(spec, PRESETS[kind]); spec.h = {}; spec.v = {}; return; }
  const whole = rect.top === 0 && rect.bottom === R && rect.left === 0 && rect.right === C;
  const hs = [], vs = [];
  const insideH = () => { for (let i = rect.top + 1; i < rect.bottom; i++) hs.push(i); };
  const insideV = () => { for (let j = rect.left + 1; j < rect.right; j++) vs.push(j); };
  switch (kind) {
    case "top": hs.push(rect.top); break;
    case "bottom": hs.push(rect.bottom); break;
    case "left": vs.push(rect.left); break;
    case "right": vs.push(rect.right); break;
    case "insideH": insideH(); break;
    case "insideV": insideV(); break;
    case "inside": insideH(); insideV(); break;
    case "outsideSel": hs.push(rect.top, rect.bottom); vs.push(rect.left, rect.right); break;
    case "all": hs.push(rect.top, rect.bottom); vs.push(rect.left, rect.right); insideH(); insideV(); break;
    case "clear": hs.push(rect.top, rect.bottom); vs.push(rect.left, rect.right); insideH(); insideV(); pen = 0; break;
  }
  const toggleOff = pen > 0 && hs.every((i) => weightH(spec, i, R) === pen) && vs.every((j) => weightV(spec, j, C) === pen) && (hs.length + vs.length > 0);
  const w = toggleOff ? 0 : pen;
  const setH = (i) => {
    if (whole && i > 1 && i < R && (kind === "insideH" || kind === "inside" || kind === "all" || kind === "clear")) { spec.rows = w; delete spec.h[i]; return; }
    if (i === 0) spec.top = w; else if (i === R) spec.bottom = w; else if (i === 1) spec.header = w; else spec.h[i] = w;
  };
  const setV = (j) => {
    if (whole && j > 0 && j < C && (kind === "insideV" || kind === "inside" || kind === "all" || kind === "clear")) { spec.cols = w; delete spec.v[j]; return; }
    if (j === 0) spec.left = w; else if (j === C) spec.right = w; else spec.v[j] = w;
  };
  hs.forEach(setH);
  vs.forEach(setV);
}

// A new table of the chosen size (the first row is the header row).
export function insertTable(view, rows, cols) {
  const schema = view.state.schema, T = schema.nodes;
  const body = Array.from({ length: Math.max(2, rows) }, () => Array.from({ length: Math.max(1, cols) }, () => null));
  const table = buildTable(schema, body, []);
  const { $from } = view.state.selection;
  let tr = view.state.tr;
  // after the current block (an empty paragraph is replaced)
  const depth = $from.depth > 0 ? 1 : 0;
  const replaceEmpty = $from.depth === 1 && $from.parent.isTextblock && !$from.parent.content.size;
  let pos = replaceEmpty ? $from.before(1) : depth ? $from.after(1) : $from.pos;
  const end = replaceEmpty ? $from.after(1) : pos;
  const left = tr.doc.resolve(pos), right = tr.doc.resolve(end);
  const hasCaption = (node, index) => parseCaption(node)?.tableSeries && !tableCaptionSide(tr.doc, index);
  const caption = hasCaption(left.nodeBefore, left.index() - 1) || hasCaption(right.nodeAfter, right.index())
    ? null : T.paragraph.create(null, schema.text("Table X.", [schema.marks.strong.create()]));
  tr.replaceWith(pos, end, caption ? [caption, table] : table);
  if (caption) pos += caption.nodeSize;
  const after = pos + table.nodeSize;
  if (after >= tr.doc.content.size || !tr.doc.nodeAt(after)) tr.insert(after, T.paragraph.create());
  tr.setSelection(TextSelection.create(tr.doc, cellTextPos(tr.doc.nodeAt(pos), pos, 0, 0)));
  view.dispatch(tr.scrollIntoView());
}
export function tableCaptionSide(parent, index) {
  const next = parent.maybeChild(index + 1);
  if (next?.type.name === "table" || (isSpecBlock(next) && parent.maybeChild(index + 2)?.type.name === "table")) return "above";
  return parent.maybeChild(index - 1)?.type.name === "table" ? "below" : "";
}

