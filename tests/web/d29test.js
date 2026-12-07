// ESI 0.2 (2026-11-16): structures and spectra between Word and ESI, the page side. The program reads the Word file:
// an exported figure edited in Word keeps its place (its files take Word's version); one pasted into Word comes as a
// new figure block; one changed in Word and here comes as a new figure after the caption, with a comment. Here: the
// merge puts them where Word has them, figures deleted or moved in Word follow, and the report says what happened.
// Usage: node d29test.js <web/editor> <a temporary document folder>
const puppeteer = require(process.env.PUPPETEER_CORE || "puppeteer-core");
const { createHash } = require("node:crypto");
const fs = require("fs"), path = require("path");
const APP = process.argv[2], DOC = process.argv[3];
const types = { ".js": "application/javascript", ".css": "text/css", ".html": "text/html", ".png": "image/png" };
function serve(root, url) { const u = new URL(url); const f = path.join(root, decodeURIComponent(u.pathname)); if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return { status: 404, body: "nf" }; return { status: 200, contentType: types[path.extname(f)] || "application/octet-stream", body: fs.readFileSync(f) }; }
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) { fails++; process.exitCode = 1; } };
const ID = { a: "aaaaaaaa-1111-4111-8111-111111111111", b: "bbbbbbbb-2222-4222-8222-222222222222", n: "dddddddd-4444-4444-8444-444444444444", w: "eeeeeeee-5555-4555-8555-555555555555" };
const DIR = { a: "Figure-1_aaaaaaaa", b: "Figure-2_bbbbbbbb", n: "Figure-3_dddddddd", w: "Figure-4_eeeeeeee" };
const block = (k, kind) => "<!-- rw-object id=" + ID[k] + " kind=" + kind + " file=X/" + k + ".x -->\n\n![F (" + kind + ")](.rw/objects/" + DIR[k] + "/preview.png \"rw:" + ID[k] + "\")\n\n";
const ref = (k) => "<!-- rw-figure-ref id=" + ID[k] + " -->\n\n";
const obj = (k, kind) => ({ id: ID[k], src: ".rw/objects/" + DIR[k] + "/preview.png", v: "v" + k, pages: 1, kind, caption: "" });
const PNG = fs.readFileSync(path.join(__dirname, "fig.png"));
(async () => {
  for (const k of Object.keys(DIR)) { const d = path.join(DOC, ".rw/objects", DIR[k]); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, "preview.png"), PNG); }
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", headless: "new", args: ["--no-sandbox"] });
  const page = await browser.newPage(); await page.setViewport({ width: 1000, height: 1100 });
  const errors = []; page.on("pageerror", e => errors.push(e.message));
  await page.setRequestInterception(true);
  page.on("request", r => { const u = r.url(); if (u.startsWith("https://rw-app.example/")) return r.respond(serve(APP, u)); if (u.startsWith("https://rw-doc.example/")) return r.respond({ ...serve(DOC, u), headers: { "access-control-allow-origin": "https://rw-app.example", "cache-control": "no-store" } }); if (u.startsWith("data:")) return r.continue(); errors.push("EXTERNAL " + u); r.abort(); });
  await page.goto("https://rw-app.example/index.html");
  await page.waitForFunction(() => window.rw && window.rw.outbox.some(m => m.type === "ready"));
  async function load(md, objects) {
    await page.evaluate((m, o) => { window.rw.outbox.length = 0; window.rw.handle({ type: "load", markdown: m, docBase: "https://rw-doc.example/", objects: o, lang: "zh", names: true }); }, md, objects);
    await page.waitForFunction(() => window.rw.outbox.some(m => m.type === "loaded"));
    await sleep(300);
  }
  const md = () => page.evaluate(() => rw.getMarkdown());
  const merge = (mine, base, theirs, exportId, reusedIds) =>
    page.evaluate((a, b, c, id, reused) => rw.test.wordImport.merge(a, b, c, id, reused), mine, base, theirs, exportId, reusedIds);
  const at = (s, a) => s.indexOf(a);

  // the document as exported: text, figure A (ChemDraw) with its caption, text, figure B (Mnova) with its caption, text
  const doc = (p1, p2, p3) => "# SI\n\n" + p1 + "\n\n" + block("a", "ChemDraw") + "**Scheme 1.** Synthesis of 2\n\n" + p2 + "\n\n" + block("b", "Mnova") + "**Figure 1.** 1H NMR of 2\n\n" + p3 + "\n";
  const base = doc("Para one.", "Para two.", "Para three.");
  const word = (parts) => "# SI\n\n" + parts.join("") + "\n";
  await load(base, [obj("a", "ChemDraw"), obj("b", "Mnova")]);

  // 1. a structure pasted into Word between two paragraphs comes as a new figure, with Word's caption after it
  let r = await merge(base, base, word(["Para one.\n\n", ref("a"), "**Scheme 1.** Synthesis of 2\n\n", "Para two.\n\n", block("n", "ChemDraw"), "Scheme 2. A new structure from Word\n\n", ref("b"), "**Figure 1.** 1H NMR of 2\n\n", "Para three."]));
  let m = r.markdown;
  ok(at(m, "id=" + ID.n) > at(m, "Para two.") && at(m, "id=" + ID.n) < at(m, "id=" + ID.b) && /rw:dddddddd-4444/.test(m), "a new figure from Word is in its place");
  ok(at(m, "Scheme 2. A new structure from Word") > at(m, "id=" + ID.n) && at(m, "Scheme 2.") < at(m, "id=" + ID.b), "its caption from Word follows it");
  ok(at(m, "id=" + ID.a) >= 0 && at(m, "id=" + ID.b) >= 0 && r.stats.conflicts === 0 && r.stats.fromWord >= 1, "the other figures stay: " + JSON.stringify(r.stats));

  // 2. changed in Word and here: Word's version after the caption, with the comment the program writes
  const note = "<mark title=\"Word 导回 (2026-11-16 22:30): 这张图在 ESI 和 Word 里都改过：上面是 ESI 里的版本，下面是 Word 里改过的版本。留下需要的那张，删掉另一张和这一行。\">（Word 里改过的版本）</mark>";
  r = await merge(base, base, word(["Para one.\n\n", ref("a"), "**Scheme 1.** Synthesis of 2\n\n", block("w", "ChemDraw"), note + "\n\n", "Para two.\n\n", ref("b"), "**Figure 1.** 1H NMR of 2\n\n", "Para three."]));
  m = r.markdown;
  ok(at(m, "id=" + ID.a) < at(m, "Scheme 1.") && at(m, "Scheme 1.") < at(m, "id=" + ID.w) && at(m, "id=" + ID.w) < at(m, "Word 里改过的版本") && at(m, "Word 里改过的版本") < at(m, "Para two."), "both versions, in order: this one, its caption, Word's, the comment");
  ok(/<mark title="Word 导回 \(2026-11-16 22:30\): 这张图在 ESI 和 Word 里都改过/.test(m), "the comment is a real comment");
  const reuseBase = "# Review\n\nInitial paragraph.\n\nFinal paragraph.\n";
  const reusedWord = reuseBase.replace("Initial paragraph.", "Initial paragraph.\n\n" + block("w", "ChemDraw").trim());
  const movedCopy = reuseBase + "\n" + block("w", "ChemDraw");
  const replayMovedCopy = await merge(movedCopy, reuseBase, reusedWord, "0".repeat(32), [ID.w]);
  const restoreCopy = await merge(reuseBase, reuseBase, reusedWord, "0".repeat(32), [ID.w]);
  ok(replayMovedCopy.markdown.split("rw-object id=" + ID.w).length === 2 && !replayMovedCopy.stats.changed &&
    at(replayMovedCopy.markdown, "rw-object id=" + ID.w) > at(replayMovedCopy.markdown, "Final paragraph.") &&
    restoreCopy.markdown.split("rw-object id=" + ID.w).length === 2 && restoreCopy.stats.changed,
    "reimporting a saved conflict copy preserves a moved occurrence and restores an absent occurrence");

  // 3. a figure deleted in Word goes, with its caption
  r = await merge(base, base, word(["Para one.\n\n", "Para two.\n\n", ref("b"), "**Figure 1.** 1H NMR of 2\n\n", "Para three."]));
  m = r.markdown;
  ok(at(m, "id=" + ID.a) < 0 && at(m, "Scheme 1.") < 0 && at(m, "id=" + ID.b) >= 0, "a figure deleted in Word is deleted here");

  // 4. a figure moved in Word (with its caption) moves here
  r = await merge(base, base, word(["Para one.\n\n", "Para two.\n\n", ref("b"), "**Figure 1.** 1H NMR of 2\n\n", ref("a"), "**Scheme 1.** Synthesis of 2\n\n", "Para three."]));
  m = r.markdown;
  ok(at(m, "id=" + ID.b) < at(m, "id=" + ID.a) && at(m, "id=" + ID.a) < at(m, "Scheme 1.") && at(m, "Scheme 1.") < at(m, "Para three.") && (m.match(/rw-object id=aaaaaaaa/g) || []).length === 1, "a figure moved in Word moves here (once)");

  // 5. the real thing: the new figure's details come with the message; the report says what came from Word
  await page.evaluate((t, b, o) => { rw.outbox.length = 0; rw.handle({ type: "importWord", markdown: t, base: b, objects: o, report: { objectsUpdated: 1, objectsAdded: 1, objectsBoth: 0 } }); },
    word(["Para one.\n\n", ref("a"), "**Scheme 1.** Synthesis of 2\n\n", "Para two.\n\n", block("n", "ChemDraw"), "Scheme 2. A new structure from Word\n\n", ref("b"), "**Figure 1.** 1H NMR of 2\n\n", "Para three."]), base, [obj("n", "ChemDraw")]);
  await sleep(400);
  m = await md();
  const rep = await page.evaluate(() => rw.test.wordImport.report());
  ok(at(m, "id=" + ID.n) > 0, "the new figure is in the document");
  ok(await page.evaluate((id) => { const el = document.querySelector('.rw-figure[data-rw-id="' + id + '"] img'); return !!el && el.complete && el.naturalWidth > 0; }, ID.n), "and its picture shows");
  ok(rep && /Word 里改过的版本/.test(rep) && /Word 里新加的结构\/谱图 1 张/.test(rep), "the report names the updated and the new figures: " + (rep || "").slice(0, 160));
  await page.keyboard.press("Escape"); await sleep(50);

  // 6. only a figure changed in Word (the text is the same): still reported, not "nothing to bring back"
  await load(base, [obj("a", "ChemDraw"), obj("b", "Mnova")]);
  await page.evaluate((t, b) => { rw.outbox.length = 0; rw.handle({ type: "importWord", markdown: t, base: b, report: { objectsUpdated: 1 } }); },
    word(["Para one.\n\n", ref("a"), "**Scheme 1.** Synthesis of 2\n\n", "Para two.\n\n", ref("b"), "**Figure 1.** 1H NMR of 2\n\n", "Para three."]), base);
  await sleep(300);
  const rep6 = await page.evaluate(() => rw.test.wordImport.report());
  ok(rep6 && /1 张结构\/谱图用了 Word 里改过的版本/.test(rep6), "a figure changed only in Word is reported: " + (rep6 || "").slice(0, 120));
  ok((await md()) === (await page.evaluate(() => rw.getMarkdown())) && at(await md(), "id=" + ID.a) > 0, "the text stays as it was");

  const noteBase = "# Notes\n\nESI paragraph.\n\nWord paragraph.\n\nUnedited separator paragraph.\n\nClosing paragraph.\n";
  const localNotes = noteBase.replace("ESI paragraph.", "ESI paragraph.[^1][^esi-endnote-1]") +
    "\n[^1]: ESI footnote.\n\n[^esi-endnote-1]: ESI endnote.\n";
  const noteDigest = "a".repeat(64);
  const wordFootnote = "esi-word-footnote-" + noteDigest + "-1";
  const wordEndnote = "esi-word-endnote-" + noteDigest + "-1";
  const wordRefs = "[^" + wordFootnote + "][^" + wordEndnote + "]";
  const wordNotes = noteBase.replace("Word paragraph.", "Word paragraph." + wordRefs) +
    "\n[^" + wordFootnote + "]: Word footnote.\n\n[^" + wordEndnote + "]: Word endnote.\n";
  await load(localNotes, []);
  await page.evaluate((theirs, base) => rw.handle({ type: "importWord", markdown: theirs, base }), wordNotes, noteBase);
  const mergedNotes = await md();
  ok(mergedNotes.includes("ESI paragraph.[^1][^esi-endnote-1]") &&
    mergedNotes.includes("Word paragraph." + wordRefs), "new notes from both editors get distinct references");
  await load(mergedNotes, []);
  const noteModel = await page.evaluate(() => rw.test.exportModel().footnotes);
  ok(noteModel["1"]?.[0]?.text === "ESI footnote." && noteModel[wordFootnote]?.[0]?.text === "Word footnote." &&
    noteModel["esi-endnote-1"]?.[0]?.text === "ESI endnote." && noteModel[wordEndnote]?.[0]?.text === "Word endnote.",
    "reopened Markdown exports all four notes with the correct text");
  await page.evaluate((theirs, base) => rw.handle({ type: "importWord", markdown: theirs, base }), wordNotes, noteBase);
  const repeatedNotes = await md();
  ok((repeatedNotes.match(/^\[\^[^\]]+\]: /gm) || []).length === 4 &&
    repeatedNotes.includes("Word paragraph." + wordRefs), "importing the same notes again does not duplicate them");
  const anchoredFootnote = "esi-word-footnote-" + "e".repeat(64) + "-1-ref-" + noteDigest;
  const anchoredEndnote = "esi-word-endnote-" + "f".repeat(64) + "-1-ref-" + noteDigest;
  const originalNotes = await merge(noteBase, noteBase, wordNotes);
  const normalizedNotes = wordNotes.replaceAll(wordFootnote, anchoredFootnote).replaceAll(wordEndnote, anchoredEndnote);
  const upgradedNotes = await merge(originalNotes.markdown, noteBase, normalizedNotes.replace("Closing paragraph.", "Word edited the closing paragraph."));
  ok(upgradedNotes.markdown.includes("[^" + anchoredFootnote + "][^" + anchoredEndnote + "]") &&
    upgradedNotes.markdown.includes("Word edited the closing paragraph.") && upgradedNotes.stats.conflicts === 0 &&
    (upgradedNotes.markdown.match(/^\[\^[^\]]+\]: /gm) || []).length === 2,
    "Word assigning paragraph IDs preserves one reference and definition per compatible note");
  const compatibilityCopy = wordNotes.replace("Closing paragraph.", "Word edited the closing paragraph.");
  const compatibilityAgain = await merge(upgradedNotes.markdown, noteBase, compatibilityCopy);
  const rewrittenSite = normalizedNotes.replaceAll("-ref-" + noteDigest, "-ref-" + "b".repeat(64))
    .replace("Closing paragraph.", "Word edited the closing paragraph.");
  const updatedSite = await merge(upgradedNotes.markdown, noteBase, rewrittenSite);
  ok(compatibilityAgain.markdown === upgradedNotes.markdown && updatedSite.markdown === upgradedNotes.markdown &&
    !compatibilityAgain.stats.changed && !updatedSite.stats.changed && !compatibilityAgain.stats.conflicts && !updatedSite.stats.conflicts,
    "earlier compatible copies and still-anchored copies with changed reference metadata match the same notes");
  const repeatedTextBase = "# Compatible notes\n\nSame reference text.\n\nSame reference text.\n\nClosing.\n";
  const noteSite = "-site-" + "d".repeat(64);
  const compatibleLabel = wordFootnote + noteSite, shiftedLabel = wordFootnote.replace(noteDigest, "b".repeat(64)) + noteSite;
  const compatibleRef = "[^" + compatibleLabel + "]", shiftedRef = "[^" + shiftedLabel + "]";
  const firstCompatible = repeatedTextBase.replace("Same reference text.", "Same reference text." + compatibleRef) + "\n" + compatibleRef + ": Same note.\n";
  const acceptedCompatible = await merge(repeatedTextBase, repeatedTextBase, firstCompatible);
  const shiftedCompatible = firstCompatible.replace("Same reference text." + compatibleRef, "Same reference text.\n\nSame reference text." + compatibleRef)
    .replaceAll(compatibleLabel, shiftedLabel);
  const resultAfterShift = await merge(acceptedCompatible.markdown, repeatedTextBase, shiftedCompatible);
  const repeatedAfterShift = await merge(resultAfterShift.markdown, repeatedTextBase, shiftedCompatible);
  ok(resultAfterShift.markdown.split(shiftedRef).length === 3 && !resultAfterShift.markdown.includes(compatibleRef) &&
    resultAfterShift.markdown.split("Same reference text.").length === 4 && resultAfterShift.stats.conflicts === 0 &&
    !repeatedAfterShift.stats.changed, "a duplicate note-free paragraph leaves one reference and definition on repeat import");
  const shiftedBold = shiftedCompatible.replace("Same reference text." + shiftedRef, "**Same reference text.**" + shiftedRef);
  const resultWithFormat = await merge(acceptedCompatible.markdown, repeatedTextBase, shiftedBold);
  const repeatedFormat = await merge(resultWithFormat.markdown, repeatedTextBase, shiftedBold);
  ok(resultWithFormat.markdown.split(shiftedRef).length === 3 && resultWithFormat.markdown.includes("**Same reference text.**" + shiftedRef) &&
    resultWithFormat.markdown.split("Same reference text.").length === 4 && resultWithFormat.stats.conflicts === 0 &&
    !repeatedFormat.stats.changed, "the shared reference anchors a Word-only format change during a duplicate paragraph insertion");
  const formatAfterShift = await merge(resultAfterShift.markdown, repeatedTextBase, shiftedBold);
  const repeatedFormatAfterShift = await merge(formatAfterShift.markdown, repeatedTextBase, shiftedBold);
  ok(formatAfterShift.markdown.split(shiftedRef).length === 3 && formatAfterShift.markdown.includes("**Same reference text.**" + shiftedRef) &&
    formatAfterShift.markdown.split("Same reference text.").length === 4 && formatAfterShift.stats.conflicts === 0 &&
    !repeatedFormatAfterShift.stats.changed, "the same confirmed note also anchors a format edit on a later import");
  const localFormat = acceptedCompatible.markdown.replace("Same reference text." + compatibleRef, "*Same reference text.*" + compatibleRef);
  const competingFormat = await merge(localFormat, repeatedTextBase, shiftedBold);
  ok(competingFormat.markdown.split(shiftedRef).length === 3 && competingFormat.markdown.includes("*Same reference text.*" + shiftedRef) &&
    competingFormat.stats.conflicts === 1, "different formats of the shared note paragraph preserve ESI and report a conflict");
  const differentOccurrence = repeatedTextBase.replace("Same reference text.\n\nClosing.", "Same reference text." + shiftedRef + "\n\nClosing.") +
    "\n" + shiftedRef + ": Same note.\n";
  const distinctCompatible = await merge(acceptedCompatible.markdown, repeatedTextBase, differentOccurrence);
  ok(distinctCompatible.markdown.includes(compatibleRef + ": Same note.") && distinctCompatible.markdown.includes(shiftedRef + ": Same note."),
    "matching note contents in different pre-existing occurrences keep separate definitions");
  const sections = "# Section A\n\nSame reference text.\n\n# Section B\n\nSame reference text.\n\nClosing.\n";
  const firstSection = sections.replace("# Section A\n\nSame reference text.", "# Section A\n\nSame reference text." + compatibleRef) +
    "\n" + compatibleRef + ": Same note.\n";
  const secondSection = sections.replace("# Section B\n\nSame reference text.", "# Section B\n\nSame reference text." + shiftedRef) +
    "\nSame reference text.\n\n" + shiftedRef + ": Same note.\n";
  const acceptedFirstSection = await merge(sections, sections, firstSection);
  const distinctSections = await merge(acceptedFirstSection.markdown, sections, secondSection);
  ok(distinctSections.markdown.includes("# Section A\n\nSame reference text." + compatibleRef) &&
    distinctSections.markdown.includes("# Section B\n\nSame reference text." + shiftedRef) &&
    distinctSections.markdown.split(compatibleRef).length === 3 && distinctSections.markdown.split(shiftedRef).length === 3 &&
    distinctSections.stats.conflicts === 0, "an unrelated duplicate at the end cannot merge two notes in separate sections");
  const formattedBase = "Same reference text.\n\n**Same reference text.**\n\nClosing.\n";
  const plainReference = formattedBase.replace("Same reference text.\n", "Same reference text." + compatibleRef + "\n") +
    "\n" + compatibleRef + ": Same note.\n";
  const boldReference = formattedBase.replace("**Same reference text.**", "**Same reference text.**" + shiftedRef + "\n\nSame reference text.") +
    "\n" + shiftedRef + ": Same note.\n";
  for (const [first, second] of [[plainReference, boldReference], [boldReference, plainReference]]) {
    const firstImport = await merge(formattedBase, formattedBase, first);
    const referenceFormats = await merge(firstImport.markdown, formattedBase, second);
    const referenceFormatsAgain = await merge(referenceFormats.markdown, formattedBase, second);
    ok(referenceFormats.markdown.includes("Same reference text." + compatibleRef) &&
      referenceFormats.markdown.includes("**Same reference text.**" + shiftedRef) &&
      referenceFormats.markdown.split(compatibleRef).length === 3 && referenceFormats.markdown.split(shiftedRef).length === 3 &&
      referenceFormatsAgain.markdown === referenceFormats.markdown && !referenceFormatsAgain.stats.changed,
      "origins in adjacent differently formatted paragraphs keep independent references in both import orders");
  }
  const bothSidesOfBold = boldReference.replace("**Same reference text.**" + shiftedRef,
    "Same reference text.\n\n**Same reference text.**" + shiftedRef);
  const beforeBoth = await merge(formattedBase, formattedBase, plainReference);
  const insertedBoth = await merge(beforeBoth.markdown, formattedBase, bothSidesOfBold);
  const insertedBothAgain = await merge(insertedBoth.markdown, formattedBase, bothSidesOfBold);
  ok(insertedBoth.markdown.split("Same reference text.").length === 5 &&
    insertedBoth.markdown.split(compatibleRef).length === 3 && insertedBoth.markdown.split(shiftedRef).length === 3 &&
    insertedBoth.stats.conflicts === 0 && insertedBothAgain.markdown === insertedBoth.markdown && !insertedBothAgain.stats.changed,
    "insertions on both sides of a distinct reference paragraph are idempotent");
  const localMovedReference = plainReference.replace("Same reference text." + compatibleRef, "Same " + compatibleRef + "reference text.");
  const wordInsertedBeforeExistingNote = "Same reference text.\n\n" + plainReference;
  const confirmedBeforeFormat = await merge(localMovedReference, plainReference, wordInsertedBeforeExistingNote);
  const confirmedRepeated = await merge(confirmedBeforeFormat.markdown, plainReference, wordInsertedBeforeExistingNote);
  ok(confirmedBeforeFormat.markdown.startsWith("Same reference text.\n\nSame " + compatibleRef + "reference text.") &&
    confirmedBeforeFormat.markdown.split(compatibleRef).length === 3 && confirmedBeforeFormat.stats.conflicts === 0 &&
    !confirmedRepeated.stats.changed, "an exact note reference takes precedence over an inserted paragraph with the same format");
  const movedToBold = plainReference.replace("Same reference text." + compatibleRef, "Same reference text.")
    .replace("**Same reference text.**", "**Same reference text.**" + compatibleRef);
  for (const [mine, word] of [[movedToBold, wordInsertedBeforeExistingNote], [wordInsertedBeforeExistingNote, movedToBold]]) {
    const independentEdits = await merge(mine, plainReference, word);
    const repeatedIndependentEdits = await merge(independentEdits.markdown, plainReference, word);
    ok(independentEdits.markdown.startsWith("Same reference text.\n\nSame reference text.\n\n**Same reference text.**" + compatibleRef) &&
      independentEdits.markdown.split(compatibleRef).length === 3 && independentEdits.stats.conflicts === 0 &&
      repeatedIndependentEdits.markdown === independentEdits.markdown && !repeatedIndependentEdits.stats.changed,
      "a cross-paragraph reference move and an independent insertion both apply across formats");
  }
  const competingMoveBase = plainReference.replace("Closing.", "*Same reference text.*\n\nClosing.");
  const movedToItalic = competingMoveBase.replace("Same reference text." + compatibleRef, "Same reference text.")
    .replace("*Same reference text.*\n", "*Same reference text.*" + compatibleRef + "\n");
  const competingWordMove = competingMoveBase.replace("Same reference text." + compatibleRef, "Same reference text.")
    .replace("**Same reference text.**", "**Same reference text.**" + compatibleRef)
    .replace("Closing.", "Closing.\n\nIndependent Word paragraph.");
  const competingReferenceMoves = await merge(movedToItalic, competingMoveBase, competingWordMove);
  ok(competingReferenceMoves.markdown.includes("*Same reference text.*" + compatibleRef) &&
    !competingReferenceMoves.markdown.includes("**Same reference text.**" + compatibleRef) &&
    competingReferenceMoves.markdown.split(compatibleRef).length === 3 &&
    competingReferenceMoves.markdown.includes("Independent Word paragraph.") && competingReferenceMoves.stats.conflicts === 1,
    "different moves of one note keep the local reference, report one conflict, and apply unrelated Word text");
  await load(movedToItalic, []);
  const importDraft = (word, base) => page.evaluate((word, base) => {
    rw.outbox.length = 0;
    rw.handle({ type: "importWord", markdown: word, base, exportId: "0".repeat(32) });
    return rw.outbox.find((message) => message.type === "importDone");
  }, word, base);
  const reimportCompeting = () => importDraft(competingWordMove, competingMoveBase);
  const firstCompeting = await reimportCompeting();
  const withMoveComment = await md();
  const competingAgain = await reimportCompeting();
  const withoutNewReference = await md();
  await load(withMoveComment, []);
  const reopenedCompeting = await reimportCompeting();
  ok(firstCompeting?.conflicts === 1 && withMoveComment.includes("Word 把同一条注释移到了另一段") &&
    withMoveComment.split(compatibleRef).length === 3 && competingAgain?.changed === false && reopenedCompeting?.changed === false &&
    withoutNewReference === withMoveComment && await md() === withMoveComment,
    "repeat import and reopening both keep one reference and the original move conflict comment");
  const agreedReferenceMoves = await merge(movedToItalic, competingMoveBase, movedToItalic);
  ok(agreedReferenceMoves.markdown.split(compatibleRef).length === 3 && !agreedReferenceMoves.stats.changed &&
    agreedReferenceMoves.stats.conflicts === 0, "both sides moving a note to the same paragraph agree");
  const annotatedParagraph = '<mark title="Reviewer (2026-11-18 10:00): Keep this annotation">Same reference text.</mark>';
  for (const paragraph of ["Same reference text." + compatibleRef, "**Same reference text.**"]) {
    const annotated = competingMoveBase.replace(paragraph, paragraph.replace("Same reference text.", annotatedParagraph));
    await load(annotated, []);
    const applied = await reimportCompeting();
    const result = await md();
    const repeated = await reimportCompeting();
    ok(applied?.changed === true && applied.conflicts === 0 && result.includes("Keep this annotation") &&
      result.split("\n").some((line) => line.includes("**") && line.includes(compatibleRef)) &&
      result.split(compatibleRef).length === 3 && result.includes("Independent Word paragraph.") &&
      repeated?.changed === false && await md() === result,
      "Word moves one reference and keeps a local annotation on the " + (paragraph.startsWith("**") ? "destination" : "source"));
  }
  const fourthParagraph = (text) => text.replace("Closing.", "~~Same reference text.~~\n\nClosing.");
  const fourFormats = fourthParagraph(competingMoveBase);
  const changedWordTarget = fourthParagraph(competingWordMove).replace("**Same reference text.**" + compatibleRef, "**Same reference text.**")
    .replace("~~Same reference text.~~", "~~Same reference text.~~" + compatibleRef);
  await load(fourthParagraph(movedToItalic), []);
  const firstTarget = await importDraft(fourthParagraph(competingWordMove), fourFormats);
  await page.evaluate(() => rw.handle({ type: "lang", lang: "en" }));
  const sameTarget = await importDraft(fourthParagraph(competingWordMove), fourFormats);
  await page.evaluate(() => {
    rw.test.comments.reply(0, "Reviewed locally.");
    rw.handle({ type: "lang", lang: "zh" });
  });
  const secondTarget = await importDraft(changedWordTarget, fourFormats);
  const twoNotices = await md();
  const moveNotices = await page.evaluate(() => rw.test.comments.list()
    .filter(({ title }) => title.includes("Word 把同一条注释移到了另一段")).length);
  await load(twoNotices, []);
  const secondTargetAgain = await importDraft(changedWordTarget, fourFormats);
  const firstTargetAfterReply = await importDraft(fourthParagraph(competingWordMove), fourFormats);
  ok(firstTarget?.conflicts === 1 && sameTarget?.changed === false && secondTarget?.conflicts === 1 &&
    moveNotices === 2 && twoNotices.includes("Reviewed locally.") && twoNotices.split(compatibleRef).length === 3 &&
    secondTargetAgain?.changed === false && firstTargetAfterReply?.changed === false && await md() === twoNotices,
    "move notices survive language switching, replies, and reopening while a different destination gets its own notice");
  const neighbourRef = compatibleRef.replace(noteDigest, "e".repeat(64));
  const bothNotesBase = competingMoveBase.replace(compatibleRef, compatibleRef + neighbourRef) + "\n" + neighbourRef + ": Neighbour note.\n";
  const localOneMove = bothNotesBase.replace(compatibleRef + neighbourRef, neighbourRef)
    .replace("*Same reference text.*\n", "*Same reference text.*" + compatibleRef + "\n");
  const wordOtherMove = bothNotesBase.replace(compatibleRef + neighbourRef, compatibleRef)
    .replace("**Same reference text.**\n", "**Same reference text.**" + neighbourRef + "\n");
  const independentMoves = await merge(localOneMove, bothNotesBase, wordOtherMove);
  const independentMovesAgain = await merge(independentMoves.markdown, bothNotesBase, wordOtherMove);
  ok(independentMoves.stats.conflicts === 0 && independentMoves.markdown.includes("*Same reference text.*" + compatibleRef) &&
    independentMoves.markdown.includes("**Same reference text.**" + neighbourRef) &&
    independentMoves.markdown.split(compatibleRef).length === 3 && independentMoves.markdown.split(neighbourRef).length === 3 &&
    !independentMovesAgain.stats.changed && independentMovesAgain.markdown === independentMoves.markdown,
    "independent moves of adjacent references both apply and reimport without changes");
  await load("Draft text.\n\n<!-- rw-toc -->\n\n<!-- rw-pagebreak -->\n\n## Section\n", []);
  const liveLanguageChange = await page.evaluate(() => {
    const view = rw.test.view();
    const toc = view.dom.querySelector(".rw-toc-title"), pageBreak = view.dom.querySelector(".rw-pagebreak");
    if (!toc || !pageBreak || toc.textContent !== rw.T("toc_title") || pageBreak.textContent !== rw.T("pagebreak")) return false;
    view.dispatch(view.state.tr.insertText("Unsaved ", 1));
    rw.outbox.length = 0;
    const before = rw.exportView();
    rw.handle({ type: "lang", lang: "en" });
    const after = rw.exportView();
    return document.documentElement.lang === "en" && rw.test.view() === view &&
      after.gen === before.gen && after.markdown === before.markdown && after.layoutRevision > before.layoutRevision &&
      view.dom.querySelector(".rw-toc-title").textContent === rw.T("toc_title") && pageBreak.textContent === rw.T("pagebreak") &&
      rw.flush().includes("Unsaved Draft text.") && rw.outbox.some((message) => message.type === "changed") &&
      !rw.outbox.some((message) => message.type === "loaded");
  });
  ok(liveLanguageChange, "switching language updates document widgets and preserves the pending draft");
  await load("", []);
  await page.click(".ProseMirror");
  await page.keyboard.type("/");
  const menuHasHeading = () => page.evaluate(() =>
    [...document.querySelectorAll(".menu-groups li span")].some((item) => item.textContent === rw.T("h1")));
  await sleep(200);
  const slashBefore = await menuHasHeading();
  await page.evaluate(() => rw.handle({ type: "lang", lang: "en" }));
  await sleep(100);
  const slashAfter = await menuHasHeading();
  await page.keyboard.press("Escape");
  await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control");
  await sleep(100);
  ok(slashBefore && slashAfter && !(await md()).includes("/"),
    "the slash menu switches languages in place and the unsaved slash is still undoable");
  await load("Select these words.\n", []);
  await page.evaluate(() => {
    const view = rw.test.view();
    view.focus();
    view.dispatch(view.state.tr.setSelection(view.state.selection.constructor.create(view.state.doc, 1, 7)));
  });
  const selectBoldLabel = () => page.evaluate(() => {
    const button = document.querySelector('[data-toolbar-item="bold"]');
    return button?.getAttribute("aria-label") === rw.T("bold") && button.title.startsWith(rw.T("bold"));
  });
  await sleep(150);
  const toolbarBefore = await selectBoldLabel();
  await page.evaluate(() => rw.handle({ type: "lang", lang: "en" }));
  await sleep(100);
  ok(toolbarBefore && await selectBoldLabel() && await page.evaluate(() => !rw.test.view().state.selection.empty),
    "the selection toolbar translates its accessible label and tooltip without losing the selection");
  const noteBeforeNewInsertion = await merge(formattedBase, formattedBase, plainReference);
  const newInsertionWithSameNote = wordInsertedBeforeExistingNote.replaceAll(compatibleLabel, shiftedLabel);
  const confirmedCompatible = await merge(noteBeforeNewInsertion.markdown, formattedBase, newInsertionWithSameNote);
  const confirmedCompatibleAgain = await merge(confirmedCompatible.markdown, formattedBase, newInsertionWithSameNote);
  ok(confirmedCompatible.markdown.startsWith("Same reference text.\n\nSame reference text." + shiftedRef) &&
    confirmedCompatible.markdown.split(shiftedRef).length === 3 && confirmedCompatible.stats.conflicts === 0 &&
    !confirmedCompatibleAgain.stats.changed, "a compatible note also anchors its original paragraph ahead of a format-only match");

  const noteRevisionBase = "# Review\n\nNote reference.\n\nSecond paragraph.\n";
  for (const kind of ["footnote", "endnote"]) {
    const site = "-slot-" + "1".repeat(64);
    const oldLabel = "esi-word-" + kind + "-" + "2".repeat(64) + "-1-site-" + "3".repeat(64) + site;
    const revisedLabel = "esi-word-" + kind + "-" + "4".repeat(64) + "-1-site-" + "5".repeat(64) + site;
    const wordNote = (label, body) => noteRevisionBase.replace("Note reference.", "Note reference.[^" + label + "]") +
      "\n[^" + label + "]: " + body + "\n";
    const first = await merge(noteRevisionBase, noteRevisionBase, wordNote(oldLabel, "Original note text."));
    for (const local of [first.markdown, first.markdown.replaceAll(site, ""),
      first.markdown.replace("Note reference.[^" + oldLabel + "]", "Note reference.")
        .replace("Second paragraph.", "Second paragraph.[^" + oldLabel + "]")]) {
      await load(local, []);
      const revised = wordNote(revisedLabel, "[Updated text](https://example.com/source).");
      const reply = await importDraft(revised, noteRevisionBase);
      const updated = await md();
      await load(updated, []);
      const repeated = await importDraft(revised, noteRevisionBase);
      const reference = "[^" + (local.includes(site) ? oldLabel : oldLabel.replace(site, "")) + "]";
      ok(reply?.conflicts === 1 && updated.split(reference).length === 3 && !updated.includes(revisedLabel) &&
        updated.includes("Original note text.") && updated.includes("https://example.com/source") &&
        (!local.includes("Second paragraph." + reference) || updated.includes("Second paragraph." + reference)) &&
        repeated?.changed === false && await md() === updated,
        "an ambiguous Word " + kind + " text revision preserves one reference and records the new text once");
    }

    const anchoredLabel = (seed) => "esi-word-" + kind + "-" + "6".repeat(64) + "-1-ref-" +
      seed.repeat(64) + "-site-" + seed.repeat(64) + site;
    const originalNote = wordNote(anchoredLabel("7"), "Original anchored text.");
    const revisedNote = wordNote(anchoredLabel("8"), "New Word text.");
    const imported = await merge(noteRevisionBase, noteRevisionBase, originalNote);
    const revised = await merge(imported.markdown, noteRevisionBase, revisedNote);
    const repeatedRevision = await merge(revised.markdown, noteRevisionBase, revisedNote);
    ok(imported.markdown.includes("-accepted-") && revised.markdown.includes("New Word text.") &&
      !revised.markdown.includes("Original anchored text.") && revised.stats.fromWord === 1 && !revised.stats.conflicts &&
      !repeatedRevision.stats.changed && repeatedRevision.markdown === revised.markdown,
      "a Word-only edit to an anchored " + kind + " updates its definition and only applies once");
    const localRevision = imported.markdown.replace("Original anchored text.", "Local note text.");
    const onlyLocal = await merge(localRevision, noteRevisionBase, originalNote);
    const agreed = await merge(imported.markdown.replace("Original anchored text.", "New Word text."), noteRevisionBase, revisedNote);
    const further = await merge(agreed.markdown, noteRevisionBase, wordNote(anchoredLabel("9"), "Further Word edit."));
    ok(!onlyLocal.stats.changed && onlyLocal.markdown === localRevision && agreed.stats.changed && !agreed.stats.conflicts &&
      further.markdown.includes("Further Word edit.") && !further.stats.conflicts,
      "local and agreed anchored " + kind + " edits retain the correct Word baseline");
    await load(localRevision, []);
    const conflict = await importDraft(revisedNote, noteRevisionBase);
    const withAnchoredConflict = await md();
    await load(withAnchoredConflict, []);
    const repeatedConflict = await importDraft(revisedNote, noteRevisionBase);
    ok(conflict?.conflicts === 1 && withAnchoredConflict.includes("Local note text.") && withAnchoredConflict.includes("New Word text.") &&
      repeatedConflict?.changed === false && await md() === withAnchoredConflict,
      "two different edits to an anchored " + kind + " produce one persistent conflict");
  }

  const headings = "# A\n\nIdentical paragraph.\n\n# B\n\nIdentical paragraph.\n";
  const atA = headings.replace("# A\n\nIdentical paragraph.", "# A\n\nIdentical paragraph.[^1][^esi-endnote-1]");
  const atB = headings.replace("# B\n\nIdentical paragraph.", "# B\n\nIdentical paragraph." + wordRefs);
  const sameDefinitions = "\n[^1]: Shared citation text.\n\n[^esi-endnote-1]: Shared note text.\n";
  const distinctSites = await merge(atA + sameDefinitions, headings, atB + sameDefinitions.replace("[^1]", "[^" + wordFootnote + "]").replace("[^esi-endnote-1]", "[^" + wordEndnote + "]"));
  ok(distinctSites.markdown.includes("# A\n\nIdentical paragraph.[^1][^esi-endnote-1]") &&
    distinctSites.markdown.includes("# B\n\nIdentical paragraph." + wordRefs),
    "equal note text in different sections still refers to independent notes");

  const picBase = "# Image import\n\nBefore the picture.\n\nAfter the picture.\n";
  const image = "IMAGE-project/FROM-WORD/" + "b".repeat(64) + ".png";
  const pictureIdentity = (seed, drawing) => "esi-word-picture-" + seed.repeat(64) +
    (drawing ? "-drawing-" + drawing.repeat(64) : "");
  const wordImage = (seed, drawing) => '![Image](' + image + ' "' + pictureIdentity(seed, drawing) + '")';
  const picWord = picBase.replace("After the picture.", wordImage("c") + "\n\nAfter the picture.");
  const localCaption = picWord.replace("After the picture.", "My local caption.\n\nAfter the picture.");
  const repeatedPicture = await merge(localCaption, picBase, picWord);
  ok(repeatedPicture.markdown.split(image).length === 2 && repeatedPicture.markdown.includes("My local caption."),
    "the same imported picture is merged only once when a local caption was added");
  const inlineCaption = picWord.replace(wordImage("c"), wordImage("c") + " Added beside the image.");
  const sameInlinePicture = await merge(inlineCaption, picBase, picWord);
  ok(sameInlinePicture.markdown.split(image).length === 2 && sameInlinePicture.markdown.includes("Added beside the image."),
    "an inline local caption retains the imported picture identity");
  const revisedImage = image.replace("b".repeat(64), "2".repeat(64));
  const revisedPicture = picWord.replace(image, revisedImage);
  const firstImageImport = await merge(picBase, picBase, picWord);
  const retainedCaption = firstImageImport.markdown.replace(/^(!\[Image\]\([^\n]+\))$/m, "$1 Local inline caption.");
  for (const baseWithPicture of [picBase, firstImageImport.markdown]) {
    const updatedPicture = await merge(retainedCaption, baseWithPicture, revisedPicture);
    const updatedAgain = await merge(updatedPicture.markdown, baseWithPicture, revisedPicture);
    ok(updatedPicture.markdown.split(revisedImage).length === 2 && !updatedPicture.markdown.includes(image) &&
      updatedPicture.markdown.includes("Local inline caption.") && updatedPicture.stats.changed &&
      !updatedPicture.stats.conflicts && !updatedAgain.stats.changed && updatedAgain.markdown === updatedPicture.markdown,
      "changing the bytes of one Word drawing updates its picture once and keeps the local caption");
  }
  const replacementBeforeReplay = await merge(retainedCaption, firstImageImport.markdown, revisedPicture);
  const originalExportAgain = await merge(replacementBeforeReplay.markdown, firstImageImport.markdown, picWord);
  ok(originalExportAgain.markdown === replacementBeforeReplay.markdown &&
    !originalExportAgain.stats.changed && !originalExportAgain.stats.conflicts,
    "reimporting the original Word export preserves a previously accepted replacement");
  const hashPicture = (bytes) => createHash("sha256").update(bytes).digest("hex");
  const editedPictureBytes = Buffer.concat([PNG, Buffer.from("local edit")]);
  const wordPictureBytes = Buffer.concat([PNG, Buffer.from("Word edit")]);
  const pictureFolder = "IMAGE-project/FROM-WORD/";
  const originalPicturePath = pictureFolder + hashPicture(PNG) + ".png";
  const wordPicturePath = pictureFolder + hashPicture(wordPictureBytes) + "-copy-1.png";
  const originalPictureFile = path.join(DOC, originalPicturePath);
  fs.mkdirSync(path.dirname(originalPictureFile), { recursive: true });
  fs.writeFileSync(originalPictureFile, editedPictureBytes);
  fs.writeFileSync(path.join(DOC, wordPicturePath), wordPictureBytes);
  const verifiedBase = picWord.replace(image, originalPicturePath);
  const verifiedWord = picWord.replace(image, wordPicturePath);
  const importVerifiedPicture = async (word, basePictureHashes, exported = verifiedBase, pictureAliases) => {
    await page.evaluate((markdown, base, basePictureHashes, pictureAliases) => {
      rw.outbox.length = 0;
      rw.handle({ type: "importWord", markdown, base, exportId: "0".repeat(32), checkPictureFiles: true, basePictureHashes, pictureAliases });
    }, word, exported, basePictureHashes, pictureAliases);
    await page.waitForFunction(() => rw.outbox.some((m) => m.type === "importDone"));
    return page.evaluate(() => rw.outbox.find((m) => m.type === "importDone"));
  };
  await load(verifiedBase, []);
  const actualPictureConflict = await importVerifiedPicture(verifiedWord, {});
  const actualPictureConflictMarkdown = await md();
  const oldPictureReplay = await importVerifiedPicture(verifiedWord, {});
  ok(actualPictureConflict?.conflicts === 1 && actualPictureConflictMarkdown.includes("ESI 和 Word 都修改") &&
    actualPictureConflictMarkdown.includes("](" + originalPicturePath) && !actualPictureConflictMarkdown.includes("](" + wordPicturePath) &&
    oldPictureReplay?.changed === false && await md() === actualPictureConflictMarkdown,
    "in-place local image edits conflict with replacements from Word and are only reported once");
  const duplicateDrawing = verifiedBase + "\n\nA local copy.\n\n" + wordImage("c").replace(image, originalPicturePath);
  await load(duplicateDrawing, []);
  const legacyPictureConflict = await importVerifiedPicture(verifiedWord, {});
  const legacyPictureMarkdown = await md();
  ok(legacyPictureConflict?.conflicts === 1 && legacyPictureMarkdown.includes("多处图片使用相同标识") &&
    legacyPictureMarkdown.split("](" + originalPicturePath).length === 3 && !legacyPictureMarkdown.includes("](" + wordPicturePath),
    "older pasted duplicates keep both local picture references when Word replaces the original");
  const localPictureLine = wordImage("c").replace(image, originalPicturePath);
  const wordPictureLine = wordImage("c").replace(image, wordPicturePath);
  const duplicateMoveBase = "Before.\n\n" + localPictureLine + "\n\nMiddle.\n\nAfter.\n";
  const duplicateMoveMine = duplicateMoveBase.replace("Middle.\n\n", "Middle.\n\n" + localPictureLine + "\n\n");
  const duplicateMoveWord = "Before.\n\nMiddle.\n\nAfter.\n\n" + wordPictureLine + "\n";
  await load(duplicateMoveMine, []);
  const movedDuplicate = await importVerifiedPicture(duplicateMoveWord, {}, duplicateMoveBase);
  const retainedDuplicate = await md();
  const copies = retainedDuplicate.split("](" + originalPicturePath);
  ok(movedDuplicate?.conflicts === 1 && copies.length === 3 && copies[1].includes("Middle.") &&
    copies[2].includes("After.") && !retainedDuplicate.includes("](" + wordPicturePath),
    "moving and replacing a legacy duplicate in Word preserves both local picture positions");
  const movedDuplicateAgain = await importVerifiedPicture(duplicateMoveWord.replace("After.", "Edited after in Word."), {}, duplicateMoveBase);
  ok(movedDuplicateAgain?.conflicts === undefined || movedDuplicateAgain.conflicts === 0,
    "the same ambiguous picture move does not produce another conflict");
  ok((await md()).includes("Edited after in Word.") && (await md()).split("](" + originalPicturePath).length === 3,
    "keeping ambiguous picture positions still merges an unrelated Word paragraph edit");
  await load(duplicateMoveMine, []);
  const editsAcrossDuplicate = await importVerifiedPicture(
    duplicateMoveWord.replace("Before.", "Word revised the paragraph before.").replace("Middle.", "Word revised the middle paragraph."),
    {}, duplicateMoveBase);
  const adjacentEditsMarkdown = await md();
  ok(editsAcrossDuplicate?.conflicts === 1 && adjacentEditsMarkdown.includes("Word revised the paragraph before.") &&
    adjacentEditsMarkdown.includes("Word revised the middle paragraph.") && adjacentEditsMarkdown.split("](" + originalPicturePath).length === 3,
    "Word-only edits on both sides of an ambiguous picture merge as separate paragraphs");

  const coordinateBase = "First.\n\n" + localPictureLine + "\n\nSecond.\n\nThird.\n\nFourth.\n\nFifth.\n";
  const independentLine = wordImage("d").replace(image, wordPicturePath);
  const coordinateWord = coordinateBase.replace("Fourth.", independentLine + "\n\nFourth.");
  const positionedPicture = await merge(coordinateBase, coordinateBase, coordinateWord);
  const importedIndependent = positionedPicture.markdown.split("\n").find((line) => line.includes("](" + wordPicturePath));
  const withMovedIndependent = positionedPicture.markdown.replace(importedIndependent + "\n\n", "")
    .replace("Fifth.", importedIndependent + "\n\nFifth.") + "\n\n" + localPictureLine + "\n";
  await load(withMovedIndependent, []);
  const replayWithDuplicate = await importVerifiedPicture(coordinateWord, {}, coordinateBase);
  const replayMarkdown = await md();
  ok(replayWithDuplicate?.changed === false && at(replayMarkdown, wordPicturePath) > at(replayMarkdown, "Fourth.") &&
    replayMarkdown.split("](" + originalPicturePath).length === 3,
    "ignoring an ambiguous earlier picture keeps the export coordinates of an independent local move");
  const nativeUnit = block("a", "ChemDraw");
  const referenceBoundaryBase = "Before the pictures.\n\n" + localPictureLine + "\n\n" + nativeUnit + "After the pictures.\n";
  await load(referenceBoundaryBase + "\n\n" + localPictureLine + "\n", [obj("a", "ChemDraw")]);
  const unchangedFigureReference = await importVerifiedPicture(referenceBoundaryBase.replace(nativeUnit, ref("a")), {}, referenceBoundaryBase);
  const referenceBoundaryResult = await md();
  ok(unchangedFigureReference?.changed === false && referenceBoundaryResult.split("](" + originalPicturePath).length === 3 &&
    at(referenceBoundaryResult, originalPicturePath) < at(referenceBoundaryResult, "rw-object id=" + ID.a),
    "a matching native figure reference keeps the duplicate picture before its original block boundary");

  const unevenPictureBase = "Originally before.\n\n" + localPictureLine + "\n\nOriginally after.\n\nEnding.\n";
  const unevenWord = "Revised before.\n\nAdded before the picture.\n\n" + localPictureLine + "\n\nRevised after.\n\nEnding.\n";
  await load(unevenPictureBase + "\n\n" + localPictureLine + "\n", []);
  const unevenEdits = await importVerifiedPicture(unevenWord, {}, unevenPictureBase);
  const unevenResult = await md();
  ok(unevenEdits?.changed === true && !unevenEdits.conflicts && unevenResult.split("](" + originalPicturePath).length === 3 &&
    at(unevenResult, "Revised before.") < at(unevenResult, "Added before the picture.") &&
    at(unevenResult, "Added before the picture.") < at(unevenResult, originalPicturePath) &&
    at(unevenResult, originalPicturePath) < at(unevenResult, "Revised after."),
    "unequal Word paragraph changes stay on the correct sides of an unchanged duplicate picture");

  const secondPictureBytes = Buffer.concat([PNG, Buffer.from("second exported picture")]);
  const secondPicturePath = pictureFolder + hashPicture(secondPictureBytes) + ".png";
  fs.writeFileSync(path.join(DOC, secondPicturePath), secondPictureBytes);
  const secondLocalLine = localPictureLine.replace(originalPicturePath, secondPicturePath);
  const secondWordLine = secondLocalLine.replace(pictureIdentity("c"), pictureIdentity("e"));
  const pictureAliases = { [pictureIdentity("e")]: { origin: pictureIdentity("c"), occurrence: 2 } };
  const exportedHashes = { [originalPicturePath]: hashPicture(editedPictureBytes), [secondPicturePath]: hashPicture(secondPictureBytes) };
  const firstWordPath = pictureFolder + exportedHashes[originalPicturePath] + ".png";
  fs.writeFileSync(path.join(DOC, firstWordPath), editedPictureBytes);
  const firstWordLine = localPictureLine.replace(originalPicturePath, firstWordPath);
  const twiceExported = "Before.\n\n" + localPictureLine + "\n\nOriginal caption.\n\n" + secondLocalLine + "\n\nAfter.\n";
  const unchangedAliasedWord = twiceExported.replace(localPictureLine, firstWordLine).replace(secondLocalLine, secondWordLine);
  await load(twiceExported, []);
  const aliasedReplay = await importVerifiedPicture(unchangedAliasedWord, exportedHashes, twiceExported, pictureAliases);
  ok(aliasedReplay?.changed === false && (await md()).split("](" + secondPicturePath).length === 2,
    "unchanged Word drawing aliases round trip without creating a third picture");
  const wordWithSwappedPictures = unchangedAliasedWord.replace(/^!\[Image\].*$/gm,
    (line) => line === firstWordLine ? secondWordLine : firstWordLine);
  const swappedPictures = await importVerifiedPicture(wordWithSwappedPictures, exportedHashes, twiceExported, pictureAliases);
  ok(swappedPictures?.changed === false, "reordered Word drawing aliases compare to the bytes at their export positions");

  const noLocalPictures = "Before.\n\nOriginal caption.\n\nAfter.\n";
  const wordWithReplacement = unchangedAliasedWord.replace(secondPicturePath, wordPicturePath);
  await load(noLocalPictures, []);
  const recoveredWordPicture = await importVerifiedPicture(wordWithReplacement, exportedHashes, twiceExported, pictureAliases);
  const recoveredMarkdown = await md();
  ok(recoveredWordPicture?.conflicts === 1 && recoveredMarkdown.split("](" + wordPicturePath).length === 2 &&
    !recoveredMarkdown.includes("](" + originalPicturePath) && !recoveredMarkdown.includes("](" + secondPicturePath) &&
    at(recoveredMarkdown, "Original caption.") < at(recoveredMarkdown, "](" + wordPicturePath) &&
    at(recoveredMarkdown, "](" + wordPicturePath) < at(recoveredMarkdown, "After."),
    "a changed Word drawing is recovered at its position after all local occurrences are deleted");
  const recoveredReplay = await importVerifiedPicture(wordWithReplacement, exportedHashes, twiceExported, pictureAliases);
  ok(recoveredReplay?.changed === false && await md() === recoveredMarkdown, "reimporting a recovered Word drawing is a no-op");

  const firstNeighbor = localPictureLine.replace("[Image]", "[B1]").replace(pictureIdentity("c"), pictureIdentity("f"));
  const secondNeighbor = secondLocalLine.replace("[Image]", "[B2]").replace(pictureIdentity("c"), pictureIdentity("f"));
  const aliasedNeighbor = secondNeighbor.replace(pictureIdentity("f"), pictureIdentity("a"));
  const neighboringPictures = "Before.\n\n" + firstNeighbor + "\n\n" + secondNeighbor + "\n\nAfter.\n";
  const newPicture = firstWordLine.replace("[Image]", "[A1]").replace(firstWordPath, wordPicturePath);
  const withFirstGroup = (first, second, body) => body.replace("Before.\n\n", "Before.\n\n" + first + "\n\n" + second + "\n\n");
  const adjacentBase = withFirstGroup(localPictureLine.replace("[Image]", "[A1]"), secondLocalLine, neighboringPictures);
  const adjacentWord = withFirstGroup(newPicture, secondWordLine, neighboringPictures
    .replace(firstNeighbor, firstNeighbor.replace(originalPicturePath, firstWordPath)).replace(secondNeighbor, aliasedNeighbor));
  await load(neighboringPictures, []);
  const recoveredBesidePictures = await importVerifiedPicture(adjacentWord, exportedHashes, adjacentBase,
    { ...pictureAliases, [pictureIdentity("a")]: { origin: pictureIdentity("f"), occurrence: 2 } });
  const adjacentPictureResult = await md();
  ok(recoveredBesidePictures?.conflicts === 1 && at(adjacentPictureResult, "![A1]") >= 0 &&
    at(adjacentPictureResult, "![A1]") < at(adjacentPictureResult, "![B1]") &&
    at(adjacentPictureResult, "![B1]") < at(adjacentPictureResult, "![B2]") &&
    !adjacentPictureResult.includes("![Image]") && adjacentPictureResult.split("![A1]").length === 2,
    "a recovered Word drawing retains its order among adjacent local drawings");

  const inlineLocal = twiceExported.replace(localPictureLine + "\n\nOriginal caption.", localPictureLine + " Original caption.");
  for (const exported of [twiceExported, inlineLocal]) {
    await load(inlineLocal, []);
    const wordCaption = await importVerifiedPicture(unchangedAliasedWord.replace("Original caption.", "Word revised the caption."),
      exportedHashes, exported, pictureAliases);
    const inlineResult = await md();
    if (wordCaption?.conflicts || !inlineResult.includes(localPictureLine + " Word revised the caption."))
      console.log("Caption merge:", JSON.stringify({ wordCaption, inlineResult }));
    ok(wordCaption?.changed === true && !wordCaption.conflicts && inlineResult.includes(localPictureLine + " Word revised the caption.") &&
      inlineResult.split("](" + secondPicturePath).length === 2,
      "Word-only caption edits retain the local inline drawing (" + (exported === inlineLocal ? "inline export" : "standalone export") + ")");
  }
  const middleOfCaption = "left " + localPictureLine + " right";
  const middleCaptionBase = twiceExported.replace(localPictureLine + "\n\nOriginal caption.", middleOfCaption);
  await load(middleCaptionBase, []);
  const ambiguousInline = await importVerifiedPicture(unchangedAliasedWord.replace("Original caption.", "new left  new right"),
    exportedHashes, middleCaptionBase, pictureAliases);
  ok(ambiguousInline?.conflicts === 1 && (await md()).includes(middleOfCaption),
    "ambiguous Word changes on both sides preserve the original interior drawing boundary");

  const interiorBase = middleCaptionBase.replace(middleOfCaption, "Original " + middleOfCaption + " ending.");
  await load(interiorBase, []);
  const anchoredInline = await importVerifiedPicture(unchangedAliasedWord.replace("Original caption.", "Revised left  right finale."),
    exportedHashes, interiorBase, pictureAliases);
  ok(anchoredInline?.changed === true && !anchoredInline.conflicts && (await md()).includes("Revised " + middleOfCaption + " finale."),
    "Word edits on both sides of a uniquely anchored inline drawing retain the drawing boundary");
  await load(verifiedBase, []);
  await page.evaluate((src, identity) => rw.test.pasteAtEnd('<p><img src="' + src + '" title="' + identity + '" alt="Copy"></p>'),
    originalPicturePath, pictureIdentity("c"));
  const pastedIdentities = await page.evaluate(() => {
    const pictures = [];
    rw.test.view().state.doc.descendants((node) => { if (node.type.name === "image") pictures.push(node.attrs); });
    return pictures;
  });
  ok(pastedIdentities.length === 2 && pastedIdentities[0].title.startsWith(pictureIdentity("c")) &&
    pastedIdentities[0].title !== pastedIdentities[1].title && pastedIdentities.every((picture) => picture.src.endsWith(originalPicturePath)),
    "pasting a copy gives it a separate drawing identity without changing either file reference");
  const dragImportedPicture = async (startCopy, dropCopy) => {
    await load(verifiedBase, []);
    const result = await page.evaluate((startCopy, dropCopy) => {
      const view = rw.test.view();
      const source = view.dom.querySelector("img");
      const from = source.getBoundingClientRect(), to = view.dom.lastElementChild.getBoundingClientRect();
      let sourcePos;
      view.state.doc.descendants((node, pos) => { if (node.type.name === "image") sourcePos = pos; });
      rw.test.selectText(sourcePos, sourcePos + 1);
      const key = navigator.platform.includes("Mac") ? "altKey" : "ctrlKey";
      const dataTransfer = new DataTransfer();
      source.dispatchEvent(new DragEvent("dragstart", {
        bubbles: true, cancelable: true, dataTransfer, [key]: startCopy,
        clientX: from.left + from.width / 2, clientY: from.top + from.height / 2,
      }));
      const started = view.dragging?.move;
      const dropped = !view.dom.dispatchEvent(new DragEvent("drop", {
        bubbles: true, cancelable: true, dataTransfer, [key]: dropCopy,
        clientX: to.left + 5, clientY: to.top + to.height / 2,
      }));
      const titles = [], positions = [];
      view.state.doc.descendants((node, pos) => {
        if (node.type.name === "image") { titles.push(node.attrs.title); positions.push(pos); }
      });
      view.dom.dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer }));
      return { started, dropped, titles, positions, sourcePos };
    }, startCopy, dropCopy);
    await sleep(80);
    return result;
  };
  const switchedToCopy = await dragImportedPicture(false, true);
  ok(switchedToCopy.started === true && switchedToCopy.dropped && switchedToCopy.titles.length === 2 &&
    switchedToCopy.titles.filter((title) => title === pictureIdentity("c")).length === 1,
    "pressing the copy modifier after dragstart creates an independent picture identity on drop");
  const switchedToMove = await dragImportedPicture(true, false);
  ok(switchedToMove.started === false && switchedToMove.dropped && switchedToMove.titles.length === 1 &&
    switchedToMove.titles[0] === pictureIdentity("c") && switchedToMove.positions[0] !== switchedToMove.sourcePos,
    "releasing the copy modifier before drop moves the picture without changing its identity");
  fs.unlinkSync(originalPictureFile);
  await load(verifiedBase, []);
  const unavailablePicture = await importVerifiedPicture(verifiedWord, {});
  ok(unavailablePicture?.conflicts === 1 && (await md()).includes("无法确认 ESI 图片") &&
    (await md()).includes("](" + originalPicturePath),
    "an unreadable local image is never treated as an unchanged image");
  fs.writeFileSync(originalPictureFile, PNG);
  await load(verifiedBase, []);
  const unchangedPicture = await importVerifiedPicture(verifiedWord, {});
  ok(unchangedPicture?.fromWord === 1 && !unchangedPicture.conflicts && (await md()).includes("](" + wordPicturePath),
    "a verified unchanged local image accepts the separate copy of the Word replacement");
  await load(verifiedBase, []);
  const unchangedSinceActualExport = await importVerifiedPicture(verifiedWord, { [originalPicturePath]: hashPicture(wordPictureBytes) });
  ok(unchangedSinceActualExport?.changed === false && (await md()).includes("](" + originalPicturePath),
    "the actual exported bytes take precedence over a stale digest in the base filename");
  const originalWithSpaces = originalPicturePath.replace("IMAGE-project", "IMAGE-Project Name");
  const encodedPicturePath = "./" + originalWithSpaces.replace(" ", "%20");
  const originalWithSpacesFile = path.join(DOC, originalWithSpaces);
  fs.mkdirSync(path.dirname(originalWithSpacesFile), { recursive: true });
  fs.writeFileSync(originalWithSpacesFile, PNG);
  const encodedBase = verifiedBase.replace(originalPicturePath, encodedPicturePath);
  const encodedSnapshot = { [originalWithSpaces]: hashPicture(editedPictureBytes) };
  const unchangedWordPath = pictureFolder + hashPicture(editedPictureBytes) + ".png";
  fs.writeFileSync(path.join(DOC, unchangedWordPath), editedPictureBytes);
  await load(encodedBase, []);
  const encodedWordUnchanged = await importVerifiedPicture(verifiedBase.replace(originalPicturePath, unchangedWordPath), encodedSnapshot, encodedBase);
  ok(encodedWordUnchanged?.changed === false && !(await md()).includes("](" + unchangedWordPath),
    "an encoded relative picture path finds its actual unchanged Word baseline");
  fs.writeFileSync(originalWithSpacesFile, editedPictureBytes);
  await load(encodedBase, []);
  const encodedWordEdit = await importVerifiedPicture(verifiedWord, encodedSnapshot, encodedBase);
  ok(encodedWordEdit?.fromWord === 1 && !encodedWordEdit.conflicts && (await md()).includes("](" + wordPicturePath),
    "a Word-only replacement uses the actual export for a picture path with spaces and a dot prefix");
  const locallyReplacedImage = revisedImage.replace("2".repeat(64), "3".repeat(64));
  const adoptedPicture = retainedCaption.replace(image, revisedImage);
  const agreedImageUpdate = await merge(adoptedPicture, firstImageImport.markdown, revisedPicture);
  const afterAgreedImageUpdate = await merge(agreedImageUpdate.markdown, firstImageImport.markdown,
    revisedPicture.replace(revisedImage, locallyReplacedImage));
  ok(agreedImageUpdate.stats.changed && !agreedImageUpdate.stats.fromWord && !agreedImageUpdate.stats.conflicts &&
    afterAgreedImageUpdate.markdown.split(locallyReplacedImage).length === 2 &&
    !afterAgreedImageUpdate.markdown.includes(revisedImage) && !afterAgreedImageUpdate.stats.conflicts,
    "agreeing on a replacement records the file for the next Word edit");
  const localImageEdit = retainedCaption.replace(image, locallyReplacedImage);
  const onlyLocalImageEdit = await merge(localImageEdit, picBase, picWord);
  ok(onlyLocalImageEdit.markdown.includes(locallyReplacedImage) && !onlyLocalImageEdit.markdown.includes(image) &&
    !onlyLocalImageEdit.stats.conflicts && !onlyLocalImageEdit.stats.changed,
    "an unchanged Word picture preserves an independent local replacement");
  const fromCopyA = picWord.replace(pictureIdentity("c"), pictureIdentity("c", "a") + "-fallback");
  const fromCopyB = picBase.replace("After the picture.", "After the picture.\n\n" +
    wordImage("d", "a").replace(image, revisedImage).replace(pictureIdentity("d", "a"), pictureIdentity("d", "a") + "-fallback"));
  const importedCopyA = await merge(picBase, picBase, fromCopyA);
  const combinedReviews = await merge(importedCopyA.markdown, picBase, fromCopyB);
  const normalizedA = await merge(combinedReviews.markdown, picBase,
    fromCopyA.replace(pictureIdentity("c", "a") + "-fallback", pictureIdentity("e", "a")));
  ok(combinedReviews.markdown.split(image).length === 2 && combinedReviews.markdown.split(revisedImage).length === 2 &&
    !combinedReviews.stats.conflicts && normalizedA.markdown.split(image).length === 2 &&
    normalizedA.markdown.includes(pictureIdentity("e", "a")) && normalizedA.markdown.split(revisedImage).length === 2,
    "drawing numbers shared by two review copies preserve both images and allow safe anchor normalization");
  await load(localImageEdit, []);
  const pictureConflict = await importDraft(revisedPicture, picBase);
  const conflictingImageMarkdown = await md();
  await load(conflictingImageMarkdown, []);
  const repeatedPictureConflict = await importDraft(revisedPicture, picBase);
  ok(pictureConflict?.conflicts === 1 && /data-rw-import-id="picture-content:/.test(conflictingImageMarkdown) &&
    conflictingImageMarkdown.includes("Local inline caption.") && conflictingImageMarkdown.split("![Image]").length === 2 &&
    conflictingImageMarkdown.includes(locallyReplacedImage) && conflictingImageMarkdown.includes(revisedImage) &&
    repeatedPictureConflict?.changed === false && await md() === conflictingImageMarkdown,
    "concurrent picture replacements keep the local image and record the Word file once across reopen");
  const twoWordPictures = picWord.replace("After the picture.", wordImage("d") + "\n\nAfter the picture.");
  const distinctPictures = await merge(localCaption, picBase, twoWordPictures);
  ok(distinctPictures.markdown.split(image).length === 3 && distinctPictures.markdown.includes("My local caption."),
    "intentional repeated picture occurrences in Word are kept");
  const compatibleBase = picBase + "\nEnding.\n";
  const unanchoredPictures = twoWordPictures + "\nEnding.\n";
  const anchoredPictures = unanchoredPictures.replace(wordImage("c"), wordImage("e", "c"))
    .replace(wordImage("d"), wordImage("f", "d"));
  const acceptedPictures = await merge(compatibleBase, compatibleBase, unanchoredPictures);
  const compatibleWordImport = await merge(acceptedPictures.markdown, compatibleBase,
    anchoredPictures.replace("Ending.", "Word edited the ending."));
  ok(compatibleWordImport.markdown.split(image).length === 3 && compatibleWordImport.markdown.includes("Word edited the ending.") &&
    compatibleWordImport.markdown.includes(pictureIdentity("e", "c")) && compatibleWordImport.markdown.includes(pictureIdentity("f", "d")),
    "Word adding anchors preserves the two original picture occurrences and learns their anchors");
  const relabelledPictures = anchoredPictures.replace(wordImage("e", "c"), wordImage("e", "a"))
    .replace(wordImage("f", "d"), wordImage("f", "b"));
  const relabelledReimport = await merge(compatibleWordImport.markdown, compatibleBase,
    relabelledPictures.replace("Ending.", "Word edited the ending."));
  ok(relabelledReimport.markdown === compatibleWordImport.markdown && !relabelledReimport.stats.changed,
    "stable anchors recognize both occurrences after their drawing IDs change");
  const removedAnchors = await merge(compatibleWordImport.markdown, compatibleBase,
    unanchoredPictures.replace("Ending.", "Word edited the ending."));
  ok(removedAnchors.markdown === compatibleWordImport.markdown && !removedAnchors.stats.changed,
    "the original drawing IDs still match after importing a copy without anchors");
  const reusedDrawingId = await merge(compatibleWordImport.markdown, compatibleBase,
    anchoredPictures.replace(wordImage("e", "c"), wordImage("1", "c")).replace("Ending.", "Word edited the ending."));
  ok(reusedDrawingId.markdown.split(image).length === 4 && reusedDrawingId.markdown.includes(pictureIdentity("1", "c")),
    "different anchors keep separate picture occurrences when a drawing ID is reused");
  const adjacentWordEdit = unanchoredPictures.replace("Before the picture.", "Word edited the preceding text.");
  const adjacentWithAnchors = adjacentWordEdit.replace(wordImage("c"), wordImage("e", "c")).replace(wordImage("d"), wordImage("f", "d"));
  const adjacentOnce = await merge(acceptedPictures.markdown, compatibleBase, adjacentWithAnchors);
  const adjacentAgain = await merge(adjacentOnce.markdown, compatibleBase, adjacentWordEdit);
  ok(adjacentOnce.markdown.includes("Word edited the preceding text.") && adjacentOnce.stats.conflicts === 0 &&
    adjacentAgain.markdown === adjacentOnce.markdown && !adjacentAgain.stats.changed && adjacentAgain.stats.conflicts === 0,
    "an already applied edit beside the pictures does not become a conflict when importing without anchors");
  const firstAdjacentEdit = await merge(compatibleBase, compatibleBase, adjacentWordEdit);
  for (const caption of [" Inline local description.", "\n\nSeparate local caption."]) {
    const captioned = firstAdjacentEdit.markdown.replace(/^(!\[Image\]\([^\n]+\))$/m, "$1" + caption);
    const withCaption = await merge(captioned, compatibleBase, adjacentWithAnchors);
    ok(withCaption.markdown.split(image).length === 3 && withCaption.markdown.includes(caption.trim()) &&
      withCaption.markdown.includes("Word edited the preceding text.") && withCaption.stats.conflicts === 0,
      "an already applied Word edit is compatible with " + caption.trim());
  }
  const moveBase = "# Moved image\n\nFirst.\n\nSecond.\n\nThird.\n";
  const gallery = (order) => moveBase.replace("Third.", Array.from(order, (seed) => wordImage(seed)).join("\n\n") + "\n\nThird.");
  const pictureOrder = (markdown) => (markdown.match(/esi-word-picture-[a-f0-9]{64}/g) || []).map((id) => id.slice(-1)).join("");
  const acceptedGallery = await merge(moveBase, moveBase, gallery("abc"));
  const reorderedGallery = await merge(acceptedGallery.markdown, moveBase, gallery("bac"));
  const repeatedGallery = await merge(reorderedGallery.markdown, moveBase, gallery("bac"));
  ok(pictureOrder(reorderedGallery.markdown) === "bac" && reorderedGallery.stats.changed && reorderedGallery.stats.conflicts === 0 &&
    repeatedGallery.markdown === reorderedGallery.markdown && !repeatedGallery.stats.changed,
    "a Word-only reordering in one gap applies once");
  const acceptedPair = await merge(moveBase, moveBase, gallery("ab"));
  const reorderedWithNew = await merge(acceptedPair.markdown, moveBase, gallery("bca"));
  const sameReorderedNew = await merge(reorderedWithNew.markdown, moveBase, gallery("bca"));
  ok(pictureOrder(reorderedWithNew.markdown) === "bca" && reorderedWithNew.stats.conflicts === 0 &&
    sameReorderedNew.markdown === reorderedWithNew.markdown && !sameReorderedNew.stats.changed,
    "a new picture shares the reordered Word sequence with previously imported pictures");
  const imageLines = acceptedGallery.markdown.match(/^!\[Image\]\([^\n]+\)$/gm);
  const localReorder = acceptedGallery.markdown.replace(imageLines.join("\n\n"), [imageLines[0], imageLines[2], imageLines[1]].join("\n\n"));
  const retainedGallery = await merge(localReorder, moveBase, gallery("abc"));
  const orderConflict = await merge(localReorder, moveBase, gallery("bac"));
  ok(pictureOrder(retainedGallery.markdown) === "acb" && !retainedGallery.stats.changed &&
    pictureOrder(orderConflict.markdown) === "acb" && orderConflict.stats.conflicts === 1 && orderConflict.notes[0]?.node === -1,
    "a local-only reordering is kept and a different reorder on both sides reports a conflict");
  const firstPosition = moveBase.replace("Second.", wordImage("a") + "\n\nSecond.");
  const wordMovedPicture = moveBase.replace("Third.", wordImage("a") + "\n\nThird.");
  const acceptedPosition = await merge(moveBase, moveBase, firstPosition);
  const importedMove = await merge(acceptedPosition.markdown, moveBase, wordMovedPicture);
  ok(importedMove.markdown.split(image).length === 2 && at(importedMove.markdown, "Second.") < at(importedMove.markdown, image) &&
    at(importedMove.markdown, image) < at(importedMove.markdown, "Third.") && importedMove.stats.changed && importedMove.stats.conflicts === 0,
    "a change of position in Word moves one already-imported picture");
  const repeatedMove = await merge(importedMove.markdown, moveBase, wordMovedPicture);
  const movedBack = await merge(repeatedMove.markdown, moveBase, firstPosition);
  ok(repeatedMove.markdown === importedMove.markdown && !repeatedMove.stats.changed &&
    movedBack.markdown === acceptedPosition.markdown && movedBack.stats.changed && movedBack.stats.conflicts === 0,
    "repeat imports are stable and a later Word move back to the original location applies");
  const acceptedImageLine = acceptedPosition.markdown.match(/^!\[Image\]\([^\n]+\)$/m)[0];
  for (const caption of [" Inline caption.", "\n\nIndependent caption."]) {
    const captioned = acceptedPosition.markdown.replace(acceptedImageLine, acceptedImageLine + caption);
    const captionedMove = await merge(captioned, moveBase, wordMovedPicture);
    ok(captionedMove.markdown.split(image).length === 2 && captionedMove.markdown.includes(caption.trim()) &&
      at(captionedMove.markdown, "Second.") < at(captionedMove.markdown, image) && captionedMove.stats.conflicts === 0 &&
      (caption.startsWith("\n") || at(captionedMove.markdown, image) < at(captionedMove.markdown, caption.trim())),
      "a Word-only move preserves " + caption.trim());
  }
  const changedFirst = firstPosition.replace("First.", "First revised in Word.");
  const acceptedFirstEdit = await merge(moveBase, moveBase, changedFirst);
  const movingAfterEdit = await merge(acceptedFirstEdit.markdown, moveBase, wordMovedPicture.replace("First.", "First revised in Word."));
  ok(movingAfterEdit.markdown.split(image).length === 2 && movingAfterEdit.markdown.includes("First revised in Word.") &&
    at(movingAfterEdit.markdown, "Second.") < at(movingAfterEdit.markdown, image) && movingAfterEdit.stats.conflicts === 0,
    "a Word-only move leaves the already accepted adjacent text intact without a conflict");
  const editedDestination = firstPosition.replace("Third.", "Third revised in Word.");
  const acceptedDestination = await merge(moveBase, moveBase, editedDestination);
  const moveToEditedDestination = wordMovedPicture.replace("Third.", "Third revised in Word.");
  const movedBesideAcceptedText = await merge(acceptedDestination.markdown, moveBase, moveToEditedDestination);
  const repeatedDestination = await merge(movedBesideAcceptedText.markdown, moveBase, moveToEditedDestination);
  ok(movedBesideAcceptedText.markdown.split(image).length === 2 &&
    at(movedBesideAcceptedText.markdown, "Second.") < at(movedBesideAcceptedText.markdown, image) &&
    at(movedBesideAcceptedText.markdown, image) < at(movedBesideAcceptedText.markdown, "Third revised in Word.") &&
    movedBesideAcceptedText.stats.conflicts === 0 && !repeatedDestination.stats.changed,
    "a move can land before already accepted Word text and repeat without a conflict");
  const movedWithNewText = await merge(acceptedPosition.markdown, moveBase, moveToEditedDestination);
  ok(movedWithNewText.markdown.split(image).length === 2 &&
    at(movedWithNewText.markdown, "Second.") < at(movedWithNewText.markdown, image) &&
    at(movedWithNewText.markdown, image) < at(movedWithNewText.markdown, "Third revised in Word.") &&
    movedWithNewText.stats.changed && movedWithNewText.stats.conflicts === 0,
    "a move and a Word-only edit at the destination both apply");
  const locallyEditedSource = acceptedPosition.markdown.replace("First.", "First revised in ESI.");
  const movedAfterLocalEdit = await merge(locallyEditedSource, moveBase, wordMovedPicture);
  ok(movedAfterLocalEdit.markdown.split(image).length === 2 && movedAfterLocalEdit.markdown.includes("First revised in ESI.") &&
    at(movedAfterLocalEdit.markdown, "Second.") < at(movedAfterLocalEdit.markdown, image) && movedAfterLocalEdit.stats.conflicts === 0,
    "a local text edit beside the image does not prevent the Word-only move");
  const movedAcrossLocalEdit = locallyEditedSource.replace(acceptedImageLine + "\n\n", "")
    .replace("First revised in ESI.", acceptedImageLine + "\n\nFirst revised in ESI.");
  const differentLocalPosition = await merge(movedAcrossLocalEdit, moveBase, wordMovedPicture);
  ok(differentLocalPosition.markdown.split(image).length === 2 &&
    at(differentLocalPosition.markdown, image) < at(differentLocalPosition.markdown, "First revised in ESI.") &&
    differentLocalPosition.stats.conflicts === 1, "an actual local move across edited text still conflicts with a different Word move");
  const twoPositions = firstPosition.replace("Third.", wordImage("b") + "\n\nThird.");
  const bothAccepted = await merge(moveBase, moveBase, twoPositions);
  const beforeOtherPicture = wordMovedPicture.replace("Third.", wordImage("b") + "\n\nThird.");
  const insertedBefore = await merge(bothAccepted.markdown, moveBase, beforeOtherPicture);
  ok(insertedBefore.markdown.split(image).length === 3 &&
    at(insertedBefore.markdown, "Second.") < at(insertedBefore.markdown, pictureIdentity("a")) &&
    at(insertedBefore.markdown, pictureIdentity("a")) < at(insertedBefore.markdown, pictureIdentity("b")) &&
    insertedBefore.stats.conflicts === 0, "the incoming picture keeps its Word order before a matched picture");
  const beforeOtherWithEdit = beforeOtherPicture.replace("Third.", "Third changed during the move.");
  const acrossEdit = await merge(bothAccepted.markdown, moveBase, beforeOtherWithEdit);
  const acrossEditAgain = await merge(acrossEdit.markdown, moveBase, beforeOtherWithEdit);
  ok(acrossEdit.markdown.split(image).length === 3 &&
    at(acrossEdit.markdown, "Second.") < at(acrossEdit.markdown, pictureIdentity("a")) &&
    at(acrossEdit.markdown, pictureIdentity("a")) < at(acrossEdit.markdown, pictureIdentity("b")) &&
    at(acrossEdit.markdown, pictureIdentity("b")) < at(acrossEdit.markdown, "Third changed during the move.") &&
    acrossEdit.stats.conflicts === 0 && acrossEditAgain.markdown === acrossEdit.markdown && !acrossEditAgain.stats.changed,
    "a matched picture anchors the moved picture when Word also edits the next paragraph");
  const deletionBase = moveBase + "\nFourth.\n";
  const beforeDeletion = firstPosition.replace("Third.", "Fourth.");
  const acceptedDeletion = await merge(deletionBase, deletionBase, beforeDeletion);
  const moveIntoDeletion = wordMovedPicture.replace("Third.", "Fourth.");
  const atDeletedParagraph = await merge(acceptedDeletion.markdown, deletionBase, moveIntoDeletion);
  ok(atDeletedParagraph.markdown.split(image).length === 2 && !atDeletedParagraph.markdown.includes("Third.") &&
    at(atDeletedParagraph.markdown, "Second.") < at(atDeletedParagraph.markdown, image) &&
    at(atDeletedParagraph.markdown, image) < at(atDeletedParagraph.markdown, "Fourth.") && atDeletedParagraph.stats.conflicts === 0,
    "a picture can move into a gap left by a deletion already accepted from Word");
  const acceptedLongPosition = await merge(deletionBase, deletionBase, firstPosition + "\nFourth.\n");
  const localRevisedTarget = acceptedLongPosition.markdown.replace("Third.", "Third revised in ESI.");
  const beforeRevisedTarget = wordMovedPicture + "\nFourth.\n";
  const placedBeforeRevision = await merge(localRevisedTarget, deletionBase, beforeRevisedTarget);
  const repeatedBeforeRevision = await merge(placedBeforeRevision.markdown, deletionBase, beforeRevisedTarget);
  ok(placedBeforeRevision.markdown.split(image).length === 2 &&
    at(placedBeforeRevision.markdown, "Second.") < at(placedBeforeRevision.markdown, image) &&
    at(placedBeforeRevision.markdown, image) < at(placedBeforeRevision.markdown, "Third revised in ESI.") &&
    placedBeforeRevision.stats.conflicts === 0 && !repeatedBeforeRevision.stats.changed,
    "a moved picture remains before the intended paragraph even when ESI revised that paragraph");
  const afterRevisedTarget = deletionBase.replace("Fourth.", wordImage("a") + "\n\nFourth.");
  const placedAfterRevision = await merge(localRevisedTarget, deletionBase, afterRevisedTarget);
  ok(placedAfterRevision.markdown.split(image).length === 2 &&
    at(placedAfterRevision.markdown, "Third revised in ESI.") < at(placedAfterRevision.markdown, image) &&
    at(placedAfterRevision.markdown, image) < at(placedAfterRevision.markdown, "Fourth.") && placedAfterRevision.stats.conflicts === 0,
    "a move to the other side of the same ESI revision respects the Word position");
  const joinedBase = deletionBase + "\nFifth.\n";
  const beforeJoining = await merge(joinedBase, joinedBase, firstPosition + "\nFourth.\n\nFifth.\n");
  const joinedTarget = beforeJoining.markdown.replace("Third.\n\nFourth.", "Joined third and fourth in ESI.");
  const atJoinedBoundary = await merge(joinedTarget, joinedBase, beforeRevisedTarget + "\nFifth.\n");
  ok(atJoinedBoundary.markdown.split(image).length === 2 &&
    at(atJoinedBoundary.markdown, "Second.") < at(atJoinedBoundary.markdown, image) &&
    at(atJoinedBoundary.markdown, image) < at(atJoinedBoundary.markdown, "Joined third and fourth in ESI.") &&
    atJoinedBoundary.stats.conflicts === 0, "the target boundary also anchors a move before two locally joined paragraphs");
  const alongsideText = wordMovedPicture.replace("Third.", "Word inserted text.\n\nThird.");
  const acceptedNewText = await merge(moveBase, moveBase, firstPosition.replace("Third.", "Word inserted text.\n\nThird."));
  const atNewText = await merge(acceptedNewText.markdown, moveBase, alongsideText);
  const atNewTextAgain = await merge(atNewText.markdown, moveBase, alongsideText);
  ok(atNewText.markdown.split(image).length === 2 && atNewText.markdown.split("Word inserted text.").length === 2 &&
    at(atNewText.markdown, image) < at(atNewText.markdown, "Word inserted text.") && !atNewTextAgain.stats.changed,
    "moving beside previously inserted Word text uses it as an anchor without duplicating it");
  const acceptedWithSourceText = await merge(moveBase, moveBase, firstPosition.replace("Second.", "Word inserted text.\n\nSecond."));
  const movedAwayFromText = await merge(acceptedWithSourceText.markdown, moveBase,
    wordMovedPicture.replace("Second.", "Word inserted text.\n\nSecond."));
  ok(movedAwayFromText.markdown.split(image).length === 2 && movedAwayFromText.markdown.split("Word inserted text.").length === 2 &&
    at(movedAwayFromText.markdown, "Second.") < at(movedAwayFromText.markdown, image) && movedAwayFromText.stats.conflicts === 0,
    "moving away from previously inserted Word text leaves it once in its original spot");
  const localMove = acceptedPosition.markdown.replace(acceptedImageLine + "\n\n", "").trimEnd() + "\n\n" + acceptedImageLine + "\n";
  const untouchedWordMove = await merge(localMove, moveBase, firstPosition);
  ok(untouchedWordMove.markdown === localMove && !untouchedWordMove.stats.changed && untouchedWordMove.stats.conflicts === 0,
    "reimporting Word at its previous position preserves a local picture move");
  const conflictingMove = await merge(localMove, moveBase, wordMovedPicture);
  ok(conflictingMove.markdown.split(image).length === 2 && at(conflictingMove.markdown, "Third.") < at(conflictingMove.markdown, image) &&
    conflictingMove.stats.conflicts === 1 && conflictingMove.notes[0]?.node === -1,
    "different moves in Word and ESI preserve the local picture and report a conflict");
  const reexportBase = "# Existing picture\n\nA.\n\n" + wordImage("a") + "\n\nB.\n\nC.\n\nD.\n";
  const reexportLocal = reexportBase.replace(wordImage("a") + "\n\n", "").replace("C.", wordImage("a") + "\n\nC.");
  const reexportWord = reexportBase.replace(wordImage("a") + "\n\n", "").replace("D.", wordImage("a") + "\n\nD.");
  const firstMoveConflict = await merge(reexportLocal, reexportBase, reexportWord);
  const repeatMoveConflict = await merge(firstMoveConflict.markdown, reexportBase, reexportWord);
  ok(firstMoveConflict.stats.conflicts === 1 && firstMoveConflict.markdown.split(image).length === 2 &&
    at(firstMoveConflict.markdown, "B.") < at(firstMoveConflict.markdown, image) && at(firstMoveConflict.markdown, image) < at(firstMoveConflict.markdown, "C.") &&
    !repeatMoveConflict.stats.changed && repeatMoveConflict.markdown === firstMoveConflict.markdown,
    "the first import of an exported picture detects different moves from the export and records the conflict once");
  const withReexportCaption = reexportBase.replace(wordImage("a"), wordImage("a") + " Local inline caption.");
  const wordOnlyReexportMove = await merge(withReexportCaption, reexportBase, reexportWord);
  const repeatedReexportMove = await merge(wordOnlyReexportMove.markdown, reexportBase, reexportWord);
  ok(wordOnlyReexportMove.markdown.split(image).length === 2 && wordOnlyReexportMove.markdown.includes("Local inline caption.") &&
    at(wordOnlyReexportMove.markdown, "C.") < at(wordOnlyReexportMove.markdown, image) &&
    !wordOnlyReexportMove.stats.conflicts && !repeatedReexportMove.stats.changed,
    "a Word-only move of an exported picture carries the local inline caption");
  await load(localMove, []);
  await page.evaluate((word, base) => rw.handle({ type: "importWord", markdown: word, base, exportId: "0".repeat(32) }),
    wordImage("a") + "\n\n" + moveBase, moveBase);
  const moveAtStart = await md();
  ok(moveAtStart.includes("Word 移动了图片") && at(moveAtStart, "Word 移动了图片") < at(moveAtStart, "# Moved image") &&
    moveAtStart.split(image).length === 2 && at(moveAtStart, "Third.") < at(moveAtStart, image),
    "a contested move to the start reports a visible conflict while keeping the one local picture");
  await load(compatibleWordImport.markdown, []);
  const exportedIdentities = await page.evaluate(() => rw.test.exportModel().blocks.filter((block) => block.t === "fig").map((block) => block.imageTitle));
  ok(exportedIdentities.join(",") === ["esi-word-picture-" + "e".repeat(64) + "-drawing-" + "c".repeat(64),
    "esi-word-picture-" + "f".repeat(64) + "-drawing-" + "d".repeat(64)].join(","),
    "Word re-export retains the anchor and drawing identities together");
  const editedNeighbor = picWord.replace("Before the picture.", "Edited before the picture.");
  const withNeighborEdit = await merge(editedNeighbor, picBase, picWord);
  ok(withNeighborEdit.markdown.split(image).length === 2 && withNeighborEdit.markdown.includes("Edited before the picture."),
    "reimport does not duplicate an image after an adjacent original paragraph was edited");
  const middleBase = "# Image import\n\nBefore.\n\nMiddle.\n\nAfter.\n";
  const beforeMiddle = middleBase.replace("Middle.", wordImage("a") + "\n\nMiddle.");
  const afterMiddle = middleBase.replace("Middle.", "Edited middle.\n\n" + wordImage("e"));
  const separateGaps = await merge(afterMiddle, middleBase, beforeMiddle);
  const firstImage = separateGaps.markdown.indexOf(image), lastImage = separateGaps.markdown.lastIndexOf(image);
  const middle = separateGaps.markdown.indexOf("Edited middle.");
  ok(firstImage >= 0 && firstImage < middle && middle < lastImage,
    "the same picture intentionally inserted before and after an edited paragraph is kept in both locations");
  for (const word of [beforeMiddle, middleBase.replace("Middle.", "Middle.\n\n" + wordImage("a"))]) {
    const deletedNeighbor = word.replace("Middle.\n\n", "");
    const repeated = await merge(deletedNeighbor, middleBase, word);
    ok(repeated.markdown.split(image).length === 2 && !repeated.markdown.includes("Middle.") &&
      !repeated.stats.changed && repeated.stats.fromWord === 0 && repeated.stats.conflicts === 0,
      "reimport recognizes a picture even after the local paragraph beside it is deleted");
  }
  const replacedMiddle = middleBase.replace("Middle.", wordImage("a"));
  const movedReplacement = middleBase.replace("Before.\n\nMiddle.", wordImage("a") + "\n\nBefore.");
  const repeatedMoved = await merge(movedReplacement, middleBase, replacedMiddle);
  ok(repeatedMoved.markdown.split(image).length === 2 &&
    repeatedMoved.markdown.indexOf(image) < repeatedMoved.markdown.indexOf("Before.") &&
    !repeatedMoved.stats.changed && repeatedMoved.stats.conflicts === 0,
    "reimporting a Word picture replacement keeps one picture at its locally moved position");
  const acceptedReplacement = await merge(middleBase, middleBase, replacedMiddle);
  const captionedReplacement = acceptedReplacement.markdown.replace("\n\nAfter.", " Inline note.\n\nAfter.");
  const repeatedCaptioned = await merge(captionedReplacement, middleBase, replacedMiddle);
  ok(repeatedCaptioned.markdown.split(image).length === 2 && repeatedCaptioned.markdown.includes("Inline note.") &&
    !repeatedCaptioned.stats.changed && repeatedCaptioned.stats.conflicts === 0,
    "reimporting a Word picture replacement keeps its local inline caption without a conflict");
  const deletedInWord = await merge(middleBase, middleBase, middleBase.replace("Middle.\n\n", ""));
  ok(!deletedInWord.markdown.includes("Middle.") && deletedInWord.stats.changed && deletedInWord.stats.fromWord === 1,
    "a real Word deletion is still applied and reported");
  const twoParagraphBase = middleBase.replace("After.", "Adjacent.\n\nAfter.");
  const firstWordVersion = twoParagraphBase.replace("Middle.", wordImage("a"));
  const firstPictureImport = await merge(twoParagraphBase, twoParagraphBase, firstWordVersion);
  const laterPictureImport = firstWordVersion.replace("Adjacent.\n\n", "");
  const adjacentDeleted = await merge(firstPictureImport.markdown, twoParagraphBase, laterPictureImport);
  ok(adjacentDeleted.markdown.split(image).length === 2 && !adjacentDeleted.markdown.includes("Adjacent.") &&
    adjacentDeleted.stats.changed && adjacentDeleted.stats.fromWord === 1 && adjacentDeleted.stats.conflicts === 0,
    "a repeated picture does not swallow a later deletion of the untouched paragraph beside it");
  const adjacentEdited = await merge(firstPictureImport.markdown.replace("Adjacent.", "Locally edited adjacent text."),
    twoParagraphBase, laterPictureImport);
  ok(adjacentEdited.markdown.split(image).length === 2 && adjacentEdited.markdown.includes("Locally edited adjacent text.") &&
    adjacentEdited.stats.conflicts === 1 && adjacentEdited.notes.length === 1,
    "a Word deletion beside a repeated picture records a conflict for a locally edited paragraph");
  const joinedAdjacentEdit = firstPictureImport.markdown.replace("\n\nAdjacent.", " Locally edited adjacent text.");
  const joinedConflict = await merge(joinedAdjacentEdit, twoParagraphBase, laterPictureImport);
  ok(joinedConflict.markdown.split(image).length === 2 && joinedConflict.markdown.includes(" Locally edited adjacent text.") &&
    joinedConflict.stats.conflicts === 1 && joinedConflict.notes[0]?.node === -1,
    "deleting an original paragraph in Word also reports ESI edits joined to the picture paragraph");
  const joinedReimport = await merge(joinedAdjacentEdit, twoParagraphBase, firstWordVersion);
  ok(joinedReimport.markdown === joinedAdjacentEdit && !joinedReimport.stats.changed && joinedReimport.stats.conflicts === 0,
    "a Word version retaining the original adjacent paragraph leaves the joined ESI edit alone");
  const withNewCaption = firstPictureImport.markdown.replace("Adjacent.", "Local added caption.\n\nAdjacent.");
  const captionReimport = await merge(withNewCaption, twoParagraphBase, firstWordVersion);
  ok(captionReimport.markdown.includes("Local added caption.") && !captionReimport.stats.changed && captionReimport.stats.conflicts === 0,
    "reimporting an unchanged Word replacement does not treat a newly added caption as a deletion");
  const captionWithDeletion = await merge(withNewCaption, twoParagraphBase, laterPictureImport);
  ok(captionWithDeletion.markdown.includes("Local added caption.") && !captionWithDeletion.markdown.includes("Adjacent.") &&
    captionWithDeletion.stats.changed && captionWithDeletion.stats.conflicts === 0,
    "a new Word deletion removes only the original paragraph, preserving a local added caption without a conflict");
  const repeatedAfterDeletion = await merge(captionWithDeletion.markdown, twoParagraphBase, laterPictureImport);
  ok(repeatedAfterDeletion.markdown.includes("Local added caption.") && !repeatedAfterDeletion.stats.changed &&
    repeatedAfterDeletion.stats.conflicts === 0, "a previously imported adjacent deletion does not flag the caption on the next import");
  const editedWithCaption = await merge(withNewCaption.replace("Adjacent.", "Locally edited adjacent text."),
    twoParagraphBase, laterPictureImport);
  ok(editedWithCaption.markdown.includes("Local added caption.") && editedWithCaption.markdown.includes("Locally edited adjacent text.") &&
    editedWithCaption.stats.conflicts === 1 && editedWithCaption.notes[0]?.node === -1,
    "an ambiguous deletion conflict is a regional note instead of being incorrectly attached to the caption");

  const overlay = block("a", "ChemDraw").replace(" kind=", " over=" + ID.b + " kind=");
  const editedWithOverlay = firstPictureImport.markdown.replace("Adjacent.",
    "Locally edited adjacent text.\n\n" + block("b", "Mnova") + "**Figure 1.** Local spectrum\n\n" + overlay.trimEnd());
  await load(editedWithOverlay, [obj("a", "ChemDraw"), obj("b", "Mnova")]);
  await page.evaluate((word, base) => rw.handle({ type: "importWord", markdown: word, base, exportId: "0".repeat(32) }),
    laterPictureImport, twoParagraphBase);
  const importedWithOverlay = await md();
  const spectrumAt = at(importedWithOverlay, "id=" + ID.b);
  const captionAt = at(importedWithOverlay, "Local spectrum");
  const overlayAt = at(importedWithOverlay, "id=" + ID.a);
  const conflictAt = at(importedWithOverlay, "Word 删除了这张图片附近的原文");
  ok(spectrumAt >= 0 && spectrumAt < captionAt && captionAt < overlayAt &&
    overlayAt < conflictAt && conflictAt < at(importedWithOverlay, "After."),
    "a regional deletion conflict appears after the spectrum, its caption, and its overlay");

  const deletedHere = middleBase.replace("Middle.\n\n", "");
  const firstConflict = await merge(deletedHere, middleBase, replacedMiddle);
  const conflictedCaption = firstConflict.markdown.replace("After.", "Caption added after the conflict.\n\nAfter.");
  const repeatedConflict = await merge(conflictedCaption, middleBase, replacedMiddle);
  ok(firstConflict.stats.conflicts === 1 && repeatedConflict.markdown.includes("Caption added after the conflict.") &&
    !repeatedConflict.stats.changed && repeatedConflict.stats.conflicts === 0,
    "a picture first accepted during a deletion conflict also remembers its replacement");

  const exportA = "1".repeat(32), exportB = "2".repeat(32);
  const baseA = middleBase.replace("After.", "Anchor one.\n\nAnchor two.\n\nTarget B.\n\nAfter.");
  const wordA = baseA.replace("Middle.", wordImage("a"));
  const fromA = await merge(baseA, baseA, wordA, exportA);
  const baseB = fromA.markdown.replace("Anchor one.", "Caption from ESI.\n\nAnchor one.");
  const wordB = baseB.replace(/^!\[Image\]\([^\n]+\)\n\n/m, "").replace("Target B.", wordImage("a"));
  const fromB = await merge(baseB, baseB, wordB, exportB);
  ok(fromB.markdown.includes("-base-" + exportA + "-") && fromB.markdown.includes("-base-" + exportB + "-"),
    "moving a picture through a new export preserves both exports' replacement histories");
  const reimportA = await merge(fromB.markdown, baseA, wordA, exportA);
  ok(reimportA.markdown.includes("Caption from ESI.") && reimportA.markdown.split(image).length === 2 &&
    reimportA.stats.conflicts === 0 && !reimportA.stats.changed, "reimporting the earlier Word export keeps the local caption and one image");
  await load(captionWithDeletion.markdown, []);
  const sourcePictures = await page.evaluate(() => rw.test.exportModel().blocks.filter((block) => block.t === "fig"));
  ok(sourcePictures.length === 1 && sourcePictures[0].imageTitle === "esi-word-picture-" + "a".repeat(64),
    "Word re-export carries the picture identity without editor-side deletion history");
  const slotSuffix = "-site-" + "4".repeat(64) + "-slot-" + "5".repeat(64);
  const anotherWord = "esi-word-footnote-" + "c".repeat(64) + "-1" + slotSuffix;
  const anEndnote = "esi-word-endnote-" + "e".repeat(64) + "-1" + slotSuffix;
  await load("# Imported notes\n\nFirst[^" + wordFootnote + "], second[^" + anotherWord + "], and endnote[^" + anEndnote + "].\n\n" +
    "[^" + wordFootnote + "]: First note.\n\n[^" + anotherWord + "]: Second note.\n\n    \\- control sample\n\n[^" + anEndnote + "]: Endnote.\n", []);
  const notesView = await page.evaluate((label) => ({
    references: [...document.querySelectorAll('sup[data-type="footnote_reference"]')].map((n) => n.textContent),
    definitions: [...document.querySelectorAll('dl[data-type="footnote_definition"] > dt')].map((n) => n.textContent),
    reexport: rw.test.exportModel().footnotes[label],
  }), anotherWord);
  ok(notesView.references.join(",") === "W1,W2,WE1" && notesView.definitions.join(",") === "W1,W2,WE1",
    "Word footnotes and endnotes with reference locators keep short numbers in the reference and definition");
  ok(notesView.reexport.map((run) => run.paragraphBreak ? "\n\n" : run.text).join("") === "Second note.\n\n- control sample" &&
    !notesView.reexport.some((run) => run.br), "a Word note paragraph beginning with a literal hyphen is exported as its own paragraph");
  const translatedNotes = await page.evaluate(() => {
    const tips = () => [...document.querySelectorAll('sup[data-type="footnote_reference"], dl[data-type="footnote_definition"]')];
    const view = rw.test.view();
    const before = tips().map((node) => node.title);
    rw.handle({ type: "lang", lang: "en" });
    const after = tips();
    return rw.test.view() === view && after.length === 6 && after.every((node, i) => {
      const endnote = node.dataset.label.startsWith("esi-word-endnote-");
      return node.title !== before[i] && node.title === rw.T(endnote ? "in_endnote" : "in_footnote");
    });
  });
  ok(translatedNotes, "existing note references and definitions update their tooltips in place");

  await load("Original local paragraph.\n", []);
  await page.evaluate(() => {
    rw.test.typeAtEnd(" Keep this draft edit.");
    rw.test.findbar.open(false);
  });
  const undoFromFind = () => page.evaluate(() => document.querySelector(".rw-find-bar button")
    .dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true })));
  const prepareDesktopImport = async (requestId) => {
    await page.evaluate((requestId) => {
      const before = rw.getMarkdown();
      rw.handle({ type: "importWord", requestId, gen: rw.exportView().gen, checkPictureFiles: true,
        base: before, markdown: "Word changed this paragraph.\n" });
    }, requestId);
    await page.waitForFunction((id) => rw.outbox.some((msg) => msg.type === "wordImportReady" && msg.requestId === id), {}, requestId);
    return page.evaluate((id) => ({
      ready: rw.wordImportReady(id), editable: rw.test.view().editable,
      reply: rw.outbox.find((msg) => msg.type === "wordImportReady" && msg.requestId === id),
    }), requestId);
  };
  const prepareCancelled = await prepareDesktopImport("cancelled");
  ok(prepareCancelled.ready && !prepareCancelled.editable && prepareCancelled.reply.ok &&
    prepareCancelled.reply.markdown.includes("Word changed this paragraph.") && (await md()).includes("Original local paragraph."),
  "the desktop import prepares a merged draft while leaving the locked editor unchanged");
  await undoFromFind();
  ok((await md()).includes("Keep this draft edit.") && await page.evaluate(() => rw.wordImportReady("cancelled")),
    "Find bar Undo cannot change a draft while the desktop is publishing its Word import");
  await page.evaluate(() => rw.handle({ type: "completeWordImport", requestId: "cancelled", commit: false }));
  ok((await md()).includes("Original local paragraph.") && await page.evaluate(() => rw.test.view().editable && !rw.wordImportReady("cancelled")),
    "cancelling an uncommitted Word import unlocks the original draft");
  await undoFromFind();
  ok(!(await md()).includes("Keep this draft edit."), "the same Find bar Undo works after Word import unlocks the draft");
  const prepareCommitted = await prepareDesktopImport("committed");
  await page.evaluate(() => rw.handle({ type: "completeWordImport", requestId: "committed", commit: true }));
  ok(await md() === prepareCommitted.reply.markdown && await page.evaluate(() => rw.test.view().editable),
    "the committed Word import shows the same text the desktop approved for publication");

  const webpSource = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 4;
    canvas.height = 5;
    canvas.getContext("2d").fillRect(0, 0, 4, 5);
    const webp = canvas.toDataURL("image/webp").split(",")[1];
    rw.handle({ type: "convertWebp", requestId: "image-conversion", data: webp });
    return webp;
  });
  await page.waitForFunction(() => rw.outbox.some((msg) => msg.type === "webpConverted" && msg.requestId === "image-conversion"));
  const conversion = await page.evaluate(() => rw.outbox.find((msg) => msg.type === "webpConverted" && msg.requestId === "image-conversion"));
  const decoded = Buffer.from(conversion.data || "", "base64");
  ok(conversion.ok && decoded.subarray(1, 4).toString() === "PNG" && decoded.readUInt32BE(16) === 4 && decoded.readUInt32BE(20) === 5,
    "the editor decodes WebP to PNG at its original size for Word export");
  const webpBytes = Buffer.from(webpSource, "base64");
  const webpPath = "exported-picture.webp";
  fs.writeFileSync(path.join(DOC, webpPath), webpBytes);
  const webpBase = verifiedBase.replace(originalPicturePath, webpPath);
  await load(webpBase, []);
  await page.evaluate((markdown, base, path, png, source) => rw.handle({ type: "importWord", markdown, base, checkPictureFiles: true,
    exportId: "0".repeat(32), basePictureHashes: { [path]: png }, basePictureSourceHashes: { [path]: source } }),
    verifiedWord, webpBase, webpPath, hashPicture(decoded), hashPicture(webpBytes));
  await page.waitForFunction(() => rw.outbox.some((msg) => msg.type === "importDone"));
  const webpImport = await page.evaluate(() => rw.outbox.find((msg) => msg.type === "importDone"));
  ok(webpImport.ok && webpImport.changed && !webpImport.conflicts && (await md()).includes(wordPicturePath),
    "Word-only replacement of a converted WebP compares the local bytes to the original WebP");

  console.log("errors: " + JSON.stringify(errors));
  await browser.close();
  if (fails) process.exitCode = 1;
})().catch((e) => { console.log("HARNESS FAILED " + (e && e.stack || e)); process.exitCode = 1; });
