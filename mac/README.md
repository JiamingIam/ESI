# ESI macOS 编辑器预览

解压 ZIP，用浏览器打开 `ESI-macOS-editor-preview.html`。通过 **Open Markdown** 打开本地 Markdown。通过 **Download Markdown** 下载编辑后的副本。浏览器关闭前请先下载。预览页面和编辑器资源都保存在本地 HTML 内。

这是 Windows 版编辑器的离线预览。可体验正文编辑、公式、上下标、表格、批注、脚注和尾注。项目文件夹和相对路径图片、Word 往返与 PDF 导出、Mnova 与 ChemDraw 原生对象和实时同步需要桌面端实现。完整 macOS 移植需要为 WinForms/WebView2、Win32 窗口和 Windows OLE/Word COM 编写 macOS 对应实现，并在装有相关软件的 Mac 上验证。

本包在 Windows 的 Chrome 中测试。macOS 与 Safari 的实机验证待完成。

## 构建

在完成 `web` 构建后，运行 `node mac/build-preview.mjs`。生成的本地 HTML 位于 `dist`。
