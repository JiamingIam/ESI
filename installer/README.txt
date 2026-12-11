ESI - Editor Supporting Information 0.2.20-dev
Windows installation and first use
==================================

Requirements

Use 64-bit Windows 10 (1903 or later) or Windows 11 with .NET Framework 4.8 and the Microsoft Edge WebView2 Runtime. If setup reports a missing runtime, use Microsoft's Evergreen installer at https://developer.microsoft.com/microsoft-edge/webview2/.

ESI can write Markdown and generate a Word document on its own. To edit a native object, install and license its desktop application. Testing has included ChemDraw 20 and 26, MestReNova (Mnova) 14 and 15, OriginPro 2024 graph pages and Visio drawings. Microsoft Word is optional for writing and creating DOCX files. Desktop Word can update fields and export a PDF using Word's layout.

Install, upgrade or try the portable app

1. Download the Windows x64 ZIP from https://github.com/JiamingIam/ESI/releases. Extract the entire ZIP to a folder. The development build is unsigned.
2. Save open manuscripts and exit ESI before upgrading. Double-click install.cmd in the extracted folder. Setup installs for the current user in %LOCALAPPDATA%\Programs\ESI and adds desktop and Start menu shortcuts.
3. If your prior version was called Research Workspace, setup replaces the old shortcuts and app registration. ESI imports your settings on first launch. Reopen your existing project from Home.
4. For portable use, run app\ESI.exe in the extracted folder. To register ESI as an option for opening Markdown in Explorer, use install.cmd. Then select ESI for .md under Windows Settings → Apps → Default apps, or use Open with → Choose another app → Always on a Markdown file.

Write and share your first manuscript

- Choose a blank manuscript or the English SI outline on Home, or open a recent file. Save the Markdown to update the same-name .docx in the project folder. If Word is holding the file open, ESI retries and can write a separate “(ESI)” copy. Click the Word sync status at the bottom to select the generated file in Explorer.
- Use the left pane to open ChemDraw or Mnova. Copy a native figure and paste it into the manuscript. You can also drag an NMR acquisition folder, fid, .jdf or .mnova file into the editor. Double-click an editable figure to work on it, then choose Finish editing to refresh the manuscript and Word.
- Hold Ctrl + Alt over a ChemDraw reaction and double-click a compound to link it to its record and batch. In Spectrum archive, right-click the structure card to select it in the source drawing. The record shows formula, exact mass, molecular weight, isotope peaks and elemental analysis. Attach raw FID folders, processed files and previews to measurements such as ¹H NMR or ¹³C NMR. Use Insert into manuscript for the spectra you want to include in the SI.
- Import an Origin graph page (.oggu) or a Visio drawing (.vsdx or .vsd) from the file menu. Editing in OriginPro 2024 and Visio was verified with .oggu and .vsdx, including updates to the manuscript and the matching Word file.
- Under View → Workspace layout, place tools on the left or right and drag the divider to change their width. Choose Separate tool window to drag, resize or maximize it like a Windows window. On an extended desktop, choose the manuscript and tool displays separately or swap them. Closing the tool window redocks it. Placement across physical monitors, mixed scaling and hot-plugging still need hardware verification.
- Under Settings → Figures, set the default width for new ChemDraw pastes (5–100% of the manuscript width, initially 10%). Overlays start at 10% of the spectrum width. Right-click an overlay to enter a custom size.
- Use Settings to adjust styles, shortcuts and chemical subscripts and superscripts. Page setup controls paper size, orientation, margins, page numbering and headers. Insert footnotes from the Insert menu. Manual Word and PDF export remain available.
- When ESI exits, it saves the workspace and closes ChemDraw and Mnova sessions it started. Choose Release window before exiting to keep a tool open independently. More Windows features are in development.

Troubleshooting and removal

Logs are in %LOCALAPPDATA%\ESI\logs. Logs from Research Workspace are in %LOCALAPPDATA%\ResearchWorkspace\logs. For a bug report, include the steps to reproduce and the relevant log after checking its contents. Recovery files are in %LOCALAPPDATA%\ESI\recovery. Settings are in %APPDATA%\ESI\settings.json. The source repository includes the verification record in docs/VERIFICATION.md.

Run uninstall.cmd or choose ESI in Windows Settings → Apps to uninstall. Project folders are retained. You can choose whether to remove settings and logs. Research files are stored locally. Bundled component licenses and notices are in app\licenses.

=====================================================================

中文
ESI - Editor Supporting Information 0.2.20-dev Windows 安装与入门
=====================================================================

运行环境

使用 64 位 Windows 10（1903 及以后）或 Windows 11，需要 .NET Framework 4.8 和 Microsoft Edge WebView2 运行时。如果安装时提示缺少运行时，可从微软下载 Evergreen 安装程序：https://developer.microsoft.com/microsoft-edge/webview2/。

ESI 可以独立撰写 Markdown 并生成 Word 文档。要编辑某类原生对象，需在本机安装并授权相应的桌面软件。已测试的环境包括 ChemDraw 20 和 26、MestReNova（Mnova）14 和 15、OriginPro 2024 图页及 Visio 图纸。撰写正文和生成 DOCX 无须安装 Word。桌面版 Word 可用于更新域和按 Word 版式导出 PDF。

安装、升级或免安装试用

1. 从 https://github.com/JiamingIam/ESI/releases 下载 Windows x64 的 ZIP，全部解压到一个文件夹。开发版目前尚未签名。
2. 升级前先保存文稿并退出 ESI。双击解压目录中的 install.cmd。程序安装在当前用户的 %LOCALAPPDATA%\Programs\ESI 中，并创建桌面和开始菜单快捷方式。
3. 如果之前安装的是 Research Workspace，安装程序会替换旧快捷方式及应用注册信息。ESI 首次启动会迁移设置，可从首页打开原有项目。
4. 免安装试用可直接运行解压目录下的 app\ESI.exe。若要让 ESI 出现在资源管理器的 Markdown「打开方式」中，请运行 install.cmd。然后进入 Windows「设置 → 应用 → 默认应用」，为 .md 选择 ESI，也可在 Markdown 文件上右键选择「打开方式 → 选择其他应用 → 始终」。

写第一份稿件并分享

- 从首页新建空白文稿、选用英文 SI 提纲，或打开最近文稿。保存 Markdown 后，同一项目目录内会更新同名 .docx。如 Word 正占用文件，ESI 会重试，必要时另存带「(ESI)」后缀的副本。点击底部 Word 同步状态，可在资源管理器中直接定位生成的文件。
- 从左窗格打开 ChemDraw 或 Mnova。复制原生图件后粘贴到正文，也可把 NMR 采集目录、fid、.jdf 或 .mnova 文件拖入编辑器。双击可编辑图件继续改图，点「完成编辑」即可更新正文和 Word。
- 在 ChemDraw 反应图上按住 Ctrl + Alt，双击化合物并关联到档案和批次。在「谱图档案」内右键结构卡片，可在原图选中该结构。名称下方显示分子式、精确质量、分子量、同位素峰和元素分析。可在氢谱、碳谱等测量记录中添加原始 FID 目录、处理文件和预览图。需要在 SI 中展示的谱图，再点「插入到正文」。
- 可从文件菜单导入 Origin 图页（.oggu）或 Visio 图纸（.vsdx 或 .vsd）。已用 OriginPro 2024 的 .oggu 和 Visio 的 .vsdx 验证，改图后正文和同名 Word 都会更新。
- 从「视图 → 工作区布局」选择工具在左或工具在右，拖动分隔线即可调整宽度。选择「独立工具窗口」后可拖动标题栏移动，拖动边框缩放，也可最大化。使用扩展桌面时，可分别指定正文屏和工具屏，或交换两屏。关闭工具窗口会收回并排布局。跨物理屏幕、不同缩放比例与热插拔仍待实机验证。
- 在「设置 → 图片」输入新粘贴 ChemDraw 结构占正文的默认宽度，范围为 5%–100%，初始为 10%。叠加结构初始占谱图宽度的 10%，右键可输入自定义比例。
- 在「设置」中调整样式、快捷键或化学式上下标。「页面设置」可调整纸张、方向、页边距、页码和页眉。「插入」菜单可添加脚注。也可手动导出 Word 或 PDF。
- 退出 ESI 时会保存工作区，关闭由 ESI 启动的 ChemDraw 和 Mnova。如果希望工具继续独立运行，可先点「释放窗口」。Windows 版的更多功能正在开发中。

故障排查与卸载

日志位于 %LOCALAPPDATA%\ESI\logs。旧版日志在 %LOCALAPPDATA%\ResearchWorkspace\logs。报告问题时可附上复现步骤及检查过内容的相关日志。恢复文件在 %LOCALAPPDATA%\ESI\recovery，设置在 %APPDATA%\ESI\settings.json。源码仓库中的 docs/VERIFICATION.md 记录了测试方法与结果。

双击 uninstall.cmd，或在 Windows「设置 → 应用」中选择 ESI 卸载。项目文件夹会保留，可以自行选择是否同时清除设置和日志。研究文件存储在本机。随包第三方组件的许可证和说明位于 app\licenses。
