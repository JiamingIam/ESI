# ESI Windows verification record

The results below identify the release, the tests that ran, and the cases that still require hardware verification. Older entries describe the behavior of that build. [中文记录](#中文)

## 0.2.20-dev Windows workspace layout

- In a real ESI window, selecting left or right swapped the tool and manuscript panes, preserved the current draft and tool width, and kept the editor in its normal reading direction. The selection survived a settings reload.
- The detached tool window exposed a native Windows resize handle. Changing its bounds, refreshing the layout, maximizing it, redocking, detaching again and restoring it retained the chosen normal size and position. Redocking from a narrow manuscript left both panes usable.
- On one physical display, ChemDraw and Mnova were each tested in two workflows: resizing a detached tool window and swapping panes during an active edit. The native frame matched the tool pane, the manuscript loaded the edited preview, and the automatic DOCX contained matching preview and editable-object bytes. Windows reported no foreground takeover by the corresponding scientific application during the measured saves.
- A missing tool display fell back to the split view. A geometry test covered a display with a negative origin. Placement on two or three physical displays, mixed display scaling, and unplugging and reconnecting during an edit still require hardware verification.

## 0.2.19-dev Windows release checks

| Area | Method and result |
| --- | --- |
| Editing and figure names | The packaged editor passed 612 checks across 13 browser suites covering figure copies, caption numbering, tables, formatting, shortcuts, protection and undo. New Mnova figures received NMR captions. Source-file references survived renaming, saving and reopening. |
| Compound and NMR archive | A real ChemDraw reaction was pasted into a manuscript. One compound was selected and its Analysis values, first-saved thumbnail and right-click navigation were checked. A processed Mnova spectrum and raw FID data were archived. Reopening preserved the batch, measurements, index and manuscript links. Structure bytes were transferred through a process pipe. |
| Native figures and Word | Real edits in ChemDraw, Mnova, Visio and Origin appeared in the manuscript and the matching Word file as updated previews and editable objects. An independent Origin session read the changed graph label from the Word object. All 155 Word, project-data and import/export checks passed, including revisions, comments, footnotes, endnotes and PDF. |
| Installation and removal | A Windows installation-directory lock was reproduced. Tests covered first install, in-place upgrade and fallback when files were busy. Uninstall tests checked the contents of sample manuscripts and FID files placed in the program directory and a subdirectory. Upgrading the test PC from 0.2.18-dev with the release ZIP produced the expected SHA-256 for all 19 program files. |
| Startup and displays | Tests covered Home, recent files, the English and Chinese toolbars, saved preferences, and focus during Mnova saves in side-by-side and detached layouts. Windows reported one active display in this session. Placement across two physical displays, mixed display scaling and hot-plugging still need an on-device test. |

## 0.2.15-dev OriginPro 2024 and Visio

- **Origin recognition.** The previous build reported an unknown object when importing an `.oggu` graph. This Origin installation registered the graph class in the 32-bit registry view while running `Origin64.exe`. The fix checks both views and identifies the running application.
- **Origin and Word.** A four-point graph was imported, reopened from ESI and relabeled in OriginPro 2024. The new label appeared in the manuscript preview and in the vector preview in the automatic Word copy. A separate Origin session read the label from the embedded native graph. The object was also opened and edited directly in desktop Word using a test copy.
- **Visio and ChemDraw.** Using the assembly extracted from the release ZIP, a Visio label and ellipse were edited in a real `.vsdx` and a ChemDraw atom was changed. ESI and Word received the updated previews and editable objects.
- **Workspace and focus.** Mnova edits were saved with the manuscript focused while Windows foreground events were monitored. Side-by-side and detached-window runs passed. The intermittent focus change seen in the preceding release warrants observation during longer sessions. Writing-only mode, detaching and returning tools, and fallback when the tool display was unavailable passed. Only one display was active. Physical placement, mixed scaling and hot-plugging were pending.
- **Round trip and package.** All 155 checks in `tests/export/roundtrip.ps1 -WithWord` passed using PowerShell 7, including shapes, notes, revisions, comments, Word Save As and PDF. An earlier Windows PowerShell 5.1 run stalled during a background Save As and its temporary Word instance was closed. The extracted package passed its manifest check. ZIP SHA-256: `815CBF6AABCB6E85403517F14D1EC8A4E5574DCD617E741152D2450653ACB21F`.

## 0.2.14-dev Windows layouts, native edits and Word

- Side-by-side, writing-only, detaching, redocking and single-display fallback were exercised in real Windows application windows. Two-display placement, scaling and hot-plugging were pending.
- Changing a ChemDraw atom and a Mnova annotation updated the manuscript preview and the embedded previews and native data in Word. Visio text edits and a new ellipse were recovered from the Word object after importing a `.vsdx`. The older `.vsd` format had no separate hardware test.
- Desktop Word identified all three embedded object types. The desktop Word suite passed 155 checks. Windows reported a brief Mnova focus change in the combined run. Follow-up side-by-side and detached tests did not reproduce it.
- The Origin graph workflow was present, but the 0.2.14-dev test PC had no runnable Origin installation. The later 0.2.15-dev record documents the OriginPro 2024 test.
- The archive passed its installation manifest check. `ESI-0.2.14-dev-20261205-win-x64.zip` SHA-256: `653C0042FFDA3D3F6D8F7C3792FC24540478C677F6CFA402B2F1DC7FD640D88E`.

## 0.2.13-dev Windows Home

- Launching with old settings showed a full-window Home page and the old project in the recent list. Its directory still contained only its original Markdown. Returning Home after typing saved the current text. A second launch with a path opened a same-named manuscript in a different directory with a Chinese name. The File menu also returned to Home.
- Migration, a ten-file limit, case-insensitive deduplication, order, persistence and removing all recent entries were tested. The original files survived removal from history.
- The extracted build passed WebView2 startup and toolbar tests at 150% scaling. All 92 browser checks passed, including empty lists, keyboard opening, both interface languages and read-only files. The package manifest passed. After upgrading the test PC from 0.2.12-dev, installed hashes matched the package and Windows UI Automation found the visible recent-manuscripts heading after launch through the existing shortcut.

## 0.2.12-dev caption series and customization

- With automatic numbering off, updating only Scheme left the other X placeholders and a manually typed 1a intact. Updating all numbered each series independently. The rename dialog and context menus accepted built-in and custom labels. An image labeled Table kept its own caption beside a real table. Deleting a table removed its custom title. A fresh profile recognized custom labels in shared Markdown.
- A DOCX containing LC-MS numbering and a pending custom table caption retained the text, series and title association on import. Dragging, hiding, adding and resetting toolbar or context-menu commands was checked at editor widths of 300 and 1100 pixels and after a language change.
- Fresh WebView2 processes restored command positions, visibility and a shortcut with three modifiers plus a digit from disk in both Debug and packaged builds. Both language toolbars were visible at 150% scaling. The ZIP manifest passed. Four editor test groups passed 57, 56, 89 and 83 checks. Word and project files passed 136.

## 0.2.11-dev caption numbering and data names

- Mixed `schemeX`, `scheme 1a`, `NMRX`, `TableX` and `Figure SX` captions retained separate sequences across save and reopen. Manual labels, prose references, inline code and bold names survived. Clipboard images, Mnova objects and file imports received the expected series. Reordering kept the name with the object and the number with its new position. New tables received editable titles and existing titles were reused.
- In the packaged WebView2 and a separate Debug build, renaming, dragging and immediately saving preserved the editable file, project structure original and dedicated raw-spectrum copy under the name. Acquisition originals and historical backups kept their bytes. Object-index links resolved from the index directory.
- DOCX used separate Word SEQ fields and plain text for 1a. Import preserved the caption order, numbers and names. The package manifest and both language toolbars passed checks at 150% scaling, including an editor narrowed to 200 logical pixels. Editor groups passed 57, 56 and 89 checks, with 135 Word and project-file checks.

## 0.2.10-dev opening Markdown from Windows

- The per-user registration scripts were tested in an isolated registry branch. Windows `SHAssocEnumHandlers` listed ESI and the correct executable for `.md`. Registering repeatedly and uninstalling preserved other handlers and the existing default.
- Explorer opened paths with spaces and Chinese characters. A second `.MD` opened in the original minimized window, restored it, produced the correct companion Word file and closed the forwarding process. Reopening the same manuscript kept unsaved editor state. Switching manuscripts saved the current text. A modal operation prompted the caller to retry later.

## 0.2.9-dev student writing workflow

- Canceling a new blank project returned to Home. Creating an English SI outline through the file dialog produced four sections in Markdown and Word. Home guidance appeared only on Home.
- After an external Word edit, saving Markdown and clicking the sync status selected the newly generated Word copy in Explorer and preserved the externally edited version. At this version, closing and reopening the app restored the last manuscript in a project, including its title and Word path. Older project-directory entries continued to open. Version 0.2.13-dev introduced the recent-files Home described above.
- Maximizing, narrowing the editor to 200 logical pixels and restoring it at 150% scaling kept all toolbar buttons and style-menu targets accessible in both languages. The Windows ZIP passed these workflows plus 211 editor checks and 130 document and raw-data checks.

## 0.2.8-dev editor toolbar

In 0.2.7-dev at 175% scaling, the loaded editor overlapped the Windows menu by 56 physical pixels and hid the first formatting row. The new packaged build aligned both the loading view and editor with the menu edge at a zero-pixel gap. Maximized, restored and 200-logical-pixel layouts kept the toolbar visible in both languages. Color, export and settings commands wrapped when necessary. WebView2 pointer input opened the paragraph style menu in all three states. The regression test is `tests/windows/ToolbarLayoutTest.cs`.

## 0.2.7-dev closing tools, structure width and startup

- Process IDs and start times confirmed that ESI closed the Mnova and ChemDraw sessions it started. Independently launched and manually released ChemDraw sessions remained open. A saved Mnova page annotation survived quitting ESI and reopening in a fresh process. Quitting during tool startup closed the session after initialization.
- New ChemDraw structures defaulted to 10% in the manuscript and on spectra. Visual dimensions, Markdown, Word and reopen were checked. Cold-start docking for Mnova went from about seven seconds to 3–3.4 seconds. Neither tool produced an unsolicited foreground switch during the measured cold-start and save runs. Three switch, minimize, restore and release cycles passed.
- The Debug build opened a separate Markdown, generated a same-name Word file with matching text and exited. Thirteen editor suites passed 578 checks, plus 127 DOCX checks. The intact package passed integrity verification and a deliberately changed copy of its native component was detected. The packaged component matched the one tested.
- The test PC ran Windows 11 at 175% scaling, Mnova 15.0 and ChemDraw 26.0. The left pane showed tool startup progress and the right pane showed the editor loading state.

## Docking and spectrum page test plan

| Scenario | Inspection and acceptance condition |
| --- | --- |
| Window bounds | Open real objects, resize, maximize, restore and drag the divider. Compare the native window and left pane on screen. The settled difference must stay within two pixels, with tool selection, Finish editing and Release window accessible in a narrow pane. |
| Spectrum page | Open a real Mnova page in a narrow pane, maximize and shrink it, then set a manual zoom. Fit-page should track available space while the user's manual zoom persists across resizes. Compare peaks, spectrum range and modification state. |
| Switching and release | Dock both tools, switch tabs, minimize and restore repeatedly, then release one. Check selected tab, native title bars and ownership, and access to other windows. |
| Save focus | Start with ESI in front, cold-start Mnova, edit and save, then reopen and save again. Monitor Win32 events and sample the foreground. Startup and saves should cause zero unsolicited changes, explicit editing should receive keyboard focus, and reopened data should include the edit. |
| Debug and package | Open an isolated project in the new build. Check native saves, matching Word files, package integrity, placement code and fit-page behavior. Record outstanding cases with the release. |

### 0.2.6-dev focus and two docked windows

Focus protection covered ESI-initiated Mnova startup and native-object saves. It matched the launched thread and its splash/main windows during startup, and the docked native window during saves. Mouse activation and explicit editing could take focus. Mnova handled its own document and licensing prompts.

On Windows 11 at 175% with Mnova 15.0 and ChemDraw 26.0, starting with ESI in front produced zero unsolicited native foreground events during either cold start, a ChemDraw save, or both Mnova saves. An annotation survived save and reopen. Native bounds matched the pane with zero-pixel error after resizes, maximizing, divider drags and taskbar restores. Three two-tool switch, restore and release cycles passed. Mnova fit-page resized, and manual 100% kept its canvas width.

The editor passed 86 checks including 10%, 23%, 23.5% and 115% overlays, undo, reopening and Word export. Markdown/DOCX passed 127 file-level checks. The debug build generated the expected Word file and exited. Package validation identified a modified focus component and confirmed that the original matched the hardware-tested build.

### 0.2.5-dev startup changes

ESI waited for Mnova initialization before docking, including a second click while its main window existed but its helper was still busy. Showing and positioning the hidden window used one operation. An already active document skipped redundant activation.

On Windows 11 at 175%, resizing, narrow panes, maximizing and taskbar restore produced zero-pixel error in both tools. Three tab-switch, restore and release cycles passed. Mnova fit-page and manual 100% were checked against sample count, peak count and axis bounds. Explicit editing received keyboard focus. A real annotation survived a native save. The Word file suite passed 127 checks. The debug app generated the companion Word and exited. Package verification detected a modified editor file.

Win32 listeners recorded two Mnova foreground events on cold start, with a longest sampled interval of about 23 ms. The two save-and-close switches lasted about 282 ms and 226 ms. Headless Mnova ran scripts but provided no editable docking window. The focus acceptance condition remained open in this release.

### 0.2.4-dev hardware results and open cases

- At 3840 × 2160 and 175% scaling on Windows 11, real ChemDraw 26.0 and Mnova 15.0 objects aligned with the left pane within about 0.10–0.23 seconds and settled with zero-pixel error after resizing, dragging, maximizing or restoring. Narrow-pane controls remained accessible.
- Mnova opened in native fit-page mode and resized with the pane. Manual 100% held its scale after maximizing. Sample count, peaks, axis bounds and document modification state were checked before and after zoom. Three two-tool switch and restore cycles preserved selection and window ordering. Releasing ChemDraw restored its title bar and owner while Mnova remained docked.
- With nonactivating Mnova startup, the longest sampled cold-start switch was about 0.64 seconds, about 0.99 seconds total. The longest switches on two saves were about 0.02 and 0.31 seconds. Focus returned to ESI. This release still needed verification of zero unsolicited switches, other Mnova versions, the classic UI and cross-display scaling.
- The Debug build opened a separate manuscript in WebView2, generated matching Word text and exited. Word passed 127 checks. Mnova script tests covered delayed requests, active-document changes, restoring the ribbon in a narrow pane and punctuation in captions. Package validation detected a modified editor resource.

## 0.2.3-dev acceptance plan

- Enter 10%, 23%, 23.5% and 115% for a structure overlaid on a spectrum. Undo, save and reopen. The visible width relative to the spectrum, decimal value and exported DOCX size should agree.
- Cold-start ChemDraw and Mnova separately, double-click an object to edit, then finish editing. Monitor real foreground events. ESI should keep focus through startup and saves, explicit editing should route the keyboard to the docked tool, and the native object should reopen with its edits.
- Create a project, save with Ctrl+S, switch projects or exit immediately. Repeat with Word idle or locking the companion. Check the manuscript, same-name Word, resource directories, latest fallback copy, preservation of reviewer edits and three-way merge baselines after backup rotation. Exercise manual Word and PDF export and Word reimport. Existing projects keep their directory layout. Check the Word status at the bottom of ESI.
- Run editor and export regressions, debug with a separate profile, review and retest fixes, build the x64 package and verify its manifest in an isolated directory. Record outstanding hardware cases in the release notes.

### Hardware results on December 2, 2026

The browser suite passed 568 checks plus nine formatting-mark-order checks. The Debug app loaded Markdown, generated Word and exited. WebView2 tests covered generating a same-name Word, retrying a released lock, retaining reviewer edits and saving the last change before switching or exiting. Word preserved native spectrum and overlay objects and adjacent bold text.

Desktop Word opened, changed and saved the automatic copy. ESI reimported the changes. All 146 export and round-trip checks passed, including Word PDF. In-place and Save As review copies kept their baselines after snapshot rotation. A concurrent-write rollback kept both Word versions and a separate recovery baseline, including when Word still locked the newly published file. If final synchronization failed, the user could stay in the project, unlock the file and retry.

No ChemDraw focus grab was sampled on cold start or save/close. Both docked tools accepted explicit keyboard editing and saved the intended embedded document. Mnova waited for its startup helper even if the main window was already visible. Mnova focus was still open at that point: the longest cold-start switch was about 1.81 seconds and finishing an edit took focus for about 0.11 seconds. The test recipe was to close Mnova and measure cold start, warm start and save separately. The Windows x64 package passed integrity checks and rejected a corrupted editor-resource copy.

## 0.2.2-dev Windows verification

### Desktop, editor and acquisition data

- The Windows 11 x64 Debug build loaded WebView2, opened an isolated project and exited with no unhandled exceptions. Twelve suites passed 560 checks across objects, formulas, tables, layout, search, comments, notes and Word merge conflicts, including range comments after captioned spectra with overlays and text in an image paragraph. Nine formatting-mark-order checks and 107 chemical-formula cases also passed.
- On a spectrum, the 30% and 15% options immediately resized a ChemDraw overlay and its frame. Chrome checked undo, redo and output dimensions. WebView2 autosave retained 15% after reopen. Mnova saved and closed the same document after a caption edit. Script cases covered failed activation, identical names, failed saves and changes after saving. The fallback simulation closed only the uniquely matched document it had opened.
- Real ChemDraw source and PNG locks tested refresh after unlock, short retries during paste, insert and finish-editing, and exact PNG and EMF bytes after reopen. WebView2 declined a copy while the native source was locked, then created an independent editable copy after unlock. Locking Markdown blocked autosave until Ctrl+S after unlock. A real DOCX image import rolled back on a locked manuscript and committed text and image together on retry. Chrome checked prepare, cancel and confirm, undo from the search bar and changing the copy key during a drag.
- Bruker, Agilent/Varian and JEOL archive tests verified read-only copies, full dataset contents and copying again after parameter or primary-file changes. Raw-data paths containing semicolons survived reopen. Older string records remained readable. Windows PowerShell 5.1 rebuilt and replaced a same-day ZIP. Setup verified the intact package and detected both an executable-only package and a corrupted editor file.

### Word text, notes and editable objects

- Accepting paragraph-mark deletion revisions in body text and table cells preserved the order of standalone formulas and images. The editor decoded WebP to PNG. A tagged object whose preview was replaced in Word retained its original and offered a separate import of the Word image. Older exports without hashes compared preview bytes to avoid duplicates. A fallback DOCX retained native objects after a background Word update failed.
- Desktop Word 16.0 opened a test export, added footnotes, endnotes, comments and revisions, and saved it for ESI reimport. Note IDs, links, replies, commented hyperlinks and PDF were checked. Newly added notes had short numbers. A real multiline footnote kept paragraphs and internal line breaks across two round trips. Initial hyphens and numbers after line breaks stayed text.
- Footnotes and endnotes lacking paragraph IDs kept their identities through unrelated edits and Word-generated IDs. Tests before and after Word supplied IDs kept each note and its number. Identical references in different sections or differently formatted neighboring paragraphs remained independent in either import order. Identical adjacent additions were inserted once. Changes to plain text or bold formatting merged together or in stages. Conflicting formatting preserved the local format and reported the conflict.
- When a changed note lacked an ID and its review copy could not be identified, ESI preserved the original reference and definition and recorded Word's text beside it. Old Markdown, local moves and reimport after reopening were tested. With stable IDs, Word-only edits updated the existing note, and identical reimport reported no change. Browser cases covered local-only changes, matching edits and one conflict for divergent edits.
- Identical text inserted ahead of a bookmarked reference preserved the locally adjusted note, including a move between differently formatted paragraphs. Comments at a move's source and destination survived. Independent moves of adjacent notes merged. Different destinations for the same note preserved the local reference, marked a conflict and allowed unrelated Word edits. Reimport, a language switch, a reply and save/reopen preserved a single reference and conflict. A newly changed destination produced a new warning.
- A real ChemDraw Word import matched its OLE data, native file, preview and metadata. An external Markdown save during a multi-object import canceled prepared ChemDraw, Mnova and regular image changes. Synthetic tests covered three-way comparison, file locks, final text-check rollback and recovering a late external save. An old export without native-version metadata preserved the local and Word versions. Repeated imports reused the correct Word copy. Editing the copy locally preserved it and produced one accurate Word copy for reuse. Tests also covered locally moving the copy and undoing before reimport.

### Autosave, recovery and PDF

- WebView2 printed the current project and layout. Another project with identical text, a layout change or a translated table of contents invalidated a stale print request. Autosave tests covered external saves before and during a conflict prompt, valid long filenames and deep backup paths. Backup 31 kept the latest 30 periodic copies plus conflict backups. Changing language during an external-edit check preserved the selected version and backed up the external draft. The contents, page breaks, slash menu, selection and note prompts updated while undo history survived.
- Where the backup directory was unwritable, ESI still saved atomically and kept periodic/conflict backups beside the manuscript as `.rwbak`. Tests checked writes, restoration and rapid saves. An exclusive `FileShare.None` lock reduced the wait before failure from 29.35 to 1.27 seconds. The original survived and temporary files were cleared. Unlocking allowed a later save or a retry within the same operation.
- A write between preflight and atomic replacement and a lock immediately afterward still yielded a conflict after only one replacement when the lock was short. A persistent lock kept both versions and allowed undo to be saved. Reopening reported the unconfirmed external draft again, and confirmation archived it before saving the chosen text.
- A lock after selecting the external draft preserved the choice and marker. Reopening displayed that choice even with the manuscript locked. Unlocking and switching projects wrote it and archived the conflict. New outside edits raised a new conflict. A real watcher prompted about an unsaved undo and could write it back.
- If an edited choice was saved but archiving was locked, reopening recognized the already saved text after unlock. Restoring an older file from another editor prompted for a new conflict. Backup rotation used UTC last-write times. Backups named under Gregorian, Thai Buddhist, Japanese and Republic of China calendars were tested with changed creation times. Two locales kept the newest 30 periodic backups plus conflict and unrelated files.

### Word images, captions and moves

- Desktop Word Save As after unrelated text edits preserved note and image identities. Tests covered moves, caption changes, deleted neighboring paragraphs, deliberate duplicates, unchanged reimport and genuine Word deletions. For two images sharing an old ID, export recorded occurrence positions. Swaps, a local deletion versus a Word replacement, neighboring order and repeats were checked. Unique anchors allowed text on both sides of an inline image to merge. Ambiguous positions preserved the local layout and reported a conflict. Real Word and WebView2 imports kept both image references and the edited caption.
- Identical images without `anchorId` kept separate IDs after unrelated changes and after Word supplied anchors. Tests covered added anchors, changed drawing numbers, reimport of anchorless files and adjacent text edits. Separate review copies reusing a drawing number retained their distinct images. Added anchors updated only matching IDs. Matching replacements from both sides set a baseline for the next Word-only update.
- Replacing a PNG under the same Word drawing ID updated one image. Unchanged reimport preserved the accepted replacement and its local caption, including reimport of the original export. Concurrent replacements preserved the local image and recorded the Word path. A regression reproduced the previous overwrite on the old build.
- Real DOCX and WebView2 tests kept a locally edited image in place and stored a conflicting Word replacement separately. Repeat import reused it. Unreadable local images kept their references and unchanged local images accepted Word replacements. Export hashed the bytes actually embedded. A locked or changed source path could use an alternative that later imports reused.
- Pasting a Word image assigned an independent ID to the copy. Pre-existing duplicate IDs preserved local images and reported a conflict. Relative paths with `./` and encoded spaces matched export hashes. Directories occupying proposed filenames were skipped. A Word move plus replacement of a duplicate-ID image kept both local positions, raised the warning only once, and merged unrelated text.
- Recording each duplicate's paragraph position let text on either side merge independently and preserved a previously imported image later moved locally. Unchanged duplicates beside ChemDraw references stayed in place. A new paragraph before an image and rewritten text on both sides kept their relative order. Chrome drag events used Ctrl at drop time. Holding Ctrl at drop created a copy with a fresh ID. Releasing it before drop moved the original.
- After re-export, different moves on both sides preserved the local position and warned on first import only. A Word-only move included the local inline caption. Tests covered reorder, insertion and reorder in the same gap, order across merge regions, repeated imports and independent or conflicting moves. Nearby text could be inserted, rewritten, merged or deleted at the destination. Inline descriptions followed their image paragraph, and standalone captions merged as text.

## Word round-trip limits

Markdown is the manuscript format. Merged Word cells import as ordinary cells. Complex wrapping, text boxes, multi-section layouts and changes to headers or page-number styles need additional support. ESI merges the resulting text after revisions are accepted. Individual accept/reject actions and Word's revision history have no ESI representation.

Re-editing native Mnova and ChemDraw objects uses the respective licensed desktop application. The Windows package ships ESI and its runtime components. Installation on Windows 10 and additional PCs still needs repeat testing.

## macOS preview

The offline preview passed Markdown open, edit and download tests in Chrome on Windows with zero external requests. Mac hardware testing and a complete desktop port remain pending. [Preview guide](../mac/README.md)

## Reproducing the checks

- Build the Windows app, close desktop Word, then run `pwsh -NoProfile -Sta -File tests\export\roundtrip.ps1 -WithWord` in PowerShell 7.
- Browser tests use Node.js, Chrome and `puppeteer-core`. Install `puppeteer-core` under `tests/web` and set `CHROME` to the Chrome executable. Most scripts take the absolute path of `web/editor` followed by an isolated temporary project path. With only the first argument, `pagetest.js` creates its own project.
- Run `node tests/web/fm27.mjs` for chemical formulas, `node tests/web/mnova-fallback-test.cjs` for simulated Mnova fallback, and `node tests/web/previewtest.js <dist/ESI-macOS-editor-preview.html>` for the offline preview.

---

## 中文

## 0.2.20-dev Windows 工作区布局

- 在实际 ESI 窗口选择工具在左或在右，确认换边后保留当前正文、阅读方向和工具宽度。重读设置后仍保留选定的左右顺序。
- Windows 将独立工具窗的右下角识别为可拖动的缩放边框。调整尺寸后刷新布局、最大化、收回、重新分离并还原，均保留所选的正常位置和尺寸。正文窗口收窄后再收回工具，两个窗格均可使用。
- 在一块物理屏幕上分别用 ChemDraw 和 Mnova 实测两种流程：缩放独立工具窗，以及在原生图件编辑过程中交换左右窗格。原生窗口边界贴合工具区，正文显示修改后的图。自动生成的 DOCX 中，预览和可编辑对象的内容均与新图一致。两款软件在相应的保存测试中均未抢占前台。
- 工具屏不可用时回退至单屏并排，坐标测试覆盖了位于主屏左侧的负坐标屏幕。两块或三块物理屏幕之间的实际摆放、不同缩放比例，以及改图过程中拔插重连，仍待实机验证。

## 0.2.19-dev Windows 发布回归

| 范围 | 检查方法与结果 |
| --- | --- |
| 编辑和改名 | 从安装包加载编辑器，13 组浏览器测试共通过 612 项检查。涵盖图谱复制、题注编号、表格、格式、快捷键、保护与撤销。Mnova 新图使用 NMR 题注，改名后的源文件标记在保存、重开后保持一致。 |
| 结构档案 | 把真实 ChemDraw 反应图粘进正文，选中其中一个化合物，核对 ChemDraw 分析、首次保存的缩略图和右键定位。归档 Mnova 文件及原始 FID，重开后检查批次、测量、索引与正文引用。用过的结构字节通过进程管道传递。 |
| 科研软件与 Word | 实际修改 ChemDraw、Mnova、Visio、Origin 图件，核对正文与同名 Word 中的新预览和嵌入对象。独立 Origin 会话从 Word 对象读回修改后的图内标注。Word、项目数据和导入导出回归共通过 155 项，包括修订、批注、脚注、尾注和 PDF。 |
| 安装和卸载 | 重现 Windows 占用安装目录，验证首次安装、原地升级和文件占用时的回退。卸载测试在程序目录及其子目录放入模拟手稿和 FID，并核对两者的内容。用发行 ZIP 将本机从 0.2.18-dev 升到 0.2.19-dev，核对所有 19 个程序文件的 SHA-256。 |
| 显示与启动 | 测试首页和最近文档、中英文工具栏与设置持久化，以及 Mnova 单屏和分离窗口的保存焦点。这次 Windows 测试会话只报告一块活动屏幕，双物理屏幕和不同屏幕缩放仍需现场验收。 |

## 0.2.15-dev OriginPro 2024 与 Visio

| 检查项 | 方法和结果 |
| --- | --- |
| Origin 安装识别 | 在本机旧版中复现了导入 `.oggu` 时提示未知对象。该版本的 Origin 把图页类登记在 Windows 的 32 位注册表视图中，实际运行进程为 `Origin64.exe`。新版使用两种注册表视图识别图页和实际运行程序。 |
| Origin 改图 | 用 OriginPro 2024 绘制四点曲线，插入 ESI，双击编辑并改写图内标注。ESI 编辑器显示了新预览。自动 Word 副本中的矢量图含有新标注，从该副本取出的原生图页在独立 Origin 会话中也能读到同一标注。随后在桌面 Word 直接打开该对象并再次改写标注，测试使用独立副本。 |
| Visio 与 ChemDraw | 使用解压包中的 ESI 程序集运行桌面测试。在 Visio 修改 `.vsdx` 中的文字并新增椭圆，在 ChemDraw 修改结构中的原子。两者均在正文显示新图，同名 Word 同时写入新版预览和可编辑对象。 |
| Mnova 与焦点 | 在并排和工具窗口分离两种布局下分别修改谱图，再把焦点交给正文，监听保存及自动 Word 同步期间的前台窗口。本轮两种布局均通过，上一版曾发生的偶发抢焦点仍需在长时间写作中观察。 |
| 显示器 | 专注写稿、分离、收回及副屏不可用时的单屏回退均通过。本机只有一块活动显示器，两块物理屏幕间的摆放、不同缩放比例和热拔插仍待实测。 |
| Word 往返 | `tests/export/roundtrip.ps1 -WithWord` 完整通过 155 项，涵盖图形对象、脚注和尾注、修订、批注、Word 另存和 PDF。首次用 Windows PowerShell 5.1 运行时后台另存停顿，已结束该临时实例；使用 PowerShell 7 运行同一套测试后全部通过。 |
| 安装包 | 解压 ZIP 后通过安装清单校验，并核对发布副本 SHA-256 为 `815CBF6AABCB6E85403517F14D1EC8A4E5574DCD617E741152D2450653ACB21F`。 |

## 0.2.14-dev Windows 布局、改图与 Word 同步

| 检查项 | 检查方法和结果 |
| --- | --- |
| 单屏与工具窗口 | 在 Windows 实际窗口中切换并排和专注写作，分离并收回工具窗口。只有一块活动显示器时验证了单屏回退。两块物理显示器之间的摆放、缩放和热拔插仍待实测。 |
| ChemDraw 与 Mnova | 分别修改结构中的原子，以及谱图的标注。完成编辑后，检查编辑器确实加载了新版本的图，并对比同名自动生成的 Word 里的预览图和可编辑对象与项目中最新保存的文件。两种工具均通过。 |
| Visio | 导入 `.vsdx`，修改图中文字并新增椭圆。检查正文加载了新预览，Word 嵌入图中含有修改后的文字和新增形状。旧 `.vsd` 格式尚未单独实测。 |
| Word 桌面版 | 打开生成的文档，在 Word 中识别到 ChemDraw、Mnova 和 Visio 三种对象。包含 Word 桌面程序的往返回归通过 155 项。 |
| 保存时的键盘焦点 | 让正文先获得键盘焦点，监听整个保存及 Word 同步期间的 Windows 前台窗口事件。综合测试中记录到 Mnova 短暂获得焦点，随后在单窗和分离窗口下做的连续复测未复现。此项仍待验收。 |
| Origin | 已加入图页的导入、编辑与同步路径。本机没有可运行的 Origin，仍需使用已激活的 Windows 桌面版 Origin 或 OriginPro 修改图页并核对正文及 Word。 |
| 安装包 | 解压候选 ZIP 并通过安装清单校验。发布文件为 `ESI-0.2.14-dev-20261205-win-x64.zip`，SHA-256 为 `653C0042FFDA3D3F6D8F7C3792FC24540478C677F6CFA402B2F1DC7FD640D88E`。 |

## 0.2.13-dev Windows 开始页

| 检查项 | 验收方法和结果 |
| --- | --- |
| 开始页 | 使用旧格式的设置启动隔离的 Windows 窗口。开始页占用整窗，旧项目只出现在最近列表中。打开前检查过旧项目目录，里面仍然只有原来的 Markdown。 |
| 返回与打开 | 在编辑器中输入文字，随即让窗口处理第二次图标启动请求。回到开始页后从磁盘读到了刚输入的文字，再通过带路径的请求打开另一个中文目录中的同名文稿。文件菜单也能返回开始页。 |
| 最近文稿 | 检查旧项目目录迁移、十条上限、大小写去重、顺序、重读设置和移除全部记录。列表清空后两份原文件都存在。 |
| 界面与安装包 | 解压后的 Windows 程序通过 WebView2 启动页和 150% 缩放的工具栏测试。浏览器回归通过 92 项，包含空列表、键盘打开、中英文文字和只读文稿。安装包清单校验通过。 |
| 桌面快捷方式 | 在本机从 0.2.12-dev 升级到 0.2.13-dev 后核对已安装程序与包内文件的哈希。使用原桌面快捷方式冷启动，通过 Windows UI Automation 读到可见的「最近文稿」标题。 |

## 0.2.12-dev 题注系列和界面自定义

| 检查项 | 验收方法和结果 |
| --- | --- |
| 编号范围 | 关闭编辑时自动编号，在混合文稿中只更新 Scheme。保存后其他系列仍为 X，手写 1a 保留。点击更新全部后，各系列分别编号。 |
| 称呼与归属 | 从改名窗口、图片、正文和表格的右键菜单切换或输入称呼。标为 Table 的图片紧邻真正的表格时仍保有自己的题注。自定义表题可随表格删除。另一份空白用户配置可以识别共享 Markdown 中的自定义称呼。 |
| Word 往返 | 生成带 LC-MS 编号及待编号自定义表题的 DOCX，再通过 Word 导入器读回。可见文字、系列标记和表题归属均保留。 |
| 自定义界面 | 拖动命令、隐藏、添加和恢复默认后检查实际工具栏和右键菜单。用 300 与 1100 像素宽的编辑区检查列表边界。更换界面语言后仍按用户选定的顺序显示。 |
| Windows 持久化 | 在安装包和 Debug 版中分别启动隔离的 WebView2。调整工具栏并录入三个修饰键加数字的快捷键，关闭程序，另起进程从磁盘读取设置。命令位置、可见性与快捷键均恢复。发布版中英文窗口在 150% 系统缩放下通过工具栏可见性检查。 |
| 发布验证 | 最终 ZIP 的安装清单校验通过。四组编辑器回归分别通过 57、56、89、83 项，Word 与项目文件回归通过 136 项。 |

## 0.2.11-dev 题注编号与数据名称

| 检查项 | 检查方法 | 通过条件与结果 |
| --- | --- | --- |
| 分系列编号 | 在编辑器混排 `schemeX`、`scheme 1a`、`NMRX`、`TableX`、`Figure SX` 和普通正文。点击「更新编号」，保存并重开。 | 各系列独立计数，普通 Scheme 依次为 1、2。手写 1a、正文引用、行内代码和名称的加粗格式均保留。 |
| 插入与拖动 | 通过剪贴板图片、Mnova 对象及普通导入图片的编辑器消息插入图，再从右键切换系列并拖动。插入和删除表格，检查已有表题。 | 新图使用相应系列，旧稿沿用原系列。拖动后编号跟随位置、名称跟随对象。新表生成可编辑表题，已有表题复用。 |
| Windows 保存 | 从 ZIP 解压的 WebView2 程序和单独编译的 Debug 程序分别打开隔离项目，编辑结构名称、拖动、立即保存。用测试文件核对磁盘内容和对象记录。 | 可编辑文件、项目内的结构原件和独用的原始谱图副本按名称查到。采集源文件与历史备份保留原字节。对象清单中的编辑文件、数据集、历史备份链接均可从清单目录解析。 |
| Word | 读取同名自动生成的 DOCX 的正文与域代码，另将混合题注导出后再通过 Word 导入器读回 Markdown。 | 自动序号为各自的 Word SEQ 域，1a 为普通文本。读回的题注顺序、编号和名称与原稿一致。 |
| 安装包与回归 | 校验解压后的安装清单；以中英文在 150% 缩放下测试最大化和 200 个逻辑像素宽的编辑区。运行题注、排版、表格和 Word 往返测试。 | 工具栏可见、可点击。三组编辑器回归分别通过 57、56、89 项，Word 与项目文件回归通过 135 项。 |

## 0.2.10-dev Windows 的 Markdown 打开方式

| 检查项 | 检查方法 | 结果 |
| --- | --- | --- |
| 默认应用候选 | 在隔离的当前用户注册表分支执行发布包的注册脚本，用 Windows 的 `SHAssocEnumHandlers` 查询 `.md`。 | 候选项返回 ESI 的名称和正确的可执行文件路径。重复注册、卸载后，其他编辑器注册和既有默认值保留。 |
| 从资源管理器打开 | 通过 Windows 外壳的 `open` 动词打开含中文和空格的 Markdown，最小化窗口，再打开另一份大写扩展名的 `.MD`。冷启动使用独立测试配置，转交使用发布包中的程序。 | 原窗口恢复并显示第二份稿件，转交进程正常结束，生成的 Word 与所选正文一致。 |
| 保护当前稿件 | 在发布包的编辑器里输入文字，重复打开当前稿件，再切换到另一份。另验证模态操作期间的请求。 | 重复打开保留编辑状态，切换前保存当前正文，模态操作期间提示稍后重试。 |

## 0.2.9-dev 学生写作流程

| 检查项 | 检查方法 | 验收结果 |
| --- | --- | --- |
| 开始写作 | 在无项目状态使用首页按钮，取消新建空白项目，再用系统文件对话框新建英文 SI 提纲。 | 取消后可继续选择。正文和自动生成的 DOCX 都包含四个章节。首页说明仅在首页显示。 |
| 找到可分享的文件 | 更新一份已有外部修改的 Word 文件对应的 Markdown，点击同步状态，再查询资源管理器实际选中的文件。 | 资源管理器选中新生成的 Word 副本，保留外部改过的版本。 |
| 继续上次工作 | 在同一项目内打开第二份 Markdown，退出，在全新的 Windows 进程中读取保存的设置。 | 恢复第二份稿件，窗口标题和 Word 路径与该稿件一致。旧的目录形式仍由原有项目打开入口处理。 |
| 工具可见性 | 在本机 150% 显示缩放下，用中、英文界面分别最大化、收窄编辑区到 200 逻辑像素，再恢复。 | 每个正文工具栏按钮都在视区内，命中检测及样式菜单点击通过。 |

在解压后的 Windows x64 发布包上完成两种语言的流程检查。编辑器的格式、图谱、工具栏和设置回归共通过 211 项，另通过 130 项文档与原始数据文件级检查。

## 0.2.8-dev 编辑工具栏

在本机 175% 显示缩放下，用安装包中的程序打开独立测试项目。0.2.7-dev 加载正文后，编辑器顶边比 Windows 菜单底边高出 56 个物理像素，遮住首排格式按钮。

| 检查项 | 检查方法 | 0.2.8-dev 结果 |
| --- | --- | --- |
| 首排被遮挡 | 对比菜单底边和加载提示、已加载编辑器的顶边。 | 边界对齐，间距和重叠均为 0 像素。 |
| 窄分栏 | 最大化、还原并收窄至 200 逻辑像素，然后再次最大化。逐个检查正文工具栏按钮的边界和中心命中目标。 | 中英文界面的所有正文工具栏按钮均可见，颜色、导出和设置可随窗口宽度换行。 |
| 菜单操作 | 用 WebView2 的指针输入点击首排段落样式，检查标题选项是否出现。 | 两种语言在三种窗口状态下均成功打开样式菜单。 |

回归用例位于 `tests/windows/ToolbarLayoutTest.cs`。

## 0.2.7-dev 退出联动、结构宽度和启动

| 检查项 | 检查方法 | 验收结果 |
| --- | --- | --- |
| 退出联动 | 分别检查 ESI 启动、预先独立打开和手动释放的原生进程。用 PID 和进程启动时间核对退出。 | ESI 启动的 Mnova 和 ChemDraw 正常结束。独立打开和手动释放的 ChemDraw 可继续使用。 |
| 退出时保存 | 在实际 Mnova 谱图中写入备注，直接关闭 ESI，再用全新的进程重开。另在 Mnova 启动过程中退出。 | 备注保存成功，重开可以读回。启动中的工具完成初始化后随 ESI 退出。 |
| ChemDraw 默认尺寸 | 在编辑器中插入 ChemDraw 结构，再放到谱图上。检查可视宽度、Markdown、Word 输出数据和重开行为。 | 新结构在正文和谱图中均默认 10%。可继续调整并保存实际比例。 |
| 启动与停靠 | 从原生工具冷启动到停靠计时，记录 Windows 前台窗口事件。重复双标签切换、最小化、还原及原生保存。 | Mnova 从约 7 秒降到约 3–3.4 秒。两款工具冷启动和保存均通过零次非用户前台切换的检查。三轮双工具切换、还原及释放通过。 |
| 调试与文档 | 在实际调试构建中打开独立 Markdown 后退出，并检查自动生成的同名 Word。运行编辑器和 DOCX 往返回归。 | 调试程序正常启动、生成含相同正文的 Word 并退出。13 套编辑器回归共 578 项通过，另通过 127 项 DOCX 文件级检查。 |
| 安装包 | 解压发布 ZIP，用安装脚本校验载荷，再对测试副本中的原生组件注入损坏。 | 完整包通过校验。校验器拦截了损坏组件，发布包与调试实测使用同一个原生组件。 |

在 Windows 11、Mnova 15.0、ChemDraw 26.0 和 175% 显示缩放下验证。真实冷启动的等待在 ESI 左侧显示，正文编辑器打开时在右侧显示载入状态。

## 停靠窗口与谱图页面的执行计划

| 检查项 | 检查方法 | 完成条件 |
| --- | --- | --- |
| 窗口边界 | 打开两种真实原生图块。缩小、最大化、还原 ESI，拖分隔线并快速改回原尺寸。比较 Windows 原生窗口和左窗格的实际屏幕边界。 | 停靠窗口与左窗格一致。稳定后的误差不超过 2 像素。窄窗格给 Mnova 留足最小工作宽度，软件选择及完成编辑、释放窗口仍可操作。 |
| Mnova 谱图页面 | 用真实谱图检查窄窗格、最大化、再次缩小后的页面视图。另切换手动比例和检查对象的保存状态。 | 打开的谱图页面随视区适配，无需拖动找回完整页面。更改页面显示比例不会修改峰、频谱范围或文件。用户之后选择的手动视图在调整 ESI 窗口大小时保持。 |
| 最小化、切换及释放 | 两款软件同时停靠时分别切换标签。测试最小化后恢复、快速连续恢复和点释放。核对所选软件、原生窗口的标题栏和所有者。 | 恢复后仍显示同一个已选软件。释放可独立使用软件，其他文档和系统窗口保持可访问。 |
| Mnova 启动和保存的焦点 | 先确认 ESI 位于前台，再从标签冷启动。打开真实谱图、作一处编辑、从 ESI 完成保存，并重开后再次保存。用 Windows 前台事件和窗口采样一起检查。 | 冷启动和两次保存均有零次非用户触发的前台切换。主动编辑把键盘输入交给停靠的窗口，重开能读回修改。 |
| Windows 调试与复审 | 用独立项目运行新构建，验证原生编辑保存、自动 Word 和安装包的完整性。检查窗口定位和页面适配的代码路径。 | 真机行为与上述条件一致，回归检查通过，未通过的场景单独记录。 |

### 0.2.6-dev 本机焦点与双窗口结果

- 将前台保护限制在 ESI 发起的 Mnova 启动和原生图块保存期间。启动时匹配 ESI 启动的线程及其启动画面和主窗口，保存时匹配已停靠的原生窗口。实际鼠标激活及 ESI 发起的主动编辑可接管键盘。许可和文档提示由 Mnova 自己处理。
- 在 Windows 11、175% 显示缩放、Mnova 15.0 和 ChemDraw 26.0 下复验。起始前台为 ESI 时，两款软件冷启动、从 ESI 保存 ChemDraw，以及首次保存和再次保存 Mnova 都记录到零次原生前台事件。主动编辑把焦点交给已停靠的 Mnova。写入测试谱图备注后正常保存并重开，读到了实际备注。
- 两款软件在窗口缩小、最大化、拖分隔线和任务栏恢复后均通过边界比对，误差为零像素。两款同时停靠时，通过了三轮标签切换、最小化还原和独立释放。Mnova 的整页模式按视区缩放，手动 100% 在缩小和最大化时保持相同画布宽度。
- 编辑器复验通过 86 项断言，包括叠加结构的 10%、23%、23.5% 和 115%，以及撤销、保存重开和输出到 Word。Markdown 和 DOCX 文件级往返通过 127 项检查。
- 带调试符号的 ESI 实际启动，在 WebView2 中打开独立 Markdown 并自动生成正文一致的同名 Word，随后正常退出。Windows x64 安装包通过安装脚本的完整性校验。包内焦点组件与真机测试使用的组件完全一致，校验器成功拦截修改过的组件副本。

### 0.2.5-dev 启动修订与复验

- ESI 等 Mnova 完成初始化再停靠。真机测试在原生主窗口已经创建、启动辅助进程仍在运行时再次点击 Mnova，左窗格继续等待。隐藏窗口的显示与定位合为同一次操作。Mnova 创建工作文档后，已处于活动状态的文档跳过重复激活。
- 重测了窗口缩放、最大化、还原、窄窗格操作和任务栏恢复。在本机 Windows 11、175% 缩放下，两款软件的原生窗口与左窗格边界误差均为 0 像素。三轮双标签切换、最小化恢复和独立释放均通过。Mnova 的整页自适应和手动 100% 模式通过，比较了切换前后的采样点数、峰数和坐标范围。
- 从 ESI 主动打开谱图时，键盘焦点交给已停靠的 Mnova 窗口。向测试谱图写入页面备注后从 ESI 完成编辑，重开原生谱图确认备注已保存。Word 文件级回归通过 127 项检查。
- 0.2.5-dev 调试版成功打开 Markdown、自动生成带正文的同名 Word 并正常退出。Windows x64 安装包通过载荷校验，校验器拦截了被修改的编辑器文件副本。
- 独立的 Win32 事件监听和窗口采样都用于焦点验收。最终构建的冷启动最长采样约 23 毫秒，Windows 仍记录到两次 Mnova 前台事件。保存及关闭两次分别采样到约 282 毫秒和 226 毫秒的切换。Mnova 的无界面模式可执行脚本，现场没有创建供 ESI 停靠的可编辑窗口。焦点条件继续以启动和保存均留在 ESI 为验收标准。

### 0.2.4-dev 本机结果

- **窗口同步。** 在一块 3840×2160、175% 缩放的 Windows 11 显示器上，用 ChemDraw 26.0 和 Mnova 15.0 打开真实的测试图块。缩小、拖分隔线、最大化、快速还原和任务栏恢复后，测得原生窗口与 ESI 左窗格边界的误差都是 0 像素，测试中约 0.10–0.23 秒内对齐。窄窗格保留可操作的软件选择、完成编辑和释放窗口。
- **谱图适配。** 从窄窗格直接打开嵌入的 Mnova 谱图，确认默认进入原生整页模式。最大化及缩回后，读取实际画布范围验证页面重新缩放。手动切到 100% 后再次最大化，画布比例保持。切换比例前后复核了测试谱图的采样点数、峰数、坐标范围和文档修改状态。
- **双软件恢复。** 同时停靠两款软件，交替选择标签并最小化、恢复三次。选中状态与 Windows 窗口顺序一致。释放 ChemDraw 恢复其标题栏和窗口所有者，调整 ESI 时已释放的窗口保持独立，Mnova 继续贴齐左窗格。
- **启动和保存的焦点。** 使用 Mnova 15 的非激活启动选项后，本轮冷启动最长的一次前台切换约 0.64 秒，累计约 0.99 秒。两次实际保存的最长切换分别约 0.02 秒和 0.31 秒。保存后焦点回到 ESI，完全无跳转的验收条件仍待通过。
- **调试、回归和安装包。** 实际运行 ESI 调试构建，在 WebView2 中打开独立样稿并检查同目录自动生成的 Word 正文，随后正常退出。Word 文件级回归通过 127 项检查。Mnova 脚本测试覆盖延迟请求、活动文档切换、窄窗格的功能区恢复及含标点的题注。Windows x64 安装包通过载荷校验，校验器拦截了被修改的编辑器资源副本。

### 0.2.4-dev 当时的验收状态

停靠窗口、原生整页模式、手动缩放、双标签恢复和释放已在本机通过。Mnova 的整页适配在本机功能区模式中验证，其他 Mnova 版本、经典界面和跨显示器缩放待实机复验。启动和保存的焦点验收仍以没有非用户触发的前台切换为完成条件。

## 0.2.3-dev 执行计划与验收条件

| 检查项 | 检查方法 | 完成条件 |
| --- | --- | --- |
| 谱图上的结构尺寸 | 在谱图上叠放 ChemDraw 结构，从右键菜单分别输入 `10%`、`23%`、`23.5%` 和 `115%`。撤销一次、保存并重开。检查生成的 DOCX 中结构与谱图的宽度。 | 输入的正百分比立即应用，以谱图宽度为基准。小数在重开后保留。Word 图像尺寸与编辑器一致。 |
| ChemDraw 窗口 | 在没有 ChemDraw 进程时从 ESI 启动。暖启动后双击结构，在左窗格编辑，再回到 ESI 点击完成。记录前台窗口，并检查保存后的图块。 | 启动和完成编辑时 ESI 保持在前台。主动编辑时键盘直接进入已停靠的左窗格。 |
| Mnova 窗口 | 用 Mnova 独立测试谱图重复冷启动、双击、完成的流程。用 Windows 前台窗口事件检查启动画面、停靠、编辑和保存时的切换。 | 启动和保存时界面留在 ESI，键盘只在主动编辑时切到左窗格。结束后能重新打开保存的谱图。 |
| Markdown 和 Word | 新建项目并查看目录。输入正文后按 Ctrl+S，再立即切换项目或退出。分别在 Word 副本空闲和被锁时重复。用 Word 修改并保存副本，轮转自动备份后从 ESI 导回改动。另执行手动 Word 和 PDF 导出。 | 项目包含 Markdown、自动 Word 和资源目录。Word 跟随已保存正文。文件锁持续到离开时，目录里可找到最新版。人工修改及三方合并所需的基线完整保留。已有导出与导回路径可继续使用。 |
| Windows 发布 | 运行网页和导出回归、用独立配置运行桌面调试版，复审变更并重测发现的问题。构建 x64 安装包后在隔离目录运行安装验证和文件完整性检查。 | 回归通过，复审中的可执行问题关闭，安装文件完整。尚未通过的真机条件在发布记录中列明。 |

在新项目中，自动生成的 `.docx` 与 `.md` 同目录，资源文件夹分别保存结构、谱图、原始数据和图片。对于已有项目，可用文件管理器检查原来的目录结构。自动生成状态可以从 ESI 底部状态栏查看。

### 2026-12-02 真机结果

- 网页回归通过 568 项断言，另有 9 项格式标记顺序断言。实际 ESI 调试构建在独立配置中加载 Markdown、生成 Word 并正常退出。
- 在 WebView2 中新建测试项目，验证同名 Word 自动生成、Word 文件锁释放后重试、人工编辑版保留、切换项目和退出后最后一笔保存可读。含谱图及叠加结构的 Word 副本保留了两种原生嵌入对象。测试也核对了叠加结构旁的文字及其加粗格式。
- 本机 Word 打开、修改并另存自动副本后，ESI 可导回改动。导出与往返共 146 项检查通过，其中包括实际 Word 生成 PDF。自动快照轮转后，原地编辑与另存到项目目录的审阅稿均仍有导回基线。并发写入导致回滚时，两份 Word 内容均保留，并为恢复稿保留独立导回基线。测试包括 Word 仍锁住刚发布文件的场景。若最终 Word 副本无法写入，切换项目前会提示，选择留在项目中并解锁后可以自动重试。
- ChemDraw 冷启动和保存关闭均未采样到进程抢焦点。两个软件均能在停靠后接收主动编辑的键盘输入，并保存关闭各自的嵌入对象。在 Mnova 主窗口先出现、启动辅助进程尚未结束的真机测试中，双击谱图会等到启动完成，然后编辑和保存原定谱图。
- Mnova 的焦点条件仍待通过。最近一次真机复验的冷启动切换最长约 1.81 秒，完成编辑时约 0.11 秒。保存后焦点回到 ESI。复验时应在开始前退出 Mnova，并分别测量冷启动、暖启动和保存时的实际前台窗口，直至三种流程都只按用户动作切换。
- Windows x64 安装包通过文件完整性验证。验证器也成功拦截了编辑器资源损坏的测试副本。

## 0.2.2-dev 验证记录

## Windows

- 在 Windows 11 x64 上使用 C# 调试符号构建，打开独立测试项目并正常退出。WebView2 成功加载，日志无未处理异常。
- 编辑器 12 套回归通过 560 项断言。覆盖项目图块、公式、表格、排版、查找、批注、注释、Word 合并和图块冲突。Word 合并验证了带题注和叠加结构的谱图后的区域批注，以及图片同段正文在 Word 保留或删除原文时的处理。另有 9 项格式标记顺序检查和 107 项化学式用例通过。
- ChemDraw 结构叠放到谱图后，右键选择 30% 和 15% 时，结构和外框立即按谱图宽度缩放。Chrome 验证了撤销、重做和导出尺寸。本机 WebView2 用已有 ChemDraw 测试对象验证了自动保存，重新打开项目后仍显示 15%。
- 用独立项目和本机 Mnova 验证了编辑期间题注变化后，ESI 仍保存并关闭同一嵌入文档。脚本测试覆盖目标无法激活、同名目标、保存失败和保存后再次修改。用真实 ChemDraw 测试对象锁定原生文件和 PNG 预览。解除 PNG 锁后，无需结束编辑即可刷新预览。粘贴、从文件插入和结束编辑时，短时间锁定也可重试。重新打开时同时核对 PNG 和 EMF 的原始字节。
- 在本机 WebView2 验证原生文件锁定时，复制被拒绝且正文不变。解除锁定后复制创建了独立的可编辑图块。锁定 Markdown 后验证自动保存失败，解锁并按 Ctrl+S 写入同一份稿件。另用实际 DOCX 加入图片，验证锁定正文时导回回滚图片，解锁重试后正文和图片一起提交。Chrome 核对了准备、取消和确认时的编辑器状态，以及发布期间查找栏的撤销命令和拖放时切换复制键。
- DOCX 验证覆盖主文档和表格单元格的段落标记删除修订。接受段落合并修订后，独立公式和图片按原顺序导回。WebP 经本机编辑器解码为 PNG 后可在 Word 包中使用。带 ESI 图块标识的图片在 Word 被替换时，导回保留原图并提示单独导入 Word 版本。旧导出文件没有图块哈希记录时会比较预览字节，匹配的图片不会重复导入。测试也核对了 Word 后台更新失败时的备用 DOCX 包含原始嵌入对象。带分号的原始数据路径重开后完整，早期项目中的字符串记录仍可读。
- Windows PowerShell 5.1 能重新生成并替换同一天的 ZIP。安装程序验证接受完整包，可拦截只有 EXE 的包和编辑器文件损坏的包。
- 原始数据归档覆盖 Bruker、Agilent/Varian 与 JEOL。测试验证了只读副本、对完整数据集的内容核对，以及参数或主文件变化后的重新复制。
- 用本机 Word 16.0 打开 ESI 导出的 DOCX，在 Word 内新增脚注、尾注、批注和修订，保存后导回。测试同时核对原有注释的标识、链接、批注回复、带批注的超链接及 PDF 导出。只使用测试文档。
- 本机 Word 新增的脚注和尾注导回后分别显示短编号。用含段落和段内换行的真实脚注连续完成两次 Word 往返，并核对两个 DOCX 的段落结构。段首连字符和段内换行后的编号都保留为普通文本。
- 缺少段落 ID 的脚注和尾注在修改无关正文后保留标识。实际导回本机 Word 补写段落 ID 前后的两份 DOCX，均保留一条脚注、一条尾注及各自编号。不同章节的同文引用，以及原文格式不同的相邻同文引用，各自保留独立注释，涵盖两种导回顺序与重复导回。引用段两侧新增同文正文时，首次导回各插入一段，重复导回报告无变化。插入同文无注释段落和在 Word 加粗引用段落均能合并，涵盖同时和分批导回。双方采用不同格式时，编辑器保留本地格式并提示冲突。
- 用实际 DOCX 修改缺少注释段落 ID 的脚注和尾注。无法确认注释是否来自同一审阅副本时，保留原引用和定义，在引用旁记录 Word 正文。测试涵盖旧版 Markdown、ESI 本地移动引用和保存重开后再导回。
- 修改实际 DOCX 中已有稳定段落 ID 的脚注和尾注正文，确认 Word 单边修改会更新注释，原样重导报告无变化。网页用例也覆盖 ESI 单边修改、双方采用同一版本，以及双方修改不同时只记录一次冲突。
- Word 在带脚注书签的原段前插入同文段落时，导回应用新增正文并保留 ESI 调整后的唯一引用。测试了段内调整和移到相邻不同格式段落，重复导回报告无变化。ESI 在移出的段落或移入的段落加批注时，Word 的移动和本地批注均保留。双方分别移动相邻两条脚注时，两处移动都能合并。两边把同一脚注移到不同段落时，保留 ESI 的引用、标注冲突，并合并独立的 Word 正文改动。原样重导、切换语言、回复批注和保存重开后重导，均保留同一处引用和原冲突批注。Word 改为另一个移动目标时会新增提示。

- 用既有测试副本将真实的 Word ChemDraw 图块导回隔离项目，核对 OLE 对象、原生文件、预览及元数据一致。等待后续 Mnova 图块时，编辑器收到外部 Markdown 保存通知并重载正文。导回整批取消，已准备的 ChemDraw 替换、Mnova 新图块和普通图片均未发布。合成用例通过了图块三方比较、文件锁和最终正文检查失败时的回滚，以及晚到外部保存的恢复测试。
- 用真实 ChemDraw 图块模拟缺少原生版本记录的旧版 Word 文件。首次导回保留本地和 Word 两份图块，重新读取项目元数据后连续重导两次，每次均复用同一副本。该副本被本地编辑后再次导回会保留这份编辑，并补回一份内容准确的 Word 版本。后续重导复用这份准确版本。网页用例也核对了本地移动副本和撤销后重导的行为。
- 在本机 WebView2 实测 PDF 回退。相同项目和版式可打印，切换到同正文的另一项目、修改版式或翻译现有目录时，旧请求会失效。
- 自动保存回归覆盖外部版本先保存、冲突提示前再次保存、合法长文件名，以及备份路径超过传统 Windows 长度限制的深层目录。生成第 31 份周期备份时保留最近 30 份，独立的冲突备份也保留。在本机 WebView2 测试外部修改检查期间切换语言，核对编辑器未重载、选中的 ESI 版本成功写盘、外部版本已备份。切换语言时目录、分页符、斜杠菜单、选区与注释提示即时更新，原选区和撤销历史仍可用。
- 备份目录不可用而正文目录可写时，自动保存依然使用原子替换。周期与冲突备份会保存在正文旁的 `.rwbak` 文件中。回归测试核对了写入、旧版恢复和快速连续保存后的文件数量。
- 用 `FileShare.None` 独占正文时，保存失败前的实测等待从 29.35 秒降至 1.27 秒。锁定期间原稿完整，临时文件已清理，解除锁后可以重新保存。若在重试期间解除锁，同一次保存即可完成。
- 在预检与原子替换之间写入外部稿，并在替换后独占被替换的文件。短锁解除后，同一次保存提示冲突，正文只替换一次。长锁耗尽本次重试后保留两份正文，撤销回上一稿仍会进入保存流程。重开项目后，仍未确认的外部稿会在下一次保存时再次报告。确认后归档外部稿，撤销结果写入正文。
- 选择外部稿后用独占锁阻止写入，确认所选稿和冲突标记都保留。正文仍被锁时重开，WebView2 可以显示所选稿，解锁后切换项目可写入所选稿并归档冲突。若正文又被外部修改，恢复后的保存会先提示新的冲突。另用实际文件监视器验证，外部通知到达时会提示尚未写盘的撤销，选择保留后可把撤销结果写回正文。
- 所选稿继续编辑并成功写入正文后，用文件锁阻止冲突归档。正文仍被锁时重开，解锁后的检查不会把刚写入的稿件误报为外部修改。若外部编辑器恢复写入前的旧稿，下次保存会先提示冲突。确认后可完成保存和归档。
- 定期备份按 UTC 最后写入时间轮转。测试同时放入公历、泰国佛历、日本历及民国历旧备份和新版定期备份，并模拟项目复制后创建时间改变。在两种地区设置下均保留最近 30 份，冲突备份和不符合命名格式的文件继续保留。
- 用本机 Word 修改无关正文并另存后，脚注、尾注和图片的导入标识保持一致。图片回归覆盖移动、附加说明、删除相邻段落和有意重复用图。重复导回没有新内容时会报告无变化，实际的 Word 删除仍会应用。
- 旧稿中两张图共用标识时，导出会记录各图的位次。Chrome 回归核对了原样导回、在 Word 对调两图，以及 ESI 删图而 Word 换图时的冲突提示、相邻图片顺序和重复导回。Word 同时修改行内图片两侧的文字时，有唯一正文锚点的改动正常合并，位置有歧义时保留原图布局并提示冲突。本机 Word 打开含独立图片和图文同行的实际 DOCX，修改说明并另存后，ESI 读回两处图片标识和新说明。WebView2 调试实例也用实际 DOCX 验证了合并 Word 改过的说明时保留 ESI 的图文排版和两处图片引用。
- 兼容 DOCX 中缺少 `anchorId` 的两处相同图片，在同一导出文档只改正文后仍分别保留标识。本机 Word 另存补写锚点后，导回匹配两处原图。编辑器回归覆盖锚点补写、绘图编号变化、导回无锚点副本和相邻正文改动。
- 两个 Word 审阅副本复用绘图编号时，不同图片各自保留。Word 补写锚点后只更新匹配的那一组标识。双方采用同一张替换图时，合并记录更新到该版本，下一次 Word 单边替换能正常导回。
- 保留 DOCX 绘图标识并替换其中的 PNG 后，导回更新原来的一张图。重导保留同一张图片和本地题注。双方替换同一图片时，正文保留 ESI 版本，冲突批注记录 Word 文件在项目中的位置。
- 已接受 Word 替换的图片后，原样重导该次导出的 DOCX 会保留已接受的图片和本地题注。回归用例在旧编辑器构建中复现覆盖，在新构建中通过。
- 用实际 DOCX 和 WebView2 将 Word 替换图导回，确认原地编辑过的本地图仍在正文中，Word 图片另存并记录为冲突。回归还覆盖了重导不重复提示、本地图无法读取时保留引用，以及本地图未改时接受 Word 更新。新版导出依据嵌入 DOCX 的实际字节记录图片哈希。旧路径已被本地修改或锁定时，Word 图片可用另一条路径保存，后续导回复用该文件。
- 粘贴已有的 Word 图片会给副本分配独立标识，原文件引用保留。已有重复标识时，导回保留本地图片并提示冲突。图片路径带 `./` 和编码空格时，导回能找到实际导出哈希。同名目录占用两个候选文件名时，原生导回会跳过它们并保存到可用路径。
- Word 同时移动并替换旧稿中有重复标识的图片时，保留两处本地引用及各自位置，重导同一版本只提示一次。与图片无关的段落修改仍会导回。
- 保留重复图在导出基线中的段落位置。Word 修改重复图前后的两段文字时，两处文字改动都能导回。曾从 Word 加入的另一张图在 ESI 移动后，重导原文件仍保留其本地位置。
- 原样导回时，紧邻 ChemDraw 引用的重复图片仍留在原位置。Word 保留图片、改写图两侧并在图前新增段落时，导回保留段落和图片的相对顺序。
- 在 Chrome 中选中图片并触发实际拖放事件。拖拽开始后按 Ctrl 再放下，原图标识保留且副本获得独立标识。拖拽开始时按住 Ctrl、放下前松开，图片移动且标识保留。
- 已有图片在重新导出的 DOCX 与 ESI 中分别移到不同位置时，首次导回就保留本地位置并提示冲突，重复导回无额外变化。Word 单边移动时，图片和本地同行题注一起移动。
- 图片合并回归验证了本地题注保留、Word 移动和重排已导回的图片、同一间隙同时新增和重排、跨合并区域的图片顺序、重复导回、本地单边移动和双方位置或顺序不同时的冲突提示。还验证了起点和终点相邻正文有插入、改写或合并，以及终点段落已删除时的合并。行内说明跟随图片段落移动，独立题注按正文段落合并。
- Mnova 回退脚本在模拟环境中只关闭本次新打开且唯一匹配的文档。

## Word 往返的已知边界

ESI 以 Markdown 为项目正文。Word 合并单元格导回时会拆成普通单元格。复杂环绕、文本框、多分节排版及 Word 中修改的页眉和页码样式仍需逐项支持。导回会读取接受修订后的正文并合并到 ESI，Word 中逐条接受或拒绝的界面和修订历史没有对应的 ESI 表示。

Windows 版使用系统中的 Mnova 和 ChemDraw，才能重新编辑相应的原生嵌入对象。安装包不包含商业软件。Windows 10 和其他电脑上的安装仍待复测。

## macOS

离线预览在 Windows Chrome 中通过 Markdown 打开、编辑、下载和零外部请求测试。macOS 实机和完整桌面移植待完成。见 [macOS 预览说明](../mac/README.md)。

## 重新验证

- Windows 构建后用 PowerShell 7 运行 `pwsh -NoProfile -Sta -File tests\export\roundtrip.ps1 -WithWord`。关闭本机 Word 后运行带 `-WithWord` 的测试。
- 网页测试使用 Node.js、Chrome 与 `puppeteer-core`。在 `tests/web` 安装 `puppeteer-core`，将 `CHROME` 环境变量设为 Chrome 的可执行文件路径。脚本通常接受 `<web/editor 的绝对路径> <独立临时项目的绝对路径>`。只传入第一个参数时，`pagetest.js` 会生成自己的测试项目。
- 化学式测试运行 `node tests/web/fm27.mjs`。
- Mnova 回退模拟运行 `node tests/web/mnova-fallback-test.cjs`。
- 预览测试运行 `node tests/web/previewtest.js <dist/ESI-macOS-editor-preview.html>`。
