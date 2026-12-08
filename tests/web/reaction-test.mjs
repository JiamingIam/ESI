import assert from "node:assert/strict";
import fs from "node:fs";
import { reactionRegions } from "../../web/src/reaction.js";

// Translate one real CDX fragment or change a chemical property while retaining the ChemDraw object IDs.
function edit(source, which, replace) {
  const bytes = Buffer.from(source), stack = [];
  let pos = 22, index = -1, depth = 0, edited = false;
  while (pos + 2 <= bytes.length) {
    const tag = bytes.readUInt16LE(pos); pos += 2;
    if (!tag) { if (stack.length === depth) depth = 0; stack.pop(); continue; }
    if (tag & 0x8000) {
      if (tag === 0x8003 && !stack.includes(tag)) index++;
      stack.push(tag); pos += 4;
      if (tag === 0x8003 && index === which && !depth) depth = stack.length;
      continue;
    }
    let length = bytes.readUInt16LE(pos); pos += 2;
    if (length === 65535) { length = bytes.readUInt32LE(pos); pos += 4; }
    if (depth && !replace && (tag === 0x200 || tag === 0x204)) {
      for (let p = pos+4; p < pos+length; p+=8) bytes.writeInt32LE(bytes.readInt32LE(p)+65536*12,p);
      edited = true;
    }
    if (depth && replace && tag === 0x402 && length === 2 && !edited) {
      bytes.writeUInt16LE(bytes.readUInt16LE(pos) === 7 ? 8 : 7,pos); edited=true;
    }
    pos += length;
  }
  assert(edited);
  return bytes;
}

const source=fs.readFileSync(process.argv[2]);
const initial=await reactionRegions(source);
assert(initial.length>=3);
const moved=await reactionRegions(edit(source,1,false));
assert.deepEqual(moved.map(r=>r.key),initial.map(r=>r.key));
assert.notDeepEqual(moved[1].rect,initial[1].rect);
const changed=await reactionRegions(edit(source,1,true));
assert.notEqual(changed[1].key,initial[1].key);
assert.equal(changed[0].key,initial[0].key);
assert.equal(changed[2].key,initial[2].key);
console.log("PASS real CDX: fragment moves with its link, replacement requires a new link; unrelated structures keep theirs");
