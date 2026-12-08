// Read fragment geometry from the original drawing, never from a guessed split of its bitmap.
// CDX stores points as signed 16.16 (y,x); CDXML uses decimal (x,y).
const fragment = 0x8003, atom = 0x8004, bond = 0x8005, text = 0x8006, page = 0x8001;
const union = (a, b) => !a ? b : !b ? a : [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
const hex = bytes => Array.from(bytes, n => n.toString(16).padStart(2, "0")).join("");

function binary(bytes) {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const root = { children: [] }, stack = [root];
  let pos = 22;
  while (pos + 2 <= bytes.length) {
    const tag = data.getUint16(pos, true); pos += 2;
    if (!tag) { if (stack.length === 1) break; stack.pop().end=pos; continue; }
    if (tag & 0x8000) {
      const id = data.getUint32(pos, true); pos += 4;
      const node = { tag, id, start:pos-6, children: [], props: [] };
      stack.at(-1).children.push(node); stack.push(node);
      if (stack.length > 96) throw Error("CDX nesting");
      continue;
    }
    let size = data.getUint16(pos, true); pos += 2;
    if (size === 65535) { size = data.getUint32(pos, true); pos += 4; }
    if (size > bytes.length - pos) throw Error("Incomplete CDX");
    const n = stack.at(-1), coord = i => data.getInt32(pos + i * 4, true) / 65536;
    if (tag === 0x204 && size === 16) n.box = [coord(1), coord(0), coord(3), coord(2)];
    if (tag === 0x200 && size === 8) n.point = [coord(1), coord(0)];
    if (tag >= 0x400 && tag < 0x700 && (n.tag === atom || n.tag === bond))
      n.props.push(tag + ":" + hex(bytes.subarray(pos, pos + size)));
    if (tag === 0x700 && n.tag === text && size >= 2) {
      const styles = data.getUint16(pos, true);
      n.props.push(hex(bytes.subarray(Math.min(pos + size, pos + 2 + styles * 10), pos + size)));
    }
    pos += size;
  }
  return root;
}

function xml(bytes) {
  const doc = new DOMParser().parseFromString(new TextDecoder().decode(bytes), "application/xml");
  if (doc.querySelector("parsererror")) throw Error("Invalid CDXML");
  const tags = { CDXML: 0x8000, page, fragment, n: atom, b: bond, t: text };
  function node(el, depth) {
    if (depth > 96) throw Error("CDXML nesting");
    const values = name => el.getAttribute(name)?.trim().split(/\s+/).map(Number);
    const tag = tags[el.localName] || 0;
    const props = tag === text ? [el.textContent] : [...el.attributes].filter(a =>
      /^(Element|Charge|Isotope|Radical|NodeType|NumHydrogens|Order|Display2?|B|E|.*Stereo.*|.*CIP.*|BondCircularOrdering)$/.test(a.name)
    ).map(a => a.name + "=" + a.value);
    return { tag, el, id: el.getAttribute("id"), props, box: values("BoundingBox"), point: values("p"),
      children: [...el.children].map(child => node(child, depth + 1)) };
  }
  return { children: [node(doc.documentElement, 0)] };
}

function bounds(n) {
  if (n.box?.length === 4 && n.box.every(Number.isFinite)) {
    const [x,y,r,b]=n.box;
    return [Math.min(x,r),Math.min(y,b),Math.max(x,r),Math.max(y,b)];
  }
  const p = n.point;
  return n.children.reduce((r, child) => union(r, bounds(child)), p?.length === 2 ? [...p, ...p] : null);
}

async function identity(n, legacy=false) {
  // A pure translation preserves a link. An internal geometry edit can change E/Z
  // stereochemistry even if all atom and bond properties remain the same.
  const anchor = n.children.filter(c => c.tag === atom && c.point?.length === 2)
    .sort((a,b) => Number(a.id)-Number(b.id))[0]?.point;
  function record(o) {
    const offset = o.tag === atom && anchor && o.point ? o.point.map((v,i) => Math.round((v-anchor[i])*32)) : null;
    // ChemDraw writes a derived "symmetric" CIP flag on first open/save. The geometry,
    // stereobonds and all actual R/S and E/Z descriptors remain part of the identity.
    const props=legacy?o.props.slice():o.props.filter(p=>p!=="1079:01" && p!=="1546:01");
    return [o.tag, o.id, props.sort(), offset, o.children.map(record).sort((a, b) => String(a[1]).localeCompare(String(b[1])))];
  }
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(record(n))));
  return "frag:" + n.id + ":" + hex(new Uint8Array(digest).subarray(0, 16));
}

export async function reactionRegions(buffer, wantedKey) {
  const bytes = new Uint8Array(buffer);
  if (bytes.length > 32 * 1024 * 1024) throw Error("Drawing too large");
  const root = bytes[0] === 86 && bytes[1] === 106 ? binary(bytes) : xml(bytes);
  const pages = [], fragments = [];
  function scan(n) { if (n.tag === page) pages.push(n); else n.children.forEach(scan); }
  scan(root);
  if (pages.length !== 1) return [];
  function collect(n) {
    if (n.tag === fragment && n.children.some(child => child.tag === atom)) fragments.push(n);
    else n.children.forEach(collect);
  }
  const children = pages[0].children;
  children.forEach(collect);
  const extent = children.reduce((r, n) => union(r, bounds(n)), null);
  if (!extent) return [];
  const [x, y, right, bottom] = extent, w = Math.max(1, right - x), h = Math.max(1, bottom - y);
  const regions = await Promise.all(fragments.filter(n => bounds(n)).map(async n => {
    const [l, t, r, b] = bounds(n);
    const [key,legacyKey]=await Promise.all([identity(n),identity(n,true)]);
    const region={key,legacyKey,rect:[(l-x)/w,(t-y)/h,(r-x)/w,(b-y)/h]};
    if(key===wantedKey||legacyKey===wantedKey){
      region.atomIds=n.children.filter(c=>c.tag===atom).map(c=>Number(c.id));
      if(n.el){
        const doc=n.el.ownerDocument, clone=doc.documentElement.cloneNode(true);
        const outputPage=clone.querySelector("page");outputPage.replaceChildren(n.el.cloneNode(true));
        region.data=new TextEncoder().encode(new XMLSerializer().serializeToString(clone));region.format="cdxml";
      }else{
        // Copy the original header, document and page properties, and the complete fragment subtree.
        const keep=new Set();
        function path(parent){if(parent===n || parent.children.some(path)){keep.add(parent);return true;}return false;}
        path(root);const parts=[];
        function emit(parent,start,end){
          for(const child of parent.children){
            if(!child.end)throw Error("Incomplete CDX object");
            parts.push(bytes.subarray(start,child.start));start=child.end;
            if(child===n)parts.push(bytes.subarray(child.start,child.end));
            else if(keep.has(child))emit(child,child.start,child.end);
          }
          parts.push(bytes.subarray(start,end));
        }
        emit(root,0,bytes.length);
        region.data=new Uint8Array(await new Blob(parts).arrayBuffer());region.format="cdx";
      }
    }
    return region;
  }));
  const seen = new Set(), ambiguous = new Set();
  for (const r of regions) { if (seen.has(r.key)) ambiguous.add(r.key); seen.add(r.key); }
  return regions.filter(r => !ambiguous.has(r.key));
}
