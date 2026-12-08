ESI - Editor Supporting Information 0.2.19-dev（开发版）安装说明
=====================================================================

这是什么
--------
ESI（Editor Supporting Information，原名 Research Workspace）：左边放你电脑上真实的 MestReNova（Mnova）/ ChemDraw
窗口，右边是一份所见即所得的文档（保存为 Markdown，可以导出 Word / PDF，也能把 Word 里的修订和批注导回）。
文档里的每张图都可以双击回到 Mnova / ChemDraw 里再编辑。

需要
----
- 64 位 Windows 10（1903 以后）或 Windows 11
- .NET Framework 4.8（Windows 自带）
- Microsoft Edge WebView2 运行时（Windows 11 自带；Windows 10 一般也有。没有的话安装程序会提示，
  到 https://developer.microsoft.com/microsoft-edge/webview2/ 免费安装 “Evergreen Bootstrapper”）
- 可选：MestReNova（已验证 14、15）、ChemDraw（已验证 20.0、26.0）——用你自己的正版授权；没有装也能写文档
- 可选：Microsoft Word（导出 Word 不需要 Word；目录页码、导出 PDF 用 Word 做得最好）

安装（不需要管理员权限）
------------------------
1. （建议）右键这个 zip → 属性 → 勾选 “解除锁定 / Unblock” → 确定。这样 Windows 不会反复提示 “来自网络的文件”。
2. 右键 zip → 全部解压缩。
3. 打开解压出来的文件夹，双击 install.cmd。
   如果出现 “Windows 已保护你的电脑”：点 “更多信息” → “仍要运行”（这个程序没有数字签名，所以 Windows 会提醒一次）。
4. 装好后桌面和开始菜单都有 “ESI - Editor Supporting Information”。程序装在 %LOCALAPPDATA%\Programs\ESI。
   以前装过 Research Workspace 的：它会被自动替换（旧的快捷方式和 “设置 → 应用” 里的旧条目会删掉），
   设置（上次的项目、窗口、快捷键、样式）第一次启动时自动带过来。你的项目文件夹不受影响，照常打开。

双击打开 Markdown
-----------------
安装后，进入 Windows“设置 → 应用 → 默认应用”，搜索 .md，选中 ESI - Editor Supporting Information 并确认。
也可以右键一个 .md 文件，选择“打开方式 → 选择其他应用”，选 ESI 并选择“始终”。ESI 已经运行时会在当前窗口打开所选稿件。

不安装、直接试用
----------------
解压后直接双击 app\ESI.exe 也能运行（不建快捷方式、不在 “设置 → 应用” 里登记）。

第一次使用
----------
- 反应图上按住 Ctrl + Alt，双击某一结构，选择化合物及本次使用的批次。点击左侧「谱图档案」可在写稿时按结构查找氢谱、碳谱和 LC–MS。右键目录里的结构可在 ChemDraw 原图中选中它。名称下方显示所选结构的分子式、精确质量、分子量、同位素峰和元素分析。原始 FID 目录、积分文件和预览图可拖入测量记录，需要收入 SI 时选择「插入到正文」。
- 「视图 → 工作区布局」支持专注写作、单屏并排和双屏写作。将 Windows 显示模式设为“扩展”，即可选择工具屏。
- Visio 图纸（.vsdx、.vsd）和 Origin 图页（.oggu）可以通过文件菜单插入。编辑需要对应的 Windows 桌面版和许可。已用 OriginPro 2024 的 .oggu 和 Visio 的 .vsdx 验证改图后正文和自动 Word 副本都能更新。
- 在首页打开项目，或选择空白项目、英文 SI 提纲开始写作。已打开文档时可通过“文件”菜单新建。项目文件夹包含正文 .md、自动更新的同名 .docx，
  以及谱图、结构、图片和原始数据。Word 占用同名文件时，ESI 会重试，必要时另存带 “(ESI)” 后缀的最新版。
  点击底部“Word 已同步 · 查看文件位置”可直接在资源管理器中选中本次生成的 Word 文件。
- 左边点 “Mnova” / “ChemDraw” 把软件放进来；在软件里 Ctrl+C，到右边 Ctrl+V 插入图；也可以把 NMR 数据（fid、实验文件夹、.jdf、.mnova）
  直接拖到文档里。双击图回到左边编辑，改完点 “完成编辑”（或点正文别处）。
- 在「设置 → 图片」可输入 ChemDraw 结构粘贴到正文的默认宽度（5%–100%，可含小数，初始为 10%）。叠放到谱图时默认占谱图宽度的 10%。右键选择 “自定义…” 可调整。
- 退出 ESI 会先保存工作区，再关闭 ESI 启动的 Mnova 和 ChemDraw。点击 “释放窗口” 可以在 ESI 退出后继续独立使用该工具。
- 右上角齿轮：样式（正文 / 标题 1-6 的字体、字号、加粗、颜色、对齐、间距）、快捷键（自定义）、化学式（输入时自动上下标）。
- 导出 → Word：生成 .docx（图是可以再编辑的对象 + 题注 + 目录）。
- 文件 → 页面设置：纸张、方向、页边距、页码（1, 2, 3 或 S1, S2, S3）、页眉；插入 → 脚注：导出成 Word 的脚注。

出问题时
--------
日志在 %LOCALAPPDATA%\ESI\logs（每天一个 esi-日期.log；改名前的日志还在 %LOCALAPPDATA%\ResearchWorkspace\logs）。
报告问题时，请附上当天的日志和复现步骤。源码包中的 docs\VERIFICATION.md 记录了已验证的功能和测试方法。
未保存文字的备份在 %LOCALAPPDATA%\ESI\recovery。
设置在 %APPDATA%\ESI\settings.json。

卸载
----
双击 uninstall.cmd，或 设置 → 应用 → ESI - Editor Supporting Information → 卸载。你的文档和项目文件夹不会被删除；
设置和日志会问你要不要一起删除（默认不删）。

隐私
----
研究数据只在你的电脑上；程序不上传任何东西，也不联网（WebView2 只显示本地页面）。

第三方组件
----------
app\licenses 里：WebView2 SDK 的许可证（微软）、编辑区用到的开源组件清单（Milkdown、ProseMirror、KaTeX 等）。
Mnova、ChemDraw、Origin、Visio 和 Word 需要各自厂商的软件及许可。


ESI - Editor Supporting Information 0.2.19-dev (development build) - installation

Set the default width of new ChemDraw pastes under Settings → Figures (5–100% of the manuscript width, initially 10%).

Compound archive: hold Ctrl + Alt over a ChemDraw reaction and double-click a structure to link the compound and batch. Select Spectrum archive in the left tool pane to browse structures and add measurements. Right-click a structure card to select it in the original ChemDraw drawing and view the five Analysis fields under the record name. Drop raw data folders, processed files and previews into a measurement. Choose Insert into manuscript to include the selected spectrum in the SI.
-----------------------------------------------------------------------------------------
Formerly "Research Workspace". Needs 64-bit Windows 10 (1903+) or 11, .NET Framework 4.8 and the Microsoft Edge
WebView2 Runtime. Install: unblock the zip (Properties > Unblock), extract it, double-click install.cmd (per user,
no admin rights; installs to %LOCALAPPDATA%\Programs\ESI with desktop and Start menu shortcuts and replaces an
installed Research Workspace, whose settings ESI takes over). If SmartScreen says "Windows protected your PC", choose
More info > Run anyway (the program is not code-signed). Without installing: run app\ESI.exe. Uninstall: uninstall.cmd
or Settings > Apps. Logs: %LOCALAPPDATA%\ESI\logs. Nothing is uploaded; research data stays on your computer.
To open .md files with ESI by default, choose ESI for .md under Windows Settings > Apps > Default apps.
