// D24: subscript / superscript / underline, the chemical formula command, symbols, toolbar, text menu, figure sizes,
// names shown again / synced renaming / caption parts, page orientation.
const puppeteer = require(process.env.PUPPETEER_CORE || "puppeteer-core");
const fs = require("fs"), path = require("path");
const APP = process.argv[2], DOC = process.argv[3], SHOTS = process.argv[4] || "";
const types = { ".js": "application/javascript", ".css": "text/css", ".html": "text/html", ".png": "image/png" };
function serve(root, url) { const u = new URL(url); const f = path.join(root, decodeURIComponent(u.pathname)); if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return { status: 404, body: "nf" }; return { status: 200, contentType: types[path.extname(f)] || "application/octet-stream", body: fs.readFileSync(f) }; }
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) { fails++; process.exitCode = 1; } };
const ID = { a: "aaaaaaaa-1111-4111-8111-111111111111", b: "bbbbbbbb-2222-4222-8222-222222222222" };
const DIR = { a: "Figure-2_aaaaaaaa", b: "Figure-3_bbbbbbbb" };
const fig = (k, kind, cap, side, width) => {
  const marker = "<!-- rw-object id=" + ID[k] + " kind=" + kind + (width ? " width=" + width + "%" : "") + " file=X/" + k + ".mnova -->\n\n";
  const img = "![Fig (" + kind + ")](.rw/objects/" + DIR[k] + "/preview.png \"rw:" + ID[k] + "\")\n\n";
  if (!cap) return marker + img;
  return side === "above" ? cap + "\n\n" + marker + img : marker + img + cap + "\n\n";
};
const obj = (k, kind, extra) => Object.assign({ id: ID[k], src: ".rw/objects/" + DIR[k] + "/preview.png", v: "v" + k, pages: 1, kind }, extra || {});
// a small picture for the figures
const PNG = fs.readFileSync(require("path").join(__dirname, "fig.png"));
(async () => {
  for (const k of ["a", "b"]) { const d = path.join(DOC, ".rw/objects", DIR[k]); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, "preview.png"), PNG); }
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: "new", args: ["--no-sandbox"] });
  const page = await browser.newPage(); await page.setViewport({ width: 860, height: 1000 });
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
  const sel = (text, len) => page.evaluate((t, l) => { const f = rw.test.find(t); rw.test.selectText(f, f + (l == null ? t.length : l)); return f; }, text, len);

  // ---- 1. sub / sup / underline: Markdown round trip
  const src = "# t\n\nC<sub>4</sub>H<sub>5</sub> and x<sup>2</sup>, <u>under</u>, **bold <sub>b</sub>** and a < b\n";
  await load(src, []);
  let m = await md();
  ok(m === src, "<sub>, <sup>, <u> survive loading and saving unchanged:\n" + m);
  const dom = await page.evaluate(() => { const p = document.querySelector(".ProseMirror p"); return { sub: p.querySelectorAll("sub").length, sup: p.querySelectorAll("sup").length, u: p.querySelectorAll("u").length, html: p.innerHTML.slice(0, 160) }; });
  ok(dom.sub === 3 && dom.sup === 1 && dom.u === 1, "they show as real subscript, superscript and underline " + JSON.stringify(dom));

  // ---- 2. keys: Ctrl+= subscript, Ctrl+Shift+= superscript, Ctrl+U underline
  await load("# t\n\nH2O and m2 and word\n", []);
  await sel("2O", 1); await page.keyboard.down("Control"); await page.keyboard.press("Equal"); await page.keyboard.up("Control"); await sleep(100);
  await sel("m2"); await page.evaluate(() => { const f = rw.test.find("m2"); rw.test.selectText(f + 1, f + 2); });
  await page.keyboard.down("Control"); await page.keyboard.down("Shift"); await page.keyboard.press("Equal"); await page.keyboard.up("Shift"); await page.keyboard.up("Control"); await sleep(100);
  await sel("word"); await page.keyboard.down("Control"); await page.keyboard.press("KeyU"); await page.keyboard.up("Control"); await sleep(100);
  m = await md();
  ok(m.indexOf("H<sub>2</sub>O and m<sup>2</sup> and <u>word</u>") >= 0, "Ctrl+= / Ctrl+Shift+= / Ctrl+U format the selection:\n" + m);
  // typing with subscript switched on, then off again
  await page.evaluate(() => { const v = rw.test.view(); rw.test.selectText(v.state.doc.content.size - 1, v.state.doc.content.size - 1); });
  await page.keyboard.type(" CO"); await page.keyboard.down("Control"); await page.keyboard.press("Equal"); await page.keyboard.up("Control");
  await page.keyboard.type("2"); await page.keyboard.down("Control"); await page.keyboard.press("Equal"); await page.keyboard.up("Control"); await page.keyboard.type(" gas");
  await sleep(100); m = await md();
  ok(m.indexOf("CO<sub>2</sub> gas") >= 0, "Ctrl+= switches subscript on and off while typing:\n" + m);

  // ---- 3. the chemical formula command
  await load("# t\n\nThe product C4H5N6O2 was found. HRMS: [M+H]+ calcd for C20H26N3O4+ 372.1918; 1H NMR (400 MHz, CDCl3) δ 7.26 (d, 2H).\n", []);
  await sel("C4H5N6O2");
  let r = await page.evaluate(() => rw.test.applyFormula()); m = await md();
  ok(r === "applied" && m.indexOf("C<sub>4</sub>H<sub>5</sub>N<sub>6</sub>O<sub>2</sub> was") >= 0, "CH₂ on a selected formula: the numbers become subscripts:\n" + m);
  r = await page.evaluate(() => rw.test.applyFormula()); m = await md();
  ok(r === "removed" && m.indexOf("C4H5N6O2 was") >= 0, "applied again, it is taken off:\n" + m);
  // the cursor in a word, no selection
  await page.evaluate(() => { const f = rw.test.find("C4H5N6O2"); rw.test.selectText(f + 3, f + 3); });
  r = await page.evaluate(() => rw.test.applyFormula()); m = await md();
  ok(r === "applied" && m.indexOf("C<sub>4</sub>H<sub>5</sub>N<sub>6</sub>O<sub>2</sub> was") >= 0, "without a selection it formats the word at the cursor");
  // a whole data line
  await page.evaluate(() => { const v = rw.test.view(); const f = rw.test.find("HRMS"); rw.test.selectText(f, v.state.doc.content.size - 1); });
  r = await page.evaluate(() => rw.test.applyFormula()); m = await md();
  ok(m.indexOf("[M+H]<sup>+</sup> calcd for C<sub>20</sub>H<sub>26</sub>N<sub>3</sub>O<sub>4</sub><sup>+</sup> 372.1918; <sup>1</sup>H NMR (400 MHz, CDCl<sub>3</sub>) δ 7.26 (d, 2H).") >= 0,
    "a whole HRMS / NMR line: counts, charges and the isotope, but not 372.1918 or 2H:\n" + m);
  const fm = await page.evaluate(() => ["SO42-", "Fe3+", "NH4+", "[Cu(NH3)4]2+", "DMSO-d6", "2H2O", "13C{1H}"].map((t) => { const k = rw.test.formulaMarks(t); return t.split("").map((c, i) => (k[i] === "sub" ? "_" : k[i] === "sup" ? "^" : "") + c).join(""); }));
  ok(JSON.stringify(fm) === JSON.stringify(["SO_4^2^-", "Fe^3^+", "NH_4^+", "[Cu(NH_3)_4]^2^+", "DMSO-d_6", "2H_2O", "^1^3C{^1H}"]), "formula rules: " + JSON.stringify(fm));
  // the toolbar button does the same
  await load("# t\n\nCH2Cl2\n", []);
  await sel("CH2Cl2");
  await page.click('.rw-toolbar [data-tb="formula"]'); await sleep(100);
  ok((await md()).indexOf("CH<sub>2</sub>Cl<sub>2</sub>") >= 0, "the toolbar's CH₂ button formats the selection");
  await shot("01-toolbar-formula");

  // ---- 4. symbols: picker and "\alpha "
  await load("# t\n\nangle \n", []);
  await page.evaluate(() => { const v = rw.test.view(); rw.test.selectText(v.state.doc.content.size - 1, v.state.doc.content.size - 1); });
  await page.click('.rw-toolbar [data-tb="symbols"]'); await sleep(150);
  ok(!!(await page.$(".rw-symbols")), "the Ω button opens the symbol picker");
  await shot("02-symbols");
  let btns = await page.$$(".rw-symbols .rw-sym");
  const alpha = await page.evaluateHandle(() => Array.from(document.querySelectorAll(".rw-symbols .rw-sym")).find(b => b.textContent === "α"));
  await alpha.click(); await sleep(50);
  const kd = await page.evaluateHandle(() => Array.from(document.querySelectorAll(".rw-symbols .rw-sym")).find(b => b.textContent === "Kd"));
  await kd.click(); await sleep(50);
  ok(!!(await page.$(".rw-symbols")), "the picker stays open for more symbols");
  await page.keyboard.press("Escape"); await sleep(50);
  m = await md();
  ok(m.indexOf("angleαK<sub>d</sub>") >= 0 && !(await page.$(".rw-symbols")), "α and K_d (with a real subscript) are inserted; Esc closes the picker:\n" + m);
  const rec = await page.evaluate(() => JSON.parse(localStorage.getItem("rw.recentSymbols") || "[]"));
  ok(rec.length === 2 && JSON.stringify(rec[1]) === JSON.stringify("α"), "used symbols are remembered: " + JSON.stringify(rec));
  await page.keyboard.type(" \\beta-sheet, \\Delta G, \\mu L and \\nothing here");
  await sleep(100); m = await md();
  ok(m.indexOf(" β-sheet, ΔG, μL and \\nothing here") >= 0, "typing \\beta- gives β- (a space after the name is used up: \\Delta G gives ΔG; unknown names stay):\n" + m);

  // ---- 5. toolbar: styles, bold state, lists, orientation
  await load("# t\n\nfirst line\n\nsecond line\n", []);
  await sel("first", 0);
  await page.click('.rw-toolbar [data-tb="style"]'); await sleep(100);
  const styles = await page.evaluate(() => Array.from(document.querySelectorAll(".rw-style-menu button .rw-drop-text")).map(b => b.textContent));
  ok(JSON.stringify(styles) === JSON.stringify(["正文", "标题 1", "标题 2", "标题 3", "标题 4", "标题 5", "标题 6", "引用", "代码块", "修改样式（字体、大小、加粗…）…"]), "paragraph styles: " + JSON.stringify(styles));
  await page.click(".rw-style-menu .rw-style-h2"); await sleep(100);
  ok((await md()).indexOf("## first line") >= 0 && (await page.evaluate(() => document.querySelector('[data-tb="style"]').textContent)) === "标题 2", "choosing 标题 2 makes a heading and the box shows it");
  await sel("second");
  await page.click('.rw-toolbar [data-tb="bold"]'); await sleep(100);
  ok((await md()).indexOf("**second** line") >= 0 && (await page.evaluate(() => document.querySelector('[data-tb="bold"]').classList.contains("active"))), "B makes bold and shows as on");
  await page.click('.rw-toolbar [data-tb="bullet"]'); await sleep(100);
  ok(/\n\* \*\*second\*\* line/.test(await md()) || /\n- \*\*second\*\* line/.test(await md()), "the list button makes a list: " + JSON.stringify(await md()));
  await page.click('.rw-toolbar [data-tb="bullet"]'); await sleep(100);
  ok(!/\n[*-] \*\*second/.test(await md()), "pressed again it takes the list off");
  const narrow = await page.evaluate(() => { const r = document.querySelector(".ProseMirror").getBoundingClientRect(); const cs = getComputedStyle(document.querySelector(".ProseMirror")); return { w: Math.round(r.width), pad: parseFloat(cs.paddingLeft) }; });
  ok(narrow.w >= 845 && narrow.pad <= 30, "the text uses the whole width with narrow margins " + JSON.stringify(narrow));
  // D26: the button opens the page setup panel; the orientation is chosen there
  const orient = async (o) => { await page.click('.rw-toolbar [data-tb="orientation"]'); await sleep(100); await page.click('.rw-page-setup .rw-ps-segbtn[data-o="' + o + '"]'); await sleep(50); await page.keyboard.press("Escape"); await sleep(80); };
  await orient("landscape");
  let ps = await sent("pageSetup");
  ok(ps.length === 1 && ps[0].orientation === "landscape" && (await page.evaluate(() => document.body.classList.contains("rw-landscape"))), "orientation: landscape is sent and shown");
  await page.setViewport({ width: 1900, height: 1000 }); await sleep(200);
  const wideL = await page.evaluate(() => Math.round(document.querySelector(".ProseMirror").getBoundingClientRect().width));
  await shot("03-landscape-wide");
  await orient("portrait");
  const wideP = await page.evaluate(() => Math.round(document.querySelector(".ProseMirror").getBoundingClientRect().width));
  ok(wideL === 1640 && wideP === 1180, "a very wide window: landscape allows a wider text column (" + wideL + " / " + wideP + ")");
  await page.setViewport({ width: 1120, height: 1000 }); await sleep(200);
  const typical = await page.evaluate(() => { const cs = getComputedStyle(document.querySelector(".ProseMirror")); return parseFloat(cs.paddingLeft); });
  ok(typical >= 34 && typical <= 38, "Jenny's usual width (about 1120 px): margins of about 36 px (" + typical + ")");
  await shot("04-typical-width");
  await page.setViewport({ width: 860, height: 1000 }); await sleep(200);
  await load("# t\n", [], { orientation: "landscape" });
  ok(await page.evaluate(() => rw.test.orientation() === "landscape" && /横向/.test(document.querySelector('[data-tb="orientation"]').title)), "the orientation comes with the document");
  await load("# t\n", [], { orientation: "portrait" });

  // ---- 6. right-click in text
  await load("# t\n\nsome text C4H5 here\n", []);
  let p = await page.evaluate(() => { const r = Array.from(document.querySelectorAll(".ProseMirror p")).find(x => x.textContent.indexOf("some") === 0).getBoundingClientRect(); return { x: r.left + 3, y: r.top + r.height / 2 }; });
  await page.mouse.click(p.x, p.y, { button: "right" }); await sleep(150);
  let menu = await page.evaluate(() => { const el = document.querySelector(".rw-menu"); return el ? { chips: Array.from(el.querySelectorAll(".rw-chip")).map(c => c.getAttribute("data-item")), items: Array.from(el.querySelectorAll(":scope > button")).map(c => c.getAttribute("data-item") + (c.disabled ? "(off)" : "")) } : null; });
  ok(menu && JSON.stringify(menu.chips) === JSON.stringify(["bold", "italic", "underline", "strike", "sub", "sup", "color"]) && menu.items.join() === "colorMenu,formula,symbols,clear,link,comment(off),cut(off),copy(off),paste,customize-menu", "text menu: " + JSON.stringify(menu));
  await shot("05-text-menu");
  await page.keyboard.press("Escape");
  await sel("C4H5");
  const r4 = await page.evaluate(() => { const s = window.getSelection().getRangeAt(0).getBoundingClientRect(); return { x: s.left + 4, y: s.top + s.height / 2 }; });
  await page.mouse.click(r4.x, r4.y, { button: "right" }); await sleep(150);
  await page.click('.rw-menu [data-item="sup"]'); await sleep(100);
  ok((await md()).indexOf("<sup>C4H5</sup>") >= 0, "a chip formats the selection (right-click inside the selection keeps it)");
  await page.mouse.click(p.x, p.y, { button: "right" }); await sleep(150);
  ok((await page.evaluate(() => rw.test.view().state.selection.empty)), "right-click outside the selection moves the cursor there");
  await page.keyboard.press("Escape");

  // ---- 7. figure size
  await load("# t\n\n" + fig("a", "Mnova", "**Figure 1.** S2-H") + "end\n", [obj("a", "Mnova", { name: "S2-H" })]);
  let bx = await (await page.$('.rw-figure[data-rw-id="' + ID.a + '"] img')).boundingBox();
  await page.mouse.click(bx.x + 20, bx.y + 20, { button: "right" }); await sleep(150);
  await shot("06-figure-menu");
  await page.click('.rw-menu [data-item="size-50"]'); await sleep(150);
  m = await md();
  let fw = await page.evaluate((id) => { const f = document.querySelector('.rw-figure[data-rw-id="' + id + '"]'); const col = f.parentElement.getBoundingClientRect().width; return Math.round(f.getBoundingClientRect().width / col * 100); }, ID.a);
  ok(m.indexOf("<!-- rw-object id=" + ID.a + " kind=Mnova width=50% file=X/a.mnova -->") >= 0 && fw === 50, "size 50% from the menu: kept in the identity line and shown (" + fw + "%):\n" + m);
  // drag the corner
  await page.hover('.rw-figure[data-rw-id="' + ID.a + '"] img'); await sleep(50);
  const grip = await (await page.$('.rw-figure[data-rw-id="' + ID.a + '"] .rw-resize')).boundingBox();
  const col = await page.evaluate((id) => document.querySelector('.rw-figure[data-rw-id="' + id + '"]').parentElement.getBoundingClientRect().width, ID.a);
  await page.mouse.move(grip.x + 6, grip.y + 6); await page.mouse.down();
  await page.mouse.move(grip.x + 6 + col * 0.25, grip.y + 30, { steps: 6 }); await sleep(50);
  const tipText = await page.evaluate(() => { const t = document.querySelector(".rw-size-tip"); return t ? t.textContent : ""; });
  await shot("07-resizing");
  await page.mouse.up(); await sleep(150);
  m = await md();
  ok(/width=7[45]%/.test(m) && /^7[45]%$/.test(tipText), "dragging the corner makes it about 75% (" + tipText + ")");
  await page.keyboard.down("Control"); await page.keyboard.press("KeyZ"); await page.keyboard.up("Control"); await sleep(150);
  ok((await md()).indexOf("width=50%") >= 0, "undo goes back to 50%");
  await page.evaluate((id) => rw.test.setWidth(id, 0), ID.a); await sleep(100);
  ok((await md()).indexOf("width=") < 0 && (await page.evaluate((id) => document.querySelector('.rw-figure[data-rw-id="' + id + '"]').style.width, ID.a)) === "", "原始 takes the size off");
  // a figure without identity line gets one
  await load("# t\n\n![Fig (Image)](.rw/objects/" + DIR.b + "/preview.png \"rw:" + ID.b + "\")\n\nend\n", [obj("b", "Image", { file: "P/b.png" })]);
  await page.evaluate((id) => rw.test.setWidth(id, 33), ID.b); await sleep(100);
  m = await md();
  ok(m.indexOf("<!-- rw-object id=" + ID.b + " kind=Image width=33% file=P/b.png -->\n\n![") >= 0, "a figure without identity line gets one with its size:\n" + m);
  // custom size
  await load("# t\n\n" + fig("a", "Mnova", "**Figure 1.** S2-H") + "end\n", [obj("a", "Mnova", { name: "S2-H" })]);
  bx = await (await page.$('.rw-figure[data-rw-id="' + ID.a + '"] img')).boundingBox();
  await page.mouse.click(bx.x + 20, bx.y + 20, { button: "right" }); await sleep(150);
  await page.click('.rw-menu [data-item="size-custom"]'); await sleep(100);
  await page.evaluate(() => { document.querySelector(".rw-dialog input").value = ""; });
  await page.type(".rw-dialog input", "42"); await page.keyboard.press("Enter"); await sleep(100);
  ok((await md()).indexOf("width=42%") >= 0, "自定义… sets any size");

  // ---- 8. a figure whose caption was deleted: show its name again
  await load("# t\n\nintro\n\n" + fig("a", "Mnova", "") + "end\n", [obj("a", "Mnova", { name: "S2-H", caption: "Figure 3", nameFixed: false })]);
  bx = await (await page.$('.rw-figure[data-rw-id="' + ID.a + '"] img')).boundingBox();
  await page.mouse.click(bx.x + 20, bx.y + 20, { button: "right" }); await sleep(150);
  menu = await page.evaluate(() => Array.from(document.querySelectorAll(".rw-menu > button")).map(b => b.getAttribute("data-item")));
  ok(menu.indexOf("show-below") >= 0 && menu.indexOf("show-above") >= 0, "a figure without caption offers to show its name: " + JSON.stringify(menu));
  await page.click('.rw-menu [data-item="show-below"]'); await sleep(200);
  m = await md();
  ok(/\(Mnova\)\]\([^)]*\)\n\n\*\*Figure 1\.\*\* S2-H\n/.test(m), "below: the label (numbered) and the name:\n" + m);
  await page.keyboard.down("Control"); await page.keyboard.press("KeyZ"); await page.keyboard.up("Control"); await sleep(200);
  ok((await md()).indexOf("**Figure") < 0, "undo removes it again");
  await page.evaluate((id) => rw.test.showName(id, "above"), ID.a); await sleep(200);
  m = await md();
  ok(/intro\n\n\*\*Figure 1\.\*\* S2-H\n\n<!-- rw-object/.test(m), "above: before the identity line:\n" + m);
  // a ChemDraw structure without remembered label: Scheme
  await load("# t\n\n" + fig("b", "ChemDraw", "") + "end\n", [obj("b", "ChemDraw", { name: "SM-1" })]);
  await page.evaluate((id) => rw.test.showName(id, "below"), ID.b); await sleep(200);
  ok((await md()).indexOf("**Scheme 1.** SM-1") >= 0, "a structure gets 'Scheme'");
  // a plain paragraph under it becomes its caption
  await load("# t\n\n" + fig("a", "Mnova", "") + "S2-H in CDCl3\n\nmore\n", [obj("a", "Mnova", { name: "old", caption: "Figure 1" })]);
  p = await page.evaluate(() => { const r = Array.from(document.querySelectorAll(".ProseMirror p")).find(x => x.textContent.indexOf("S2-H in") === 0).getBoundingClientRect(); return { x: r.left + 3, y: r.top + r.height / 2 }; });
  await page.mouse.click(p.x, p.y, { button: "right" }); await sleep(150);
  menu = await page.evaluate(() => Array.from(document.querySelectorAll(".rw-menu > button")).map(b => b.textContent));
  ok(menu[0] === "设为上面这张图的题注", "the paragraph under a figure without caption can become its caption: " + JSON.stringify(menu));
  await page.click('.rw-menu [data-item="set-caption"]'); await sleep(200);
  m = await md();
  const fc = await sent("followCaption");
  ok(m.indexOf("**Figure 1.** S2-H in CDCl3") >= 0 && fc.length && fc[fc.length - 1].name === "S2-H in CDCl3", "it gets the label and the name follows it:\n" + m);

  // ---- 9. renaming: caption and file name stay in step
  await load("# t\n\n" + fig("a", "Mnova", "**Figure 1.** S2-H: ¹H NMR (400 MHz, CDCl<sub>3</sub>).") + "end\n", [obj("a", "Mnova", { name: "S2-H- ¹H NMR (400 MHz, CDCl3)" })]);
  ok((await page.evaluate((id) => rw.test.nameMode(id), ID.a)) === "follow", "the name follows the caption");
  await page.evaluate((id) => rw.test.renameTo(id, "S2-D: ¹H NMR (400 MHz, CDCl3)"), ID.a); await sleep(150);
  m = await md();
  let fl = await sent("followCaption");
  ok(m.indexOf("**Figure 1.** S2-D: ¹H NMR (400 MHz, CDCl<sub>3</sub>).") >= 0 && fl.length === 1 && fl[0].name === "S2-D: ¹H NMR (400 MHz, CDCl3)", "rename changes only what differs in the caption (CDCl₃ and the full stop stay):\n" + m + JSON.stringify(fl));
  let caps = await page.evaluate(() => rw.test.figureCaptions());
  ok(caps[0].mode === "follow" && caps[0].name === "S2-D: ¹H NMR (400 MHz, CDCl3)", "the next save carries the new name " + JSON.stringify(caps));
  // part of the caption as the file name, followed while editing
  await page.evaluate(() => { const f = rw.test.find("S2-D:"); rw.test.selectText(f, f + 4); });
  const sr = await page.evaluate(() => { const r = window.getSelection().getRangeAt(0).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await page.mouse.click(sr.x, sr.y, { button: "right" }); await sleep(150);
  await page.click('.rw-menu [data-item="use-selection"]'); await sleep(100);
  await page.evaluate((id) => rw.handle({ type: "objectFile", id, file: "N/S2-D.mnova", name: "S2-D", fixed: true }), ID.a);
  caps = await page.evaluate(() => rw.test.figureCaptions());
  ok(caps[0].mode === "part" && caps[0].name === "S2-D", "the chosen part is the name " + JSON.stringify(caps));
  // edit inside the part: Backspace the last letter and type a new one
  await page.evaluate(() => { const f = rw.test.find("S2-D:"); rw.test.selectText(f + 4, f + 4); });
  await page.keyboard.press("Backspace"); await page.keyboard.type("Me"); await sleep(100);
  caps = await page.evaluate(() => rw.test.figureCaptions());
  ok(caps[0].mode === "part" && caps[0].name === "S2-Me", "editing the part changes the name (Backspace, then typing): " + JSON.stringify(caps));
  // typing after the colon does not
  await page.evaluate(() => { const f = rw.test.find("¹H NMR"); rw.test.selectText(f, f); });
  await page.keyboard.type("crude ");
  caps = await page.evaluate(() => rw.test.figureCaptions());
  ok(caps[0].name === "S2-Me", "text typed elsewhere in the caption does not: " + JSON.stringify(caps));
  // the rename box changes the part
  await page.evaluate((id) => rw.test.renameTo(id, "S2-Et"), ID.a); await sleep(100);
  m = await md();
  let sn = await sent("setName");
  ok(m.indexOf("**Figure 1.** S2-Et: crude ¹H NMR") >= 0 && sn[sn.length - 1].name === "S2-Et", "the rename box changes that part of the caption:\n" + m);
  // deleting the part and leaving the caption: the name follows the whole caption again
  const before = (await sent("followCaption")).length;
  await page.evaluate(() => { const f = rw.test.find("S2-Et"); rw.test.selectText(f, f + 5); });
  await page.keyboard.press("Backspace"); await sleep(50);
  ok((await page.evaluate(() => rw.test.parts())).length === 1, "an emptied part waits while the cursor is in the caption");
  await page.keyboard.type("S9"); await sleep(50);
  caps = await page.evaluate(() => rw.test.figureCaptions());
  ok(caps[0].name === "S9", "typed again in its place, it is the name again: " + JSON.stringify(caps));
  await page.evaluate(() => { const f = rw.test.find("S9"); rw.test.selectText(f, f + 2); });
  await page.keyboard.press("Backspace");
  await page.evaluate(() => { const f = rw.test.find("end"); rw.test.selectText(f, f); }); await sleep(100);
  fl = await sent("followCaption");
  ok(fl.length === before + 1 && fl[fl.length - 1].name === "crude ¹H NMR (400 MHz, CDCl3)" && (await page.evaluate(() => rw.test.parts())).length === 0, "deleted and left: the name follows the whole caption " + JSON.stringify(fl[fl.length - 1]));
  // after loading: a name set by hand that is in the caption is followed as a part
  await load("# t\n\n" + fig("a", "Mnova", "**Figure 1.** S2-H: ¹H NMR") + "end\n", [obj("a", "Mnova", { name: "S2-H", nameFixed: true })]);
  ok((await page.evaluate((id) => rw.test.nameMode(id), ID.a)) === "part", "after loading, a hand-set name found in the caption is a part");
  await load("# t\n\n" + fig("a", "Mnova", "**Figure 1.** something else") + "end\n", [obj("a", "Mnova", { name: "S2-H", nameFixed: true })]);
  ok((await page.evaluate((id) => rw.test.nameMode(id), ID.a)) === "manual", "a hand-set name not in the caption stays manual");
  await page.evaluate((id) => rw.test.renameTo(id, "S3-H"), ID.a); await sleep(100);
  ok((await md()).indexOf("**Figure 1.** something else") >= 0 && (await sent("setName")).pop().name === "S3-H", "renaming a manual name leaves the caption alone");

  // ---- 10. paste keeps sub / superscripts from other programs
  await load("# t\n\nend\n", []);
  await page.evaluate(() => rw.test.pasteAtEnd("<p>Word: H<sub>2</sub>SO<sub>4</sub>, x<span style=\"vertical-align:super\">3</span>, <span style=\"text-decoration:underline\">u</span></p>"));
  await sleep(150); m = await md();
  ok(m.indexOf("H<sub>2</sub>SO<sub>4</sub>, x<sup>3</sup>, <u>u</u>") >= 0, "pasted subscripts, superscripts and underline stay:\n" + m);

  // ---- 11. clear formatting
  await load("# t\n\n**bold <sub>2</sub>** <u>u</u>\n", []);
  await page.evaluate(() => { const v = rw.test.view(); rw.test.selectText(1 + v.state.doc.child(0).nodeSize, v.state.doc.content.size - 1); rw.test.clearFormatting(); });
  ok((await md()).trim().endsWith("bold 2 u"), "clear formatting: " + JSON.stringify(await md()));

  console.log("errors: " + JSON.stringify(errors.filter(e => e.indexOf("404") < 0)));
  console.log(fails ? fails + " FAILED" : "ALL PASSED");
  await browser.close();
})();
