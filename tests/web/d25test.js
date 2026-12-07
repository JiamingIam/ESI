// D25: tables (rows, columns, borders, three-line), figure alignment, structures laid over spectra, paragraph
// alignment, table of contents / list of figures / page break, export model.
const puppeteer = require(process.env.PUPPETEER_CORE || "puppeteer-core");
const fs = require("fs"), path = require("path");
const APP = process.argv[2], DOC = process.argv[3], SHOTS = process.argv[4] || "";
const types = { ".js": "application/javascript", ".css": "text/css", ".html": "text/html", ".png": "image/png" };
function serve(root, url) { const u = new URL(url); const f = path.join(root, decodeURIComponent(u.pathname)); if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return { status: 404, body: "nf" }; return { status: 200, contentType: types[path.extname(f)] || "application/octet-stream", body: fs.readFileSync(f) }; }
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) { fails++; process.exitCode = 1; } };
const ID = { a: "aaaaaaaa-1111-4111-8111-111111111111", b: "bbbbbbbb-2222-4222-8222-222222222222", c: "cccccccc-3333-4333-8333-333333333333" };
const DIR = { a: "Figure-2_aaaaaaaa", b: "Figure-3_bbbbbbbb", c: "Figure-4_cccccccc" };
const fig = (k, kind, cap, extra) => "<!-- rw-object id=" + ID[k] + " kind=" + kind + (extra || "") + " file=X/" + k + ".x -->\n\n![F (" + kind + ")](.rw/objects/" + DIR[k] + "/preview.png \"rw:" + ID[k] + "\")\n\n" + (cap ? cap + "\n\n" : "");
const obj = (k, kind, extra) => Object.assign({ id: ID[k], src: ".rw/objects/" + DIR[k] + "/preview.png", v: "v" + k, pages: 1, kind, caption: "" }, extra || {});
const PNG = fs.readFileSync(require("path").join(__dirname, "fig.png"));
(async () => {
  for (const k of Object.keys(DIR)) { const d = path.join(DOC, ".rw/objects", DIR[k]); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, "preview.png"), PNG); }
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: "new", args: ["--no-sandbox"] });
  const page = await browser.newPage(); await page.setViewport({ width: 1000, height: 1100 });
  const errors = []; page.on("pageerror", e => errors.push(e.message)); page.on("console", m => { if (m.type() === "error") errors.push("console: " + m.text()); });
  await page.setRequestInterception(true);
  page.on("request", r => { const u = r.url(); if (u.startsWith("https://rw-app.example/")) return r.respond(serve(APP, u)); if (u.startsWith("https://rw-doc.example/")) return r.respond(serve(DOC, u)); if (u.startsWith("data:")) return r.continue(); errors.push("EXTERNAL " + u); r.abort(); });
  await page.goto("https://rw-app.example/index.html");
  await page.waitForFunction(() => window.rw && window.rw.outbox.some(m => m.type === "ready"));
  async function load(md, objects, extra) {
    await page.evaluate((m, o, x) => { window.rw.outbox.length = 0; window.rw.handle(Object.assign({ type: "load", markdown: m, docBase: "https://rw-doc.example/", objects: o, lang: "zh", names: true }, x || {})); }, md, objects, extra || {});
    await page.waitForFunction(() => window.rw.outbox.some(m => m.type === "loaded"));
    await sleep(300);
  }
  const md = () => page.evaluate(() => rw.getMarkdown());
  const sent = (type) => page.evaluate((t) => rw.outbox.filter(m => m.type === t), type);
  const shot = async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + ".png") }); };
  const cursorIn = (text, off) => page.evaluate((t, o) => { const f = rw.test.find(t); rw.test.selectText(f + (o || 0), f + (o || 0)); }, text, off);
  const tcmd = (c, a) => page.evaluate((c, a) => rw.test.tableCmd(c, a), c, a);
  const cellStyles = () => page.evaluate(() => Array.from(document.querySelectorAll(".ProseMirror table tr")).map((tr) => Array.from(tr.children).map((c) => { const s = getComputedStyle(c); return [s.borderTopWidth, s.borderTopStyle, s.borderBottomWidth, s.borderBottomStyle, s.borderLeftStyle].join(" "); })));

  await load("", [], { welcome: true, readOnly: true, lang: "en" });
  ok(await page.$eval("#recent-empty", el => !el.hidden && el.textContent.includes("Manuscripts")) &&
    await page.$(".ProseMirror") === null, "fresh home shows the empty history without starting a document editor");
  await page.click('[data-command="newOutline"]');
  await page.focus('[data-command="newProject"]'); await page.keyboard.press("Enter");
  await page.click('[data-command="openProject"]');
  ok((await sent("command")).map(m => m.name).join(",") === "newOutline,newProject,openProject",
    "welcome actions reach the desktop new-outline, blank-project and open dialogs");
  const recent = ["C:\\第 A 组\\Sample & SI.md", "C:\\第 B 组\\Sample & SI.md"];
  await load("", [], { welcome: true, readOnly: true, recentDocuments: recent, gen: 17 });
  const rows = await page.$$eval("#recent-documents li", els => els.map(el => el.innerText));
  ok(rows.length === 2 && rows[0].includes("第 A 组") && rows[1].includes("第 B 组") &&
    await page.$eval("#recent-title", el => el.textContent === "最近文稿"), "recent manuscripts show their folders and preserve recency order");
  await page.focus('[data-command="openRecent"]'); await page.keyboard.press("Enter");
  await page.click('#recent-documents li:nth-child(2) [data-command="forgetRecent"]');
  const recentCommands = await sent("command");
  ok(recentCommands.length === 2 && recentCommands[0].path === recent[0] && recentCommands[0].name === "openRecent" &&
    recentCommands[1].path === recent[1] && recentCommands[1].name === "forgetRecent" && recentCommands[1].gen === 17,
    "opening and removing history entries use the exact document path and current page");
  await load("Read-only document", [], { readOnly: true });
  ok(await page.$eval("#project-home", el => el.hidden) && (await md()).includes("Read-only document"),
    "a read-only document remains visible separately from the welcome actions");

  // ---- 1. tables: a new table of a chosen size, rows and columns, borders
  await load("# t\n\nbefore\n\nafter\n", []);
  await cursorIn("before", 6);
  await page.click('.rw-toolbar [data-tb="table"]'); await sleep(150);
  ok(!!(await page.$(".rw-table-grid")), "the table button opens the size picker");
  await shot("01-table-grid");
  await page.hover('.rw-grid-cell[data-r="4"][data-c="3"]'); await sleep(50);
  const gl = await page.evaluate(() => document.querySelector(".rw-grid-label").textContent);
  await page.click('.rw-grid-cell[data-r="4"][data-c="3"]'); await sleep(200);
  let m = await md();
  ok(gl === "4 行 × 3 列" && (m.match(/^\|.*\|$/gm) || []).length === 5, "4 × 3 chosen: a table with a header row and 3 more rows:\n" + m);
  ok(await page.evaluate(() => !document.querySelector(".rw-tb-table").hidden), "with the cursor in the table, the table tools appear");
  await page.keyboard.type("Entry"); await page.keyboard.press("Tab"); await page.keyboard.type("Yield");
  await page.evaluate(() => { const f = rw.test.find("Yield"); rw.test.selectText(f, f); });
  await page.click('.rw-toolbar [data-tb="t-colRight"]'); await sleep(100);
  await page.click('.rw-toolbar [data-tb="t-rowAbove"]'); await sleep(100);
  let info = await page.evaluate(() => rw.test.tableInfo());
  m = await md();
  ok(info.R === 5 && info.C === 4 && /^\| *\| *\| *\| *\|\n\|[ :|-]+\|\n\| *Entry *\| *Yield *\|/m.test(m), "column added on the right and a row above the header (the new row is the header):\n" + m);
  await tcmd("deleteRow"); m = await md();
  ok(/^\| *Entry *\| *Yield *\|/m.test(m) && (await page.evaluate(() => rw.test.tableInfo())).R === 4, "deleting that row: the old header is the header again:\n" + m);
  await tcmd("deleteCol"); info = await page.evaluate(() => rw.test.tableInfo());
  ok(info.C === 3, "column deleted");
  // three-line table
  await page.click('.rw-toolbar [data-tb="t-style-three"]'); await sleep(150);
  m = await md();
  ok(m.indexOf("<!-- rw-table top=2 header=1 bottom=2 rows=0 left=0 right=0 cols=0 -->\n\n|") >= 0, "三线表: written in the hidden line before the table:\n" + m);
  let st = await cellStyles();
  ok(st[0][0].startsWith("2px solid 1px solid") && st[1][0].startsWith("1px solid") && st[2][0].startsWith("1px dashed") && st[3][0].indexOf("2px solid") > 0 && st[0][0].endsWith("dashed"),
    "three-line table drawn: thick top, thin under the header, thick bottom, guides elsewhere " + JSON.stringify(st.map(r => r[0])));
  await shot("02-three-line");
  // borders on the selected cell: bottom line, then pressed again
  await page.evaluate(() => { const f = rw.test.find("Entry"); rw.test.selectText(f, f); });
  await tcmd("borders", { kind: "right", pen: 1 }); m = await md();
  ok(/<!-- rw-table top=2 header=1 bottom=2 rows=0 left=0 right=0 cols=0 v1=1 -->/.test(m), "right border of the first column: one vertical line:\n" + m.split("\n").find(l => l.indexOf("rw-table") >= 0));
  await tcmd("borders", { kind: "right", pen: 1 }); m = await md();
  ok(/v1=0/.test(m), "pressed again: the line goes away");
  await tcmd("borders", { kind: "grid" }); m = await md();
  ok(m.indexOf("rw-table") < 0, "grid (the default) needs no hidden line");
  await tcmd("borders", { kind: "outside" });
  await tcmd("borders", { kind: "bottom", pen: 2 }); m = await md();
  ok(/top=1 header=2 bottom=1/.test(m), "a thick line under the header row: " + m.split("\n").find(l => l.indexOf("rw-table") >= 0));
  // alignment of a column
  await page.click('.rw-toolbar [data-tb="t-align-center"]'); await sleep(100); m = await md();
  ok(/^\| *:-+: *\|/m.test(m), "the first column centred (Markdown :---:)");
  // the minimum
  await tcmd("deleteRow"); await tcmd("deleteRow");
  const r3 = await tcmd("deleteRow");
  ok(r3 === "table_min_rows", "a table keeps its header and one row (" + r3 + ")");
  // right-click in a table
  const cr = await page.evaluate(() => { const c = document.querySelector(".ProseMirror td"); const r = c.getBoundingClientRect(); return { x: r.left + 5, y: r.top + r.height / 2 }; });
  await page.mouse.click(cr.x, cr.y, { button: "right" }); await sleep(150);
  let menu = await page.evaluate(() => Array.from(document.querySelectorAll(".rw-menu .rw-chip")).map((c) => c.getAttribute("data-item")));
  ok(["t-rowAbove", "t-colRight", "t-deleteRow", "t-deleteTable", "b-top", "b-three", "ta-center"].every((k) => menu.includes(k)), "right-click in a table: insert, delete, borders, styles, align " + JSON.stringify(menu));
  await shot("03-table-menu");
  await page.click('.rw-menu [data-item="t-deleteTable"]'); await sleep(150); m = await md();
  ok(m.indexOf("|") < 0 && m.indexOf("rw-table") < 0 && m.indexOf("before") >= 0 && m.indexOf("after") >= 0, "删除表格 removes it with its hidden line:\n" + m);
  // a hidden line whose table is gone is removed
  await load("# t\n\n<!-- rw-table top=2 header=1 bottom=2 rows=0 left=0 right=0 cols=0 -->\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\nend\n", []);
  await page.evaluate(() => { const v = rw.test.view(); const f = rw.test.find("a"); rw.test.selectText(f - 6, v.state.doc.content.size - 5); });
  await page.keyboard.press("Backspace"); await sleep(100);
  m = await md();
  ok(m.indexOf("rw-table") < 0, "deleting a table with the mouse removes its hidden line too:\n" + m);

  // ---- 2. figures: alignment, structures over spectra
  const doc2 = "# t\n\nintro\n\n" + fig("a", "Mnova", "**Figure 1.** S2-H") + "end\n";
  const objs2 = [obj("a", "Mnova", { name: "S2-H" }), obj("b", "ChemDraw", { name: "SM-1" })];
  await load(doc2, [objs2[0]]);
  await page.evaluate((id) => rw.test.setAlign(id, "center"), ID.a); await sleep(100);
  m = await md();
  const ta = await page.evaluate((id) => { const f = document.querySelector('.rw-figure[data-rw-id="' + id + '"]'); const caps = Array.from(document.querySelectorAll(".ProseMirror p")).filter((p) => p.textContent.indexOf("Figure 1.") === 0); return [getComputedStyle(f.parentElement).textAlign, caps.length ? getComputedStyle(caps[0]).textAlign : ""]; }, ID.a);
  ok(m.indexOf("id=" + ID.a + " kind=Mnova align=center file=") >= 0 && ta[0] === "center" && ta[1] === "center", "居中: in the identity line; figure and caption centred " + JSON.stringify(ta));
  // The desktop sends this message after a ChemDraw clipboard object has been captured.
  await cursorIn("end", 3);
  await page.evaluate((markdown, object) => rw.handle({ type: "insertFigure", markdown, objects: [object] }),
    fig("b", "ChemDraw", "**Scheme 1.** SM-1", " width=10%"), objs2[1]);
  await sleep(150);
  const standaloneWidth = await page.$eval('.rw-figure[data-rw-id="' + ID.b + '"]', (el) => el.style.width);
  ok(standaloneWidth === "10%" && (await md()).includes("id=" + ID.b + " kind=ChemDraw width=10%"),
    "the pasted ChemDraw figure is visibly 10% of the text width and saves that width");
  // the structure onto the spectrum (right-click: lay over the figure above)
  let bx = await (await page.$('.rw-figure[data-rw-id="' + ID.b + '"] img')).boundingBox();
  await page.mouse.click(bx.x + 20, bx.y + 20, { button: "right" }); await sleep(150);
  menu = await page.evaluate(() => Array.from(document.querySelectorAll(".rw-menu [data-item]")).map((c) => c.getAttribute("data-item")));
  ok(menu.includes("overlay-up") && menu.includes("align-center"), "the structure's menu offers alignment and laying it over the spectrum " + JSON.stringify(menu));
  await page.click('.rw-menu [data-item="overlay-up"]'); await sleep(250);
  m = await md();
  const order = [m.indexOf("rw-object id=" + ID.a), m.indexOf("rw:" + ID.a), m.indexOf("**Figure 1.**"), m.indexOf("rw-object id=" + ID.b), m.indexOf("rw:" + ID.b), m.indexOf("end")];
  ok(order.every((v, i) => v >= 0 && (i === 0 || v > order[i - 1])) && m.indexOf("Scheme 1") < 0 && /id=bbbbbbbb-2222-4222-8222-222222222222 kind=ChemDraw over=aaaaaaaa-1111-4111-8111-111111111111 x=86 y=4 width=10% file=/.test(m),
    "laid over: after the spectrum's caption, its own caption gone, over/x/y/width in its line:\n" + m);
  let ovBox = await page.evaluate((a, b) => { const base = document.querySelector('.rw-figure[data-rw-id="' + a + '"]'); const ov = base.querySelector('.rw-ov[data-ov-id="' + b + '"]'); const hidden = document.querySelector('.rw-figure[data-rw-id="' + b + '"]'); if (!ov) return null; const r = ov.getBoundingClientRect(), R = base.getBoundingClientRect(); return { x: Math.round((r.left - R.left) / R.width * 100), w: Math.round(r.width / R.width * 100), hiddenShown: hidden ? hidden.getBoundingClientRect().height > 0 : false }; }, ID.a, ID.b);
  ok(ovBox && ovBox.x === 86 && ovBox.w === 10 && !ovBox.hiddenShown, "drawn at 10% on the spectrum's top right, the separate picture hidden " + JSON.stringify(ovBox));
  await shot("04-overlay");
  const groups = await page.evaluate(() => rw.test.groupsFull());
  ok(groups.length === 1 && groups[0].overlays.length === 1 && groups[0].overlays[0] === ID.b, "one figure group with the structure in it " + JSON.stringify(groups));
  // drag it
  const ob = await (await page.$('.rw-ov[data-ov-id="' + ID.b + '"]')).boundingBox();
  const base = await (await page.$('.rw-figure[data-rw-id="' + ID.a + '"]')).boundingBox();
  await page.mouse.move(ob.x + ob.width / 2, ob.y + ob.height / 2); await page.mouse.down();
  await page.mouse.move(ob.x + ob.width / 2 - base.width * 0.5, ob.y + ob.height / 2 + base.height * 0.2, { steps: 8 }); await page.mouse.up(); await sleep(150);
  m = await md();
  const xy = /over=\S+ x=([\d.]+) y=([\d.]+)/.exec(m);
  ok(xy && Math.abs(Number(xy[1]) - 36) <= 2 && Math.abs(Number(xy[2]) - 24) <= 3, "dragged to the left and down: x, y follow (" + (xy && xy.slice(1)) + ")");
  // resize by the corner
  await page.hover('.rw-ov[data-ov-id="' + ID.b + '"]'); await sleep(50);
  const g2 = await (await page.$('.rw-ov[data-ov-id="' + ID.b + '"] .rw-resize')).boundingBox();
  await page.mouse.move(g2.x + 5, g2.y + 5); await page.mouse.down(); await page.mouse.move(g2.x + 5 + base.width * 0.1, g2.y + 20, { steps: 5 }); await page.mouse.up(); await sleep(150);
  m = await md();
  const wv = /over=\S+ x=\S+ y=\S+ width=(\d+)%/.exec(m);
  ok(wv && Math.abs(Number(wv[1]) - 20) <= 2, "resized by its corner: width " + (wv && wv[1]) + "%");
  // double-click edits it on the left
  await page.evaluate(() => { rw.outbox.length = 0; });
  const ob2 = await (await page.$('.rw-ov[data-ov-id="' + ID.b + '"]')).boundingBox();
  await page.mouse.click(ob2.x + ob2.width / 2, ob2.y + ob2.height / 2, { count: 2, clickCount: 2 }); await sleep(100);
  let op = await sent("openObject");
  ok(op.length >= 1 && op[op.length - 1].id === ID.b, "double-click opens the structure (ChemDraw) " + JSON.stringify(op));
  // editing state shows on it
  await page.evaluate((id) => rw.handle({ type: "objectState", id, state: "editing" }), ID.b); await sleep(50);
  ok(await page.evaluate((id) => document.querySelector('.rw-ov[data-ov-id="' + id + '"]').classList.contains("rw-editing"), ID.b), "being edited: marked on the spectrum");
  await page.evaluate((id) => rw.handle({ type: "objectState", id, state: "idle" }), ID.b);
  // right-click on it
  await page.mouse.click(ob2.x + 4, ob2.y + 4, { button: "right" }); await sleep(150);
  menu = await page.evaluate(() => Array.from(document.querySelectorAll(".rw-menu [data-item]")).map((c) => c.getAttribute("data-item")));
  ok(menu.includes("detach") && menu.includes("edit") && menu.includes("delete-overlay"), "its own menu: edit, size, take off, delete " + JSON.stringify(menu));
  await shot("05-overlay-menu");

  const overlaySelector = '.rw-ov[data-ov-id="' + ID.b + '"]';
  const overlayWidths = () => page.$eval(overlaySelector, (el) => {
    const spectrumWidth = el.parentElement.getBoundingClientRect().width;
    return [el, el.querySelector("img")].map((node) => Math.round(node.getBoundingClientRect().width / spectrumWidth * 100));
  });
  const overlayMarker = (markdown) => markdown.split("\n").find((line) => line.includes("rw-object id=" + ID.b));
  for (const width of [30, 15]) {
    if (width === 15) await page.click(overlaySelector, { button: "right" });
    await page.click('.rw-menu [data-item="size-' + width + '"]');
    const shown = await overlayWidths();
    ok(overlayMarker(await md())?.includes("width=" + width + "%") && shown.every((value) => value === width),
      "the size menu immediately shows the pasted overlay at " + width + "% of the spectrum (frame and image: " + shown.join("%, ") + "%)");
  }
  await page.click('.rw-toolbar [data-tb="undo"]');
  ok(overlayMarker(await md())?.includes("width=30%") && (await overlayWidths()).every((value) => value === 30),
    "undo restores the overlay's previous displayed and saved width");
  await page.click('.rw-toolbar [data-tb="redo"]');
  await page.evaluate(() => rw.handle({ type: "flush" }));
  const savedOverlay = (await sent("changed")).at(-1)?.markdown;
  ok(savedOverlay && overlayMarker(savedOverlay)?.includes("width=15%") && (await overlayWidths()).every((value) => value === 15),
    "redo restores the new size and sends it to the desktop save path");
  if (savedOverlay) await load(savedOverlay, objs2);
  const reopenedOverlay = await page.evaluate(() => rw.test.exportModel().blocks.find((block) => block.kind === "Mnova")?.overlays[0]);
  ok(reopenedOverlay?.id === ID.b && reopenedOverlay.width === 15 && (await overlayWidths()).every((value) => value === 15) &&
    reopenedOverlay.x === Number(xy?.[1]) && reopenedOverlay.y === Number(xy?.[2]),
    "reopening and Word export retain the overlay's chosen size and position");

  const customOverlay = async (value) => {
    await page.click(overlaySelector, { button: "right" });
    await page.click('.rw-menu [data-item="size-custom"]');
    await page.$eval(".rw-dialog input", (input, text) => { input.value = text; }, value);
    await page.keyboard.press("Enter");
  };
  for (const [value, width] of [["10", 10], ["23%", 23], ["23,5%", 23.5], ["115", 115]]) {
    await customOverlay(value);
    const actual = await page.$eval(overlaySelector, (el) => el.style.width);
    const model = await page.evaluate(() => rw.test.exportModel(false).blocks.find((block) => block.kind === "Mnova").overlays[0]);
    ok(actual === width + "%" && model.width === width && overlayMarker(await md()).includes("width=" + width + "%"),
      "custom overlay width " + value + " appears in the editor, Markdown and Word model");
  }
  await customOverlay("0%");
  ok(await page.$eval(".rw-dialog input", (input) => !input.validity.valid) &&
    overlayMarker(await md()).includes("width=115%"), "invalid custom widths keep the current size and leave the dialog open");
  await page.keyboard.press("Escape");
  await page.click('.rw-toolbar [data-tb="undo"]');
  const fractional = await md();
  ok(overlayMarker(fractional).includes("width=23.5%"), "custom overlay width has its own undo step");
  await load(fractional, objs2);
  ok(await page.$eval(overlaySelector, (el) => el.style.width) === "23.5%", "the fractional overlay width survives reopening");

  const mixedOverlay = fractional.split("\n").map((line) => line.includes('"rw:' + ID.b + '"') ? line + " **Spectrum note.**" : line).join("\n");
  await load(mixedOverlay, objs2);
  const mixedBlocks = await page.evaluate(() => rw.test.exportModel(false).blocks);
  const repairedOverlay = await md();
  ok(mixedBlocks.some((block) => block.kind === "Mnova" && block.overlays[0]?.width === 23.5) &&
    mixedBlocks.some((block) => block.t === "p" && block.runs.some((run) => run.b && run.text.includes("Spectrum note."))) &&
    /\n\n(?:&#x20;| )*\*\*Spectrum note\.\*\*/.test(repairedOverlay), "text on the overlay line becomes a visible paragraph and keeps its Word formatting");
  await load(fractional, objs2);

  // deleting the spectrum takes the structure too; undo brings both back
  await page.evaluate((id) => { rw.test.selectFigure(id); }, ID.a);
  await page.keyboard.press("Backspace"); await sleep(150);
  m = await md();
  ok(m.indexOf(ID.a) < 0 && m.indexOf(ID.b) < 0, "deleting the spectrum deletes the structure on it:\n" + m);
  await page.keyboard.down("Control"); await page.keyboard.press("KeyZ"); await page.keyboard.up("Control"); await sleep(200);
  m = await md();
  ok(m.indexOf("over=" + ID.a) > 0 && m.indexOf("rw:" + ID.a) > 0, "undo brings both back");
  // copy the spectrum: the copy has its own structure
  const sl = await page.evaluate(() => { const f = rw.test.figureSlice(0); return f; });
  ok(!!sl, "copy source ready");
  await page.evaluate((id) => rw.test.detachOverlay(id), ID.b); await sleep(150);
  m = await md();
  ok(m.indexOf("over=") < 0 && m.indexOf("rw:" + ID.b) > 0 && (await page.evaluate(() => rw.test.groupsFull())).length === 2, "taken off: a figure of its own again (without caption)");
  // dropping a figure onto another figure lays it over that one
  await page.evaluate((id) => rw.test.selectFigure(id), ID.b);
  const src = await (await page.$('.rw-figure[data-rw-id="' + ID.b + '"] img')).boundingBox();
  const dst = await (await page.$('.rw-figure[data-rw-id="' + ID.a + '"] img')).boundingBox();
  await page.setDragInterception(true);
  await page.mouse.dragAndDrop({ x: src.x + src.width / 2, y: src.y + src.height / 2 }, { x: dst.x + dst.width * 0.2, y: dst.y + dst.height * 0.3 }, { delay: 100 });
  await sleep(300);
  await page.setDragInterception(false);
  m = await md();
  ok(/over=aaaaaaaa-1111-4111-8111-111111111111/.test(m), "a figure dropped onto the spectrum is laid over it:\n" + m.split("\n").filter(l => l.indexOf(ID.b) >= 0).join("\n"));

  // ---- 3. paragraph alignment
  await load("# Title\n\nA paragraph.\n\n## Results\n\ntext\n", []);
  await cursorIn("A paragraph", 2);
  await page.evaluate(() => rw.test.align("center")); await sleep(100);
  m = await md();
  let pa = await page.evaluate(() => getComputedStyle(Array.from(document.querySelectorAll(".ProseMirror p")).find(p => p.textContent.indexOf("A paragraph") === 0)).textAlign);
  ok(m.indexOf("A paragraph.<!-- rw-align center -->") >= 0 && pa === "center", "居中 a paragraph: a hidden mark at its end, shown centred (" + pa + "):\n" + m);
  ok((await page.evaluate(() => rw.test.currentAlign())) === "center", "the toolbar knows it is centred");
  await page.evaluate(() => rw.test.align("right")); m = await md();
  ok(m.indexOf("A paragraph.<!-- rw-align right -->") >= 0 && m.indexOf("rw-align center") < 0, "changed to right");
  await page.evaluate(() => rw.test.align("left")); m = await md();
  ok(m.indexOf("rw-align") < 0, "left (the default) removes the mark");
  await cursorIn("Results", 1);
  await page.click('.rw-toolbar [data-tb="align"]'); await sleep(100);
  await page.click('.rw-drop-menu [data-item="align-center"]'); await sleep(100);
  m = await md();
  ok(m.indexOf("## Results <!-- rw-align center -->") >= 0 || m.indexOf("## Results<!-- rw-align center -->") >= 0, "a heading centred from the toolbar:\n" + m);

  // ---- 4. table of contents, list of figures, page break
  await load("# SI-1\n\nstart\n\n## General information\n\ntext\n\n### Materials\n\ntext\n\n## Spectra\n\n" + fig("a", "Mnova", "**Figure S1.** ¹H NMR of 2a") + "end\n", [obj("a", "Mnova", { name: "x" })]);
  await cursorIn("start", 5);
  await page.click('.rw-toolbar [data-tb="insert"]'); await sleep(100);
  const ins = await page.evaluate(() => Array.from(document.querySelectorAll(".rw-drop-menu [data-item]")).map((b) => b.getAttribute("data-item")));
  ok(["files", "table", "toc", "figures", "pagebreak", "math", "link"].every((k) => ins.includes(k)), "插入 menu: " + JSON.stringify(ins));
  await shot("06-insert-menu");
  await page.click('.rw-drop-menu [data-item="toc"]'); await sleep(200);
  m = await md();
  const toc = await page.evaluate(() => { const t = document.querySelector(".rw-toc"); return t ? Array.from(t.querySelectorAll(".rw-toc-entry")).map((e) => e.className.replace("rw-toc-entry ", "") + ":" + e.textContent) : null; });
  ok(m.indexOf("start\n\n<!-- rw-toc -->\n\n## General") >= 0 && JSON.stringify(toc) === JSON.stringify(["rw-toc-l1:General information", "rw-toc-l2:Materials", "rw-toc-l1:Spectra"]),
    "目录 inserted after the paragraph; it lists the headings (not the title) " + JSON.stringify(toc));
  await page.evaluate(() => { const v = rw.test.view(), sc = v.state.schema; v.dispatch(v.state.tr.insert(v.state.doc.content.size, sc.nodes.paragraph.create(null, sc.text("New section")))); });
  await page.evaluate(() => { const f = rw.test.find("New section"); rw.test.selectText(f, f); });
  await page.evaluate(() => rw.test.call("heading", 2)); await sleep(150);
  const toc2 = await page.evaluate(() => Array.from(document.querySelectorAll(".rw-toc .rw-toc-entry")).map((e) => e.textContent));
  ok(toc2[toc2.length - 1] === "New section", "a new heading shows up in it at once " + JSON.stringify(toc2));
  await page.evaluate(() => { const e = Array.from(document.querySelectorAll(".rw-toc .rw-toc-entry")).find((x) => x.textContent === "Materials"); e.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); });
  await sleep(100);
  ok(await page.evaluate(() => rw.test.view().state.selection.$from.parent.textContent === "Materials"), "clicking an entry goes to that heading");
  await page.evaluate(() => rw.test.insert("figures")); await sleep(150);
  const lof = await page.evaluate(() => Array.from(document.querySelectorAll('.rw-toc[data-kind="figures"] .rw-toc-entry')).map((e) => e.textContent));
  ok(JSON.stringify(lof) === JSON.stringify(["Figure S1. ¹H NMR of 2a"]), "图表目录 lists the captions " + JSON.stringify(lof));
  await page.evaluate(() => rw.test.insert("pagebreak")); await sleep(100);
  m = await md();
  ok(m.indexOf("<!-- rw-pagebreak -->") >= 0 && !!(await page.$(".rw-pagebreak")), "分页符 inserted");
  await shot("07-toc");
  const pb = await (await page.$(".rw-pagebreak")).boundingBox();
  await page.mouse.click(pb.x + pb.width / 2, pb.y + pb.height / 2, { button: "right" }); await sleep(100);
  await page.click('.rw-menu [data-item="delete-widget"]'); await sleep(100);
  ok((await md()).indexOf("rw-pagebreak") < 0, "right-click → 删除分页符");

  // ---- 5. the export model
  await load("# SI-9\n\n<!-- rw-toc -->\n\n## Results\n\nC<sub>4</sub>H<sub>5</sub> is **bold**<!-- rw-align center -->\n\n" + fig("a", "Mnova", "**Figure S1.** ¹H NMR", " align=center width=80%") +
    "<!-- rw-object id=" + ID.b + " kind=ChemDraw over=" + ID.a + " x=60 y=5 width=25% file=X/b.cdx -->\n\n![S (ChemDraw)](.rw/objects/" + DIR.b + "/preview.png \"rw:" + ID.b + "\")\n\n" +
    "<!-- rw-table top=2 header=1 bottom=2 rows=0 left=0 right=0 cols=0 -->\n\n| Entry | Yield |\n| :-: | - |\n| 1 | 85% |\n\n<!-- rw-pagebreak -->\n\n- one\n- two\n", [obj("a", "Mnova"), obj("b", "ChemDraw")]);
  const model = await page.evaluate(() => rw.test.exportModel());
  const kinds = model.blocks.map((b) => b.t);
  ok(JSON.stringify(kinds) === JSON.stringify(["title", "toc", "h", "p", "fig", "caption", "table", "pagebreak", "list"]), "blocks in order: " + JSON.stringify(kinds));
  const p = model.blocks[3], f = model.blocks[4], c = model.blocks[5], t = model.blocks[6];
  ok(p.align === "center" && JSON.stringify(p.runs.slice(0, 4)) === JSON.stringify([{ text: "C" }, { text: "4", sub: 1 }, { text: "H" }, { text: "5", sub: 1 }]) && p.runs[p.runs.length - 1].b === 1, "paragraph runs with sub and bold, centred " + JSON.stringify(p));
  ok(f.width === 80 && f.align === "center" && f.overlays.length === 1 && f.overlays[0].x === 60 && f.overlays[0].width === 25 && f.overlays[0].kind === "ChemDraw" && /preview\.png$/.test(f.overlays[0].src),
    "figure with size, alignment and the structure on it " + JSON.stringify(f));
  ok(c.seq === "Figure_S" && c.num.map((r) => r.text).join("") === "1" && c.before.map((r) => r.text).join("") === "Figure S" && c.after.map((r) => r.text).join("") === ". ¹H NMR",
    "caption split for a numbered field " + JSON.stringify(c));
  ok(/top=2 header=1 bottom=2/.test(t.borders) && t.align[0] === "center" && t.rows.length === 2 && t.rows[1][1][0].text === "85%", "table with its lines and alignment " + JSON.stringify(t));
  // the export button sends it
  await page.click('.rw-toolbar [data-tb="export"]'); await sleep(100);
  await page.click('.rw-drop-menu [data-item="docx"]'); await sleep(100);
  const ex = await sent("export");
  ok(ex.length === 1 && ex[0].format === "docx" && ex[0].model.blocks.length === 9, "导出 → Word sends the model to the program");
  await page.evaluate(() => rw.handle({ type: "requestExport", format: "pdf" })); await sleep(100);
  const ex2 = await sent("export");
  ok(ex2.length === 2 && ex2[1].format === "pdf", "the program can ask for it (File menu)");
  // export details: a table's label line is its caption, an empty line stays, a figure without a size gives its shown width
  await load("# SI-10\n\nfirst\n\n<br />\n\nsecond\n\n" + fig("a", "Mnova", "**Figure S1.** spec") + "**Table S1.** Conditions.\n\n<!-- rw-table top=2 header=1 bottom=2 rows=0 left=0 right=0 cols=0 -->\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\n<br />\n", [obj("a", "Mnova")]);
  const m2 = await page.evaluate(() => rw.test.exportModel());
  const k2 = m2.blocks.map((b) => b.t);
  ok(JSON.stringify(k2) === JSON.stringify(["title", "p", "p", "p", "fig", "caption", "caption", "table"]), "empty line kept, empty end dropped, table caption: " + JSON.stringify(k2));
  const tc = m2.blocks[6], f2 = m2.blocks[4];
  ok(tc.table === true && tc.side === "above" && tc.seq === "Table_S" && tc.num.map((r) => r.text).join("") === "1" && m2.blocks[2].runs.length === 0, "table caption numbered like a figure caption " + JSON.stringify(tc));
  ok(f2.width === 0 && f2.shown > 10 && f2.shown <= 100, "a figure without a set size reports how wide it is shown: " + f2.shown + "%");

  // ---- 6. typing, Enter and pasting at the very start of a figure's line go into a new line above the figure
  await load("# T\n\nintro\n\n" + fig("a", "Mnova", "**Figure 1.** spec") + "end\n", [obj("a", "Mnova")]);
  await page.evaluate((id) => rw.test.caretBeforeFigure(id), ID.a);
  await page.keyboard.type("x"); await sleep(100);
  m = await md();
  let gs = await page.evaluate(() => rw.test.groups());
  ok(/intro\n\nx\n\n<!-- rw-object id=aaaa/.test(m) && gs.length === 1 && gs[0].label === "Figure 1.", "typed before a figure: a new line above it, the figure intact:\n" + m);
  await page.evaluate((id) => rw.test.caretBeforeFigure(id), ID.a);
  await page.keyboard.press("Enter"); await sleep(100);
  m = await md(); gs = await page.evaluate(() => rw.test.groups());
  ok(/\nx\n\n<br \/>\n\n<!-- rw-object id=aaaa/.test(m) && gs.length === 1, "Enter before a figure: an empty line above it:\n" + m);
  await page.evaluate((id) => rw.test.caretBeforeFigure(id), ID.a);
  await page.evaluate(() => { const v = rw.test.view(), dt = new DataTransfer(); dt.setData("text/plain", "## Pasted heading"); v.dom.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); });
  await sleep(150);
  m = await md(); gs = await page.evaluate(() => rw.test.groups());
  ok(/## Pasted heading\n\n<!-- rw-object id=aaaa/.test(m) && gs.length === 1 && gs[0].label === "Figure 1.", "pasted before a figure: above it, the figure intact:\n" + m);
  // a page break inserted in the line above a figure: the caret goes on in a new empty line, not in the figure
  await load("# T\n\nintro\n\n" + fig("a", "Mnova", "**Figure 1.** spec"), [obj("a", "Mnova")]);
  await cursorIn("intro", 5);
  await page.evaluate(() => rw.test.insert("pagebreak")); await sleep(100);
  await page.keyboard.type("y"); await sleep(100);
  m = await md();
  ok(/intro\n\n<!-- rw-pagebreak -->\n\ny\n\n<!-- rw-object id=aaaa/.test(m), "after a page break the typing goes into a new line before the figure:\n" + m);

  // Tab in the last cell adds a row (as in Word)
  await load("# T\n\n<!-- rw-table top=2 header=1 bottom=2 rows=0 left=0 right=0 cols=0 -->\n\n| A | B |\n| - | - |\n| 1 | 2 |\n", []);
  await page.evaluate(() => { const f = rw.test.find("2"); rw.test.selectText(f + 1, f + 1); });
  await page.keyboard.press("Tab"); await sleep(100);
  await page.keyboard.type("x"); await sleep(100);
  m = await md();
  ok(/\| 1 +\| 2 +\|\n\| x +\| +\|/.test(m) && /bottom=2/.test(m), "Tab in the last cell adds a row and goes to its first cell:\n" + m);

  // ---- 8. CH₂ reads several species in one word (Jenny's test "Fe3+NO3-Mg2+", 2026-11-15)
  const fm8 = await page.evaluate(() => ["Fe3+NO3-Mg2+", "Fe3+/Fe2+", "Ca2+-dependent", "Na+/K+-ATPase", "Cu2+(aq)", "1H/13C", "[M+Na]+", "N-Boc", "CH2-CH2", "MeOH/H2O"].map((t) => { const k = rw.test.formulaMarks(t); return t.split("").map((c, i) => (k[i] === "sub" ? "_" : k[i] === "sup" ? "^" : "") + c).join(""); }));
  ok(JSON.stringify(fm8) === JSON.stringify(["Fe^3^+NO_3^-Mg^2^+", "Fe^3^+/Fe^2^+", "Ca^2^+-dependent", "Na^+/K^+-ATPase", "Cu^2^+(aq)", "1H/13C", "[M+Na]^+", "N-Boc", "CH_2-CH_2", "MeOH/H_2O"]), "species in one word: " + JSON.stringify(fm8));
  await load("# T\n\nFe<sup>3+</sup>NO<sup>3-</sup>Mg<sup>2+</sup>\n", []);
  await page.evaluate(() => { const f = rw.test.find("Fe"); rw.test.selectText(f, f + 12); });
  const r8 = await page.evaluate(() => rw.test.applyFormula());
  m = await md();
  ok(r8 === "applied" && /Fe<sup>3\+<\/sup>NO<sub>3<\/sub><sup>-<\/sup>Mg<sup>2\+<\/sup>/.test(m), "CH₂ again on a line formatted by hand puts it right:\n" + m);

  // ---- 9. program shortcuts while typing: Ctrl+O / Ctrl+N go to the program, Ctrl+S saves, F5 / Ctrl+R do not reload
  await load("# T\n\nabc\n", []);
  await cursorIn("abc", 3);
  await page.evaluate(() => { window.__notReloaded = true; rw.outbox.length = 0; });
  await page.keyboard.down("Control"); await page.keyboard.press("o"); await page.keyboard.up("Control");
  await page.keyboard.down("Control"); await page.keyboard.press("n"); await page.keyboard.up("Control");
  await page.keyboard.type("d");
  await page.keyboard.down("Control"); await page.keyboard.press("s"); await page.keyboard.up("Control");
  await page.keyboard.press("F5");
  await page.keyboard.down("Control"); await page.keyboard.press("r"); await page.keyboard.up("Control");
  await sleep(300);
  const out9 = await page.evaluate(() => ({ cmds: rw.outbox.filter((x) => x.type === "command").map((x) => x.name), manualSave: rw.outbox.find((x) => x.type === "changed" && x.explicitSave), alive: window.__notReloaded === true }));
  ok(JSON.stringify(out9.cmds) === JSON.stringify(["openProject", "newProject"]), "Ctrl+O / Ctrl+N while typing go to the program: " + JSON.stringify(out9.cmds));
  ok(/abcd/.test(out9.manualSave?.markdown || ""), "Ctrl+S immediately sends the edited draft to the desktop");
  // D27: Ctrl+R is Word's "align right" now (and still no reload)
  ok(out9.alive && /^# T\n\nabcd(<!-- rw-align right -->)?\n?$/.test(await md()), "F5 / Ctrl+R do not reload the page, and no letters were typed by the shortcuts: " + JSON.stringify(await md()));

  // ---- 7. page breaks and contents lists are whole lines
  await load("# T\n\n## <!-- rw-pagebreak -->1. NMR spectra\n\ntext\n", []);
  m = await md();
  ok(/# T\n\n<!-- rw-pagebreak -->\n\n## 1\. NMR spectra\n\ntext/.test(m), "a page break sharing a line with a heading gets its own line again on opening:\n" + m);
  const ch7 = await sent("changed");
  ok(ch7.length >= 1 && /<!-- rw-pagebreak -->\n\n## 1\. NMR spectra/.test(ch7[ch7.length - 1].markdown), "the repaired document is sent to be saved right away");
  await load("# T\n\nabc\n\n<!-- rw-pagebreak -->\n\n" + fig("a", "Mnova", "**Figure 1.** spec"), [obj("a", "Mnova")]);
  await page.evaluate(() => { const v = rw.test.view(); let at = -1; v.state.doc.forEach((n, off) => { if (at < 0 && n.childCount === 1 && n.firstChild.type.name === "html" && /rw-pagebreak/.test(n.firstChild.attrs.value)) at = off + n.nodeSize - 1; }); rw.test.selectStart(); rw.test.selectText(at, at); });
  await page.keyboard.type("z"); await sleep(100);
  m = await md();
  ok(/abc\n\n<!-- rw-pagebreak -->\n\nz\n\n<!-- rw-object id=aaaa/.test(m) && !/pagebreak -->z/.test(m), "the caret never rests in the page-break line; typing goes after it:\n" + m);
  await page.evaluate(() => { const f = rw.test.find("z"); rw.test.selectText(f, f); });
  await page.keyboard.press("Backspace"); await sleep(100);
  m = await md();
  ok(m.indexOf("rw-pagebreak") < 0 && /abc\n\nz\n\n<!-- rw-object/.test(m), "Backspace at the start of the line after a page break removes the page break (as in Word):\n" + m);
  await page.evaluate(() => { const f = rw.test.find("abc"); rw.test.selectText(f + 3, f + 3); });
  await page.evaluate(() => rw.test.insert("toc")); await sleep(100);
  await page.evaluate(() => { const f = rw.test.find("abc"); rw.test.selectText(f + 3, f + 3); });
  await page.keyboard.press("Delete"); await sleep(100);
  m = await md();
  ok(m.indexOf("rw-toc") < 0 && /abc\n\nz/.test(m), "Delete at the end of the line before a contents list removes it:\n" + m);

  const exportState = await page.evaluate(async () => {
    await rw.load("# Export snapshot\n", { gen: 73, lang: "en", page: { paper: "A4", orientation: "portrait" } });
    rw.outbox.length = 0;
    rw.handle({ type: "requestExport", format: "pdf", gen: 72 });
    const ignored = !rw.outbox.some((item) => item.type === "export");
    rw.handle({ type: "requestExport", format: "pdf", gen: 73 });
    const request = rw.outbox.find((item) => item.type === "export");
    rw.test.setOrientation("landscape", true);
    const afterLayout = rw.exportView();
    rw.test.setOrientation("portrait", true);
    const afterRevert = rw.exportView();
    rw.handle({ type: "preview", id: "preview-fixture", src: "figure.png", v: "new-preview" });
    const afterPreview = rw.exportView();
    return { ignored, request, afterLayout, afterRevert, afterPreview };
  });
  ok(exportState.ignored && exportState.request?.gen === 73, "export requests are bound to the originating editor generation");
  ok(exportState.request?.page?.orientation === "portrait" && exportState.afterLayout.markdown === exportState.request.markdown &&
    exportState.afterLayout.layoutRevision !== exportState.request.layoutRevision, "PDF export snapshots capture page settings separately from Markdown");
  ok(exportState.afterRevert.layoutRevision !== exportState.request.layoutRevision, "editing and restoring layout still invalidates the original live print snapshot");
  ok(exportState.afterPreview.markdown === exportState.afterRevert.markdown &&
    exportState.afterPreview.layoutRevision !== exportState.afterRevert.layoutRevision, "a new figure preview invalidates the live print snapshot");

  console.log("errors: " + JSON.stringify(errors.filter(e => e.indexOf("404") < 0)));
  console.log(fails ? fails + " FAILED" : "ALL PASSED");
  await browser.close();
})();
