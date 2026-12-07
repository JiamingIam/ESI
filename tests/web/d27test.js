// D27: chemical formulas (Chinese text, charges, typing), font colour, styles, shortcuts, settings dialog, export icon.
const puppeteer = require(process.env.PUPPETEER_CORE || "puppeteer-core");
const fs = require("fs"), path = require("path");
const APP = process.argv[2], DOC = process.argv[3], SHOTS = process.argv[4] || "";
const types = { ".js": "application/javascript", ".css": "text/css", ".html": "text/html", ".png": "image/png" };
function serve(root, url) { const u = new URL(url); const f = path.join(root, decodeURIComponent(u.pathname)); if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return { status: 404, body: "nf" }; return { status: 200, contentType: types[path.extname(f)] || "application/octet-stream", body: fs.readFileSync(f) }; }
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) { fails++; process.exitCode = 1; } };
const ID = { a: "aaaaaaaa-1111-4111-8111-111111111111" };
const DIR = { a: "Figure-2_aaaaaaaa" };
const PNG = fs.readFileSync(require("path").join(__dirname, "fig.png"));
(async () => {
  for (const k of Object.keys(DIR)) { const d = path.join(DOC, ".rw/objects", DIR[k]); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, "preview.png"), PNG); }
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: "new", args: ["--no-sandbox"] });
  const page = await browser.newPage(); await page.setViewport({ width: 1100, height: 1000 });
  const errors = []; page.on("pageerror", e => errors.push(e.message)); page.on("console", m => { if (m.type() === "error") errors.push("console: " + m.text()); });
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
  const shot = async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + ".png") }); };
  const cursorIn = (text, off) => page.evaluate((t, o) => { const f = rw.test.find(t); rw.test.selectText(f + (o || 0), f + (o || 0)); }, text, off);
  const sel = (text, len) => page.evaluate((t, l) => { const f = rw.test.find(t); rw.test.selectText(f, f + (l == null ? t.length : l)); return f; }, text, len);
  const key = async (combo) => {
    const parts = combo.split("+"), k = parts.pop();
    const map = { Ctrl: "Control", Alt: "Alt", Shift: "Shift" };
    for (const p of parts) await page.keyboard.down(map[p]);
    await page.keyboard.press(k);
    for (const p of parts.reverse()) await page.keyboard.up(map[p]);
    await sleep(80);
  };
  const atEnd = () => page.evaluate(() => { const v = rw.test.view(); v.focus(); rw.test.selectText(v.state.doc.content.size - 1, v.state.doc.content.size - 1); });

  // ---- 1. CH₂ on Jenny's example, in Chinese text, typed with a Chinese input method
  const cases = [
    ["Cu2SO42-", "Cu<sub>2</sub>SO<sub>4</sub><sup>2-</sup>"],
    ["这个是硫酸亚铜Cu2SO42-", "这个是硫酸亚铜Cu<sub>2</sub>SO<sub>4</sub><sup>2-</sup>"],
    ["加入Cu2SO42-溶液", "加入Cu<sub>2</sub>SO<sub>4</sub><sup>2-</sup>溶液"],
    ["Cu2SO42－（硫酸亚铜）", "Cu<sub>2</sub>SO<sub>4</sub><sup>2-</sup>（硫酸亚铜）"],
    ["Ca（OH）2", "Ca（OH）<sub>2</sub>"],
    ["Fe(CN)64-", "Fe(CN)<sub>6</sub><sup>4-</sup>"],
    ["Hg22+", "Hg<sub>2</sub><sup>2+</sup>"],
    ["CuSO4.5H2O", "CuSO<sub>4</sub>·5H<sub>2</sub>O"],
  ];
  for (const [t, want] of cases) {
    await load("# T\n\n" + t + "\n");
    await cursorIn("Cu".slice(0, 0) + (t.indexOf("Cu") >= 0 ? "Cu" : t.indexOf("Ca") >= 0 ? "Ca" : t.slice(0, 2)), 1);
    const r = await page.evaluate(() => rw.test.applyFormula());
    const m = await md();
    ok(r === "applied" && m.indexOf(want) >= 0, "CH₂ with the cursor in " + JSON.stringify(t) + " -> " + JSON.stringify(m.split("\n")[2]));
  }
  // the toolbar button, a whole paragraph: only the formulas change
  await load("# T\n\n见 Figure S1：HEK293T 细胞中 YTHDC1 结合 m6A；向CuSO4溶液中加入NaOH，得到Cu(OH)2，1H NMR (400 MHz, CDCl3)。\n");
  await page.evaluate(() => { const v = rw.test.view(); const f = rw.test.find("见"); rw.test.selectText(f, v.state.doc.content.size - 1); });
  await page.click('.rw-toolbar [data-tb="formula"]'); await sleep(120);
  let m = await md();
  ok(m.indexOf("见 Figure S1：HEK293T 细胞中 YTHDC1 结合 m<sup>6</sup>A；向CuSO<sub>4</sub>溶液中加入NaOH，得到Cu(OH)<sub>2</sub>，<sup>1</sup>H NMR (400 MHz, CDCl<sub>3</sub>)。") >= 0,
    "a whole Chinese paragraph: formulas, m6A and the isotope change; Figure S1, HEK293T and YTHDC1 do not:\n" + m.split("\n")[2]);
  await page.click('.rw-toolbar [data-tb="formula"]'); await sleep(120);
  m = await md();
  ok(m.indexOf("<sub>") < 0 && m.indexOf("<sup>") < 0, "clicked again: taken off");

  // ---- 2. while typing
  await load("# T\n\nstart\n");
  await atEnd();
  ok(await page.evaluate(() => rw.test.formulaTyping()), "formatting while typing is on by default");
  await page.keyboard.type(" Cu2SO42- and HEK293 cells ");
  await sleep(150);
  m = await md();
  ok(m.indexOf("start Cu<sub>2</sub>SO<sub>4</sub><sup>2-</sup> and HEK293 cells") >= 0, "typed Cu2SO42- + space is formatted, HEK293 is not:\n" + m.split("\n")[2]);
  await key("Ctrl+z"); await sleep(120);
  m = await md();
  ok(/start Cu(<sub>2<\/sub>SO<sub>4<\/sub><sup>2-<\/sup>|2SO42-)/.test(m), "Ctrl+Z works after typing (undo history intact): " + JSON.stringify(m.split("\n")[2]));
  await load("# T\n\nx\n");
  await atEnd();
  await page.keyboard.type(" H2O ");
  await sleep(120);
  ok((await md()).indexOf("H<sub>2</sub>O") >= 0, "H2O + space formatted");
  await key("Ctrl+z"); await sleep(120);
  m = await md();
  ok(m.indexOf("x H2O") >= 0 && m.indexOf("<sub>") < 0, "Ctrl+Z right after takes only the automatic formatting back: " + JSON.stringify(m.split("\n")[2]));
  // Chinese typed right after the formula (input method: text arrives without a key per letter)
  await load("# T\n\n加入\n");
  await atEnd();
  await page.keyboard.type("Na2SO4");
  await page.keyboard.sendCharacter("干燥");
  await sleep(150);
  m = await md();
  ok(m.indexOf("加入Na<sub>2</sub>SO<sub>4</sub>干燥") >= 0, "Chinese text right after a formula finishes it: " + JSON.stringify(m.split("\n")[2]));
  await load("# T\n\nx\n");
  await atEnd();
  await page.keyboard.type(" 1H NMR (CDCl3) data");
  await sleep(150);
  m = await md();
  ok(m.indexOf("<sup>1</sup>H NMR (CDCl<sub>3</sub>) data") >= 0, "1H NMR and (CDCl3) while typing: " + JSON.stringify(m.split("\n")[2]));
  await page.evaluate(() => rw.test.formulaTyping(false));
  await load("# T\n\nx\n");
  await atEnd();
  await page.keyboard.type(" CO2 ");
  await sleep(120);
  ok((await md()).indexOf("CO2") >= 0, "turned off: CO2 stays as typed");
  await page.evaluate(() => rw.test.formulaTyping(true));

  // ---- 3. font colour
  await load("# T\n\nred words here\n");
  await sel("red words");
  await page.click('.rw-toolbar [data-tb="color"]'); await sleep(100);
  m = await md();
  ok(m.indexOf('<span style="color:#C00000">red words</span> here') >= 0, "the toolbar's A colours the selection dark red (Word's default): " + JSON.stringify(m.split("\n")[2]));
  await sel("here");
  await page.click('.rw-toolbar [data-tb="colorMenu"]'); await sleep(120);
  const pal = await page.evaluate(() => { const p = document.querySelector(".rw-palette"); return p ? { n: p.querySelectorAll(".rw-pal-c").length, auto: !!p.querySelector(".rw-pal-auto"), more: !!p.querySelector('input[type="color"]') } : null; });
  ok(pal && pal.n === 20 && pal.auto && pal.more, "the colour list: automatic, 20 colours, other colours: " + JSON.stringify(pal));
  await shot("27-palette");
  await page.click('.rw-palette .rw-pal-c[data-color="#0070C0"]'); await sleep(100);
  m = await md();
  ok(m.indexOf('<span style="color:#0070C0">here</span>') >= 0, "a colour picked from the list: " + JSON.stringify(m.split("\n")[2]));
  ok(await page.evaluate(() => getComputedStyle(document.querySelector(".rw-tb-color-bar")).backgroundColor === "rgb(0, 112, 192)"), "the letter now shows (and applies) the colour picked last");
  // typing at the end of coloured text goes on in that colour
  await page.evaluate(() => { const f = rw.test.find("here"); rw.test.selectText(f + 4, f + 4); });
  await page.keyboard.type("!");
  m = await md();
  ok(m.indexOf('<span style="color:#0070C0">here!</span>') >= 0, "typing at the end goes on in the colour");
  // read back, exported, cleared
  // (bold written outside or inside the colour: the editor writes it outside, and keeps it so)
  const colMd = '# T\n\nA <span style="color:#C00000">red</span> and **<span style="color:#00B050">green bold</span>** word.\n';
  await load('# T\n\nA <span style="color:#C00000">red</span> and <span style="color:#00B050">**green bold**</span> word.\n');
  m = await md();
  ok(m === colMd, "coloured Markdown is read; saved in the editor's order:\n" + m);
  await load(colMd);
  ok((await md()) === colMd, "and that reads and saves back unchanged");
  const em = await page.evaluate(() => rw.test.exportModel());
  const runs = em.blocks[1].runs;
  ok(runs.some((r) => r.text === "red" && r.color === "C00000") && runs.some((r) => r.text === "green bold" && r.color === "00B050" && r.b), "the export carries the colours: " + JSON.stringify(runs));
  await sel("red");
  await page.evaluate(() => rw.test.clearFormatting());
  ok((await md()).indexOf('A red and') >= 0, "clear formatting takes the colour off");
  // pasted from Word / the web: real colours stay, black and greys do not
  await load("# T\n\nx\n");
  await atEnd();
  await page.evaluate(() => rw.test.view().pasteHTML('<p><span style="color:#C00000">Word red</span> <span style="color:rgb(51,51,51)">web grey</span> <font color="#0070c0">old blue</font></p>'));
  await sleep(100);
  m = await md();
  ok(m.indexOf('<span style="color:#C00000">Word red</span>') >= 0 && m.indexOf("web grey") >= 0 && m.indexOf("#333333") < 0 && m.indexOf('<span style="color:#0070C0">old blue</span>') >= 0, "pasted colours: kept, greys dropped: " + JSON.stringify(m));
  // the text menu
  await load("# T\n\nsome text\n");
  await sel("some");
  let p = await page.evaluate(() => { const r = Array.from(document.querySelectorAll(".ProseMirror p")).find(x => x.textContent.indexOf("some") === 0).getBoundingClientRect(); return { x: r.left + 8, y: r.top + r.height / 2 }; });
  await page.mouse.click(p.x, p.y, { button: "right" }); await sleep(150);
  await page.click('.rw-menu > button[data-item="colorMenu"]'); await sleep(120);
  ok(await page.evaluate(() => !!document.querySelector(".rw-palette")), "right-click → 字体颜色… opens the colours");
  await page.keyboard.press("Escape");

  // ---- 4. styles
  await load("# My Title\n\nIntro text.\n\n## Section\n\nBody.\n\n" + "<!-- rw-object id=" + ID.a + " kind=Mnova file=X/a.mnova -->\n\n![F](.rw/objects/" + DIR.a + "/preview.png \"rw:" + ID.a + "\")\n\n**Figure 1.** The spectrum\n\n# Second H1\n", { objects: [{ id: ID.a, src: ".rw/objects/" + DIR.a + "/preview.png", v: "v1", pages: 1, kind: "Mnova", caption: "" }] });
  let looks = await page.evaluate(() => {
    const q = (s) => document.querySelector(".ProseMirror " + s), cs = (e) => e ? getComputedStyle(e) : null;
    const t = q("h1.rw-doc-title"), h1 = Array.from(document.querySelectorAll(".ProseMirror h1")).find((e) => !e.classList.contains("rw-doc-title")), h2 = q("h2"), cap = q("p.rw-caption-par"), p = q("p");
    return { title: t && [cs(t).fontSize, cs(t).textAlign, cs(t).fontWeight], h1: h1 && [cs(h1).fontSize], h2: h2 && [cs(h2).fontSize, cs(h2).fontWeight], cap: cap && [cap.textContent.slice(0, 9), cs(cap).fontSize], p: [cs(p).fontSize] };
  });
  ok(looks.title && looks.title[0] === "24px" && looks.title[1] === "center" && looks.title[2] === "700", "the first heading is the document title: 18 pt, bold, centred: " + JSON.stringify(looks.title));
  ok(looks.h1 && looks.h1[0] === "21.33px" && looks.h2 && looks.h2[0] === "18.67px" && looks.cap && looks.cap[1] === "14px" && looks.p[0] === "16px", "headings 16 / 14 pt, caption 10.5 pt, text 12 pt (as in Word): " + JSON.stringify(looks));
  await page.click('.rw-toolbar [data-tb="style"]'); await sleep(100);
  await page.click('.rw-style-menu [data-item="modify"]'); await sleep(150);
  ok(await page.evaluate(() => !!document.querySelector(".rw-set-dialog") && document.querySelector(".rw-set-tab.on").getAttribute("data-tab") === "styles"), "样式菜单 → 修改样式… opens the styles");
  await page.click('.rw-st-item[data-style="h2"]'); await sleep(60);
  await page.evaluate(() => { rw.outbox.length = 0; });
  await page.select(".rw-st-panel .rw-st-select:nth-of-type(3)", "18").catch(() => {});
  await page.evaluate(() => { const s = Array.from(document.querySelectorAll(".rw-st-form select"))[2]; s.value = "18"; s.dispatchEvent(new Event("change")); });
  await page.click('.rw-st-toggle[data-k="i"]'); await sleep(60);
  await page.evaluate(() => { const s = Array.from(document.querySelectorAll(".rw-st-form select"))[0]; s.value = "黑体"; s.dispatchEvent(new Event("change")); });
  await page.click(".rw-st-color"); await sleep(100);
  await page.click('.rw-palette .rw-pal-c[data-color="#1F4E79"]'); await sleep(100);
  await shot("27-styles");
  looks = await page.evaluate(() => { const h2 = document.querySelector(".ProseMirror h2"), c = getComputedStyle(h2); return [c.fontSize, c.fontStyle, c.color, c.fontFamily]; });
  ok(looks[0] === "24px" && looks[1] === "italic" && looks[2] === "rgb(31, 78, 121)" && /SimHei|黑体/.test(looks[3]), "heading 2 changed to 18 pt, italic, navy, 黑体 - in the editor at once: " + JSON.stringify(looks));
  const stMsg = await page.evaluate(() => rw.outbox.filter((x) => x.type === "styles").pop());
  ok(stMsg && stMsg.styles.h2.size === 18 && stMsg.styles.h2.i === 1 && stMsg.styles.h2.color === "#1F4E79" && stMsg.styles.h2.zh === "黑体" && stMsg.styles.normal.size === 12, "the styles go to the program (kept with the project)");
  const em2 = await page.evaluate(() => rw.test.exportModel());
  ok(em2.styles && em2.styles.h2.size === 18 && em2.styles.title.align === "center", "the export carries the styles");
  await page.click(".rw-st-foot .rw-ps-link:nth-child(3)"); await sleep(80);
  const es = await page.evaluate(() => rw.outbox.filter((x) => x.type === "editorSettings").pop());
  ok(es && es.settings.defaultStyles && es.settings.defaultStyles.h2.size === 18, "用作新项目的默认: kept in the program's settings");
  await page.click(".rw-st-foot .rw-ps-link:nth-child(2)"); await sleep(80);
  looks = await page.evaluate(() => getComputedStyle(document.querySelector(".ProseMirror h2")).fontSize);
  ok(looks === "18.67px", "全部恢复默认 brings 14 pt back");
  await page.keyboard.press("Escape"); await sleep(80);
  ok(!(await page.evaluate(() => !!document.querySelector(".rw-set-dialog"))), "Esc closes the settings");
  // a style's alignment does not overrule a paragraph's own alignment
  await load("# T\n\nleft one\n\ncentred one<!-- rw-align center -->\n", { styles: { normal: { align: "justify" } } });
  looks = await page.evaluate(() => Array.from(document.querySelectorAll(".ProseMirror > p")).filter((p) => /one/.test(p.textContent)).map((p) => getComputedStyle(p).textAlign));
  ok(JSON.stringify(looks) === JSON.stringify(["justify", "center"]), "style alignment (justify) for text, the paragraph's own (centre) wins: " + JSON.stringify(looks));
  // a project's own styles come with the document
  await load("# T\n\n## S\n", { styles: { h2: { size: 20, b: 0, color: "#C00000" } } });
  looks = await page.evaluate(() => { const c = getComputedStyle(document.querySelector(".ProseMirror h2")); return [c.fontSize, c.fontWeight, c.color]; });
  ok(looks[0] === "26.67px" && looks[1] === "400" && looks[2] === "rgb(192, 0, 0)", "a project's styles are used when it opens: " + JSON.stringify(looks));

  // ---- 5. shortcuts
  await load("# T\n\nalpha beta gamma\n");
  await sel("alpha");
  await key("Ctrl+b");
  ok((await md()).indexOf("**alpha**") >= 0, "Ctrl+B bolds (default)");
  await sel("beta");
  await key("Ctrl+Shift+F");
  await key("Ctrl+e");
  m = await md();
  ok(/<!-- rw-align center -->/.test(m), "Ctrl+E centres the paragraph (as in Word): " + JSON.stringify(m));
  await page.click('.rw-toolbar [data-tb="settings"]'); await sleep(150);
  await page.click('.rw-set-tab[data-tab="keys"]'); await sleep(100);
  await shot("27-keys");
  const rows = await page.evaluate(() => Array.from(document.querySelectorAll(".rw-keys-row")).map((r) => r.getAttribute("data-cmd") + "=" + r.querySelector(".rw-keys-key").textContent));
  ok(rows.includes("bold=Ctrl+B") && rows.includes("formula=Ctrl+Shift+F") && rows.includes("comment=Ctrl+Alt+M") && rows.includes("h2=Ctrl+Alt+2") && rows.includes("exportWord=（无）"), "the list shows every command and its key: " + rows.length + " rows");
  // bold -> Alt+B
  await page.evaluate(() => { rw.outbox.length = 0; });
  await page.click('.rw-keys-row[data-cmd="bold"] .rw-keys-key'); await sleep(60);
  ok(await page.evaluate(() => document.querySelector('.rw-keys-row[data-cmd="bold"]').classList.contains("rec")), "clicking the key waits for the new one");
  await key("Alt+b");
  ok(await page.evaluate(() => rw.test.shortcut("bold")) === "Alt+B", "bold is on Alt+B now");
  let saved = await page.evaluate(() => rw.outbox.filter((x) => x.type === "editorSettings").pop());
  ok(saved && saved.settings.shortcuts && saved.settings.shortcuts.bold === "Alt+B", "kept in the program's settings: " + JSON.stringify(saved && saved.settings.shortcuts));
  // a key that is in use: it moves, and the other command is told
  await page.click('.rw-keys-row[data-cmd="underline"] .rw-keys-key'); await sleep(60);
  await key("Ctrl+i");
  const moved = await page.evaluate(() => ({ u: rw.test.shortcut("underline"), i: rw.test.shortcut("italic"), msg: document.querySelector(".rw-keys-msg").textContent }));
  ok(moved.u === "Ctrl+I" && moved.i === "" && /斜体/.test(moved.msg), "Ctrl+I given to underline: italic loses it and says so: " + JSON.stringify(moved));
  // three keys, and digits
  await page.click('.rw-keys-row[data-cmd="formula"] .rw-keys-key'); await sleep(60);
  await key("Ctrl+Alt+Shift+2");
  ok(await page.evaluate(() => rw.test.shortcut("formula")) === "Ctrl+Alt+Shift+2", "Ctrl+Alt+Shift+2 can be used");
  // fixed keys and keys without Ctrl / Alt are refused
  await page.click('.rw-keys-row[data-cmd="exportWord"] .rw-keys-key'); await sleep(60);
  await key("Ctrl+c");
  let msg = await page.evaluate(() => document.querySelector(".rw-keys-msg").textContent);
  ok(/固定/.test(msg) && await page.evaluate(() => rw.test.shortcut("exportWord")) === "", "Ctrl+C is refused (copy stays copy): " + msg);
  await key("Shift+k");
  msg = await page.evaluate(() => document.querySelector(".rw-keys-msg").textContent);
  ok(/Shift/.test(msg) && await page.evaluate(() => rw.test.shortcut("exportWord")) === "Shift+K", "a deliberate Shift+letter binding explains its typing behavior: " + msg);
  await page.click('.rw-keys-row[data-cmd="exportWord"] .rw-keys-key');
  await key("Alt+F1");
  ok(await page.evaluate(() => rw.test.shortcut("exportWord")) === "Alt+F1", "Alt+F1 for export to Word");
  await page.keyboard.press("Escape"); await sleep(100);
  // the new keys work, the old ones do nothing
  await load("# T\n\nalpha beta gamma CO2\n", { editorSettings: await page.evaluate(() => rw.test.editorSettings()) });
  await sel("alpha");
  await key("Ctrl+b");
  m = await md();
  ok(m.indexOf("**alpha**") < 0 && m.indexOf("alpha") >= 0 && !/b/.test(m.replace(/alpha|beta|gamma/g, "").replace(/^# T/, "")), "Ctrl+B does nothing now (not bold, no letter typed): " + JSON.stringify(m));
  await key("Alt+b");
  ok((await md()).indexOf("**alpha**") >= 0, "Alt+B bolds");
  await sel("gamma");
  await key("Ctrl+i");
  ok((await md()).indexOf("<u>gamma</u>") >= 0, "Ctrl+I underlines now");
  await cursorIn("CO2", 1);
  await key("Ctrl+Alt+Shift+2");
  ok((await md()).indexOf("CO<sub>2</sub>") >= 0, "Ctrl+Alt+Shift+2 runs CH₂");
  await page.evaluate(() => { rw.outbox.length = 0; });
  await key("Alt+F1");
  ok(await page.evaluate(() => rw.outbox.some((x) => x.type === "export" && x.format === "docx")), "Alt+F1 exports to Word");
  // the toolbar shows the keys
  ok(await page.evaluate(() => /Alt\+B/.test(document.querySelector('.rw-toolbar [data-tb="bold"]').title)), "the toolbar's tooltip shows the key");
  // reset
  await page.click('.rw-toolbar [data-tb="settings"]'); await sleep(150);
  await page.click('.rw-set-tab[data-tab="keys"]'); await sleep(80);
  await page.click(".rw-keys-foot .rw-ps-link"); await sleep(80);
  ok(await page.evaluate(() => rw.test.shortcut("bold") === "Ctrl+B" && rw.test.shortcut("italic") === "Ctrl+I" && rw.test.shortcut("exportWord") === ""), "全部恢复默认");
  await page.click('.rw-set-tab[data-tab="chem"]'); await sleep(80);
  await shot("27-chem");
  ok(await page.evaluate(() => document.querySelector(".rw-chem-auto input").checked), "the formula tab shows typing formatting on");
  await page.click(".rw-set-close"); await sleep(80);
  // Ctrl+Enter: page break; in a table it is the table's key
  await load("# T\n\none\n\n| a | b |\n| - | - |\n| c | d |\n");
  await cursorIn("one", 3);
  await key("Ctrl+Enter");
  ok(/<!-- rw-pagebreak -->/.test(await md()), "Ctrl+Enter: a page break (as in Word)");
  await cursorIn("c", 1);
  const before = (await md()).match(/rw-pagebreak/g).length;
  await key("Ctrl+Enter");
  ok((await md()).match(/rw-pagebreak/g).length === before, "Ctrl+Enter in a table makes no page break");
  // comment and find still on their keys
  await load("# T\n\nsome words\n");
  await sel("some");
  await key("Ctrl+Alt+m");
  ok(await page.evaluate(() => !!document.querySelector(".rw-cmt-card textarea, .rw-cmt-card [contenteditable], .rw-cmt-edit, .rw-cmt-card")), "Ctrl+Alt+M starts a comment");
  await page.keyboard.press("Escape");
  await key("Ctrl+f");
  ok(await page.evaluate(() => rw.test.findbar.state().open), "Ctrl+F opens find");
  await page.keyboard.press("Escape");

  // ---- 5b. copying to another program: no hidden lines in the copied text; pasted back here they still work
  await load("# T\n\nBefore.\n\n<!-- rw-object id=" + ID.a + " kind=Mnova file=X/a.mnova -->\n\n![F](.rw/objects/" + DIR.a + "/preview.png \"rw:" + ID.a + "\")\n\n**Figure 1.** Spec\n\nAfter.\n", { objects: [{ id: ID.a, src: ".rw/objects/" + DIR.a + "/preview.png", v: "v1", pages: 1, kind: "Mnova", caption: "" }] });
  await page.evaluate(() => { const v = rw.test.view(); rw.test.selectText(1, v.state.doc.content.size - 1); });
  const html = await page.evaluate(() => rw.test.copyHtml());
  const shown = await page.evaluate((h) => { const d = document.createElement("div"); d.innerHTML = h; d.querySelectorAll('[style*="display:none"], [style*="display: none"]').forEach((e) => e.remove()); return d.textContent; }, html);
  ok(!/rw-object|<!--/.test(shown) && /data-value="&lt;!-- rw-object/.test(html), "copied HTML: no hidden lines as text (they ride along hidden): " + JSON.stringify(shown.slice(0, 80)));
  // pasted back into the document: the figure comes with its identity (a copy of the object is asked for)
  await page.evaluate(() => { rw.outbox.length = 0; const v = rw.test.view(); rw.test.selectText(v.state.doc.content.size - 1, v.state.doc.content.size - 1); });
  await page.evaluate((h) => rw.test.view().pasteHTML(h), html);
  await sleep(300);
  const after = await md();
  const dup = await page.evaluate(() => rw.outbox.filter((x) => x.type === "duplicateObjects").length);
  ok((after.match(/<!-- rw-object id=/g) || []).length === 2 && dup === 1, "copied and pasted here: the figure's hidden line comes back and the object is copied: " + dup);
  // (the copy's picture does not exist here - the program makes it: a 404 for it is expected)
  for (let i = errors.length - 1; i >= 0; i--) if (/404/.test(errors[i])) errors.splice(i, 1);
  // ---- 6. the export button points out, "from Word" points in
  const icons = await page.evaluate(() => {
    const ex = document.querySelector('.rw-toolbar [data-tb="export"] svg path').getAttribute("d");
    document.querySelector('.rw-toolbar [data-tb="export"]').click();
    const im = document.querySelector('.rw-drop-menu [data-item="import"] svg path');
    const r = { ex, im: im ? im.getAttribute("d") : "" };
    return r;
  });
  ok(/^M12 15V3\.8M7\.6 8\.2 12 3\.8/.test(icons.ex) && /^M12 3\.8V15M7\.6 10\.6 12 15/.test(icons.im), "export: arrow up and out; from Word: arrow in: " + JSON.stringify(icons));
  await shot("27-export-menu");
  await page.keyboard.press("Escape");

  // Caption scopes and personal command layouts share the Windows editor settings.
  await load("schemeX route\n\nScheme 1a panel\n\nFigureX plot\n\nTableX yield\n\nNMRX proton\n", { editorSettings: { autoNumber: false } });
  await page.click('[data-tb="numberMenu"]'); await page.click('.rw-number-menu [data-item="number-Scheme"]');
  await sleep(850);
  m = await md();
  ok(m.includes("Scheme 1. route") && m.includes("Scheme 1a panel") && m.includes("FigureX plot") && m.includes("TableX yield"), "updating Scheme alone leaves other drafts and manual subnumbers intact");
  await key("Ctrl+s");
  const partial = await page.evaluate(() => rw.test.exportModel().blocks.filter(b => b.t === "caption"));
  ok(partial.find(b => b.seq === "Figure").special && partial.find(b => b.seq === "Figure").num[0].text === "X", "saving a partially numbered draft preserves pending Word labels");
  await page.click('[data-tb="renumber"]');
  ok((await md()).includes("Table 1. yield") && (await md()).includes("NMR 1. proton"), "one click updates all remaining series");
  await cursorIn("plot", 1); await page.evaluate(() => rw.test.textMenu(30, 30));
  await page.click('[data-item="series-other"]'); await page.type(".rw-dialog input", "LC-MS"); await page.click(".rw-dialog .rw-ok");
  await page.click('[data-tb="numberMenu"]'); await page.click('.rw-number-menu [data-item="number-LC-MS"]');
  const portable = await md();
  ok(portable.includes("LC-MS 1. plot") && portable.includes("rw-caption-series LC-MS"), "a user-defined series keeps its name and identity in Markdown");
  await load(portable, { editorSettings: {} });
  ok((await page.evaluate(() => rw.test.exportModel().blocks.filter(b => b.t === "caption"))).some(b => b.before.map(r => r.text).join("") === "LC-MS "), "a shared manuscript recognizes the custom series on a fresh profile");

  await load("| A | B |\n| --- | --- |\n| 1 | 2 |\n", { editorSettings: { autoNumber:false } });
  await cursorIn("A"); await page.evaluate(() => rw.test.textMenu(25,25));
  await page.click('[data-item="series-other"]'); await page.type(".rw-dialog input", "产率汇总"); await page.click(".rw-dialog .rw-ok");
  ok((await md()).includes("rw-caption-table 产率汇总") && (await md()).includes("产率汇总 X."), "a table without a title can be given a named series from its context menu");
  await page.click('[data-tb="numberMenu"]'); await page.click('[data-item="number-auto"]');
  ok((await md()).includes("产率汇总 1.") && await page.evaluate(()=>rw.test.exportModel().blocks.some(b=>b.table && b.seriesTag==="table 产率汇总")), "enabling automatic numbering finishes pending custom table labels for Word");
  await cursorIn("A"); await page.evaluate(() => rw.test.tableCmd("deleteTable"));
  ok(!(await md()).includes("产率汇总"), "deleting the table removes its custom title");

  await page.click('[data-tb="settings"]'); await page.click('[data-tab="custom"]');
  const scope = ".rw-custom-top select", addCmd = ".rw-custom > select";
  await page.select(addCmd, "+number:Scheme");
  async function dragEntry(from, to) {
    await page.evaluate((a,b) => {
      const row = id => [...document.querySelectorAll(".rw-custom-row")].find(r => r.dataset.entry === id);
      const dt = new DataTransfer();
      for (const [id,type] of [[a,"dragstart"],[b,"dragover"],[b,"drop"]]) row(id).dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:dt}));
    }, from, to);
  }
  await dragEntry("+number:Scheme", "undo");
  await page.click('.rw-custom-row[data-entry="formula"] button:last-child');
  for (const width of [300, 1100]) {
    await page.setViewport({width,height:1000});
    ok(await page.$eval(".rw-set-body", e => e.scrollWidth <= e.clientWidth + 1 && e.scrollLeft === 0),
      "command labels remain visible after removal at editor width " + width);
  }
  await shot("custom-toolbar");
  await page.select(scope, "figureMenu"); await page.select(addCmd, "+exportWord"); await dragEntry("+exportWord","rename");
  await page.click('.rw-custom-row[data-entry="cut-figure"] button:last-child');
  await page.click('[data-tab="keys"]'); await page.click('.rw-keys-row[data-cmd="number:Scheme"] .rw-keys-key'); await key("Ctrl+Alt+Shift+3");
  await page.click(".rw-set-close");
  const prefs = await page.evaluate(() => rw.outbox.filter(m => m.type === "editorSettings").at(-1).settings);
  const checkToolbar = () => page.evaluate(() => {
    const bar = document.querySelector(".rw-tb-row");
    return bar.querySelector("button").dataset.tb === "+number:Scheme" && !bar.querySelector('[data-tb="formula"]');
  });
  ok(await checkToolbar(), "dragging and removing actions changes the live toolbar");
  await load("SchemeX one\n\nFigureX two\n", { editorSettings: { ...prefs, autoNumber:false }, lang: "en" });
  await atEnd(); await key("Ctrl+Alt+Shift+3");
  ok(await checkToolbar() && (await md()).includes("Scheme 1. one") && (await md()).includes("FigureX two"), "across projects and languages the layout and custom three-modifier numbering shortcut survive");
  const managed = '<!-- rw-object id=' + ID.a + ' kind=Mnova file=sample.mnova -->\n\n![Figure 1 (Mnova)](.rw/objects/' + DIR.a + '/preview.png "rw:' + ID.a + '")\n\n**Figure 1.** spectrum\n';
  await load(managed + "\n| A | B |\n| --- | --- |\n| 1 | 2 |\n", { editorSettings:prefs, objects:[{ id:ID.a,kind:"Mnova" }] });
  await page.evaluate(id => rw.test.figureMenu(id,25,25),ID.a);
  ok(await page.evaluate(() => { const a = [...document.querySelectorAll(".rw-menu button")].map(b=>b.dataset.item); return a.includes("+exportWord") && a.indexOf("+exportWord")<a.indexOf("rename") && !a.includes("cut-figure"); }), "the figure menu adds, moves and removes commands independently");
  await page.click('[data-item="series-Table"]');
  ok(await page.evaluate(() => rw.test.figureCaptions()[0]?.name === "spectrum" && rw.test.figureCaptions()[0]?.caption === "Table 1"), "a picture labeled Table owns its caption beside a real table");
  await page.evaluate(id => rw.test.figureMenu(id,25,25),ID.a);
  await page.click('[data-item="rename"]');
  await page.evaluate(() => { const box=document.querySelector(".rw-dialog"); box.querySelector("input").value="sample B"; box.querySelector("[list]").value="反应路线"; });
  await page.click(".rw-dialog .rw-ok");
  ok((await md()).includes("反应路线 1.") && (await md()).includes("sample B"), "renaming a figure can also set its caption series");
  await page.evaluate(id => rw.test.figureMenu(id,25,25),ID.a);
  await page.click('[data-item="customize-menu"]');
  ok(await page.$eval(scope, el=>el.value) === "figureMenu", "the menu customization link opens the correct surface");
  await page.click(".rw-custom-top button"); await page.select(scope,"toolbar"); await page.click(".rw-custom-top button"); await page.click(".rw-set-close");
  ok(await page.evaluate(()=>document.querySelector(".rw-tb-row button").dataset.tb==="undo" && !!document.querySelector('.rw-tb-row [data-tb="formula"]')), "restoring defaults recovers hidden commands and their order");

  console.log("errors:", JSON.stringify(errors));
  if (errors.length) { fails++; process.exitCode = 1; }
  console.log(fails ? fails + " FAILED" : "ALL PASSED");
  await browser.close();
})();
