const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const puppeteer = require(process.env.PUPPETEER_CORE || "puppeteer-core");

(async () => {
  const input = path.resolve(process.argv[2]);
  const temporary = fs.realpathSync(os.tmpdir());
  const work = fs.mkdtempSync(path.join(temporary, "esi-preview-check-"));
  const fixture = path.join(work, "preview-fixture.md");
  const downloads = path.join(work, "downloads");
  let browser;
  try {
    fs.mkdirSync(downloads);
    fs.writeFileSync(fixture, "# Preview fixture\n\nSample H<sub>2</sub>O.\n");
    browser = await puppeteer.launch({ executablePath: process.env.CHROME, headless: true });
    const page = await browser.newPage();
    const errors = [];
    const external = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("request", (req) => { if (/^https?:/.test(req.url())) external.push(req.url()); });
    const session = await page.createCDPSession();
    await session.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });
    await page.goto(pathToFileURL(input).href);
    await page.waitForFunction(() => rw.getMarkdown().includes("Supporting Information"));
    await (await page.$("#markdown-file")).uploadFile(fixture);
    await page.waitForFunction(() => rw.getMarkdown().includes("Preview fixture"));
    await page.evaluate(() => rw.test.typeAtEnd(" Verified edit."));
    await page.click("#save-markdown");
    const downloaded = path.join(downloads, "preview-fixture.md");
    for (let i = 0; !fs.existsSync(downloaded) && i < 40; i++) await new Promise((resolve) => setTimeout(resolve, 100));
    assert.match(fs.readFileSync(downloaded, "utf8"), /H<sub>2<\/sub>O\. Verified edit\./);
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    console.log("PASS offline preview opens, edits and downloads Markdown without external requests");
  } finally {
    try { await browser?.close(); }
    finally {
      if (path.dirname(fs.realpathSync(work)) !== temporary) throw new Error("Unexpected preview test directory.");
      fs.rmSync(work, { recursive: true, force: true, maxRetries: 3 });
    }
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
