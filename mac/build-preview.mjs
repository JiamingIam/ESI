import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (name) => fs.readFileSync(path.join(here, name), "utf8");
const style = read("../web/editor/app.css").replace(/<\/style/gi, "<\\/style");
const script = (name) => read(name).replace(/<\/script/gi, "<\\/script");
const html = read("preview.html")
  .replace("/* EDITOR_CSS */", () => style)
  .replace("/* EDITOR_JS */", () => script("../web/editor/app.js"))
  .replace("/* PREVIEW_JS */", () => script("preview.js"));
const dist = path.join(here, "../dist");
fs.mkdirSync(dist, { recursive: true });
fs.writeFileSync(path.join(dist, "ESI-macOS-editor-preview.html"), html);
