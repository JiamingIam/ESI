# ESI — Editor Supporting Information

ESI is an open-source Windows editor for writing the Supporting Information (SI) that accompanies a research paper. Keep the manuscript in Markdown, edit a spectrum or drawing in its original application, and save a matching Word document for your collaborators. Research files stay on your computer.

[Download ESI 0.2.20-dev for Windows x64](https://github.com/JiamingIam/ESI/releases/tag/v0.2.20-dev) · [中文说明](#中文)

## Scientific figures and data

| Tool or workflow | What you can do in ESI |
| --- | --- |
| **Origin** | Import an Origin graph page (`.oggu`), double-click it in the manuscript and edit it in Origin. Finish editing to update the manuscript preview and the editable object in Word. Verified with OriginPro 2024. |
| **NMR document management** | Keep an entry for each compound and batch in **Spectrum archive**. A starting material can have an archived ¹H NMR spectrum even if it never appears in the SI. Store its raw FID folder, processed Mnova file and preview together. Use **Insert into manuscript** for the spectra you want to publish. |
| **Visio** | Import a Visio drawing (`.vsdx` or `.vsd`) or paste an editable drawing object. Reopen it from the manuscript, edit the shapes or labels in Visio, and finish editing to update the manuscript and Word. The edit-and-save workflow was verified with `.vsdx`. |
| **Split-screen workspace** | In 0.2.20-dev, **View → Workspace layout** lets you put tools on either side, adjust the divider or open a separate tool window. Drag its title bar or borders to move or resize it. On an extended desktop, select a display for each window or swap the two displays. ESI returns to side-by-side view if the tool display is disconnected. |

More features are in development for Windows. Single-screen and detached-window editing were tested on Windows. The release test machine exposed one active display. Layout across two physical monitors, mixed scaling and hot-plugging still need hardware verification. [Verification record](docs/VERIFICATION.md)

## From a reaction scheme to its spectra

1. Copy a scheme from ChemDraw and paste it into the manuscript. Hold **Ctrl + Alt** over the reaction and double-click a compound to link it to its record and batch. Use the figure’s context menu to keep the structure outlines visible or mark a region by hand, including a salt and its counterion together. Right-click an existing region to change its link.
2. Open **Spectrum archive** in the left pane to import a structure independently or select an existing structure thumbnail. Right-click the card to open that compound in the original ChemDraw scheme. The record shows its formula, exact mass, molecular weight, isotope peaks and elemental analysis.
3. Add measurements for ¹H NMR, ¹³C NMR, LC–MS or a technique of your choice. Track whether a spectrum has been measured, keep acquisitions from different batches separate, and attach the raw dataset and processed files. The archive’s `Index.md` also works outside ESI.
4. Double-click a manuscript figure to edit the linked object. For new ChemDraw pastes, set the default width under **Settings → Figures** (5–100% of the manuscript width, initially 10%). A structure overlaid on a spectrum starts at 10% of the spectrum width and can be resized from its context menu. Use **Release window** to keep ChemDraw or Mnova open independently when ESI exits.

## Writing, numbering and sharing

- **Start a manuscript.** Home offers a blank manuscript, an English SI outline, a file picker and up to ten recent manuscripts with their folders. The × removes a history entry. Use **File → Home** to return. Opening a Markdown file in Explorer takes you directly to the manuscript.
- **Rename and renumber.** Start a caption paragraph with `SchemeX`, `NMRX` or `TableX` followed by a name. Each series follows manuscript order. Move a figure or use **Renumber** for one series or all of them. Manual labels such as `Scheme 1a` are preserved. Right-click a caption to choose Figure, Scheme, NMR, Table, Chart or your own label. Switch off automatic numbering to keep X placeholders in Markdown and Word until you are ready.
- **Trace a renamed figure.** In new projects, renaming a caption also renames the editable file and the project data copies dedicated to that figure. Moving a figure changes its number. The object index under `.rw/` links its current caption to the editable object, archived data and historical backups. ESI archives a read-only copy of the raw acquisition data. Acquisition originals and earlier backups keep their original contents.
- **Choose what to share.** Save the `.md` to update the same-name `.docx` in the background. If Word holds the file open, ESI retries and can write an `(ESI)` copy when you leave the project. Edits saved by a reviewer are preserved. Share the Word file for reading, the Markdown for text or AI-assisted editing, or the entire project folder (including `.rw` and `Compound Archive`) for access to editable figures and source data.
- **Exchange edits with Word.** Manual Word and PDF export remain available. Word export supports caption fields, SI page numbers, headers, footnotes, endnotes and comment threads. Import a reviewed Word copy to merge the resulting text and comments into Markdown. Direct PDF printing from the editor uses its own layout and omits project headers, page numbers and table-of-contents page numbers. [Word round-trip limits](docs/VERIFICATION.md#word-round-trip-limits)
- **Customize the editor.** Right-click the toolbar or use **Settings → Customize** to add, hide or reorder toolbar and context-menu commands. Reset one area at a time. Record key combinations under **Shortcuts**. These preferences carry across projects on the same Windows account.

## Installation

ESI runs on 64-bit Windows 10 (1903 or later) and Windows 11 with .NET Framework 4.8 and the Microsoft Edge WebView2 Runtime. Install and license the desktop applications you want to use for native editing. Markdown writing and automatic DOCX creation work without a separate Markdown editor or Microsoft Word. Desktop Word supports field updates and Word-based PDF export.

Download the Windows ZIP from the release page, extract it, and double-click `install.cmd`. The per-user installer creates desktop and Start menu shortcuts and migrates settings from the former **Research Workspace** installation. To make ESI your Markdown editor, choose it for `.md` in **Windows Settings → Apps → Default apps**. [Installation guide](installer/README.txt) · [Offline macOS editor preview](mac/README.md)

## Building and testing

| Command | Result |
| --- | --- |
| `build.cmd` | Builds the C# desktop app and native focus component. The first build downloads the WebView2 SDK and Zig 0.15.2. Set `ESI_ZIG` to an existing Zig executable if needed. Log in `build-logs/build.log`. |
| `web\build-web.cmd` | Bundles the Milkdown editor from `web/src` into `web/editor` using Node.js and pinned dependencies. Log in `build-logs/build-web.log`. |
| `make-package.cmd` | Creates the Windows x64 installation ZIP in `dist/`. Log in `build-logs/make-package.log`. |

Use `build.cmd nostart debug` to build with debug symbols. Set `ESI_DEBUG_PROFILE` to the absolute path of a test folder for isolated settings and WebView2 data. Run `pwsh -NoProfile -Sta -File tests/export/roundtrip.ps1` for raw-data and DOCX checks. Add `-WithWord` for desktop Word, revision, comment and PDF checks. The browser tests use Node.js, Puppeteer and Chrome.

Desktop code is in `src/` (C# 5, .NET Framework 4.8), the editor in `web/`, and the Mnova integration in `scripts/rw_mnova.qs`. See `tests/` and `docs/` for tests and results, `installer/` for packaging and `mac/` for the preview. Local build output, SDKs, logs, test projects and packages are kept in `bin/`, `third_party/`, `build-logs/`, `work/` and `dist/`.

## License

ESI’s original code is MIT-licensed. Third-party components retain their licenses. After downloading the SDK, its license is in `third_party/webview2/LICENSE.txt`. [MIT license](LICENSE) · [Component list](web/THIRD-PARTY-web.md) · [Third-party licenses](web/THIRD-PARTY-LICENSES.txt)

---

## 中文

**ESI（Editor Supporting Information）** 是一款开源 Windows 编辑器，用于撰写科研论文的支持信息（SI）。正文保存为 Markdown，谱图和绘图可以回到原软件继续编辑。保存文稿时，ESI 会在同一目录更新一份 Word 文档，方便发给导师或合作者。研究文件保存在本机。[下载 Windows x64 开发版 0.2.20-dev](https://github.com/JiamingIam/ESI/releases/tag/v0.2.20-dev)

### 科研绘图与数据管理

| 工具或场景 | 在 ESI 中可以怎么用 |
| --- | --- |
| **Origin 绘图** | 导入 Origin 图页（`.oggu`），双击正文里的图，在 Origin 中修改曲线或标注。完成编辑后，正文预览和 Word 中的可编辑对象都会更新。已用 OriginPro 2024 实测。 |
| **NMR 谱图与文档管理** | 在左侧「谱图档案」按化合物和批次建档。即使某种原料的氢谱不打算放进 SI，也能把原始 FID 目录、处理后的 Mnova 文件和预览图保存在一起。要发表哪张谱，再选「插入到正文」。 |
| **Visio 绘图** | 导入 Visio 图纸（`.vsdx` 或 `.vsd`），也可以粘贴可编辑的绘图对象。双击正文中的图，在 Visio 里修改形状或文字，完成后同步到正文和 Word。已用 `.vsdx` 实测改图和保存。 |
| **分屏管理** | 在 0.2.20-dev 中，可在「视图 → 工作区布局」选择工具在左或在右，拖动分隔线调整宽度，也可打开独立工具窗口，拖动标题栏移动、拖动边框缩放。使用扩展桌面时，可为正文和工具分别选屏，或一键交换两屏。断开工具屏后会回到单屏并排。 |

更多 Windows 功能正在开发中。单屏并排和工具窗口分离已在 Windows 实测。本次发布测试只能识别一块活动屏幕，双物理屏幕的位置、不同缩放比例和热插拔仍待实机验证。[查看验证记录](docs/VERIFICATION.md#中文)

### 从反应式找到原始谱图

1. 从 ChemDraw 复制反应式并粘贴到正文。在反应图上按住 **Ctrl + Alt**，双击其中一个化合物，关联到对应档案和批次。从图的右键菜单可让结构选框保持可见，也可手动框选，例如把盐和对离子框在一起。右键已有选框可更改关联。
2. 点击左侧「谱图档案」，可独立导入结构，也可按结构缩略图选中已有化合物。右键卡片可在 ChemDraw 原图中打开并选中该结构。档案里可查看分子式、精确质量、分子量、同位素峰和元素分析。
3. 为每一批次添加 ¹H NMR、¹³C NMR、LC–MS 或自定义测量，记录是否打过谱，并把原始数据和处理后的文件放在对应记录下。离开 ESI 也可以通过档案里的 `Index.md` 找回文件。
4. 双击正文中的图即可继续编辑。在「设置 → 图片」可设置新粘贴的 ChemDraw 结构占正文的默认宽度，范围为 5%–100%，初始为 10%。叠加在谱图上的结构默认占谱图宽度的 10%，可右键调整。想在退出 ESI 后继续用 ChemDraw 或 Mnova，可先点「释放窗口」。

### 写稿、编号与分享

- **开始写稿。** 首页可以新建空白文稿、使用英文 SI 提纲、打开文件，或从最近十份文稿中按目录找到同名文件。× 用于移除最近记录。「文件 → 开始页」可返回首页。从资源管理器用 ESI 打开 Markdown 会直接进入正文。
- **改名与编号。** 在独立题注段落写 `SchemeX`、`NMRX` 或 `TableX`，后面接名称。拖动图后，各系列按正文顺序编号。点「更新编号」可更新单个系列或全部系列，手写的 `Scheme 1a` 会保留。右键可选择 Figure、Scheme、NMR、Table、Chart 或自定义称呼。关闭自动编号后，占位符 X 可保留到 Markdown 和 Word 中，定稿时再统一处理。
- **从题注追溯数据。** 在新项目中，改题注名称会同步更新可编辑文件和该图独用的项目数据副本。仅移动图片时更新编号。`.rw/` 下的对象清单按当前题注列出可编辑图、归档数据和历史备份。ESI 为原始采集数据建立只读副本。采集源文件和已有历史备份保留原始内容。
- **按用途分享。** 保存 `.md` 时会在后台更新同名 `.docx`。如果 Word 占用文件，ESI 会重试，离开项目时可生成带 `(ESI)` 后缀的最新版，并保留审阅者改过的文件。给别人阅读可发 Word。用 AI 润色文字可发 Markdown。需要让对方改图或查看原始数据，可分享整个项目目录，包括 `.rw` 和 `Compound Archive`。
- **与 Word 往返。** 仍可手动导出 Word 或 PDF。Word 支持题注编号域、SI 页码、页眉、脚注、尾注和批注回复。从 Word 审阅稿导回时，会把修订后的正文及批注合并到 Markdown。从编辑器直接打印 PDF 时使用编辑区版式，省略项目页眉、页码和目录页码。[查看 Word 往返的已知边界](docs/VERIFICATION.md#word-往返的已知边界)
- **自定义界面。** 右键工具栏或进入「设置 → 自定义界面」，即可添加、隐藏或调整工具栏和右键菜单的命令顺序，也可只恢复某一区域的默认布局。「设置 → 快捷键」支持录入自己的组合键，同一 Windows 账户下的不同项目共用这些偏好。

### 安装

支持 64 位 Windows 10（1903 及以后）和 Windows 11，需要 .NET Framework 4.8 及 Microsoft Edge WebView2 运行时。需要编辑哪类原生图件，就在本机安装并授权对应的科研软件。写 Markdown 和自动生成 DOCX 无须另装 Markdown 编辑器或 Word。桌面版 Word 可用于更新域和通过 Word 导出 PDF。

从发布页下载 Windows ZIP，全部解压后双击 `install.cmd`。安装按当前用户进行，桌面和开始菜单都会生成快捷方式。旧版 **Research Workspace** 的设置会迁移到 ESI。若要默认用 ESI 打开 `.md`，在 Windows「设置 → 应用 → 默认应用」中选择 ESI。[安装指南](installer/README.txt) · [macOS 离线编辑器预览](mac/README.md#中文)

### 编译与测试

| 命令 | 用途 |
| --- | --- |
| `build.cmd` | 编译 C# 桌面程序和原生焦点组件。首次构建下载 WebView2 SDK 与 Zig 0.15.2。已有 Zig 时可用 `ESI_ZIG` 指定可执行文件。日志见 `build-logs/build.log`。 |
| `web\build-web.cmd` | 使用 Node.js 和已锁定版本的依赖，把 Milkdown 编辑器从 `web/src` 打包到 `web/editor`。日志见 `build-logs/build-web.log`。 |
| `make-package.cmd` | 在 `dist/` 生成 Windows x64 安装包。日志见 `build-logs/make-package.log`。 |

`build.cmd nostart debug` 可生成带调试符号的程序。把 `ESI_DEBUG_PROFILE` 设为测试目录的绝对路径，即可隔离设置和 WebView2 数据。`pwsh -NoProfile -Sta -File tests/export/roundtrip.ps1` 检查原始数据归档及 DOCX 读写。加 `-WithWord` 可测试桌面 Word、修订、批注及 PDF。浏览器测试使用 Node.js、Puppeteer 和 Chrome。

桌面代码位于 `src/`（C# 5、.NET Framework 4.8），编辑器位于 `web/`，Mnova 脚本位于 `scripts/rw_mnova.qs`。`tests/` 和 `docs/` 保存测试与验证记录，`installer/` 是安装脚本，`mac/` 是离线预览。`bin/`、`third_party/`、`build-logs/`、`work/`、`dist/` 分别用于本地构建结果、SDK、日志、测试项目和安装包。

### 许可证

ESI 原创代码采用 MIT 许可证。第三方组件沿用各自的许可证。下载 SDK 后，可在 `third_party/webview2/LICENSE.txt` 查看其许可证。[MIT 许可证](LICENSE) · [组件清单](web/THIRD-PARTY-web.md) · [第三方许可证](web/THIRD-PARTY-LICENSES.txt)
