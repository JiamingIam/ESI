const puppeteer = require(process.env.PUPPETEER_CORE || "puppeteer-core");
const fs = require("fs"), path = require("path");
const APP = process.argv[2], DOC = process.argv[3];
const types = { ".js": "application/javascript", ".css": "text/css", ".html": "text/html", ".png": "image/png" };
function serve(root, url) { const u = new URL(url); const f = path.join(root, decodeURIComponent(u.pathname)); if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return { status: 404, body: "nf" }; return { status: 200, contentType: types[path.extname(f)] || "application/octet-stream", body: fs.readFileSync(f) }; }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) process.exitCode = 1; };
const id = "0ccc9ede-75f1-4457-ae7b-86ab5c630205";
const FIG = "<!-- rw-object id=" + id + " kind=Mnova file=NMR-SI-123/MNOVA-NMR-SI-123/S2-H.mnova -->\n\n![Figure 1 (Mnova)](.rw/objects/Figure-1_0ccc9ede/preview.png \"rw:" + id + "\")\n\n**Figure 1.** S2-H\n";
(async () => {
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: "new", args: ["--no-sandbox"] });
  const page = await browser.newPage(); await page.setViewport({ width: 1100, height: 1400 });
  const errors = []; page.on("pageerror", e => errors.push(e.message));
  await page.setRequestInterception(true);
  page.on("request", r => { const u = r.url(); if (u.startsWith("https://rw-app.example/")) return r.respond(serve(APP, u)); if (u.startsWith("https://rw-doc.example/")) return r.respond(serve(DOC, u)); if (u.startsWith("data:")) return r.continue(); r.abort(); });
  await page.goto("https://rw-app.example/index.html");
  await page.waitForFunction(() => window.rw && window.rw.outbox.some(m => m.type === "ready"));
  async function load(md) {
    await page.evaluate((m, id) => { window.rw.outbox.length = 0; window.rw.handle({ type: "load", markdown: m, docBase: "https://rw-doc.example/", objects: [{ id, src: ".rw/objects/Figure-1_0ccc9ede/preview.png", v: "a", pages: 1, kind: "Mnova" }], lang: "zh" }); }, md, id);
    await page.waitForFunction(() => window.rw.outbox.some(m => m.type === "loaded"));
    await sleep(250);
  }
  const figBox = async () => (await (await page.$(".rw-figure.rw-object img")).boundingBox());
  const dbl = async () => { const b = await figBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2, { count: 2, clickCount: 2 }); await sleep(150); await page.evaluate((id) => rw.handle({ type: "objectState", id, state: "editing" }), id); await sleep(50); };
  const md = () => page.evaluate(() => rw.getMarkdown());
  const hasFig = (m) => m.indexOf("preview.png") >= 0;

  // 1. figure at the end; double-click, type
  await load("# SI-123\n\n" + FIG);
  await dbl();
  await page.keyboard.type("ab");
  await sleep(600);
  let m1 = await md();
  ok(hasFig(m1) && /\*\*Figure 1\.\*\* S2-H\n\nab\n?$/.test(m1), "typing after a double-click goes to a new line after the caption:\n" + m1);
  ok(await page.evaluate(() => rw.outbox.some(m => m.type === "finishEditing")), "typing ended the editing");
  // 2. Backspace after a double-click keeps the figure
  await load("# SI-123\n\n" + FIG + "\nNext paragraph.\n");
  await dbl();
  await page.keyboard.press("Backspace"); await page.keyboard.press("Delete");
  await sleep(400);
  ok(hasFig(await md()), "Backspace/Delete after a double-click do not remove the opened figure");
  // 3. Enter after a double-click: caret after the figure, before "Next paragraph."
  await page.evaluate((id) => rw.handle({ type: "objectState", id, state: "closed" }), id);
  await page.keyboard.press("Enter"); await page.keyboard.type("xy"); await sleep(500);
  const m3 = await md();
  ok(hasFig(m3) && m3.indexOf("S2-H\n\nxy") > 0 && m3.indexOf("Next paragraph.") > m3.indexOf("xy"), "Enter on a selected figure moves to a line after it:\n" + m3);
  // 4. a single click selects the figure; Backspace deletes it (deliberate), Ctrl+Z restores it
  await load("# SI-123\n\n" + FIG + "\nNext paragraph.\n");
  let b = await figBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); await sleep(120);
  const selNode = await page.evaluate(() => document.querySelectorAll(".ProseMirror-selectednode").length);
  await page.keyboard.press("Backspace"); await sleep(300);
  const m4 = await md();
  ok(selNode === 1 && !hasFig(m4), "a single click + Backspace still deletes a figure");
  await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(300);
  ok(hasFig(await md()), "Ctrl+Z brings it back");
  // 5. single click + typing does not replace it
  await load("# SI-123\n\n" + FIG + "\nNext paragraph.\n");
  b = await figBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); await sleep(120);
  await page.keyboard.type("Q"); await sleep(300);
  const m5 = await md();
  ok(hasFig(m5) && m5.indexOf("S2-H\n\nQ\n\nNext paragraph.") > 0, "a single click + typing writes after the figure:\n" + m5);
  // 6. input method (Chinese) with the figure selected
  await load("# SI-123\n\n" + FIG);
  b = await figBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); await sleep(120);
  const cdp = await page.target().createCDPSession();
  await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Process", code: "KeyN", windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 });
  await cdp.send("Input.imeSetComposition", { text: "ni", selectionStart: 2, selectionEnd: 2 });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Process", code: "KeyN", windowsVirtualKeyCode: 229 });
  await sleep(100);
  await cdp.send("Input.insertText", { text: "你好" });
  await sleep(600);
  const m6 = await md();
  ok(hasFig(m6) && /S2-H\n\n你好\n?$/.test(m6), "an input method writes after the figure:\n" + m6);
  // 7. pasting text with the figure selected
  await load("# SI-123\n\n" + FIG);
  b = await figBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); await sleep(120);
  await page.evaluate(() => { const dt = new DataTransfer(); dt.setData("text/plain", "pasted words"); const ev = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }); document.querySelector(".ProseMirror").dispatchEvent(ev); });
  await sleep(500);
  const m7 = await md();
  ok(hasFig(m7) && m7.indexOf("pasted words") > m7.indexOf("S2-H"), "pasted text goes after the figure:\n" + m7);
  // 8. an empty line after a figure does not change the saved Markdown
  await load("# SI-123\n\n" + FIG);
  const base = await md();
  b = await figBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); await sleep(120);
  await page.keyboard.press("Enter"); await sleep(500);
  const m8 = await md();
  console.log("after Enter only:\n" + JSON.stringify(m8));
  console.log("errors: " + JSON.stringify(errors));
  await browser.close();
})();
