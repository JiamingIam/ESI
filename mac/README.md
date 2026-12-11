# ESI offline editor preview for macOS

This standalone HTML page lets you try the manuscript editor before a native macOS version is available. [中文说明](#中文)

## Open and save a manuscript

1. Extract the preview ZIP and open `ESI-macOS-editor-preview.html` in a browser.
2. Choose **Open Markdown** and select a local manuscript. You can edit text, equations, subscripts, superscripts, tables, comments, footnotes and endnotes.
3. Choose **Download Markdown** to save an edited copy before closing the page. The HTML includes the editor and its assets for offline use.

## Desktop features and testing

Full project folders with relative images, the compound and NMR archive, editable native objects, split-screen tool placement, Word round trips and PDF export belong to the Windows desktop app. See the [Windows feature guide](../README.md) for ChemDraw, Mnova, Origin and Visio workflows.

The preview passed Markdown open, edit and download checks in Chrome on Windows with zero external requests. Testing on Mac hardware and in Safari is pending. A full desktop port also needs macOS equivalents for the Windows host, native window handling and OLE/Word integration.

## Build the preview

Build the web editor first, then run `node mac/build-preview.mjs` from the repository root. The resulting HTML is written to `dist/`.

---

## 中文

这个独立 HTML 页面可以离线体验 ESI 的正文编辑器。macOS 原生桌面版仍待开发。

### 打开与保存文稿

1. 解压预览 ZIP，用浏览器打开 `ESI-macOS-editor-preview.html`。
2. 点击 **Open Markdown** 打开本地文稿，可编辑正文、公式、上下标、表格、批注、脚注和尾注。
3. 关闭页面前点击 **Download Markdown** 下载修改后的副本。编辑器和所需资源已包含在 HTML 文件内，可离线使用。

### 桌面功能与验证情况

带相对路径图片的项目目录、化合物与 NMR 谱图档案、可编辑原生对象、分屏工具窗口、Word 往返和 PDF 导出均属于 Windows 桌面版。[Windows 功能说明](../README.md#中文)介绍了 ChemDraw、Mnova、Origin 和 Visio 的工作流程。

离线预览已在 Windows 的 Chrome 中通过打开、编辑与下载 Markdown 的测试，过程中外部请求数为零。Mac 实机和 Safari 仍待验证。完整桌面移植还需要实现 macOS 对应的程序宿主、原生窗口管理及 OLE／Word 集成。

### 构建预览

先构建网页编辑器，再从仓库根目录运行 `node mac/build-preview.mjs`。生成的 HTML 位于 `dist/`。
