// which order the editor writes nested marks in (for the Word reader)
const assert = require("node:assert/strict");
const puppeteer = require(process.env.PUPPETEER_CORE || "puppeteer-core");
const fs = require("fs"), path = require("path");
const APP = process.argv[2];
const types = { ".js": "application/javascript", ".css": "text/css", ".html": "text/html" };
function serve(root, url) { const u = new URL(url); const f = path.join(root, decodeURIComponent(u.pathname)); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) return { status: 404, body: "nf" }; return { status: 200, contentType: types[path.extname(f)] || "application/octet-stream", body: fs.readFileSync(f) }; }
(async () => {
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: "new", args: ["--no-sandbox"] });
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  page.on("request", r => { const u = r.url(); if (u.startsWith("https://rw-app.example/")) return r.respond(serve(APP, u)); r.abort(); });
  await page.goto("https://rw-app.example/index.html");
  await page.waitForFunction(() => window.rw && window.rw.outbox.some(m => m.type === "ready"));
  await page.evaluate(() => { rw.handle({ type: "load", markdown: "# T\n\nxx word yy\n", docBase: "https://rw-doc.example/", objects: [], lang: "zh" }); });
  await page.waitForFunction(() => window.rw.outbox.some(m => m.type === "loaded"));
  const color = '<span style="color:#C00000">word</span>';
  const comment = '<mark title="A (2026-11-16 10:00): c">' + color + '</mark>';
  const cases = [
    [["strong", "textColor"], "**" + color + "**"],
    [["emphasis", "textColor"], "*" + color + "*"],
    [["underline", "textColor"], "<u>" + color + "</u>"],
    [["strike_through", "textColor"], "~~" + color + "~~"],
    [["sub", "textColor"], "<sub>" + color + "</sub>"],
    [["link", "textColor"], "[" + color + "](https://x.org)"],
    [["comment", "textColor"], comment],
    [["inlineCode", "textColor"], color.replace("word", "\x60word\x60")],
    [["strong", "emphasis", "strike_through", "underline", "sup", "textColor", "comment", "link"],
      "***[~~<sup><u>" + comment + "</u></sup>~~](https://x.org)***"],
  ];
  try { for (const [combo, expected] of cases) {
    await page.evaluate(() => { rw.outbox.length = 0; rw.handle({ type: "load", markdown: "# T\n\nxx word yy\n", docBase: "https://rw-doc.example/", objects: [], lang: "zh" }); });
    await page.waitForFunction(() => window.rw.outbox.some(m => m.type === "loaded"));
    const md = await page.evaluate((combo) => {
      const v = rw.test.view(), s = v.state.schema, f = rw.test.find("word");
      let tr = v.state.tr;
      for (const n of combo) { const attrs = n === "textColor" ? { color: "#C00000" } : n === "link" ? { href: "https://x.org" } : n === "comment" ? { title: "A (2026-11-16 10:00): c" } : null; tr = tr.addMark(f, f + 4, s.marks[n].create(attrs)); }
      v.dispatch(tr);
      return rw.getMarkdown().split("\n")[2];
    }, combo);
    assert.equal(md, "xx " + expected + " yy", combo.join("+"));
    console.log("PASS serializes " + combo.join("+"));
  } } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
