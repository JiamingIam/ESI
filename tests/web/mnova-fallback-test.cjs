const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const script = fs.readFileSync(path.join(__dirname, "../../scripts/rw_mnova.qs"), "utf8");
const closed = [], messages = [];
const openDocument = (uuid, name) => ({ uuid, name, close: () => closed.push(uuid) });
const existing = openDocument("existing", "sample.mnova");
const added = openDocument("new", "sample.mnova");
const docs = [existing];
const mainWindow = { documents: () => docs, activeDocument: existing };
const context = vm.createContext({ mainWindow, serialization: { open() {} } });
vm.runInContext(script, context);
context.rwAppend = (_, message) => messages.push(message);
context.rwDescribeItems = () => "pages=1";
context.rwDataFiles = context.rwSpectrumInfo = () => "";

context.rwDescribeFileOpened("C:/synthetic/sample.mnova", "test", "state");
assert.deepEqual(closed, []);
assert.match(messages.at(-1), /nothing closed/);

context.serialization.open = () => docs.push(added, openDocument("another", "sample.mnova"));
context.rwDescribeFileOpened("C:/synthetic/sample.mnova", "test", "state");
assert.deepEqual(closed, []);
assert.match(messages.at(-1), /nothing closed/);

docs.splice(1);
context.serialization.open = () => docs.push(added);
context.rwDescribeFileOpened("C:/synthetic/sample.mnova", "test", "state");
assert.deepEqual(closed, ["new"]);
assert.match(messages.at(-1), /way=opened/);
console.log("PASS Mnova fallback only closes the unique document opened by the call");

const saved = [];
let active = existing, canActivate = false, saveSucceeds = false;
let activations = 0;
Object.defineProperty(mainWindow, "activeDocument", {
  get: () => active,
  set: (document) => { if (canActivate) { active = document; activations++; } },
});
mainWindow.doAction = (action) => {
  assert.equal(action, "action_File_Save_Document");
  saved.push(active.uuid);
  if (saveSucceeds) active.isModified = false;
};
const embedded = { uuid: "embedded", name: "ESI - Figure 1", isModified: true,
  close() { closed.push(this.uuid); docs.splice(docs.indexOf(this), 1); } };
docs.push(embedded);
context.rwSaveDoc(embedded.name, "state", "inactive");
assert.deepEqual(saved, []);
assert.match(messages.at(-1), /^saveDoc:inactive failed /);

canActivate = true;
docs.push({ ...embedded, uuid: "different" });
context.rwSaveDoc(embedded.name, "state", "ambiguous");
assert.deepEqual(saved, []);
assert.match(messages.at(-1), /^saveDoc:ambiguous failed /);
docs.pop();
context.rwSaveDoc(embedded.name, "state", "dirty");
assert.deepEqual(saved, [embedded.uuid]);
assert.match(messages.at(-1), /^saveDoc:dirty failed /);

saveSucceeds = true;
context.rwSaveDoc(embedded.name, "state", "verified");
assert.equal(messages.at(-1), "saveDoc:verified ok " + embedded.uuid);
embedded.isModified = true;
context.rwCloseDoc(embedded.uuid, "state", "modified-again");
assert.match(messages.at(-1), /^closeDoc:modified-again failed /);
assert.deepEqual(closed, ["new"]);
context.rwSaveDoc(embedded.name, "state", "retry");
context.rwCloseDoc(embedded.uuid, "state", "retry");
assert.equal(messages.at(-1), "closeDoc:retry ok " + embedded.uuid);
assert.deepEqual(closed, ["new", embedded.uuid]);
console.log("PASS Mnova save verifies activation and close requires the saved, clean document");

let workCreated = 0;
mainWindow.newDocument = () => { workCreated++; return openDocument("work", "Blank work document"); };
active = existing;
context.rwDockWindow("state", "late");
assert.equal(active, existing);
assert.equal(workCreated, 0);
assert.equal(messages.at(-1), "dockWindow:late ok");
active = null;
context.rwDockWindow("state", "first");
assert.equal(active.uuid, "work");
assert.equal(workCreated, 1);
assert.equal(messages.at(-1), "dockWindow:first ok");
active = null;
const activationsBeforeStartup = activations;
mainWindow.newDocument = () => { active = openDocument("already-active", "Blank work document"); return active; };
context.rwDockWindow("state", "already-active");
assert.equal(active.uuid, "already-active");
assert.equal(activations, activationsBeforeStartup);
assert.equal(messages.at(-1), "dockWindow:already-active ok");
console.log("PASS Mnova warm-up preserves a document opened while startup was pending");

const activateZoom = [];
const zoom = { currentIndex: 7, count: 13, toString: () => 'QComboBox(name = "")',
  "activated(int)": (index) => activateZoom.push([active.uuid, index]) };
const zoomAction = { toString: () => 'TZoomWidgetAction(name = "zoomAction")' };
const toolbar = { findChildren: () => [zoom] };
const visibleGroup = { objectName: "grpSpectrumView", visible: true, toString: () => "Qtitan::RibbonGroup()",
  setVisible(visible) { this.visible = visible; } };
const view = { visible: false, findChildren: () => [visibleGroup] };
const ribbon = { currentPageIndex: 0, updatesEnabled: true,
  setCurrentPageIndex(index) { this.currentPageIndex = index; view.visible = index === 1; } };
let toolbarReady = false, switchDocumentOnRefresh = false;
const zoomObjects = { ribbonBar: ribbon, pageView: view, grpZoom: {}, zoomAction };
mainWindow.getObject = (name) => name === "zoomGroupToolbar" ? toolbarReady && toolbar : zoomObjects[name];
mainWindow.processEvents = () => {};
context.Application = { requestUiUpdate() {
  assert.equal(ribbon.updatesEnabled, false);
  assert.equal(visibleGroup.visible, false);
  toolbarReady = true;
  if (switchDocumentOnRefresh) active = existing;
} };
const titledFigure = { ...embedded, name: 'ESI - "谱图, 1" (1234)' };
const fit = (document, request, expiry = Date.now() + 3000) =>
  context.rwFitActivePage(encodeURIComponent(document.name), "state", request, String(expiry));

active = titledFigure;
fit(titledFigure, "expired", Date.now() - 1);
fit(existing, "wrong");
assert.deepEqual(activateZoom, []);
assert.equal(ribbon.currentPageIndex, 0);

fit(titledFigure, "narrow");
assert.deepEqual(activateZoom, [[titledFigure.uuid, 0]]);
assert.equal(messages.at(-1), "fitPage:narrow ok");
assert.equal(ribbon.currentPageIndex, 0);
assert.equal(ribbon.updatesEnabled, true);
assert.equal(visibleGroup.visible, true);
fit(titledFigure, "already-fit");
assert.equal(activateZoom.length, 1);

toolbarReady = false;
switchDocumentOnRefresh = true;
zoom.currentIndex = 7;
fit(titledFigure, "switched");
assert.equal(messages.at(-1), "fitPage:switched unavailable");
assert.equal(activateZoom.length, 1);
assert.equal(zoom.currentIndex, 7);
assert.equal(ribbon.currentPageIndex, 0);
assert.equal(ribbon.updatesEnabled, true);
assert.equal(visibleGroup.visible, true);
console.log("PASS Mnova page fit targets the active ESI figure and restores the temporarily narrowed ribbon layout");
