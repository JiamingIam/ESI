// The export model of a Markdown file, as the page makes it (argv: app, docdir, md, out.json)
const puppeteer = require(process.env.PUPPETEER_CORE || "puppeteer-core");
const fs = require("fs"), path = require("path");
const [APP, DOC, MD, OUT, STY] = process.argv.slice(2);
const types = { ".js": "application/javascript", ".css": "text/css", ".html": "text/html", ".png": "image/png" };
function serve(root, url) { const u = new URL(url); const f = path.join(root, decodeURIComponent(u.pathname)); if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return { status: 404, body: "nf" }; return { status: 200, contentType: types[path.extname(f)] || "application/octet-stream", body: fs.readFileSync(f) }; }
(async () => {
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: "new", args: ["--no-sandbox"] });
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  page.on("request", r => { const u = r.url(); if (u.startsWith("https://rw-app.example/")) return r.respond(serve(APP, u)); if (u.startsWith("https://rw-doc.example/")) return r.respond(serve(DOC, u)); if (u.startsWith("data:")) return r.continue(); r.abort(); });
  await page.goto("https://rw-app.example/index.html");
  await page.waitForFunction(() => window.rw && window.rw.outbox.some(m => m.type === "ready"));
  await page.evaluate((m, st) => { rw.outbox.length = 0; rw.handle({ type: "load", markdown: m, docBase: "https://rw-doc.example/", objects: [], lang: "zh", names: true, styles: st }); }, fs.readFileSync(MD, "utf8"), STY ? JSON.parse(fs.readFileSync(STY, "utf8")) : null);
  await page.waitForFunction(() => rw.outbox.some(m => m.type === "loaded"));
  await new Promise(r => setTimeout(r, 500));
  await page.evaluate(() => { rw.outbox.length = 0; rw.handle({ type: "requestExport", format: "docx" }); });
  await new Promise(r => setTimeout(r, 200));
  const ex = await page.evaluate(() => rw.outbox.find(m => m.type === "export"));
  fs.writeFileSync(OUT, JSON.stringify(ex.model)); fs.writeFileSync(OUT.replace(/\.json$/, ".md"), ex.markdown);
  await browser.close();
})();
