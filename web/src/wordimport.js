// ESI (Editor Supporting Information) - bringing a Word file back into the document (decision D26; Jenny 2026-11-15: "还不能从 Word 导回，
// 这是一个亮点"). The program reads the .docx (tracked changes accepted, comments kept) into Markdown ("theirs") and
// sends it with the Markdown as it was exported ("base", saved at export time). Here the document as it is now
// ("mine") is merged with theirs, block by block, as version control does with three versions:
//   - a block only changed in Word comes in; a block only changed here stays;
//   - changed on both sides in different ways: this document's version stays and Word's version is put in a comment
//     on it, so nothing is lost and nothing is silently overwritten;
//   - figures are matched by their identity (the hidden id), never by text, and keep everything set here (size,
//     structures over them); captions are text like any other.
// The whole merge is one step: Ctrl+Z undoes it.
import { Fragment } from "@milkdown/kit/prose/model";
import { collectComments, commentLine } from "./comments.js";
import { parseSpec, weightH, weightV } from "./tables.js";

let H = null;   // host: { view(), generation(), parse(md) → doc, serialize(doc) → md, T(key), send(msg), flush(), toast(text, kind) }
export function initImport(host) { H = host; }

const OBJ = /^<!--\s*rw-object\s+id=([0-9a-f-]{36})\b([^>]*)-->$/i;
const REF = /^<!--\s*rw-figure-ref\s+id=([0-9a-f-]{36})\s*-->$/i;
const TABLE_SPEC = /^<!--\s*rw-table\b[^>]*-->$/i;
// a hidden line is a paragraph holding only an HTML comment (as the editor keeps them)
const htmlOf = (n) => {
  if (!n) return "";
  if (n.type.name === "html") return String(n.attrs.value || "").trim();
  if (n.type.name === "paragraph" && n.childCount === 1 && n.firstChild.type.name === "html") return String(n.firstChild.attrs.value || "").trim();
  return "";
};
const isImagePara = (n) => n && n.type.name === "paragraph" && n.childCount >= 1 && n.firstChild.type.name === "image";

function isNoteVersionNotice(node) {
  return node.type.name === "paragraph" && node.childCount === 1 && node.firstChild.isText &&
    node.firstChild.marks.some((mark) => mark.type.name === "comment" && mark.attrs.importId?.startsWith("note-content:"));
}

function canonical(nodes) {
  try {
    const comparison = nodes.map((node) => mapPictureTitles(node, (_, title) => wordPictureOrigin(title)));
    const doc = nodes[0].type.schema.topNodeType.create(null, comparison);
    return H.serialize(doc).trim();
  }
  catch (_) { return nodes.map((n) => n.textContent).join("\n"); }
}

// The blocks of a document: figure units (hidden id line + picture) keyed by their id, a table with its border line,
// everything else one top-level node each. Structures laid over a figure are kept aside with it.
export function blocksOf(doc) {
  const units = [], attached = new Map();
  const kids = [];
  doc.forEach((n) => kids.push(n));
  for (let i = 0; i < kids.length; i++) {
    const n = kids[i], h = htmlOf(n);
    let m = OBJ.exec(h);
    if (m) {
      const nodes = [n];
      if (isImagePara(kids[i + 1])) { nodes.push(kids[i + 1]); i++; }
      const over = /\bover=([0-9a-f-]{36})/i.exec(m[2] || "");
      if (over) {
        const prev = units[units.length - 1], prev2 = units[units.length - 2];
        const afterCaption = !!(prev && prev.kind === "text" && prev2 && prev2.fig === over[1]);
        if (!attached.has(over[1])) attached.set(over[1], []);
        attached.get(over[1]).push({ nodes, afterCaption });
        continue;
      }
      units.push({ key: "fig:" + m[1], fig: m[1], nodes, kind: "fig" });
      continue;
    }
    m = REF.exec(h);
    if (m) { units.push({ key: "fig:" + m[1], fig: m[1], nodes: null, referenceBlock: n, kind: "fig" }); continue; }
    if (n.type.name === "table" || (TABLE_SPEC.test(h) && kids[i + 1] && kids[i + 1].type.name === "table")) {
      const nodes = n.type.name === "table" ? [n] : [n, kids[++i]];
      units.push({ key: tableKey(nodes), nodes, kind: "table" });
      continue;
    }
    const key = /^(bullet_list|ordered_list)$/.test(n.type.name) ? canonical([n]).replace(/\n[ \t]*\n/g, "\n") : canonical([n]);
    // Retain local spacing and standalone note-version notices without treating them as changes to a reference paragraph.
    const blank = n.type.name === "paragraph" && (n.childCount === 0 || /^<br\s*\/?>$/i.test(key) || isNoteVersionNotice(n));
    units.push({ key, nodes: [n], kind: n.isTextblock ? "text" : "other", blank });
  }
  return { units, attached };
}

// A table compares by its text and the lines actually drawn (however the hidden line writes them), and a left-aligned
// column is the same as one without alignment.
function tableKey(nodes) {
  const table = nodes[nodes.length - 1];
  const spec = parseSpec(nodes.length > 1 ? htmlOf(nodes[0]) : "");
  const R = table.childCount, C = R ? table.firstChild.childCount : 0;
  const lines = [];
  for (let i = 0; i <= R; i++) lines.push(weightH(spec, i, R));
  lines.push("|");
  for (let j = 0; j <= C; j++) lines.push(weightV(spec, j, C));
  const md = canonical([table]).split("\n").map((l) => (/^\|?(\s*:?-+:?\s*\|)+\s*:?-*:?\s*$/.test(l) ? l.replace(/:?-+:?/g, (c) => (c.startsWith(":") && c.endsWith(":") && c.length > 1 ? "c" : c.endsWith(":") ? "r" : "-")) : l.replace(/\s+\|/g, " |").replace(/\|\s+/g, "| "))).join("\n");
  return "table:" + lines.join("") + "\n" + md;
}

// ---------------- three-way merge of block lists (as diff3 does for lines) ----------------
function lcs(a, b) {
  const n = a.length, m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const pairs = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { pairs.push([i, j]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  return pairs;
}
function hunks(o, s, side) {
  const out = [];
  let io = 0, is = 0;
  for (const [i, j] of [...lcs(o, s), [o.length, s.length]]) {
    if (i > io || j > is) out.push({ side, oStart: io, oEnd: i, sStart: is, sEnd: j });
    io = i + 1; is = j + 1;
  }
  return out;
}
export function diff3(o, a, b) {
  return mergeRegions(o.length, hunks(o, a, "a"), hunks(o, b, "b"));
}
function mergeRegions(originalLength, localHunks, wordHunks) {
  const all = [...localHunks, ...wordHunks].sort((x, y) => x.oStart - y.oStart || x.oEnd - y.oEnd);
  const regions = [];
  let io = 0, ia = 0, ib = 0;
  const stable = (end) => {
    if (end <= io) return;
    const L = end - io;
    regions.push({ stable: true, o: [io, end], a: [ia, ia + L], b: [ib, ib + L] });
    ia += L; ib += L; io = end;
  };
  for (let k = 0; k < all.length;) {
    const first = all[k];
    let rStart = first.oStart, rEnd = first.oEnd;
    const group = [first]; k++;
    while (k < all.length) {
      const h = all[k];
      // changes overlap; two insertions at the same place count as one region
      if (!(h.oStart < rEnd || (h.oStart === rEnd && h.oStart === h.oEnd && rStart === rEnd))) break;
      rEnd = Math.max(rEnd, h.oEnd); group.push(h); k++;
    }
    stable(rStart);
    const range = (side, at) => {
      const hs = group.filter((h) => h.side === side);
      if (!hs.length) return null;
      return [hs[0].sStart - (hs[0].oStart - rStart), hs[hs.length - 1].sEnd + (rEnd - hs[hs.length - 1].oEnd)];
    };
    const ar = range("a"), br = range("b");
    const aR = ar || [ia, ia + (rEnd - rStart)], bR = br || [ib, ib + (rEnd - rStart)];
    regions.push({ stable: false, o: [rStart, rEnd], a: aR, b: bR, aChanged: !!ar, bChanged: !!br });
    io = rEnd; ia = aR[1]; ib = bR[1];
  }
  stable(originalLength);
  return regions;
}

// Word does not tell "left" from "no alignment" in a table column: where a table from Word replaces one here with
// the same number of columns, such a column keeps this document's setting.
function alignedLike(theirsUnits, mineUnits) {
  const mineTables = mineUnits.filter((u) => u.kind === "table");
  let k = 0;
  return theirsUnits.map((u) => {
    if (u.kind !== "table" || !u.nodes) return u;
    const m = mineTables[k++];
    if (!m) return u;
    const tt = u.nodes[u.nodes.length - 1], mt = m.nodes[m.nodes.length - 1];
    const C = tt.firstChild ? tt.firstChild.childCount : 0;
    if (!mt.firstChild || mt.firstChild.childCount !== C) return u;
    const loose = (a) => a == null || a === "left";
    const mineAlign = Array.from({ length: C }, (_, c) => mt.firstChild.child(c).attrs.alignment);
    const rows = [];
    tt.forEach((row) => {
      const cells = [];
      row.forEach((cell, _o, c) => {
        const a = cell.attrs.alignment;
        cells.push(loose(a) && loose(mineAlign[c]) && a !== mineAlign[c] ? cell.type.create({ ...cell.attrs, alignment: mineAlign[c] }, cell.content, cell.marks) : cell);
      });
      rows.push(row.type.create(row.attrs, cells, row.marks));
    });
    const table = tt.type.create(tt.attrs, rows, tt.marks);
    return { ...u, nodes: [...u.nodes.slice(0, -1), table] };
  });
}

// ---------------- the merge ----------------
function plain(units) {
  return units.map((u) => (u.nodes ? u.nodes.map((n) => n.textContent).join(" ") : "[" + H.T("imp_figure") + "]")).join(" / ").replace(/\s+/g, " ").trim().slice(0, 1500);
}

function sameUnitKeys(a, b) { return a.length === b.length && a.every((unit, i) => unit.key === b[i].key); }

const wordPictureTitle = /^(?<identity>(?<origin>esi-word-picture-[a-f0-9]{64})(?:-drawing-(?<drawing>[a-f0-9]{64})(?<fallback>-fallback)?)?)(?<history>(?:-base-[a-f0-9]{32}-[0-9]+_[0-9]+(?:\.[0-9]+_[0-9]+)*)*)(?<positions>(?:-at-[a-f0-9]{32}-[0-9]+_[0-9]+(?:_[0-9]+)?)*)(?<contents>(?:-content-[a-f0-9]{32}-[a-f0-9]{64})*)$/;
export function wordPictureIdentity(title) { return wordPictureTitle.exec(title || "")?.groups.identity || ""; }
export function wordPictureOrigin(title) { return wordPictureTitle.exec(title || "")?.groups.origin || ""; }

function importedPictureKey(node, drawing = false) {
  if (!node || node.type.name !== "image") return "";
  const { title, src } = node.attrs;
  // Identical files used in different places keep distinct source-occurrence titles.
  const parts = wordPictureTitle.exec(title || "")?.groups;
  const origin = drawing ? parts?.drawing && "esi-word-picture-" + parts.drawing : parts?.origin;
  return origin ? JSON.stringify([origin, src]) : "";
}

function standalonePictureKey(unit) {
  const node = unit.nodes?.[0];
  return isImagePara(node) && node.childCount === 1 ? importedPictureKey(node.firstChild) : "";
}

function movablePictureParagraph(unit) {
  const node = unit.nodes?.[0];
  if (!isImagePara(node) || unit.nodes.length !== 1) return false;
  let pictures = 0;
  node.forEach((child) => { if (child.type.name === "image") pictures++; });
  return pictures === 1;
}

function unmatchedWordPictures(local, incoming, matched, incomingOrigins, promotions) {
  return incoming.filter((unit) => {
    const key = standalonePictureKey(unit);
    if (!key) return true;
    const node = unit.nodes[0].firstChild;
    const drawingKey = importedPictureKey(node, true);
    const fallback = wordPictureTitle.exec(node.attrs.title)?.groups.fallback;
    const candidates = local.get(key)?.filter((picture) => !picture.used) || [];
    let existing = candidates.find((picture) => picture.key === key);
    if (!existing && drawingKey && !incomingOrigins.has(drawingKey)) {
      const aliases = local.get(drawingKey)?.filter((picture) =>
        !picture.used && (picture.key === drawingKey || picture.fallback || fallback)) || [];
      if (aliases.length === 1) {
        existing = aliases[0];
        if (!fallback || existing.fallback || existing.key === drawingKey)
          promotions.set(existing.key, wordPictureIdentity(node.attrs.title));
      }
    }
    if (!existing && !drawingKey && candidates.length === 1 && !incomingOrigins.has(candidates[0].key)) {
      existing = candidates[0];
    }
    if (!existing) return true;
    existing.used = true;
    matched.set(unit, existing);
    return false;
  });
}

function rewriteNodes(node, update) {
  if (node.isLeaf) return update(node);
  const children = [];
  let changed = false;
  node.forEach((child) => {
    const mapped = rewriteNodes(child, update);
    if (child !== mapped) changed = true;
    if (mapped) children.push(mapped);
  });
  return update(changed ? node.copy(Fragment.fromArray(children)) : node);
}

function mapPictureTitles(node, titleFor) {
  return rewriteNodes(node, (image) => {
    if (!importedPictureKey(image)) return image;
    const title = titleFor(image, image.attrs.title);
    return title && title !== image.attrs.title ? image.type.create({ ...image.attrs, title }, image.content, image.marks) : image;
  });
}

function pictureDigest(src) {
  return /(?:^|\/)FROM-WORD\/([a-f0-9]{64})(?:-copy-[1-9]\d*)?\.[a-z0-9]+$/i.exec(src || "")?.[1]?.toLowerCase() || "";
}

export function normalizeImagePath(src) {
  let path = String(src || "").trim();
  try { path = decodeURI(path); } catch { }
  path = path.replace(/\\/g, "/");
  const query = path.indexOf("?");
  if (query >= 0) path = path.slice(0, query);
  return path.startsWith("./") ? path.slice(2) : path;
}

function pictureContents(title) {
  const suffix = wordPictureTitle.exec(title || "")?.groups.contents || "";
  return new Map([...suffix.matchAll(/-content-([a-f0-9]{32})-([a-f0-9]{64})/g)].map(([, id, digest]) => [id, digest]));
}

function pictureAlias(node, aliases) {
  const origin = wordPictureOrigin(node.attrs.title);
  return origin && aliases && Object.hasOwn(aliases, origin) ? aliases[origin] : null;
}

function pictureOrigin(node, aliases) {
  return pictureAlias(node, aliases)?.origin || wordPictureOrigin(node.attrs.title);
}

function picturesByOrigin(doc, aliases) {
  const pictures = new Map();
  doc?.descendants((node) => {
    const origin = node.type.name === "image" && pictureOrigin(node, aliases);
    if (!origin) return;
    if (!pictures.has(origin)) pictures.set(origin, []);
    pictures.get(origin).push(node);
  });
  return pictures;
}

async function readPictureDigests(mine, word, aliases) {
  const incoming = picturesByOrigin(word, aliases);
  const paths = new Set();
  for (const [origin, pictures] of picturesByOrigin(mine, aliases)) {
    if (incoming.get(origin)?.some((picture) => pictureDigest(picture.attrs.src)))
      for (const picture of pictures) paths.add(picture.attrs.src);
  }
  const digests = new Map();
  await Promise.all([...paths].map(async (path) => {
    try {
      const url = new URL(path, document.baseURI);
      if (url.origin !== "https://rw-doc.example") return;
      url.search = "?rw-check-picture=1";
      const response = await fetch(url, { cache: "no-store", redirect: "error" });
      if (!response.ok) return;
      const digest = await crypto.subtle.digest("SHA-256", await response.arrayBuffer());
      digests.set(path, Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join(""));
    } catch {
      // Missing or locked files cannot prove that the local version is unchanged.
    }
  }));
  return digests;
}

function protectedPictureBlock(block, plans, aliases) {
  if (block.type.name !== "paragraph" || !block.childCount) return false;
  for (let i = 0; i < block.childCount; i++) {
    const child = block.child(i);
    if (child.type.name !== "image" || !plans.get(pictureOrigin(child, aliases))?.ambiguousOccurrence)
      return false;
  }
  return true;
}

function trimPictureSpacing(content, leading, trailing) {
  const start = leading && content.firstChild?.isText ? /^\s*/.exec(content.firstChild.text)[0].length : 0;
  const end = trailing && content.lastChild?.isText ? /\s*$/.exec(content.lastChild.text)[0].length : 0;
  return start || end ? content.cut(start, Math.max(start, content.size - end)) : content;
}

// Keep the original picture blocks in the export coordinate space, including during text-only edits
// on both sides of an ignored picture. Use the other blocks to align these anchors in Word.
function retainOriginalPictureBlocks(base, word, plans, originalPictures, incomingPictures, wordOccurrence, aliases) {
  if (!base || ![...plans.values()].some((plan) => plan.ambiguousOccurrence)) return word;
  const separate = (doc, groupedPictures, pictureAliases) => {
    const body = [], pictures = [];
    for (const unit of blocksOf(doc).units) {
      if (unit.blank) continue;
      const block = unit.nodes?.length === 1 && unit.nodes[0];
      if (block && protectedPictureBlock(block, plans, pictureAliases)) {
        const image = block.firstChild;
        const origin = pictureOrigin(image, pictureAliases);
        const occurrence = pictureAliases ? wordOccurrence(image, groupedPictures.get(origin).indexOf(image)) :
          groupedPictures.get(origin).indexOf(image) + 1;
        pictures.push({ gap: body.length, block, origin, occurrence });
      } else body.push(unit);
    }
    return { body, pictures };
  };
  const original = separate(base, originalPictures), incoming = separate(word, incomingPictures, aliases);
  const occurrenceKey = ({ origin, occurrence }) => origin + "/" + occurrence;
  const incomingOrder = new Map(incoming.pictures.map((picture, index) => [occurrenceKey(picture), index]));
  const edits = hunks(original.body.map((unit) => unit.key), incoming.body.map((unit) => unit.key), "b");
  const gapInWord = ({ gap, origin, occurrence }) => {
    let offset = 0;
    for (const { oStart, oEnd, sStart, sEnd } of edits) {
      if (gap < oStart) break;
      if (gap <= oEnd) {
        const insertion = oStart === oEnd;
        // A retained picture marks the boundary within a rewrite even if the paragraph counts changed.
        if (insertion || (gap > oStart && gap < oEnd && !plans.get(origin).conflictId)) {
          const sameGap = incoming.pictures.filter((picture) => picture.origin === origin && picture.occurrence === occurrence &&
            (insertion ? picture.gap >= sStart && picture.gap <= sEnd : picture.gap > sStart && picture.gap < sEnd));
          if (sameGap.length === 1) return sameGap[0].gap;
        }
        return insertion ? sStart : sStart + Math.floor((gap - oStart) * (sEnd - sStart) / (oEnd - oStart));
      }
      offset = sEnd - oEnd;
    }
    return gap + offset;
  };
  const before = new Map(), atEnd = [];
  const insertAtGap = (block, gap) => {
    const unit = incoming.body[gap];
    const next = unit?.nodes?.[0] ?? unit?.referenceBlock;
    if (!next) atEnd.push(block);
    else {
      if (!before.has(next)) before.set(next, []);
      before.get(next).push(block);
    }
  };
  const drawingsByGap = new Map();
  const drawingsAt = (gap) => {
    if (!drawingsByGap.has(gap)) drawingsByGap.set(gap, []);
    return drawingsByGap.get(gap);
  };
  let previousGap = 0;
  for (const picture of original.pictures) {
    previousGap = Math.max(previousGap, gapInWord(picture));
    const index = incomingOrder.get(occurrenceKey(picture));
    // A deleted group's synthetic anchors keep the diff aligned but cannot place a recovered drawing.
    const order = plans.get(picture.origin).presentLocally && incoming.pictures[index]?.gap === previousGap ? index : undefined;
    drawingsAt(previousGap).push({ block: picture.block, order });
  }
  for (const [order, { block, gap }] of incoming.pictures.entries()) {
    const changedPictures = [];
    block.forEach((image) => {
      if (plans.get(pictureOrigin(image, aliases))?.recovered?.has(image)) changedPictures.push(image);
    });
    if (!changedPictures.length) continue;
    const drawings = drawingsAt(gap);
    const next = drawings.findIndex((drawing) => drawing.order > order);
    drawings.splice(next < 0 ? drawings.length : next, 0, { block: block.copy(Fragment.fromArray(changedPictures)), order });
  }
  for (const [gap, drawings] of drawingsByGap) {
    for (const { block } of drawings) insertAtGap(block, gap);
  }
  const output = [];
  word.forEach((block) => {
    if (!protectedPictureBlock(block, plans, aliases)) output.push(...(before.get(block) || []), block);
  });
  return word.copy(Fragment.fromArray(output.concat(atEnd)));
}

// Use each unique drawing's location for the block diff and compare its image bytes separately.
function preparePictureContents(mine, base, word, exportId, baseHashes, localDigests, aliases, baseSourceHashes) {
  const plans = new Map();
  if (!exportId) return { plans, base, word };
  const originals = picturesByOrigin(base), local = picturesByOrigin(mine, aliases);
  const incoming = picturesByOrigin(word, aliases);
  const aliasedOrigins = new Set(Object.values(aliases || {}).map((alias) => alias.origin));
  const wordOccurrence = (picture, index) => pictureAlias(picture, aliases)?.occurrence ??
    (aliasedOrigins.has(wordPictureOrigin(picture.attrs.title)) ? 1 : index + 1);
  const exportedDigest = (src) => {
    const path = normalizeImagePath(src);
    return baseHashes && Object.hasOwn(baseHashes, path) ? baseHashes[path] : pictureDigest(src);
  };
  if (base) for (const groups of [originals, local]) for (const [origin, pictures] of groups) {
    if (pictures.length > 1) plans.set(origin, { ambiguousOccurrence: true, presentLocally: local.has(origin) });
  }
  for (const [origin, incomingPictures] of incoming) {
    const originalPictures = originals.get(origin) || [];
    const localPictures = local.get(origin) || [];
    if (plans.get(origin)?.ambiguousOccurrence) {
      const different = new Map();
      const recovered = new Set();
      for (const [index, picture] of incomingPictures.entries()) {
        const src = picture.attrs.src, digest = pictureDigest(src);
        const occurrence = wordOccurrence(picture, index);
        if (!digest || digest === exportedDigest(originalPictures[occurrence - 1]?.attrs.src)) continue;
        if (localPictures.length && localPictures.every((local) =>
          pictureContents(local.attrs.title).get(exportId) === digest ||
          (localDigests ? localDigests.get(local.attrs.src) : pictureDigest(local.attrs.src)) === digest)) continue;
        different.set(digest, src);
        if (!localPictures.length) recovered.add(picture);
      }
      if (different.size) plans.set(origin, {
        ...plans.get(origin),
        conflictId: "picture-content:" + exportId + ":" + origin + ":" + [...different.keys()].sort().join("."),
        wordFile: [...different.values()].join(", "),
        recovered,
      });
      continue;
    }
    if (incomingPictures.length !== 1) continue;
    const incomingSrc = incomingPictures[0].attrs.src, incomingDigest = pictureDigest(incomingSrc);
    if (!incomingDigest) continue;
    const current = base && localPictures[0];
    if (!current) {
      plans.set(origin, { digest: incomingDigest });
      continue;
    }
    const currentSrc = current.attrs.src;
    const originalSrc = originalPictures[0]?.attrs.src;
    const originalDigest = exportedDigest(originalSrc);
    const currentDigest = localDigests ? localDigests.get(currentSrc) : pictureDigest(currentSrc);
    const accepted = pictureContents(current.attrs.title).get(exportId);
    if (originalDigest ? incomingDigest === originalDigest : incomingSrc === originalSrc) {
      if (currentSrc !== originalSrc || incomingSrc !== originalSrc)
        plans.set(origin, { compareSrc: currentSrc });
      continue;
    }
    if ((!localDigests && currentSrc === incomingSrc) || currentDigest === incomingDigest) {
      const agreesOnUpdate = accepted ? accepted !== incomingDigest :
        originalSrc != null && (originalSrc !== currentSrc || (originalDigest && originalDigest !== incomingDigest));
      if (agreesOnUpdate || currentSrc !== incomingSrc || (originalSrc != null && originalSrc !== currentSrc)) {
        plans.set(origin, { compareSrc: currentSrc, digest: agreesOnUpdate ? incomingDigest : "", agreesOnUpdate });
      }
      continue;
    }
    // An older import may only have the content-addressed path as its record of the last Word image.
    const previousDigest = accepted || (originalSrc == null ? pictureDigest(currentSrc) : originalDigest);
    const sourcePath = normalizeImagePath(originalSrc);
    const localBaseline = !accepted && baseSourceHashes && Object.hasOwn(baseSourceHashes, sourcePath)
      ? baseSourceHashes[sourcePath] : previousDigest;
    const useWord = incomingDigest !== previousDigest &&
      (localBaseline ? currentDigest === localBaseline : !localDigests && currentSrc === originalSrc);
    const conflict = incomingDigest !== previousDigest && !useWord;
    plans.set(origin, {
      compareSrc: currentSrc,
      src: useWord ? incomingSrc : currentSrc,
      digest: useWord ? incomingDigest : "",
      conflictId: conflict ? "picture-content:" + exportId + ":" + origin + ":" + incomingDigest : "",
      unknownVersion: localDigests && (!currentDigest || !previousDigest),
      wordFile: incomingSrc,
    });
  }
  const compareSources = (doc, fromWord = false) => {
    if (!doc || !plans.size) return doc;
    const pictureAliases = fromWord ? aliases : undefined;
    const blocks = [];
    doc.forEach((block) => {
      if (protectedPictureBlock(block, plans, pictureAliases)) {
        blocks.push(block);
        return;
      }
      let compared = rewriteNodes(block, (node) => {
        if (node.type.name !== "image") return node;
        const plan = plans.get(pictureOrigin(node, pictureAliases));
        if (plan?.ambiguousOccurrence) {
          if (fromWord && plan.recovered?.has(node)) blocks.push(doc.type.schema.nodes.paragraph.create(null, node));
          return null;
        }
        return plan?.compareSrc != null && node.attrs.src !== plan.compareSrc
          ? node.type.create({ ...node.attrs, src: plan.compareSrc }, node.content, node.marks) : node;
      });
      if (compared !== block && block.type.name === "paragraph") {
        const removedPicture = (node) => node?.type.name === "image" && plans.get(pictureOrigin(node, pictureAliases))?.ambiguousOccurrence;
        compared = compared.copy(trimPictureSpacing(compared.content, removedPicture(block.firstChild), removedPicture(block.lastChild)));
      }
      if (compared && !(block.type.name === "paragraph" && block.childCount && !compared.childCount))
        blocks.push(compared);
    });
    return doc.copy(Fragment.fromArray(blocks));
  };
  const comparableBase = compareSources(base);
  return { plans, base: comparableBase,
    word: retainOriginalPictureBlocks(comparableBase, compareSources(word, true), plans, originals, incoming, wordOccurrence, aliases) };
}

// Compare the text independently of any ambiguous pictures whose layout the local draft owns.
function compareLocalInlinePictures(unit, plans, aliases) {
  const paragraph = unit.nodes?.[0];
  if (unit.nodes?.length !== 1 || paragraph.type.name !== "paragraph") return;
  const pictures = [], children = [];
  let offset = 0;
  paragraph.forEach((child) => {
    if (child.type.name === "image" && plans.get(pictureOrigin(child, aliases))?.ambiguousOccurrence) {
      pictures.push({ child, offset });
    } else {
      children.push(child);
      offset += child.nodeSize;
    }
  });
  if (!pictures.length || !children.length) return;
  const content = Fragment.fromArray(children);
  unit.inlinePictures = { pictures, content };
  const comparison = trimPictureSpacing(content, pictures[0].offset === 0, pictures[pictures.length - 1].offset === offset);
  unit.key = canonical([paragraph.copy(comparison)]);
}

function restoreLocalInlinePictures(word, local) {
  if (!local?.inlinePictures) return word;
  const paragraph = word.nodes?.[0];
  if (word.nodes?.length !== 1 || paragraph.type.name !== "paragraph") return null;
  const { pictures, content } = local.inlinePictures, incoming = paragraph.content;
  const localText = content.textBetween(0, content.size, "", "\ufffc");
  const wordText = incoming.textBetween(0, incoming.size, "", "\ufffc");
  const addLeadingSpace = incoming.size && /^\s/.test(content.textBetween(0, 1)) && !/^\s/.test(incoming.textBetween(0, 1));
  const addTrailingSpace = incoming.size && /\s$/.test(content.textBetween(content.size - 1, content.size)) &&
    !/\s$/.test(incoming.textBetween(incoming.size - 1, incoming.size));
  const space = Fragment.from(paragraph.type.schema.text(" "));
  let restored = Fragment.empty, cursor = 0;
  for (const [index, { child, offset }] of pictures.entries()) {
    let next = offset;
    if (offset === content.size) next = incoming.size;
    else if (offset !== 0 && localText !== wordText) {
      // Both sides must support the same boundary before we apply edits around an interior image.
      const before = /\S+\s*$/.exec(localText.slice(0, offset))?.[0];
      const after = /^\s*\S+/.exec(localText.slice(offset))?.[0];
      if (!before || !after) return null;
      const context = before + after, original = offset - before.length;
      const position = wordText.indexOf(context);
      if (position < 0 || position !== wordText.lastIndexOf(context) ||
          original !== localText.indexOf(context) || original !== localText.lastIndexOf(context)) return null;
      next = position + before.length;
    }
    if (next < cursor || next > incoming.size) return null;
    restored = restored.append(incoming.cut(cursor, next));
    if (addTrailingSpace && offset === content.size && pictures[index - 1]?.offset !== offset) restored = restored.append(space);
    restored = restored.append(Fragment.from(child));
    if (addLeadingSpace && offset === 0 && pictures[index + 1]?.offset !== offset) restored = restored.append(space);
    cursor = next;
  }
  return { ...word, nodes: [paragraph.copy(restored.append(incoming.cut(cursor)))] };
}

const wordNoteLabel = /^(?<primary>esi-word-(?<kind>footnote|endnote)-(?<digest>[a-f0-9]{64})-(?<number>[1-9][0-9]*))(?:-ref-(?<reference>[a-f0-9]{64}))?(?:-site-(?<site>[a-f0-9]{64}))?(?:-slot-(?<slot>[a-f0-9]{64}))?(?:-accepted-(?<accepted>[a-f0-9]{32}))?$/;
export function parseWordNoteLabel(label) { return wordNoteLabel.exec(label || "")?.groups; }
const noteLabelOf = (node) => node.type.name === "footnote_reference" || node.type.name === "footnote_definition" ? node.attrs.label : "";

function noteSites(doc, labels) {
  const runs = [], references = new Map();
  doc.descendants((node, _position, parent) => {
    if (node.type.name === "footnote_definition") return false;
    if (!node.isTextblock) return;
    const text = node.textContent;
    if (!node.childCount && node.type.name === "paragraph") return false;
    const key = JSON.stringify([node.type.name, parent?.type.name, text]);
    if (runs[runs.length - 1]?.key !== key) runs.push({ key, paragraphs: [] });
    const run = runs.length - 1;
    const paragraphs = runs[run].paragraphs, position = paragraphs.length;
    paragraphs.push(node);
    node.descendants((child) => {
      if (child.type.name !== "footnote_reference") return;
      const label = child.attrs.label, site = labels.get(label)?.site;
      if (!site) return;
      if (!references.has(site)) references.set(site, []);
      references.get(site).push({ label, run, position });
    });
    return false;
  });
  return { runs, references };
}

function formatWithoutNoteReferences(paragraph) {
  const children = [];
  paragraph.forEach((child) => {
    if (child.type.name !== "footnote_reference") children.push(child.mark(child.marks.filter((mark) => mark.type.name !== "comment")));
  });
  return canonical([paragraph.copy(Fragment.fromArray(children))]);
}

function alignNoteLabels(docs) {
  const labels = new Map(), preferred = new Map(), byReference = new Map();
  for (const doc of docs) doc.descendants((node) => {
    const label = noteLabelOf(node);
    if (!label || labels.has(label)) return;
    const parts = parseWordNoteLabel(label);
    if (!parts) return;
    labels.set(label, parts);
    const { primary, kind, number, reference, slot } = parts;
    const earlier = labels.get(preferred.get(primary));
    if (!earlier || (reference && !earlier.reference) || (Boolean(reference) === Boolean(earlier.reference) && slot && !earlier.slot))
      preferred.set(primary, label);
    if (reference) {
      const compatible = "esi-word-" + kind + "-" + reference + "-" + number;
      if (!byReference.has(compatible)) byReference.set(compatible, new Set());
      byReference.get(compatible).add(primary);
    }
  });
  const replacements = new Map(), shifted = new Map(), formattedRuns = new Map();
  for (const [label, { primary, reference }] of labels) {
    const candidates = reference ? null : byReference.get(primary);
    const origin = candidates?.size === 1 ? candidates.values().next().value : primary;
    const target = preferred.get(origin);
    if (target !== label) replacements.set(label, target);
  }
  if ([...labels.values()].some((parts) => parts.site)) {
    const local = noteSites(docs[0], labels), word = noteSites(docs[2], labels);
    let localLineage, wordLineage, originalRuns;
    const equivalents = new Map();
    const sharedRun = (here, there) => {
      if (local.runs[here.run].paragraphs.length < 2 && word.runs[there.run].paragraphs.length < 2) return null;
      if (!localLineage) {
        originalRuns = noteSites(docs[1], labels).runs;
        const original = originalRuns.map((run) => run.key);
        const lineage = (source) => new Map(lcs(original, source.runs.map((run) => run.key))
          .map(([baseIndex, sideIndex]) => [sideIndex, baseIndex]));
        localLineage = lineage(local);
        wordLineage = lineage(word);
      }
      const baseIndex = localLineage.get(here.run);
      if (baseIndex == null || baseIndex !== wordLineage.get(there.run)) return null;
      const original = originalRuns[baseIndex];
      if (original.paragraphs.length > 1) formattedRuns.set(baseIndex, [here.run, there.run]);
      return original;
    };
    const resolvedLabel = (reference) => replacements.get(reference.label) || reference.label;
    const byLabel = (references) => {
      const found = new Map();
      for (const reference of references) {
        const label = resolvedLabel(reference);
        found.set(label, found.has(label) ? null : reference);
      }
      return found;
    };
    for (const [site, current] of local.references) {
      const incoming = word.references.get(site);
      if (!incoming?.length) continue;
      const wordByLabel = byLabel(incoming);
      // Separate notes may share a compatibility fingerprint and still have exact independent labels.
      for (const [label, here] of byLabel(current)) {
        const there = wordByLabel.get(label);
        const original = here && there && sharedRun(here, there);
        if (original) shifted.set(label, original.paragraphs);
      }
      if (current.length !== 1 || incoming.length !== 1) continue;
      const here = current[0], there = incoming[0], original = sharedRun(here, there);
      if (!original) continue;
      const localLabel = replacements.get(here.label) || here.label;
      const wordLabel = replacements.get(there.label) || there.label;
      if (localLabel === wordLabel) continue;
      const localParagraphs = local.runs[here.run].paragraphs, wordParagraphs = word.runs[there.run].paragraphs;
      // Only duplicates in the same original stretch of text can explain the change of occurrence.
      const growth = wordParagraphs.length - localParagraphs.length, distance = there.position - here.position;
      if (!growth || growth * distance < 0 || Math.abs(distance) > Math.abs(growth)) continue;
      // Distinct formatting can identify separate original paragraphs even when their text is identical.
      const localFormat = formatWithoutNoteReferences(localParagraphs[here.position]);
      const wordFormat = formatWithoutNoteReferences(wordParagraphs[there.position]);
      if (localFormat !== wordFormat) {
        const originalFormats = original.paragraphs.map(formatWithoutNoteReferences);
        if (originalFormats.filter((key) => key === localFormat).length === 1 &&
            originalFormats.filter((key) => key === wordFormat).length === 1) continue;
      }
      const localOrigin = labels.get(localLabel), wordOrigin = labels.get(wordLabel);
      if (localOrigin.reference && wordOrigin.reference) continue;
      const slot = wordOrigin.slot || localOrigin.slot;
      const canonical = localOrigin.reference
        ? localOrigin.primary + "-ref-" + wordOrigin.digest + "-site-" + site + (slot ? "-slot-" + slot : "") +
          (localOrigin.accepted ? "-accepted-" + localOrigin.accepted : "") : wordLabel;
      equivalents.set(localLabel, canonical);
      equivalents.set(wordLabel, canonical);
      shifted.set(canonical, original.paragraphs);
    }
    for (const label of labels.keys()) {
      const canonical = equivalents.get(replacements.get(label) || label);
      if (canonical) replacements.set(label, canonical);
    }
  }
  if (!replacements.size) return { docs, shifted, formattedRuns };
  const aligned = docs.map((doc) => rewriteNodes(doc, (node) => {
    const label = replacements.get(noteLabelOf(node));
    return label ? node.type.create({ ...node.attrs, label }, node.content, node.marks) : node;
  }));
  return { docs: aligned, shifted, formattedRuns };
}

function noteVersions(doc) {
  const definitions = new Map(), paragraphs = new Map(), slots = new Map(), locations = new Map();
  const counts = new Map();
  const unique = (map, key, value) => map.set(key, map.has(key) ? null : value);
  doc.descendants((node) => {
    if (node.type.name === "footnote_definition") {
      unique(definitions, node.attrs.label, node);
      return false;
    }
    if (!node.isTextblock) return;
    const paragraph = JSON.stringify([node.type.name, node.textContent]);
    unique(paragraphs, paragraph, node);
    const occurrence = counts.get(paragraph) || 0;
    counts.set(paragraph, occurrence + 1);
    node.forEach((child, offset) => {
      if (child.type.name !== "footnote_reference") return;
      const label = child.attrs.label;
      const parts = parseWordNoteLabel(label);
      if (!parts?.site) return;
      const location = JSON.stringify([paragraph, occurrence, node.textBetween(0, offset).length, parts.kind]);
      const entry = { label, parts, paragraph, location };
      if (parts.slot) unique(slots, parts.slot, entry);
      unique(locations, location, entry);
    });
    return false;
  });
  return { definitions, paragraphs, slots, locations };
}

// A content fingerprint for three-way comparison, independent of the reference label.
function noteContentFingerprint(content) {
  const text = new TextEncoder().encode(JSON.stringify(content.toJSON()));
  let value = 0x6c62272e07bb014262b821756295c58dn;
  for (const byte of text) value = BigInt.asUintN(128, (value ^ BigInt(byte)) * 0x1000000000000000000013bn);
  return value.toString(16).padStart(32, "0");
}

function prepareNoteVersions(mine, base, word) {
  const conflicts = new Map(), accepted = new Map();
  if (!base) return { word, conflicts, accepted };
  const theirs = noteVersions(word);
  if (!theirs.slots.size) return { word, conflicts, accepted };
  const local = noteVersions(mine), original = noteVersions(base);
  const replacements = new Map();
  const recordConflict = (label, there, identity) => {
    const body = canonical([there]).replace(/^\[\^[^\]]+\]:\s*/, "");
    conflicts.set(label, { body, importId: "note-content:" + identity });
  };
  for (const [label, there] of theirs.definitions) {
    const parts = parseWordNoteLabel(label);
    if (!there || !parts?.reference || !parts.slot || original.definitions.has(label)) continue;
    const here = local.definitions.get(label);
    if (here === null) continue;
    const digest = noteContentFingerprint(there.content);
    if (!here || here.content.eq(there.content)) {
      if (digest !== parts.accepted) accepted.set(label, { before: there.content, content: there.content, digest });
      continue;
    }
    // The strong Word ID identifies the same note. Keep its paragraph out of the
    // generic insertion conflict and compare its new definition separately.
    replacements.set(label, { label, content: here.content });
    if (digest === parts.accepted) continue;
    if (parts.accepted && parts.accepted === noteContentFingerprint(here.content)) {
      accepted.set(label, { before: here.content, content: there.content, digest });
    } else recordConflict(label, there, parts.primary + ":" + digest);
  }
  for (const incoming of theirs.slots.values()) {
    if (!incoming) continue;
    let current = local.slots.get(incoming.parts.slot);
    // Older Markdown only carries the body-dependent site. Require a unique reference in
    // the same unchanged paragraph on all three sides before associating it with a newer version.
    if (current === undefined && !incoming.parts.reference && theirs.locations.get(incoming.location) === incoming &&
        original.paragraphs.get(incoming.paragraph) &&
        local.paragraphs.get(incoming.paragraph) && theirs.paragraphs.get(incoming.paragraph)) {
      const legacy = local.locations.get(incoming.location);
      if (legacy && !legacy.parts.slot && !legacy.parts.reference) current = legacy;
    }
    if (!current || current.label === incoming.label || (current.parts.reference && incoming.parts.reference)) continue;
    const here = local.definitions.get(current.label), there = theirs.definitions.get(incoming.label);
    if (!here || !there) continue;
    // A new note with no original definition might come from another review copy.
    // Keep the existing reference and definition, and expose the incoming text for resolution.
    const newNote = !original.definitions.get(current.label);
    const uncertain = newNote && !here.content.eq(there.content);
    const dropReference = newNote && current.location !== incoming.location;
    replacements.set(incoming.label, { label: current.label, content: uncertain ? here.content : there.content, dropReference });
    if (uncertain) recordConflict(current.label, there, current.parts.primary + ":" + incoming.parts.primary);
  }
  if (replacements.size) word = rewriteNodes(word, (node) => {
    const replacement = replacements.get(noteLabelOf(node));
    if (!replacement) return node;
    if (node.type.name === "footnote_reference" && replacement.dropReference) return null;
    const content = node.type.name === "footnote_definition" ? replacement.content : node.content;
    return node.type.create({ ...node.attrs, label: replacement.label }, content, node.marks);
  });
  return { word, conflicts, accepted, compared: replacements.size > 0 };
}

function linkNoteAnchor(anchors, original, local, word, originalKey) {
  if (!original || !local || !word || anchors.has(original) || anchors.has(local) || anchors.has(word)) return;
  const anchor = { originalKey };
  anchors.set(original, anchor);
  anchors.set(local, anchor);
  anchors.set(word, anchor);
}

function formattedNoteScopes(docs, units, formattedRuns) {
  if (!formattedRuns?.size) return [];
  const runs = docs.map((doc) => noteSites(doc, new Map()).runs);
  const byNode = units.map((list) => new Map(list.filter((unit) => unit.nodes?.length === 1)
    .map((unit) => [unit.nodes[0], unit])));
  const blocks = (side, index) => runs[side][index].paragraphs.map((paragraph) =>
    ({ unit: byNode[side].get(paragraph), format: formatWithoutNoteReferences(paragraph) }));
  const scopes = [];
  for (const [baseIndex, [localIndex, wordIndex]] of formattedRuns) {
    const original = blocks(0, baseIndex);
    if (new Set(original.map((block) => block.format)).size > 1) {
      scopes.push({ original, local: blocks(1, localIndex), word: blocks(2, wordIndex) });
    }
  }
  return scopes;
}

function anchorFormattedNoteRuns(scopes, anchors) {
  for (const { original, local, word } of scopes) {
    const formats = original.map((block) => block.format);
    const keys = (blocks) => blocks.map((block) => anchors.get(block.unit) || block.format);
    const originalKeys = keys(original);
    const matching = (blocks) => new Map(lcs(originalKeys, keys(blocks)).map(([a, b]) => [a, blocks[b].unit]));
    const localMatches = matching(local), wordMatches = matching(word);
    // Keep a distinct original format at the same alignment point before and after importing notes.
    for (const [i, format] of formats.entries()) {
      if (formats.indexOf(format) !== formats.lastIndexOf(format)) continue;
      const originalUnit = original[i].unit;
      linkNoteAnchor(anchors, originalUnit, localMatches.get(i), wordMatches.get(i), originalUnit?.key);
    }
  }
}

function referenceParagraphAtOrigin(original, reference, otherReference, scope, side) {
  if (!scope || !reference) return reference;
  const blocks = scope[side], other = scope[side === "local" ? "word" : "local"];
  const originalFormat = scope.original.find((block) => block.unit === original).format;
  const referenceFormat = blocks.find((block) => block.unit === reference)?.format;
  if (!referenceFormat || referenceFormat === originalFormat) return reference;
  // A separately identifiable original paragraph can still be present after its note has moved.
  if (scope.original.filter((block) => block.format === referenceFormat).length !== 1 ||
      scope.original.filter((block) => block.format === originalFormat).length !== 1) return reference;
  const alternatives = blocks.filter((block) => block.format === originalFormat && block.unit);
  if (!alternatives.length) return reference;
  if (alternatives.length === 1) return alternatives[0].unit;
  const counterpart = other.findIndex((block) => block.unit === otherReference && block.format === originalFormat);
  const pair = counterpart < 0 ? null : lcs(blocks.map((block) => block.format), other.map((block) => block.format))
    .find(([, index]) => index === counterpart);
  return pair ? blocks[pair[0]].unit : null;
}

function anchorRepeatedNoteParagraphs(base, mine, word, shifted, anchors, scopes, moves) {
  const referenceKeys = new Set(), references = new Map();
  const scopesByOrigin = new Map(scopes.flatMap((scope) => scope.original.map(({ unit }) => [unit, scope])));
  const byReference = (units) => {
    const found = new Map();
    for (const unit of units) {
      const node = unit.nodes?.[0];
      if (unit.nodes?.length !== 1 || !node.isTextblock) continue;
      node.forEach((child) => {
        if (child.type.name === "footnote_reference" && shifted.has(child.attrs.label)) {
          const label = child.attrs.label;
          found.set(label, found.has(label) ? null : unit);
        }
      });
    }
    return found;
  };
  const originalRefs = byReference(base), wordRefs = byReference(word);
  const matchingParagraph = (notes, indexed) => {
    const paragraph = indexed.get(notes[0].node.attrs.label);
    return paragraph && notes.every((note) => indexed.get(note.node.attrs.label) === paragraph) ? paragraph : null;
  };
  const linkWithoutOriginalReference = (originalUnit, localUnit, refs) => {
    const original = originalUnit.nodes?.[0], incoming = matchingParagraph(refs, wordRefs);
    if (!incoming || originalUnit.nodes?.length !== 1 || !original.isTextblock || refs[refs.length - 1].offset > original.content.size) return;
    let content = Fragment.empty, offset = 0;
    for (const note of refs) {
      content = content.append(original.content.cut(offset, note.offset)).append(Fragment.from(note.node));
      offset = note.offset;
    }
    const originalKey = canonical([original.copy(content.append(original.content.cut(offset)))]);
    linkNoteAnchor(anchors, originalUnit, localUnit, incoming, originalKey);
  };
  const project = (unit, retainReferences = true) => {
    const node = unit.nodes?.[0];
    if (unit.nodes?.length !== 1 || !node.isTextblock) return unit.key;
    const children = [], formatted = [], notes = [];
    let offset = 0;
    node.forEach((child) => {
      const plain = child.mark([]);
      if (!retainReferences && child.type.name === "footnote_reference" && shifted.has(child.attrs.label)) {
        notes.push({ offset, node: plain });
      } else {
        children.push(plain);
        formatted.push(child);
        offset += child.nodeSize;
      }
    });
    const key = canonical([node.copy(Fragment.fromArray(children))]);
    if (notes.length) {
      references.set(unit, { notes, format: canonical([node.copy(Fragment.fromArray(formatted))]) });
      referenceKeys.add(key);
    }
    return key;
  };
  const local = mine.map((unit) => project(unit, false));
  if (!referenceKeys.size) return;
  const originalByFormat = new Map();
  for (const unit of base) {
    if (!originalByFormat.has(unit.key)) originalByFormat.set(unit.key, []);
    originalByFormat.get(unit.key).push(unit);
  }
  const inOriginalRun = (unit, notes) => notes.every((note) => shifted.get(note.node.attrs.label).includes(unit.nodes?.[0]));
  for (const [unit, { notes, format }] of references) {
    for (const note of notes) {
      const label = note.node.attrs.label, source = originalRefs.get(label), wanted = wordRefs.get(label);
      const scope = scopesByOrigin.get(source);
      if (!scope || !wanted) continue;
      const oldLocal = referenceParagraphAtOrigin(source, unit, wanted, scope, "local");
      const oldWord = referenceParagraphAtOrigin(source, wanted, unit, scope, "word");
      if (oldLocal !== unit || oldWord !== wanted) moves.push({ label, source, local: unit, word: wanted });
    }
    const original = matchingParagraph(notes, originalRefs);
    if (original) {
      const scope = scopesByOrigin.get(original), incoming = matchingParagraph(notes, wordRefs);
      const localOrigin = referenceParagraphAtOrigin(original, unit, incoming, scope, "local");
      const wordOrigin = referenceParagraphAtOrigin(original, incoming, unit, scope, "word");
      linkNoteAnchor(anchors, original, localOrigin, wordOrigin, original.key);
    } else if (!notes.some((note) => originalRefs.has(note.node.attrs.label))) {
      const formats = (originalByFormat.get(format) || []).filter((candidate) => inOriginalRun(candidate, notes));
      if (formats.length === 1) linkWithoutOriginalReference(formats[0], unit, notes);
    }
  }
  const comparison = (unit, key) => anchors.get(unit) || (referenceKeys.has(key) ? key : unit.key);
  const originals = base.map((unit) => comparison(unit, project(unit)));
  // Align references by text while retaining the original formatting for the three-way comparison.
  for (const [baseIndex, localIndex] of lcs(originals, mine.map((unit, i) => comparison(unit, local[i])))) {
    const unit = mine[localIndex], notes = references.get(unit)?.notes;
    if (!notes || anchors.has(unit) || notes.some((note) => originalRefs.has(note.node.attrs.label))) continue;
    if (inOriginalRun(base[baseIndex], notes)) linkWithoutOriginalReference(base[baseIndex], unit, notes);
  }
}

function referencePlacement(unit, label) {
  let offset = 0, rank = 0, match;
  unit.nodes[0].forEach((child) => {
    if (child.type.name === "footnote_reference") {
      if (child.attrs.label === label) match = { node: child, offset, rank };
      rank++;
    } else {
      offset += child.nodeSize;
      rank = 0;
    }
  });
  return match;
}

function insertReference(paragraph, { node, offset, rank }) {
  let textOffset = 0, atRank = 0, at = paragraph.content.size;
  paragraph.forEach((child, pos) => {
    if (at < paragraph.content.size) return;
    if (child.type.name === "footnote_reference") {
      if (textOffset === offset && atRank === rank) at = pos;
      atRank++;
    } else {
      const end = textOffset + child.nodeSize;
      if (textOffset <= offset && offset < end) at = pos + offset - textOffset;
      textOffset = end;
      atRank = 0;
    }
  });
  return paragraph.copy(paragraph.content.cut(0, at).append(Fragment.from(node)).append(paragraph.content.cut(at)));
}

// Merge the text of the source and destination separately from the single reference that moves between them.
function prepareNoteMoves(moves, anchors, regions, base, exportId) {
  const stable = new Map(), removed = new Map(), placements = new Map();
  const conflicts = [];
  let fromWord = 0;
  if (!moves.length) return { placements, conflicts, fromWord };
  for (const { stable: unchanged, o, aU } of regions) {
    if (!unchanged) continue;
    for (const [i, unit] of aU.entries()) {
      const anchor = anchors.get(unit);
      if (anchor) stable.set(anchor, o[0] + i);
    }
  }
  // A neighbouring note can move independently, changing the rank without moving this reference.
  const same = (a, b) => a.slot === b.slot && a.offset === b.offset;
  for (const { label, source, local, word } of moves) {
    const slots = [source, local, word].map((unit) => anchors.get(unit));
    if (!slots.every((slot) => stable.has(slot))) continue;
    const [original, mine, theirs] = [source, local, word].map((unit, i) => ({ ...referencePlacement(unit, label), slot: slots[i] }));
    const conflict = !same(original, mine) && !same(original, theirs) && !same(mine, theirs);
    const incoming = !conflict && same(original, mine) && !same(mine, theirs);
    const selected = incoming ? theirs : mine;
    if (incoming) fromWord++;
    if (conflict) {
      const position = (p) => [stable.get(p.slot), p.offset].join("-");
      const identity = parseWordNoteLabel(label)?.primary || label;
      const importId = ["note-move", exportId, identity, position(original), position(mine), position(theirs)].join(":");
      conflicts.push({ slot: mine.slot, importId });
    }
    if (!placements.has(selected.slot)) placements.set(selected.slot, []);
    placements.get(selected.slot).push(selected);
    for (const unit of [source, local, word]) {
      if (!removed.has(unit)) removed.set(unit, new Set());
      removed.get(unit).add(label);
    }
  }
  const originals = new Set(base);
  for (const [unit, labels] of removed) {
    const paragraph = unit.nodes[0], children = [];
    paragraph.forEach((child) => { if (child.type.name !== "footnote_reference" || !labels.has(child.attrs.label)) children.push(child); });
    unit.nodes = [paragraph.copy(Fragment.fromArray(children))];
    unit.key = canonical(unit.nodes);
    if (originals.has(unit)) anchors.get(unit).originalKey = unit.key;
  }
  return { placements, conflicts, fromWord };
}

function pictureHistories(title) {
  const history = new Map();
  const suffix = wordPictureTitle.exec(title || "")?.groups.history || "";
  for (const [, id, ranges] of suffix.matchAll(/-base-([a-f0-9]{32})-([0-9]+_[0-9]+(?:\.[0-9]+_[0-9]+)*)/g))
    history.set(id, ranges.split(".").map((part) => part.split("_").map(Number)));
  return history;
}

function picturePositions(title) {
  const suffix = wordPictureTitle.exec(title || "")?.groups.positions || "";
  return new Map([...suffix.matchAll(/-at-([a-f0-9]{32})-([0-9]+_[0-9]+(?:_[0-9]+)?)/g)]
    .map(([, id, position]) => [id, position.split("_").map(Number)]));
}

function blockLocations(units, changes) {
  const pictures = new Map(), originals = [];
  let original = 0, index = 0;
  for (const change of changes) {
    while (original < change.oStart) originals[original++] = units[index++];
    const region = units.slice(change.sStart, change.sEnd);
    const inserted = new Set(region.filter((unit) => movablePictureParagraph(unit) && importedPictureKey(unit.nodes[0].firstChild)));
    const span = [change.oStart, change.oEnd];
    const pairedByOrder = region.length - inserted.size === change.oEnd - change.oStart;
    let gap = change.oStart;
    for (const [indexInRegion, unit] of region.entries()) {
      if (inserted.has(unit)) pictures.set(unit, [...(pairedByOrder ? [gap, gap] : span), change.sStart + indexInRegion]);
      else {
        if (pairedByOrder) originals[gap] = unit;
        gap++;
      }
    }
    original = change.oEnd;
    index = change.sEnd;
  }
  while (index < units.length) originals[original++] = units[index++];
  return { pictures, originals };
}

function positionsApart(a, b) { return a && b && (a[1] < b[0] || b[1] < a[0]); }
function samePosition(a, b) { return a && b && a[0] === b[0] && a[1] === b[1]; }
function withinPosition(a, b) { return a && b && a[0] >= b[0] && a[1] <= b[1]; }

function placeMovedPictures(out, notes, wordUnits, moves, matchedUnits, regionStarts) {
  // A stationary Word neighbor may have been emitted by a different merge region.
  const stationary = wordUnits.filter((unit) => !moves.has(unit));
  const inOutput = new Set(out);
  const exact = stationary.map((unit) => inOutput.has(unit) ? unit : matchedUnits.get(unit));
  const exactLocals = new Set(exact.filter((unit) => inOutput.has(unit)));
  const pairs = lcs(out.map((unit) => exactLocals.has(unit) ? unit : unit.key),
    stationary.map((unit, i) => exactLocals.has(exact[i]) ? exact[i] : unit.key));
  const anchors = new Map(pairs.map(([localIndex, wordIndex]) => [stationary[wordIndex], localIndex]));
  const insertions = new Map();
  const afterLast = pairs.length ? pairs[pairs.length - 1][0] + 1 : null;
  let boundary = null;
  for (let i = wordUnits.length - 1; i >= 0; i--) {
    const word = wordUnits[i];
    if (anchors.has(word)) boundary = anchors.get(word);
    const move = moves.get(word);
    if (!move) continue;
    const start = regionStarts[move.region], end = regionStarts[move.region + 1];
    const position = Math.min(end, boundary ?? Math.max(start, afterLast ?? start));
    if (!insertions.has(position)) insertions.set(position, []);
    insertions.get(position).push(move.unit);
  }
  const ordered = [], before = [], after = [];
  for (let i = 0; i <= out.length; i++) {
    before.push(ordered.length);
    if (insertions.has(i)) ordered.push(...insertions.get(i).reverse());
    after.push(ordered.length);
    if (i < out.length) ordered.push(out[i]);
  }
  for (const note of notes) note.index = (note.own ? before : after)[note.index];
  return ordered;
}

function pictureWithHistory(title, exportId, additions) {
  if (!additions?.length) return title;
  const history = pictureHistories(title);
  const ranges = [...(history.get(exportId) || []), ...additions].sort((a, b) => a[0] - b[0]);
  const compact = [];
  for (const [start, end] of ranges) {
    const last = compact[compact.length - 1];
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else compact.push([start, end]);
  }
  history.set(exportId, compact);
  const parts = wordPictureTitle.exec(title).groups;
  return parts.identity + [...history].sort(([a], [b]) => a.localeCompare(b))
    .map(([id, ranges]) => "-base-" + id + "-" + ranges.map((range) => range.join("_")).join(".")).join("") +
    parts.positions + parts.contents;
}

export function mergeDocs(mineDoc, baseDoc, theirsDoc, exportId = "", reusedConflictIds = [], basePictureHashes, localPictureDigests, pictureAliases, basePictureSourceHashes) {
  const unalignedMine = mineDoc;
  const validExport = /^[a-f0-9]{32}$/.test(exportId);
  const pictureContent = preparePictureContents(mineDoc, baseDoc, theirsDoc,
    validExport ? exportId : "", basePictureHashes, localPictureDigests, pictureAliases, basePictureSourceHashes);
  baseDoc = pictureContent.base;
  theirsDoc = pictureContent.word;
  let alignedNotes;
  if (baseDoc) {
    alignedNotes = alignNoteLabels([mineDoc, baseDoc, theirsDoc]);
    [mineDoc, baseDoc, theirsDoc] = alignedNotes.docs;
  }
  const noteContent = prepareNoteVersions(mineDoc, baseDoc, theirsDoc);
  theirsDoc = noteContent.word;
  const mine = blocksOf(mineDoc), theirs = blocksOf(theirsDoc), base = baseDoc ? blocksOf(baseDoc) : null;
  if (base && reusedConflictIds.length) {
    // An already imported copy belongs to the current draft, including if it was moved.
    const localFigures = new Set(mine.units.map((unit) => unit.fig));
    for (const overlays of mine.attached.values()) for (const overlay of overlays)
      localFigures.add(OBJ.exec(htmlOf(overlay.nodes[0]))?.[1]);
    const present = new Set(reusedConflictIds.filter((id) => localFigures.has(id)));
    theirs.units = theirs.units.filter((unit) => !present.has(unit.fig));
    base.units = base.units.filter((unit) => !present.has(unit.fig));
  }
  const figs = new Map();
  for (const src of [base, mine]) if (src) for (const u of src.units) if (u.fig && u.nodes) figs.set(u.fig, u);
  const out = [], notes = [], definitions = new Map();
  let ordered = out;
  const pictureUpdates = new Map(), previousPictureHistories = new Map(), picturePromotions = new Map();
  const previousPicturePositions = new Map(), picturePositionUpdates = new Map();
  if (base) mineDoc.descendants((node) => {
    const key = importedPictureKey(node);
    if (!key) return;
    const positions = picturePositions(node.attrs.title);
    if (positions.size) previousPicturePositions.set(key, positions);
    const history = pictureHistories(node.attrs.title);
    if (!history.size) return;
    if (!previousPictureHistories.has(key)) previousPictureHistories.set(key, []);
    previousPictureHistories.get(key).push(...history);
  });
  const addPictureHistory = (key, positions) => {
    if (!key || !validExport || !positions.length) return;
    if (!pictureUpdates.has(key)) pictureUpdates.set(key, []);
    for (const pos of positions) pictureUpdates.get(key).push([pos, pos + 1]);
  };
  const withPictureMetadata = (node) => mapPictureTitles(node, (image, title) => {
    const key = importedPictureKey(image);
    for (const [id, ranges] of previousPictureHistories.get(key) || [])
      title = pictureWithHistory(title, id, ranges);
    title = pictureWithHistory(title, exportId, pictureUpdates.get(key));
    const parts = wordPictureTitle.exec(title).groups;
    const positions = new Map([...(previousPicturePositions.get(key) || []), ...picturePositions(title)]);
    if (picturePositionUpdates.has(key)) positions.set(exportId, picturePositionUpdates.get(key));
    return (picturePromotions.get(key) || parts.identity) + parts.history + [...positions].sort(([a], [b]) => a.localeCompare(b))
      .map(([id, range]) => "-at-" + id + "-" + range.join("_")).join("") + parts.contents;
  });
  const stats = { fromWord: 0, conflicts: 0, kept: 0, missing: 0, changed: mineDoc !== unalignedMine };
  const take = (units, note) => {
    let first = true;
    for (const u of units) {
      let unit = u;
      if (u.fig && !u.nodes) { unit = figs.get(u.fig); if (!unit) { stats.missing++; continue; } }
      const node = unit.nodes[0];
      if (node && node.type.name === "footnote_definition") {
        const label = node.attrs.label;
        const earlier = definitions.get(label);
        if (earlier) {
          if (!earlier.node.eq(node)) {
            notes.push({ index: earlier.index, text: H.T("imp_conflict") + plain([unit]) });
            stats.conflicts++; stats.changed = true;
          }
          continue;
        }
        definitions.set(label, { node, index: out.length });
      }
      if (note && first && unit.kind !== "fig" && unit.kind !== "blank") { notes.push({ index: out.length, text: note }); first = false; note = null; }
      out.push(unit);
    }
    if (note) notes.push({ index: out.length, text: note, own: true });
  };
  // empty lines: kept with the block before them (this document's), left out of the comparison
  const strip = (src, drop) => {
    if (!src) return src;
    const kept = [];
    let lead = [];
    for (const u of src.units) {
      if (u.blank) {
        if (drop) continue;
        if (kept.length) (kept[kept.length - 1].blanks || (kept[kept.length - 1].blanks = [])).push(u); else lead.push(u);
        continue;
      }
      kept.push(u);
    }
    return { units: kept, attached: src.attached, lead };
  };
  Object.assign(mine, strip(mine));
  if (base) Object.assign(base, strip(base, true));
  Object.assign(theirs, strip(theirs, true));
  if ([...pictureContent.plans.values()].some((plan) => plan.ambiguousOccurrence)) {
    for (const unit of mine.units) compareLocalInlinePictures(unit, pictureContent.plans, pictureAliases);
  }
  const noteAnchors = new Map(), noteMoves = [];
  const keepInlinePictures = (word, local) => {
    const replacement = restoreLocalInlinePictures(word, local);
    if (replacement && replacement !== word && noteAnchors.has(word)) noteAnchors.set(replacement, noteAnchors.get(word));
    return replacement;
  };
  const formatted = alignedNotes?.formattedRuns.size
    ? formattedNoteScopes([baseDoc, mineDoc, theirsDoc], [base.units, mine.units, theirs.units], alignedNotes.formattedRuns) : [];
  if (alignedNotes?.shifted.size) {
    anchorRepeatedNoteParagraphs(base.units, mine.units, theirs.units, alignedNotes.shifted, noteAnchors, formatted, noteMoves);
  }
  anchorFormattedNoteRuns(formatted, noteAnchors);
  const trailing = (units) => {
    const b = units.length ? units[units.length - 1].blanks : null;
    if (b && b.length) out.push({ key: "", nodes: [].concat(...b.map((x) => x.nodes)), kind: "blank" });
  };
  for (const u of mine.lead || []) out.push(u);
  if (!base) {
    // no saved export to compare with: Word's version replaces the text (the program asked first)
    take(theirs.units);
    stats.fromWord = theirs.units.length;
    stats.changed = true;
  } else {
    const comparisonKey = (unit) => noteAnchors.get(unit) || unit.key;
    const O = base.units.map(comparisonKey), A = mine.units.map(comparisonKey), B = theirs.units.map(comparisonKey);
    const localHunks = hunks(O, A, "a"), wordHunks = hunks(O, B, "b");
    const localContext = blockLocations(mine.units, localHunks), wordContext = blockLocations(theirs.units, wordHunks);
    const localLocations = localContext.pictures, wordLocations = wordContext.pictures;
    const exportedLocations = new Map();
    for (const [index, unit] of base.units.entries()) {
      const key = standalonePictureKey(unit);
      if (key) exportedLocations.set(key, exportedLocations.has(key) ? null : [index, index + 1, index]);
    }
    const lastWordLocation = (key) => previousPicturePositions.get(key)?.get(exportId) || exportedLocations.get(key);
    const regions = mergeRegions(O.length, localHunks, wordHunks).map((r) => {
      const aU = mine.units.slice(r.a[0], r.a[1]), bU = theirs.units.slice(r.b[0], r.b[1]);
      const same = sameUnitKeys(aU, bU);
      return { ...r, aU, bU, same };
    });
    const notePlan = prepareNoteMoves(noteMoves, noteAnchors, regions, base.units, validExport ? exportId : "");
    stats.fromWord += notePlan.fromWord;
    if (notePlan.fromWord) stats.changed = true;
    const localPictures = new Map();
    const incomingOrigins = new Set(theirs.units.map(standalonePictureKey));
    const rememberPicture = (unit, node) => {
      const key = importedPictureKey(node);
      if (!key || pictureContent.plans.get(pictureOrigin(node, pictureAliases))?.ambiguousOccurrence) return;
      const fallback = wordPictureTitle.exec(node.attrs.title).groups.fallback;
      const picture = { key, unit, fallback, history: pictureHistories(node.attrs.title).get(exportId) || [], used: false };
      for (const id of new Set([key, importedPictureKey(node, true)])) {
        if (!id) continue;
        if (!localPictures.has(id)) localPictures.set(id, []);
        localPictures.get(id).push(picture);
      }
    };
    for (const r of regions) {
      if (!r.aChanged || r.same) continue;
      for (const unit of r.aU) {
        for (const node of unit.nodes || []) {
          rememberPicture(unit, node);
          node.descendants((child) => rememberPicture(unit, child));
        }
      }
    }
    const recordWordPositions = (units) => {
      if (!validExport) return;
      for (const unit of units) {
        const key = standalonePictureKey(unit), location = wordLocations.get(unit);
        if (key && location) picturePositionUpdates.set(key, location);
      }
    };
    const recordWordReplacement = (range, newUnits, matchedKeys) => {
      const originalsKept = new Set(lcs(O.slice(range.o[0], range.o[1]), range.bU.map((unit) => unit.key))
        .map((pair) => range.o[0] + pair[0]));
      const removed = [];
      for (let i = range.o[0]; i < range.o[1]; i++) if (!originalsKept.has(i)) removed.push(i);
      for (const unit of newUnits) addPictureHistory(standalonePictureKey(unit), removed);
      for (const key of matchedKeys) addPictureHistory(key, removed);
      recordWordPositions(newUnits);
    };
    const movedFrom = new Map(), movedTo = new Map(), matchedUnits = new Map();
    // Resolve moves before emitting either the old or the new location.
    for (const r of regions) {
      if (!r.bChanged) continue;
      if (r.same) {
        for (const [i, unit] of r.bU.entries()) {
          const key = standalonePictureKey(unit), next = wordLocations.get(unit);
          if (key) matchedUnits.set(unit, r.aU[i]);
          if (positionsApart(lastWordLocation(key), next)) {
            picturePositionUpdates.set(key, next);
            stats.changed = true;
          }
        }
        continue;
      }
      const matched = new Map();
      r.word = unmatchedWordPictures(localPictures, r.bU, matched, incomingOrigins, picturePromotions);
      r.matched = matched;
      if (matched.size && r.aChanged && r.o[0] !== r.o[1] && r.word.length) {
        const anchors = lcs(r.aU.map((unit) => unit.key), r.word.map((unit) => unit.key));
        r.wordTextPresent = anchors.length === r.word.length && anchors.every(([index]) => !movablePictureParagraph(r.aU[index]));
      }
      for (const [unit, picture] of matched) {
        matchedUnits.set(unit, picture.unit);
        const before = lastWordLocation(picture.key);
        const next = wordLocations.get(unit);
        if (!positionsApart(before, next)) continue;
        const original = exportedLocations.get(picture.key);
        const here = localLocations.get(picture.unit) ||
          (original && localContext.originals[original[0]] === picture.unit ? original : null);
        picturePositionUpdates.set(picture.key, next);
        stats.changed = true;
        if (samePosition(here, next)) continue;
        const knownDestination = r.o[0] === r.o[1] || !r.aChanged || r.wordTextPresent || (!r.aU.length && !r.word.length);
        if (knownDestination && withinPosition(here, before) && movablePictureParagraph(picture.unit)) {
          movedFrom.set(picture.unit, picture);
          movedTo.set(unit, { unit: picture.unit, region: -1 });
        } else r.moveConflict = true;
      }
    }
    const regionStarts = [];
    for (const r of regions) {
      const regionIndex = regionStarts.length;
      regionStarts.push(out.length);
      const { same } = r;
      const aU = movedFrom.size ? r.aU.filter((unit) => !movedFrom.has(unit)) : r.aU;
      if (r.stable) {
        for (const [i, local] of aU.entries()) {
          const anchor = noteAnchors.get(local), word = r.bU[i];
          if (!anchor || local.key === word.key || word.key === anchor.originalKey) take([local]);
          else if (local.key === anchor.originalKey) {
            const replacement = keepInlinePictures(word, local);
            if (replacement) { take([replacement]); trailing([local]); stats.fromWord++; }
            else { take([local], H.T("imp_conflict") + plain([word])); stats.conflicts++; }
            stats.changed = true;
          } else {
            take([local], H.T("imp_conflict") + plain([word])); stats.conflicts++; stats.changed = true;
          }
        }
        continue;
      }
      if (r.aChanged && !r.bChanged) { take(aU); stats.kept++; continue; }
      if (same) { take(aU); continue; }
      for (const unit of r.bU) {
        const move = movedTo.get(unit);
        if (move) move.region = regionIndex;
      }
      const { matched, word } = r;
      const matchedPictures = [...matched.values()];
      for (const unit of r.aU) if (movedFrom.has(unit)) matchedPictures.push(movedFrom.get(unit));
      const matchedKeys = new Set(matchedPictures.map((picture) => picture.key));
      if (r.moveConflict) {
        notes.push({ index: out.length, text: H.T("imp_picture_move_conflict"), own: true });
        stats.conflicts++;
      }
      const insertion = r.o[0] === r.o[1];
      if (insertion) {
        if (!word.length) { take(aU); continue; }
        const shared = new Map(lcs(aU.map((unit) => unit.key), word.map((unit) => unit.key))
          .map(([localIndex, wordIndex]) => [word[wordIndex], aU[localIndex]]));
        const added = new Set(word.filter((unit) => !shared.has(unit)));
        if (!added.size) { take(aU); continue; }
        const localUnits = new Set(aU), beforeAnchor = new Map();
        let pending = [];
        for (const unit of r.bU) {
          if (added.has(unit)) { pending.push(unit); continue; }
          const anchor = matched.get(unit)?.unit || shared.get(unit);
          if (pending.length && localUnits.has(anchor)) {
            beforeAnchor.set(anchor, (beforeAnchor.get(anchor) || []).concat(pending));
            pending = [];
          }
        }
        for (const unit of aU) {
          take(beforeAnchor.get(unit) || []);
          take([unit]);
        }
        take(pending);
        recordWordPositions(added);
        stats.fromWord++; stats.changed = true;
        continue;
      }
      const originals = O.slice(r.o[0], r.o[1]);
      const wordKeys = word.map((unit) => unit.key);
      const keptByWord = matchedPictures.length ? lcs(originals, wordKeys) : [];
      const appliedInLocal = matchedPictures.length ? lcs(aU.map((unit) => unit.key), wordKeys) : [];
      if (matchedPictures.length && (keptByWord.length === word.length || appliedInLocal.length === word.length)) {
        // Word's other content survives from the export or is already present locally.
        const applied = new Set(appliedInLocal.map(([localIndex]) => localIndex));
        const surviving = new Set(keptByWord.map(([baseIndex]) => baseIndex));
        const handled = matchedPictures.flatMap((picture) => picture.history);
        const outstanding = new Set();
        for (let i = 0; i < originals.length; i++) {
          const pos = r.o[0] + i;
          if (!surviving.has(i) && !handled.some(([start, end]) => pos >= start && pos < end)) outstanding.add(i);
        }
        const unchanged = new Set(), restored = new Set();
        let protectedDeletion = false;
        for (const [baseIndex, localIndex] of lcs(originals, aU.map((unit) => unit.key))) {
          if (outstanding.has(baseIndex) && !applied.has(localIndex)) {
            if (aU[localIndex].inlinePictures) protectedDeletion = true;
            else unchanged.add(localIndex);
          }
          else restored.add(localIndex);
        }
        const conflict = protectedDeletion || (outstanding.size > unchanged.size &&
          aU.some((unit, i) => !unchanged.has(i) && !restored.has(i) && !applied.has(i) && !matchedKeys.has(standalonePictureKey(unit))));
        take(aU.filter((_, i) => !unchanged.has(i)));
        if (conflict) {
          notes.push({ index: out.length, text: H.T("imp_picture_delete_conflict"), own: true });
          stats.conflicts++; stats.changed = true;
        }
        if (unchanged.size) { stats.fromWord++; stats.changed = true; }
        if (conflict || unchanged.size) {
          const positions = Array.from(outstanding, (i) => r.o[0] + i);
          for (const key of matchedKeys) addPictureHistory(key, positions);
        }
        continue;
      }
      const localChanged = r.aChanged && (aU.length === r.aU.length || !sameUnitKeys(aU, base.units.slice(r.o[0], r.o[1])));
      if (r.bChanged && !localChanged) {
        const aligned = alignedLike(word, aU);
        const replacement = aU.some((unit) => unit.inlinePictures) ?
          (aligned.length === aU.length ? aligned.map((unit, i) => keepInlinePictures(unit, aU[i])) : null) : aligned;
        if (replacement && replacement.every(Boolean)) {
          recordWordReplacement(r, word, matchedKeys);
          take(replacement); trailing(aU); stats.fromWord++; stats.changed = true;
          continue;
        }
      }
      // changed on both sides: keep this document's version, Word's goes into a comment (never lost)
      stats.conflicts++; stats.changed = true;
      if (!aU.length) {
        recordWordReplacement(r, word, matchedKeys);
        take(word, H.T("imp_conflict_deleted_here"));
      }
      else take(aU, word.length ? H.T("imp_conflict") + plain(word) : H.T("imp_conflict_deleted_in_word"));
    }
    if (notePlan.placements.size) {
      const outputSlots = new Map();
      for (const [index, unit] of out.entries()) {
        const slot = noteAnchors.get(unit), placements = notePlan.placements.get(slot);
        if (!placements) continue;
        outputSlots.set(slot, index);
        placements.sort((a, b) => a.offset - b.offset || a.rank - b.rank);
        unit.nodes = [placements.reduce(insertReference, unit.nodes[0])];
      }
      const noticed = new Set(collectComments(mineDoc).map((comment) => comment.importId).filter(Boolean));
      for (const { slot, importId } of notePlan.conflicts) {
        if (noticed.has(importId)) continue;
        const index = outputSlots.get(slot);
        // Keep an existing annotation intact when another notice refers to these words.
        const own = index == null || notes.some((note) => note.index === index && !note.own) ||
          out[index].nodes.some((node) => collectComments(node).length);
        notes.push({ index: own ? out.length : index, text: H.T("imp_note_move_conflict"), own, importId });
        stats.conflicts++; stats.changed = true;
      }
    }
    const pictureGroups = new Map(), outputPositions = new Map(out.map((unit, i) => [unit, i]));
    for (const [word, next] of wordLocations) {
      const local = matchedUnits.get(word);
      const key = local && movablePictureParagraph(local) ? importedPictureKey(local.nodes[0].firstChild) : standalonePictureKey(word);
      const span = next[0] + "_" + next[1];
      if (!pictureGroups.has(span)) pictureGroups.set(span, { members: [], emitted: [], changed: false });
      const group = pictureGroups.get(span);
      group.emitted.push({ local, word });
      if (picturePositionUpdates.has(key)) group.changed = true;
      const before = previousPicturePositions.get(key)?.get(exportId);
      if (local && samePosition(before, next)) group.members.push({ local, key, before, next });
    }
    const reorderedNotes = new Map();
    for (const group of pictureGroups.values()) {
      const inWord = group.members.filter((picture) => Number.isSafeInteger(picture.before[2]));
      const previous = [...inWord].sort((a, b) => a.before[2] - b.before[2]);
      const differentOrder = new Set(previous.map((picture) => picture.before[2])).size === inWord.length &&
        inWord.some((picture, i) => picture !== previous[i]);
      if (differentOrder) {
        const sameGap = inWord.every((picture) => outputPositions.has(picture.local) &&
          samePosition(localLocations.get(picture.local), picture.next));
        const inESI = [...inWord].sort((a, b) => outputPositions.get(a.local) - outputPositions.get(b.local));
        const localAgrees = inESI.every((picture, i) => picture === inWord[i]);
        if (sameGap && (localAgrees || inESI.every((picture, i) => picture === previous[i]))) {
          // Order new and matched image paragraphs together while keeping other local slots.
          const settled = new Set(inWord.map((picture) => picture.local));
          const sequence = group.emitted.map(({ local, word }) => settled.has(local) ? local : (!local && outputPositions.has(word) ? word : null)).filter(Boolean);
          const slots = sequence.map((unit) => outputPositions.get(unit)).sort((a, b) => a - b);
          for (const [i, unit] of sequence.entries()) {
            out[slots[i]] = unit;
            reorderedNotes.set(outputPositions.get(unit), slots[i]);
          }
          if (!localAgrees) stats.fromWord++;
        } else {
          const positions = inWord.map((picture) => outputPositions.get(picture.local)).filter(Number.isInteger);
          notes.push({ index: Math.min(out.length, ...positions), text: H.T("imp_picture_move_conflict"), own: true });
          stats.conflicts++;
        }
        stats.changed = true;
      }
      if (differentOrder || group.changed) {
        for (const picture of group.members) picturePositionUpdates.set(picture.key, picture.next);
      }
    }
    for (const note of notes) if (!note.own && reorderedNotes.has(note.index)) note.index = reorderedNotes.get(note.index);
    if (movedTo.size) {
      // A local rewrite can still identify the same original paragraph beside a moved picture.
      wordContext.originals.forEach((unit, i) => {
        const local = localContext.originals[i];
        if (local && !matchedUnits.has(unit)) matchedUnits.set(unit, local);
      });
      regionStarts.push(out.length);
      ordered = placeMovedPictures(out, notes, theirs.units, movedTo, matchedUnits, regionStarts);
      stats.fromWord += movedTo.size;
    }
  }
  if (noteContent.conflicts.size || [...pictureContent.plans.values()].some((plan) => plan.conflictId)) {
    const noticed = new Set(collectComments(mineDoc).map((comment) => comment.importId).filter(Boolean));
    const addNotice = (index, importId, text) => {
      if (noticed.has(importId)) return;
      notes.push({ index, own: true, importId, text });
      noticed.add(importId);
      stats.conflicts++; stats.changed = true;
    };
    const pictureNotice = (plan) => {
      const key = plan.recovered?.size ? "imp_picture_recovered" : plan.ambiguousOccurrence ? "imp_picture_occurrence_unknown" :
        plan.unknownVersion ? "imp_picture_version_unknown" : "imp_picture_content_conflict";
      return H.T(key).replace("{file}", () => plan.wordFile);
    };
    for (const [index, unit] of ordered.entries()) for (const node of unit.nodes) {
      node.descendants((child) => {
        if (child.type.name === "image") {
          const plan = pictureContent.plans.get(pictureOrigin(child, pictureAliases));
          if (plan?.conflictId) addNotice(index + 1, plan.conflictId, pictureNotice(plan));
        } else if (child.type.name === "footnote_reference") {
          const conflict = noteContent.conflicts.get(child.attrs.label);
          if (conflict) addNotice(index + 1, conflict.importId, H.T("imp_note_content_conflict") + conflict.body);
        }
      });
    }
    for (const plan of pictureContent.plans.values()) {
      if (plan.conflictId && plan.recovered?.size) addNotice(ordered.length, plan.conflictId, pictureNotice(plan));
    }
  }
  // structures laid over figures go back with their figure (this document's, else the exported one's)
  const attached = new Map([...(base ? base.attached : []), ...mine.attached]);
  const nodes = [], noteAt = notes.filter((note) => note.own && note.index === 0)
    .map((note) => ({ node: -1, text: note.text, after: 0, importId: note.importId }));
  for (let k = 0; k < ordered.length; k++) {
    const first = k;
    const u = ordered[k];
    for (const note of notes) if (note.index === k && !note.own) noteAt.push({ node: nodes.length, text: note.text, importId: note.importId });
    nodes.push(...u.nodes);
    for (const b of u.blanks || []) nodes.push(...b.nodes);
    if (u.fig && attached.has(u.fig)) {
      const list = attached.get(u.fig);
      const later = list.filter((x) => x.afterCaption), now = list.filter((x) => !x.afterCaption);
      for (const x of now) nodes.push(...x.nodes);
      if (later.length) {
        const next = ordered[k + 1];
        if (next && next.kind === "text") {
          k++;
          for (const note of notes) if (note.index === k && !note.own) noteAt.push({ node: nodes.length, text: note.text, importId: note.importId });
          nodes.push(...next.nodes);
          for (const b of next.blanks || []) nodes.push(...b.nodes);
        }
        for (const x of later) nodes.push(...x.nodes);
      }
    }
    // A figure may consume its caption here, so check both boundaries after emitting the group.
    for (const note of notes) if (note.own && note.index > first && note.index <= k + 1) {
      noteAt.push({ node: -1, text: note.text, after: nodes.length, importId: note.importId });
    }
  }
  if (picturePromotions.size) stats.changed = true;
  const hasPictureMetadata = pictureUpdates.size || previousPictureHistories.size || picturePromotions.size ||
    previousPicturePositions.size || picturePositionUpdates.size;
  let result = hasPictureMetadata ? nodes.map(withPictureMetadata) : nodes;
  if (pictureContent.plans.size) result = result.map((node) => rewriteNodes(node, (image) => {
    if (image.type.name !== "image") return image;
    const plan = pictureContent.plans.get(wordPictureOrigin(image.attrs.title));
    if (!plan?.digest) return image;
    const src = plan.src || image.attrs.src;
    const contents = pictureContents(image.attrs.title);
    contents.set(exportId, plan.digest);
    const { identity, history, positions } = wordPictureTitle.exec(image.attrs.title).groups;
    const title = identity + history + positions +
      [...contents].sort(([a], [b]) => a.localeCompare(b)).map(([id, digest]) => "-content-" + id + "-" + digest).join("");
    if (src !== image.attrs.src) { stats.fromWord++; stats.changed = true; }
    if (plan.agreesOnUpdate && title !== image.attrs.title) stats.changed = true;
    return image.type.create({ ...image.attrs, src, title }, image.content, image.marks);
  }));
  if (noteContent.accepted.size) {
    const applied = new Map();
    for (const node of result) {
      if (node.type.name !== "footnote_definition") continue;
      const label = node.attrs.label, version = noteContent.accepted.get(label);
      if (!version || !node.content.eq(version.before)) continue;
      const updatedLabel = label.replace(/-accepted-[a-f0-9]{32}$/, "") + "-accepted-" + version.digest;
      applied.set(label, { ...version, label: updatedLabel });
      if (!version.before.eq(version.content)) stats.fromWord++;
      stats.changed = true;
    }
    if (applied.size) result = result.map((node) => rewriteNodes(node, (note) => {
      const version = applied.get(noteLabelOf(note));
      if (!version) return note;
      const content = note.type.name === "footnote_definition" ? version.content : note.content;
      return note.type.create({ ...note.attrs, label: version.label }, content, note.marks);
    }));
  }
  if (noteContent.compared && !noteAt.length && Fragment.fromArray(result).eq(unalignedMine.content)) {
    stats.changed = false;
    stats.fromWord = 0;
  }
  return { nodes: result, noteAt, stats };
}

let pendingImports = Promise.resolve();
let desktopImport = null;
export function importWord(m) {
  const request = m.requestId ? { id: m.requestId, gen: m.gen } : null;
  if (request) desktopImport = request;
  const reportError = (error) => {
    const message = String(error?.message || error);
    if (request) {
      if (desktopImport !== request) return;
      desktopImport = null;
      H.send({ type: "wordImportReady", requestId: request.id, ok: false, error: message });
      return;
    }
    if (m.gen != null && H.generation() !== m.gen) return;
    H.toast(H.T("imp_failed") + " " + message, "error");
    H.send({ type: "importDone", ok: false, error: message });
  };
  if (m.checkPictureFiles) pendingImports = pendingImports.then(() => applyWordImport(m, request)).catch(reportError);
  else applyWordImport(m, request).catch(reportError);
}

export function wordImportReady(id) {
  return !!(desktopImport?.id === id && desktopImport.apply && desktopImport.gen === H.generation() &&
    H.current(desktopImport.view) && desktopImport.view.state.doc === desktopImport.before);
}

export function completeWordImport(id, commit) {
  const request = desktopImport;
  if (request?.id !== id) {
    if (commit) H.send({ type: "wordImportView", requestId: id, applied: false });
    return;
  }
  const ready = wordImportReady(id);
  desktopImport = null;
  if (request.view) H.lock(request.view, false);
  if (!commit) return;
  let applied = false;
  try {
    if (ready) { request.apply(); applied = true; }
  } finally { H.send({ type: "wordImportView", requestId: id, applied }); }
}

// apply as one step: the merged blocks replace the document; comments on the blocks that need a look
async function applyWordImport(m, request) {
  if (request && desktopImport !== request) return;
  if (m.gen != null && H.generation() !== m.gen) {
    if (request) throw new Error(H.T("imp_document_changed"));
    return;
  }
  const view = H.view();
  if (!view) {
    if (request) throw new Error(H.T("imp_document_changed"));
    return;
  }
  const before = view.state.doc, beforeMarkdown = H.flush();
  const theirsDoc = H.parse(String(m.markdown || ""));
  const baseDoc = m.base == null ? null : H.parse(String(m.base));
  const localDigests = m.checkPictureFiles && baseDoc ? await readPictureDigests(before, theirsDoc, m.pictureAliases) : null;
  if (request && desktopImport !== request) return;
  if (H.view() !== view || (m.gen != null && H.generation() !== m.gen) || (request && view.state.doc !== before)) {
    if (request) throw new Error(H.T("imp_document_changed"));
    return;
  }
  const { nodes, noteAt, stats } = mergeDocs(view.state.doc, baseDoc, theirsDoc,
    m.exportId, m.reusedConflictIds, m.basePictureHashes, localDigests, m.pictureAliases, m.basePictureSourceHashes);
  const report = m.report || {};
  if (!stats.changed && !report.comments && !report.objectsUpdated) {
    readyToApply(request, view, before, beforeMarkdown, beforeMarkdown, () => {
      H.send({ type: "importDone", ok: true, changed: false });
      showReport(H.T("imp_nothing"), (report.warnings || []).map(String));
    });
    return;
  }
  const schema = view.state.schema;
  let tr = view.state.tr.replaceWith(0, view.state.doc.content.size, Fragment.fromArray(nodes));
  // conflict notes as comments: on the first text block of the part, or as a short paragraph of their own
  const starts = [];
  tr.doc.forEach((n, off) => starts.push(off));
  const commentType = schema.marks.comment;
  for (const note of noteAt.slice().reverse()) {
    const title = commentLine(note.text, H.T("imp_author"));
    const mark = commentType.create({ title, importId: note.importId });
    if (note.node >= 0 && note.node < starts.length) {
      const at = starts[note.node], n = tr.doc.nodeAt(at);
      let target = null;
      if (n && n.isTextblock && n.content.size > 0) target = { from: at + 1, to: at + 1 + n.content.size };
      else if (n) n.descendants((d, p) => { if (target || !d.isTextblock || !d.content.size) return !target; target = { from: at + 1 + p + 1, to: at + 1 + p + 1 + d.content.size }; return false; });
      if (target) { tr = tr.addMark(target.from, target.to, mark); continue; }
    }
    const where = note.after != null && note.after < starts.length ? starts[note.after] : tr.doc.content.size;
    const p = schema.nodes.paragraph.create(null, schema.text(H.T("imp_note_here"), [mark]));
    tr = tr.insert(where, p);
  }
  tr.setMeta("rw-word-import", true);
  const lines = [];
  if (!baseDoc || stats.fromWord || !report.objectsUpdated) lines.push(H.T(baseDoc ? "imp_done" : "imp_replaced").replace("{n}", stats.fromWord));
  if (report.revisions) lines.push(H.T("imp_revisions").replace("{n}", report.revisions));
  if (report.comments) lines.push(H.T("imp_comments").replace("{n}", report.comments));
  if (stats.kept) lines.push(H.T("imp_kept").replace("{n}", stats.kept));
  if (stats.conflicts) lines.push(H.T("imp_conflicts").replace("{n}", stats.conflicts));
  if (report.pictures) lines.push(H.T("imp_pictures").replace("{n}", report.pictures));
  if (report.equationsConverted) lines.push(H.T("imp_equations").replace("{n}", report.equationsConverted));
  if (report.objectsUpdated) lines.push(H.T("imp_objects_updated").replace("{n}", report.objectsUpdated));
  if (report.objectsAdded) lines.push(H.T("imp_objects_added").replace("{n}", report.objectsAdded));
  if (report.objectsBoth) lines.push(H.T("imp_objects_both").replace("{n}", report.objectsBoth));
  if (stats.missing) lines.push(H.T("imp_missing").replace("{n}", stats.missing));
  for (const w of report.warnings || []) lines.push(String(w));
  lines.push(H.T(report.objectsUpdated ? "imp_undo_objects" : "imp_undo"));
  const merged = request ? H.serialize(tr.doc) : null;
  readyToApply(request, view, before, beforeMarkdown, merged, () => {
    if (request) { H.remember(m.objects); H.saved(merged); }
    view.dispatch(tr.scrollIntoView());
    H.send({ type: "importDone", ok: true, changed: true, fromWord: stats.fromWord, conflicts: stats.conflicts, kept: stats.kept, missing: stats.missing });
    showReport(H.T("imp_title"), lines);
  });
}

function readyToApply(request, view, before, beforeMarkdown, merged, apply) {
  if (!request) { apply(); return; }
  if (!H.lock(view, true)) throw new Error(H.T("imp_document_changed"));
  Object.assign(request, { view, before, apply });
  H.send({ type: "wordImportReady", requestId: request.id, ok: true, before: beforeMarkdown, markdown: merged });
}

function showReport(title, lines) {
  const old = document.querySelector(".rw-import-report"); if (old) old.remove();
  const box = document.createElement("div"); box.className = "rw-dialog rw-import-report";
  const t = document.createElement("div"); t.className = "rw-dialog-title"; t.textContent = title; box.appendChild(t);
  const ul = document.createElement("ul"); ul.className = "rw-import-lines";
  for (const l of lines) { const li = document.createElement("li"); li.textContent = l; ul.appendChild(li); }
  if (lines.length) box.appendChild(ul);
  const row = document.createElement("div"); row.className = "rw-dialog-buttons";
  const ok = document.createElement("button"); ok.type = "button"; ok.className = "rw-ok"; ok.textContent = H.T("ok");
  ok.addEventListener("click", () => { box.remove(); const v = H.view(); if (v) v.focus(); });
  row.appendChild(ok); box.appendChild(row);
  box.addEventListener("keydown", (e) => { if (e.key === "Escape" || e.key === "Enter") { e.preventDefault(); ok.click(); } });
  document.body.appendChild(box);
  ok.focus();
}

export const importTest = {
  merge: (mine, base, theirs, exportId = "0".repeat(32), reusedConflictIds) => {
    const r = mergeDocs(H.parse(mine), base == null ? null : H.parse(base), H.parse(theirs), exportId, reusedConflictIds);
    const doc = H.view().state.schema.topNodeType.create(null, r.nodes);
    return { markdown: H.serialize(doc), stats: r.stats, notes: r.noteAt };
  },
  diff3,
  keys: (md) => blocksOf(H.parse(md)).units.map((u) => u.key),
  report: () => { const b = document.querySelector(".rw-import-report"); return b ? b.textContent : null; },
};
