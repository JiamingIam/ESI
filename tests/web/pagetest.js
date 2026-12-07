// Serves the editor exactly like WebView2's virtual hosts and checks the figure behaviours.
const puppeteer = require(process.env.PUPPETEER_CORE || "puppeteer-core");
const fs = require("fs"), path = require("path");
const APP = process.argv[2], DOC = process.argv[3] || fs.mkdtempSync(path.join(require("os").tmpdir(), "esi-pagetest-"));
if (!process.argv[3]) {
  fs.copyFileSync(path.join(__dirname, "page-fixture.md"), path.join(DOC, "report.md"));
  for (const folder of ["Figure-1_3186e021", "Figure-2_92144801"]) {
    const target = path.join(DOC, "objects", folder);
    fs.mkdirSync(target, { recursive: true });
    fs.copyFileSync(path.join(__dirname, "fig.png"), path.join(target, "preview.png"));
  }
}
const types = { ".js": "application/javascript", ".css": "text/css", ".html": "text/html", ".png": "image/png", ".json": "application/json" };
function serve(root, url) {
  const u = new URL(url); const f = path.join(root, decodeURIComponent(u.pathname));
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { console.log("   (404 " + u.pathname + ")"); return { status: 404, body: "nf" }; }
  return { status: 200, contentType: types[path.extname(f)] || "application/octet-stream", body: fs.readFileSync(f) };
}
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) process.exitCode = 1; };
(async () => {
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: "new", args: ["--no-sandbox"] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1100, height: 1400 });
  const errors = []; page.on("pageerror", e => errors.push(e.message)); page.on("console", m => { if (m.type() === "error") errors.push("console: " + m.text()); });
  await page.setRequestInterception(true);
  const requested = [];
  page.on("request", r => {
    const u = r.url(); requested.push(u);
    if (u.startsWith("https://rw-app.example/")) return r.respond(serve(APP, u));
    if (u.startsWith("https://rw-doc.example/")) return r.respond(serve(DOC, u));
    if (u.startsWith("data:")) return r.continue();
    errors.push("EXTERNAL REQUEST " + u); r.abort();
  });
  await page.goto("https://rw-app.example/index.html");
  await page.waitForFunction(() => window.rw && window.rw.outbox.some(m => m.type === "ready"), { timeout: 15000 });
  const md = fs.readFileSync(path.join(DOC, "report.md"), "utf8");
  const objs = [
    { id: "3186e021-0d7e-4370-85f4-1a8282e803ad", src: "objects/Figure-1_3186e021/preview.png", v: "aaaa1111", pages: 1, kind: "Mnova" },
    { id: "92144801-ad2d-40f5-a8ce-48d5ca39bb82", src: "objects/Figure-2_92144801/preview.png", v: "bbbb2222", pages: 2, kind: "Mnova" }];
  await page.evaluate((m, o) => window.rw.handle({ type: "load", markdown: m, docBase: "https://rw-doc.example/", objects: o, lang: "zh" }), md, objs);
  await page.waitForFunction(() => window.rw.outbox.some(m => m.type === "loaded"), { timeout: 15000 });
  await page.waitForFunction(() => Array.from(document.querySelectorAll(".rw-figure img")).every(i => i.complete && i.naturalWidth > 0), { timeout: 10000 }).catch(() => {});
  const info = await page.evaluate(() => ({
    figures: document.querySelectorAll(".rw-figure.rw-object").length,
    srcs: Array.from(document.querySelectorAll(".rw-figure img")).map(i => i.getAttribute("src") + " w=" + i.naturalWidth),
    badges: Array.from(document.querySelectorAll(".rw-badge")).filter(b => !b.hidden).map(b => b.textContent),
    markersVisible: Array.from(document.querySelectorAll(".rw-marker")).filter(e => e.offsetParent !== null).length,
    markers: document.querySelectorAll(".rw-marker").length,
    commentTextVisible: document.body.innerText.indexOf("rw-object") >= 0,
  }));
  console.log(JSON.stringify(info, null, 1));
  ok(info.figures === 2, "two editable figures rendered");
  ok(info.srcs.every(s => /rwv=/.test(s) && !/ w=0$/.test(s)), "previews loaded from the project folder with version tokens");
  ok(info.badges.length === 1 && info.badges[0].indexOf("共 2 页") === 0, "multi-page badge only on Figure 2");
  ok(info.markers === 2 && info.markersVisible === 0 && !info.commentTextVisible, "object identity lines kept but hidden");
  const baseline = await page.evaluate(() => window.rw.outbox.find(m => m.type === "loaded").markdown);
  fs.writeFileSync(require("path").join(require("os").tmpdir(), "baseline.md"), baseline);
  ok(baseline.indexOf('"rw:3186e021-0d7e-4370-85f4-1a8282e803ad"') > 0 && baseline.indexOf("<!-- rw-object id=92144801") >= 0, "baseline keeps rw: titles and markers");
  await page.screenshot({ path: require("path").join(require("os").tmpdir(), "shot1.png") });
  // double-click
  const box = await (await page.$(".rw-figure.rw-object img")).boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { count: 2, clickCount: 2 });
  await new Promise(r => setTimeout(r, 200));
  const opened = await page.evaluate(() => window.rw.outbox.filter(m => m.type === "openObject"));
  ok(opened.length === 1 && opened[0].id === "3186e021-0d7e-4370-85f4-1a8282e803ad", "double-click asks the host to open Figure 1 (" + JSON.stringify(opened) + ")");
  // editing state + live preview
  await page.evaluate(() => { rw.handle({ type: "objectState", id: "3186e021-0d7e-4370-85f4-1a8282e803ad", state: "editing" }); rw.handle({ type: "preview", id: "3186e021-0d7e-4370-85f4-1a8282e803ad", src: "objects/Figure-1_3186e021/preview.png", v: "cccc3333" }); });
  const st = await page.evaluate(() => ({ editing: document.querySelectorAll(".rw-editing").length, label: (document.querySelector(".rw-state:not([hidden])") || {}).textContent, src: document.querySelector(".rw-figure img").getAttribute("src") }));
  ok(st.editing === 1 && /Mnova/.test(st.label || "") && /rwv=cccc3333/.test(st.src), "editing outline + live preview refresh (" + JSON.stringify(st) + ")");
  await page.screenshot({ path: require("path").join(require("os").tmpdir(), "shot2.png") });
  // ending the editing from the document (Jenny, 2026-11-15): button on the frame, a click elsewhere, typing; not a click on the figure itself
  const F1 = "3186e021-0d7e-4370-85f4-1a8282e803ad";
  const finishes = () => page.evaluate(() => window.rw.outbox.filter(m => m.type === "finishEditing").map(m => m.reason));
  const btn = await page.evaluate(() => { const b = document.querySelector(".rw-figure.rw-editing .rw-done"); return b && !b.hidden ? b.textContent : null; });
  ok(btn === "完成编辑 ✓", "the figure being edited shows a done button on its frame (" + btn + ")");
  const fbox = await (await page.$(".rw-figure.rw-editing img")).boundingBox();
  await page.mouse.click(fbox.x + fbox.width / 2, fbox.y + fbox.height / 2);
  await new Promise(r => setTimeout(r, 600));
  ok((await finishes()).length === 0, "a click on the figure being edited does not end editing");
  const bbox = await (await page.$(".rw-figure.rw-editing .rw-done")).boundingBox();
  await page.mouse.click(bbox.x + bbox.width / 2, bbox.y + bbox.height / 2);
  await new Promise(r => setTimeout(r, 200));
  ok(JSON.stringify(await finishes()) === '["done button"]', "the done button ends editing (" + JSON.stringify(await finishes()) + ")");
  await page.evaluate((id) => rw.handle({ type: "objectState", id, state: "editing" }), F1);
  const hbox = await (await page.$(".ProseMirror h1")).boundingBox();
  await page.mouse.click(hbox.x + 20, hbox.y + hbox.height / 2);
  await new Promise(r => setTimeout(r, 200));
  ok((await finishes())[1] === "click in the document", "a click elsewhere in the document ends editing (" + JSON.stringify(await finishes()) + ")");
  await page.evaluate((id) => { rw.handle({ type: "objectState", id, state: "editing" }); document.dispatchEvent(new KeyboardEvent("keydown", { key: "x", bubbles: true })); }, F1);
  await new Promise(r => setTimeout(r, 100));
  ok((await finishes())[2] === "typing", "typing ends editing (" + JSON.stringify(await finishes()) + ")");
  await page.evaluate((id) => { rw.handle({ type: "objectState", id, state: "editing" }); document.dispatchEvent(new KeyboardEvent("keydown", { key: "x", bubbles: true })); document.dispatchEvent(new KeyboardEvent("keydown", { key: "y", bubbles: true })); }, F1);
  await new Promise(r => setTimeout(r, 100));
  ok((await finishes()).length === 4, "asked only once per editing session");
  await page.evaluate((id) => rw.handle({ type: "objectState", id, state: "idle" }), F1);
  const changedBefore = await page.evaluate(() => window.rw.outbox.filter(m => m.type === "changed").length);
  ok(changedBefore === 0, "no 'changed' message without an edit");
  // typing -> changed
  await page.evaluate(() => rw.test.typeAtEnd(" 新加的一句话。"));
  await new Promise(r => setTimeout(r, 800));
  const ch = await page.evaluate(() => window.rw.outbox.filter(m => m.type === "changed"));
  ok(ch.length === 1 && ch[0].markdown.indexOf("新加的一句话") > 0, "an edit sends one 'changed' message");
  const cap1 = (ch[0].captions || []).find(c => c.id === "3186e021-0d7e-4370-85f4-1a8282e803ad");
  ok(!!cap1 && cap1.label === "Figure 1." && cap1.text.indexOf("要修改这张图") === 0, "changes carry each figure's caption (its name) (" + JSON.stringify(cap1) + ")");
  // internal copy/paste -> independent duplicate
  const fig = await page.evaluate(() => rw.test.figureSlice(0));
  await page.evaluate((h) => rw.test.pasteAtEnd(h), fig.html);
  await new Promise(r => setTimeout(r, 800));
  const dup = await page.evaluate(() => window.rw.outbox.filter(m => m.type === "duplicateObjects"));
  const mdAfter = await page.evaluate(() => rw.getMarkdown());
  ok(dup.length === 1 && dup[0].pairs[0].from === "3186e021-0d7e-4370-85f4-1a8282e803ad", "copying a figure asks for an independent copy (" + JSON.stringify(dup.map(d => d.pairs)) + ")");
  const newId = dup.length ? dup[0].pairs[0].to : "x";
  ok(mdAfter.indexOf('"rw:' + newId + '"') > 0 && mdAfter.indexOf("objects/" + dup[0].pairs[0].toDir + "/preview.png") > 0, "pasted figure has the new id and folder");
  ok(/\n\n!\[Figure 1 \(Mnova\)\]\(objects\/Figure-1_[0-9a-f]{8}\/preview\.png/.test(mdAfter.slice(mdAfter.indexOf("Objects.md")) ), "a figure pasted at the end of a text line gets its own paragraph");
  // cut + paste = move (no duplicate)
  const fig2 = await page.evaluate(() => rw.test.figureSlice(1));
  await page.evaluate((p) => rw.test.deleteAt(p), fig2.pos);
  await page.evaluate((h) => rw.test.pasteAtEnd(h), fig2.html);
  await new Promise(r => setTimeout(r, 600));
  const dup2 = await page.evaluate(() => window.rw.outbox.filter(m => m.type === "duplicateObjects").length);
  const mdMoved = await page.evaluate(() => rw.getMarkdown());
  ok(dup2 === 1 && mdMoved.indexOf('"rw:92144801-ad2d-40f5-a8ce-48d5ca39bb82"') > 0, "cut + paste keeps the same object (a move)");
  // data: picture dropped from pasted HTML
  await page.evaluate(() => rw.test.pasteAtEnd('<p>x<img src="data:image/png;base64,iVBORw0KGgo=">y</p>'));
  await new Promise(r => setTimeout(r, 300));
  const md3 = await page.evaluate(() => rw.getMarkdown());
  ok(md3.indexOf("data:image") < 0, "pasted data: pictures are not put into the Markdown");
  // insertFigure from host
  await page.evaluate(() => rw.handle({ type: "insertFigure", markdown: '<!-- rw-object id=11111111-2222-3333-4444-555555555555 kind=ChemDraw file=objects/Figure-3_11111111/Figure-3.cdx -->\n\n![Figure 3 (ChemDraw)](objects/Figure-3_11111111/preview.png "rw:11111111-2222-3333-4444-555555555555")\n\n**Figure 3.** \n', objects: [{ id: "11111111-2222-3333-4444-555555555555", src: "objects/Figure-3_11111111/preview.png", v: "dddd", pages: 1, kind: "ChemDraw" }] }));
  await new Promise(r => setTimeout(r, 800));
  const md4 = await page.evaluate(() => rw.getMarkdown());
  ok(md4.indexOf('"rw:11111111-2222-3333-4444-555555555555"') > 0 && md4.indexOf("<!-- rw-object id=11111111") >= 0, "host-inserted figure block is in the Markdown");
  fs.writeFileSync(require("path").join(require("os").tmpdir(), "final.md"), md4);
  await page.screenshot({ path: require("path").join(require("os").tmpdir(), "shot3.png"), fullPage: true });
  // after a figure was double-clicked (edited on the left) the editor selection may be lost (focus elsewhere; the
  // device showed it jumping to the start of the heading). The next figure must go right after the edited one,
  // and must never split the heading.
  await page.evaluate(() => document.querySelector('.rw-figure[data-rw-id="3186e021-0d7e-4370-85f4-1a8282e803ad"]').scrollIntoView({ block: "center" }));
  const f1 = await (await page.$('.rw-figure[data-rw-id="3186e021-0d7e-4370-85f4-1a8282e803ad"] img')).boundingBox();
  await page.mouse.click(f1.x + f1.width / 2, f1.y + f1.height / 2, { count: 2, clickCount: 2 });
  await new Promise(r => setTimeout(r, 200));
  await page.evaluate(() => rw.test.selectStart());
  await page.evaluate(() => rw.handle({ type: "insertFigure", markdown: '<!-- rw-object id=33333333-2222-3333-4444-555555555555 kind=Mnova file=objects/Figure-9_33333333/Figure-9.mnova -->\n\n![Figure 9 (Mnova)](objects/Figure-9_33333333/preview.png "rw:33333333-2222-3333-4444-555555555555")\n\n**Figure 9.** after the edited one\n', objects: [{ id: "33333333-2222-3333-4444-555555555555", src: "objects/Figure-9_33333333/preview.png", v: "ffff", pages: 1, kind: "Mnova" }] }));
  await new Promise(r => setTimeout(r, 600));
  const md6 = await page.evaluate(() => rw.getMarkdown());
  const firstFig = md6.indexOf('"rw:3186e021'), fig9 = md6.indexOf('"rw:33333333');
  const between = md6.slice(firstFig, fig9);
  ok(fig9 > firstFig && between.indexOf("rw:") === between.lastIndexOf("rw:") && between.indexOf("**Figure 1.**") > 0 && !/^#\s*$/m.test(md6) && md6.indexOf("# 外部编辑测试") >= 0 && md6.indexOf("# 外部编辑测试") < firstFig,
     "a figure inserted after editing goes right after the edited figure, the heading stays whole (" + md6.slice(Math.max(0, fig9 - 260), fig9 + 60).replace(/\n/g, "⏎") + ")");
  // a key released in the editor after a dialog (no key press seen here) and a selection moved without the user
  // (focus coming back) must not move the place where the next figure goes
  await page.evaluate(() => { rw.test.selectStart(); rw.test.view().dom.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", bubbles: true })); });
  await page.evaluate(() => rw.handle({ type: "insertFigure", markdown: '<!-- rw-object id=55555555-2222-3333-4444-555555555555 kind=Mnova file=objects/Figure-11_55555555/Figure-11.mnova -->\n\n![Figure 11 (Mnova)](objects/Figure-11_55555555/preview.png "rw:55555555-2222-3333-4444-555555555555")\n\n**Figure 11.** y\n', objects: [] }));
  await new Promise(r => setTimeout(r, 500));
  const md8 = await page.evaluate(() => rw.getMarkdown());
  const i9 = md8.indexOf("rw:33333333"), i11 = md8.indexOf("rw:55555555"), cap9 = md8.indexOf("after the edited one");
  ok(i11 > cap9 && cap9 > i9 && md8.indexOf("# 外部编辑测试") < md8.indexOf("rw:3186e021"), "a stray key release and a moved selection do not move where figures go (Figure 11 follows Figure 9)");
  // the new figure is scrolled into view even though the editor had no focus
  await page.evaluate(() => { document.activeElement && document.activeElement.blur(); window.scrollTo(0, 0); document.scrollingElement.scrollTop = 0; });
  await page.evaluate(() => rw.handle({ type: "insertFigure", markdown: '<!-- rw-object id=66666666-2222-3333-4444-555555555555 kind=Mnova file=objects/Figure-16_66666666/Figure-16.mnova -->\n\n![Figure 16 (Mnova)](objects/Figure-16_66666666/preview.png "rw:66666666-2222-3333-4444-555555555555")\n\n**Figure 16.** z\n', objects: [] }));
  await new Promise(r => setTimeout(r, 400));
  const vis = await page.evaluate(() => { const el = document.querySelector('.rw-figure[data-rw-id="66666666-2222-3333-4444-555555555555"]'); if (!el) return null; const r = el.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), h: innerHeight }; });
  ok(!!vis && vis.bottom > 0 && vis.top < vis.h, "a newly inserted figure is scrolled into view (" + JSON.stringify(vis) + ")");
  // the program renamed a figure's file: the hidden identity line follows
  const nChanged = await page.evaluate(() => rw.outbox.filter(m => m.type === "changed").length);
  await page.evaluate(() => rw.handle({ type: "objectFile", id: "3186e021-0d7e-4370-85f4-1a8282e803ad", file: "NMR-SI-123/MNOVA-NMR-SI-123/S2-H.mnova" }));
  await new Promise(r => setTimeout(r, 900));
  const savedAfterRename = await page.evaluate(() => rw.outbox.filter(m => m.type === "changed").slice(-1)[0]);
  ok(await page.evaluate(() => rw.outbox.filter(m => m.type === "changed").length) > nChanged && /S2-H\.mnova/.test(savedAfterRename.markdown), "the renamed identity line is sent to be saved");
  const md9 = await page.evaluate(() => rw.getMarkdown());
  ok(/<!-- rw-object id=3186e021-0d7e-4370-85f4-1a8282e803ad kind=Mnova file=NMR-SI-123\/MNOVA-NMR-SI-123\/S2-H\.mnova -->/.test(md9), "a renamed file is written into the figure's identity line");
  // dropping files on the document: drag hint, cursor at the drop point, the host is asked, the figure lands there
  const target = await page.evaluate(() => {
    const ps = Array.from(document.querySelectorAll(".ProseMirror p")).filter(p => p.textContent.indexOf("这是正文") === 0);
    if (!ps.length) return null;
    ps[0].scrollIntoView({ block: "center" });
    const r = ps[0].getBoundingClientRect();
    return { x: r.left + 3, y: r.top + r.height / 2 };
  });
  ok(!!target, "found the paragraph to drop on");
  const hint = await page.evaluate((t) => {
    const dt = new DataTransfer(); dt.items.add(new File(["x"], "fid"));
    const el = document.elementFromPoint(t.x, t.y);
    el.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, clientX: t.x, clientY: t.y, dataTransfer: dt }));
    const shown = document.body.classList.contains("rw-drag-files") && getComputedStyle(document.getElementById("rw-drophint")).display !== "none";
    const text = document.getElementById("rw-drophint").textContent;
    const ev = new DragEvent("drop", { bubbles: true, cancelable: true, clientX: t.x, clientY: t.y, dataTransfer: dt });
    el.dispatchEvent(ev);
    return { shown, text, after: document.body.classList.contains("rw-drag-files"), prevented: ev.defaultPrevented };
  }, target);
  ok(hint.shown && /NMR/.test(hint.text) && !hint.after && hint.prevented, "drag hint shows over the document and goes away on drop (" + JSON.stringify(hint) + ")");
  await new Promise(r => setTimeout(r, 300));
  const dropMsg = await page.evaluate(() => window.rw.outbox.filter(m => m.type === "drop"));
  ok(dropMsg.length === 1 && dropMsg[0].names[0] === "fid", "the drop is handed to the desktop program (" + JSON.stringify(dropMsg) + ")");
  await page.evaluate(() => rw.handle({ type: "insertFigure", markdown: '<!-- rw-object id=22222222-2222-3333-4444-555555555555 kind=Mnova file=objects/Figure-7_22222222/Figure-7.mnova -->\n\n![Figure 7 (Mnova)](objects/Figure-7_22222222/preview.png "rw:22222222-2222-3333-4444-555555555555")\n\n**Figure 7.** jmz-1031-C-c/12 · ¹³C · CDCl3\n', objects: [{ id: "22222222-2222-3333-4444-555555555555", src: "objects/Figure-7_22222222/preview.png", v: "eeee", pages: 1, kind: "Mnova" }] }));
  await new Promise(r => setTimeout(r, 800));
  const md5 = await page.evaluate(() => rw.getMarkdown());
  const iFig = md5.indexOf("rw:22222222"), iQuote = md5.indexOf("Generated by"), iFig1 = md5.indexOf("rw:3186e021");
  ok(iFig > iQuote && iFig < iFig1 && md5.indexOf("**Figure 1.** jmz-1031-C-c/12 · ¹³C · CDCl3") > 0, "the dropped figure lands where it was dropped, with its caption, and is numbered by its place (" + md5.slice(iQuote, iQuote + 420).replace(/\n/g, "⏎") + ")");
  // dropping onto the start of a figure's picture: the new figure goes before the whole figure (identity line kept with it)
  const tgt2 = await page.evaluate(() => { const im = document.querySelectorAll(".rw-figure.rw-object img")[1]; im.scrollIntoView({ block: "center" }); const r = im.getBoundingClientRect(); return { x: r.left + 2, y: r.top + 4 }; });
  await page.evaluate((t) => { const dt = new DataTransfer(); dt.items.add(new File(["x"], "a.jdf")); document.elementFromPoint(t.x, t.y).dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, clientX: t.x, clientY: t.y, dataTransfer: dt })); }, tgt2);
  await new Promise(r => setTimeout(r, 300));
  await page.evaluate(() => rw.handle({ type: "insertFigure", markdown: '<!-- rw-object id=44444444-2222-3333-4444-555555555555 kind=Mnova file=objects/Figure-10_44444444/Figure-10.mnova -->\n\n![Figure 10 (Mnova)](objects/Figure-10_44444444/preview.png "rw:44444444-2222-3333-4444-555555555555")\n\n**Figure 10.** x\n', objects: [] }));
  await new Promise(r => setTimeout(r, 600));
  const md7 = await page.evaluate(() => rw.getMarkdown());
  const lines7 = md7.split("\n").filter(l => l.trim().length);
  let wellFormed = true;
  // (figures whose picture alone was copied or moved by the earlier steps of this test have no identity line next to them)
  const checkIds = ["44444444-2222-3333-4444-555555555555", "3186e021-0d7e-4370-85f4-1a8282e803ad", "33333333-2222-3333-4444-555555555555", "22222222-2222-3333-4444-555555555555"];
  lines7.forEach((l, k) => { if (l.startsWith("<!-- rw-object")) { const id = /id=([0-9a-f-]+)/.exec(l)[1]; if (checkIds.includes(id) && !(lines7[k + 1] || "").includes("rw:" + id)) wellFormed = false; } });
  const i10 = md7.indexOf("rw:44444444"), m1 = md7.indexOf("<!-- rw-object id=3186e021");
  wellFormed = wellFormed && i10 > 0 && i10 < m1;
  fs.writeFileSync(require("path").join(require("os").tmpdir(), "md7.md"), md7);
  ok(wellFormed && md7.indexOf("rw:44444444") > 0, "every figure keeps its identity line right before its picture after drops and inserts");
  const t1 = await page.evaluate(() => { rw.handle({ type: "toast", text: "正在把 x 做成谱图…", kind: "busy" }); const el = document.getElementById("rw-toast"); return { hidden: el.hidden, cls: el.className, text: el.textContent }; });
  ok(!t1.hidden && /busy/.test(t1.cls), "busy message shows at the top (" + JSON.stringify(t1) + ")");
  await page.screenshot({ path: require("path").join(require("os").tmpdir(), "shot4.png") });
  const t2 = await page.evaluate(() => { rw.handle({ type: "toast", text: "", kind: "busy" }); return document.getElementById("rw-toast").hidden; });
  ok(t2, "busy message can be cleared");
  // readonly welcome
  await page.evaluate(() => rw.handle({ type: "load", markdown: "# Welcome\n\nNo project.", readOnly: true, lang: "en" }));
  await page.waitForFunction(() => window.rw.outbox.filter(m => m.type === "loaded").length >= 2, { timeout: 10000 });
  const ro = await page.evaluate(() => document.querySelector(".ProseMirror").getAttribute("contenteditable"));
  ok(ro === "false", "read-only welcome page");
  const realErrors = errors.filter(e => e.indexOf("Failed to load resource: the server responded with a status of 404") < 0);   // test figures without preview files
  ok(realErrors.length === 0, "no page errors and no external requests " + JSON.stringify(realErrors.slice(0, 5)));
  const ext = requested.filter(u => !u.startsWith("https://rw-app.example/") && !u.startsWith("https://rw-doc.example/") && !u.startsWith("data:"));
  ok(ext.length === 0, "all requests stayed on the two local hosts");
  await browser.close();
})().catch(e => { console.error("HARNESS FAILED", e); process.exit(2); });
