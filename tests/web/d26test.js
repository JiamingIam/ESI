// D26: typed table size, find and replace, page setup, Word equations (export model), Word import (page side).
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

  // ---- 1. a table of a typed size
  await load("# T\n\nabc\n", []);
  await cursorIn("abc", 3);
  await page.click('.rw-toolbar [data-tb="table"]'); await sleep(150);
  const typedUi = await page.evaluate(() => { const b = document.querySelector(".rw-table-grid"); return !!b && b.querySelectorAll(".rw-grid-num").length === 2 && !!b.querySelector(".rw-grid-go"); });
  ok(typedUi, "the table picker has boxes for rows and columns");
  await page.evaluate(() => { const ins = document.querySelectorAll(".rw-table-grid .rw-grid-num"); ins[0].value = "12"; ins[1].value = "5"; });
  await page.click(".rw-table-grid .rw-grid-go"); await sleep(150);
  let ti = await page.evaluate(() => { const t = rw.test.view().state.doc; let r = 0, c = 0; t.descendants((n) => { if (n.type.name === "table") { r = n.childCount; c = n.firstChild.childCount; return false; } }); return { r, c, pop: !!document.querySelector(".rw-table-grid") }; });
  ok(ti.r === 12 && ti.c === 5 && !ti.pop, "typed 12 rows × 5 columns: " + JSON.stringify(ti));
  if (SHOTS) { await page.click('.rw-toolbar [data-tb="table"]'); await sleep(100); await shot("01-table-typed"); await page.keyboard.press("Escape"); }

  // ---- 2. find and replace
  await load("# Find\n\nThe yield of 3a was 45%. Compound 3a was a white solid; the yields were good.\n\n" + fig("a", "Mnova", "**Figure 1.** 3a NMR") + "| A | B |\n| - | - |\n| 3a | yield |\n\nyield again YIELD\n", [obj("a", "Mnova")]);
  await page.keyboard.down("Control"); await page.keyboard.press("f"); await page.keyboard.up("Control"); await sleep(150);
  let fs1 = await page.evaluate(() => rw.test.findbar.state());
  ok(fs1.open, "Ctrl+F opens the find bar");
  ok(await page.evaluate(() => getComputedStyle(document.querySelectorAll(".rw-find-bar .rw-find-row")[1]).display === "none"), "Ctrl+F shows only the find row (no replace row)");
  await page.keyboard.type("yield"); await sleep(150);
  fs1 = await page.evaluate(() => rw.test.findbar.state());
  ok(fs1.n === 5 && fs1.count === "1 / 5", "finds every 'yield' (any case, in text, captions and tables): " + JSON.stringify([fs1.n, fs1.count]));
  const hl = await page.evaluate(() => [document.querySelectorAll(".rw-find-match").length, document.querySelectorAll(".rw-find-current").length]);
  ok(hl[0] >= 5 && hl[1] === 1, "all matches highlighted, the current one more strongly: " + hl);
  await page.keyboard.press("Enter"); await sleep(80);
  fs1 = await page.evaluate(() => rw.test.findbar.state());
  ok(fs1.index === 1, "Enter goes to the next match");
  await page.keyboard.down("Shift"); await page.keyboard.press("Enter"); await page.keyboard.up("Shift"); await sleep(80);
  ok((await page.evaluate(() => rw.test.findbar.state())).index === 0, "Shift+Enter goes back");
  await page.evaluate(() => rw.test.findbar.set("yield", null, true, false));
  ok((await page.evaluate(() => rw.test.findbar.state())).n === 4, "match case: 'YIELD' no longer counts");
  await page.evaluate(() => rw.test.findbar.set("yield", null, false, true));
  ok((await page.evaluate(() => rw.test.findbar.state())).n === 4, "whole words: 'yields' no longer counts");
  await page.evaluate(() => rw.test.findbar.set("3a", "3b", false, false));
  ok((await page.evaluate(() => rw.test.findbar.state())).n === 4, "finds '3a' four times (text, caption, table)");
  await page.evaluate(() => rw.test.findbar.replace()); await sleep(80);
  let m = await md();
  ok(/The yield of 3b was 45%\. Compound 3a/.test(m) && (await page.evaluate(() => rw.test.findbar.state())).n === 3, "Replace changes the current one and moves on");
  await page.evaluate(() => rw.test.findbar.open(true)); await sleep(50);
  await page.click(".rw-find-bar .rw-find-action:last-child"); await sleep(120);
  m = await md();
  ok(m.indexOf("3a") < 0 && (m.match(/3b/g) || []).length === 4 && m.indexOf("id=" + ID.a) >= 0 && m.indexOf("rw:" + ID.a) >= 0, "Replace all: every 3a in the text became 3b, the figure's hidden identity untouched");
  // the focus is on the Replace all button now: Ctrl+Z undoes in the document, Esc closes the bar
  await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(120);
  m = await md();
  ok((m.match(/3a/g) || []).length === 3 && (m.match(/3b/g) || []).length === 1, "Ctrl+Z right after Replace all (focus on the button) undoes it in one step");
  await page.keyboard.press("Escape"); await sleep(80);
  ok(!(await page.evaluate(() => rw.test.findbar.state())).open, "Esc closes the bar with the focus on a button");
  await page.keyboard.down("Control"); await page.keyboard.press("h"); await page.keyboard.up("Control"); await sleep(120);
  const hr = await page.evaluate(() => { const b = document.querySelector(".rw-find-bar"); return !!b && getComputedStyle(b).display !== "none" && getComputedStyle(b.querySelectorAll(".rw-find-row")[1]).display !== "none"; });
  ok(hr, "Ctrl+H opens it with the replace row");
  if (SHOTS) { await page.evaluate(() => rw.test.findbar.set("3a", "3b", false, false)); await shot("02-find-replace"); }
  await page.keyboard.press("Escape"); await sleep(80);
  ok(!(await page.evaluate(() => rw.test.findbar.state())).open && (await page.evaluate(() => document.querySelectorAll(".rw-find-match").length === 0 && getComputedStyle(document.querySelector(".rw-find-bar")).display === "none")), "Esc closes it and the highlights go");

  // ---- 3. page setup
  await load("# Page\n\ntext\n", []);
  await page.evaluate(() => rw.handle({ type: "page", orientation: "portrait" }));
  await page.evaluate(() => { rw.outbox.length = 0; });
  await page.click('.rw-toolbar [data-tb="orientation"]'); await sleep(150);
  const psUi = await page.evaluate(() => { const b = document.querySelector(".rw-page-setup"); return b ? { sel: b.querySelector("select").value, n: b.querySelectorAll(".rw-ps-num").length, pre: b.querySelectorAll(".rw-ps-preset").length } : null; });
  ok(psUi && psUi.sel === "A4" && psUi.n === 6 && psUi.pre === 4, "page setup: A4 by default, size, four margins, four margin presets: " + JSON.stringify(psUi));
  if (SHOTS) await shot("03-page-setup");
  await page.select(".rw-page-setup select", "Letter"); await sleep(80);
  await page.click('.rw-page-setup .rw-ps-preset[data-m="narrow"]'); await sleep(80);
  await page.click('.rw-page-setup .rw-ps-segbtn[data-o="landscape"]'); await sleep(80);
  const ps = await page.evaluate(() => rw.outbox.filter((x) => x.type === "pageSetup").pop());
  ok(ps && ps.paper === "Letter" && ps.width === 21.59 && ps.height === 27.94 && ps.margins.left === 1.27 && ps.margins.top === 1.27 && ps.orientation === "landscape", "choices go to the program: " + JSON.stringify(ps));
  await page.select(".rw-page-setup select", "Custom"); await sleep(50);
  await page.evaluate(() => { const ins = document.querySelectorAll(".rw-page-setup .rw-ps-num"); ins[0].value = "17"; ins[0].dispatchEvent(new Event("change")); ins[2].value = "3"; ins[2].dispatchEvent(new Event("change")); });
  await sleep(50);
  const ps2 = await page.evaluate(() => rw.test.page());
  ok(ps2.paper === "Custom" && ps2.width === 17 && ps2.margins.top === 3, "custom size and a typed margin: " + JSON.stringify(ps2));
  await page.click(".rw-page-setup .rw-ps-link"); await sleep(50);
  const ps3 = await page.evaluate(() => rw.test.page());
  ok(ps3.paper === "A4" && ps3.width === 21 && ps3.margins.left === 2.54 && ps3.orientation === "portrait", "restore default: A4, 2.54 cm, portrait");
  await page.evaluate(() => rw.handle({ type: "load", markdown: "# P\n", docBase: "https://rw-doc.example/", objects: [], lang: "zh", page: { paper: "B5", width: 18.2, height: 25.7, margins: { top: 2, bottom: 2, left: 2.5, right: 2.5 }, orientation: "portrait" } }));
  await page.waitForFunction(() => rw.outbox.some((x) => x.type === "loaded"));
  const ps4 = await page.evaluate(() => rw.test.page());
  ok(ps4.paper === "B5" && ps4.margins.left === 2.5, "a project's own page setup comes with the document");
  await page.keyboard.press("Escape");

  // ---- 4. formulas go to Word as Word equations (OMML) next to their TeX
  await load("# M\n\nInline $J = 7.2\\ \\mathrm{Hz}$ here.\n\n$$\n\\frac{a}{b} = \\sqrt{x}\n$$\n\nBad $\\frac{a}{$ one.\n", []);
  await page.evaluate(() => { rw.outbox.length = 0; rw.handle({ type: "requestExport", format: "docx" }); });
  await sleep(150);
  const em = await page.evaluate(() => { const e = rw.outbox.find((x) => x.type === "export"); return e ? e.model.blocks : null; });
  const inl = em && em[1] && em[1].runs ? em[1].runs.find((r) => r.math) : null;
  const blk = em ? em.find((b) => b.t === "math") : null;
  ok(inl && /<m:r>/.test(inl.omml || "") && inl.math === "J = 7.2\\ \\mathrm{Hz}", "an inline formula carries its Word equation and its TeX");
  ok(blk && /<m:f>/.test(blk.omml || "") && /<m:rad>/.test(blk.omml || ""), "a formula on its own line carries a Word equation with a real fraction and root");
  const bad = em ? em.flatMap((b) => b.runs || []).find((r) => r.math && /frac\{a\}\{$/.test(r.math)) : null;
  ok(!bad || bad.omml == null, "a formula KaTeX cannot read has no equation (the program writes it as text)");

  // ---- 5. comments beside the text
  const CMT = 'Zhou (2026-11-16 10:30): Please add the "isolated" yield & conditions';
  const cmtMd = "# C\n\nThe <mark title=\"" + CMT.replace(/&/g, "&amp;").replace(/"/g, "&quot;") + "\">yield was 45%</mark> after work-up.\n\nSecond paragraph here.\n";
  await load(cmtMd, []);
  await sleep(200);
  let cl = await page.evaluate(() => rw.test.comments.list());
  ok(cl.length === 1 && cl[0].title === CMT && cl[0].text === "yield was 45%", "a Word comment in the Markdown is read: " + JSON.stringify(cl));
  let cards = await page.evaluate(() => rw.test.comments.cards());
  ok(cards.length === 1 && /Zhou/.test(cards[0].text) && /isolated/.test(cards[0].text) && await page.evaluate(() => document.body.classList.contains("rw-has-comments")), "its card is shown beside the text");
  m = await md();
  ok(m.indexOf('<mark title="Zhou (2026-11-16 10:30): Please add the &quot;isolated&quot; yield &amp; conditions">yield was 45%</mark>') >= 0, "saved back unchanged as <mark title>");
  await page.evaluate(() => rw.test.comments.reply(0, "Done, added."));
  cl = await page.evaluate(() => rw.test.comments.list());
  ok(cl.length === 1 && cl[0].title.split("\n").length === 2 && /: Done, added\.$/.test(cl[0].title), "a reply is a second line of the same comment");
  m = await md();
  ok(/&#10;/.test(m), "the reply is kept in the Markdown (&#10; between lines)");
  await page.evaluate(() => { const t = rw.test.find("Second"); rw.test.comments.add("Check this", t, t + 6); });
  cl = await page.evaluate(() => rw.test.comments.list());
  ok(cl.length === 2 && cl[1].text === "Second" && /\(\d{4}-\d\d-\d\d \d\d:\d\d\): Check this$/.test(cl[1].title), "a new comment on selected words");
  if (SHOTS) await shot("05-comments");
  await page.evaluate(() => { rw.outbox.length = 0; rw.handle({ type: "requestExport", format: "docx" }); });
  await sleep(100);
  const ex5 = await page.evaluate(() => rw.outbox.find((x) => x.type === "export"));
  const crun = ex5 && ex5.model.blocks[1].runs.find((r) => r.comments);
  ok(crun && crun.text === "yield was 45%" && crun.comments[0].startsWith("Zhou (2026-11-16 10:30)") && typeof ex5.markdown === "string" && ex5.markdown.indexOf("<mark") >= 0, "the export carries the comments and the Markdown as exported");
  await page.evaluate(() => rw.test.comments.del(0));
  cl = await page.evaluate(() => rw.test.comments.list());
  m = await md();
  ok(cl.length === 1 && m.indexOf("yield was 45%") >= 0 && m.indexOf("Please add") < 0, "deleting a comment keeps the words");

  // ---- 6. bringing a Word file back: three-way merge
  const FA = "<!-- rw-object id=" + ID.a + " kind=Mnova file=X/a.x -->\n\n![F (Mnova)](.rw/objects/" + DIR.a + "/preview.png \"rw:" + ID.a + "\")\n\n";
  const OV = "<!-- rw-object id=" + ID.b + " kind=ChemDraw over=" + ID.a + " x=10 y=10 width=30% file=X/b.x -->\n\n![ChemDraw](.rw/objects/" + DIR.b + "/preview.png \"rw:" + ID.b + "\")\n\n";
  const REFA = "<!-- rw-figure-ref id=" + ID.a + " -->\n\n";
  const doc6 = (a, cap, b, c, extra) => "# T\n\n## 1. Intro\n\n" + a + "\n\n" + FA + cap + "\n\n" + OV + b + "\n\n" + (extra || "") + c + "\n";
  const theirs6 = (a, cap, b, c, extra) => "# T\n\n## 1. Intro\n\n" + a + "\n\n" + REFA + cap + "\n\n" + b + "\n\n" + (extra || "") + c + "\n";
  const base6 = doc6("Para A original.", "**Figure 1.** Spectrum A", "Para B original.", "Para C original.");
  await load(base6, [obj("a", "Mnova"), obj("b", "ChemDraw")]);
  const merge = (mine, base, theirs) => page.evaluate((a, b, c) => rw.test.wordImport.merge(a, b, c), mine, base, theirs);
  let r6 = await merge(base6, base6, theirs6("Para A edited in Word.", "**Figure 1.** Spectrum A", "Para B original.", "Para C original."));
  ok(/Para A edited in Word\./.test(r6.markdown) && r6.markdown.indexOf("Para A original") < 0 && r6.stats.fromWord === 1 && r6.stats.conflicts === 0, "a paragraph changed in Word comes in");
  ok(r6.markdown.indexOf("id=" + ID.a) >= 0 && r6.markdown.indexOf("over=" + ID.a) >= 0 && r6.markdown.indexOf("**Figure 1.** Spectrum A\n\n<!-- rw-object id=" + ID.b) >= 0, "the figure comes from the project (by its id), with the structure over it, after its caption");
  r6 = await merge(doc6("Para A original.", "**Figure 1.** Spectrum A", "Para B original.", "Para C changed here."), base6, theirs6("Para A edited in Word.", "**Figure 1.** Spectrum A", "Para B original.", "Para C original."));
  ok(/Para A edited in Word\./.test(r6.markdown) && /Para C changed here\./.test(r6.markdown) && r6.stats.conflicts === 0 && r6.stats.kept === 1, "changes on both sides in different paragraphs: both kept");
  r6 = await merge(doc6("Para A original.", "**Figure 1.** Spectrum A", "B changed here.", "Para C original."), base6, theirs6("Para A original.", "**Figure 1.** Spectrum A", "B changed in Word.", "Para C original."));
  ok(/B changed here\./.test(r6.markdown) && r6.markdown.indexOf("B changed in Word") < 0 && r6.stats.conflicts === 1 && r6.notes.length === 1 && /B changed in Word/.test(r6.notes[0].text), "the same paragraph changed on both sides: this version stays, Word's goes into a note");
  r6 = await merge(base6, base6, theirs6("Para A original.", "**Figure 1.** Spectrum A", "Para B original.", "", "New paragraph from Word.\n\n"));
  ok(/Para B original\.\n\nNew paragraph from Word\./.test(r6.markdown) && r6.markdown.indexOf("Para C original") < 0, "a paragraph added and one deleted in Word");
  r6 = await merge(base6, base6, theirs6("Para A original.", "**Figure 1.** Spectrum A2", "Para B original.", "Para C original."));
  ok(/\*\*Figure 1\.\*\* Spectrum A2/.test(r6.markdown) && r6.markdown.indexOf("id=" + ID.a) >= 0, "a caption changed in Word comes in; the figure stays");
  r6 = await merge(base6, base6, base6.replace(FA, REFA).replace(OV, ""));
  ok(!r6.stats.changed && r6.stats.fromWord === 0, "nothing changed in Word: nothing to do");
  r6 = await merge(base6, null, theirs6("Only Word.", "**Figure 1.** Spectrum A", "Para B original.", "Para C original."));
  ok(/Only Word\./.test(r6.markdown) && r6.markdown.indexOf("id=" + ID.a) >= 0 && r6.markdown.indexOf("over=" + ID.a) >= 0, "no saved export: Word's version, figures still from the project");
  // the real thing: one step, a report, Ctrl+Z
  const mine6 = doc6("Para A original.", "**Figure 1.** Spectrum A", "B changed here.", "Para C original.");
  await load(mine6, [obj("a", "Mnova"), obj("b", "ChemDraw")]);
  const before6 = await md();
  await page.evaluate((t, b) => { rw.outbox.length = 0; rw.handle({ type: "importWord", markdown: t, base: b, report: { comments: 1, revisions: 2 } }); },
    theirs6("Para A edited <mark title=\"Zhou (2026-11-16 10:30): ok?\">in Word</mark>.", "**Figure 1.** Spectrum A", "B changed in Word.", "Para C original."), base6);
  await sleep(300);
  m = await md();
  const rep6 = await page.evaluate(() => rw.test.wordImport.report());
  const done6 = await page.evaluate(() => rw.outbox.find((x) => x.type === "importDone"));
  ok(/Para A edited <mark title="Zhou \(2026-11-16 10:30\): ok\?">in Word<\/mark>\./.test(m) && /B changed here\./.test(m), "imported: Word's change and comment in, this version kept where both changed");
  ok(/<mark title="Word[^"]*B changed in Word/.test(m) || /<mark title="[^"]*: [^"]*B changed in Word/.test(m), "the conflict is a comment on the paragraph");
  ok(rep6 && /2/.test(rep6) && /1/.test(rep6) && done6 && done6.ok && done6.conflicts === 1, "a report is shown: " + (rep6 || "").slice(0, 120));
  if (SHOTS) await shot("06-import-report");
  await page.keyboard.press("Escape"); await sleep(50);
  await page.evaluate(() => rw.test.view().focus());
  await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(200);
  ok((await md()) === before6, "Ctrl+Z undoes the whole import in one step");

  console.log(fails ? fails + " FAILED" : "ALL PASSED");
  await browser.close();
})().catch((e) => { console.log("HARNESS " + e.stack); process.exit(1); });
