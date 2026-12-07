// ESI 0.2 (2026-11-16): a formula at the end of a sentence ("CH2.") is formatted after a short pause; page numbers
// (1, 2, 3 / S1, S2, S3 / none) and a header line in the page setup panel, kept with the project.
// Usage: node d28test.js <web/editor> <a temporary document folder>
const puppeteer = require(process.env.PUPPETEER_CORE || "puppeteer-core");
const fs = require("fs"), path = require("path");
const APP = process.argv[2], DOC = process.argv[3];
const types = { ".js": "application/javascript", ".css": "text/css", ".html": "text/html", ".png": "image/png" };
function serve(root, url) { const u = new URL(url); const f = path.join(root, decodeURIComponent(u.pathname)); if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return { status: 404, body: "nf" }; return { status: 200, contentType: types[path.extname(f)] || "application/octet-stream", body: fs.readFileSync(f) }; }
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) { fails++; process.exitCode = 1; } };
(async () => {
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: "new", args: ["--no-sandbox"] });
  const page = await browser.newPage(); await page.setViewport({ width: 1100, height: 900 });
  const errors = []; page.on("pageerror", e => errors.push(e.message));
  await page.setRequestInterception(true);
  page.on("request", r => { const u = r.url(); if (u.startsWith("https://rw-app.example/")) return r.respond(serve(APP, u)); if (u.startsWith("https://rw-doc.example/")) return r.respond(serve(DOC, u)); if (u.startsWith("data:")) return r.continue(); errors.push("EXTERNAL " + u); r.abort(); });
  await page.goto("https://rw-app.example/index.html");
  await page.waitForFunction(() => window.rw && window.rw.outbox.some(m => m.type === "ready"));
  async function load(md, extra) {
    await page.evaluate((m, x) => { window.rw.outbox.length = 0; window.rw.handle(Object.assign({ type: "load", markdown: m, docBase: "https://rw-doc.example/", objects: [], lang: "zh", names: true }, x || {})); }, md, extra || {});
    await page.waitForFunction(() => window.rw.outbox.some(m => m.type === "loaded"));
    await sleep(250);
  }
  const md = () => page.evaluate(() => rw.getMarkdown());
  const atEnd = () => page.evaluate(() => { const v = rw.test.view(); v.focus(); rw.test.selectText(v.state.doc.content.size - 1, v.state.doc.content.size - 1); });
  const line = (m) => m.split("\n").filter((l) => l.trim() && !l.startsWith("#"))[0] || "";

  // ---- 1. a formula at the end of a sentence
  await load("# T\n\nThe solvent was\n");
  await atEnd();
  await page.keyboard.type(" CH2Cl2.");
  await sleep(300);
  let m = await md();
  ok(m.indexOf("CH2Cl2.") >= 0, "right after the period nothing changes yet (a hydrate may follow): " + JSON.stringify(line(m)));
  await sleep(1000);
  m = await md();
  ok(m.indexOf("CH<sub>2</sub>Cl<sub>2</sub>.") >= 0, "after a short pause CH2Cl2. is formatted: " + JSON.stringify(line(m)));
  await page.keyboard.press("Control+z").catch(() => { });
  await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control");
  await sleep(200);
  m = await md();
  ok(m.indexOf("CH2Cl2.") >= 0, "Ctrl+Z takes the formatting back: " + JSON.stringify(line(m)));

  await load("# T\n\nThe salt\n");
  await atEnd();
  await page.keyboard.type(" CuSO4.5H2O ");
  await sleep(1200);
  m = await md();
  ok(m.indexOf("CuSO<sub>4</sub>·5H<sub>2</sub>O") >= 0, "typed on without a pause, CuSO4.5H2O is one formula: " + JSON.stringify(line(m)));

  await load("# T\n\nWe used it\n");
  await atEnd();
  await page.keyboard.type(" as in Fig.");
  await sleep(1300);
  m = await md();
  ok(m.indexOf("as in Fig.") >= 0 && m.indexOf("<sub>") < 0 && m.indexOf("<sup>") < 0, "a word that is not a formula stays as it is: " + JSON.stringify(line(m)));

  await load("# T\n\nwith 5\n");
  await atEnd();
  await page.keyboard.type(" mL H2O.");
  await page.evaluate(() => rw.test.setFormulaTyping ? rw.test.setFormulaTyping(true) : null);
  await sleep(150);
  await page.keyboard.type(" Then");
  await sleep(1200);
  m = await md();
  ok(m.indexOf("H<sub>2</sub>O. Then") >= 0, "the space after the period still formats at once: " + JSON.stringify(line(m)));

  // ---- 2. page numbers and header in the page setup panel
  await load("# T\n\ntext\n", { page: { paper: "A4", width: 21, height: 29.7, margins: { top: 2.54, bottom: 2.54, left: 2.54, right: 2.54 }, pageNumbers: "", header: "" } });
  await page.evaluate(() => rw.test.openPageSetup());
  await sleep(150);
  const ui = await page.evaluate(() => { const b = document.querySelector(".rw-page-setup"); const sels = b ? b.querySelectorAll("select") : []; return b ? { selects: sels.length, pn: sels[1] ? sels[1].value : null, opts: sels[1] ? [...sels[1].options].map((o) => o.value + "=" + o.textContent) : [], hd: !!b.querySelector(".rw-ps-text") } : null; });
  ok(ui && ui.selects === 2 && ui.pn === "" && ui.hd, "the panel has page numbers (1, 2, 3 chosen) and a header box: " + JSON.stringify(ui));
  ok(ui && ui.opts.join("|").indexOf("S=S1") >= 0, "S1, S2, S3 can be chosen: " + JSON.stringify(ui && ui.opts));
  await page.evaluate(() => { const s = document.querySelectorAll(".rw-page-setup select")[1]; s.value = "S"; s.dispatchEvent(new Event("change")); });
  await sleep(80);
  let ps = await page.evaluate(() => rw.outbox.filter((x) => x.type === "pageSetup").pop());
  ok(ps && ps.pageNumbers === "S" && ps.paper === "A4", "choosing S1, S2, S3 is sent to the program: " + JSON.stringify(ps && { pageNumbers: ps.pageNumbers, header: ps.header }));
  await page.click(".rw-page-setup .rw-ps-text");
  await page.keyboard.type("Supporting Information");
  await page.keyboard.press("Enter");
  await sleep(80);
  ps = await page.evaluate(() => rw.outbox.filter((x) => x.type === "pageSetup").pop());
  ok(ps && ps.header === "Supporting Information" && ps.pageNumbers === "S", "the header is sent too: " + JSON.stringify(ps && { pageNumbers: ps.pageNumbers, header: ps.header }));
  const kept = await page.evaluate(() => rw.test.page());
  ok(kept.pageNumbers === "S" && kept.header === "Supporting Information", "the page keeps both: " + JSON.stringify({ pageNumbers: kept.pageNumbers, header: kept.header }));
  // the reset button leaves page numbers and header alone? It resets paper and margins only.
  await page.evaluate(() => { const s = document.querySelectorAll(".rw-page-setup select")[1]; s.value = "none"; s.dispatchEvent(new Event("change")); });
  await sleep(80);
  ps = await page.evaluate(() => rw.outbox.filter((x) => x.type === "pageSetup").pop());
  ok(ps && ps.pageNumbers === "none", "no page numbers can be chosen: " + JSON.stringify(ps && ps.pageNumbers));
  await page.keyboard.press("Escape");
  // a project opened with them shows them
  await load("# T\n\nagain\n", { page: { paper: "Letter", width: 21.59, height: 27.94, margins: { top: 2, bottom: 2, left: 2, right: 2 }, pageNumbers: "S", header: "SI for paper X" } });
  await page.evaluate(() => rw.test.openPageSetup());
  await sleep(150);
  const ui2 = await page.evaluate(() => { const b = document.querySelector(".rw-page-setup"); return { pn: b.querySelectorAll("select")[1].value, hd: b.querySelector(".rw-ps-text").value, paper: b.querySelector("select").value }; });
  ok(ui2.pn === "S" && ui2.hd === "SI for paper X" && ui2.paper === "Letter", "opening a project shows its page numbers and header: " + JSON.stringify(ui2));
  // an old project without them: 1, 2, 3 and no header
  await load("# T\n\nold\n", { page: { paper: "A4", width: 21, height: 29.7, margins: { top: 2.54, bottom: 2.54, left: 2.54, right: 2.54 } } });
  const old = await page.evaluate(() => rw.test.page());
  ok(old.pageNumbers === "" && old.header === "", "a project from before gets 1, 2, 3 and no header: " + JSON.stringify({ pageNumbers: old.pageNumbers, header: old.header }));

  // ---- 3. footnotes: inserted at the cursor, text at the end; Word gets real footnotes (the export model carries them)
  await load("# T\n\nYield was 85% after chromatography.\n");
  await page.evaluate(() => { const v = rw.test.view(); v.focus(); const f = rw.test.find("85%"); rw.test.selectText(f + 3, f + 3); });
  ok(await page.evaluate(() => rw.test.insertFootnote()), "Insert → Footnote works");
  await page.keyboard.type("Isolated yield.");
  await sleep(150);
  m = await md();
  ok(/85%\[\^1\] after/.test(m) && /\n\[\^1\]: Isolated yield\.\s*$/.test(m), "the Markdown has [^1] at the cursor and its text at the end: " + JSON.stringify(m));
  await page.evaluate(() => { const v = rw.test.view(); const f = rw.test.find("chromatography"); rw.test.selectText(f + 14, f + 14); v.focus(); });
  await page.evaluate(() => rw.test.insertFootnote());
  await page.keyboard.type("Silica gel, hexanes/EtOAc 4:1.");
  await sleep(150);
  m = await md();
  ok(/chromatography\[\^2\]\./.test(m) && /\[\^1\]: Isolated yield\.\n\n\[\^2\]: Silica gel/.test(m), "a second footnote gets number 2: " + JSON.stringify(m.split("\n\n").slice(1).join(" | ")));
  const model = await page.evaluate(() => rw.test.exportModel());
  const runs = model.blocks.find((b) => b.t === "p").runs;
  ok(runs.some((r) => r.fn === "1") && runs.some((r) => r.fn === "2"), "the export model has the two footnote marks in the text: " + JSON.stringify(runs));
  ok(model.footnotes && model.footnotes["1"] && model.footnotes["1"][0].text === "Isolated yield." && model.footnotes["2"][0].text.indexOf("Silica gel") === 0, "and their texts by label: " + JSON.stringify(model.footnotes));
  ok(!model.blocks.some((b) => b.t === "p" && b.runs.some((r) => (r.text || "").indexOf("Isolated yield") >= 0)), "the footnote texts are not paragraphs of the body");
  // Markdown footnotes from elsewhere (labels other than numbers) also go to Word
  await load("# T\n\nA[^a] and B[^note-2].\n\n[^a]: First.\n\n[^note-2]: Second with H<sub>2</sub>O.\n");
  const model2 = await page.evaluate(() => rw.test.exportModel());
  ok(model2.footnotes && model2.footnotes.a && model2.footnotes["note-2"] && model2.footnotes["note-2"].some((r) => r.sub), "named labels and formatting in a footnote: " + JSON.stringify(model2.footnotes));
  m = await md();
  ok(m.indexOf("[^note-2]: Second with H<sub>2</sub>O.") >= 0, "the Markdown keeps them as they were: " + JSON.stringify(m));
  await page.evaluate(() => { const where = rw.test.find(" and B"); rw.test.selectText(where, where); });
  ok(await page.evaluate(() => rw.test.insertFootnote(true)), "Insert → Endnote works");
  await page.keyboard.type("Appendix source.");
  const withEndnote = await page.evaluate(() => ({
    text: document.querySelector('sup[data-label="esi-endnote-1"]')?.textContent,
    note: rw.test.exportModel().footnotes["esi-endnote-1"],
  }));
  ok(withEndnote.text === "E1" && withEndnote.note?.[0]?.text === "Appendix source.", "endnote displays E1 and keeps its export label");

  ok(errors.length === 0, "no page errors: " + JSON.stringify(errors.slice(0, 5)));
  await browser.close();
  console.log(fails ? fails + " FAILED" : "all passed");
})().catch((e) => { console.log("HARNESS FAILED " + (e && e.stack || e)); process.exitCode = 1; });
