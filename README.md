# ESI - Editor Supporting Information

左边是你电脑上真实的 **Mnova / ChemDraw**，右边是一份所见即所得的 **Markdown** 文档。
文档里的每张图都是独立的、可以再编辑的对象：在 Mnova / ChemDraw 里 Ctrl+C，到右边 Ctrl+V 插入；双击图就在左边编辑，改动不用保存就同步到右边。写好后导出 Word / PDF（页码 S1、S2…，页眉，脚注，批注回复），Word 里的修订和批注也能导回。

Real **Mnova / ChemDraw** on the left, a WYSIWYG **Markdown** document on the right. Every figure is an independent, editable object: Ctrl+C in Mnova / ChemDraw, Ctrl+V in the document; double-click a figure to edit it on the left, and the document follows without saving. Export to Word / PDF (S1, S2… page numbers, header, footnotes, threaded comments) and bring Word's tracked changes and comments back.

> 原名 Research Workspace。当前 Windows 开发版为 0.2.19-dev。
> Formerly Research Workspace. The current Windows development build is 0.2.19-dev.

**化合物结构目录**　在正文的 ChemDraw 反应图上按住 `Ctrl + Alt`，双击一个结构，选择编号和本次使用的批次。右键「查看结构档案」可以持续显示选框，也可以手动框选图片或把盐和对离子框在一起。右键已有结构框可重新关联。点击左侧「谱图档案」可在写稿时浏览结构缩略图，或独立导入结构。右键目录里的结构可在 ChemDraw 原图中选中它。名称下方显示所选结构的分子式、精确质量、分子量、同位素峰和元素分析。每批可记录多次 ¹H NMR、¹³C NMR、LC–MS 及自定义测量。把原始数据目录、积分文件和预览图拖入测量记录，选「插入到正文」即可将选定谱图加入 SI。分享整个项目时一并保留 `Compound Archive` 文件夹，里面的 `Index.md` 可直接浏览。

Set the default width of new ChemDraw pastes under Settings → Figures (5–100% of the manuscript width, initially 10%).

**Compound archive**　Hold `Ctrl + Alt` over a ChemDraw scheme and double-click a structure to link its compound and batch. Right-click a drawing to keep the boxes visible or trace a region manually. Select **Spectrum archive** in the left tool pane to browse structures and their measurements. Right-click a structure card to open its selection in the original ChemDraw drawing. The record shows the selected structure’s formula, exact mass, molecular weight, isotope peaks and elemental analysis. Drop complete raw folders, processed spectra and previews into a measurement. Choose **Insert into manuscript** to include a spectrum in the SI. The project's `Compound Archive` folder includes a standalone Markdown index and portable data copies.

**Windows 工作区布局**　在「视图 → 工作区布局」选择「单屏并排」或「专注写作」。连接扩展显示器后，选择「双屏写作」及工具屏。ESI 在文稿窗口保留正文，将 ChemDraw 和 Mnova 的工具区放到选定屏幕。断开该屏幕后会回到单屏并排。

**科研绘图**　通过文件菜单插入 Visio 图纸（.vsdx、.vsd）或 Origin 图页（.oggu），也可以粘贴软件提供的可编辑绘图对象。双击正文中的图进入已安装、已授权的桌面软件，修改后点「完成编辑」。项目保留预览和可编辑的 .ole 对象，导入文件时另外保留原文件。已用 OriginPro 2024 的 .oggu 和 Visio 的 .vsdx 验证改图后正文和同名 Word 的同步。

**Windows workspace and drawings**　Use **View → Workspace layout** for writing only, side-by-side editing or a tool window on an extended display. Visio drawings and Origin graph pages can be imported through the file menu. Editable clipboard objects use the same project and Word export workflow. Changes to OriginPro 2024 graph pages (.oggu) and Visio drawings (.vsdx) were verified in the manuscript and its automatic Word copy. Testing on two physical displays is pending.

**开始页**　双击 ESI 图标，可以新建空白文稿、从英文 SI 提纲新建，或打开已有文稿。下方按最近打开的顺序列出最多十份文稿，文件夹路径可用来区分同名文件。列表右侧的 × 只移除这条记录。在资源管理器中用 ESI 打开 Markdown 文件会直接进入该文稿。编辑时可从「文件 → 开始页」返回。

**Home**　Launch ESI to create a manuscript, start from an SI outline, browse for a file, or reopen one of your ten most recent manuscripts. Each entry shows its folder. The × removes the history entry. Opening a Markdown file with ESI from Explorer goes directly to that manuscript. Choose **File → Home** to return.

**题注编号**　在单独一段写 `schemeX 名称`、`NMRX 名称` 或 `TableX 名称`。ESI 按正文顺序为每一类分别编号。拖动图片后编号会更新，也可以点工具栏的「更新编号」。手写的 `Scheme 1a` 会保留，下一张普通 Scheme 接着排。右键图片可切换题注系列。在新项目中，编辑题注名称会同步更新项目内该图独用的数据文件和副本名称。只移动图片时，文件仍使用原来的名称。

**Caption numbers**　Start a paragraph with `SchemeX`, `NMRX` or `TableX` followed by a name. Moving a figure updates its series in document order. **Renumber** updates the whole manuscript immediately. A manual label such as `Scheme 1a` stays in place in the sequence without using a number. Right-click a figure to change its series. Word receives the same numbers as editable sequence fields.

项目内的 `.rw/对象清单 Objects.md` 按当前编号和名称列出可编辑文件、原始数据副本及已有历史备份。历史备份保留创建时的内容。

**选择称呼与更新范围**　右键图片或题注可点选 `Figure X`、`Scheme X`、`NMR X`、`Table X`、`Chart X`，或选「其他…」输入自己的称呼。图片的「改名」窗口也可同时设定题注系列。「更新编号」更新全文，旁边的箭头可以只更新一个系列。想在写完后集中处理，可在同一菜单关闭「编辑时自动编号」。手动模式会把待编号的 X 保留到保存的 Markdown 和 Word 中。

**自定义界面**　在工具栏空白处点右键，或打开「设置 → 自定义界面」。选择主工具栏、表格工具栏或一种右键菜单，拖动项目或使用上下箭头重新排列。用减号移出项目，用「添加功能」加回，也可加入「更新 Scheme 编号」等命令。「恢复默认布局」只重置当前所选区域。快捷键可在「设置 → 快捷键」按实际组合录入。这些设置跟随本机的 ESI 用户配置，适用于不同项目。

**Personalization**　Right-click a figure or caption to choose or enter its label. Use the arrow beside **Renumber** for one series or to switch off automatic numbering. Under **Settings → Customize**, reorder, remove or add toolbar and context-menu commands. Assign combinations under **Shortcuts**. Layouts and shortcuts are saved across projects.

在「设置 → 图片」可输入 ChemDraw 结构粘贴到正文的默认宽度（5%–100%，可含小数，初始为 10%）。叠放到谱图上时默认占谱图宽度的 10%。右键选择「自定义…」可以调整。退出 ESI 时会先保存项目，再关闭由 ESI 启动的 Mnova 和 ChemDraw。通过「释放窗口」可以继续独立使用任一工具。

在 Windows 新建项目后，项目目录同时显示 Markdown、同名 Word 文档及图片、结构和谱图文件夹。保存 Markdown 后，ESI 在后台更新 Word，底部状态栏显示进度。Word 占用文件时，ESI 会稍后重试。若切换项目或退出时文件还被占用，ESI 在同目录生成带 `(ESI)` 后缀的最新版。已有同名 Word 文件或在 Word 中修改过的版本也会保留。手动导出 Word 与 PDF、以及从 Word 导回改动，仍可从菜单使用。

On Windows, a new project has a Markdown file, an automatic Word copy with the same name, and folders for pictures, structures and spectra. ESI updates the Word copy in the background after saving Markdown. The status bar shows progress. If Word still holds the file when you switch projects or exit, ESI writes the latest version to a separate `(ESI)` copy in the same folder. ESI also keeps existing and edited Word files. Manual Word and PDF export and Word import remain available in the menu.

Word 往返包含修订、批注、脚注和尾注。编辑区直接打印的 PDF 使用编辑区版式，省略项目页眉、页面编号和目录页码。已知限制与验证范围见 [验证记录](docs/VERIFICATION.md)。

## 需要 / Requirements

- Windows 10 / 11 x64（自带 .NET Framework 4.8；WebView2 运行时 Windows 11 自带，Windows 10 若缺，安装程序会提示）
- Mnova（已验证 14、15）和/或 ChemDraw（已验证 20、26），用你自己的正版授权；导出时用你电脑上的 Word（Microsoft 365）

## 安装 / Install

解压 `ESI-<版本>-<日期>-win-x64.zip`，双击 `install.cmd`（不需要管理员）。会替换已安装的 Research Workspace，设置自动带过来。说明见包里的 `README.txt`。

安装后，在 Windows「设置 → 应用 → 默认应用」搜索 `.md`，选择「ESI - Editor Supporting Information」即可用它双击打开 Markdown。ESI 已经运行时，文件会在当前窗口打开。

## 编译与运行（开发）/ Build and run (development)

全部在 Windows 上双击 / all by double-click on Windows:

| 文件 | 做什么 |
|---|---|
| `build.cmd` | 用 Windows 自带的 C# 编译器编译 ESI，用 Zig 编译原生焦点组件。首次构建下载微软官方 WebView2 SDK 和 Zig 0.15.2。日志在 `build-logs\build.log`。 |
| `web\build-web.cmd` | 打包编辑区网页 `web/src` → `web/editor`（需要 Node.js；组件版本已钉死）；日志 `build-logs\build-web.log` |
| `make-package.cmd` | 做安装包 `dist\ESI-<版本>-<日期>-win-x64.zip`；日志 `build-logs\make-package.log` |

自动测试在 `tests/`。用 PowerShell 7 运行 `pwsh -NoProfile -Sta -File tests\export\roundtrip.ps1` 测试原始数据归档和 DOCX 读写。添加 `-WithWord` 可用已安装的 Microsoft Word 测试修订、批注和 PDF。编辑器测试使用 Node.js、Puppeteer 和 Chrome，参见 [验证记录](docs/VERIFICATION.md)。

`build.cmd nostart debug` 生成含调试符号的版本。运行该版本前可把 `ESI_DEBUG_PROFILE` 环境变量设为测试文件夹绝对路径，使用独立的程序设置和 WebView2 数据。

开发者可把 `ESI_ZIG` 设为本机 Zig 可执行文件的绝对路径。Windows 安装包包含已经构建的焦点组件，用户无需安装编译器。

macOS 可尝试 [离线 Markdown 编辑器预览](mac/README.md)。

## 文件夹 / Layout

| 位置 | 内容 |
|---|---|
| `src/` | 桌面程序（C# 5，.NET Framework 4.8） |
| `web/` | 编辑区网页（Milkdown） |
| `scripts/rw_mnova.qs` | Mnova 脚本（保存/关闭图、数页数、导入数据） |
| `docs/` | 验证记录 |
| `mac/` | 离线编辑器预览的源码及构建脚本 |
| `tests/` | 自动测试 |
| `installer/` | 安装包脚本 |
| `bin/`、`third_party/`、`build-logs/`、`work/`、`dist/` | 编译结果、下载的 SDK、日志、开发用测试项目、安装包（不进版本库） |

## 数据与隐私 / Data and privacy

研究数据只保存在你的电脑上；程序不上传任何东西。原始数据只复制、只读，绝不覆盖。
Research data stays on your computer; nothing is uploaded. Raw data is copied read-only and never overwritten.

## 许可证 / License

ESI 的原创代码采用 [MIT License](LICENSE)。第三方组件保留各自的许可证，详见 `web/THIRD-PARTY-web.md` 和 `web/THIRD-PARTY-LICENSES.txt`。WebView2 SDK 的许可证在下载后位于 `third_party/webview2/LICENSE.txt`。
