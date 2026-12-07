// ESI (Editor Supporting Information) - Mnova helper script (product version; from the verification lab, rounds 3-8).
//
// Called by ESI through Mnova's documented command line:
//   MestReNova.exe "<this file>" -sf <function>,"<argument>",...
// When Mnova is already running, the new process hands the command to the running instance.
// Every function reports one line in the state file (argument stateFile); ESI reads it.
//
// Rules learned in verification:
//  - Document.close() acts on the ACTIVE document: always make the target active first (round 4).
//  - Never close or destroy hidden documents ("Unknown Container", "ESI - rw-make ..."): that closes the visible
//    active document instead (round 4; again 2026-11-16 on Mnova 14). They disappear when Mnova exits.
//  - Imported data goes into the ESI work document, never into a figure being edited (round 3).
//  - Files that are only read or made by ESI go through standalone documents (new Document(...)):
//    they are never shown, and the user's own documents and the active document stay as they were (M2).

function rwAppend(stateFile, line)
{
    var f = new File(stateFile);
    if (f.open(File.Append)) {
        var ts = new TextStream(f);
        ts.writeln(line);
        f.close();
    }
}

function rwLastWorkspace(stateFile)
{
    var uuid = "";
    var f = new File(stateFile);
    if (!f.exists) return uuid;
    if (!f.open(File.ReadOnly)) return uuid;
    var ts = new TextStream(f);
    while (!ts.atEnd()) {
        var l = ts.readLine();
        if (l.indexOf("workspace=") == 0) uuid = l.substring(10);
    }
    f.close();
    return uuid;
}

function rwPageZoomSelector()
{
    var toolbar = mainWindow.getObject("zoomGroupToolbar"), action = mainWindow.getObject("zoomAction");
    if (!toolbar || String(action).indexOf("TZoomWidgetAction(") != 0) return null;
    var controls = toolbar.findChildren(/.*/);
    for (var i = 0; i < controls.length; i++) {
        var control = controls[i];
        if (String(control).indexOf("QComboBox(") == 0 && control.count >= 3 &&
            typeof control["activated(int)"] == "function") return control;
    }
    return null;
}

// The native Entire Page mode follows subsequent viewport changes. The ribbon creates its
// zoom toolbar lazily, so give just that group room to initialize while holding ribbon repaint.
function rwFitPage(doc, expiresAt)
{
    var control = rwPageZoomSelector(), ribbon, originalTab, switched = false, updates, hidden = [];
    try {
        if (!control) {
            ribbon = mainWindow.getObject("ribbonBar");
            var view = mainWindow.getObject("pageView"), group = mainWindow.getObject("grpZoom");
            if (!ribbon || !view || !group || typeof ribbon.setCurrentPageIndex != "function") return false;
            originalTab = ribbon.currentPageIndex;
            updates = ribbon.updatesEnabled;
            ribbon.updatesEnabled = false;
            if (!view.visible) {
                switched = true;
                ribbon.setCurrentPageIndex(1);
                if (!view.visible) return false;
            }
            var groups = view.findChildren(/.*/);
            for (var i = 0; i < groups.length; i++) {
                var item = groups[i];
                if (String(item).indexOf("Qtitan::RibbonGroup(") != 0 || item.objectName == "grpZoom" || !item.visible) continue;
                hidden.push(item);
                item.setVisible(false);
            }
            mainWindow.processEvents();
            Application.requestUiUpdate("");
            mainWindow.processEvents();
            control = rwPageZoomSelector();
        }
        var active = mainWindow.activeDocument;
        if (!control || !active || String(active.uuid) != String(doc.uuid) ||
            (expiresAt && new Date().getTime() >= expiresAt)) return false;
        // Mnova's page zoom selector puts Entire Page first, before Page Width and Entire Window.
        if (control.currentIndex != 0) {
            control.currentIndex = 0;
            control["activated(int)"](0);
        }
        return true;
    } finally {
        for (var j = 0; j < hidden.length; j++) {
            try { hidden[j].setVisible(true); } catch (e) { } // Mnova may have rebuilt the group during the refresh.
        }
        if (ribbon && updates !== undefined) {
            try {
                if (switched && ribbon.currentPageIndex == 1) ribbon.setCurrentPageIndex(originalTab);
            } finally { ribbon.updatesEnabled = updates; }
        }
    }
}

function rwFitActivePage(encodedName, stateFile, requestId, expiresAt)
{
    var marker = "fitPage:" + requestId, result = " unavailable";
    try {
        var active = mainWindow.activeDocument, name = decodeURIComponent(encodedName), deadline = Number(expiresAt);
        if (active && active.uuid && String(active.name) == name && new Date().getTime() < deadline &&
            rwFitPage(active, deadline)) result = " ok";
    } catch (e) { result = " unavailable " + e; }
    rwAppend(stateFile, marker + result);
}

function rwDockWindow(stateFile, requestId)
{
    var marker = "dockWindow:" + requestId;
    try {
        if (!mainWindow.activeDocument) {
            var work = mainWindow.newDocument();
            if (!work) throw "Could not create a work document";
            var active = mainWindow.activeDocument;
            if (!active || String(active.uuid) != String(work.uuid)) mainWindow.activeDocument = work;
        }
        rwAppend(stateFile, marker + " ok");
    } catch (e) {
        rwAppend(stateFile, marker + " error " + e);
    }
}

function rwDocList()
{
    var docs = mainWindow.documents();
    var s = [];
    for (var i = 0; i < docs.length; i++) s.push("'" + docs[i].name + "'");
    return s.join(", ");
}

function rwImport(dataPath, stateFile, mode)
{
    var t0 = new Date().getTime();
    try {
        var before = mainWindow.activeDocument;
        var beforeName = before ? before.name : "(none)";
        var ws = null, created = false;
        if (mode != "new") {
            var wanted = rwLastWorkspace(stateFile);
            if (wanted != "") {
                var docs = mainWindow.documents();
                for (var i = 0; i < docs.length; i++) {
                    if (docs[i].uuid == wanted) { ws = docs[i]; break; }
                }
            }
        }
        if (ws == null) { ws = mainWindow.newDocument(); created = true; }
        var pagesBefore = ws.pageCount();
        mainWindow.activeDocument = ws;
        var ok = serialization.importFile(dataPath, "", ws);
        var pagesAfter = ws.pageCount();
        rwAppend(stateFile, "workspace=" + ws.uuid);
        rwAppend(stateFile, "result ok=" + ok + " created=" + created + " target='" + ws.name + "' pages " + pagesBefore + "->" + pagesAfter +
                 " activeBefore='" + beforeName + "' activeNow='" + mainWindow.activeDocument.name + "' ms=" + (new Date().getTime() - t0) +
                 " docs=[" + rwDocList() + "] data=" + dataPath);
    } catch (e) {
        rwAppend(stateFile, "error " + e + " data=" + dataPath);
    }
}

function rwListDocs(stateFile)
{
    var docs = mainWindow.documents();
    var s = [];
    var hidden = 0;
    for (var i = 0; i < docs.length; i++) {
        s.push("'" + docs[i].name + "'" + (docs[i].isModified ? "*" : ""));
        if (docs[i].name.indexOf("Unknown Container") == 0) hidden++;
    }
    rwAppend(stateFile, "docs count=" + docs.length + " hiddenRenderDocs=" + hidden + " [" + s.join(", ") + "]");
}

// Ask Mnova itself to save an embedded figure document: the data goes to ESI (SaveObject) and
// Mnova's "modified" flag is cleared, so closing it afterwards does not ask anything.
function rwSaveDoc(name, stateFile, requestId)
{
    var result = "saveDoc:" + requestId;
    try {
        var docs = mainWindow.documents();
        var d = null;
        for (var i = 0; i < docs.length; i++) {
            if (String(docs[i].name) != name) continue;
            if (d != null) throw "More than one document is named '" + name + "'";
            d = docs[i];
        }
        if (d == null || !d.uuid) throw "No document named '" + name + "'";
        var uuid = String(d.uuid);
        var act = mainWindow.activeDocument;
        if (!act || String(act.uuid) != uuid) { mainWindow.activeDocument = d; act = mainWindow.activeDocument; }
        if (!act || String(act.uuid) != uuid) throw "The embedded document could not be activated";
        mainWindow.doAction("action_File_Save_Document");
        if (d.isModified) throw "The embedded document is still modified";
        rwAppend(stateFile, result + " ok " + uuid);
    } catch (e) {
        rwAppend(stateFile, result + " failed " + e);
    }
}

// Closes document d only if it really is the active document after making it active (close() acts on the active
// document, round 4). True when it was closed.
function rwCloseIfActive(d)
{
    var uuid = String(d.uuid);
    mainWindow.activeDocument = d;
    var act = mainWindow.activeDocument;
    if (!act || String(act.uuid) != uuid) return false;
    act.close();
    return true;
}

// Close only the saved embedded document. Its UUID comes from rwSaveDoc, and no unsaved edits may have arrived since.
function rwCloseDoc(uuid, stateFile, requestId)
{
    var result = "closeDoc:" + requestId;
    try {
        var docs = mainWindow.documents();
        for (var i = 0; i < docs.length; i++) {
            if (String(docs[i].uuid) != uuid) continue;
            var act = mainWindow.activeDocument;
            if (!act || String(act.uuid) != uuid) { mainWindow.activeDocument = docs[i]; act = mainWindow.activeDocument; }
            if (!act || String(act.uuid) != uuid) throw "The embedded document could not be activated";
            if (act.isModified) throw "The embedded document changed after saving";
            act.close();
            var remaining = mainWindow.documents();
            for (var j = 0; j < remaining.length; j++) {
                if (String(remaining[j].uuid) == uuid) throw "The embedded document did not close";
            }
            rwAppend(stateFile, result + " ok " + uuid);
            return;
        }
        throw "The saved embedded document was not found";
    } catch (e) {
        rwAppend(stateFile, result + " failed " + e);
    }
}

// There is deliberately NO function that closes the hidden documents Mnova keeps after ESI had it draw a new or
// rebuilt figure ("ESI - rw-make <id>", "ESI - rw-sync <id>"). Tested on Jenny's Mnova 14 (2026-11-16): such a
// document cannot be made active, and close() then closed the user's visible active document ("Document 1"). Versions
// up to 0.1.0 had rwCloseDocs for this; it must not come back. The hidden documents cost some memory and disappear
// when Mnova quits, without any question (checked the same day).

// Text from a document for the one-line report: no line breaks (a Bruker title file can have several lines).
function rwOneLine(v)
{
    return String(v == undefined ? "" : v).replace(/[\r\n\t]+/g, " ").replace(/\|\|/g, "|").replace(/^\s+|\s+$/g, "");
}

// One line per document: pages, items per page, and for spectra the title and the visible x range.
function rwDescribeItems(d)
{
    var s = "pages=" + d.pageCount() + " items=" + d.itemCount();
    for (var p = 0; p < d.pageCount(); p++) {
        var pg = d.page(p), parts = [];
        for (var k = 0; k < pg.itemCount(); k++) {
            var it = pg.item(k), desc = String(it.name);
            try {
                var sp = new NMRSpectrum(it);
                if (sp.isValid()) {
                    var L = sp.getScaleLimits();
                    desc += " '" + rwOneLine(sp.title) + "' shown " + Number(L.fromX).toFixed(2) + ".." + Number(L.toX).toFixed(2);
                }
            } catch (e1) { }
            parts.push(desc);
        }
        s += " | p" + (p + 1) + ": " + parts.join(", ");
    }
    return s;
}

// The data files the spectra of a document were made from (PageItem.originalFileName, else the spectrum
// parameter "Data File Name"), as " || data=<path>" parts.
function rwDataFiles(d)
{
    var out = "", seen = {};
    for (var p = 0; p < d.pageCount(); p++) {
        var pg = d.page(p);
        for (var k = 0; k < pg.itemCount(); k++) {
            var it = pg.item(k), f = "";
            try { f = String(it.originalFileName || ""); } catch (e1) { }
            if (!f || f == "undefined") { try { var sp = new NMRSpectrum(it); if (sp.isValid()) f = String(sp.getParam("Data File Name") || ""); } catch (e2) { } }
            f = rwOneLine(f);
            if (!f || f == "undefined" || seen[f.toLowerCase()]) continue;
            seen[f.toLowerCase()] = 1;
            out += " || data=" + f;
        }
    }
    return out;
}

// What the first spectrum is (for the figure caption): " || nucleus=.. || solvent=.. || exp=.. || title=..".
function rwSpectrumInfo(d)
{
    for (var p = 0; p < d.pageCount(); p++) {
        var pg = d.page(p);
        for (var k = 0; k < pg.itemCount(); k++) {
            try {
                var sp = new NMRSpectrum(pg.item(k));
                if (!sp.isValid()) continue;
                var nuc = "", solv = "", exp = "", title = "";
                try { nuc = sp.dimCount > 1 ? sp.nucleus(2, false) + "-" + sp.nucleus(1, false) : sp.nucleus(false); } catch (e1) { }   // 2D: direct (F2) first, "1H-13C"
                try { solv = sp.solvent; } catch (e2) { }
                try { exp = sp.experimentType; } catch (e3) { }
                try { title = sp.title; } catch (e4) { }
                return " || nucleus=" + rwOneLine(nuc) + " || solvent=" + rwOneLine(solv) + " || exp=" + rwOneLine(exp) + " || title=" + rwOneLine(title);
            } catch (e5) { }
        }
    }
    return "";
}

// Describes a .mnova file (page count for the "N pages" label, the data its spectra came from). The file is
// read into a standalone document that is never shown and then destroyed: the user's documents and the
// active document are not touched. Fallback (if this Mnova cannot make standalone documents): open the file,
// describe it and close ONLY that document (it is made active first) - the way verified in round 5.
function rwDescribeFile(path, label, stateFile)
{
    var d = null;
    try {
        var nBefore = mainWindow.documents().length;
        try { d = new Document(path); if (!d.isValid()) d = null; } catch (e0) { d = null; }
        if (d == null) { rwDescribeFileOpened(path, label, stateFile); return; }
        var s = rwDescribeItems(d) + rwDataFiles(d) + rwSpectrumInfo(d);
        d.destroy(); d = null;
        rwAppend(stateFile, "describe " + label + ": " + s + " || docs=" + nBefore + "->" + mainWindow.documents().length);
    } catch (e) {
        try { if (d) d.destroy(); } catch (e2) { }
        rwAppend(stateFile, "describe " + label + " error " + e);
    }
}

function rwDescribeFileOpened(path, label, stateFile)
{
    try {
        var fname = String(path).replace(/^.*[\\\/]/, "");
        var before = mainWindow.documents(), known = [];
        for (var i = 0; i < before.length; i++) {
            var uuid = before[i].uuid;
            if (!uuid) { rwAppend(stateFile, "describe " + label + " error could not identify existing documents"); return; }
            known.push(String(uuid));
        }
        serialization.open(path);
        var docs = mainWindow.documents(), added = [];
        for (var j = 0; j < docs.length; j++) {
            var current = docs[j].uuid;
            if (current && known.indexOf(String(current)) < 0) added.push(docs[j]);
        }
        if (added.length != 1 || String(added[0].name).indexOf(fname) < 0) {
            rwAppend(stateFile, "describe " + label + " error could not identify the newly opened document (nothing closed)");
            return;
        }
        var d = added[0];
        var s = rwDescribeItems(d) + rwDataFiles(d) + rwSpectrumInfo(d);
        var closed = rwCloseIfActive(d);
        rwAppend(stateFile, "describe " + label + ": " + s + " || way=opened" + (closed ? "" : " (left open: it could not be made active)"));
    } catch (e) {
        rwAppend(stateFile, "describe " + label + " error " + e);
    }
}

// Makes a figure document from raw NMR data without showing anything in Mnova: a standalone document (never
// added to the main window) imports the data with the user's usual import settings, is saved as a .mnova file
// and destroyed. The user's documents are not touched (the document count before and after is reported).
// Fallback (if this Mnova cannot make standalone documents): a new document in the main window, closed again.
function rwMakeFigure(dataPath, outPath, label, stateFile)
{
    var t0 = new Date().getTime(), d = null, way = "standalone";
    try {
        var nBefore = mainWindow.documents().length;
        try { d = new Document(); } catch (e0) { d = null; }
        if (d == null) { way = "window"; d = mainWindow.newDocument(); mainWindow.activeDocument = d; }
        var ok = serialization.importFile(dataPath, "", d);
        var items = d.itemCount();
        var s = rwDescribeItems(d) + rwDataFiles(d) + rwSpectrumInfo(d);
        var saved = (ok && items > 0) ? d.save(outPath) : -1;
        if (way == "window") rwCloseIfActive(d); else d.destroy();
        d = null;
        rwAppend(stateFile, "made " + label + ": import=" + ok + " save=" + saved + " way=" + way + " ms=" + (new Date().getTime() - t0) + " " + s +
                 " || docs=" + nBefore + "->" + mainWindow.documents().length);
    } catch (e) {
        try { if (d) { if (way == "window") rwCloseIfActive(d); else d.destroy(); } } catch (e2) { }
        rwAppend(stateFile, "made " + label + " error " + e);
    }
}
