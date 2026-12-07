// Add to the test copy of rw_mnova.qs only. The token limits editing to the fixture.
function rwSyncFixture(stateFile, id, note) {
    var doc = mainWindow.activeDocument;
    if (!doc || String(doc.name).indexOf(id) < 0) {
        rwAppend(stateFile, "fixture note unavailable");
        return;
    }
    var page = doc.curPage();
    for (var k = 0; k < page.itemCount(); k++) {
        var spectrum = new NMRSpectrum(page.item(k));
        if (!spectrum.isValid()) continue;
        spectrum.setProperty("axes.horizontal.visible", false);
        spectrum.setProperty("title.format", "ESI sync test");
        spectrum.setProperty("title.visible", true);
        break;
    }
    page.notes = note;
    doc.setModified(true);
    rwAppend(stateFile, "fixture note " + String(page.notes));
}
