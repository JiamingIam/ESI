// D23: captions with any label, above or below, numbers in document order, labels for new figures, whole-figure
// delete/cut/copy/drag, right-click file names.
const puppeteer = require(process.env.PUPPETEER_CORE || "puppeteer-core");
const fs = require("fs"), path = require("path");
const APP = process.argv[2], DOC = process.argv[3];
const types = { ".js": "application/javascript", ".css": "text/css", ".html": "text/html", ".png": "image/png" };
function serve(root, url) { const u = new URL(url); const f = path.join(root, decodeURIComponent(u.pathname)); if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return { status: 404, body: "nf" }; return { status: 200, contentType: types[path.extname(f)] || "application/octet-stream", body: fs.readFileSync(f) }; }
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) { fails++; process.exitCode = 1; } };
const ID = { a: "aaaaaaaa-1111-4111-8111-111111111111", b: "bbbbbbbb-2222-4222-8222-222222222222", c: "cccccccc-3333-4333-8333-333333333333", d: "dddddddd-4444-4444-8444-444444444444", e: "0ccc9ede-75f1-4457-ae7b-86ab5c630205" };
const DIR = { a: "Figure-2_aaaaaaaa", b: "Figure-3_bbbbbbbb", c: "Figure-4_cccccccc", d: "Figure-5_dddddddd", e: "Figure-1_0ccc9ede" };
const fig = (k, kind, cap, side) => {
  const marker = "<!-- rw-object id=" + ID[k] + " kind=" + kind + " file=X/" + k + ".mnova -->\n\n";
  const img = "![Fig (" + kind + ")](.rw/objects/" + DIR[k] + "/preview.png \"rw:" + ID[k] + "\")\n\n";
  if (!cap) return marker + img;
  return side === "above" ? cap + "\n\n" + marker + img : marker + img + cap + "\n\n";
};
const obj = (k, kind, extra) => Object.assign({ id: ID[k], src: ".rw/objects/" + DIR[k] + "/preview.png", v: "v" + k, pages: 1, kind }, extra || {});
(async () => {
  for (const dir of Object.values(DIR)) {
    const folder = path.join(DOC, ".rw", "objects", dir);
    fs.mkdirSync(folder, { recursive: true });
    fs.copyFileSync(path.join(__dirname, "fig.png"), path.join(folder, "preview.png"));
  }
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: "new", args: ["--no-sandbox"] });
  const page = await browser.newPage(); await page.setViewport({ width: 1100, height: 1400 });
  const errors = []; page.on("pageerror", e => errors.push(e.message)); page.on("console", m => { if (m.type() === "error") errors.push(m.text() + " " + m.location().url); });
  await page.setRequestInterception(true);
  page.on("request", async r => {
    const u = r.url();
    if (u.startsWith("https://rw-app.example/")) return r.respond(serve(APP, u));
    if (u.startsWith("https://rw-doc.example/")) {
      let file = serve(DOC, u);
      const copy = /^\/\.rw\/objects\/([^/]+)\/preview\.png$/.exec(new URL(u).pathname);
      if (file.status === 404 && copy) {
        // The Windows host normally creates the new object's preview on duplication.
        const original = await page.evaluate(dir => window.testPreviewCopies?.get(dir), copy[1]);
        if (original) file = serve(DOC, u.replace(copy[1], original));
      }
      return r.respond(file);
    }
    if (u.startsWith("data:")) return r.continue();
    errors.push("EXTERNAL " + u); r.abort();
  });
  await page.goto("https://rw-app.example/index.html");
  await page.waitForFunction(() => window.rw && window.rw.outbox.some(m => m.type === "ready"));
  await page.evaluate(() => {
    window.testPreviewCopies = new Map();
    const outbox = rw.outbox;
    outbox.push = function (message) {
      if (message.type === "duplicateObjects") {
        for (const pair of message.pairs) window.testPreviewCopies.set(pair.toDir, window.testPreviewCopies.get(pair.fromDir) || pair.fromDir);
      }
      return Array.prototype.push.call(this, message);
    };
  });
  async function load(md, objects, names) {
    await page.evaluate((m, o, n) => { window.rw.outbox.length = 0; window.rw.handle({ type: "load", markdown: m, docBase: "https://rw-doc.example/", objects: o, lang: "zh", names: n }); }, md, objects, names !== false);
    await page.waitForFunction(() => window.rw.outbox.some(m => m.type === "loaded"));
    await sleep(300);
  }
  const md = () => page.evaluate(() => rw.getMarkdown());
  const groups = () => page.evaluate(() => rw.test.groups());
  const sent = (type) => page.evaluate((t) => rw.outbox.filter(m => m.type === t), type);
  const caps = (m) => (m.match(/^(?:\*\*)?(?:Figure|Scheme|Table|Fig\.|图|方案)[^\n]*$/gm) || []);

  // ---- 1. what counts as a label
  await load("# t\n", []);
  const parsed = await page.evaluate(() => rw.test.parse([
    "**Figure 1.** S2-H", "Scheme 2. Synthesis of 3a.", "**Table S1** Results", "Table 1 shows the results.", "**2a** ¹H NMR",
    "**S2** ¹H NMR", "图 2：S2-H 的氢谱", "方案1. 合成路线", "**Figure 2a.** part", "图 2-1 未加粗", "**图 2-1** 加粗",
    "Fig. 3: ¹H NMR of **2a** in CDCl₃.", "Figure S3. S2-H: ¹H NMR (400 MHz, CDCl₃)", "In 2023, we did it", "Supplementary Figure 4. x", "Figure 5 — S5",
    "**Scheme2.** SM-1", "CDCl3. The spectrum was recorded", "**SM2** compound",
  ].join("\n\n")));
  const P = (i) => parsed[i];
  ok(P(0) && P(0).label === "Figure 1." && P(0).name === "S2-H", "bold Figure label + name");
  ok(P(1) && P(1).label === "Scheme 2." && P(1).name === "Synthesis of 3a", "plain Scheme label with full stop; trailing full stop not in the name");
  ok(P(2) && P(2).label === "Table S1" && P(2).name === "Results" && P(2).key === "table|S", "bold label without full stop, S prefix counted separately");
  ok(P(3) === null, "an ordinary sentence starting with 'Table 1' is not a caption");
  ok(P(4) === null && P(5) === null, "a bold compound number at the start (2a, S2) is not a label");
  ok(P(6) && P(6).label === "图 2：" && P(6).name === "S2-H 的氢谱", "Chinese label 图 2：");
  ok(P(7) && P(7).label === "方案1." && P(7).name === "合成路线", "Chinese label without a space 方案1.");
  ok(P(8) && P(8).special && P(9) === null && P(10) && P(10).special, "special numbers (2a, 2-1) are labels but kept as written; not bold and no full stop is not a label");
  ok(P(11) && P(11).name === "¹H NMR of 2a in CDCl₃", "formatting is dropped from the name (" + (P(11) && P(11).name) + ")");
  ok(P(12) && P(12).name === "S2-H: ¹H NMR (400 MHz, CDCl₃)", "the whole text after the label is the name");
  ok(P(13) === null && P(14) && P(14).label === "Supplementary Figure 4." && P(15) && P(15).name === "S5", "two-word labels; a dash after the label; 'In 2023,' is not a label");
  ok(P(16) && P(16).label === "Scheme2." && P(16).name === "SM-1" && P(17) === null && P(18) === null, "a label that lost its space (Scheme2.) still counts; CDCl3. and a bold SM2 do not");

  // ---- 2. captions above and below
  await load(fig("a", "ChemDraw", "**Scheme 1.** first", "above") + fig("b", "ChemDraw", "**Scheme 2.** second", "above") + "Text.\n", [obj("a", "ChemDraw"), obj("b", "ChemDraw")]);
  let g = await groups();
  ok(g.length === 2 && g[0].side === "above" && g[0].name === "first" && g[1].side === "above" && g[1].name === "second", "titles above two schemes in a row belong to their own scheme " + JSON.stringify(g.map(x => x.side + ":" + x.name)));
  await load(fig("a", "Mnova", "**Figure 1.** a", "below") + fig("b", "Mnova", "**Figure 2.** b", "below"), [obj("a", "Mnova"), obj("b", "Mnova")]);
  g = await groups();
  ok(g.length === 2 && g[0].side === "below" && g[0].name === "a" && g[1].side === "below" && g[1].name === "b", "captions below two figures in a row");
  await load(fig("a", "Mnova", "**Figure 1.** a", "below") + fig("b", "ChemDraw", "**Scheme 1.** s", "above"), [obj("a", "Mnova"), obj("b", "ChemDraw")]);
  g = await groups();
  ok(g[0].side === "below" && g[0].name === "a" && g[1].side === "above" && g[1].name === "s", "a figure with its caption below, then a scheme with its title above");

  // ---- 3. numbers in document order on loading
  await load("# t\n\n" + fig("a", "Mnova", "**Figure 3.** a") + fig("b", "Mnova", "**Figure 1.** b") + fig("c", "ChemDraw", "**Scheme 5.** c") + fig("d", "Mnova", "**Figure 2a.** d") + fig("e", "Mnova", "**Figure S7.** e"),
    [obj("a", "Mnova"), obj("b", "Mnova"), obj("c", "ChemDraw"), obj("d", "Mnova"), obj("e", "Mnova")]);
  let m = await md();
  ok(JSON.stringify(caps(m)) === JSON.stringify(["**Figure 1.** a", "**Figure 2.** b", "**Scheme 1.** c", "**Figure 2a.** d", "**Figure S1.** e"]), "numbers follow the document, per label; 2a kept; S separate: " + JSON.stringify(caps(m)));
  ok(m.indexOf("![Figure 1 (Mnova)]") >= 0 && m.indexOf("![Scheme 1 (ChemDraw)]") >= 0, "the pictures' alt text follows the label");
  await sleep(600);
  ok((await sent("changed")).length === 1, "the renumbered document is saved once (" + (await sent("changed")).length + ")");

  await load("# t\n\n" + fig("a", "Mnova", "**Figure 1.** a") + fig("b", "ChemDraw", "**Scheme2.** SM-1") + fig("c", "Mnova", "**Figure 3.** c"), [obj("a", "Mnova"), obj("b", "ChemDraw"), obj("c", "Mnova")]);
  m = await md();
  ok(JSON.stringify(caps(m)) === JSON.stringify(["**Figure 1.** a", "**Scheme 1.** SM-1", "**Figure 2.** c"]), "the lost space is put back and the numbers follow: " + JSON.stringify(caps(m)));

  // ---- 4. inserting: label of the same kind, numbers shift
  await load("# t\n\nfirst paragraph\n\n" + fig("a", "Mnova", "**Figure S1.** a") + fig("c", "ChemDraw", "**Scheme 1.** c") + "last paragraph\n", [obj("a", "Mnova"), obj("c", "ChemDraw")]);
  await page.evaluate(() => { const v = rw.test.view(); const p = Array.from(document.querySelectorAll(".ProseMirror p")).find(x => x.textContent === "first paragraph"); const r = p.getBoundingClientRect(); });
  await page.click(".ProseMirror p"); // heading? click the first paragraph
  await page.evaluate(() => { const ps = Array.from(document.querySelectorAll(".ProseMirror p")).filter(x => x.textContent === "first paragraph"); ps[0].scrollIntoView(); });
  const fp = await page.evaluate(() => { const ps = Array.from(document.querySelectorAll(".ProseMirror p")).filter(x => x.textContent === "first paragraph"); const r = ps[0].getBoundingClientRect(); return { x: r.right - 2, y: r.top + r.height / 2 }; });
  await page.mouse.click(fp.x, fp.y); await sleep(100);
  await page.evaluate((id, dir) => rw.handle({ type: "insertFigure", markdown: "<!-- rw-object id=" + id + " kind=Mnova file=X/b.mnova -->\n\n![Figure 9 (Mnova)](.rw/objects/" + dir + "/preview.png \"rw:" + id + "\")\n\n**Figure 9.** new spectrum\n", objects: [{ id, src: ".rw/objects/" + dir + "/preview.png", v: "x", pages: 1, kind: "Mnova" }] }), ID.b, DIR.b);
  await sleep(300);
  await page.evaluate((id, dir) => rw.handle({ type: "insertFigure", markdown: "<!-- rw-object id=" + id + " kind=ChemDraw file=X/d.cdx -->\n\n![Figure 10 (ChemDraw)](.rw/objects/" + dir + "/preview.png \"rw:" + id + "\")\n\n**Figure 10.** new scheme\n", objects: [{ id, src: ".rw/objects/" + dir + "/preview.png", v: "x", pages: 1, kind: "ChemDraw" }] }), ID.d, DIR.d);
  await sleep(800);
  m = await md();
  ok(JSON.stringify(caps(m)) === JSON.stringify(["**Figure S1.** new spectrum", "**Scheme 1.** new scheme", "**Figure S2.** a", "**Scheme 2.** c"]), "new figures take the label of their kind and push the others' numbers: " + JSON.stringify(caps(m)));
  await load("# t\n", []);
  await page.evaluate((id, dir) => rw.handle({ type: "insertFigure", markdown: "<!-- rw-object id=" + id + " kind=ChemDraw file=X/d.cdx -->\n\n![Figure 1 (ChemDraw)](.rw/objects/" + dir + "/preview.png \"rw:" + id + "\")\n\n**Figure 1.** chemdraw test\n", objects: [{ id, src: ".rw/objects/" + dir + "/preview.png", v: "x", pages: 1, kind: "ChemDraw" }] }), ID.d, DIR.d);
  await sleep(500);
  ok(caps(await md())[0] === "**Scheme 1.** chemdraw test", "the first ChemDraw structure is a Scheme");

  // ---- 5. typing a label: the caption being typed in keeps its number until the cursor leaves
  await load("# t\n\n" + fig("a", "Mnova", "**Figure 1.** a") + fig("b", "Mnova", "**Figure 2.** b") + "end\n", [obj("a", "Mnova"), obj("b", "Mnova")]);
  const cb = await page.evaluate(() => { const ps = Array.from(document.querySelectorAll(".ProseMirror p")).filter(x => /^Figure 2\./.test(x.textContent)); const r = ps[0].getBoundingClientRect(); return { x: r.left + 2, y: r.top + r.height / 2 }; });
  await page.mouse.click(cb.x, cb.y); await page.keyboard.press("Home");
  for (let k = 0; k < 6; k++) await page.keyboard.press("Delete");   // "Figure"
  await page.keyboard.type("Scheme"); await sleep(900);
  let mid = await md();
  ok(mid.indexOf("**Scheme 2.** b") > 0, "while the cursor is in it, the edited label keeps its number (" + caps(mid).join(" | ") + ")");
  const endp = await page.evaluate(() => { const ps = Array.from(document.querySelectorAll(".ProseMirror p")).filter(x => x.textContent === "end"); const r = ps[0].getBoundingClientRect(); return { x: r.right - 2, y: r.top + r.height / 2 }; });
  await page.mouse.click(endp.x, endp.y); await sleep(900);
  m = await md();
  ok(m.indexOf("**Scheme 1.** b") > 0 && m.indexOf("**Figure 1.** a") > 0, "after leaving it, it becomes Scheme 1 (" + caps(m).join(" | ") + ")");

  // ---- 6. deleting a figure takes its identity line and caption; undo brings all back; numbers close up
  await load("# t\n\n" + fig("a", "Mnova", "**Figure 1.** a") + fig("b", "Mnova", "**Figure 2.** b") + fig("c", "Mnova", "**Figure 3.** c") + "end\n", [obj("a", "Mnova"), obj("b", "Mnova"), obj("c", "Mnova")]);
  let bx = await (await page.$('.rw-figure[data-rw-id="' + ID.b + '"] img')).boundingBox();
  await page.mouse.click(bx.x + bx.width / 2, bx.y + bx.height / 2); await sleep(150);
  await page.keyboard.press("Backspace"); await sleep(900);
  m = await md();
  ok(m.indexOf(ID.b) < 0 && m.indexOf("** b") < 0 && JSON.stringify(caps(m)) === JSON.stringify(["**Figure 1.** a", "**Figure 2.** c"]), "deleting a figure removes its identity line and caption, the next one becomes Figure 2: " + JSON.stringify(caps(m)));
  await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(900);
  m = await md();
  ok(m.indexOf("<!-- rw-object id=" + ID.b) >= 0 && JSON.stringify(caps(m)) === JSON.stringify(["**Figure 1.** a", "**Figure 2.** b", "**Figure 3.** c"]), "Ctrl+Z brings the whole figure back: " + JSON.stringify(caps(m)));

  ok(m.indexOf("<br") < 0, "no empty line is left where a figure was deleted");
  // the cursor never lands in a hidden identity line (arrow keys)
  await load("# t\n\nabc\n\n" + fig("a", "Mnova", "**Figure 1.** a") + "end\n", [obj("a", "Mnova")]);
  const abc = await page.evaluate(() => { const ps = Array.from(document.querySelectorAll(".ProseMirror p")).filter(x => x.textContent === "abc"); const r = ps[0].getBoundingClientRect(); return { x: r.right - 1, y: r.top + r.height / 2 }; });
  await page.mouse.click(abc.x + 20, abc.y); await page.keyboard.press("End"); await page.keyboard.press("ArrowRight"); await sleep(100);
  await page.keyboard.type("Q"); await sleep(600);
  m = await md();
  ok(m.indexOf("<!-- rw-object id=" + ID.a + " kind=Mnova file=X/a.mnova -->\n") >= 0 && /Q/.test(m) && m.indexOf("-->Q") < 0, "arrow keys skip the hidden identity line; typing does not go into it");

  // ---- 7. copy and cut take the whole figure; pasting a copy makes a new figure with its caption
  await load("# t\n\n" + fig("a", "Mnova", "**Figure 1.** a") + fig("b", "Mnova", "**Figure 2.** b") + "end\n", [obj("a", "Mnova"), obj("b", "Mnova")]);
  await page.evaluate((id) => rw.test.selectFigure(id), ID.a);
  const copied = await page.evaluate(() => { const dt = new DataTransfer(); const ev = new ClipboardEvent("copy", { clipboardData: dt, bubbles: true, cancelable: true }); rw.test.view().dom.dispatchEvent(ev); return { html: dt.getData("text/html"), text: dt.getData("text/plain") }; });
  ok(copied.html.indexOf("rw-object") >= 0 && copied.html.indexOf("Figure 1.") >= 0 && /data-pm-slice="0 0/.test(copied.html), "copying a selected figure takes identity line, picture and caption as whole blocks");
  await page.evaluate((html) => { const v = rw.test.view(); rw.test.typeAtEnd(""); const dt = new DataTransfer(); dt.setData("text/html", html); v.dom.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); }, copied.html);
  await sleep(900);
  m = await md();
  const dup = (await sent("duplicateObjects"))[0];
  g = await groups();
  ok(dup && g.length === 3 && g[2].marker >= 0 && g[2].cap >= 0 && g[2].id === dup.pairs[0].to && m.indexOf("**Figure 3.** a") > 0, "the pasted copy is a new figure with identity line and caption, numbered 3: " + JSON.stringify(caps(m)));
  await page.evaluate((id) => rw.test.selectFigure(id), ID.a);
  await page.evaluate(() => { const dt = new DataTransfer(); window.__cut = dt; rw.test.view().dom.dispatchEvent(new ClipboardEvent("cut", { clipboardData: dt, bubbles: true, cancelable: true })); });
  await sleep(900);
  m = await md();
  ok(m.indexOf(ID.a) < 0 && JSON.stringify(caps(m)) === JSON.stringify(["**Figure 1.** b", "**Figure 2.** a"]), "cutting a figure removes all of it: " + JSON.stringify(caps(m)));
  await page.evaluate(() => { const v = rw.test.view(); rw.test.typeAtEnd(""); const dt = new DataTransfer(); dt.setData("text/html", window.__cut.getData("text/html")); v.dom.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); });
  await sleep(900);
  m = await md();
  ok(m.indexOf("<!-- rw-object id=" + ID.a) >= 0 && (await sent("duplicateObjects")).length === 1 && caps(m).length === 3, "pasting the cut figure moves it (same figure, no copy made): " + JSON.stringify(caps(m)));

  // ---- 8. dragging a figure: identity line and caption go along, on their side
  await load("# t\n\nP1\n\n" + fig("a", "Mnova", "**Figure 1.** a") + "P2\n\n" + fig("b", "ChemDraw", "**Scheme 1.** b", "above") + "P3\n", [obj("a", "Mnova"), obj("b", "ChemDraw")]);
  await page.evaluate((id) => rw.test.dragFigure(id, 7), ID.a);   // after P2... block 7 = before P3? (index computed below)
  await sleep(900);
  m = await md();
  const ia = m.indexOf("<!-- rw-object id=" + ID.a), ipa = m.indexOf("rw:" + ID.a), ica = m.indexOf("** a");
  ok(ia >= 0 && ia < ipa && ipa < ica && m.indexOf("P2") < ia && (m.match(new RegExp("rw-object id=" + ID.a, "g")) || []).length === 1 && m.indexOf("<br") < 0, "a dragged figure keeps its identity line before and caption after it, no empty line left:\n" + m);
  await page.evaluate((id) => rw.test.dragFigure(id, 1), ID.b);
  await sleep(900);
  m = await md();
  const tb = m.indexOf("Scheme 1."), ib = m.indexOf("<!-- rw-object id=" + ID.b), ipb = m.indexOf("rw:" + ID.b);
  ok(tb >= 0 && tb < ib && ib < ipb && ipb < m.indexOf("P1"), "a dragged scheme keeps its title above it:\n" + m);

  const dropManagedFigure = async (startCopy, dropCopy) => {
    await load("Before.\n\n" + fig("a", "Mnova", "**Figure 1.** original") + "Middle.\n\nDrop target.\n", [obj("a", "Mnova")]);
    return page.evaluate((id, startCopy, dropCopy) => {
      rw.test.selectFigure(id);
      const view = rw.test.view();
      const source = view.dom.querySelector('.rw-figure[data-rw-id="' + id + '"] img');
      const from = source.getBoundingClientRect(), to = view.dom.lastElementChild.getBoundingClientRect();
      const key = navigator.platform.includes("Mac") ? "altKey" : "ctrlKey";
      const dataTransfer = new DataTransfer();
      source.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer,
        [key]: startCopy, clientX: from.left + from.width / 2, clientY: from.top + from.height / 2 }));
      const started = view.dragging?.move;
      const dropped = !view.dom.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer,
        [key]: dropCopy, clientX: to.left + 10, clientY: to.top + to.height / 2 }));
      view.dom.dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer }));
      return { started, dropped, markdown: rw.getMarkdown(), groups: rw.test.groups(),
        copies: rw.outbox.filter((message) => message.type === "duplicateObjects").flatMap((message) => message.pairs) };
    }, ID.a, startCopy, dropCopy);
  };
  const modifierCopy = await dropManagedFigure(false, true);
  ok(modifierCopy.started === true && modifierCopy.dropped && modifierCopy.groups.length === 2 &&
    modifierCopy.copies.length === 1 && modifierCopy.copies[0].from === ID.a &&
    modifierCopy.groups.some((group) => group.id === modifierCopy.copies[0].to),
  "pressing the copy modifier while dragging a managed figure creates an independent object");
  const modifierMove = await dropManagedFigure(true, false);
  ok(modifierMove.started === false && modifierMove.dropped && modifierMove.groups.length === 1 &&
    modifierMove.groups[0].id === ID.a && modifierMove.groups[0].cap >= 0 && modifierMove.copies.length === 0 &&
    modifierMove.markdown.indexOf("Middle.") < modifierMove.markdown.indexOf("rw-object id=" + ID.a),
  "releasing the copy modifier moves the same managed figure and caption");

  await load("A saved paragraph.\n", []);
  await page.keyboard.down("Control");
  await page.keyboard.press("KeyS");
  await page.keyboard.up("Control");
  const manualSave = await sent("changed");
  ok(manualSave.length === 1 && manualSave[0].explicitSave === true && manualSave[0].markdown.includes("A saved paragraph.") &&
    await page.$eval("#rw-toast", (node) => node.hidden),
  "Ctrl+S sends an unchanged draft for a save retry and waits for host confirmation");

  // ---- 9. right-click: file names by hand (D24 semantics: the rename box changes the caption when the name is in it)
  const capA = "**Figure 1.** S2-H: ¹H NMR (400 MHz)";
  await load("# t\n\n" + fig("a", "Mnova", capA) + "end\n", [obj("a", "Mnova", { name: "S2-H- ¹H NMR (400 MHz)", nameFixed: false })]);
  bx = await (await page.$('.rw-figure[data-rw-id="' + ID.a + '"] img')).boundingBox();
  await page.mouse.click(bx.x + 40, bx.y + 40, { button: "right" }); await sleep(200);
  let menu = await page.evaluate(() => { const el = document.querySelector(".rw-menu"); return el ? Array.from(el.children).map(c => c.textContent) : null; });
  ok(menu && menu[0].indexOf("文件名：S2-H- ¹H NMR (400 MHz) · 跟随题注") === 0 && menu.indexOf("改名…（题注一起改）") > 0 && menu.indexOf("在文件夹中显示") > 0, "right-click on a figure shows its file name and the menu: " + JSON.stringify(menu));
  await page.click('.rw-menu [data-item="rename"]'); await sleep(150);
  const prefill = await page.evaluate(() => document.querySelector(".rw-dialog input").value);
  await page.evaluate(() => { const i = document.querySelector(".rw-dialog input"); i.value = ""; });
  await page.type(".rw-dialog input", "S2-D: ¹H NMR (400 MHz)"); await page.keyboard.press("Enter"); await sleep(200);
  let fol0 = await sent("followCaption");
  m = await md();
  ok(prefill === "S2-H: ¹H NMR (400 MHz)" && m.indexOf("**Figure 1.** S2-D: ¹H NMR (400 MHz)") >= 0 && fol0.length === 1 && fol0[0].name === "S2-D: ¹H NMR (400 MHz)" && !(await page.$(".rw-dialog")),
    "the rename box changes the caption and the name follows it: " + JSON.stringify(fol0) + "\n" + m);
  // select part of the caption, right-click it
  await load("# t\n\n" + fig("a", "Mnova", capA) + "end\n", [obj("a", "Mnova", { name: "S2-H- ¹H NMR (400 MHz)", nameFixed: false })]);
  await page.evaluate(() => { const from = rw.test.find("S2-H:"); rw.test.selectText(from, from + 4); });
  await sleep(100);
  const selRect = await page.evaluate(() => { const r = window.getSelection().getRangeAt(0).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await page.mouse.click(selRect.x, selRect.y, { button: "right" }); await sleep(200);
  menu = await page.evaluate(() => { const el = document.querySelector(".rw-menu"); return el ? Array.from(el.querySelectorAll("button")).map(c => c.textContent) : null; });
  ok(menu && menu[0] === "用“S2-H”作这张图的文件名" && menu.some(t => t.indexOf("复制") === 0) && menu.some(t => t.indexOf("粘贴") === 0), "right-click on selected caption text offers it as the file name: " + JSON.stringify(menu));
  await page.click('.rw-menu [data-item="use-selection"]'); await sleep(100);
  let setn = await sent("setName");
  const parts = await page.evaluate(() => rw.test.parts());
  ok(setn.length === 1 && setn[0].name === "S2-H" && parts.length === 1 && parts[0].text === "S2-H", "choosing it sends the name and follows that part: " + JSON.stringify(parts));
  // copied text is offered on the figure's menu
  await page.evaluate(() => { const v = rw.test.view(); v.dom.dispatchEvent(new ClipboardEvent("copy", { clipboardData: new DataTransfer(), bubbles: true, cancelable: true })); });
  await page.evaluate((id) => rw.handle({ type: "objectFile", id, file: "N/S2-H.mnova", name: "S2-H", fixed: true }), ID.a);
  bx = await (await page.$('.rw-figure[data-rw-id="' + ID.a + '"] img')).boundingBox();
  await page.mouse.click(bx.x + 40, bx.y + 40, { button: "right" }); await sleep(200);
  menu = await page.evaluate(() => { const el = document.querySelector(".rw-menu"); return el ? Array.from(el.children).map(c => c.textContent) : null; });
  ok(menu && menu[0].indexOf("文件名：S2-H · 题注中的一段") === 0 && menu.indexOf("用刚复制的“S2-H”作文件名") > 0 && menu.indexOf("文件名改回跟随题注") > 0, "copied text and 'follow the caption again' are offered: " + JSON.stringify(menu));
  await page.click('.rw-menu [data-item="follow"]'); await sleep(100);
  const fol = await sent("followCaption");
  ok(fol.length === 1 && fol[0].id === ID.a && fol[0].name === "S2-H: ¹H NMR (400 MHz)" && (await page.evaluate(() => rw.test.parts())).length === 0, "back to the caption: the caption's name is sent");
  const tip = await page.evaluate((id) => document.querySelector('.rw-figure[data-rw-id="' + id + '"]').title, ID.a);
  ok(/文件名：S2-H · 手动设定/.test(tip), "the figure's tooltip shows the file name: " + JSON.stringify(tip));
  // right-click on ordinary text: our text menu (formatting, formula, symbols, clipboard)
  const endR = await page.evaluate(() => { const ps = Array.from(document.querySelectorAll(".ProseMirror p")).filter(x => x.textContent === "end"); const r = ps[0].getBoundingClientRect(); return { x: r.left + 5, y: r.top + r.height / 2 }; });
  await page.mouse.click(endR.x, endR.y, { button: "right" }); await sleep(150);
  menu = await page.evaluate(() => { const el = document.querySelector(".rw-menu"); return el ? Array.from(el.querySelectorAll("button")).map(c => c.textContent) : null; });
  ok(menu && menu.some(t => t.indexOf("化学式 CH₂（数字变下标，电荷变上标）") === 0) && menu.indexOf("插入希腊字母或符号…") >= 0 && !menu.some(t => t.indexOf("作这张图的文件名") >= 0), "right-click on ordinary text shows the text menu: " + JSON.stringify(menu));
  await page.keyboard.press("Escape");
  // paste from the menu: the program sends the text back
  await page.evaluate(() => rw.handle({ type: "insertText", text: "pasted!" })); await sleep(500);
  ok((await md()).indexOf("pasted!") > 0, "text pasted through the menu is inserted");
  // old projects: no naming items
  await load("# t\n\n" + fig("a", "Mnova", "**Figure 1.** a"), [obj("a", "Mnova")], false);
  bx = await (await page.$('.rw-figure[data-rw-id="' + ID.a + '"] img')).boundingBox();
  await page.mouse.click(bx.x + 40, bx.y + 40, { button: "right" }); await sleep(200);
  menu = await page.evaluate(() => { const el = document.querySelector(".rw-menu"); return el ? Array.from(el.children).map(c => c.textContent) : null; });
  ok(menu && !menu.some(t => /文件名|改名/.test(t)) && menu.indexOf("在文件夹中显示") > 0 && menu.indexOf("在左侧编辑") > 0, "old projects (names not used for files): no naming items " + JSON.stringify(menu));

  // Independent manuscript series, including captions entered before a picture or table exists.
  const mixed = ["schemeX **alpha**", "scheme 1a manual", "SchemeX beta", "TableX yields"].join("\n\n")
    + "\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\nNMR X proton\n\nNMRX carbon\n\nFigure SX control\n\nTable 8 shows yields.\n\nNMR X-ray analysis\n";
  await load(mixed, []);
  m = await md();
  ok(m.includes("Scheme 1. **alpha**") && m.includes("scheme 1a manual") && m.includes("Scheme 2. beta")
    && m.includes("Table 1. yields") && m.includes("NMR 2. carbon") && m.includes("Figure S1. control")
    && m.includes("Table 8 shows yields.") && m.includes("NMR X-ray analysis"), "typed placeholders, manual subnumbers, formatting and prose");
  const model = await page.evaluate(() => rw.test.exportModel());
  const fields = model.blocks.filter(b => b.t === "caption");
  ok(fields.map(b => b.seq).join() === "Scheme,Scheme,Scheme,Table,NMR,NMR,Figure_S" && fields[1].special
    && fields[3].table && !fields[4].table && fields[5].num[0].text === "2", "Word gets the same series, table ownership and literal manual label");
  fs.writeFileSync(path.join(DOC, "caption-series-model.json"), JSON.stringify(model));
  await load(m, []);
  ok(await md() === m, "saving and reopening numbered Markdown is idempotent");
  await page.evaluate(() => { const v = rw.test.view(), p = rw.test.find("Scheme 2.") + 7;
    v.dispatch(v.state.tr.insertText("9", p, p + 1)); rw.test.selectText(p, p); });
  await page.click('[data-tb="renumber"]');
  ok((await md()).includes("Scheme 2. beta"), "the toolbar updates a label even while its cursor is active");

  await load("schemeX first\n\nscheme 1a manual\n\n" + fig("a", "ChemDraw", "schemeX sample")
    + fig("b", "Mnova", "NMRX proton") + "`SchemeX example`\n", [obj("a", "ChemDraw"), obj("b", "Mnova")]);
  g = await groups();
  ok(g[0].name === "sample" && g[1].name === "proton" && (await md()).includes("`SchemeX example`"),
    "an independent subcaption before adjacent structures and spectra does not rename their files; inline code stays literal");

  await load("# Test\n", []);
  for (const [id, kind, extra] of [["a", "Image", { pastedPicture: true }], ["b", "Mnova", {}], ["c", "Image", {}]]) {
    await page.evaluate((markdown, object) => rw.handle({ type: "insertFigure", markdown, objects: [object] }),
      fig(id, kind, "**Figure 7.** " + id), obj(id, kind, extra));
  }
  g = await groups(); m = await md();
  ok(m.includes("**Scheme 1.** a") && m.includes("**NMR 1.** b") && m.includes("**Figure 1.** c"), "clipboard pictures, spectra and imported images choose separate defaults");
  await page.evaluate(id => rw.test.figureMenu(id, 30, 40), ID.c);
  await page.click('[data-item="series-Scheme"]');
  await page.evaluate(id => rw.test.dragFigure(id, 1), ID.c);
  await sleep(850);
  const renamed = await page.evaluate(() => rw.test.figureCaptions());
  ok(renamed.find(c => c.id === ID.c)?.caption === "Scheme 1" && renamed.find(c => c.id === ID.a)?.caption === "Scheme 2"
    && renamed.find(c => c.id === ID.c)?.name === "c", "changing series and dragging updates numbers while the name stays with its object");

  await load("# Test\n\nend\n", []);
  await page.evaluate(() => { const p = rw.test.find("end"); rw.test.selectText(p, p); rw.test.insertTable(2, 2); rw.flush(); });
  ok((await md()).includes("**Table 1.**"), "a new table gets an editable numbered title");
  await page.evaluate(() => rw.test.tableCmd("deleteTable"));
  ok(!(await md()).includes("Table 1."), "deleting the table removes its title");
  await load("# Test\n\nTableX conditions\n", []);
  await page.evaluate(() => { const p = rw.test.find("conditions"); rw.test.selectText(p, p); rw.test.insertTable(2, 2); rw.flush(); });
  ok((await md()).match(/Table \d+\./g)?.length === 1, "inserting under an existing table caption reuses it");

  console.log("errors: " + JSON.stringify(errors));
  ok(errors.length === 0, "no browser exceptions or missing project resources");
  console.log(fails ? fails + " FAILED" : "ALL PASSED");
  await browser.close();
})();
