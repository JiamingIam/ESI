// Word equations (D26): TeX → OMML in the page; every result must be well-formed and use the right structures.
const puppeteer = require(process.env.PUPPETEER_CORE || "puppeteer-core");
const fs = require("fs"), path = require("path");
const APP = process.argv[2];
const types = { ".js": "application/javascript", ".css": "text/css", ".html": "text/html" };
function serve(root, url) { const u = new URL(url); const f = path.join(root, decodeURIComponent(u.pathname)); if (!fs.existsSync(f)) return { status: 404, body: "nf" }; return { status: 200, contentType: types[path.extname(f)] || "application/octet-stream", body: fs.readFileSync(f) }; }
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) { fails++; process.exitCode = 1; } };
const CASES = [
  ["\\frac{a}{b}", false, ["<m:f>", "<m:num>", "<m:den>"]],
  ["\\sqrt{x}", false, ["<m:rad>", 'degHide m:val="1"']],
  ["\\sqrt[3]{x}", false, ["<m:rad><m:deg>"]],
  ["x^2", false, ["<m:sSup>"]],
  ["x_i", false, ["<m:sSub>"]],
  ["x_i^2", false, ["<m:sSubSup>"]],
  ["\\sum_{i=1}^{n} x_i", true, ['<m:chr m:val="∑"/>', 'limLoc m:val="undOvr"', "<m:e><m:sSub>"]],
  ["\\int_0^1 f(x)\\,dx", false, ['<m:chr m:val="∫"/>', 'limLoc m:val="subSup"']],
  ["\\left( \\frac{a}{b} \\right)", false, ['<m:begChr m:val="("/>', '<m:endChr m:val=")"/>', "<m:f>"]],
  ["\\left. x \\right|", false, ['<m:begChr m:val=""/>', '<m:endChr m:val="∣"/>']],
  ["\\left( a \\middle| b \\right)", false, ['<m:sepChr m:val="|"/>']],
  ["\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}", true, ["<m:m>", "<m:mr>", 'count m:val="2"']],
  ["\\begin{cases} a & x>0 \\\\ b & x<0 \\end{cases}", true, ['<m:begChr m:val="{"/>', '<m:endChr m:val=""/>', 'mcJc m:val="left"']],
  ["\\begin{aligned} a &= b \\\\ c &= d \\end{aligned}", true, ['mcJc m:val="right"', 'mcJc m:val="left"']],
  ["\\binom{n}{k}", false, ['type m:val="noBar"']],
  ["\\hat{x}+\\vec{v}+\\bar{y}", false, ['<m:chr m:val="̂"/>', '<m:chr m:val="⃗"/>', '<m:chr m:val="̄"/>']],
  ["\\overline{AB}", false, ['<m:bar><m:barPr><m:pos m:val="top"/>']],
  ["\\underline{x}", false, ['<m:pos m:val="bot"/>']],
  ["\\Delta G^{\\ddagger} = -RT\\ln K", false, ['<m:sty m:val="p"/></m:rPr><w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/></w:rPr><m:t xml:space="preserve">Δ', ">ln<", ">=−RT<"]],
  ["\\text{rate} = k[\\mathrm{A}]", false, ["<m:nor/>", ">rate<"]],
  ["{}^{13}_{6}\\mathrm{C}", false, ["<m:sPre>"]],
  ["^{13}C", false, ["<m:sSup><m:e><m:r>", "​"]],
  ["\\lim_{x \\to 0} \\frac{\\sin x}{x}", true, ["<m:limLow>", ">lim<", ">sin<"]],
  ["\\mathbb{R}", false, ['scr m:val="double-struck"']],
  ["\\cancel{x}", false, ['strikeBLTR m:val="1"']],
  ["\\boxed{y}", false, ["<m:borderBox><m:e>"]],
  ["\\xrightarrow{h\\nu}", false, ["<m:limUpp>", ">→<"]],
  ["\\overbrace{abc}^{n}", true, ["<m:groupChr>", "⏞"]],
  ["a<b \\& c>d", false, ["&lt;", "&amp;", "&gt;"]],
  ["-RT\\ln K", false, ["<m:func><m:fName>", ">ln</m:t></m:r></m:fName><m:e>", ">K<"]],
  ["\\sin^2 x", false, ["<m:func><m:fName><m:sSup>", ">sin<"]],
  ["\\lim_{x\\to 0} f(x)", true, ["<m:func><m:fName><m:limLow>", ">lim<"]],
  ["\\ln\\left(\\frac{a}{b}\\right)", false, ["<m:func><m:fName>", "<m:e><m:d>"]],
  ["\\operatorname{tr} A", false, ["<m:func>", ">tr<"]],
  ["J = 7.2\\ \\mathrm{Hz}", false, [">J=7.2<", ">Hz<"]],
];
(async () => {
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: "new", args: ["--no-sandbox"] });
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  page.on("request", r => { const u = r.url(); if (u.startsWith("https://rw-app.example/")) return r.respond(serve(APP, u)); if (u.startsWith("data:")) return r.continue(); r.abort(); });
  await page.goto("https://rw-app.example/index.html");
  await page.waitForFunction(() => window.rw && window.rw.outbox.some(m => m.type === "ready"));
  const res = await page.evaluate((cases) => cases.map(([tex, disp]) => {
    const o = rw.test.omml(tex, disp);
    let wellFormed = false;
    if (o) {
      const doc = new DOMParser().parseFromString('<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' + o + "</m:oMath>", "application/xml");
      wellFormed = !doc.querySelector("parsererror");
    }
    return { o, wellFormed };
  }), CASES);
  CASES.forEach(([tex, disp, want], k) => {
    const r = res[k];
    const missing = want.filter((w) => !r.o || r.o.indexOf(w) < 0);
    ok(r.o && r.wellFormed && missing.length === 0, tex + (missing.length ? "  missing " + JSON.stringify(missing) : "") + (r.o && !r.wellFormed ? "  NOT WELL-FORMED" : ""));
    if (process.env.SHOW) console.log("   " + r.o);
  });
  const bad = await page.evaluate(() => [rw.test.omml("\\frac{a}{", false), rw.test.omml("\\ce{H2O}", false), rw.test.omml("", true)]);
  ok(bad.every((x) => x === null), "unreadable TeX gives null (the export then writes text)");
  console.log(fails ? fails + " FAILED" : "ALL PASSED");
  await browser.close();
})().catch((e) => { console.log("HARNESS " + e.stack); process.exit(1); });
