// Reproduces the device run: empty project, insert a figure, rename its caption, then the host's objectFile message.
const puppeteer = require(process.env.PUPPETEER_CORE || "puppeteer-core");
const fs = require("fs"), path = require("path");
const APP = process.argv[2], DOC = process.argv[3];
const types = { ".js": "application/javascript", ".css": "text/css", ".html": "text/html", ".png": "image/png" };
function serve(root, url) {
  const u = new URL(url); const f = path.join(root, decodeURIComponent(u.pathname));
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return { status: 404, body: "nf" };
  return { status: 200, contentType: types[path.extname(f)] || "application/octet-stream", body: fs.readFileSync(f) };
}
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: "new", args: ["--no-sandbox"] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1100, height: 1400 });
  const errors = []; page.on("pageerror", e => errors.push(e.message)); page.on("console", m => { if (m.type() === "error") errors.push("console: " + m.text()); });
  await page.setRequestInterception(true);
  page.on("request", r => {
    const u = r.url();
    if (u.startsWith("https://rw-app.example/")) return r.respond(serve(APP, u));
    if (u.startsWith("https://rw-doc.example/")) return r.respond(serve(DOC, u));
    if (u.startsWith("data:")) return r.continue();
    errors.push("EXTERNAL " + u); r.abort();
  });
  await page.goto("https://rw-app.example/index.html");
  await page.waitForFunction(() => window.rw && window.rw.outbox.some(m => m.type === "ready"), { timeout: 15000 });
  await page.evaluate(() => window.rw.handle({ type: "load", markdown: "# SI-123\n", docBase: "https://rw-doc.example/", objects: [], lang: "zh" }));
  await page.waitForFunction(() => window.rw.outbox.some(m => m.type === "loaded"), { timeout: 15000 });
  const h = await (await page.$(".ProseMirror h1")).boundingBox();
  await page.mouse.click(h.x + h.width / 2, h.y + h.height + 60);
  const id = "0ccc9ede-75f1-4457-ae7b-86ab5c630205";
  const fig = "<!-- rw-object id=" + id + " kind=Mnova file=NMR-SI-123/MNOVA-NMR-SI-123/jmz-1031-C-h-10.mnova -->\n\n" +
    "![Figure 1 (Mnova)](.rw/objects/Figure-1_0ccc9ede/preview.png \"rw:" + id + "\")\n\n**Figure 1.** jmz-1031-C-h-10\n";
  await page.evaluate((m, id) => window.rw.handle({ type: "insertFigure", markdown: m, objects: [{ id, src: ".rw/objects/Figure-1_0ccc9ede/preview.png", v: "a1", pages: 1, kind: "Mnova", file: "NMR-SI-123/MNOVA-NMR-SI-123/jmz-1031-C-h-10.mnova" }] }), fig, id);
  await sleep(1200);
  let changed = await page.evaluate(() => window.rw.outbox.filter(m => m.type === "changed").map(m => m.markdown));
  console.log("after insert, changed x" + changed.length + ":\n" + changed[changed.length - 1]);
  // caption: click at its end, delete the name, type S2-H
  const oldName = "jmz-1031-C-h-10";
  const cap = await page.evaluate(name => {
    const caption = Array.from(document.querySelectorAll(".ProseMirror p")).find(p => p.textContent.endsWith(name));
    const r = caption.getBoundingClientRect();
    return { x: r.right - 2, y: r.top + r.height / 2, text: caption.textContent };
  }, oldName);
  ok(cap.text.startsWith("NMR 1."), "a newly inserted Mnova spectrum uses the NMR series");
  console.log("caption paragraph: " + JSON.stringify(cap));
  await page.mouse.click(cap.x, cap.y);
  await page.keyboard.press("End");
  for (let i = 0; i < oldName.length; i++) await page.keyboard.press("Backspace");
  await page.keyboard.type("S2-H");
  await sleep(1200);
  changed = await page.evaluate(() => window.rw.outbox.filter(m => m.type === "changed"));
  const nBefore = changed.length;
  console.log("after typing, changed x" + nBefore + ":\n" + changed[nBefore - 1].markdown + "\ncaptions " + JSON.stringify(changed[nBefore - 1].captions));
  await page.evaluate((id) => window.rw.handle({ type: "objectFile", id, file: "NMR-SI-123/MNOVA-NMR-SI-123/S2-H.mnova" }), id);
  await sleep(1500);
  changed = await page.evaluate(() => window.rw.outbox.filter(m => m.type === "changed"));
  const md = await page.evaluate(() => rw.getMarkdown());
  console.log("editor markdown now:\n" + md);
  ok(/file=NMR-SI-123\/MNOVA-NMR-SI-123\/S2-H\.mnova -->/.test(md), "marker updated in the editor");
  ok(changed.length > nBefore && /S2-H\.mnova/.test(changed[changed.length - 1].markdown), "a changed message carries the new marker (" + (changed.length - nBefore) + " new)");
  // a document saved before a rename reached it: the identity line is corrected from the project's records on load
  const stale = "# SI-123\n\n<!-- rw-object id=" + id + " kind=Mnova file=NMR-SI-123/MNOVA-NMR-SI-123/jmz-1031-C-h-10.mnova -->\n\n![Figure 1 (Mnova)](.rw/objects/Figure-1_0ccc9ede/preview.png \"rw:" + id + "\")\n\n**Figure 1.** S2-H\n";
  await page.evaluate((m, id) => { window.rw.outbox.length = 0; window.rw.handle({ type: "load", markdown: m, docBase: "https://rw-doc.example/", objects: [{ id, src: ".rw/objects/Figure-1_0ccc9ede/preview.png", v: "a1", pages: 1, kind: "Mnova", file: "NMR-SI-123/MNOVA-NMR-SI-123/S2-H.mnova" }], lang: "zh" }); }, stale, id);
  await page.waitForFunction(() => window.rw.outbox.some(m => m.type === "loaded"));
  await sleep(900);
  const fixed = await page.evaluate(() => window.rw.outbox.filter(m => m.type === "changed").map(m => m.markdown));
  ok(fixed.length === 1 && /file=NMR-SI-123\/MNOVA-NMR-SI-123\/S2-H\.mnova -->/.test(fixed[0]), "a stale identity line is corrected and saved after loading");
  // nothing to correct: no save
  await page.evaluate((m, id) => { window.rw.outbox.length = 0; window.rw.handle({ type: "load", markdown: m, docBase: "https://rw-doc.example/", objects: [{ id, src: ".rw/objects/Figure-1_0ccc9ede/preview.png", v: "a1", pages: 1, kind: "Mnova", file: "NMR-SI-123/MNOVA-NMR-SI-123/jmz-1031-C-h-10.mnova" }], lang: "zh" }); }, stale, id);
  await page.waitForFunction(() => window.rw.outbox.some(m => m.type === "loaded"));
  await sleep(900);
  ok(await page.evaluate(() => window.rw.outbox.filter(m => m.type === "changed").length) === 0, "an up-to-date document is not re-saved on loading");
  console.log("errors: " + JSON.stringify(errors));
  await browser.close();
})();
