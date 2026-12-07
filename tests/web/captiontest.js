const puppeteer = require(process.env.PUPPETEER_CORE || "puppeteer-core");
const fs = require("fs"), path = require("path");
const APP = process.argv[2], DOC = process.argv[3];
const types = { ".js": "application/javascript", ".css": "text/css", ".html": "text/html", ".png": "image/png" };
function serve(root, url) { const u = new URL(url); const f = path.join(root, decodeURIComponent(u.pathname)); if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return { status: 404, body: "nf" }; return { status: 200, contentType: types[path.extname(f)] || "application/octet-stream", body: fs.readFileSync(f) }; }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) process.exitCode = 1; };
const id = "0ccc9ede-75f1-4457-ae7b-86ab5c630205";
const FIG = (cap) => "<!-- rw-object id=" + id + " kind=Mnova file=NMR-SI-123/MNOVA-NMR-SI-123/Figure-4.mnova -->\n\n![Figure 4 (Mnova)](.rw/objects/Figure-1_0ccc9ede/preview.png \"rw:" + id + "\")\n\n" + cap + "\n";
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
  const clickCaptionEnd = async () => { const r = await page.evaluate(() => { const ps = Array.from(document.querySelectorAll(".ProseMirror p")).filter(p => /^Figure \d+\./.test(p.textContent)); const b = ps[0].getBoundingClientRect(); return { x: b.right - 1, y: b.top + b.height / 2 }; }); await page.mouse.click(r.x + 30, r.y); await page.keyboard.press("End"); };
  const md = () => page.evaluate(() => rw.getMarkdown());
  const caps = () => page.evaluate(() => rw.outbox.filter(m => m.type === "changed").slice(-1)[0]);
  // 1. empty name, keyboard
  await load("# SI-123\n\n" + FIG("**Figure 4.**"));
  await clickCaptionEnd();
  await page.keyboard.type("S3-H"); await sleep(700);
  let m = await md(); let c = await caps();
  ok(/\*\*Figure 1\.\*\* S3-H\n?$/.test(m), "typing after an empty label gives a plain name:\n" + m.split("\n").slice(-2).join("|"));
  ok(c && c.captions && c.captions[0] && c.captions[0].text === "S3-H" && c.captions[0].label === "Figure 1.", "the caption reported to the program: " + JSON.stringify(c && c.captions));
  // 2. empty name, input method
  await load("# SI-123\n\n" + FIG("**Figure 4.**"));
  await clickCaptionEnd();
  const cdp = await page.target().createCDPSession();
  await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Process", code: "KeyM", windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 });
  await cdp.send("Input.imeSetComposition", { text: "ming", selectionStart: 4, selectionEnd: 4 });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Process", code: "KeyM", windowsVirtualKeyCode: 229 });
  await sleep(80);
  await cdp.send("Input.insertText", { text: "名字" });
  await sleep(700);
  m = await md();
  ok(/\*\*Figure 1\.\*\* 名字\n?$/.test(m), "an input method after an empty label gives a plain name:\n" + m.split("\n").slice(-2).join("|"));
  // 3. an existing name is edited normally
  await load("# SI-123\n\n" + FIG("**Figure 4.** S3-H"));
  await clickCaptionEnd();
  await page.keyboard.type("x"); await sleep(600);
  m = await md();
  ok(/\*\*Figure 1\.\*\* S3-Hx\n?$/.test(m), "typing at the end of an existing name just extends it");
  // 4. ordinary bold text elsewhere still continues bold
  await load("# SI-123\n\n**bold**\n");
  const r = await page.evaluate(() => { const p = Array.from(document.querySelectorAll(".ProseMirror p")).find(p => p.textContent === "bold"); const b = p.getBoundingClientRect(); return { x: b.right - 1, y: b.top + b.height / 2 }; });
  await page.mouse.click(r.x + 20, r.y); await page.keyboard.press("End"); await page.keyboard.type("er"); await sleep(600);
  m = await md();
  ok(/\*\*bolder\*\*/.test(m), "bold paragraphs that are not captions are untouched: " + JSON.stringify(m));
  console.log("errors: " + JSON.stringify(errors));
  await browser.close();
})();
