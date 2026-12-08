// Bundles web/src into web/editor (app.js, app.css, index.html) and writes the third-party notice list.
// Usage (needs Node.js; not needed on end-user computers): npm ci && node build-web.mjs
import * as esbuild from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, "editor");
const locked = JSON.parse(fs.readFileSync(path.join(here, "package-lock.json"), "utf8")).packages;
if (locked["node_modules/esbuild"]?.version !== esbuild.version)
  throw new Error("Installed esbuild differs from package-lock.json. Run npm ci.");
const result = await esbuild.build({
  absWorkingDir: here, write: false,
  entryPoints: [path.join(here, "src", "main.js")],
  bundle: true, minify: true, format: "iife", target: ["chrome110"], legalComments: "eof",
  // 0.1.4 leaves its pending drag-end callback active when switching documents.
  plugins: locked["node_modules/prosemirror-drop-indicator"]?.version === "0.1.4" ? [{
    name: "cancel-drop-timer-on-destroy",
    setup(build) {
      build.onLoad({ filter: /[\\/]prosemirror-drop-indicator[\\/]dist[\\/]index\.js$/ }, ({ path: file }) => {
        const source = fs.readFileSync(file, "utf8");
        const cleanup = 'dom.removeEventListener("dragover", handleDragOver);';
        if (!source.includes(cleanup)) throw new Error("Check the drop indicator teardown before bundling.");
        return { contents: source.replace(cleanup, "clearTimeout(hideId);\n" + cleanup), loader: "js" };
      });
    },
  }] : [],
  outfile: path.join(out, "app.js"), metafile: true,
  loader: { ".woff": "dataurl", ".woff2": "dataurl", ".ttf": "dataurl", ".svg": "dataurl" },
  logLevel: "warning",
});
// third-party packages that ended up in the bundle
const pkgs = new Map();
for (const input of Object.keys(result.metafile.inputs)) {
  const relative = path.relative(here, path.resolve(here, input)).replace(/\\/g, "/");
  const dependency = [...relative.matchAll(/(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)/g)].at(-1);
  if (!dependency) continue;
  const folder = relative.slice(0, dependency.index + dependency[0].length);
  if (pkgs.has(folder)) continue;
  const pkg = JSON.parse(fs.readFileSync(path.join(here, folder, "package.json"), "utf8"));
  if (locked[folder]?.version !== pkg.version)
    throw new Error(folder + " differs from package-lock.json. Run npm ci.");
  pkgs.set(folder, { name: dependency[1], ver: pkg.version,
    lic: pkg.license || (pkg.licenses && pkg.licenses.map((license) => license.type).join("/")) || "?" });
}
const lines = ["# Third-party components in web/editor/app.js", "", "| Package | Version | License |", "|---|---|---|"];
const notices = [];
for (const [directory, { name, ver, lic }] of [...pkgs.entries()].sort()) {
  lines.push("| " + name + " | " + ver + " | " + lic + " |");
  const folder = path.join(here, directory);
  const files = fs.readdirSync(folder, { withFileTypes: true }).filter((entry) =>
    entry.isFile() && /^(licen[cs]es?|notice|copying)(?:[.-].+)?$/i.test(entry.name)).map((entry) => path.join(folder, entry.name));
  if (!files.length && name === "remark-math" && ver === "6.0.0")
    files.push(path.join(here, "licenses", "remark-math-6.0.0.txt"));
  if (!files.length) throw new Error("Missing license notice for " + name + "@" + ver);
  for (const file of files) {
    notices.push(name + "@" + ver + " — " + path.basename(file) + "\n\n" + fs.readFileSync(file, "utf8").trim());
  }
}
fs.mkdirSync(out, { recursive: true });
for (const file of result.outputFiles) fs.writeFileSync(file.path, file.contents);
fs.copyFileSync(path.join(here, "src", "index.html"), path.join(out, "index.html"));
await esbuild.build({entryPoints:[path.join(here,"src","archive-page.js")],bundle:true,minify:true,
  format:"iife",target:["chrome110"],outfile:path.join(out,"archive.js")});
fs.copyFileSync(path.join(here,"src","archive.html"),path.join(out,"archive.html"));
fs.writeFileSync(path.join(here, "THIRD-PARTY-web.md"), lines.join("\n") + "\n");
fs.writeFileSync(path.join(here, "THIRD-PARTY-LICENSES.txt"), notices.join("\n\n" + "=".repeat(72) + "\n\n") + "\n");
const sz = (f) => (fs.statSync(path.join(out, f)).size / 1024).toFixed(0) + " KB";
console.log("built: app.js " + sz("app.js") + ", app.css " + sz("app.css") + ", " + pkgs.size + " third-party packages");
