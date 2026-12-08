// ESI (Editor Supporting Information) - document editor page (runs inside WebView2, also testable in a normal browser).
// Markdown is the only source of truth. This page renders and edits it; the desktop program stores it.
// Message protocol: docs/ARCHITECTURE-架构决定.md, appendix A.2.
import { Crepe } from "@milkdown/crepe";
import { ref } from "vue";
import "@milkdown/crepe/theme/common/style.css";
import "@milkdown/crepe/theme/frame.css";
import { $view, $prose, callCommand } from "@milkdown/kit/utils";
import {
  imageSchema, htmlSchema, toggleStrongCommand, toggleEmphasisCommand, toggleInlineCodeCommand, wrapInHeadingCommand,
  turnIntoTextCommand, wrapInBulletListCommand, wrapInOrderedListCommand, wrapInBlockquoteCommand, createCodeBlockCommand,
  insertHrCommand, liftListItemCommand, clearTextInCurrentBlockCommand,
} from "@milkdown/kit/preset/commonmark";
import { toggleStrikethroughCommand, footnoteReferenceSchema, footnoteDefinitionSchema } from "@milkdown/kit/preset/gfm";
import { undoCommand, redoCommand } from "@milkdown/kit/plugin/history";
import { toggleLinkCommand } from "@milkdown/kit/component/link-tooltip";
import { Plugin, PluginKey, NodeSelection, TextSelection, Selection } from "@milkdown/kit/prose/state";
import { editorViewCtx, parserCtx, serializerCtx } from "@milkdown/kit/core";
import { Fragment, Slice, DOMSerializer } from "@milkdown/kit/prose/model";
import { Mapping, ReplaceStep } from "@milkdown/kit/prose/transform";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";
import { lift } from "@milkdown/kit/prose/commands";
import { closeHistory } from "@milkdown/kit/prose/history";
import { sciFormat, toggleNamedMark, applyFormula, clearFormatting, markActive, formulaMarks, formulaAnalysis, insertSymbol, applyColor, colorAt, formulaTyping, setFormulaTyping, formulaTypingOn } from "./format.js";
import { findPlugin, initFind, openFind, closeFind, findOpen, findTest } from "./find.js";
import { texToOmml } from "./omml.js";
import { commentsPlugin, initComments, startComment, commentTest } from "./comments.js";
import { importWord, completeWordImport, wordImportReady, importTest, initImport, parseWordNoteLabel, wordPictureIdentity, wordPictureOrigin, normalizeImagePath as norm } from "./wordimport.js";
import { createToolbar, openSymbols, closePopups, formula, SELECTION_ICONS, openColorPalette, currentColor, setCurrentColor } from "./toolbar.js";
import { initKeys, setShortcuts, setNumberSeries, shortcutsSaved, shortcutOf, showCombo, keymap } from "./keys.js";
import { arranged, withOptionalCommands, menuRows } from "./customize.js";
import { openSettings, closeSettings, settingsOpen } from "./settings.js";
import { stylesFrom, applyStylesCss, sameStyles } from "./styles.js";
import { tableBorders, tableInfo, tableCommand, insertTable, presetOf, tableCaptionSide } from "./tables.js";
import { OBJ_CHAR, inlineText, parseCaption, cleanSeries, commonSeries, configureSeries, distinctSeries, wordSequence } from "./captions.js";
import "./rw.css";
import { compoundArchive } from "./compound-archive.js";
import { sendDroppedFiles } from "./file-drop.js";

const host = window.chrome && window.chrome.webview ? window.chrome.webview : null;
const outbox = [];   // messages sent while testing without a host (read by the test harness)
function send(msg) {
  const s = JSON.stringify(msg);
  if (host) host.postMessage(s); else outbox.push(msg);
}

// ---------------- texts (Chinese / English) ----------------
const TEXT = {
  zh: {
    set_tab_figures: "图片", paste_width: "ChemDraw 粘贴到正文的默认宽度", paste_width_hint: "占正文宽度的百分比（5–100%）。对接下来粘贴的结构和反应图生效。",
    paste_width_save: "保存默认宽度", paste_width_saved: "已保存 ChemDraw 粘贴宽度",
    menu_compound_archive: "查看结构档案 (Ctrl + Alt)",
    shift_typing: "在编辑器内，这组 Shift 按键现在会执行命令。",
    set_tab_custom: "自定义界面", cmd_customize: "自定义界面", custom_this: "自定义此菜单…", custom_format: "文字格式",
    custom_reset: "恢复默认布局", custom_add: "添加功能…", custom_up: "上移", custom_down: "下移", custom_hide: "移出此处",
    custom_hint: "拖动或用箭头调整顺序。点「添加功能」可以找回移出的项目。",
    surface_toolbar: "主工具栏", surface_tableTools: "表格工具栏", surface_figureMenu: "图片右键菜单", surface_textMenu: "正文右键菜单",
    surface_tableMenu: "表格右键菜单", surface_overlayMenu: "叠放结构右键菜单",
    name_copied: "用复制的文字命名", name_selection: "用选中文字命名", name_set_caption: "将文字设为题注",
    number_one: "更新 {s} 编号", cmd_numberAll: "更新全部编号", number_scope: "选择编号范围", number_auto: "编辑时自动编号",
    keys_g_number: "题注编号", series_other: "其他…", series_prompt: "题注称呼（例如 LC-MS 或反应路线）", series_error: "请输入含文字的称呼，可含数字、空格、点或连字符，最多 40 个字符。",
    home_title: "开始", home_recent: "最近文稿", home_empty: "新建或打开的文稿会出现在这里。",
    home_outline: "从英文 SI 提纲新建", home_forget: "从最近列表移除",
    home_blank: "新建空白文稿", home_open: "打开文稿…", tb_find_label: "查找", tb_settings_label: "设置",
    number_label: "更新编号", number_hint: "按文稿顺序更新各类题注；保留 1a 等手写子编号", number_done: "题注编号已更新", number_current: "题注编号已是最新", caption_series: "题注系列", caption_name_hint: "输入名称…",
    find_placeholder: "查找", find_replace_placeholder: "替换为", find_case: "区分大小写", find_word: "全字匹配", find_prev: "上一个（Shift+Enter）", find_next: "下一个（Enter）",
    find_toggle_replace: "替换（Ctrl+H）", find_close: "关闭（Esc）", find_replace: "替换", find_replace_all: "全部替换", find_none: "无结果", find_replaced: "已替换 {n} 处（Ctrl+Z 可以撤销）",
    tb_find: "查找和替换（Ctrl+F，替换 Ctrl+H）", tb_page: "页面设置",
    cmt_select_first: "先选中要批注的文字", cmt_placeholder: "批注内容（Ctrl+Enter 保存）", cmt_reply: "回复", cmt_delete: "删除", cmt_add: "添加批注", cmt_me: "我",
    menu_comment: "添加批注…", in_comment: "批注（先选中文字）", in_footnote: "脚注", in_endnote: "尾注",
    imp_title: "已从 Word 导回", imp_done: "从 Word 带回 {n} 处修改", imp_replaced: "用 Word 里的内容替换了正文（{n} 段）", imp_nothing: "Word 文件里没有新的修改",
    imp_revisions: "修订（Track Changes）已接受：{n} 处", imp_comments: "带回批注 {n} 条，显示在文字右边", imp_kept: "你在这里改过、Word 里没动的 {n} 处保留了你的版本",
    imp_conflicts: "{n} 处两边都改了：保留了这里的版本，Word 的版本放在旁边的批注里，请看一下", imp_pictures: "Word 里新加的图片 {n} 张，已存进项目",
    imp_equations: "Word 里新写或改过的公式 {n} 个，已转换成 LaTeX，请核对", imp_objects_updated: "{n} 张结构/谱图用了 Word 里改过的版本，可以接着双击编辑（原来的版本另存了一份）", imp_objects_added: "Word 里新加的结构/谱图 {n} 张，已变成可以双击编辑的图", imp_objects_both: "{n} 张图在 ESI 和 Word 里都改过：两个版本都留着，见旁边的批注",
    imp_missing: "{n} 张图在这个项目里找不到，没有放进来", imp_undo: "Ctrl+Z 可以一步撤销这次导回", imp_undo_objects: "Ctrl+Z 可以一步撤销这次导回的文字（图会保留 Word 里的版本）", imp_failed: "导回失败：",
    imp_document_changed: "文档已发生变化，请重新导回。",
    imp_conflict: "导回冲突：Word 里这段是：", imp_conflict_deleted_in_word: "导回冲突：Word 里删掉了这段，这里保留了它", imp_conflict_deleted_here: "导回冲突：这段在这里删掉了，但 Word 里改过，放回来了，请决定要不要",
    imp_picture_delete_conflict: "导回冲突：Word 删除了这张图片附近的原文。这里保留了本地改动，请核对。",
    imp_picture_move_conflict: "Word 移动了图片。ESI 保留了本地的位置，请核对。",
    imp_picture_content_conflict: "ESI 和 Word 都修改了这张图片。正文保留了 ESI 版本。Word 版本已保存到项目中的 {file}。",
    imp_picture_version_unknown: "无法确认 ESI 图片是否改变，正文保留原有引用。Word 版本已保存到项目中的 {file}。",
    imp_picture_occurrence_unknown: "正文中有多处图片使用相同标识，原有图片均保留。Word 版本已保存到项目中的 {file}。",
    imp_picture_recovered: "ESI 已删去同标识图片，Word 修改了其中的图片。Word 版本已保存到项目中的 {file}。",
    imp_note_move_conflict: "Word 把同一条注释移到了另一段。保留了 ESI 中的引用位置，请核对。",
    imp_note_content_conflict: "Word 在同一引用位置的注释正文不同。ESI 保留了现有引用。Word 正文为 ",
    imp_author: "Word 导回", imp_note_here: "（导回说明）", imp_figure: "图",
    ps_title: "页面设置", ps_paper: "纸张", ps_size: "尺寸", ps_orientation: "方向", ps_margins: "页边距", ps_top: "上", ps_bottom: "下", ps_left: "左", ps_right: "右",
    ps_paper_A4: "A4（21 × 29.7 cm）", ps_paper_Letter: "Letter 美国信纸（21.59 × 27.94 cm）", ps_paper_A5: "A5（14.8 × 21 cm）", ps_paper_B5: "B5 JIS（18.2 × 25.7 cm）", ps_paper_Legal: "Legal（21.59 × 35.56 cm）", ps_paper_custom: "自定义尺寸",
    ps_m_normal: "普通 2.54", ps_m_narrow: "窄 1.27", ps_m_moderate: "适中", ps_m_wide: "宽",
    ps_note: "导出 Word 和 PDF 时按这里的设置排版；每个项目各自保存。", ps_reset: "恢复默认（A4，2.54 cm）", ps_done: "完成",
    ps_pagenum: "页码", ps_pagenum_1: "1、2、3", ps_pagenum_S: "S1、S2、S3（SI 常用）", ps_pagenum_none: "不要页码",
    ps_header: "页眉", ps_header_ph: "例如 Supporting Information（可不填）",
    placeholder: "在这里写正文。把 NMR 数据（fid、实验文件夹、.jdf、.mnova）拖到这里就变成谱图；在 Mnova 或 ChemDraw 里复制后按 Ctrl+V，也能插入可以再编辑的图。",
    drophint: "松开鼠标：把 NMR 数据、ChemDraw 文件或图片放到这里（图下面的题注就是它的名字）",
    done: "完成编辑 ✓",
    dblclick: "双击，在左侧编辑这张图",
    pages: "共 {n} 页 · 这里只显示第 1 页",
    editing: "正在左侧的 {app} 里编辑",
    missing: "预览图还没有准备好",
    text: "文字", h1: "标题 1", h2: "标题 2", h3: "标题 3", h4: "标题 4", h5: "标题 5", h6: "标题 6",
    quote: "引用", divider: "分隔线", lists: "列表", bullet: "项目符号列表", ordered: "编号列表", task: "任务列表",
    advanced: "其他", code: "代码", table: "表格", math: "公式",
    bold: "粗体", italic: "斜体", strike: "删除线", icode: "行内代码", imath: "行内公式", link: "链接",
    filename: "文件名：{name}", follows: "跟随题注", manual: "手动设定", no_name: "（还没有名字）",
    menu_use_sel: "用“{t}”作这张图的文件名", menu_use_copied: "用刚复制的“{t}”作文件名", menu_rename: "改文件名…",
    menu_follow: "文件名改回跟随题注", menu_reveal: "在文件夹中显示", menu_edit: "在左侧编辑",
    menu_cut: "剪切", menu_copy: "复制", menu_paste: "粘贴",
    rename_title: "这张图的文件名（它的 Mnova / ChemDraw 文件和数据副本一起改名；题注不变）",
    rename_title_caption: "这张图的名字（题注里的名字、Mnova / ChemDraw 文件和数据副本一起改）",
    rename_title_part: "这张图的文件名（题注里作为文件名的那一段一起改）",
    ok: "确定", cancel: "取消",
    part: "题注中的一段", no_caption: "没有题注（名字保留）", menu_rename_caption: "改名…（题注一起改）",
    menu_show_below: "在图下方显示名称", menu_show_above: "在图上方显示名称",
    menu_set_caption_below: "设为上面这张图的题注", menu_set_caption_above: "设为下面这张图的题注",
    menu_size: "大小", size_original: "原始", size_custom: "自定义…", size_title: "图的宽度：占页面文字宽度的百分比（10–100）",
    overlay_size_title: "结构宽度占谱图宽度的百分比", size_positive: "请输入大于零的百分比，例如 23.5%。",
    resize_tip: "拖动改变大小", menu_copy_figure: "复制这张图", menu_cut_figure: "剪切这张图", menu_delete_figure: "删除这张图",
    fmt_bold: "加粗", fmt_italic: "斜体", fmt_underline: "下划线", fmt_strike: "删除线", fmt_sub: "下标", fmt_sup: "上标",
    menu_formula: "化学式 CH₂（数字变下标，电荷变上标）", menu_symbols: "插入希腊字母或符号…", menu_clear: "清除格式", menu_link: "链接…",
    tb_undo: "撤销 (Ctrl+Z)", tb_redo: "重做 (Ctrl+Y)", tb_style: "段落样式", tb_bold: "加粗", tb_italic: "斜体",
    tb_underline: "下划线", tb_strike: "删除线", tb_sub: "下标", tb_sup: "上标",
    tb_formula: "化学式：把光标放在 Cu2SO42- 这样的化学式里（或选中一段文字），数字变成下标、电荷变成上标（和 ChemDraw 的 CH₂ 一样；再点一次取消）",
    tb_formula_short: "化学式 CH₂", tb_symbols: "希腊字母和符号", tb_clear: "清除格式", tb_bullet: "项目符号列表", tb_ordered: "编号列表", tb_quote: "引用",
    tb_icode: "行内代码", tb_table: "插入表格（选择行数和列数）", tb_link: "链接", tb_math: "公式（LaTeX）", tb_hr: "分隔线",
    tb_insert: "插入谱图、结构或图片（NMR 数据、.mnova、.cdx、图片文件）…", tb_insert_label: "插入",
    tb_orientation: "页面方向（导出 PDF / Word 时也用这个方向）", tb_portrait: "纵向", tb_landscape: "横向",
    st_text: "正文", st_h1: "标题 1", st_h2: "标题 2", st_h3: "标题 3", st_quote: "引用", st_code: "代码块",
    sym_title: "希腊字母和符号", sym_recent: "最近使用", sym_greek: "希腊字母", sym_greek_upper: "大写与变体", sym_math: "数学与常用符号",
    sym_arrows: "箭头", sym_units: "单位与常用量（下标、上标已排好）", sym_hint: "也可以直接输入 \\alpha 再按空格 → α（Backspace 撤回）",
    formula_none: "这里没有要变成下标或上标的数字", page_landscape: "页面方向：横向（导出 PDF / Word 时按横向排版；右侧很宽时文字区也更宽）",
    page_portrait: "页面方向：纵向",
    // D25
    toc_title: "目录", toc_figures: "图表目录", toc_empty: "（文档里还没有标题：用“段落样式”设标题 1–3）", toc_figures_empty: "（还没有带题注的图）", pagebreak: "分页符",
    menu_layout: "版式", align_left: "左", align_center: "居中", align_right: "右",
    menu_overlay_up: "叠放到上面的图上（如把结构放到谱图上）", menu_overlay_down: "叠放到下面的图上",
    ov_tip: "拖动移位置，拖右下角改大小，双击在左侧编辑", ov_head: "叠放的图：{name}", menu_detach: "取消叠放（放回正文）", menu_delete_overlay: "删除这个叠放的图",
    tm_insert: "插入", tm_row_above: "上方行", tm_row_below: "下方行", tm_col_left: "左侧列", tm_col_right: "右侧列",
    tm_delete: "删除", tm_del_row: "行", tm_del_col: "列", tm_del_table: "整个表格",
    tm_borders: "框线", tb_b_top: "上框线", tb_b_bottom: "下框线", tb_b_left: "左框线", tb_b_right: "右框线", tb_b_all: "所有框线", tb_b_none: "无框线",
    tb_b_outside_sel: "外侧框线", tb_b_inside: "内部框线", tb_b_inside_h: "内部横框线", tb_b_inside_v: "内部竖框线",
    tm_styles: "样式", tb_b_three: "三线表", tb_b_grid: "网格", tb_b_outside: "只有外框", tb_b_nolines: "无线条", tm_align: "对齐",
    menu_delete_toc: "删除目录", menu_delete_pagebreak: "删除分页符",
    table_none: "光标不在表格里", table_min_rows: "表格至少要有表头和一行；要整个删掉请用“删除表格”", table_min_cols: "表格至少要有一列；要整个删掉请用“删除表格”",
    tb_align: "对齐方式（段落、图或表格的列）", tb_insert_menu: "插入：谱图和结构文件、表格、目录、分页符、公式…", tb_export: "导出为 Word 或 PDF", tb_export_label: "导出",
    tm_row_label: "表格", tm_row_above_t: "在上方插入行", tm_row_below_t: "在下方插入行", tm_col_left_t: "在左侧插入列", tm_col_right_t: "在右侧插入列",
    tm_del_row_t: "删除行", tm_del_col_t: "删除列", tm_del_table_t: "删除表格", tm_borders_t: "框线：对选中的格子（或光标所在的格子）加上或去掉线条", tm_borders_label: "框线",
    tb_b_three_t: "三线表：顶线和底线粗、表头下面一条细线（论文常用）", tb_b_grid_t: "网格：所有框线", tm_align_left: "这一列左对齐", tm_align_center: "这一列居中", tm_align_right: "这一列右对齐",
    tb_pen_thin: "细线", tb_pen_thick: "粗线", tb_pen_switch: "点这里换粗细",
    al_left: "左对齐", al_center: "居中", al_right: "右对齐", al_justify: "两端对齐",
    in_files: "谱图、结构或图片文件…", in_table: "表格…", in_toc: "目录", in_figures: "图表目录", in_pagebreak: "分页符",
    in_math: "公式（单独一行）", in_imath: "行内公式", in_link: "链接", in_hr: "分隔线",
    ex_docx: "导出为 Word", ex_pdf: "导出为 PDF", ex_import_word: "从 Word 导回…", grid_hint: "移动鼠标选择大小", grid_size: "{r} 行 × {c} 列", grid_or: "或输入", grid_rows: "行", grid_cols: "列", grid_insert: "插入", grid_rows_t: "行数（含表头那一行）", grid_cols_t: "列数", grid_note: "行数包括第一行（表头）；插入后还可以随时加减行和列",
    // D27: chemical formulas, font colour, styles, shortcuts, settings
    st_h4: "标题 4", st_h5: "标题 5", st_h6: "标题 6", st_modify: "修改样式（字体、大小、加粗…）…",
    tb_color: "字体颜色（点字母用上次的颜色）", tb_color_menu: "选择字体颜色", tb_settings: "设置：样式、快捷键、化学式",
    color_auto: "自动（黑色）", color_recent: "最近用过的颜色", color_more: "其他颜色…", menu_color: "字体颜色…",
    c_darkred: "深红", c_red: "红色", c_orange: "橙色", c_yellow: "黄色", c_lightgreen: "浅绿", c_green: "绿色", c_lightblue: "浅蓝", c_blue: "蓝色",
    c_darkblue: "深蓝", c_purple: "紫色", c_black: "黑色", c_darkgray: "深灰", c_gray: "灰色", c_lightgray: "浅灰", c_brown: "棕色", c_darkgreen: "深绿",
    c_navy: "藏青", c_steel: "钢蓝", c_rust: "赭色", c_magenta: "洋红",
    set_title: "设置", set_close: "关闭 (Esc)", set_tab_styles: "样式", set_tab_keys: "快捷键", set_tab_chem: "化学式",
    sty_normal: "正文", sty_title: "文档标题", sty_h1: "标题 1", sty_h2: "标题 2", sty_h3: "标题 3", sty_h4: "标题 4", sty_h5: "标题 5", sty_h6: "标题 6", sty_caption: "题注（图、表的说明）",
    sty_font: "字体", sty_font_zh: "中文", sty_font_en: "西文", sty_font_default: "默认", sty_size: "字号", sty_look: "字形", sty_align: "对齐",
    sty_align_none: "跟随段落", sty_spacing: "间距", sty_before: "段前", sty_after: "段后", sty_line: "行距", sty_line_1: "单倍", sty_line_15: "1.5 倍", sty_line_2: "2 倍",
    sty_sample: "示例 Sample：CuSO₄·5H₂O 的 ¹H NMR 谱图", sty_reset_one: "这个样式恢复默认", sty_reset_all: "全部恢复默认", sty_as_default: "用作新项目的默认",
    sty_note: "改动马上用在这个文档里（编辑器、导出的 Word 和 PDF 都一样）。“文档标题”是文档开头的第一个标题 1。字体选“默认”时，编辑器用屏幕字体，Word 用 Times New Roman / 宋体。",
    sty_default_saved: "已设为新项目的默认样式（以后新建的项目都用这套样式）",
    keys_hint: "点右边的快捷键，再按下新的组合：Ctrl、Alt、Shift 任选一到三个，加上字母、数字、F1–F12 或标点键。Esc 取消，Backspace 去掉。",
    keys_press: "请按下快捷键…", keys_press_long: "请按下新的快捷键（例如 Ctrl+Shift+F 或 Alt+2）；Esc 取消，Backspace 去掉这个快捷键", keys_none: "（无）",
    keys_g_text: "文字", keys_g_para: "段落", keys_g_insert: "插入", keys_g_file: "查找、导出和窗口",
    keys_change_t: "点一下，然后按下新的快捷键", keys_clear_t: "去掉这个快捷键", keys_default: "默认", keys_default_t: "恢复默认：{k}",
    keys_fixed: "{k} 是固定的（复制、粘贴、撤销、打开、保存等），不能改", keys_need_mod: "请用 Ctrl、Alt 或 Shift 搭配字母或数字，也可以按 F1–F12",
    keys_moved: "{k} 原来是“{c}”的快捷键，已经改给这里（“{c}”现在没有快捷键）", keys_reset_all: "全部恢复默认", keys_reset_done: "所有快捷键都恢复了默认",
    cmd_bold: "加粗", cmd_italic: "斜体", cmd_underline: "下划线", cmd_strike: "删除线", cmd_sub: "下标", cmd_sup: "上标", cmd_formula: "化学式 CH₂",
    cmd_color: "字体颜色（上次的颜色）", cmd_clear: "清除格式", cmd_code: "行内代码", cmd_normal: "正文", cmd_h1: "标题 1", cmd_h2: "标题 2", cmd_h3: "标题 3",
    cmd_h4: "标题 4", cmd_h5: "标题 5", cmd_h6: "标题 6", cmd_bullet: "项目符号列表", cmd_ordered: "编号列表", cmd_quote: "引用", cmd_codeBlock: "代码块",
    cmd_alignLeft: "左对齐", cmd_alignCenter: "居中", cmd_alignRight: "右对齐", cmd_alignJustify: "两端对齐",
    cmd_link: "链接", cmd_comment: "批注", cmd_pagebreak: "分页符", cmd_math: "公式（单独一行）", cmd_imath: "行内公式", cmd_table: "插入表格", cmd_symbols: "希腊字母和符号",
    cmd_files: "插入谱图、结构或图片文件", cmd_toc: "目录", cmd_hr: "分隔线", cmd_find: "查找", cmd_replace: "替换", cmd_exportWord: "导出为 Word", cmd_exportPdf: "导出为 PDF",
    cmd_importWord: "从 Word 导回", cmd_pageSetup: "页面设置", cmd_styles: "修改样式", cmd_settings: "设置",
    chem_head: "化学式（CH₂）", chem_auto: "输入时自动识别化学式（打完一个化学式后按空格、标点、回车或接着打中文，就自动排好下标和上标）",
    chem_auto_note: "只认得出明显是化学式的词，像 Figure S1、HEK293T、YTHDF2、METTL3 这样的名称不会动。自动排错了按 Ctrl+Z 就撤回这一次。",
    chem_examples_html: "<b>例子</b>：Cu2SO42- → Cu<sub>2</sub>SO<sub>4</sub><sup>2−</sup>；（NH4）2SO4 → (NH<sub>4</sub>)<sub>2</sub>SO<sub>4</sub>；[Fe(CN)6]4- → [Fe(CN)<sub>6</sub>]<sup>4−</sup>；Fe(CN)64- → Fe(CN)<sub>6</sub><sup>4−</sup>；Hg22+ → Hg<sub>2</sub><sup>2+</sup>；CuSO4.5H2O → CuSO<sub>4</sub>·5H<sub>2</sub>O；1H NMR → <sup>1</sup>H NMR；m6A → m<sup>6</sup>A；DMSO-d6 → DMSO-d<sub>6</sub>。",
    chem_button_note: "不想自动的时候，也可以把光标放在化学式里点工具栏的 CH₂（或按它的快捷键）；选中一整段再点，只会改其中的化学式。",
    formula_auto_on: "输入时自动识别化学式：开", formula_auto_off: "输入时自动识别化学式：关",
  },
  en: {
    set_tab_figures: "Figures", paste_width: "Default width for ChemDraw pastes", paste_width_hint: "Percentage of manuscript text width (5–100%). Applies to newly pasted structures and reaction schemes.",
    paste_width_save: "Save default width", paste_width_saved: "ChemDraw paste width saved",
    menu_compound_archive: "Inspect compound records (Ctrl + Alt)",
    shift_typing: "In the editor, this Shift combination now runs the command.",
    set_tab_custom: "Customize", cmd_customize: "Customize interface", custom_this: "Customize this menu…", custom_format: "Text formatting",
    custom_reset: "Restore default layout", custom_add: "Add a command…", custom_up: "Move up", custom_down: "Move down", custom_hide: "Remove from here",
    custom_hint: "Drag or use the arrows to change the order. Use Add a command to bring a removed item back.",
    surface_toolbar: "Main toolbar", surface_tableTools: "Table toolbar", surface_figureMenu: "Picture context menu", surface_textMenu: "Text context menu",
    surface_tableMenu: "Table context menu", surface_overlayMenu: "Overlay context menu",
    name_copied: "Name from copied text", name_selection: "Name from selected text", name_set_caption: "Use text as caption",
    number_one: "Renumber {s}", cmd_numberAll: "Renumber all captions", number_scope: "Choose series to renumber", number_auto: "Renumber automatically while editing",
    keys_g_number: "Caption numbering", series_other: "Other…", series_prompt: "Caption label (e.g. LC-MS or Reaction Map)", series_error: "Use up to 40 characters, including a letter. Spaces, numbers, periods and hyphens are allowed.",
    home_title: "Start", home_recent: "Recent manuscripts", home_empty: "Manuscripts you create or open will appear here.",
    home_outline: "New from SI outline", home_forget: "Remove from recent manuscripts",
    home_blank: "New blank manuscript", home_open: "Open manuscript…", tb_find_label: "Find", tb_settings_label: "Settings",
    number_label: "Renumber", number_hint: "Update each caption series in document order, keeping labels such as 1a", number_done: "Caption numbers updated", number_current: "Caption numbers are up to date", caption_series: "Caption series", caption_name_hint: "Enter a name…",
    find_placeholder: "Find", find_replace_placeholder: "Replace with", find_case: "Match case", find_word: "Whole words", find_prev: "Previous (Shift+Enter)", find_next: "Next (Enter)",
    find_toggle_replace: "Replace (Ctrl+H)", find_close: "Close (Esc)", find_replace: "Replace", find_replace_all: "Replace all", find_none: "No results", find_replaced: "Replaced {n} (Ctrl+Z undoes it)",
    tb_find: "Find and replace (Ctrl+F; replace Ctrl+H)", tb_page: "Page setup",
    cmt_select_first: "Select the words to comment on first", cmt_placeholder: "Comment (Ctrl+Enter saves)", cmt_reply: "Reply", cmt_delete: "Delete", cmt_add: "Add comment", cmt_me: "Me",
    menu_comment: "Add comment…", in_comment: "Comment (select words first)", in_footnote: "Footnote", in_endnote: "Endnote",
    imp_title: "Brought back from Word", imp_done: "{n} changes brought back from Word", imp_replaced: "The text was replaced with the Word version ({n} blocks)", imp_nothing: "The Word file has no new changes",
    imp_revisions: "Tracked changes accepted: {n}", imp_comments: "{n} comments brought back, shown to the right of the text", imp_kept: "{n} changes made here (not touched in Word) were kept",
    imp_conflicts: "{n} places were changed on both sides: this document's version was kept and Word's is in a comment next to it — please have a look", imp_pictures: "{n} pictures added in Word were saved in the project",
    imp_equations: "{n} equations written or changed in Word were turned into LaTeX — please check them", imp_objects_updated: "{n} structures/spectra take the version changed in Word and can be edited as before (the earlier version was kept)", imp_objects_added: "{n} structures/spectra added in Word are now figures you can double-click to edit", imp_objects_both: "{n} figures were changed here and in Word: both versions are kept, see the comment next to them",
    imp_missing: "{n} figures could not be found in this project and were left out", imp_undo: "Ctrl+Z undoes this import in one step", imp_undo_objects: "Ctrl+Z undoes the text of this import in one step (the figures keep the version from Word)", imp_failed: "Import failed:",
    imp_document_changed: "The document changed during preparation. Please import it again.",
    imp_conflict: "Import conflict: in Word this part reads: ", imp_conflict_deleted_in_word: "Import conflict: this part was deleted in Word and kept here", imp_conflict_deleted_here: "Import conflict: this part was deleted here but changed in Word, so it is back — please decide",
    imp_picture_delete_conflict: "Import conflict: Word removed original text near this picture. Local edits were kept. Please review this area.",
    imp_picture_move_conflict: "Word moved a picture. The picture is still at its local position. Please review the move.",
    imp_picture_content_conflict: "Both ESI and Word changed this picture. The document keeps the ESI version. The Word version is saved in the project at {file}.",
    imp_picture_version_unknown: "The ESI picture could not be compared with the exported version. The document keeps its existing reference. The Word version is saved in the project at {file}.",
    imp_picture_occurrence_unknown: "Several picture occurrences share an identity. The document keeps them. The Word version is saved in the project at {file}.",
    imp_picture_recovered: "ESI deleted the pictures sharing this identity, and Word changed some of them. The Word version is saved in the project at {file}.",
    imp_note_move_conflict: "Word moved the same note to a different paragraph. The ESI reference was kept. Please review the move.",
    imp_note_content_conflict: "The Word note at this reference has different text. ESI kept the existing note. Word text follows. ",
    imp_author: "Word import", imp_note_here: "(import note)", imp_figure: "figure",
    ps_title: "Page setup", ps_paper: "Paper", ps_size: "Size", ps_orientation: "Orientation", ps_margins: "Margins", ps_top: "Top", ps_bottom: "Bottom", ps_left: "Left", ps_right: "Right",
    ps_paper_A4: "A4 (21 × 29.7 cm)", ps_paper_Letter: "US Letter (21.59 × 27.94 cm)", ps_paper_A5: "A5 (14.8 × 21 cm)", ps_paper_B5: "B5 JIS (18.2 × 25.7 cm)", ps_paper_Legal: "Legal (21.59 × 35.56 cm)", ps_paper_custom: "Custom size",
    ps_m_normal: "Normal 2.54", ps_m_narrow: "Narrow 1.27", ps_m_moderate: "Moderate", ps_m_wide: "Wide",
    ps_note: "The Word and PDF export use these settings; each project keeps its own.", ps_reset: "Default (A4, 2.54 cm)", ps_done: "Done",
    ps_pagenum: "Page no.", ps_pagenum_1: "1, 2, 3", ps_pagenum_S: "S1, S2, S3 (for SI)", ps_pagenum_none: "No page numbers",
    ps_header: "Header", ps_header_ph: "e.g. Supporting Information (optional)",
    placeholder: "Write here. Drop NMR data (fid, experiment folder, .jdf, .mnova) here to make a spectrum figure, or copy in Mnova or ChemDraw and press Ctrl+V to insert an editable figure.",
    drophint: "Release to put the NMR data, ChemDraw file or picture here (the caption under it is its name)",
    done: "Done ✓",
    dblclick: "Double-click to edit this figure on the left",
    pages: "{n} pages · page 1 shown",
    editing: "Being edited in {app} on the left",
    missing: "Preview not ready yet",
    text: "Text", h1: "Heading 1", h2: "Heading 2", h3: "Heading 3", h4: "Heading 4", h5: "Heading 5", h6: "Heading 6",
    quote: "Quote", divider: "Divider", lists: "Lists", bullet: "Bullet list", ordered: "Numbered list", task: "Task list",
    advanced: "More", code: "Code", table: "Table", math: "Math",
    bold: "Bold", italic: "Italic", strike: "Strikethrough", icode: "Inline code", imath: "Inline math", link: "Link",
    filename: "File name: {name}", follows: "follows the caption", manual: "set by hand", no_name: "(no name yet)",
    menu_use_sel: "Use “{t}” as this figure's file name", menu_use_copied: "Use the copied “{t}” as file name", menu_rename: "Rename files…",
    menu_follow: "File name follows the caption again", menu_reveal: "Show in folder", menu_edit: "Edit on the left",
    menu_cut: "Cut", menu_copy: "Copy", menu_paste: "Paste",
    rename_title: "File name of this figure (its Mnova / ChemDraw file and data copies are renamed too; the caption stays)",
    rename_title_caption: "Name of this figure (the name in its caption, its Mnova / ChemDraw file and data copies change together)",
    rename_title_part: "File name of this figure (the part of the caption used as the file name changes too)",
    ok: "OK", cancel: "Cancel",
    part: "part of the caption", no_caption: "no caption (name kept)", menu_rename_caption: "Rename… (caption too)",
    menu_show_below: "Show the name below the figure", menu_show_above: "Show the name above the figure",
    menu_set_caption_below: "Make this the caption of the figure above", menu_set_caption_above: "Make this the caption of the figure below",
    menu_size: "Size", size_original: "Original", size_custom: "Custom…", size_title: "Figure width: percent of the page's text width (10–100)",
    overlay_size_title: "Structure width as a percentage of the spectrum width", size_positive: "Enter a percentage greater than zero, such as 23.5%.",
    resize_tip: "Drag to resize", menu_copy_figure: "Copy figure", menu_cut_figure: "Cut figure", menu_delete_figure: "Delete figure",
    fmt_bold: "Bold", fmt_italic: "Italic", fmt_underline: "Underline", fmt_strike: "Strikethrough", fmt_sub: "Subscript", fmt_sup: "Superscript",
    menu_formula: "Chemical formula CH₂ (numbers subscript, charges superscript)", menu_symbols: "Insert Greek letter or symbol…", menu_clear: "Clear formatting", menu_link: "Link…",
    tb_undo: "Undo (Ctrl+Z)", tb_redo: "Redo (Ctrl+Y)", tb_style: "Paragraph style", tb_bold: "Bold", tb_italic: "Italic",
    tb_underline: "Underline", tb_strike: "Strikethrough", tb_sub: "Subscript", tb_sup: "Superscript",
    tb_formula: "Chemical formula: put the cursor in a formula such as Cu2SO42- (or select text); numbers become subscripts, charges superscripts (as ChemDraw's CH₂; click again to undo)",
    tb_formula_short: "Chemical formula CH₂", tb_symbols: "Greek letters and symbols", tb_clear: "Clear formatting", tb_bullet: "Bullet list", tb_ordered: "Numbered list", tb_quote: "Quote",
    tb_icode: "Inline code", tb_table: "Insert table (choose rows and columns)", tb_link: "Link", tb_math: "Math (LaTeX)", tb_hr: "Divider",
    tb_insert: "Insert spectra, structures or pictures (NMR data, .mnova, .cdx, picture files)…", tb_insert_label: "Insert",
    tb_orientation: "Page orientation (also used for PDF / Word export)", tb_portrait: "Portrait", tb_landscape: "Landscape",
    st_text: "Normal text", st_h1: "Heading 1", st_h2: "Heading 2", st_h3: "Heading 3", st_quote: "Quote", st_code: "Code block",
    sym_title: "Greek letters and symbols", sym_recent: "Recently used", sym_greek: "Greek", sym_greek_upper: "Capitals and variants", sym_math: "Math and common symbols",
    sym_arrows: "Arrows", sym_units: "Units and quantities (sub- and superscripts set)", sym_hint: "Or type \\alpha and a space → α (Backspace undoes it)",
    formula_none: "No numbers here to make subscript or superscript", page_landscape: "Page orientation: landscape (used for PDF / Word export; the text may also be wider when the right side is very wide)",
    page_portrait: "Page orientation: portrait",
    // D25
    toc_title: "Contents", toc_figures: "List of figures", toc_empty: "(no headings yet: use Paragraph style to set Heading 1–3)", toc_figures_empty: "(no figures with captions yet)", pagebreak: "Page break",
    menu_layout: "Layout", align_left: "Left", align_center: "Center", align_right: "Right",
    menu_overlay_up: "Lay over the figure above (e.g. a structure on a spectrum)", menu_overlay_down: "Lay over the figure below",
    ov_tip: "Drag to move, drag the corner to resize, double-click to edit on the left", ov_head: "Laid-over figure: {name}", menu_detach: "Take it off (back into the text)", menu_delete_overlay: "Delete this laid-over figure",
    tm_insert: "Insert", tm_row_above: "Row above", tm_row_below: "Row below", tm_col_left: "Column left", tm_col_right: "Column right",
    tm_delete: "Delete", tm_del_row: "Row", tm_del_col: "Column", tm_del_table: "Table",
    tm_borders: "Borders", tb_b_top: "Top border", tb_b_bottom: "Bottom border", tb_b_left: "Left border", tb_b_right: "Right border", tb_b_all: "All borders", tb_b_none: "No border",
    tb_b_outside_sel: "Outside borders", tb_b_inside: "Inside borders", tb_b_inside_h: "Inside horizontal", tb_b_inside_v: "Inside vertical",
    tm_styles: "Style", tb_b_three: "Three-line", tb_b_grid: "Grid", tb_b_outside: "Outside only", tb_b_nolines: "No lines", tm_align: "Align",
    menu_delete_toc: "Delete table of contents", menu_delete_pagebreak: "Delete page break",
    table_none: "The cursor is not in a table", table_min_rows: "A table needs its header and one row; use Delete table to remove all of it", table_min_cols: "A table needs one column; use Delete table to remove all of it",
    tb_align: "Alignment (paragraph, figure or table column)", tb_insert_menu: "Insert: spectrum and structure files, table, contents, page break, math…", tb_export: "Export to Word or PDF", tb_export_label: "Export",
    tm_row_label: "Table", tm_row_above_t: "Insert row above", tm_row_below_t: "Insert row below", tm_col_left_t: "Insert column left", tm_col_right_t: "Insert column right",
    tm_del_row_t: "Delete row", tm_del_col_t: "Delete column", tm_del_table_t: "Delete table", tm_borders_t: "Borders: add or remove lines on the selected cells (or the cell with the cursor)", tm_borders_label: "Borders",
    tb_b_three_t: "Three-line table: thick top and bottom, a thin line under the header (as in papers)", tb_b_grid_t: "Grid: all borders", tm_align_left: "Align this column left", tm_align_center: "Center this column", tm_align_right: "Align this column right",
    tb_pen_thin: "Thin line", tb_pen_thick: "Thick line", tb_pen_switch: "click to switch",
    al_left: "Align left", al_center: "Center", al_right: "Align right", al_justify: "Justify",
    in_files: "Spectrum, structure or picture files…", in_table: "Table…", in_toc: "Table of contents", in_figures: "List of figures", in_pagebreak: "Page break",
    in_math: "Equation (own line)", in_imath: "Inline math", in_link: "Link", in_hr: "Divider",
    ex_docx: "Export to Word", ex_pdf: "Export to PDF", ex_import_word: "Bring back from Word…", grid_hint: "Move the mouse to choose the size", grid_size: "{r} rows × {c} columns", grid_or: "Or type", grid_rows: "rows", grid_cols: "columns", grid_insert: "Insert", grid_rows_t: "Rows (including the header row)", grid_cols_t: "Columns", grid_note: "Rows include the first (header) row; rows and columns can be added or removed later",
    // D27
    st_h4: "Heading 4", st_h5: "Heading 5", st_h6: "Heading 6", st_modify: "Modify styles (font, size, bold…)…",
    tb_color: "Font colour (the letter applies the last colour)", tb_color_menu: "Choose a font colour", tb_settings: "Settings: styles, shortcuts, formulas",
    color_auto: "Automatic (black)", color_recent: "Recent colours", color_more: "More colours…", menu_color: "Font colour…",
    c_darkred: "Dark red", c_red: "Red", c_orange: "Orange", c_yellow: "Yellow", c_lightgreen: "Light green", c_green: "Green", c_lightblue: "Light blue", c_blue: "Blue",
    c_darkblue: "Dark blue", c_purple: "Purple", c_black: "Black", c_darkgray: "Dark grey", c_gray: "Grey", c_lightgray: "Light grey", c_brown: "Brown", c_darkgreen: "Dark green",
    c_navy: "Navy", c_steel: "Steel blue", c_rust: "Rust", c_magenta: "Magenta",
    set_title: "Settings", set_close: "Close (Esc)", set_tab_styles: "Styles", set_tab_keys: "Shortcuts", set_tab_chem: "Formulas",
    sty_normal: "Normal text", sty_title: "Document title", sty_h1: "Heading 1", sty_h2: "Heading 2", sty_h3: "Heading 3", sty_h4: "Heading 4", sty_h5: "Heading 5", sty_h6: "Heading 6", sty_caption: "Caption (figures, tables)",
    sty_font: "Font", sty_font_zh: "Chinese", sty_font_en: "Western", sty_font_default: "Default", sty_size: "Size", sty_look: "Look", sty_align: "Alignment",
    sty_align_none: "As the paragraph", sty_spacing: "Spacing", sty_before: "Before", sty_after: "After", sty_line: "Line spacing", sty_line_1: "Single", sty_line_15: "1.5 lines", sty_line_2: "Double",
    sty_sample: "Sample: the ¹H NMR spectrum of CuSO₄·5H₂O", sty_reset_one: "Reset this style", sty_reset_all: "Reset all styles", sty_as_default: "Use for new projects",
    sty_note: "Changes apply to this document at once (editor, Word and PDF alike). The document title is the first Heading 1 at the very start. With the font on Default the editor uses screen fonts and Word uses Times New Roman / SimSun.",
    sty_default_saved: "Saved as the styles of new projects",
    keys_hint: "Click a shortcut, then press the new keys: one to three of Ctrl, Alt and Shift with a letter, a digit, F1–F12 or a punctuation key. Esc cancels, Backspace removes.",
    keys_press: "Press the keys…", keys_press_long: "Press the new shortcut (for example Ctrl+Shift+F or Alt+2); Esc cancels, Backspace removes it", keys_none: "(none)",
    keys_g_text: "Text", keys_g_para: "Paragraph", keys_g_insert: "Insert", keys_g_file: "Find, export and windows",
    keys_change_t: "Click, then press the new shortcut", keys_clear_t: "Remove this shortcut", keys_default: "Default", keys_default_t: "Back to the default: {k}",
    keys_fixed: "{k} is fixed (copy, paste, undo, open, save…) and cannot be changed", keys_need_mod: "Use Ctrl, Alt or Shift with a letter or digit, or a function key (F1–F12)",
    keys_moved: "{k} was the shortcut of “{c}”; it is here now (“{c}” has none)", keys_reset_all: "Reset all shortcuts", keys_reset_done: "All shortcuts are back to their defaults",
    cmd_bold: "Bold", cmd_italic: "Italic", cmd_underline: "Underline", cmd_strike: "Strikethrough", cmd_sub: "Subscript", cmd_sup: "Superscript", cmd_formula: "Chemical formula CH₂",
    cmd_color: "Font colour (last colour)", cmd_clear: "Clear formatting", cmd_code: "Inline code", cmd_normal: "Normal text", cmd_h1: "Heading 1", cmd_h2: "Heading 2", cmd_h3: "Heading 3",
    cmd_h4: "Heading 4", cmd_h5: "Heading 5", cmd_h6: "Heading 6", cmd_bullet: "Bullet list", cmd_ordered: "Numbered list", cmd_quote: "Quote", cmd_codeBlock: "Code block",
    cmd_alignLeft: "Align left", cmd_alignCenter: "Center", cmd_alignRight: "Align right", cmd_alignJustify: "Justify",
    cmd_link: "Link", cmd_comment: "Comment", cmd_pagebreak: "Page break", cmd_math: "Equation (own line)", cmd_imath: "Inline math", cmd_table: "Insert table", cmd_symbols: "Greek letters and symbols",
    cmd_files: "Insert spectrum, structure or picture files", cmd_toc: "Table of contents", cmd_hr: "Divider", cmd_find: "Find", cmd_replace: "Replace", cmd_exportWord: "Export to Word", cmd_exportPdf: "Export to PDF",
    cmd_importWord: "Bring back from Word", cmd_pageSetup: "Page setup", cmd_styles: "Modify styles", cmd_settings: "Settings",
    chem_head: "Chemical formulas (CH₂)", chem_auto: "Format chemical formulas while typing (after a formula, a space, punctuation, Enter or Chinese text sets the subscripts and superscripts)",
    chem_auto_note: "Only words that clearly are formulas change; names such as Figure S1, HEK293T, YTHDF2 or METTL3 stay as typed. Ctrl+Z right after takes an automatic change back.",
    chem_examples_html: "<b>Examples</b>: Cu2SO42- → Cu<sub>2</sub>SO<sub>4</sub><sup>2−</sup>; (NH4)2SO4 → (NH<sub>4</sub>)<sub>2</sub>SO<sub>4</sub>; [Fe(CN)6]4- → [Fe(CN)<sub>6</sub>]<sup>4−</sup>; Fe(CN)64- → Fe(CN)<sub>6</sub><sup>4−</sup>; Hg22+ → Hg<sub>2</sub><sup>2+</sup>; CuSO4.5H2O → CuSO<sub>4</sub>·5H<sub>2</sub>O; 1H NMR → <sup>1</sup>H NMR; m6A → m<sup>6</sup>A; DMSO-d6 → DMSO-d<sub>6</sub>.",
    chem_button_note: "Otherwise: put the cursor in a formula and click CH₂ on the toolbar (or press its shortcut); with a whole paragraph selected only the formulas in it change.",
    formula_auto_on: "Formatting formulas while typing: on", formula_auto_off: "Formatting formulas while typing: off",
  },
};
const language = ref("zh");
function T(k) { return TEXT[language.value][k] || TEXT.en[k] || k; }

// ---------------- figures ----------------
const meta = new Map();       // object id -> { id, src, v, pages, kind }
const versions = new Map();   // normalized preview path -> version token
const views = new Set();      // live figure views
const compounds = compoundArchive({
  send, gen: () => docGen, zh: () => language.value === "zh", editable: () => !!edView(),
  openInTools: host ? selection => send({type:"archiveNavigate",gen:docGen,...selection}) : null,
  meta: id => meta.get(id), remember: o => rememberObjects([o]), notice: msg => toast(msg, "error"),
  caption: id => {
    const view = edView(), group = view && figureGroups(view.state.doc).find(g => g.id === id);
    return group ? (group.c?.label || meta.get(id)?.caption || "Figure") : "";
  }
});
let archiveWatching = false, lastArchiveLabels = "";
function publishArchiveLabels(force=false) {
  const view=edView(); if(!archiveWatching || !view)return;
  const labels=Object.fromEntries(figureGroups(view.state.doc).map(g=>[g.id,g.c?.label||meta.get(g.id)?.caption||"Figure"]));
  const serialized=JSON.stringify(labels);
  if(force || lastArchiveLabels!==serialized){lastArchiveLabels=serialized;send({type:"archiveLabels",gen:docGen,labels});}
}
let editingId = "";

function objectIdOf(title) { const t = String(title || ""); return t.startsWith("rw:") ? t.slice(3).trim() : ""; }
function shownSrc(src) {
  const v = versions.get(norm(src));
  if (!v) return src;
  return src + (String(src).indexOf("?") >= 0 ? "&" : "?") + "rwv=" + encodeURIComponent(v);
}
function rememberObjects(list) {
  for (const o of list || []) {
    if (!o || !o.id) continue;
    meta.set(o.id, o);
    if (o.src && o.v) versions.set(norm(o.src), String(o.v));
  }
}
function refreshViews(filter) { for (const v of views) if (!filter || filter(v)) v.render(); }

const figureView = $view(imageSchema.node, () => (node, view, getPos) => {
  let cur = node;
  const dom = document.createElement("span");
  dom.className = "rw-figure";
  const img = document.createElement("img");
  img.draggable = false;
  const badge = document.createElement("span"); badge.className = "rw-badge";
  const state = document.createElement("span"); state.className = "rw-state";
  const missing = document.createElement("span"); missing.className = "rw-missing-note";
  // while the figure is edited on the left: a button on its frame ends editing (everything is saved by itself)
  const done = document.createElement("button"); done.type = "button"; done.className = "rw-done"; done.hidden = true;
  done.addEventListener("mousedown", (e) => { e.preventDefault(); e.stopPropagation(); });
  done.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); requestFinish("done button"); });
  // drag the corner to change the size (D24); the width is kept in the figure's identity line
  const grip = document.createElement("span"); grip.className = "rw-resize";
  grip.addEventListener("mousedown", (e) => startResize(e, entry, dom));
  dom.append(img, badge, state, done, missing, grip);
  img.addEventListener("error", () => { dom.classList.add("rw-missing"); missing.textContent = T("missing"); });
  img.addEventListener("load", () => { dom.classList.remove("rw-missing"); missing.textContent = ""; });
  const entry = {
    get id() { return objectIdOf(cur.attrs.title); },
    get src() { return cur.attrs.src; },
    render() {
      const id = objectIdOf(cur.attrs.title);
      const want = shownSrc(cur.attrs.src);
      if (img.getAttribute("src") !== want) img.setAttribute("src", want);
      img.alt = cur.attrs.alt || "";
      const mt = id ? meta.get(id) : null;
      dom.title = id ? T("dblclick") + (namesEnabled && mt && mt.name ? "\n" + T("filename").replace("{name}", mt.name) + " · " + T(nameModeLabel(id, view)) : "") :
        wordPictureIdentity(cur.attrs.title) ? "" : (cur.attrs.title || "");
      dom.classList.toggle("rw-object", !!id);
      const w = id ? figWidths.get(id) || 0 : 0;
      const over = id ? isOverlay(id) : false;
      dom.classList.toggle("rw-overlaid", over);
      if (!dom.classList.contains("rw-resizing")) { dom.style.width = w && !over ? w + "%" : ""; dom.classList.toggle("rw-sized", !!w && !over); }
      grip.title = T("resize_tip");
      renderOverlays(dom, id);
      if (id) dom.setAttribute("data-rw-id", id); else dom.removeAttribute("data-rw-id");
      const m = id ? meta.get(id) : null;
      const pages = m && Number(m.pages) > 1 ? Number(m.pages) : 0;
      badge.textContent = pages ? T("pages").replace("{n}", pages) : "";
      badge.hidden = !pages;
      const editing = !!id && id === editingId;
      dom.classList.toggle("rw-editing", editing);
      state.textContent = editing ? T("editing").replace("{app}", (m && m.kind) || "") : "";
      state.hidden = !editing;
      done.textContent = T("done");
      done.hidden = !editing;
    },
  };
  entry.render();
  views.add(entry);
  dom.addEventListener("dblclick", (e) => {
    e.preventDefault(); e.stopPropagation();
    if (e.ctrlKey && e.altKey && ["Image","ChemDraw"].includes(meta.get(entry.id)?.kind)) {
      compounds.pick(entry.id, dom);
      return;
    }
    openedId = entry.id;
    // the next figure from the desktop program goes after the one being edited
    try { const p = typeof getPos === "function" ? getPos() : null; if (p != null) setInsertPoint(view, p + cur.nodeSize); } catch (_) { }
    send({ type: "openObject", id: entry.id, src: entry.src });
  });
  return {
    dom,
    update(n) { if (n.type !== cur.type) return false; cur = n; entry.render(); return true; },
    destroy() { views.delete(entry); },
    ignoreMutation() { return true; },
    stopEvent(e) { return e.type === "dblclick" || (e.target && e.target.closest && !!e.target.closest(".rw-done, .rw-resize, .rw-ov")); },
    selectNode() { dom.classList.add("ProseMirror-selectednode"); },
    deselectNode() { dom.classList.remove("ProseMirror-selectednode"); },
  };
});

// The structures laid over a figure, drawn inside its frame: drag to move, corner to resize, double-click to edit.
function renderOverlays(dom, baseId) {
  const want = baseId ? overlaysOf(baseId) : [];
  for (const el of Array.from(dom.querySelectorAll(":scope > .rw-ov"))) if (!want.includes(el.getAttribute("data-ov-id"))) el.remove();
  for (const cid of want) {
    let el = dom.querySelector(':scope > .rw-ov[data-ov-id="' + cid + '"]');
    if (!el) el = makeOverlayElement(dom, cid);
    const o = figLayout.get(cid) || {}, m = meta.get(cid) || {};
    if (!el.classList.contains("rw-moving")) {
      el.style.left = (o.x || 0) + "%"; el.style.top = (o.y || 0) + "%"; el.style.width = (figWidths.get(cid) || 30) + "%";
    }
    const img = el.querySelector("img"), src = m.src ? shownSrc(m.src) : "";
    if (src && img.getAttribute("src") !== src) img.setAttribute("src", src);
    el.classList.toggle("rw-editing", cid === editingId);
    el.title = T("ov_tip");
    const done = el.querySelector(".rw-done"); done.hidden = cid !== editingId; done.textContent = T("done");
  }
}
function makeOverlayElement(dom, cid) {
  const el = document.createElement("span"); el.className = "rw-ov"; el.setAttribute("data-ov-id", cid);
  const img = document.createElement("img"); img.draggable = false;
  const grip = document.createElement("span"); grip.className = "rw-resize";
  const done = document.createElement("button"); done.type = "button"; done.className = "rw-done"; done.hidden = true;
  done.addEventListener("mousedown", (e) => { e.preventDefault(); e.stopPropagation(); });
  done.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); requestFinish("done button"); });
  el.append(img, grip, done);
  el.addEventListener("dblclick", (e) => { e.preventDefault(); e.stopPropagation(); openedId = cid; send({ type: "openObject", id: cid, src: (meta.get(cid) || {}).src }); });
  el.addEventListener("mousedown", (e) => {
    if (e.button !== 0 || !crepe || crepe.readonly || e.target.closest(".rw-done")) return;
    e.preventDefault(); e.stopPropagation();
    dragOverlay(e, dom, el, cid, !!e.target.closest(".rw-resize"));
  });
  dom.appendChild(el);
  return el;
}
function dragOverlay(e, dom, el, cid, resize) {
  const box = dom.getBoundingClientRect(), r0 = el.getBoundingClientRect();
  if (!box.width || !box.height) return;
  const sx = e.clientX, sy = e.clientY;
  const x0 = (r0.left - box.left) / box.width * 100, y0 = (r0.top - box.top) / box.height * 100, w0 = r0.width / box.width * 100;
  let x = x0, y = y0, w = w0, moved = false;
  el.classList.add("rw-moving");
  document.querySelectorAll(".rw-ov.rw-picked").forEach((o) => o.classList.remove("rw-picked"));
  el.classList.add("rw-picked");
  const move = (ev) => {
    const dx = (ev.clientX - sx) / box.width * 100, dy = (ev.clientY - sy) / box.height * 100;
    if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) > 2) moved = true;
    if (resize) { w = Math.max(1, w0 + dx); el.style.width = w + "%"; }
    else {
      x = Math.max(-20, Math.min(100 - w0 / 2, x0 + dx)); y = Math.max(-20, Math.min(95, y0 + dy));
      el.style.left = x + "%"; el.style.top = y + "%";
    }
  };
  const up = (ev) => {
    document.removeEventListener("mousemove", move, true);
    document.removeEventListener("mouseup", up, true);
    el.classList.remove("rw-moving");
    if (!moved) return;
    if (resize) setLayout(cid, { width: Math.round(w) }); else setLayout(cid, { x, y });
  };
  document.addEventListener("mousemove", move, true);
  document.addEventListener("mouseup", up, true);
}
document.addEventListener("mousedown", (e) => { if (!(e.target && e.target.closest && e.target.closest(".rw-ov"))) document.querySelectorAll(".rw-ov.rw-picked").forEach((o) => o.classList.remove("rw-picked")); }, true);

// Dropping a figure (dragged by its picture) onto another figure lays it over that one, where it was dropped.
// (as a DOM event handler: Crepe's drop indicator handles drops before any later handleDrop)
const overlayDrop = $prose(() => new Plugin({
  props: {
    handleDOMEvents: {
      drop(view, event) {
        const dragging = view.dragging;
        if (!dragging || dropCopies(view, event) || !dragging.slice || !crepe || crepe.readonly) return false;
        let childId = "", count = 0;
        dragging.slice.content.descendants((n) => { if (n.type.name === "image") { count++; childId = objectIdOf(n.attrs.title); } });
        if (count !== 1 || !childId) return false;
        const hit = document.elementFromPoint(event.clientX, event.clientY);
        const target = hit && hit.closest ? hit.closest(".rw-figure.rw-object:not(.rw-overlaid)") : null;
        const baseId = target ? target.getAttribute("data-rw-id") : "";
        if (!baseId || baseId === childId || isOverlay(baseId)) return false;
        const r = target.getBoundingClientRect();
        const w = initialOverlayWidth(childId);
        const x = Math.max(0, Math.min(100 - w, (event.clientX - r.left) / r.width * 100 - w / 2));
        const y = Math.max(0, Math.min(90, (event.clientY - r.top) / r.height * 100 - 5));
        document.querySelectorAll(".rw-drop-target").forEach((el) => el.classList.remove("rw-drop-target"));
        if (!attachOverlay(childId, baseId, x, y, w)) return false;
        event.preventDefault();
        view.dragging = null;
        return true;
      },
    },
  },
}));
document.addEventListener("dragover", (e) => {
  const view = editorView();
  document.querySelectorAll(".rw-drop-target").forEach((el) => el.classList.remove("rw-drop-target"));
  if (!view || !view.dragging || draggingFiles(e)) return;
  const t = e.target && e.target.closest ? e.target.closest(".rw-figure.rw-object:not(.rw-overlaid)") : null;
  if (t && !t.classList.contains("ProseMirror-selectednode")) t.classList.add("rw-drop-target");
}, true);
document.addEventListener("dragend", () => document.querySelectorAll(".rw-drop-target").forEach((el) => el.classList.remove("rw-drop-target")), true);

// The "<!-- rw-object ... -->" line identifies a figure for other Markdown editors; it is hidden here.
// D25: "<!-- rw-toc -->" (table of contents), "<!-- rw-toc figures -->" (list of figures) and "<!-- rw-pagebreak -->"
// are shown as what they stand for; "<!-- rw-align center -->" at the end of a paragraph is its alignment (hidden).
const markerView = $view(htmlSchema.node, () => (node) => {
  const v = String(node.attrs.value || "");
  const dom = document.createElement("span");
  dom.setAttribute("data-type", "html");
  dom.setAttribute("data-value", v);
  let widget = false;
  if (/^<!-- rw-toc\b/.test(v)) { dom.className = "rw-toc"; dom.setAttribute("data-kind", /figures/.test(v) ? "figures" : "headings"); dom.contentEditable = "false"; widget = true; setTimeout(() => renderTocs(), 0); }
  else if (/^<!-- rw-pagebreak\b/.test(v)) { dom.className = "rw-pagebreak"; dom.contentEditable = "false"; dom.textContent = T("pagebreak"); widget = true; }
  else if (ALIGN_RE.test(v)) dom.className = "rw-attr";
  else if (v.startsWith("<!-- rw-")) dom.className = "rw-marker"; else dom.textContent = v;
  return {
    dom,
    stopEvent: (e) => widget && e.type !== "contextmenu" && e.type !== "dragstart",
    update(n) { return n.type === node.type && n.attrs.value === v; },
    ignoreMutation() { return true; },
  };
});

// ---------------- figure size (D24) ----------------
// A figure's width is kept in its hidden identity line as "width=NN%" (of the page's text width), so other Markdown
// tools and the later PDF / Word export can use it; without it the picture has its natural size (at most the text
// width). Set from the right-click menu or by dragging the figure's corner; one undo step either way.
const figWidths = new Map();   // object id -> percent
const figLayout = new Map();   // object id -> { align, over, x, y } (D25)
const LAYOUT_ATTRS = ["over", "x", "y", "width", "align"];
function positivePercent(value) {
  const text = String(value || "").trim().replace(",", ".");
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?\s*%?$/i.test(text)) return 0;
  const number = Number(text.replace(/%$/, ""));
  return Number.isFinite(number) && number > 0 ? number : 0;
}
function parseMarker(v) {
  v = String(v || "");
  const get = (k) => { const m = new RegExp(" " + k + "=(\\S+)").exec(v.split(" file=")[0]); return m ? m[1] : ""; };
  const over = get("over"), size = get("width");
  const width = size.endsWith("%") ? positivePercent(size) : 0;
  return {
    id: get("id"), kind: get("kind"), over, x: Number(get("x")) || 0, y: Number(get("y")) || 0,
    width: width && !over ? Math.max(5, Math.min(100, width)) : width, align: /^(left|center|right)$/.test(get("align")) ? get("align") : "",
  };
}
// the identity line with some layout attributes changed (null or "" removes one); file= stays last
function markerWith(value, changes) {
  const v = String(value || ""), cut = v.indexOf(" file="), head = cut >= 0 ? v.slice(0, cut) : v.replace(/ -->$/, ""), tail = cut >= 0 ? v.slice(cut) : " -->";
  // all layout attributes rewritten in one order: over x y width align
  const cur = {};
  for (const k of LAYOUT_ATTRS) { const m = new RegExp(" " + k + "=(\\S+)").exec(head); if (m) cur[k] = k === "width" ? parseFloat(m[1]) : m[1]; }
  let h = head;
  for (const k of LAYOUT_ATTRS) h = h.replace(new RegExp(" " + k + "=\\S+"), "");
  const all = { ...cur, ...changes };
  for (const k of LAYOUT_ATTRS) {
    const val = all[k];
    if (val == null || val === "" || (k === "width" && !Number(val))) continue;
    h += " " + k + "=" + (k === "width" ? Number(val) + "%" : k === "x" || k === "y" ? Math.round(Number(val) * 10) / 10 : val);
  }
  return h + tail;
}
function scanWidths(doc) {
  const next = new Map(), lay = new Map();
  for (let i = 0; i < doc.childCount; i++) {
    const id = markerIdOf(doc.child(i));
    if (!id) continue;
    const m = parseMarker(doc.child(i).firstChild.attrs.value);
    if (m.width) next.set(id, m.width);
    if (m.align || m.over) lay.set(id, { align: m.align, over: m.over, x: m.x, y: m.y });
  }
  const changed = new Set();
  const markChanged = (id) => {
    changed.add(id);
    // The visible overlay is rendered by its base figure, including for width-only edits.
    const previousBase = figLayout.get(id)?.over;
    const nextBase = lay.get(id)?.over;
    if (previousBase) changed.add(previousBase);
    if (nextBase) changed.add(nextBase);
  };
  for (const [id, w] of next) if (figWidths.get(id) !== w) markChanged(id);
  for (const id of figWidths.keys()) if (!next.has(id)) markChanged(id);
  const key = (o) => (o ? [o.align, o.over, o.x, o.y].join("|") : "");
  for (const [id, o] of lay) if (key(figLayout.get(id)) !== key(o)) markChanged(id);
  for (const id of figLayout.keys()) if (!lay.has(id)) markChanged(id);
  figWidths.clear();
  for (const [id, w] of next) figWidths.set(id, w);
  figLayout.clear();
  for (const [id, o] of lay) figLayout.set(id, o);
  if (changed.size) refreshViews((v) => changed.has(v.id));
}
const widthWatcher = $prose(() => new Plugin({
  view: (view) => { scanWidths(view.state.doc); return { update(v, prev) { if (v.state.doc !== prev.doc) scanWidths(v.state.doc); } }; },
}));
// Changes layout attributes of a figure's identity line (one undo step); a figure without one gets one.
function setLayout(id, changes, tr0) {
  const view = editorView();
  if (!view || !id || !crepe || crepe.readonly) return false;
  const tr = tr0 || view.state.tr, doc = tr.doc, schema = view.state.schema;
  const mi = markerIndexOf(doc, id);
  if (mi >= 0) {
    const pos = topPos(doc, mi) + 1, node = doc.nodeAt(pos), old = String(node.attrs.value || "");
    const v = markerWith(old, changes);
    if (v === old && !tr0) return false;
    if (v !== old) tr.setNodeMarkup(pos, null, { ...node.attrs, value: v });
  } else {
    const ii = imageIndexOf(doc, id);
    if (ii < 0) return false;
    const m = meta.get(id) || {};
    const v = markerWith("<!-- rw-object id=" + id + " kind=" + (m.kind || "Image") + (m.file ? " file=" + m.file : "") + " -->", changes);
    tr.insert(topPos(doc, ii), schema.nodes.paragraph.create(null, schema.nodes.html.create({ value: v })));
  }
  if (!tr0) view.dispatch(closeHistory(tr));   // every layout change is its own undo step
  return true;
}
function setWidth(id, pct) {
  const w = pct ? Math.max(10, Math.min(100, Math.round(Number(pct)))) : 0;
  return setLayout(id, { width: w || null });
}
function setAlign(id, align) { return setLayout(id, { align: align === "left" ? null : align }); }

// ---------------- a figure on top of another figure (D25) ----------------
// Jenny: "很多谱图需要把 chemdraw 的结构附上" - a structure is laid over a spectrum and dragged where it should be.
// It stays its own object (double-click edits it in ChemDraw). Its identity line says where: over=<spectrum id>
// x=, y= (top-left corner, percent of the spectrum's width / height) and width= (percent of the spectrum's width).
// In the Markdown it comes right after the spectrum's caption, so other editors show it under the spectrum.
function overlaysOf(baseId) { const out = []; for (const [id, o] of figLayout) if (o.over === baseId) out.push(id); return out; }
function isOverlay(id) { const o = figLayout.get(id); return !!(o && o.over); }
function overlayBlocks(doc, id) {   // [marker index, image index] of an overlay
  const mi = markerIndexOf(doc, id), ii = imageIndexOf(doc, id);
  return { mi, ii };
}
function attachOverlay(childId, baseId, x, y, w) {
  const view = editorView();
  if (!view || !crepe || crepe.readonly || !childId || !baseId || childId === baseId) return false;
  let doc = view.state.doc;
  const groups = figureGroups(doc), g = groups.find((h) => h.id === childId), base = groups.find((h) => h.id === baseId);
  if (!g || !base || overlaysOf(childId).length) return false;
  const schema = view.state.schema, tr = view.state.tr.setMeta(groupKey, true);
  // the child's blocks (identity line, picture, caption) leave their place
  const imgNode = doc.child(g.img), markerNode = g.marker >= 0 ? doc.child(g.marker) : null;
  const from = topPos(doc, g.start), to = topPos(doc, g.end + 1);
  tr.delete(from, to);
  const m = meta.get(childId) || {};
  const value = markerWith(markerNode ? markerNode.firstChild.attrs.value : "<!-- rw-object id=" + childId + " kind=" + (m.kind || "Image") + (m.file ? " file=" + m.file : "") + " -->",
    { over: baseId, x, y, width: w, align: null });
  // and go after the base figure's caption (and its other overlays)
  const nb = figureGroups(tr.doc).find((h) => h.id === baseId);
  let at = topPos(tr.doc, nb.end + 1);
  // its picture's alt text no longer names a caption of its own
  const content = mapFragment(imgNode.content, (n) => (n.type.name === "image" ? n.type.create({ ...n.attrs, alt: m.kind || "Structure" }, n.content, n.marks) : n));
  tr.insert(at, [schema.nodes.paragraph.create(null, schema.nodes.html.create({ value })), schema.nodes.paragraph.create(null, content)]);
  view.dispatch(closeHistory(tr).scrollIntoView());
  return true;
}
function detachOverlay(childId) {
  const view = editorView();
  if (!view || !isOverlay(childId)) return false;
  return setLayout(childId, { over: null, x: null, y: null, width: null });
}
const CHEMDRAW_DEFAULT_WIDTH = 10;
function initialOverlayWidth(id) {
  return meta.get(id)?.kind === "ChemDraw" ? CHEMDRAW_DEFAULT_WIDTH : 30;
}
// Keep newly attached structures near the top-right corner of the spectrum.
function attachToNeighbour(childId, dir) {
  const view = editorView();
  if (!view) return;
  const groups = figureGroups(view.state.doc).filter((h) => !isOverlay(h.id));
  const k = groups.findIndex((h) => h.id === childId);
  const base = dir < 0 ? groups[k - 1] : groups[k + 1];
  const width = initialOverlayWidth(childId);
  if (base) attachOverlay(childId, base.id, 96 - width, 4, width);
}

function startResize(e, entry, dom) {
  if (e.button !== 0 || !crepe || crepe.readonly) return;
  e.preventDefault(); e.stopPropagation();
  const id = entry.id, colEl = dom.parentElement;
  const col = colEl ? colEl.getBoundingClientRect().width : 0;
  if (!id || !col) return;
  const startX = e.clientX, startW = dom.getBoundingClientRect().width;
  let pct = Math.round(startW / col * 100);
  const tip = document.createElement("span"); tip.className = "rw-size-tip"; tip.textContent = pct + "%";
  dom.appendChild(tip);
  dom.classList.add("rw-resizing");
  const move = (ev) => {
    pct = Math.max(10, Math.min(100, Math.round((startW + ev.clientX - startX) / col * 100)));
    dom.style.width = pct + "%"; dom.classList.add("rw-sized"); tip.textContent = pct + "%";
  };
  const end = (cancel) => {
    document.removeEventListener("mousemove", move, true);
    document.removeEventListener("mouseup", up, true);
    document.removeEventListener("keydown", esc, true);
    tip.remove(); dom.classList.remove("rw-resizing");
    if (cancel || !setWidth(id, pct)) entry.render();
    const v = editorView(); if (v) v.focus();
  };
  const up = (ev) => { ev.preventDefault(); end(false); };
  const esc = (ev) => { if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); end(true); } };
  document.addEventListener("mousemove", move, true);
  document.addEventListener("mouseup", up, true);
  document.addEventListener("keydown", esc, true);
}

// ---------------- ending the editing of a figure ----------------
// While a figure is edited on the left: a click anywhere in the document (except on that figure), typing, Esc or the
// button on its frame ends it, like an embedded object in Word. The program saves everything by itself.
let finishAsked = "";
function requestFinish(reason) {
  if (!editingId || finishAsked === editingId) return;
  finishAsked = editingId;
  send({ type: "finishEditing", id: editingId, reason });
}
let finishTimer = 0;
document.addEventListener("mousedown", (e) => {
  if (!editingId || e.button !== 0) return;
  const fig = e.target && e.target.closest ? e.target.closest(".rw-figure") : null;
  if (fig && fig.getAttribute("data-rw-id") === editingId) return;
  // a click on another figure may be the start of a double-click, which switches to that figure by itself
  clearTimeout(finishTimer);
  if (fig && fig.getAttribute("data-rw-id")) finishTimer = setTimeout(() => requestFinish("click on another figure"), 450);
  else requestFinish("click in the document");
}, true);
document.addEventListener("dblclick", () => clearTimeout(finishTimer), true);
document.addEventListener("keydown", (e) => {
  if (!editingId) return;
  if (e.key === "Escape") { requestFinish("Esc"); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key.length === 1 || e.key === "Enter" || e.key === "Backspace" || e.key === "Delete" || e.key === "Tab") requestFinish("typing");
}, true);

// ---------------- captions, names and numbers (decisions D22, D23) ----------------
// A figure's caption is the paragraph right under it - or, when there is none, right above it (scheme and table
// titles) - that starts with a label: a word and a number, "Figure 1.", "Fig. 2:", "Scheme S3", "Table 1", "图 2",
// "方案1：". The label must end in a full stop / colon or be bold, so that an ordinary sentence ("Table 1 shows ...")
// is not taken for a caption. The text after the label is the figure's name; its files follow it unless a name was
// set by hand (right-click menu). Numbers follow the document order for each label word ("Figure S" and "Scheme"
// count separately); special numbers ("Figure 2a", "图 2-1") stay as written.
let namesEnabled = false;   // the project names files after captions (new projects, D22)
let userName = "";          // who writes new comments and replies (the Office user name, from the program; D26)

function isCaptionBlock(n) { return !!parseCaption(n); }
function figureIdIn(block) {
  let id = "";
  if (block && !block.isText) block.descendants((c) => { if (!id && c.type.name === "image") id = objectIdOf(c.attrs.title); return !id; });
  return id;
}
function markerIdOf(block) {
  if (!isMarkerBlock(block)) return "";
  const m = /\sid=(\S+)/.exec(String(block.firstChild.attrs.value || ""));
  return m ? m[1] : "";
}
// The figures of the document with their parts, by top-level block index: hidden identity line (marker), picture
// (img), caption above or below. A caption between two figures belongs to the one above it, unless that one has its
// own caption above and the paragraph is followed directly by the next figure (titles above, as for schemes).
// A figure laid over another one (D25: over= in its identity line) is no group of its own: its two blocks belong to
// the group of the figure under it (they follow that figure's caption), so they are deleted, copied and moved with it.
function overInfo(doc, i) {
  if (i <= 0 || !isMarkerBlock(doc.child(i - 1))) return "";
  return parseMarker(doc.child(i - 1).firstChild.attrs.value).over || "";
}
function figureGroups(doc) {
  const n = doc.childCount, out = [], taken = new Set(), ids = new Set();
  for (let i = 0; i < n; i++) { const id = figureIdIn(doc.child(i)); if (id) ids.add(id); }
  for (let i = 0; i < n; i++) {
    const id = figureIdIn(doc.child(i));
    if (!id) continue;
    const over = overInfo(doc, i);
    if (over && ids.has(over) && over !== id) continue;
    const g = { id, img: i, marker: -1, cap: -1, side: "", c: null };
    if (i > 0 && isMarkerBlock(doc.child(i - 1))) g.marker = i - 1;
    const top = g.marker >= 0 ? g.marker : i, a = top - 1, b = i + 1;
    const above = !taken.has(a) ? figureCaptionAt(doc, a) : null;
    const below = figureCaptionAt(doc, b);
    const reserveForNext = above && below && isTitleOfNextFigure(doc, b, below);
    if (below && !reserveForNext) { g.cap = b; g.side = "below"; g.c = below; }
    else if (above) { g.cap = a; g.side = "above"; g.c = above; }
    if (g.cap >= 0) taken.add(g.cap);
    g.start = g.side === "above" ? g.cap : top;
    g.end = g.side === "below" ? g.cap : i;
    // the figures laid over this one, right after it
    while (g.end + 2 < n && isMarkerBlock(doc.child(g.end + 1)) && parseMarker(doc.child(g.end + 1).firstChild.attrs.value).over === id &&
      figureIdIn(doc.child(g.end + 2))) { g.overlays = (g.overlays || []).concat(figureIdIn(doc.child(g.end + 2))); g.end += 2; }
    out.push(g);
  }
  return out;
}
function isTitleOfNextFigure(doc, cap, disputed) {
  let img = cap + 1;
  const next = doc.maybeChild(img);
  if (!next) return false;
  if (isMarkerBlock(next)) img++;
  const id = figureIdIn(doc.maybeChild(img));
  if (!id || overInfo(doc, img)) return false;
  const following = figureCaptionAt(doc, img + 1);
  if (following) {
    const expected = defaultSeries(meta.get(id) || (isMarkerBlock(next) ? parseMarker(next.firstChild.attrs.value) : {}));
    // In a run of mixed schemes and spectra, a picture can have an explicit title
    // of its own below it. Do not give it the preceding figure's title as well.
    if (following.series === expected && disputed.series !== expected) return false;
  }
  return true;
}
function figureCaptionAt(doc, index) {
  const node = doc.maybeChild(index);
  if (!node || figureIdIn(node)) return null;
  const c = parseCaption(node);
  return c && c.tableSeries && tableCaptionSide(doc, index) ? null : c;
}

// One ordered index drives the editor, list of illustrations, and Word SEQ fields.
// Only explicit, recognised series participate away from a managed figure or table.
let captionIndexes = new WeakMap();
function documentCaptions(doc, groups) {
  if (captionIndexes.has(doc)) return captionIndexes.get(doc);
  const owners = new Map((groups || figureGroups(doc)).filter((g) => g.c).map((g) => [g.cap, g]));
  const entries = new Map();
  doc.forEach((node, pos, i) => {
    const group = owners.get(i), c = group ? group.c : parseCaption(node);
    if (!c) return;
    const side = group ? group.side : (!c.series || c.tableSeries ? tableCaptionSide(doc, i) : "");
    if (group || side || c.series) entries.set(i, { c, pos, group, side });
  });
  captionIndexes.set(doc, entries);
  return entries;
}
function groupAt(doc, i) { for (const g of figureGroups(doc)) if (i >= g.start && i <= g.end) return g; return null; }
function imagePosIn(doc, i, id) {
  const start = topPos(doc, i);
  let pos = null;
  doc.child(i).descendants((n, p) => { if (pos == null && n.type.name === "image" && objectIdOf(n.attrs.title) === id) pos = start + 1 + p; return pos == null; });
  return pos;
}

// Sent with every change; the program renames the figure's files when a name changed. mode: "follow" (the name is
// the caption's text), "part" (a part of the caption chosen as the file name, followed as it is edited) or "manual"
// (a name set by hand; the program leaves it alone).
function figureCaptions() {
  const view = editorView();
  if (!view) return [];
  const parts = partKey.getState(view.state) || new Map();
  return figureGroups(view.state.doc).filter((g) => g.c).map((g) => {
    const m = meta.get(g.id) || {}, p = parts.get(g.id);
    const mode = p ? "part" : m.nameFixed ? "manual" : "follow";
    return { id: g.id, label: g.c.label, caption: g.c.caption, text: g.c.name, name: p ? partText(view.state.doc, p) : g.c.name, side: g.side, mode };
  });
}

// ---------------- a part of the caption as the file name (D24) ----------------
// "Use 'S2-H' as the file name" on selected caption text: that stretch of the caption is followed through every
// edit (typing inside it or right next to it within the same word changes the name; text added after a space or a
// colon does not). When it is deleted and the cursor leaves the caption, the name follows the whole caption again.
const partKey = new PluginKey("rw-parts");
const NAME_SEP = /[\s:：;；,，。、()（）\[\]【】]/;
function mapPart(p, tr) {
  let from = p.from, to = p.to;
  tr.steps.forEach((step) => {
    const map = step.getMap();
    let growEnd = false, growStart = false;
    if (step instanceof ReplaceStep && step.from === step.to && step.slice.size) {
      const text = step.slice.content.textBetween(0, step.slice.content.size, "", "");
      if (text && step.from === to && !NAME_SEP.test(text[0])) growEnd = true;
      if (text && step.from === from && !NAME_SEP.test(text[text.length - 1])) growStart = true;
    }
    if (from === to && (growEnd || growStart)) { from = map.map(from, -1); to = map.map(to, 1); }
    else { from = map.map(from, growStart ? -1 : 1); to = map.map(to, growEnd ? 1 : -1); }
    if (to < from) to = from;
  });
  return { from, to };
}
function partText(doc, p) { try { return doc.textBetween(p.from, p.to, " ", "").replace(/\s+/g, " ").trim(); } catch (_) { return ""; } }
const partsPlugin = $prose(() => new Plugin({
  key: partKey,
  state: {
    init: () => new Map(),
    apply(tr, value) {
      let next = value;
      if (tr.docChanged && value.size) { next = new Map(); for (const [id, p] of value) next.set(id, mapPart(p, tr)); }
      const set = tr.getMeta(partKey);
      if (set) { if (next === value) next = new Map(value); for (const id of Object.keys(set)) { if (set[id]) next.set(id, set[id]); else next.delete(id); } }
      return next;
    },
  },
  view: () => ({
    update(view, prev) {
      if (partKey.getState(view.state) !== partKey.getState(prev) && partKey.getState(view.state).size !== partKey.getState(prev).size) refreshViews();
      if (view.state.doc !== prev.doc || !view.state.selection.eq(prev.selection)) schedulePartCheck(view);
    },
  }),
}));
function setPart(view, id, range) { view.dispatch(view.state.tr.setMeta(partKey, { [id]: range }).setMeta("addToHistory", false)); }
let checkingParts = false, partTimer = 0;
function schedulePartCheck(view) { clearTimeout(partTimer); partTimer = setTimeout(() => { if (!view.isDestroyed) checkParts(view); }, 0); }
function checkParts(view) {
  const parts = partKey.getState(view.state);
  if (!parts || !parts.size || checkingParts || !crepe || crepe.readonly) return;
  const doc = view.state.doc, groups = figureGroups(doc), sel = view.state.selection, drop = {}, follow = [];
  for (const [id, p] of parts) {
    const g = groups.find((x) => x.id === id);
    if (!g || !g.c) { drop[id] = null; continue; }   // no caption any more: the name stays as it is
    const start = topPos(doc, g.cap) + 1, end = start + doc.child(g.cap).content.size;
    const inside = p.from >= start + g.c.labelEnd && p.to <= end;
    const empty = !partText(doc, p);
    const cursorIn = sel.from >= start && sel.to <= end;
    if (!inside || (empty && !cursorIn)) { drop[id] = null; follow.push({ id, name: g.c.name }); }
  }
  if (!Object.keys(drop).length) return;
  checkingParts = true;
  try { view.dispatch(view.state.tr.setMeta(partKey, drop).setMeta("addToHistory", false)); } finally { checkingParts = false; }
  for (const f of follow) send({ type: "followCaption", id: f.id, name: f.name });
}
// where a name set by hand is in the caption (as written, or with the characters a file name cannot have replaced)
function findNameInCaption(doc, id, name) {
  if (!name) return null;
  const g = figureGroups(doc).find((x) => x.id === id);
  if (!g || !g.c) return null;
  const start = topPos(doc, g.cap) + 1, text = inlineText(doc.child(g.cap)).text, rest = text.slice(g.c.labelEnd);
  let k = rest.indexOf(name);
  if (k < 0) k = rest.replace(/[\u0000-\u001f\\/:*?"<>|]/g, "-").indexOf(name);
  return k < 0 ? null : { from: start + g.c.labelEnd + k, to: start + g.c.labelEnd + k + name.length };
}
// after loading and after the program reported a figure's name: a name set by hand that is part of the caption is followed
function refreshPart(id) {
  const view = editorView();
  if (!view || !id) return;
  const m = meta.get(id) || {}, parts = partKey.getState(view.state) || new Map();
  if (!m.nameFixed) { if (parts.has(id)) setPart(view, id, null); return; }
  if (parts.has(id)) return;
  const found = findNameInCaption(view.state.doc, id, m.name);
  if (found) setPart(view, id, found);
}
function nameMode(id, v) {
  const view = v || editorView();
  if (!view || !view.state) return "manual";
  const g = figureGroups(view.state.doc).find((x) => x.id === id);
  const parts = partKey.getState(view.state) || new Map();
  if (parts.has(id)) return "part";
  if (!g || !g.c) return "nocaption";
  return (meta.get(id) || {}).nameFixed ? "manual" : "follow";
}
function nameModeLabel(id, v) { const k = nameMode(id, v); return k === "part" ? "part" : k === "follow" ? "follows" : k === "nocaption" ? "no_caption" : "manual"; }

// Replaces text in a paragraph, changing only what differs, so formatting around it (CDCl₃) stays.
// fromOff/toOff: offsets inside the paragraph. Returns the transaction and where the new text is.
function replaceKeepingFormat(state, index, fromOff, toOff, text) {
  const doc = state.doc, start = topPos(doc, index) + 1, old = inlineText(doc.child(index)).text.slice(fromOff, toOff);
  let p = 0;
  while (p < old.length && p < text.length && old[p] === text[p]) p++;
  let q = 0;
  while (q < old.length - p && q < text.length - p && old[old.length - 1 - q] === text[text.length - 1 - q]) q++;
  const a = start + fromOff + p, b = start + toOff - q, ins = text.slice(p, text.length - q);
  const tr = state.tr;
  if (ins) {
    const $a = doc.resolve(a);
    const marks = (a > start + fromOff ? $a.marks() : (doc.nodeAt(a) && doc.nodeAt(a).isText ? doc.nodeAt(a).marks : [])).filter((mk) => mk.type.name !== "strong");
    tr.replaceWith(a, b, state.schema.text(ins, marks));
  } else if (b > a) tr.delete(a, b);
  return { tr, from: start + fromOff, to: start + fromOff + text.length };
}
// The name's stretch of a caption: after the label and the separators, before a closing full stop.
function nameRange(doc, g) {
  const para = doc.child(g.cap);
  let end = para.content.size;
  for (let i = para.childCount - 1; i >= 0; i--) {
    const node = para.child(i);
    if (node.type.name !== "html" || !/^<!-- rw-(?:caption-|align )/.test(node.attrs.value)) break;
    end -= node.nodeSize;
  }
  const text = inlineText(para).text.slice(0, end);
  let a = g.c.labelEnd;
  while (a < text.length && /[\s\u00a0.:：．。、|—–-]/.test(text[a])) a++;
  let b = text.length;
  while (b > a && /[\s\u00a0.。]/.test(text[b - 1])) b--;
  return { a, b, text };
}
// The rename box: with the name in the caption, the caption changes (and the files follow it); otherwise only the
// file name changes.
function renameTo(id, value) {
  const n = String(value || "").replace(/\s+/g, " ").trim();
  const view = editorView();
  if (!n || !view || !crepe || crepe.readonly) return;
  const mode = nameMode(id), doc = view.state.doc;
  const g = figureGroups(doc).find((x) => x.id === id);
  if (mode === "part") {
    const p = partKey.getState(view.state).get(id), start = topPos(doc, g.cap) + 1;
    const r = replaceKeepingFormat(view.state, g.cap, p.from - start, p.to - start, n);
    view.dispatch(r.tr.setMeta(partKey, { [id]: { from: r.from, to: r.to } }));
    setName(id, n);
  } else if (mode === "follow" && g && g.c) {
    const nr = nameRange(doc, g);
    let r;
    if (nr.a >= nr.text.length && !/\s/.test(nr.text[g.c.labelEnd] || "")) {
      // only the label so far: "**Figure 1.**" + " name"
      const pos = topPos(doc, g.cap) + 1 + g.c.labelEnd;
      r = { tr: plainText(view.state, pos, " " + n) };
    } else r = replaceKeepingFormat(view.state, g.cap, nr.a, nr.b, n);
    view.dispatch(r.tr);
    const g2 = figureGroups(view.state.doc).find((x) => x.id === id);
    send({ type: "followCaption", id, name: g2 && g2.c ? g2.c.name : n });
  } else setName(id, n);
}

// Numbers in document order. Runs a moment after each change; a caption the cursor is in waits until the cursor
// leaves it, so a label being typed is not changed under the fingers. Not part of the undo history.
const renumberKey = new PluginKey("rw-renumber");
let renumberTimer = 0;
function automaticNumbers() { return editorSettings.autoNumber !== false; }
function scheduleRenumber() { clearTimeout(renumberTimer); if (automaticNumbers()) renumberTimer = setTimeout(() => renumberCaptions(false), 600); }
// An explicit command supplies a series or "*" even when automatic numbering is off.
function renumberCaptions(force, scope) {
  const number = scope || automaticNumbers();
  const view = editorView();
  if (!view || !crepe || crepe.readonly) return false;
  if (view.composing) { scheduleRenumber(); return false; }
  const state = view.state, doc = state.doc, sel = state.selection;
  const focused = view.hasFocus();
  const counters = new Map(), edits = [], alts = [];
  for (const { c, pos, group } of documentCaptions(doc).values()) {
    if (scope && scope !== "*" && c.word.toLowerCase() !== scope.toLowerCase()) continue;
    let caption = c.caption;
    if (number && !c.special) {
      const n = (counters.get(c.key) || 0) + 1;
      counters.set(c.key, n);
      // a label being typed (cursor inside it or right after it) waits; typing the name after it does not matter
      const labelFrom = pos + 1, labelTo = labelFrom + c.labelEnd;
      const typing = !force && focused && sel.to >= labelFrom && sel.from <= labelTo;
      const noSpace = c.latin && !c.sp;
      if ((n !== c.num || noSpace || c.needsStop) && !typing) {
        const word = c.series || c.word;
        const from = labelFrom + (noSpace ? c.numFrom - c.pre.length : c.numFrom), to = labelFrom + c.numTo;
        const tn = doc.nodeAt(from);
        edits.push({ from, to, node: state.schema.text((noSpace ? " " + c.pre : "") + String(n) + (c.needsStop ? "." : ""), tn ? tn.marks : []) });
        if (word !== c.word && (c.placeholder || noSpace)) {
          const start = labelFrom + c.wordFrom;
          edits.push({ from: start, to: start + c.word.length, node: state.schema.text(word, doc.nodeAt(start).marks) });
        }
        caption = (c.placeholder || noSpace ? word : c.word) + (noSpace ? " " : c.sp) + c.pre + n;
      }
    }
    // the picture's alt text follows the label: "Scheme 2 (ChemDraw)"
    if (!group) continue;
    const ip = imagePosIn(doc, group.img, group.id);
    if (ip != null) {
      const img = doc.nodeAt(ip), alt = String(img.attrs.alt || "");
      const kind = (meta.get(group.id) || {}).kind || ((/\(([^()]*)\)\s*$/.exec(alt) || [])[1]) || "";
      const want = caption + (kind ? " (" + kind + ")" : "");
      if (alt !== want && (!alt || /\([^()]*\)\s*$/.test(alt))) alts.push({ pos: ip, attrs: { ...img.attrs, alt: want } });
    }
  }
  if (!edits.length && !alts.length) return false;
  const tr = state.tr;
  for (const a of alts) tr.setNodeMarkup(a.pos, null, a.attrs);
  edits.sort((x, y) => y.from - x.from).forEach((e) => tr.replaceWith(e.from, e.to, e.node));
  tr.setMeta("addToHistory", false).setMeta(renumberKey, true);
  view.dispatch(tr);
  scheduleChanged();
  return true;
}
const captionKeeper = $prose(() => new Plugin({
  key: renumberKey,
  view: () => ({ update(view, prev) { if (view.state.doc !== prev.doc || !view.state.selection.eq(prev.selection)) scheduleRenumber(); } }),
}));

function defaultSeries(m) {
  if (m.kind === "Mnova") return "NMR";
  return m.kind === "ChemDraw" || m.pastedPicture ? "Scheme" : "Figure";
}
// Prefer established manuscript conventions among objects from the same source.
function adoptLabels(ids) {
  const view = editorView();
  if (!view || !ids || !ids.length) return;
  const doc = view.state.doc, groups = figureGroups(doc), edits = [];
  const sourceOf = (id) => { const m = meta.get(id) || {}; return m.pastedPicture ? "clipboard-picture" : m.kind; };
  groups.forEach((g, idx) => {
    if (!ids.includes(g.id) || !g.c) return;
    const same = (h) => !!h.c && !ids.includes(h.id) && sourceOf(h.id) === sourceOf(g.id);
    let src = null;
    for (let k = idx - 1; k >= 0 && !src; k--) if (same(groups[k])) src = groups[k];
    for (let k = idx + 1; k < groups.length && !src; k++) if (same(groups[k])) src = groups[k];
    const word = src ? src.c.word : defaultSeries(meta.get(g.id) || {});
    const sp = src ? src.c.sp : " ", pre = src ? src.c.pre : "";
    const manual = !automaticNumbers();
    if (src?.c.tagged && !g.c.tagged) {
      const at = topPos(doc, g.cap) + 1 + doc.child(g.cap).content.size;
      edits.push({ from: at, to: at, node: view.state.schema.nodes.html.create({ value: "<!-- rw-caption-series " + word + " -->" }) });
    }
    if (!manual && word === g.c.word && sp === g.c.sp && pre === g.c.pre) return;
    const capStart = topPos(doc, g.cap);
    const from = capStart + 1 + g.c.wordFrom, to = capStart + 1 + (manual ? g.c.numTo : g.c.numFrom);
    const tn = doc.nodeAt(from);
    edits.push({ from, to, node: view.state.schema.text(word + sp + pre + (manual ? "X" : ""), tn ? tn.marks : []) });
  });
  if (!edits.length) return;
  const tr = view.state.tr;
  edits.sort((x, y) => y.from - x.from).forEach((e) => tr.replaceWith(e.from, e.to, e.node));
  view.dispatch(tr.setMeta("addToHistory", false));
}

// After loading: identity lines that name an older file (renamed while the document was not saved, or by an older
// version) are brought up to date from the project's own records.
function syncMarkers() {
  const view = editorView();
  if (!view || !crepe || crepe.readonly) return;
  const tr = view.state.tr;
  let changed = false;
  view.state.doc.descendants((n, pos) => {
    if (n.type.name !== "html") return;
    const v = String(n.attrs.value || "");
    const mm = /^<!-- rw-object id=(\S+) .*? file=(.*?) -->$/.exec(v);
    if (!mm) return;
    const m = meta.get(mm[1]);
    if (!m || !m.file || m.file === mm[2]) return;
    tr.setNodeMarkup(pos, null, { ...n.attrs, value: v.replace(/ file=.*? -->$/, " file=" + m.file + " -->") });
    changed = true;
  });
  if (changed) { tr.setMeta("addToHistory", false); view.dispatch(tr); scheduleChanged(); }
}

// The program renamed a figure's file: the hidden identity line (and a picture's own file) follow.
function objectFileChanged(id, file, src, name, fixed) {
  const view = editorView();
  if (!view || !id) return;
  const m = meta.get(id);
  if (m) meta.set(id, { ...m, file: file || m.file, src: src || m.src, name: name != null ? name : m.name, nameFixed: fixed != null ? !!fixed : m.nameFixed });
  refreshPart(id);
  refreshViews((v) => v.id === id);
  const tr = view.state.tr;
  let changed = false;
  view.state.doc.descendants((n, pos) => {
    if (n.type.name === "html") {
      const v = String(n.attrs.value || "");
      if (v.startsWith("<!-- rw-object") && v.indexOf("id=" + id) >= 0 && file) {
        const nv = v.replace(/ file=.*? -->$/, " file=" + file + " -->");
        if (nv !== v) { tr.setNodeMarkup(pos, null, { ...n.attrs, value: nv }); changed = true; }
      }
    } else if (n.type.name === "image" && src && objectIdOf(n.attrs.title) === id && norm(n.attrs.src) !== norm(src)) {
      tr.setNodeMarkup(pos, null, { ...n.attrs, src }); changed = true;
    }
  });
  // Milkdown's change listener skips transactions kept out of the undo history, so the save is asked for here.
  if (changed) { tr.setMeta("addToHistory", false); view.dispatch(tr); scheduleChanged(); }
}

// ---------------- a selected figure is never typed over ----------------
// A click or double-click on a figure selects it as a whole (a ProseMirror node selection), and the next key would
// replace it: in the D22 test a letter typed after editing a spectrum took the spectrum's place. Typing, Enter, an
// input method or pasted text go to a new line after the figure (after its caption) instead. Backspace/Delete still
// remove a figure picked with a single click; the one opened with a double-click stays.
let openedId = "";
function selectedFigure(state) {
  const sel = state.selection;
  if (!(sel instanceof NodeSelection) || sel.node.type.name !== "image") return null;
  const id = objectIdOf(sel.node.attrs.title);
  return id ? { pos: sel.from, id } : null;
}
function caretAfterFigure(view, pos) {
  const doc = view.state.doc;
  const after = boundaryAfter(doc, doc.resolve(pos).index(0)).from;
  const next = after < doc.content.size ? doc.nodeAt(after) : null;
  let tr = view.state.tr;
  if (!(next && next.type.name === "paragraph" && next.content.size === 0)) tr = tr.insert(after, view.state.schema.nodes.paragraph.create());
  tr = tr.setSelection(TextSelection.create(tr.doc, after + 1)).setMeta(insertKey, after + 1).scrollIntoView();
  view.dispatch(tr);
}
// Copying or cutting a selected figure takes all of it (hidden identity line, picture, caption) as whole blocks;
// pasted, it becomes a new independent figure with its caption (paste rules below).
function copyFigureGroup(view, e, cut) {
  const f = selectedFigure(view.state);
  if (!f || !e.clipboardData) return false;
  const doc = view.state.doc, g = groupAt(doc, doc.resolve(f.pos).index(0));
  if (!g || (g.start === g.end)) return false;
  const from = topPos(doc, g.start), to = topPos(doc, g.end + 1);
  const { dom, text } = view.serializeForClipboard(doc.slice(from, to));
  e.preventDefault();
  e.clipboardData.clearData();
  e.clipboardData.setData("text/html", dom.innerHTML);
  e.clipboardData.setData("text/plain", text);
  lastCopied = "";
  if (cut) view.dispatch(view.state.tr.delete(from, to).scrollIntoView().setMeta("uiEvent", "cut"));
  return true;
}
// The caret at the very start of a figure's own line (before the picture, e.g. right after inserting a page break
// above a figure): what is typed, pasted or Entered there goes into a new line above the figure group, whose identity
// line and caption stay with the figure (D25 test: "## heading" typed there had turned the figure's line into a heading).
function figureLineStart(state) {
  const sel = state.selection;
  if (!(sel instanceof TextSelection) || !sel.empty) return null;
  const $p = sel.$from;
  if ($p.depth !== 1 || $p.parentOffset !== 0 || $p.parent.type.name !== "paragraph") return null;
  const first = $p.parent.firstChild;
  if (!first || first.type.name !== "image" || !objectIdOf(first.attrs.title)) return null;
  const g = groupAt(state.doc, $p.index(0));
  return topPos(state.doc, g ? g.start : $p.index(0));
}
function lineAboveFigure(view, text) {
  const at = figureLineStart(view.state);
  if (at == null) return false;
  const schema = view.state.schema;
  const tr = view.state.tr.insert(at, schema.nodes.paragraph.create(null, text ? schema.text(text) : null));
  tr.setSelection(TextSelection.create(tr.doc, at + 1 + (text ? text.length : 0)));
  view.dispatch(tr.scrollIntoView());
  return true;
}
const figureGuard = $prose(() => new Plugin({
  filterTransaction(tr) {
    // Converting a selected drawing to a code block discards its inline object.
    // Check the affected range so genuine code, ordinary typing and deliberate figure deletion keep working.
    for(let i=0;i<tr.steps.length;i++){
      const step=tr.steps[i];if(!step.slice || step.from==null || step.to<=step.from)continue;
      let code=false;step.slice.content.descendants(n=>{if(n.type.name==="code_block")code=true;return !code;});
      if(!code)continue;
      let removed=false;tr.docs[i].nodesBetween(step.from,step.to,n=>{
        const id=n.type.name==="image"&&objectIdOf(n.attrs.title);
        if(id&&!docHasObject(tr.doc,id))removed=true;
        return !removed;
      });
      if(removed)return false;
    }
    return true;
  },
  props: {
    handleKeyDown(view, e) {
      const f = selectedFigure(view.state);
      if (!f && e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
        // Enter before a figure: an empty line above it, the caret stays with the figure (as in Word)
        const at = figureLineStart(view.state);
        if (at == null) return false;
        view.dispatch(view.state.tr.insert(at, view.state.schema.nodes.paragraph.create()).scrollIntoView());
        return true;
      }
      if (!f || e.ctrlKey || e.metaKey || e.altKey) return false;
      if (e.key === "Backspace" || e.key === "Delete") return f.id === openedId || f.id === editingId;
      if (e.key === "Enter") { caretAfterFigure(view, f.pos); return true; }
      if (e.key.length === 1 || e.key === "Process" || e.keyCode === 229) caretAfterFigure(view, f.pos);
      return false;
    },
    handleTextInput(view, from, to, text) {
      const f = selectedFigure(view.state);
      if (!f) return from === to && lineAboveFigure(view, text);
      caretAfterFigure(view, f.pos);
      view.dispatch(view.state.tr.insertText(text));
      return true;
    },
    handleDOMEvents: {
      mousedown() { openedId = ""; return false; },
      copy(view, e) { return copyFigureGroup(view, e, false); },
      cut(view, e) { return copyFigureGroup(view, e, true); },
      // before the editor's own paste handling (Milkdown's clipboard plugin would replace the selection)
      paste(view) { const f = selectedFigure(view.state); if (f) caretAfterFigure(view, f.pos); else lineAboveFigure(view, ""); return false; },
      compositionstart(view) { const f = selectedFigure(view.state); if (f) caretAfterFigure(view, f.pos); else lineAboveFigure(view, ""); return false; },
    },
  },
}));

// ---------------- typing a figure's name right after its label ----------------
// A caption that is only its bold label ("**Figure 4.**", as after pasting or after deleting the whole name): text
// typed right after the label would continue the bold label ("Figure 4.S3-H") and the figure would get no name.
// It becomes the name instead: separated by a space and not bold. An input method gets the space first.
function captionLabelEnd(state) {
  const sel = state.selection;
  if (!(sel instanceof TextSelection) || !sel.empty) return null;
  const $p = sel.$from, para = $p.parent;
  if ($p.depth !== 1 || para.type.name !== "paragraph") return null;
  const i = $p.index(0), g = groupAt(state.doc, i);
  if (!g || g.cap !== i || $p.parentOffset !== g.c.labelEnd) return null;
  const rest = para.textBetween(g.c.labelEnd, para.content.size, " ", OBJ_CHAR);
  return { pos: $p.start() + g.c.labelEnd, hasSpace: /^\s/.test(rest) };
}
function plainText(state, pos, text) {
  const tr = state.tr.insertText(text, pos, pos);
  const strong = state.schema.marks.strong;
  if (strong) tr.removeMark(pos, pos + text.length, strong);
  return tr.setSelection(TextSelection.create(tr.doc, pos + text.length)).setStoredMarks([]);
}
function spaceForInputMethod(view) {
  const c = captionLabelEnd(view.state);
  if (!c) return;
  if (c.hasSpace) view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, c.pos + 1)).setStoredMarks([]));
  else view.dispatch(plainText(view.state, c.pos, " "));
}
const captionName = $prose(() => new Plugin({
  props: {
    handleTextInput(view, from, to, text) {
      const c = captionLabelEnd(view.state);
      if (!c || from !== c.pos || to !== c.pos) return false;
      view.dispatch(plainText(view.state, c.pos, (c.hasSpace ? "" : " ") + text));
      return true;
    },
    handleKeyDown(view, e) {
      if (e.key === "Process" || e.keyCode === 229) spaceForInputMethod(view);
      return false;
    },
    handleDOMEvents: {
      compositionstart(view) { spaceForInputMethod(view); return false; },
    },
  },
}));

// ---------------- where figures from the desktop program go ----------------
// The place the user last worked at (set by clicks, typing, drops and double-clicks on figures; moved along with
// every edit). Figures pasted with Ctrl+V, dropped NMR data and the File menu insert there, between paragraphs.
// The editor's own selection is not reliable once the focus was elsewhere (second M2 test: after editing a
// figure on the left, a new figure landed above the title and split the heading, leaving an empty "#").
const insertKey = new PluginKey("rw-insert-point");
function setInsertPoint(view, pos) {
  if (!view || pos == null) return;
  view.dispatch(view.state.tr.setMeta(insertKey, pos).setMeta("addToHistory", false));
}
function rememberSelection(view) {
  if (!view || !crepe || crepe.readonly) return;
  const sel = view.state.selection;
  setInsertPoint(view, sel instanceof NodeSelection ? sel.to : sel.head);
}
const insertPoint = $prose(() => new Plugin({
  key: insertKey,
  state: {
    init: () => null,
    apply(tr, value) {
      const set = tr.getMeta(insertKey);
      if (set !== undefined) return set;
      return value == null ? null : tr.mapping.map(value);
    },
  },
  props: {
    // Only clicks and keys that started in the editor count: a key released here after a dialog closed (the
    // Enter of the file dialog) or a selection Chrome restores when the focus comes back must not move it
    // (third M2 test: a figure from the File menu landed at an old cursor position).
    handleDOMEvents: {
      mousedown() { pointerInEditor = true; return false; },
      mouseup(view) { if (pointerInEditor) { pointerInEditor = false; setTimeout(() => rememberSelection(view), 0); } return false; },
      keydown() { keyInEditor = true; return false; },
      keyup(view) { if (keyInEditor) { keyInEditor = false; rememberSelection(view); } return false; },
    },
  },
}));
let pointerInEditor = false, keyInEditor = false;

// A position between top-level blocks near pos: before the block when pos is at its very beginning, after it
// otherwise; an empty paragraph is replaced. Never splits a paragraph or a heading, and keeps a figure's three
// parts together (hidden identity line, picture, "**Figure N.**" caption).
function blockBoundary(doc, pos) {
  pos = Math.max(0, Math.min(pos, doc.content.size));
  const $p = doc.resolve(pos);
  if ($p.depth === 0) return boundaryBefore(doc, $p.index(0));
  const i = $p.index(0), block = doc.child(i), start = $p.before(1);
  if (block.type.name === "paragraph" && block.content.size === 0) return { from: start, to: start + block.nodeSize };
  let contentBefore = false;
  doc.nodesBetween(start, pos, (n) => { if (n.isText || n.isLeaf) contentBefore = true; return !contentBefore; });
  return contentBefore ? boundaryAfter(doc, i) : boundaryBefore(doc, i);
}
// blocks the cursor must not stay in: identity lines, table lines (D25), pictures laid over another figure
function isHiddenBlock(n, $pos) {
  if (!n || n.type.name !== "paragraph") return false;
  if (n.childCount === 1 && n.firstChild.type.name === "html" && /^<!-- rw-(object|table)/.test(String(n.firstChild.attrs.value || ""))) return true;
  if ($pos && $pos.depth === 1) { const id = figureIdIn(n); if (id && overInfo($pos.doc, $pos.index(0))) return true; }
  return false;
}
function isMarkerBlock(n) {
  return !!n && n.type.name === "paragraph" && n.childCount === 1 && n.firstChild.type.name === "html" && String(n.firstChild.attrs.value || "").startsWith("<!-- rw-object");
}
function hasFigure(n) { return !!figureIdIn(n); }
function topPos(doc, i) { let p = 0; for (let k = 0; k < i && k < doc.childCount; k++) p += doc.child(k).nodeSize; return p; }
function boundaryAfter(doc, i) {
  const g = groupAt(doc, i);
  const p = topPos(doc, (g ? g.end : i) + 1);
  return { from: p, to: p };
}
function boundaryBefore(doc, i) {
  if (i >= doc.childCount) return { from: doc.content.size, to: doc.content.size };
  const g = groupAt(doc, i);
  if (g && g.side === "below" && i === g.cap) return boundaryAfter(doc, i);   // never between a picture and its caption
  const p = topPos(doc, g ? g.start : i);
  return { from: p, to: p };
}

// ---------------- a figure's parts stay together ----------------
// Deleting a picture also removes its hidden identity line and its caption; dragging a picture somewhere else takes
// them along (to the same side). Part of the same undo step.
const groupKey = new PluginKey("rw-groups");
function markerIndexOf(doc, id) { for (let i = 0; i < doc.childCount; i++) if (markerIdOf(doc.child(i)) === id) return i; return -1; }
function imageIndexOf(doc, id) { for (let i = 0; i < doc.childCount; i++) if (figureIdIn(doc.child(i)) === id) return i; return -1; }
// where a block of the old document is now (null when it is gone or was changed)
function findBlock(tr, map, oldDoc, oldIndex) {
  const node = oldDoc.child(oldIndex);
  const r = map.mapResult(topPos(oldDoc, oldIndex), 1);
  if (r.deletedAfter) return null;
  const p = tr.mapping.map(r.pos, 1);
  const $p = tr.doc.resolve(Math.min(p, tr.doc.content.size));
  if ($p.depth !== 0) return null;
  const at = tr.doc.nodeAt(p);
  return at && at.eq(node) ? { pos: p, node, index: $p.index(0) } : null;
}
// the paragraph a moved or deleted picture leaves behind, when it is empty (it would be saved as "<br />")
function dropEmptyBlock(tr, map, oldDoc, oldIndex) {
  if (tr.doc.childCount <= 1) return;
  const p = tr.mapping.map(map.map(topPos(oldDoc, oldIndex), 1), 1);
  if (p >= tr.doc.content.size || tr.doc.resolve(p).depth !== 0) return;
  const n = tr.doc.nodeAt(p);
  if (n && n.type.name === "paragraph" && n.content.size === 0) tr.delete(p, p + n.nodeSize);
}
const groupKeeper = $prose(() => new Plugin({
  key: groupKey,
  appendTransaction(trs, oldState, newState) {
    if (!trs.some((t) => t.docChanged) || trs.some((t) => t.getMeta(groupKey) || t.getMeta(renumberKey))) return null;
    const old = figureGroups(oldState.doc).filter((g) => g.marker >= 0 || g.cap >= 0);
    if (!old.length) return null;
    const map = new Mapping();
    trs.forEach((t) => map.appendMapping(t.mapping));
    const dropped = trs.some((t) => t.getMeta("uiEvent") === "drop");
    const tr = newState.tr;
    for (const g of old) {
      const ni = imageIndexOf(tr.doc, g.id);
      const cap = g.cap >= 0 ? findBlock(tr, map, oldState.doc, g.cap) : null;
      if (ni < 0) {
        // the picture was deleted: its caption and identity line go too
        if (cap) tr.delete(cap.pos, cap.pos + cap.node.nodeSize);
        const mi = markerIndexOf(tr.doc, g.id);
        if (mi >= 0) { const p = topPos(tr.doc, mi); tr.delete(p, p + tr.doc.child(mi).nodeSize); }
        removeOverlaysOf(tr, g.id);
        dropEmptyBlock(tr, map, oldState.doc, g.img);
        continue;
      }
      if (!dropped) continue;
      if (imageIndexOf(newState.doc, g.id) !== -1 && map.mapResult(imagePosIn(oldState.doc, g.img, g.id), 1).deletedAfter) dropEmptyBlock(tr, map, oldState.doc, g.img);
      // the picture was dragged elsewhere: identity line right before it, caption on its old side
      let mi = markerIndexOf(tr.doc, g.id);
      if (g.marker >= 0 && mi >= 0 && mi !== imageIndexOf(tr.doc, g.id) - 1) {
        const node = tr.doc.child(mi), p = topPos(tr.doc, mi);
        tr.delete(p, p + node.nodeSize);
        tr.insert(topPos(tr.doc, imageIndexOf(tr.doc, g.id)), node);
      }
      if (cap) {
        const c = findBlock(tr, map, oldState.doc, g.cap) || cap;
        const ii = imageIndexOf(tr.doc, g.id);
        mi = markerIndexOf(tr.doc, g.id);
        const want = g.side === "below" ? ii + 1 : (mi >= 0 && mi === ii - 1 ? mi : ii) - 1;
        if (c.index !== want) {
          tr.delete(c.pos, c.pos + c.node.nodeSize);
          const i2 = imageIndexOf(tr.doc, g.id), m2 = markerIndexOf(tr.doc, g.id);
          const at = g.side === "below" ? topPos(tr.doc, i2 + 1) : topPos(tr.doc, m2 >= 0 && m2 === i2 - 1 ? m2 : i2);
          tr.insert(at, c.node);
        }
      }
    }
    // the figures laid over a moved figure follow it
    if (dropped) for (const g of old) if (imageIndexOf(tr.doc, g.id) >= 0) keepOverlaysWith(tr, g.id);
    return tr.docChanged ? tr.setMeta(groupKey, true) : null;
  },
}));
function overlayMarkerIndices(doc, baseId) {
  const out = [];
  for (let i = 0; i < doc.childCount; i++) if (isMarkerBlock(doc.child(i)) && parseMarker(doc.child(i).firstChild.attrs.value).over === baseId) out.push(i);
  return out;
}
function removeOverlaysOf(tr, baseId) {
  for (const i of overlayMarkerIndices(tr.doc, baseId).reverse()) {
    const id = markerIdOf(tr.doc.child(i));
    const p = topPos(tr.doc, i);
    const withImage = i + 1 < tr.doc.childCount && figureIdIn(tr.doc.child(i + 1)) === id;
    tr.delete(p, topPos(tr.doc, i + (withImage ? 2 : 1)));
  }
}
function keepOverlaysWith(tr, baseId) {
  const g = figureGroups(tr.doc).find((h) => h.id === baseId);
  if (!g) return;
  const want = topPos(tr.doc, g.end + 1);
  const blocks = [];
  for (const i of overlayMarkerIndices(tr.doc, baseId).reverse()) {
    if (i > g.start && i <= g.end) continue;   // already with it
    const id = markerIdOf(tr.doc.child(i));
    const withImage = i + 1 < tr.doc.childCount && figureIdIn(tr.doc.child(i + 1)) === id;
    blocks.unshift(...[tr.doc.child(i)].concat(withImage ? [tr.doc.child(i + 1)] : []));
    tr.delete(topPos(tr.doc, i), topPos(tr.doc, i + (withImage ? 2 : 1)));
  }
  if (!blocks.length) return;
  const g2 = figureGroups(tr.doc).find((h) => h.id === baseId);
  tr.insert(g2 ? topPos(tr.doc, g2.end + 1) : want, blocks);
}

// The hidden identity line is a paragraph too; the cursor (arrow keys, a deleted figure) must not end up in it,
// where typing would be invisible.
// ---------------- 目录 / 图表目录 / 分页符 are whole lines (D25 device test) ----------------
// The caret never rests in such a line (text typed there had joined the page break: "## <!-- rw-pagebreak -->1. NMR
// spectra"), Backspace / Delete next to one removes it as in Word, and a widget sharing a line with text gets its own
// line again (documents saved before this fix, or edited elsewhere).
function isWidgetHtml(n) { return !!n && n.type.name === "html" && /^<!-- rw-(toc|pagebreak)/.test(String(n.attrs.value || "")); }
function isWidgetBlock(n) { return !!n && n.type.name === "paragraph" && n.childCount === 1 && isWidgetHtml(n.firstChild); }
let widgetsRepaired = false;   // a widget got its own line again: the repaired document is saved after opening
function splitWidgetsTr(state) {
  const doc = state.doc, schema = state.schema;
  let tr = null;
  for (let i = doc.childCount - 1; i >= 0; i--) {
    const n = doc.child(i);
    if (!n.isTextblock || n.childCount < 2) continue;
    const pos = topPos(doc, i), first = n.firstChild, last = n.lastChild;
    if (isWidgetHtml(first)) {
      tr = tr || state.tr;
      tr.delete(pos + 1, pos + 1 + first.nodeSize);
      tr.insert(pos, schema.nodes.paragraph.create(null, first));
    } else if (isWidgetHtml(last)) {
      tr = tr || state.tr;
      const end = pos + n.nodeSize - 1;
      tr.delete(end - last.nodeSize, end);
      tr.insert(end - last.nodeSize + 1, schema.nodes.paragraph.create(null, last));
    }
  }
  return tr;
}
// Keep any text on an overlay's image line visible and editable below the complete figure.
function splitLayoutBlocks(state) {
  const tr = splitWidgetsTr(state) || state.tr;
  const doc = tr.doc, mapFrom = tr.mapping.maps.length;
  const mixed = new Set();
  doc.forEach((node, _, i) => {
    if (node.type.name === "paragraph" && node.childCount > 1 && overInfo(doc, i) && figureIdIn(node)) mixed.add(i);
  });
  if (!mixed.size) return tr.docChanged ? tr : null;
  for (const g of figureGroups(doc).reverse()) {
    if (!g.overlays) continue;
    const following = [];
    for (let k = 0, i = g.end; k < g.overlays.length; k++, i -= 2) {
      if (!mixed.has(i)) continue;
      const node = doc.child(i), id = g.overlays[g.overlays.length - 1 - k];
      const pos = topPos(doc, i), img = imagePosIn(doc, i, id);
      if (img == null) continue;
      const offset = img - pos - 1, image = doc.nodeAt(img);
      const remainder = node.content.cut(0, offset).append(node.content.cut(offset + image.nodeSize));
      following.unshift(node.type.create(node.attrs, remainder));
      tr.replaceWith(pos, pos + node.nodeSize, node.type.create(node.attrs, image));
    }
    if (following.length) tr.insert(tr.mapping.slice(mapFrom).map(topPos(doc, g.end + 1), -1), following);
  }
  return tr.docChanged ? tr : null;
}
function splitWidgets() {
  const view = editorView();
  if (!view || !crepe || crepe.readonly) return;
  const tr = splitLayoutBlocks(view.state);
  if (!tr) return;
  view.dispatch(tr.setMeta("addToHistory", false));
  scheduleChanged();   // Milkdown's change listener skips changes kept out of the undo history: saved here
}
// where the caret may rest, going forward from / back from pos: past identity lines, table lines, laid-over pictures
// and widget lines in one go (ProseMirror asks a plugin only once per change, so one hop at a time would stop in an
// identity line); null when there is no such place in that direction
function restingPlace(doc, pos, forward) {
  for (let guard = 0; guard < 100; guard++) {
    if (forward ? pos >= doc.content.size : pos <= 0) return null;
    const t = Selection.near(doc.resolve(pos), forward ? 1 : -1);
    if (!(t instanceof TextSelection)) return t;
    const $t = t.$head;
    if ((forward ? t.head < pos : t.head > pos)) return null;   // near() turned back: nothing further that way
    if (!(($t.depth === 1 && isWidgetBlock($t.parent)) || isHiddenBlock($t.parent, $t))) return t;
    pos = forward ? $t.after($t.depth) : $t.before($t.depth);
  }
  return null;
}
// the caret to the line after a widget (the start of a text line or of a figure's line; a new line at the very end)
function caretAfterWidget(view, start) {
  const doc = view.state.doc, block = doc.resolve(start).nodeAfter;
  if (!block) return false;
  const after = start + block.nodeSize;
  let tr = view.state.tr, target = restingPlace(doc, after, true);
  if (!target) { tr = tr.insert(after, view.state.schema.nodes.paragraph.create()); target = TextSelection.create(tr.doc, after + 1); }
  view.dispatch(tr.setSelection(target).scrollIntoView());
  view.focus();
  return true;
}
const markerSkipper = $prose(() => new Plugin({
  appendTransaction(trs, oldState, newState) {
    if (trs.some((t) => t.docChanged)) { const split = splitLayoutBlocks(newState); if (split) { widgetsRepaired = true; return split; } }
    const sel = newState.selection;
    if (!(sel instanceof TextSelection)) return null;
    const $h = sel.$head, d = $h.depth;
    const widget = d === 1 && isWidgetBlock($h.parent);
    if (!widget && !isHiddenBlock($h.parent, $h)) return null;
    let forward = sel.head >= oldState.selection.head;
    let target = restingPlace(newState.doc, forward ? $h.after(d) : $h.before(d), forward);
    if (!target) { forward = !forward; target = restingPlace(newState.doc, forward ? $h.after(d) : $h.before(d), forward); }
    if (!target || (widget && !forward && $h.after(d) >= newState.doc.content.size)) {
      // a widget at the very end: a new line after it
      if (!widget) return null;
      const tr = newState.tr.insert($h.after(d), newState.schema.nodes.paragraph.create());
      return tr.setSelection(TextSelection.create(tr.doc, $h.after(d) + 1));
    }
    return target.eq(sel) ? null : newState.tr.setSelection(target);
  },
  props: {
    // a click beside a widget (its line is taller than the drawing) puts the caret after it, not into it
    handleClick(view, pos) {
      const $p = view.state.doc.resolve(pos);
      if ($p.depth < 1 || !isWidgetBlock($p.node(1))) return false;
      return caretAfterWidget(view, $p.before(1));
    },
    handleKeyDown(view, e) {
      if ((e.key !== "Backspace" && e.key !== "Delete") || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false;
      const sel = view.state.selection;
      if (!(sel instanceof TextSelection) || !sel.empty || sel.$from.depth !== 1) return false;
      const $p = sel.$from, i = $p.index(0), doc = view.state.doc;
      const k = e.key === "Backspace" ? ($p.parentOffset === 0 ? i - 1 : -1) : ($p.parentOffset === $p.parent.content.size ? i + 1 : -1);
      if (k < 0 || k >= doc.childCount || !isWidgetBlock(doc.child(k))) return false;
      const at = topPos(doc, k);
      view.dispatch(view.state.tr.delete(at, at + doc.child(k).nodeSize).scrollIntoView());
      return true;
    },
  },
}));

// ---------------- paste and drop rules ----------------
function newUuid() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === "x" ? r : (r & 3 | 8)).toString(16); });
}
function docHasObject(doc, id) {
  let found = false;
  doc.descendants((n) => { if (found) return false; if (n.type.name === "image" && objectIdOf(n.attrs.title) === id) found = true; return !found; });
  return found;
}
function mapFragment(fragment, fn) {
  const out = [];
  fragment.forEach((child) => {
    const mapped = fn(child);
    if (mapped === null) return;
    out.push(mapped.isLeaf ? mapped : mapped.copy(mapFragment(mapped.content, fn)));
  });
  return Fragment.fromArray(out);
}
function givePictureCopiesNewIdentities(slice, doc) {
  let changed = false, origins;
  const content = mapFragment(slice.content, (node) => {
    const origin = node.type.name === "image" && wordPictureOrigin(node.attrs.title);
    if (!origin) return node;
    if (!origins) {
      origins = new Set();
      doc.descendants((image) => {
        const existing = image.type.name === "image" && wordPictureOrigin(image.attrs.title);
        if (existing) origins.add(existing);
      });
    }
    if (!origins.has(origin)) {
      origins.add(origin);
      return node;
    }
    const title = "esi-word-picture-" + (newUuid() + newUuid()).replace(/-/g, "");
    origins.add(title);
    changed = true;
    return node.type.create({ ...node.attrs, title }, node.content, node.marks);
  });
  return changed ? new Slice(content, slice.openStart, slice.openEnd) : slice;
}
const dragCopyModifier = /Mac|iPhone|iPad|iPod/.test(navigator.platform) ? "altKey" : "ctrlKey";
function dropCopies(view, event) {
  let copied = false;
  view.someProp("dragCopies", (rule) => { copied ||= rule(event); });
  return copied;
}

// Pasted or dropped content: (1) a copied figure becomes a NEW independent object (cut/paste and drag-moves keep it);
// (2) pictures embedded as data:/blob:/file: links are not taken into the Markdown.
let preparedCopies = null, pendingCopy = null, wordDraftLocked = false;
const deferredObjectFiles = [];
const draftGuard = $prose(() => new Plugin({
  filterTransaction(tr) {
    if (!tr.docChanged) return true;
    if (wordDraftLocked || pendingCopy) return false;
    if (!preparedCopies) return true;
    const pairs = preparedCopies.filter((pair) => docHasObject(tr.doc, pair.to));
    if (!pairs.length) return true;
    preparedCopies = null;
    const requestId = newUuid();
    pendingCopy = { requestId, tr };
    send({ type: "duplicateObjects", requestId, gen: docGen, pairs });
    return false;
  },
}));

function finishFigureCopy(m) {
  if (pendingCopy?.requestId !== m.requestId) return;
  const { tr } = pendingCopy;
  pendingCopy = null;
  const view = editorView();
  if (m.ok && view?.state.doc === tr.before) {
    rememberObjects(m.objects);
    view.dispatch(tr);
    syncMarkers();
  } else if (!m.ok && m.error) toast(m.error, "error");
  applyDeferredObjectFiles();
}

function applyDeferredObjectFiles() {
  if (wordDraftLocked || pendingCopy) return;
  for (const m of deferredObjectFiles.splice(0)) {
    layoutRevision++;
    objectFileChanged(m.id, m.file, m.src, m.name, m.fixed);
  }
}

const pasteRules = $prose(() => new Plugin({
  key: new PluginKey("rw-paste-rules"),
  props: {
    dragCopies: (event) => event[dragCopyModifier],
    handleDOMEvents: {
      drop(view, event) {
        const drag = view.dragging;
        if (!drag) return false;
        const copy = dropCopies(view, event);
        const slice = copy ? givePictureCopiesNewIdentities(drag.slice, view.state.doc) : drag.slice;
        view.dragging = { ...drag, slice, move: !copy };
        // Leave placement and selection to the editor's normal drop handlers.
        return false;
      },
    },
    transformPasted(slice, view) {
      if (!view.dragging) slice = givePictureCopiesNewIdentities(slice, view.state.doc);
      const moving = !!(view.dragging && view.dragging.move);
      const renames = new Map();   // old id -> { to, toDir, fromDir }
      let dropped = 0;
      const fragment = mapFragment(slice.content, (n) => {
        if (n.type.name === "image") {
          const src = String(n.attrs.src || "");
          if (/^(data|blob|file):/i.test(src)) { dropped++; return null; }
          const id = objectIdOf(n.attrs.title);
          if (!id || moving || !docHasObject(view.state.doc, id)) return n;
          const m = /^(.*?objects\/)([^/]+?)_([0-9a-f]{8})(\/.*)$/i.exec(norm(src));
          if (!m) return n;
          let r = renames.get(id);
          if (!r) { const to = newUuid(); r = { from: id, to, fromDir: m[2] + "_" + m[3], toDir: m[2] + "_" + to.slice(0, 8) }; renames.set(id, r); }
          const newSrc = m[1] + r.toDir + m[4];
          return n.type.create({ ...n.attrs, src: newSrc, title: "rw:" + r.to }, n.content, n.marks);
        }
        return n;
      });
      if (renames.size) {
        const withMarkers = mapFragment(fragment, (n) => {
          if (n.type.name !== "html") return n;
          let v = String(n.attrs.value || "");
          if (!v.startsWith("<!-- rw-object")) return n;
          for (const r of renames.values()) if (v.indexOf(r.from) >= 0) v = v.split(r.from).join(r.to).split(r.fromDir).join(r.toDir);
          return n.type.create({ ...n.attrs, value: v }, n.content, n.marks);
        });
        const pairs = [...renames.values()];
        if (host) {
          // Only a transaction that uses this transformed slice can request the native copies.
          preparedCopies = pairs;
          queueMicrotask(() => { if (preparedCopies === pairs) preparedCopies = null; });
        } else {
          for (const p of pairs) { const m = meta.get(p.from); if (m) meta.set(p.to, { ...m, id: p.to, src: String(m.src || "").split(p.fromDir).join(p.toDir) }); }
          send({ type: "duplicateObjects", pairs });
        }
        return asFigureBlock(new Slice(withMarkers, slice.openStart, slice.openEnd), view);
      }
      if (hasObjectFigure(fragment)) return asFigureBlock(new Slice(fragment, slice.openStart, slice.openEnd), view);
      if (dropped) send({ type: "notice", key: "paste_pictures_skipped", count: dropped });
      return dropped ? new Slice(fragment, slice.openStart, slice.openEnd) : slice;
    },
  },
}));

function hasObjectFigure(fragment) {
  let found = false;
  fragment.descendants((n) => { if (n.type.name === "image" && objectIdOf(n.attrs.title)) found = true; return !found; });
  return found;
}
// A figure copied on its own is inline content; pasted into a line of text it would stick to that text in the
// Markdown. Give it its own paragraph instead (the paragraph it is pasted into is split).
function asFigureBlock(slice, view) {
  let inlineOnly = slice.content.childCount > 0;
  slice.content.forEach((n) => { if (!n.isInline) inlineOnly = false; });
  if (!inlineOnly || !hasObjectFigure(slice.content)) return slice;
  const p = view.state.schema.nodes.paragraph.create(null, slice.content);
  return new Slice(Fragment.from(p), 0, 0);
}

// Shortcuts while typing in the document (D25 device test, 2026-11-15: Ctrl+O typed into the text did nothing, as
// the program's menu does not see keys pressed in the editor). Ctrl+O / Ctrl+N: open / new project, as in the menu.
// Ctrl+S, pressed out of habit: saves at once and says so. F5 / Ctrl+R would reload the editor page (the undo history
// gone, the last moment of typing possibly too): ignored.
document.addEventListener("keydown", (e) => {
  const k = (e.key || "").toLowerCase(), mod = (e.ctrlKey || e.metaKey) && !e.altKey;
  if (mod && !e.shiftKey && (k === "o" || k === "n")) {
    e.preventDefault(); e.stopPropagation();
    flushChanged();
    send({ type: "command", name: k === "o" ? "openProject" : "newProject" });
  } else if (mod && !e.shiftKey && k === "s") {
    e.preventDefault(); e.stopPropagation();
    flushChanged(true);
  } else if (e.key === "F5" || (mod && k === "r")) {
    e.preventDefault(); e.stopPropagation();
  } else if (e.key === "F3" && !e.ctrlKey && !e.altKey) {
    e.preventDefault(); e.stopPropagation();
    if (findOpen()) findTest[e.shiftKey ? "prev" : "next"](); else openFind(false);
  }
}, true);

// Clipboard content that is only a picture/file (for example a Mnova or ChemDraw copy reached through the
// right-click menu): let the desktop program decide (it embeds Mnova / ChemDraw objects).
document.addEventListener("paste", (e) => {
  if (compounds.visible()) return;
  const dt = e.clipboardData; if (!dt) return;
  const types = Array.from(dt.types || []);
  if (types.includes("Files") && !types.includes("text/plain") && !types.includes("text/html")) {
    e.preventDefault(); e.stopPropagation();
    send({ type: "pasteRequest" });
  }
}, true);

// Files or folders dragged in from outside (decision D21): NMR data dropped on the DOCUMENT becomes a figure at
// the drop point. The desktop program gets the full paths, keeps a copy of the data in the project and lets
// Mnova make the figure. (Data dropped on Mnova on the left stays plain Mnova.)
function draggingFiles(e) { return !!(e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files")); }
let dragHintTimer = 0;
function showDragHint(on) {
  clearTimeout(dragHintTimer);
  document.body.classList.toggle("rw-drag-files", on && !!crepe && !crepe.readonly);
  if (on) dragHintTimer = setTimeout(() => document.body.classList.remove("rw-drag-files"), 400);
}
document.addEventListener("dragover", (e) => {
  if (!draggingFiles(e)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = "copy";
  showDragHint(!compounds.visible());
}, true);
function editorView() { try { return crepe ? crepe.editor.ctx.get(editorViewCtx) : null; } catch (_) { return null; } }
// The new figure goes where the data was dropped: put the cursor there now (the figure follows a few seconds later).
function placeCursorAt(x, y) {
  const view = editorView();
  if (!view || crepe.readonly) return;
  try { view.dom.dispatchEvent(new DragEvent("dragleave", { bubbles: true })); } catch (_) { }   // hides the drop cursor
  const hit = view.posAtCoords({ left: x, top: y });
  if (!hit) return;
  try {
    view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(hit.pos))).setMeta(insertKey, hit.pos));
    view.focus();
  } catch (_) { }
}
document.addEventListener("drop", (e) => {
  if (!draggingFiles(e)) return;
  e.preventDefault(); e.stopPropagation();
  showDragHint(false);
  const drop = {type:"drop",gen:docGen};
  if (compounds.visible()) {
    drop.archiveRun = compounds.dropTarget();
    if (!drop.archiveRun) { toast(language.value === "zh" ? "请先选择一次测量。" : "Select a measurement first.", "info"); return; }
  } else placeCursorAt(e.clientX, e.clientY);
  sendDroppedFiles(e.dataTransfer,drop,host,send);
}, true);

// ---------------- right-click: a figure's file name by hand (Jenny, 2026-11-15) ----------------
// By default the name follows the caption. Select part of a caption (or copy some text) and right-click to use it as
// the file name instead; the name is then kept when the caption changes, until "follows the caption again".
let lastCopied = "";
function rememberCopied() {
  const t = String(window.getSelection ? window.getSelection().toString() : "").replace(/\s+/g, " ").trim();
  lastCopied = t.length > 0 && t.length <= 80 ? t : "";
}
document.addEventListener("copy", rememberCopied, true);
document.addEventListener("cut", rememberCopied, true);

let menuEl = null;
function closeMenu() { if (menuEl) { menuEl.remove(); menuEl = null; } }
function shortText(t) { t = String(t || ""); return t.length > 28 ? t.slice(0, 27) + "…" : t; }
// items: "-" (line), { head }, { id, label, run, disabled, hint }, { chips: [{ id, html, title, run, active }], label }
function openMenu(x, y, items, surface) {
  closeMenu(); closePopups();
  if (surface) items = customizedMenu(surface, items);
  const el = document.createElement("div");
  el.className = "rw-menu";
  const keep = (b) => b.addEventListener("mousedown", (ev) => { ev.preventDefault(); ev.stopPropagation(); });   // keeps the editor's selection
  let last = null;
  for (const it of items) {
    if (it === "-") { if (last && last !== "-") el.appendChild(document.createElement("hr")); last = "-"; continue; }
    last = it;
    if (it.head) { const h = document.createElement("div"); h.className = "rw-menu-head"; h.textContent = it.head; el.appendChild(h); continue; }
    if (it.chips) {
      const row = document.createElement("div"); row.className = "rw-menu-chips";
      if (it.label) { const l = document.createElement("span"); l.className = "rw-menu-chips-label"; l.textContent = it.label; row.appendChild(l); }
      for (const c of it.chips) {
        const b = document.createElement("button");
        b.type = "button"; b.className = "rw-chip" + (c.active ? " active" : "");
        if (c.text != null) b.textContent = c.text; else b.innerHTML = c.html;
        b.title = c.title || "";
        if (c.id) b.setAttribute("data-item", c.id);
        keep(b);
        b.addEventListener("click", (ev) => { ev.preventDefault(); ev.stopPropagation(); closeMenu(); c.run(); });
        row.appendChild(b);
      }
      el.appendChild(row);
      continue;
    }
    const b = document.createElement("button");
    b.type = "button"; if (it.id) b.setAttribute("data-item", it.id);
    const label = document.createElement("span"); label.className = "rw-menu-label"; label.textContent = it.label; b.appendChild(label);
    if (it.hint) { const k = document.createElement("span"); k.className = "rw-menu-hint"; k.textContent = it.hint; b.appendChild(k); }
    if (it.disabled) b.disabled = true;
    keep(b);
    b.addEventListener("click", (ev) => { ev.preventDefault(); ev.stopPropagation(); closeMenu(); it.run(); });
    el.appendChild(b);
  }
  if (el.lastChild && el.lastChild.tagName === "HR") el.lastChild.remove();
  document.body.appendChild(el);
  const r = el.getBoundingClientRect();
  el.style.left = Math.max(4, Math.min(x, window.innerWidth - r.width - 4)) + "px";
  el.style.top = Math.max(4, Math.min(y, window.innerHeight - r.height - 4)) + "px";
  menuEl = el;
}
document.addEventListener("mousedown", (e) => { if (menuEl && !menuEl.contains(e.target)) closeMenu(); }, true);
document.addEventListener("keydown", (e) => { if (menuEl && e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeMenu(); } }, true);
window.addEventListener("blur", closeMenu);
window.addEventListener("scroll", closeMenu, true);

function setName(id, name) {
  const n = String(name || "").replace(/\s+/g, " ").trim();
  if (id && n) send({ type: "setName", id, name: n });
}
function followCaption(id) {
  const view = editorView();
  if (view && (partKey.getState(view.state) || new Map()).has(id)) setPart(view, id, null);
  const c = figureCaptions().find((x) => x.id === id);
  send({ type: "followCaption", id, name: c ? c.name : "" });
}
// a figure's label for a new caption: the word it had ("Scheme 2" -> Scheme), else that of a figure of the same kind
function labelFor(id) {
  const view = editorView(), m = meta.get(id) || {};
  const own = /^\s*(.*?[^\s\d])([  ]*)([Ss]?)\d+[a-z]?\s*$/.exec(String(m.caption || ""));
  if (own && own[1] && !/[()]/.test(own[1])) return { word: own[1], sp: own[2], pre: own[3], punct: "." };
  const groups = view ? figureGroups(view.state.doc) : [];
  const same = groups.find((h) => { const other = meta.get(h.id) || {}; return h.c && h.id !== id && other.kind === m.kind && !!other.pastedPicture === !!m.pastedPicture; });
  if (same) { const pm = /[.:：．。、|—–]\s*$/.exec(same.c.label); return { word: same.c.word, sp: same.c.sp, pre: same.c.pre, punct: pm ? pm[0].trim() : "." }; }
  return { word: defaultSeries(m), sp: " ", pre: "", punct: "." };
}
// A figure whose caption was deleted: its name shown again as a caption under or over it.
function showName(id, side) {
  const view = editorView();
  if (!view || !crepe || crepe.readonly) return;
  const doc = view.state.doc, g = figureGroups(doc).find((x) => x.id === id);
  if (!g || g.c) return;
  const m = meta.get(id) || {}, schema = view.state.schema, l = labelFor(id);
  const nodes = [schema.text(l.word + l.sp + l.pre + "1" + l.punct, [schema.marks.strong.create()])];
  if (m.name) nodes.push(schema.text(" " + m.name));
  const at = side === "above" ? topPos(doc, g.marker >= 0 ? g.marker : g.img) : topPos(doc, g.img + 1);
  const tr = view.state.tr.insert(at, schema.nodes.paragraph.create(null, nodes));
  view.dispatch(tr.scrollIntoView());
  renumberCaptions(true);
  if (m.name && m.nameFixed) send({ type: "followCaption", id, name: m.name });
}
// A plain paragraph right under (or over) a figure without a caption, as offered in its right-click menu.
function captionlessNeighbour(doc, i) {
  if (i < 0 || i >= doc.childCount) return null;
  const n = doc.child(i);
  if (n.type.name !== "paragraph" || !n.textContent.trim() || isMarkerBlock(n) || figureIdIn(n) || parseCaption(n)) return null;
  const groups = figureGroups(doc);
  const up = groups.find((g) => g.img === i - 1 && !g.c);
  if (up) return { id: up.id, side: "below" };
  const down = groups.find((g) => (g.marker >= 0 ? g.marker : g.img) === i + 1 && !g.c);
  if (down) return { id: down.id, side: "above" };
  return null;
}
function makeCaption(index, id) {
  const view = editorView();
  if (!view) return;
  const doc = view.state.doc, schema = view.state.schema, l = labelFor(id);
  const pos = topPos(doc, index) + 1;
  const tr = view.state.tr.insert(pos, [schema.text(l.word + l.sp + l.pre + "1" + l.punct, [schema.marks.strong.create()]), schema.text(" ")]);
  view.dispatch(tr);
  renumberCaptions(true);
  const g = figureGroups(view.state.doc).find((x) => x.id === id);
  if (g && g.c && g.c.name) send({ type: "followCaption", id, name: g.c.name });
}
function selectFigureNode(id) {
  const view = editorView();
  if (!view) return null;
  const doc = view.state.doc, i = imageIndexOf(doc, id);
  if (i < 0) return null;
  view.dispatch(view.state.tr.setSelection(NodeSelection.create(doc, imagePosIn(doc, i, id))));
  view.focus();
  return view;
}
const SIZES = [25, 33, 50, 67, 75, 100];
function savedSeries() { return Array.isArray(editorSettings.captionSeries) ? distinctSeries(editorSettings.captionSeries) : []; }
function manuscriptSeries() {
  const view = editorView();
  return distinctSeries([...commonSeries, ...savedSeries(), ...(view ? Array.from(documentCaptions(view.state.doc).values(), e => e.c.series || e.c.word) : [])]);
}
function updateSeriesSettings() {
  const saved = savedSeries();
  configureSeries(saved); captionIndexes = new WeakMap();
  setNumberSeries(distinctSeries([...commonSeries, ...saved, ...savedNumberCommands()]));
}
function savedNumberCommands() {
  return Object.keys(editorSettings.shortcuts || {}).filter(key => key.startsWith("number:")).map(key => key.slice(7));
}
function chooseSeries(view, index, series, table) {
  const name = cleanSeries(series);
  if (!name || !view || view !== edView()) return;
  const doc = view.state.doc, p = doc.maybeChild(index), c = parseCaption(p);
  if (!c) return;
  const standard = commonSeries.find(s => s.toLowerCase() === name.toLowerCase());
  const label = standard || savedSeries().find(s => s.toLowerCase() === name.toLowerCase()) || name;
  if (c.word === label && (!table || c.tableSeries)) return;
  if (!standard && !savedSeries().includes(label)) {
    editorSettings.captionSeries = [...savedSeries(), label]; updateSeriesSettings(); saveEditorSettings();
  }
  const pos = topPos(doc, index) + 1, tr = view.state.tr;
  let oldTag = false;
  const tableNamedPicture = label === "Table" && documentCaptions(doc).get(index)?.group;
  const tag = !standard || (table && label !== "Table") || tableNamedPicture ? "<!-- rw-caption-" + (table ? "table" : "series") + " " + label + " -->" : "";
  p.forEach((node, offset) => {
    if (node.type.name !== "html" || !/^<!-- rw-caption-(series|table) /.test(node.attrs.value)) return;
    oldTag = true;
    if (tag) tr.setNodeMarkup(pos + offset, null, { ...node.attrs, value: tag });
    else tr.delete(pos + offset, pos + offset + node.nodeSize);
  });
  if (tag && !oldTag) tr.insert(pos + p.content.size, view.state.schema.nodes.html.create({ value: tag }));
  const start = pos + c.wordFrom;
  if (!automaticNumbers() && !c.special) tr.replaceWith(pos + c.numFrom, pos + c.numTo, view.state.schema.text("X", doc.nodeAt(pos + c.numFrom).marks));
  tr.replaceWith(start, start + c.word.length + c.sp.length, view.state.schema.text(label + " ", doc.nodeAt(start).marks));
  view.dispatch(tr); renumberCaptions(true);
}
function seriesItem(current, x, y, apply) {
  const chips = distinctSeries([...commonSeries, ...savedSeries(), current]).map(series => ({
    id: "series-" + series, text: series + " X", active: current?.toLowerCase() === series.toLowerCase(), run: () => apply(series),
  }));
  chips.push({ id: "series-other", text: T("series_other"), run: () => promptDialog(T("series_prompt"), "", x, y, apply, { validate: cleanSeries, error: "series_error" }) });
  return { id: "series", label: T("caption_series"), chips };
}
function figureMenu(id, x, y) {
  const m = meta.get(id) || {};
  const view = editorView();
  const g = view ? figureGroups(view.state.doc).find((h) => h.id === id) : null;
  const items = [];
  if (m.kind === "ChemDraw" || m.kind === "Image") items.push({id:"compound-archive",
    label:T("menu_compound_archive"),
    run:()=>compounds.pick(id,document.querySelector('.rw-figure[data-rw-id="'+CSS.escape(id)+'"]'))});
  if (m.kind === "ChemDraw") items.push({id:"paste-default",label:T("paste_width")+"…",run:()=>showSettings("figures")});
  if (namesEnabled) {
    const mode = nameMode(id);
    items.push({ head: T("filename").replace("{name}", m.name || T("no_name")) + " · " + T(nameModeLabel(id)) });
    if (g && !g.c) {
      items.push({ id: "show-below", label: T("menu_show_below"), run: () => showName(id, "below") });
      items.push({ id: "show-above", label: T("menu_show_above"), run: () => showName(id, "above") });
    }
    if (lastCopied) items.push({ id: "use-copied", label: T("menu_use_copied").replace("{t}", shortText(lastCopied)), run: () => setName(id, lastCopied) });
    items.push({ id: "rename", label: T(mode === "follow" || mode === "part" ? "menu_rename_caption" : "menu_rename"), run: () => renameDialog(id, x, y) });
    if (m.nameFixed) items.push({ id: "follow", label: T("menu_follow"), run: () => followCaption(id) });
    items.push("-");
  }
  if (g && !crepe.readonly) items.push(seriesItem(g.c?.word, x, y, name => {
    if (!g.c) showName(id, "below");
    const current = figureGroups(view.state.doc).find(h => h.id === id);
    if (current?.c) chooseSeries(view, current.cap, name, false);
  }));
  const lay = figLayout.get(id) || {};
  items.push({
    id: "layout", label: T("menu_layout"),
    chips: [["left", "align_left"], ["center", "align_center"], ["right", "align_right"]].map(([a, k]) => ({ id: "align-" + a, html: T(k), active: (lay.align || "left") === a, run: () => setAlign(id, a) })),
  });
  {
    const view2 = editorView(), groups = view2 ? figureGroups(view2.state.doc) : [], k = groups.findIndex((h) => h.id === id);
    if (k > 0) items.push({ id: "overlay-up", label: T("menu_overlay_up"), run: () => attachToNeighbour(id, -1) });
    if (k >= 0 && k < groups.length - 1) items.push({ id: "overlay-down", label: T("menu_overlay_down"), run: () => attachToNeighbour(id, 1) });
  }
  const w = figWidths.get(id) || 0;
  const sizes = m.kind === "ChemDraw" ? [CHEMDRAW_DEFAULT_WIDTH, ...SIZES] : SIZES;
  items.push({
    id: "sizes", label: T("menu_size"),
    chips: sizes.map((pct) => ({ id: "size-" + pct, html: pct + "%", active: w === pct, run: () => setWidth(id, pct) }))
      .concat([{ id: "size-original", html: T("size_original"), active: !w, run: () => setWidth(id, 0) }]),
  });
  items.push({ id: "size-custom", label: T("size_custom"), hint: w ? w + "%" : "", run: () => promptDialog(T("size_title"), String(w || 50), x, y, (v) => { const n = parseFloat(String(v).replace(",", ".")); if (n > 0) setWidth(id, n); }, { number: true }) });
  items.push("-");
  items.push({ id: "copy-figure", label: T("menu_copy_figure"), run: () => { if (selectFigureNode(id)) document.execCommand("copy"); } });
  items.push({ id: "cut-figure", label: T("menu_cut_figure"), run: () => { if (selectFigureNode(id)) document.execCommand("cut"); } });
  items.push({ id: "delete-figure", label: T("menu_delete_figure"), run: () => { const v = selectFigureNode(id); if (v) v.dispatch(v.state.tr.deleteSelection().scrollIntoView()); } });
  items.push("-");
  items.push({ id: "reveal", label: T("menu_reveal"), run: () => send({ type: "revealFile", id }) });
  items.push({ id: "edit", label: T("menu_edit"), run: () => send({ type: "openObject", id, src: m.src }) });
  openMenu(x, y, items, "figureMenu");
}
// Right-click on a structure laid over a figure.
function overlayMenu(id, x, y) {
  const m = meta.get(id) || {}, w = figWidths.get(id) || 30;
  openMenu(x, y, [
    { head: T("ov_head").replace("{name}", m.name || m.caption || T("no_name")) },
    { id: "edit", label: T("menu_edit"), run: () => send({ type: "openObject", id, src: m.src }) },
    { id: "sizes", label: T("menu_size"), chips: [CHEMDRAW_DEFAULT_WIDTH, 15, 20, 25, 30, 40, 50].map((pct) => ({ id: "size-" + pct, html: pct + "%", active: w === pct, run: () => setLayout(id, { width: pct }) })) },
    { id: "size-custom", label: T("size_custom"), hint: w + "%", run: () => promptDialog(T("overlay_size_title"), String(w), x, y,
      (value) => setLayout(id, { width: positivePercent(value) }), { decimal: true, validate: positivePercent }) },
    "-",
    { id: "detach", label: T("menu_detach"), run: () => detachOverlay(id) },
    { id: "delete-overlay", label: T("menu_delete_overlay"), run: () => deleteOverlay(id) },
    "-",
    { id: "reveal", label: T("menu_reveal"), run: () => send({ type: "revealFile", id }) },
  ], "overlayMenu");
}
function deleteOverlay(id) {
  const view = editorView();
  if (!view) return;
  const doc = view.state.doc, mi = markerIndexOf(doc, id), ii = imageIndexOf(doc, id);
  if (ii < 0) return;
  const from = topPos(doc, mi >= 0 && mi === ii - 1 ? mi : ii), to = topPos(doc, ii + 1);
  view.dispatch(view.state.tr.delete(from, to).setMeta(groupKey, true));
}
function tableMenuItems(view) {
  const run = (cmd, arg) => () => { const r = tableCommand(view, cmd, arg); if (r) toast(T(r), "info"); };
  const info = tableInfo(view.state), preset = info ? presetOf(info.spec) : "";
  return [
    { label: T("tm_insert"), chips: [["rowAbove", "tm_row_above"], ["rowBelow", "tm_row_below"], ["colLeft", "tm_col_left"], ["colRight", "tm_col_right"]].map(([c, k]) => ({ id: "t-" + c, html: T(k), run: run(c) })) },
    { label: T("tm_delete"), chips: [["deleteRow", "tm_del_row"], ["deleteCol", "tm_del_col"], ["deleteTable", "tm_del_table"]].map(([c, k]) => ({ id: "t-" + c, html: T(k), run: run(c) })) },
    { label: T("tm_borders"), chips: [["top", "tb_b_top"], ["bottom", "tb_b_bottom"], ["left", "tb_b_left"], ["right", "tb_b_right"], ["all", "tb_b_all"], ["clear", "tb_b_none"]].map(([k, t]) => ({ id: "b-" + k, html: T(t), run: run("borders", { kind: k, pen: 1 }) })) },
    { label: T("tm_styles"), chips: [["three", "tb_b_three"], ["grid", "tb_b_grid"], ["outside", "tb_b_outside"], ["none", "tb_b_nolines"]].map(([k, t]) => ({ id: "b-" + k, html: T(t), active: preset === k, run: run("borders", { kind: k }) })) },
    { label: T("tm_align"), chips: [["left", "align_left"], ["center", "align_center"], ["right", "align_right"]].map(([a, t]) => ({ id: "ta-" + a, html: T(t), run: run("align", a) })) },
    "-",
  ];
}
// Right-click in text: formatting, the chemical formula, symbols, clipboard - and, in a caption, its naming items.
function textMenu(x, y) {
  const view = editorView();
  if (!view) return;
  const state = view.state, sel = state.selection, items = [];
  const $a = sel.$from, $b = sel.$to;
  const index = $a.depth >= 1 ? $a.index(0) : -1;
  if (namesEnabled && index >= 0) {
    const g = groupAt(state.doc, index);
    const text = state.doc.textBetween(sel.from, sel.to, " ", "").replace(/\s+/g, " ").trim();
    if (g && g.cap === index && !sel.empty && $a.depth === 1 && $b.depth === 1 && $b.index(0) === index && text) {
      items.push({ id: "use-selection", label: T("menu_use_sel").replace("{t}", shortText(text)), run: () => useSelectionAsName(g.id, sel.from, sel.to, text) });
      if ((meta.get(g.id) || {}).nameFixed) items.push({ id: "follow", label: T("menu_follow"), run: () => followCaption(g.id) });
      items.push("-");
    }
    const nb = $a.depth === 1 ? captionlessNeighbour(state.doc, index) : null;
    if (nb) items.push({ id: "set-caption", label: T(nb.side === "below" ? "menu_set_caption_below" : "menu_set_caption_above"), run: () => makeCaption(index, nb.id) }, "-");
  }
  const table = tableInfo(state);
  if (table) {
    const rows = tableMenuItems(view), ids = ["tableInsert", "tableDelete", "borders", "tableStyles", "tableAlign"];
    rows.forEach((row, i) => { if (row.chips) row.id = ids[i]; }); items.push(...rows);
  }
  const captions = documentCaptions(state.doc);
  let cap = index;
  if (table) {
    const before = table.index - (table.specPos >= 0 ? 2 : 1), after = table.index + 1;
    cap = captions.get(before)?.side === "above" && !captions.get(before).group ? before
      : captions.get(after)?.side === "below" && !captions.get(after).group ? after : -1;
  }
  const entry = captions.get(cap);
  if (entry || table) items.push(seriesItem(entry?.c.word, x, y, name => {
    if (entry) { chooseSeries(view, cap, name, !entry.group && !!entry.side); return; }
    const info = tableInfo(view.state);
    if (!info || info.parent !== view.state.doc) return;
    const at = info.specPos >= 0 ? info.specPos : info.tablePos, schema = view.state.schema;
    const i = view.state.doc.resolve(at).index();
    view.dispatch(view.state.tr.insert(at, schema.nodes.paragraph.create(null, schema.text("Table X.", [schema.marks.strong.create()]))));
    chooseSeries(view, i, name, true);
  }));
  const chip = (id, html, title, run, active) => ({ id, html, title, run, active });
  items.push({
    id: "format",
    chips: [
      chip("bold", "<b>B</b>", T("tb_bold"), () => callCmd(toggleStrongCommand.key), markActive(state, "strong")),
      chip("italic", '<i style="font-family:Georgia,serif">I</i>', T("tb_italic"), () => callCmd(toggleEmphasisCommand.key), markActive(state, "emphasis")),
      chip("underline", "<u>U</u>", T("tb_underline"), () => toggleNamedMark(view, "underline"), markActive(state, "underline")),
      chip("strike", "<s>S</s>", T("tb_strike"), () => callCmd(toggleStrikethroughCommand.key), markActive(state, "strike_through")),
      chip("sub", "x<sub>2</sub>", T("tb_sub"), () => toggleNamedMark(view, "sub"), markActive(state, "sub")),
      chip("sup", "x<sup>2</sup>", T("tb_sup"), () => toggleNamedMark(view, "sup"), markActive(state, "sup")),
      chip("color", '<span class="rw-chip-color">A<span style="background:' + currentColor() + '"></span></span>', T("tb_color"), () => applyColor(view, currentColor()), false),
    ],
  });
  items.push({ id: "colorMenu", label: T("menu_color"), run: () => {
    const c = view.coordsAtPos(view.state.selection.head);
    const anchor = { getBoundingClientRect: () => ({ left: x, bottom: Math.max(y, c.bottom) + 2 }) };
    openColorPalette(anchor, colorAt(view.state), (col) => { if (col) setCurrentColor(col); applyColor(view, col); view.focus(); }, toolbarHost);
  } });
  items.push({ id: "formula", label: T("menu_formula"), hint: shortcutText("formula"), run: () => formula(view, toolbarHost) });
  items.push({ id: "symbols", label: T("menu_symbols"), run: () => openSymbols(x, y, toolbarHost) });
  items.push({ id: "clear", label: T("menu_clear"), run: () => clearFormatting(view) });
  items.push({ id: "link", label: T("menu_link"), run: () => callCmd(toggleLinkCommand.key) });
  items.push({ id: "comment", label: T("menu_comment"), hint: shortcutText("comment"), disabled: sel.empty, run: () => startComment(view) });
  items.push("-");
  items.push({ id: "cut", label: T("menu_cut"), hint: "Ctrl+X", disabled: sel.empty, run: () => document.execCommand("cut") });
  items.push({ id: "copy", label: T("menu_copy"), hint: "Ctrl+C", disabled: sel.empty, run: () => document.execCommand("copy") });
  items.push({ id: "paste", label: T("menu_paste"), hint: "Ctrl+V", run: () => send({ type: "menuPaste" }) });
  openMenu(x, y, items, table ? "tableMenu" : "textMenu");
}
function useSelectionAsName(id, from, to, text) {
  const view = editorView();
  if (view) {
    // the stretch without the spaces around it
    const raw = view.state.doc.textBetween(from, to, " ", "");
    const lead = raw.length - raw.replace(/^\s+/, "").length, trail = raw.length - raw.replace(/\s+$/, "").length;
    setPart(view, id, { from: from + lead, to: to - trail });
  }
  setName(id, text);
}
// kept for the tests: the caption menu is the text menu over a selection in a caption
function captionMenu(id, text, x, y) { textMenu(x, y); }
function renameDialog(id, x, y) {
  const m = meta.get(id) || {}, mode = nameMode(id);
  const p = mode === "part" ? partKey.getState(editorView().state).get(id) : null;
  const current = p ? partText(editorView().state.doc, p) : mode === "follow" ? ((figureCaptions().find((c) => c.id === id) || {}).name || m.name || "") : (m.name || "");
  const title = T(mode === "follow" ? "rename_title_caption" : mode === "part" ? "rename_title_part" : "rename_title");
  const view = edView(), g = view && figureGroups(view.state.doc).find(h => h.id === id);
  promptDialog(title, current, x, y, (v, label) => {
    if (v !== current) renameTo(id, v);
    if (label && label !== g?.c?.word) {
      const target = figureGroups(view.state.doc).find(h => h.id === id);
      if (target?.c) chooseSeries(view, target.cap, label, false);
    }
  }, { series: g?.c?.word });
}
function promptDialog(titleText, value, x, y, onOk, opts) {
  closeMenu();
  const old = document.querySelector(".rw-dialog"); if (old) old.remove();
  const box = document.createElement("div");
  box.className = "rw-dialog";
  const title = document.createElement("div"); title.className = "rw-dialog-title"; title.textContent = titleText;
  const input = document.createElement("input"); input.type = opts && opts.number ? "number" : "text"; input.spellcheck = false; input.value = value || "";
  input.setAttribute("aria-label", titleText);
  if (opts && opts.number) { input.min = "10"; input.max = "100"; input.step = "1"; }
  if (opts?.decimal) input.inputMode = "decimal";
  const buttons = document.createElement("div"); buttons.className = "rw-dialog-buttons";
  const ok = document.createElement("button"); ok.type = "button"; ok.className = "rw-ok"; ok.textContent = T("ok");
  const cancel = document.createElement("button"); cancel.type = "button"; cancel.className = "rw-cancel"; cancel.textContent = T("cancel");
  buttons.append(cancel, ok);
  box.append(title, input, buttons);
  let seriesInput;
  if (opts?.series) {
    const label = document.createElement("label"), choices = document.createElement("datalist");
    label.className = "rw-rename-series"; label.textContent = T("caption_series");
    choices.id = "rw-rename-series-list";
    for (const s of manuscriptSeries()) choices.append(new Option(s, s));
    seriesInput = document.createElement("input"); seriesInput.value = opts.series;
    seriesInput.setAttribute("list", choices.id); seriesInput.addEventListener("input", () => seriesInput.setCustomValidity(""));
    label.append(seriesInput, choices); box.insertBefore(label, buttons);
  }
  const close = () => { box.remove(); const v = editorView(); if (v) v.focus(); };
  const apply = () => {
    const value = input.value;
    if (opts?.validate && !opts.validate(value)) { input.setCustomValidity(T(opts.error || "size_positive")); input.reportValidity(); return; }
    if (seriesInput && !cleanSeries(seriesInput.value)) { seriesInput.setCustomValidity(T("series_error")); seriesInput.reportValidity(); return; }
    box.remove(); onOk(value, seriesInput && cleanSeries(seriesInput.value));
    const view = editorView(); if (view) view.focus();
  };
  input.addEventListener("input", () => input.setCustomValidity(""));
  ok.addEventListener("click", apply);
  cancel.addEventListener("click", close);
  box.addEventListener("keydown", (e) => {
    if (e.target.tagName === "BUTTON" && e.key === "Enter") return;
    if (e.key === "Enter") { e.preventDefault(); apply(); }
    else if (e.key === "Escape") { e.preventDefault(); close(); }
    e.stopPropagation();
  });
  document.body.appendChild(box);
  const r = box.getBoundingClientRect();
  box.style.left = Math.max(8, Math.min(x, window.innerWidth - r.width - 8)) + "px";
  box.style.top = Math.max(8, Math.min(y, window.innerHeight - r.height - 8)) + "px";
  input.focus(); input.select();
}
document.addEventListener("contextmenu", (e) => {
  closeMenu(); closePopups();
  if (e.shiftKey || !crepe || crepe.readonly) return;   // Shift + right-click: the browser's own menu (spelling)
  const view = editorView();
  if (!view || !e.target || !e.target.closest || !view.dom.contains(e.target)) return;
  const ov = e.target.closest(".rw-ov");
  if (ov) { e.preventDefault(); overlayMenu(ov.getAttribute("data-ov-id"), e.clientX, e.clientY); return; }
  const fig = e.target.closest(".rw-figure.rw-object");
  if (fig) { e.preventDefault(); figureMenu(fig.getAttribute("data-rw-id"), e.clientX, e.clientY); return; }
  const widget = e.target.closest(".rw-toc, .rw-pagebreak");
  if (widget) {
    e.preventDefault();
    const isToc = widget.classList.contains("rw-toc");
    openMenu(e.clientX, e.clientY, [{ id: "delete-widget", label: T(isToc ? "menu_delete_toc" : "menu_delete_pagebreak"), run: () => deleteWidget(widget) }]);
    return;
  }
  if (e.target.closest(".cm-editor, .milkdown-code-block, [data-type='math_block'], .milkdown-latex-inline-edit")) return;
  // the cursor goes where the click was, unless the click is inside the selection
  const sel = view.state.selection, hit = view.posAtCoords({ left: e.clientX, top: e.clientY });
  if (hit && !(sel instanceof NodeSelection) && (sel.empty || hit.pos < sel.from || hit.pos > sel.to)) {
    try { view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(hit.pos)))); } catch (_) { }
  }
  e.preventDefault();
  textMenu(e.clientX, e.clientY);
}, true);

// Short messages from the desktop program at the top of the document (for example while a figure is being made).
let toastTimer = 0;
function toast(text, kind) {
  const el = document.getElementById("rw-toast");
  if (!el) return;
  clearTimeout(toastTimer);
  el.textContent = text || "";
  el.className = "rw-toast" + (kind ? " rw-toast-" + kind : "");
  el.hidden = !text;
  if (text && kind !== "busy") toastTimer = setTimeout(() => { el.hidden = true; }, kind === "error" ? 9000 : 5000);
}

// ---------------- paragraph alignment, table of contents, page breaks (D25) ----------------
// Alignment of a paragraph or heading: "<!-- rw-align center -->" at its end (Markdown has no alignment; the mark
// is hidden here and read by the export). A figure's alignment is in its identity line (align=); its caption follows.
const ALIGN_RE = /^<!-- rw-align (left|center|right|justify) -->$/;
function alignOfBlock(n) { let a = ""; n.forEach((c) => { if (c.type.name === "html") { const m = ALIGN_RE.exec(String(c.attrs.value || "")); if (m) a = m[1]; } }); return a; }
function figureAlignIn(doc, g) { return g.marker >= 0 ? parseMarker(doc.child(g.marker).firstChild.attrs.value).align : ""; }
const alignKey = new PluginKey("rw-align");
function alignDecorations(doc) {
  const decos = [];
  doc.descendants((n, pos) => {
    if (n.isTextblock) { const a = alignOfBlock(n); if (a) decos.push(Decoration.node(pos, pos + n.nodeSize, { style: "text-align:" + a })); return false; }
    return true;
  });
  for (const g of figureGroups(doc)) {
    const a = figureAlignIn(doc, g);
    if (!a) continue;
    const p = topPos(doc, g.img);
    decos.push(Decoration.node(p, p + doc.child(g.img).nodeSize, { style: "text-align:" + a }));
    if (g.cap >= 0 && !alignOfBlock(doc.child(g.cap))) { const c = topPos(doc, g.cap); decos.push(Decoration.node(c, c + doc.child(g.cap).nodeSize, { style: "text-align:" + a })); }
  }
  return DecorationSet.create(doc, decos);
}
const alignPlugin = $prose(() => new Plugin({
  key: alignKey,
  state: { init: (_, state) => alignDecorations(state.doc), apply: (tr, old) => (tr.docChanged ? alignDecorations(tr.doc) : old) },
  props: { decorations: (state) => alignKey.getState(state) },
}));
// the alignment at the cursor (for the toolbar)
function currentAlign(state) {
  const sel = state.selection, doc = state.doc;
  const fig = selectedFigure(state);
  const index = sel.$from.depth >= 1 ? sel.$from.index(0) : -1;
  const g = fig ? figureGroups(doc).find((h) => h.id === fig.id) : index >= 0 ? groupAt(doc, index) : null;
  if (g) return figureAlignIn(doc, g) || "left";
  const info = tableInfo(state);
  if (info) { const cell = info.table.child(info.rect.top).child(info.rect.left); return cell.attrs.alignment || "left"; }
  return alignOfBlock(sel.$from.parent) || "left";
}
function setParagraphAlign(view, a) {
  const state = view.state, sel = state.selection, doc = state.doc;
  // a figure (or the cursor in its caption): the figure and its caption
  const fig = selectedFigure(state);
  const index = sel.$from.depth >= 1 ? sel.$from.index(0) : -1;
  const g = fig ? figureGroups(doc).find((h) => h.id === fig.id) : index >= 0 && sel.$from.depth === 1 ? groupAt(doc, index) : null;
  if (g) { setAlign(g.id, a); return; }
  if (tableInfo(state)) { tableCommand(view, "align", a === "justify" ? "left" : a); return; }
  const blocks = [];
  doc.nodesBetween(sel.from, sel.to, (n, pos) => { if (n.isTextblock) { if (!n.type.spec.code) blocks.push({ n, pos }); return false; } return true; });
  if (!blocks.length) return;
  const tr = state.tr;
  for (const { n, pos } of blocks.reverse()) {
    const marks = [];
    n.forEach((c, off) => { if (c.type.name === "html" && ALIGN_RE.test(String(c.attrs.value || ""))) marks.push(pos + 1 + off); });
    for (const p of marks.reverse()) tr.delete(p, p + 1);
    if (a && a !== "left") { const end = tr.mapping.map(pos + n.nodeSize - 1, -1); tr.insert(end, state.schema.nodes.html.create({ value: "<!-- rw-align " + a + " -->" })); }
  }
  view.dispatch(tr);
}

// Table of contents and list of figures: drawn from the headings / captions every time the document changes.
function tocEntries(doc, kind) {
  const out = [];
  if (kind === "figures") {
    for (const { c, pos, group } of documentCaptions(doc).values()) out.push({ level: 1, label: c.label, text: c.name, pos: group ? topPos(doc, group.img) : pos });
    return out;
  }
  doc.forEach((n, pos, i) => {
    if (n.type.name !== "heading" || n.attrs.level > 3) return;
    if (i === 0 && n.attrs.level === 1) return;   // the document's title
    out.push({ level: n.attrs.level, text: n.textContent.trim(), pos });
  });
  return out;
}
function renderTocs() {
  const view = editorView();
  if (!view) return;
  const els = view.dom.querySelectorAll(".rw-toc");
  if (!els.length) return;
  const base = Math.min(...tocEntries(view.state.doc, "headings").map((e) => e.level).concat([9]));
  els.forEach((el) => {
    const kind = el.getAttribute("data-kind"), list = tocEntries(view.state.doc, kind);
    el.innerHTML = "";
    const head = document.createElement("span"); head.className = "rw-toc-title"; head.textContent = T(kind === "figures" ? "toc_figures" : "toc_title");
    el.appendChild(head);
    if (!list.length) { const e = document.createElement("span"); e.className = "rw-toc-empty"; e.textContent = T(kind === "figures" ? "toc_figures_empty" : "toc_empty"); el.appendChild(e); }
    for (const it of list) {
      const e = document.createElement("span"); e.className = "rw-toc-entry rw-toc-l" + Math.max(1, it.level - (kind === "figures" ? 0 : base - 1));
      if (it.label) { const b = document.createElement("b"); b.textContent = it.label + " "; e.appendChild(b); }
      e.appendChild(document.createTextNode(it.text || "…"));
      e.addEventListener("mousedown", (ev) => { ev.preventDefault(); ev.stopPropagation(); goTo(it.pos); });
      el.appendChild(e);
    }
  });
}
function goTo(pos) {
  const view = editorView();
  if (!view) return;
  try {
    const node = view.nodeDOM(pos);
    if (node && node.scrollIntoView) node.scrollIntoView({ block: "start", behavior: "smooth" });
    view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(Math.min(pos + 1, view.state.doc.content.size)))));
    view.focus();
  } catch (_) { }
}
const tocRefresher = $prose(() => new Plugin({ view: () => ({ update(view, prev) { if (view.state.doc !== prev.doc) renderTocs(); } }) }));
// inserts a widget block (table of contents, list of figures, page break) after the current block
function insertWidget(value) {
  const view = editorView();
  if (!view || !crepe || crepe.readonly) return;
  const schema = view.state.schema, { $from } = view.state.selection;
  const block = schema.nodes.paragraph.create(null, schema.nodes.html.create({ value }));
  let tr = view.state.tr, pos;
  if ($from.depth >= 1 && $from.parent.isTextblock && $from.parent.content.size === 0) { pos = $from.before($from.depth); tr = tr.replaceWith(pos, $from.after($from.depth), block); }
  else { const at = blockBoundary(view.state.doc, view.state.selection.from); pos = at.from; tr = tr.insert(pos, block); }
  // the caret goes on at the start of the text line that follows; before a figure, a table, another widget or at the
  // end it goes into a new empty line, never into the figure (D25 device test)
  const after = pos + block.nodeSize;
  const next = after < tr.doc.content.size ? tr.doc.resolve(after).nodeAfter : null;
  const textLine = !!next && (next.type.name === "paragraph" || next.type.name === "heading") && !figureIdIn(next) &&
    !(next.childCount === 1 && next.firstChild.type.name === "html" && String(next.firstChild.attrs.value || "").startsWith("<!--"));
  if (!textLine) tr.insert(after, schema.nodes.paragraph.create());
  try { tr.setSelection(TextSelection.create(tr.doc, after + 1)); } catch (_) { }
  view.dispatch(tr.scrollIntoView());
  view.focus();
}
function deleteWidget(el) {
  const view = editorView();
  if (!view) return;
  try {
    const pos = view.posAtDOM(el, 0), $p = view.state.doc.resolve(pos);
    const d = $p.depth;
    view.dispatch(view.state.tr.delete($p.before(d), $p.after(d)));
  } catch (_) { }
}
function insertMathBlock() { callCmd(createCodeBlockCommand.key, "LaTeX"); }
// A footnote (ESI 0.2): its number at the cursor ([^n] in the Markdown) and its text at the end of the document, where
// the cursor goes; the Word export puts it at the bottom of the page.
const ENDNOTE_PREFIX = "esi-endnote-";

function noteView(node, definition) {
  const label = node.attrs.label;
  const fromWord = parseWordNoteLabel(label);
  const endnote = fromWord ? fromWord.kind === "endnote" : /^esi-endnote-[1-9][0-9]*$/.test(label);
  const visible = fromWord ? (endnote ? "WE" : "W") + fromWord.number : endnote ? "E" + label.slice(ENDNOTE_PREFIX.length) : label;
  const dom = document.createElement(definition ? "dl" : "sup");
  dom.dataset.type = node.type.name;
  dom.dataset.label = label;
  if (endnote || fromWord) dom.title = T(endnote ? "in_endnote" : "in_footnote");
  if (!definition) {
    dom.textContent = visible;
    return { dom, ignoreMutation: (change) => change.type !== "selection" };
  }
  const marker = document.createElement("dt");
  marker.textContent = visible;
  marker.contentEditable = "false";
  const contentDOM = document.createElement("dd");
  dom.append(marker, contentDOM);
  return { dom, contentDOM, ignoreMutation: (change) => change.type !== "selection" && !contentDOM.contains(change.target) };
}
const noteReferenceView = $view(footnoteReferenceSchema.node, () => (node) => noteView(node, false));
const noteDefinitionView = $view(footnoteDefinitionSchema.node, () => (node) => noteView(node, true));
function refreshNoteLabels(view) {
  const numbers = { footnote: new Map(), endnote: new Map() };
  for (const dom of view.dom.querySelectorAll('sup[data-type="footnote_reference"], dl[data-type="footnote_definition"]')) {
    const label = dom.dataset.label, match = parseWordNoteLabel(label);
    if (!match) {
      if (/^esi-endnote-[1-9][0-9]*$/.test(label)) dom.title = T("in_endnote");
      continue;
    }
    dom.title = T(match.kind === "endnote" ? "in_endnote" : "in_footnote");
    const order = numbers[match.kind], marker = dom.firstElementChild || dom;
    if (!order.has(label)) order.set(label, order.size + 1);
    const number = (match.kind === "endnote" ? "WE" : "W") + order.get(label);
    if (marker.textContent !== number) marker.textContent = number;
  }
}
const importedNoteNumbers = $prose(() => new Plugin({
  view(view) {
    refreshNoteLabels(view);
    return { update(current, previous) { if (current.state.doc !== previous.doc) refreshNoteLabels(current); } };
  },
}));

function insertFootnote(view, endnote = false) {
  const schema = view.state.schema, ref = schema.nodes.footnote_reference, def = schema.nodes.footnote_definition;
  if (!ref || !def) return false;
  const used = new Set();
  view.state.doc.descendants((n) => { if (n.type === ref || n.type === def) used.add(String(n.attrs.label)); });
  let k = 1;
  const prefix = endnote ? ENDNOTE_PREFIX : "";
  while (used.has(prefix + k)) k++;
  const label = prefix + k;
  let tr = view.state.tr.replaceSelectionWith(ref.create({ label }), false);
  // right after the last footnote, else at the end (before empty lines there, which would stay between the notes)
  let at = -1, end = tr.doc.content.size;
  tr.doc.forEach((n, off) => { if (n.type === def) at = off + n.nodeSize; });
  if (at < 0) {
    at = end;
    for (let i = tr.doc.childCount - 1; i >= 0; i--) {
      const n = tr.doc.child(i);
      if (n.type.name !== "paragraph" || n.content.size > 0) break;
      at -= n.nodeSize;
    }
  }
  tr = tr.insert(at, def.create({ label }, schema.nodes.paragraph.create()));
  try { tr = tr.setSelection(TextSelection.create(tr.doc, at + 2)); } catch (_) { }
  view.dispatch(tr.scrollIntoView());
  view.focus();
  return true;
}

// ---------------- export (D25): the document as plain data for the Word / PDF writer of the desktop program ----------------
// Blocks: title, h, p, caption, fig, table, list, quote, code, math, hr, pagebreak, toc. Text is a list of runs
// { text, b, i, u, s, sub, sup, code, link } (or { br: 1 } / { math: tex, omml }). Formulas carry their Word equation
// (OMML, D26) next to the TeX; the program falls back to text when it is missing.
function runsOf(node, from, to) {
  const runs = [];
  const f = from == null ? 0 : from, t = to == null ? node.content.size : to;
  node.forEach((c, off) => {
    const end = off + c.nodeSize;
    if (end <= f || off >= t) return;
    if (c.isText) {
      const text = c.text.slice(Math.max(0, f - off), Math.min(c.text.length, t - off));
      if (!text) return;
      const r = { text };
      for (const m of c.marks) {
        const n = m.type.name;
        if (n === "strong") r.b = 1; else if (n === "emphasis") r.i = 1; else if (n === "underline") r.u = 1; else if (n === "strike_through") r.s = 1;
        else if (n === "sub") r.sub = 1; else if (n === "sup") r.sup = 1; else if (n === "inlineCode") r.code = 1; else if (n === "link") r.link = m.attrs.href || "";
        else if (n === "comment") (r.comments || (r.comments = [])).push(m.attrs.title || "");
        else if (n === "textColor" && m.attrs.color) r.color = String(m.attrs.color).replace(/^#/, "").toUpperCase();
      }
      runs.push(r);
    } else if (c.type.name === "hardbreak") runs.push({ br: 1 });
    else if (c.type.name === "math_inline") { const tex = String(c.attrs.value || ""); runs.push({ math: tex, omml: texToOmml(tex, false) }); }
    else if (c.type.name === "html") {
      const v = String(c.attrs.value || "");
      if (/^<br\s*\/?>$/i.test(v)) runs.push({ br: 1 });
      else if (!v.startsWith("<!--")) runs.push({ text: v.replace(/<[^>]*>/g, "") });
    } else if (c.type.name === "image") runs.push({ img: norm(c.attrs.src), imageTitle: wordPictureIdentity(c.attrs.title) });
    // a footnote ([^1] in the Markdown) becomes a real Word footnote (ESI 0.2); its text is in model.footnotes
    else if (c.type.name === "footnote_reference") runs.push({ fn: String(c.attrs.label || "") });
  });
  return runs;
}
// the text of every footnote, by its label, collected while the blocks are made (see exportModel)
let exportFootnotes = null;
function captionModel(doc, node, { c, group, side }) {
  const word = wordSequence(c);
  return {
    t: "caption", side, ...(group ? { figure: group.id } : side ? { table: true } : {}), seq: word + (c.pre ? "_" + c.pre.toUpperCase() : ""), special: c.special || c.placeholder,
    ...(c.tagged ? { seriesTag: (c.tableSeries && !group ? "table " : "series ") + c.word } : {}),
    before: runsOf(node, 0, c.numFrom), num: runsOf(node, c.numFrom, c.numTo), after: runsOf(node, c.numTo),
    align: alignOfBlock(node) || (group && figureAlignIn(doc, group)) || "",
  };
}
function figureModel(doc, g) {
  const img = doc.child(g.img);
  let image = null;
  img.descendants((n) => { if (!image && n.type.name === "image") image = n; return !image; });
  const mk = g.marker >= 0 ? parseMarker(doc.child(g.marker).firstChild.attrs.value) : {};
  const m = meta.get(g.id) || {};
  return {
    t: "fig", id: g.id, kind: m.kind || mk.kind || "", src: image ? norm(image.attrs.src) : "", alt: image ? image.attrs.alt || "" : "",
    width: mk.width || 0, shown: mk.width ? 0 : shownPercent(g.id), align: mk.align || "",
    overlays: (g.overlays || []).map((oid) => {
      const mi = markerIndexOf(doc, oid), om = mi >= 0 ? parseMarker(doc.child(mi).firstChild.attrs.value) : {};
      const oi = imageIndexOf(doc, oid);
      let src = "";
      if (oi >= 0) doc.child(oi).descendants((n) => { if (!src && n.type.name === "image") src = norm(n.attrs.src); return !src; });
      return { id: oid, kind: (meta.get(oid) || {}).kind || om.kind || "", src, x: om.x || 0, y: om.y || 0, width: om.width || 30 };
    }),
  };
}
// how wide a figure without a set size is shown, in percent of the text column (Word gets the same proportion)
function shownPercent(id) {
  const view = editorView();
  if (!view || !id) return 0;
  const dom = view.dom.querySelector('.rw-figure[data-rw-id="' + String(id).replace(/["\\]/g, "") + '"]');
  const col = dom && (dom.closest("p") || dom.parentElement);
  if (!dom || !col) return 0;
  const fw = dom.getBoundingClientRect().width, cw = col.getBoundingClientRect().width;
  return fw > 0 && cw > 0 ? Math.round(Math.min(100, fw / cw * 100) * 10) / 10 : 0;
}
function tableModel(node, spec) {
  const rows = [], align = [];
  node.forEach((row, _o, r) => {
    const cells = [];
    row.forEach((cell, _p, c) => {
      if (r === 0) align[c] = cell.attrs.alignment || "left";
      const runs = [];
      cell.forEach((para, _q, k) => { if (k > 0) runs.push({ br: 1 }); runs.push(...runsOf(para)); });
      cells.push(runs);
    });
    rows.push(cells);
  });
  return { t: "table", rows, align, borders: spec };
}
function widgetModel(html) {
  const v = String(html.attrs.value || "");
  return /^<!-- rw-pagebreak/.test(v) ? { t: "pagebreak" } : { t: "toc", kind: /figures/.test(v) ? "figures" : "headings" };
}
function blocksOf(parent, doc, topLevel) {
  const out = [];
  const groups = topLevel ? figureGroups(doc) : [];
  const byImg = new Map(groups.map((g) => [g.img, g])), byCap = topLevel ? documentCaptions(doc, groups) : null;
  const inGroup = new Set();
  for (const g of groups) for (let i = g.start; i <= g.end; i++) if (i !== g.img && i !== g.cap) inGroup.add(i);
  parent.forEach((node, _off, i) => {
    if (topLevel) {
      if (inGroup.has(i)) return;   // identity lines and the figures laid over another one
      const g = byImg.get(i);
      if (g) {
        // a caption above comes first
        out.push(figureModel(doc, g));
        return;
      }
      const cg = byCap.get(i);
      if (cg) { out.push(captionModel(doc, node, cg)); return; }
    }
    const name = node.type.name;
    if (name === "paragraph") {
      if (node.childCount === 1 && node.firstChild.type.name === "html") {
        const v = String(node.firstChild.attrs.value || "");
        if (/^<!-- rw-toc/.test(v)) { out.push({ t: "toc", kind: /figures/.test(v) ? "figures" : "headings" }); return; }
        if (/^<!-- rw-pagebreak/.test(v)) { out.push({ t: "pagebreak" }); return; }
        if (v.startsWith("<!--")) return;
      }
      // an empty line the writer made on purpose stays one in Word
      if (!node.content.size || (node.childCount === 1 && node.firstChild.type.name === "html" && /^<br\s*\/?>$/i.test(String(node.firstChild.attrs.value || "")))) { out.push({ t: "p", align: alignOfBlock(node), runs: [] }); return; }
      if (node.childCount === 1 && node.firstChild.type.name === "image") {
        const image = node.firstChild.attrs;
        out.push({ t: "fig", id: objectIdOf(image.title), src: norm(image.src), imageTitle: wordPictureIdentity(image.title), width: 0, align: alignOfBlock(node), overlays: [] });
        return;
      }
      const lead = isWidgetHtml(node.firstChild) ? widgetModel(node.firstChild) : null, tail = node.childCount > 1 && isWidgetHtml(node.lastChild) ? widgetModel(node.lastChild) : null;
      if (lead) out.push(lead);
      out.push({ t: "p", align: alignOfBlock(node), runs: runsOf(node) });
      if (tail) out.push(tail);
    } else if (name === "heading") {
      const lead = isWidgetHtml(node.firstChild) ? widgetModel(node.firstChild) : null, tail = node.childCount > 1 && isWidgetHtml(node.lastChild) ? widgetModel(node.lastChild) : null;
      if (lead) out.push(lead);
      if (topLevel && i === 0 && node.attrs.level === 1) out.push({ t: "title", align: alignOfBlock(node), runs: runsOf(node) });
      else out.push({ t: "h", level: node.attrs.level, align: alignOfBlock(node), runs: runsOf(node) });
      if (tail) out.push(tail);
    } else if (name === "table") {
      const prev = i > 0 ? parent.child(i - 1) : null;
      const spec = prev && prev.type.name === "paragraph" && prev.childCount === 1 && prev.firstChild.type.name === "html" && /^<!-- rw-table/.test(String(prev.firstChild.attrs.value || "")) ? String(prev.firstChild.attrs.value) : "";
      out.push(tableModel(node, spec));
    } else if (name === "bullet_list" || name === "ordered_list") {
      out.push({ t: "list", ordered: name === "ordered_list", start: node.attrs.order || 1, items: Array.from({ length: node.childCount }, (_, k) => ({ checked: node.child(k).attrs.checked, blocks: blocksOf(node.child(k), doc, false) })) });
    } else if (name === "blockquote") out.push({ t: "quote", blocks: blocksOf(node, doc, false) });
    else if (name === "code_block") {
      const lang = String(node.attrs.language || "");
      if (/^(latex|tex|math)$/i.test(lang)) out.push({ t: "math", tex: node.textContent, omml: texToOmml(node.textContent, true) });
      else out.push({ t: "code", lang, text: node.textContent });
    } else if (name === "hr") out.push({ t: "hr" });
    else if (name === "math_display" || name === "math_block") { const tex = String(node.attrs.value || node.textContent || ""); out.push({ t: "math", tex, omml: texToOmml(tex, true) }); }
    else if (name === "footnote_definition") {
      // not a paragraph of the text: Word puts it at the bottom of the page of its reference
      const runs = [];
      let haveParagraph = false;
      node.descendants((para) => {
        if (!para.isTextblock) return;
        if (haveParagraph) runs.push({ paragraphBreak: 1 });
        runs.push(...runsOf(para));
        haveParagraph = true;
        return false;
      });
      if (exportFootnotes) exportFootnotes[String(node.attrs.label || "")] = runs;
    }
    else if (node.isTextblock) out.push({ t: "p", align: alignOfBlock(node), runs: runsOf(node) });
    else if (node.childCount) out.push(...blocksOf(node, doc, false));
  });
  // captions above their figure: put them right before it (they come first in the document anyway)
  return out;
}
function exportModel(flush = true) {
  const view = editorView();
  if (!view) return null;
  if (flush) flushChanged();
  const doc = view.state.doc;
  exportFootnotes = {};
  const blocks = blocksOf(doc, doc, true);
  const footnotes = exportFootnotes;
  exportFootnotes = null;
  while (blocks.length && blocks[blocks.length - 1].t === "p" && !blocks[blocks.length - 1].runs.length) blocks.pop();   // empty lines at the end
  return { version: 1, orientation, lang: language.value, blocks, styles: docStyles, footnotes };
}

// ---------------- toolbar, keys and page (D24) ----------------
function callCmd(key, payload) {
  if (!crepe || crepe.readonly) return false;
  if(key===createCodeBlockCommand.key){
    const view=editorView(), figure=selectedFigure(view.state);
    if(figure)caretAfterFigure(view,figure.pos);
  }
  try { return crepe.editor.action(callCommand(key, payload)); }
  catch (e) { send({ type: "log", text: "command " + key + ": " + (e && e.message || e) }); return false; }
}
function ancestorType(state, names) {
  const $f = state.selection.$from;
  for (let d = $f.depth; d > 0; d--) if (names.includes($f.node(d).type.name)) return $f.node(d).type.name;
  return "";
}
// a list button again takes the list off; the other list button changes the kind of list
function listToggle(kind) {
  const view = editorView();
  if (!view) return;
  const cur = ancestorType(view.state, ["bullet_list", "ordered_list"]);
  if (cur) { callCmd(liftListItemCommand.key); if (cur === kind) return; }
  callCmd(kind === "bullet_list" ? wrapInBulletListCommand.key : wrapInOrderedListCommand.key);
}
function quoteToggle() {
  const view = editorView();
  if (!view) return;
  if (ancestorType(view.state, ["blockquote"])) lift(view.state, view.dispatch);
  else callCmd(wrapInBlockquoteCommand.key);
}
// Milkdown gives a command plugin its key only once the editor runs it, so the plugins are kept here and their
// keys read when a button is pressed.
const toolbarCommands = {
  undo: undoCommand, redo: redoCommand, bold: toggleStrongCommand, italic: toggleEmphasisCommand,
  strike: toggleStrikethroughCommand, inlineCode: toggleInlineCodeCommand,
  bullet: { fn: () => listToggle("bullet_list") }, ordered: { fn: () => listToggle("ordered_list") }, quote: { fn: () => quoteToggle() },
  table: { fn: () => toolbarHost.insertTable(3, 3) }, link: toggleLinkCommand, math: "ToggleLatex", hr: insertHrCommand,
  text: turnIntoTextCommand, heading: wrapInHeadingCommand, codeBlock: createCodeBlockCommand,
};
let orientation = "portrait";
const toolbarHost = {
  series: manuscriptSeries, automatic: automaticNumbers,
  toggleAutomatic() {
    editorSettings.autoNumber = !automaticNumbers(); saveEditorSettings(); clearTimeout(renumberTimer);
    if (automaticNumbers()) toolbarHost.renumber();
  },
  runExtra: runExtraCommand,
  renumber(scope) {
    const changed = renumberCaptions(true, scope || "*");
    flushChanged();
    toast(T(changed ? "number_done" : "number_current"), "info");
  },
  view: () => (crepe && !crepe.readonly ? editorView() : null),
  readonly: () => !crepe || crepe.readonly,
  call: (c, payload) => (c && c.fn ? c.fn(payload) : callCmd(typeof c === "string" ? c : c && c.key, payload)),
  T, toast: (t) => toast(t, "info"),
  insertFile: () => send({ type: "command", name: "insertFiles" }),
  orientation: () => orientation,
  setOrientation: (o) => setOrientation(o, true),
  page: () => ({ orientation, ...pageSetup }),
  setPage: (p) => setPage(p, true),
  // D25
  align: (a) => { const v = editorView(); if (v && crepe && !crepe.readonly) setParagraphAlign(v, a); },
  currentAlign: (state) => currentAlign(state),
  insert: (kind) => {
    if (kind === "files") { send({ type: "command", name: "insertFiles" }); return; }
    if (!crepe || crepe.readonly) return;
    if (kind === "toc") insertWidget("<!-- rw-toc -->");
    else if (kind === "figures") insertWidget("<!-- rw-toc figures -->");
    else if (kind === "pagebreak") insertWidget("<!-- rw-pagebreak -->");
    else if (kind === "math") insertMathBlock();
    else if (kind === "comment") { const v = editorView(); if (v) startComment(v); }
    else if (kind === "footnote" || kind === "endnote") { const v = editorView(); if (v) insertFootnote(v, kind === "endnote"); }
  },
  exportAs: sendExport,
  importWord: () => { flushChanged(); send({ type: "command", name: "importWord" }); },
  tableInfo: (state) => (state ? tableInfo(state) : null),
  tableCmd: (cmd, arg) => { const v = editorView(); if (!v || !crepe || crepe.readonly) return; const r = tableCommand(v, cmd, arg); if (r) toast(T(r), "info"); },
  insertTable: (r, c) => { const v = editorView(); if (v && crepe && !crepe.readonly) insertTable(v, r, c); },
};
toolbarHost.openFind = (withReplace) => openFind(!!withReplace);
toolbarHost.shortcut = (id) => shortcutText(id);
toolbarHost.openSettings = (tab, styleKey) => showSettings(tab, styleKey);
const toolbar = createToolbar(toolbarHost, toolbarCommands);
const projectHome = document.getElementById("project-home");
function renderRecentDocuments(paths) {
  const list = document.getElementById("recent-documents");
  list.replaceChildren();
  for (const path of paths) {
    const split = Math.max(path.lastIndexOf("\\"), path.lastIndexOf("/"));
    const name = path.slice(split + 1) || path;
    const row = document.createElement("li");
    const open = document.createElement("button");
    open.type = "button"; open.dataset.command = "openRecent"; open.dataset.path = path; open.title = path;
    const file = document.createElement("strong"); file.textContent = name;
    const folder = document.createElement("span"); folder.textContent = path.slice(0, Math.max(0, split));
    open.append(file, folder);
    const forget = document.createElement("button");
    forget.type = "button"; forget.dataset.command = "forgetRecent"; forget.dataset.path = path;
    forget.textContent = "×"; forget.title = T("home_forget"); forget.setAttribute("aria-label", forget.title + " · " + path);
    row.append(open, forget); list.append(row);
  }
  document.getElementById("recent-empty").hidden = list.childElementCount > 0;
}
projectHome?.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-command]");
  if (button && !projectHome.hidden) send({ type: "command", name: button.dataset.command, path: button.dataset.path, gen: docGen });
});
initComments({ view: () => editorView(), T, toast: (t) => toast(t, "info"), userName: () => userName || T("cmt_me") });
initImport({
  view: () => (crepe && !crepe.readonly && !pendingCopy ? editorView() : null),
  current: (view) => editorView() === view,
  generation: () => docGen,
  parse: (md) => crepe.editor.ctx.get(parserCtx)(md),
  serialize: (doc) => crepe.editor.ctx.get(serializerCtx)(doc),
  lock(view, locked) {
    if (!crepe || editorView() !== view || (locked && pendingCopy)) return false;
    wordDraftLocked = locked;
    crepe.setReadonly(locked);
    document.body.classList.toggle("rw-readonly", locked);
    updateToolbar();
    return true;
  },
  remember: rememberObjects,
  saved: (markdown) => { lastSent = markdown; },
  T, send, flush: () => flushChanged(), toast: (t, k) => toast(t, k || "info"),
});
initFind({ view: () => editorView(), T, toast: (t) => toast(t, "info"), history: (which) => { if (crepe) crepe.editor.action(callCommand((which === "redo" ? redoCommand : undoCommand).key)); } });
document.body.insertBefore(toolbar.el, document.getElementById("editor"));
function updateToolbar() { const v = editorView(); toolbar.update(v && crepe && !crepe.readonly ? v.state : null); }
const toolbarSync = $prose(() => new Plugin({ view: () => ({ update(view) { toolbar.update(crepe && !crepe.readonly ? view.state : null); } }) }));
// ---------------- shortcuts (D27): every command's key can be changed (keys.js); here is what each one does ----------------
function edView() { return crepe && !crepe.readonly ? editorView() : null; }
function inTableCell(state) { const $f = state.selection.$from; for (let d = $f.depth; d > 0; d--) if (/^table_(cell|header)$/.test($f.node(d).type.name)) return true; return false; }
const RUN = {
  numberAll: () => toolbarHost.renumber(),
  bold: () => callCmd(toggleStrongCommand.key), italic: () => callCmd(toggleEmphasisCommand.key),
  underline: (v) => toggleNamedMark(v, "underline"), strike: () => callCmd(toggleStrikethroughCommand.key),
  sub: (v) => toggleNamedMark(v, "sub"), sup: (v) => toggleNamedMark(v, "sup"), formula: (v) => formula(v, toolbarHost),
  color: (v) => applyColor(v, currentColor()), clear: (v) => clearFormatting(v), code: () => callCmd(toggleInlineCodeCommand.key),
  normal: () => callCmd(turnIntoTextCommand.key),
  h1: () => callCmd(wrapInHeadingCommand.key, 1), h2: () => callCmd(wrapInHeadingCommand.key, 2), h3: () => callCmd(wrapInHeadingCommand.key, 3),
  h4: () => callCmd(wrapInHeadingCommand.key, 4), h5: () => callCmd(wrapInHeadingCommand.key, 5), h6: () => callCmd(wrapInHeadingCommand.key, 6),
  bullet: () => listToggle("bullet_list"), ordered: () => listToggle("ordered_list"), quote: () => quoteToggle(), codeBlock: () => callCmd(createCodeBlockCommand.key),
  alignLeft: (v) => setParagraphAlign(v, "left"), alignCenter: (v) => setParagraphAlign(v, "center"), alignRight: (v) => setParagraphAlign(v, "right"), alignJustify: (v) => setParagraphAlign(v, "justify"),
  link: () => callCmd(toggleLinkCommand.key), comment: (v) => startComment(v),
  // Ctrl+Enter in a table is the table's own key
  pagebreak: (v) => (inTableCell(v.state) ? false : toolbarHost.insert("pagebreak")),
  math: () => toolbarHost.insert("math"), imath: () => callCmd("ToggleLatex"), hr: () => callCmd(insertHrCommand.key),
  table: () => toolbarHost.insertTable(3, 3), toc: () => toolbarHost.insert("toc"),
  symbols: (v) => { const c = v.coordsAtPos(v.state.selection.head); openSymbols(c.left, c.bottom + 6, toolbarHost); },
};
const RUN_ANYWHERE = {
  customize: () => showSettings("custom"),
  find: () => openFind(false), replace: () => openFind(true), files: () => toolbarHost.insert("files"),
  exportWord: () => toolbarHost.exportAs("docx"), exportPdf: () => toolbarHost.exportAs("pdf"), importWord: () => toolbarHost.importWord(),
  pageSetup: () => toolbar.openPageSetup(), styles: () => showSettings("styles"), settings: () => showSettings(),
};
initKeys({
  // the document's text (not a code block's or a formula's own editor, not a box in a dialog)
  inEditor: (t) => t === document.body || !!(t && t.closest && t.closest(".milkdown .ProseMirror") && !t.closest(".cm-editor, input, textarea, select")),
  run: (id, e) => {
    if (id.startsWith("number:")) { if (edView()) toolbarHost.renumber(id.slice(7)); return true; }
    if (RUN_ANYWHERE[id]) { if (crepe) RUN_ANYWHERE[id](); return true; }
    const v = edView();
    if (!v || !RUN[id]) return true;   // read-only: the key does nothing
    const r = RUN[id](v, e);
    if (r === false) return false;
    updateToolbar();
    return true;
  },
});
function shortcutText(id) { return showCombo(shortcutOf(id)); }

// ---------------- styles (D27) and the settings dialog ----------------
let docStyles = stylesFrom(null), editorSettings = {}, layoutRevision = 0;
updateSeriesSettings();
function runExtraCommand(id) {
  if (id.startsWith("number:")) { if (edView()) toolbarHost.renumber(id.slice(7)); return; }
  if (RUN_ANYWHERE[id]) { RUN_ANYWHERE[id](); return; }
  const view = edView();
  if (view && RUN[id]) { view.focus(); RUN[id](view); }
}
function preference(scope) { return editorSettings.interfaceLayout?.[scope]; }
function layoutCatalog(scope) {
  if (!menuRows[scope]) return toolbar.catalog(scope);
  const base = Object.entries(menuRows[scope]).map(([id, key]) => ({ id, label: T(key) }));
  return withOptionalCommands(base, scope, T);
}
function customizedMenu(scope, items) {
  const pref = preference(scope);
  if (pref) {
    const available = new Map(items.filter(i => i.id).map(i => [i.id, i])), result = items.filter(i => i.head);
    for (const r of arranged(layoutCatalog(scope), pref)) {
      if (!r.visible) continue;
      if (available.has(r.id)) result.push(available.get(r.id));
      else if (r.optional) result.push({ id: r.id, label: r.label, hint: shortcutText(r.id.slice(1)), run: () => runExtraCommand(r.id.slice(1)) });
    }
    items = result;
  }
  return [...items, "-", { id: "customize-menu", label: T("custom_this"), run: () => showSettings("custom", scope) }];
}
function applyToolbarLayout() {
  for (const surface of ["toolbar", "tableTools"]) toolbar.layout(surface, preference(surface));
  updateToolbar();
}
function setPreference(scope, pref) {
  const all = { ...editorSettings.interfaceLayout };
  if (pref) all[scope] = pref; else delete all[scope];
  editorSettings.interfaceLayout = all; saveEditorSettings(); applyToolbarLayout();
}
function setDocStyles(st, fromUser) {
  docStyles = stylesFrom(st);
  layoutRevision++;
  applyStylesCss(docStyles);
  if (fromUser) send({ type: "styles", gen: docGen, styles: docStyles });
}
function saveEditorSettings() {
  editorSettings = { ...editorSettings, shortcuts: shortcutsSaved(), formulaTyping: formulaTypingOn() };
  send({ type: "editorSettings", settings: editorSettings });
  toolbar.applyTexts();
  updateToolbar();
}
function showSettings(tab, styleKey) {
  closePopups(); closeMenu();
  setNumberSeries(distinctSeries([...manuscriptSeries(), ...savedNumberCommands()]));
  openSettings({
    T, saveShortcuts: saveEditorSettings,
    pasteWidth: () => {
      const width = Number(editorSettings.chemDrawPasteWidth);
      return width >= 5 && width <= 100 ? width : 10;
    },
    setPasteWidth: width => { editorSettings.chemDrawPasteWidth = width; saveEditorSettings(); toast(T("paste_width_saved"), "info"); },
    catalog: layoutCatalog, preference, setPreference,
    styles: () => docStyles, setStyles: (s) => setDocStyles(s, true),
    setDefaultStyles: (s) => { editorSettings = { ...editorSettings, defaultStyles: stylesFrom(s) }; send({ type: "editorSettings", settings: editorSettings }); toast(T("sty_default_saved"), "info"); },
    palette: (anchor, color, pick) => openColorPalette(anchor, color, pick, toolbarHost),
    formulaTyping: () => formulaTypingOn(), setFormulaTyping: (on) => { setFormulaTyping(on); saveEditorSettings(); toast(T(on ? "formula_auto_on" : "formula_auto_off"), "info"); },
    focusEditor: () => { const v = edView(); if (v) v.focus(); },
  }, tab, styleKey);
}
// The style a paragraph has in the editor: the first heading of the document is its title, captions are captions.
const styleClasses = $prose(() => new Plugin({
  props: {
    decorations(state) {
      const doc = state.doc, decos = [];
      const first = doc.firstChild;
      if (first && first.type.name === "heading" && first.attrs.level === 1) decos.push(Decoration.node(0, first.nodeSize, { class: "rw-doc-title" }));
      for (const [i, { c, pos }] of documentCaptions(doc)) {
        const attrs = { class: "rw-caption-par" };
        if (!c.name) attrs["data-caption-hint"] = T("caption_name_hint");
        decos.push(Decoration.node(pos, pos + doc.child(i).nodeSize, attrs));
      }
      return DecorationSet.create(doc, decos);
    },
  },
}));

// Copying to Word or another program (D27, seen 2026-11-16): the hidden lines (a figure's identity, the table of contents,
// page breaks) came along as text ("<!-- rw-object id=… -->"). On the clipboard they are now empty and hidden; pasted back
// here they are read as before (the value is kept in the element's data-value).
const quietCopy = $prose(() => new Plugin({
  props: {
    clipboardSerializer: (() => {
      let ser = null;
      return {
        serializeFragment(fragment, options, target) {
          if (!fragment.firstChild) return ((options && options.document) || document).createDocumentFragment();
          if (!ser) {
            const schema = fragment.firstChild ? fragment.firstChild.type.schema : null;
            const base = DOMSerializer.fromSchema(schema);
            const nodes = Object.assign({}, base.nodes);
            nodes.html = (node) => ["span", { "data-type": "html", "data-value": node.attrs.value }];
            const para = nodes.paragraph;
            nodes.paragraph = (node) => {
              const only = node.childCount === 1 && node.firstChild.type.name === "html" && /^\s*<!--/.test(node.firstChild.attrs.value);
              return only ? ["p", { style: "display:none;mso-hide:all", "data-rw-hidden": "1" }, 0] : para(node);
            };
            ser = new DOMSerializer(nodes, base.marks);
          }
          return ser.serializeFragment(fragment, options, target);
        },
      };
    })(),
  },
}));
// The page orientation: kept with the project for the PDF / Word export; on screen the text uses the width there is
// (narrow margins), landscape only allowing a wider text column on a very wide right side.
function setOrientation(o, fromUser) {
  orientation = o === "landscape" ? "landscape" : "portrait";
  layoutRevision++;
  document.body.classList.toggle("rw-landscape", orientation === "landscape");
  updateToolbar();
  if (fromUser) { send({ type: "pageSetup", gen: docGen, orientation, ...pageSetup }); toast(T(orientation === "landscape" ? "page_landscape" : "page_portrait"), "info"); }
}
// Paper and margins (D26): A4, 2.54 cm unless chosen otherwise; kept by the program in project.json, used by the export.
// pageNumbers: "" (1, 2, 3), "S" (S1, S2, S3) or "none"; header: a line at the top of every page (ESI 0.2)
let pageSetup = { paper: "A4", width: 21, height: 29.7, margins: { top: 2.54, bottom: 2.54, left: 2.54, right: 2.54 }, pageNumbers: "", header: "" };
function setPage(p, fromUser) {
  if (!p) return;
  layoutRevision++;
  const num = (v, d) => (typeof v === "number" && isFinite(v) ? v : d);
  const m = p.margins || {};
  pageSetup = {
    paper: p.paper || pageSetup.paper, width: num(p.width, pageSetup.width), height: num(p.height, pageSetup.height),
    margins: { top: num(m.top, pageSetup.margins.top), bottom: num(m.bottom, pageSetup.margins.bottom), left: num(m.left, pageSetup.margins.left), right: num(m.right, pageSetup.margins.right) },
    pageNumbers: typeof p.pageNumbers === "string" ? (p.pageNumbers === "S" || p.pageNumbers === "none" ? p.pageNumbers : "") : pageSetup.pageNumbers,
    header: typeof p.header === "string" ? p.header.replace(/[\r\n]+/g, " ").slice(0, 200) : pageSetup.header,
  };
  if (p.orientation) { orientation = p.orientation === "landscape" ? "landscape" : "portrait"; document.body.classList.toggle("rw-landscape", orientation === "landscape"); }
  updateToolbar();
  if (fromUser) send({ type: "pageSetup", gen: docGen, orientation, ...pageSetup });
}
toolbar.applyTexts();

// ---------------- editor life cycle ----------------
let crepe = null, lastSent = "", changeTimer = 0, generation = 0, docGen = 0;

function exportView() {
  return crepe && !crepe.readonly ? { gen: docGen, markdown: crepe.getMarkdown(), layoutRevision } : null;
}
function sendExport(format) {
  renumberCaptions(true);
  const model = exportModel(), snapshot = exportView();
  if (model && snapshot) send({ type: "export", format, model, page: { orientation, ...pageSetup }, ...snapshot });
}

function crepeConfig(markdown) {
  const menuItem = (key) => ({ get label() { return T(key); } });
  return {
    root: document.getElementById("editor"),
    defaultValue: markdown,
    features: { [Crepe.Feature.ImageBlock]: false, [Crepe.Feature.AI]: false, [Crepe.Feature.TopBar]: false },
    featureConfigs: {
      [Crepe.Feature.Placeholder]: { text: T("placeholder"), mode: "doc" },
      [Crepe.Feature.BlockEdit]: {
        textGroup: { get label() { return T("text"); }, text: menuItem("text"), h1: menuItem("h1"), h2: menuItem("h2"), h3: menuItem("h3"),
          h4: menuItem("h4"), h5: menuItem("h5"), h6: menuItem("h6"), quote: menuItem("quote"), divider: menuItem("divider") },
        listGroup: { get label() { return T("lists"); }, bulletList: menuItem("bullet"), orderedList: menuItem("ordered"), taskList: menuItem("task") },
        advancedGroup: { get label() { return T("advanced"); }, codeBlock: menuItem("code"), table: menuItem("table"), math: menuItem("math") },
        buildMenu(builder) {
          const item = builder.getGroup("advanced").group.items.find((it) => it.key === "table");
          if (item) item.onRun = () => { callCmd(clearTextInCurrentBlockCommand.key); toolbarHost.insertTable(3, 3); };
        },
      },
      [Crepe.Feature.Toolbar]: {
        get boldLabel() { return T("bold"); }, get italicLabel() { return T("italic"); }, get strikethroughLabel() { return T("strike"); },
        get codeLabel() { return T("icode"); }, get latexLabel() { return T("imath"); }, get linkLabel() { return T("link"); },
        // subscript, superscript and the chemical formula next to bold / italic on the toolbar over a selection
        buildToolbar: (builder) => {
          const v = (ctx) => ctx.get(editorViewCtx);
          builder.addGroup("rw-science", "Science")
            .addItem("rw-sub", { icon: SELECTION_ICONS.sub, label: T("tb_sub"), active: (ctx) => markActive(v(ctx).state, "sub"), onRun: (ctx) => toggleNamedMark(v(ctx), "sub") })
            .addItem("rw-sup", { icon: SELECTION_ICONS.sup, label: T("tb_sup"), active: (ctx) => markActive(v(ctx).state, "sup"), onRun: (ctx) => toggleNamedMark(v(ctx), "sup") })
            .addItem("rw-formula", { icon: SELECTION_ICONS.formula, label: T("tb_formula_short"), active: () => false, onRun: (ctx) => formula(v(ctx), toolbarHost) });
        } },
    },
  };
}

function setLanguage(value) {
  const next = value === "en" ? "en" : "zh";
  if (language.value !== next) layoutRevision++;
  language.value = next;
  document.documentElement.lang = next === "en" ? "en" : "zh-CN";
  document.documentElement.style.setProperty("--rw-placeholder", JSON.stringify(T("placeholder")));
  const hint = document.getElementById("rw-drophint");
  if (hint) hint.textContent = T("drophint");
  if (projectHome) for (const el of projectHome.querySelectorAll("[data-home-text]")) el.textContent = T(el.dataset.homeText);
}

async function load(markdown, opts) {
  archiveWatching=false; lastArchiveLabels="";
  compounds.reset();
  closeFind(false);
  preparedCopies = null; pendingCopy = null; wordDraftLocked = false;
  deferredObjectFiles.length = 0;
  opts = opts || {};
  if (projectHome) projectHome.hidden = true;
  const gen = ++generation;
  docGen = Number(opts.gen) || 0;
  setLanguage(opts.lang || language.value);
  if (opts.docBase) document.getElementById("base").setAttribute("href", opts.docBase);
  meta.clear(); versions.clear(); editingId = ""; figWidths.clear(); figLayout.clear();
  namesEnabled = !!opts.names;
  if (opts.userName) userName = String(opts.userName);
  if (opts.orientation) setOrientation(opts.orientation, false);
  // a project without page numbers / header settings (made before ESI 0.2) gets the defaults, not the last project's
  if (opts.page) setPage(Object.assign({ pageNumbers: "", header: "" }, opts.page), false);
  // D27: the program's settings (shortcuts, formatting formulas while typing) and the project's text styles
  if (opts.editorSettings && typeof opts.editorSettings === "object") {
    editorSettings = opts.editorSettings;
    updateSeriesSettings();
    setShortcuts(editorSettings.shortcuts);
    setFormulaTyping(editorSettings.formulaTyping !== false);
  }
  setDocStyles(opts.readOnly ? null : opts.styles, false);
  toolbar.applyTexts();
  applyToolbarLayout();
  closeMenu(); closePopups(); closeSettings();
  rememberObjects(opts.objects);
  if (crepe) { const old = crepe; crepe = null; try { await old.destroy(); } catch (_) { } }
  widgetsRepaired = false;
  if (gen !== generation) return;
  document.getElementById("editor").innerHTML = "";
  if (projectHome && opts.welcome && opts.readOnly) {
    renderRecentDocuments(opts.recentDocuments || []);
    document.body.classList.add("rw-readonly");
    projectHome.hidden = false;
    lastSent = "";
    send({ type: "loaded", markdown: "", readOnly: true, gen: docGen });
    return;
  }
  const c = new Crepe(crepeConfig(markdown || ""));
  c.editor.use(sciFormat).use(figureView).use(markerView).use(noteReferenceView).use(noteDefinitionView).use(importedNoteNumbers).use(draftGuard).use(pasteRules).use(insertPoint).use(figureGuard).use(captionName).use(captionKeeper)
    .use(groupKeeper).use(markerSkipper).use(widthWatcher).use(partsPlugin).use(toolbarSync)
    .use(tableBorders).use(alignPlugin).use(tocRefresher).use(overlayDrop).use(findPlugin).use(commentsPlugin).use(formulaTyping).use(styleClasses).use(quietCopy);
  c.on((api) => api.markdownUpdated(() => { if (crepe === c) scheduleChanged(); }));
  await c.create();
  if (gen !== generation) { try { await c.destroy(); } catch (_) { } return; }
  crepe = c;
  setNumberSeries(distinctSeries([...manuscriptSeries(), ...savedNumberCommands()]));
  applyToolbarLayout();
  c.setReadonly(!!opts.readOnly);
  document.body.classList.toggle("rw-readonly", !!opts.readOnly);
  updateToolbar();
  lastSent = c.getMarkdown();
  // repaired while opening (a widget sharing a line with text): the program is told that the file differs, and saves it
  const repaired = widgetsRepaired && !opts.readOnly;
  widgetsRepaired = false;
  send({ type: "loaded", markdown: lastSent, readOnly: !!opts.readOnly, gen: docGen, repaired });
  splitWidgets();
  if (repaired) send({ type: "changed", markdown: lastSent, gen: docGen, captions: figureCaptions() });
  syncMarkers();
  renumberCaptions(true);
  for (const [id, m] of meta) if (m && m.nameFixed) refreshPart(id);
  refreshViews();
  updateToolbar();
}

function scheduleChanged() {
  clearTimeout(changeTimer);
  changeTimer = setTimeout(flushChanged, 450);
}
function flushChanged(explicitSave = false) {
  if (explicitSave) renumberCaptions(true);
  clearTimeout(changeTimer);
  if (!crepe || crepe.readonly) return lastSent;
  const md = crepe.getMarkdown();
  if (explicitSave || md !== lastSent) {
    lastSent = md;
    send({ type: "changed", markdown: md, gen: docGen, captions: figureCaptions(), explicitSave });
    publishArchiveLabels();
  }
  return md;
}

function insertFigure(markdown, objects) {
  if (!crepe) return;
  rememberObjects(objects);
  crepe.editor.action((ctx) => {
    const view = ctx.get(editorViewCtx);
    const doc = ctx.get(parserCtx)(markdown);
    if (!doc) return;
    const state = view.state;
    let pos = insertKey.getState(state);
    if (pos == null) pos = state.doc.content.size;   // nothing chosen yet: at the end
    const at = blockBoundary(state.doc, pos);
    const tr = state.tr.replaceWith(at.from, at.to, doc.content);
    const end = Math.min(at.from + doc.content.size, tr.doc.content.size);
    tr.setMeta(insertKey, end);
    try { tr.setSelection(TextSelection.near(tr.doc.resolve(end), -1)); } catch (_) { }
    view.dispatch(tr.scrollIntoView());
    // put the browser's own selection there too, so the cursor is after the new figure when the focus comes back
    try { if (!crepe.readonly) view.focus(); } catch (_) { }
    // and show the new figure (the editor only scrolls by itself when it has the focus)
    const m = /"rw:([0-9a-fA-F-]+)"/.exec(markdown);
    adoptLabels((objects || []).map((o) => o && o.id).filter(Boolean));
    renumberCaptions(true);
    if (m) setTimeout(() => {
      const el = view.dom.querySelector('.rw-figure[data-rw-id="' + m[1] + '"]');
      if (el) el.scrollIntoView({ block: "center" });
    }, 50);
  });
  scheduleChanged();
}

async function convertWebp(m) {
  const reply = { type: "webpConverted", requestId: m.requestId };
  let picture;
  try {
    const bytes = Uint8Array.from(atob(m.data), (character) => character.charCodeAt(0));
    picture = await createImageBitmap(new Blob([bytes], { type: "image/webp" }));
    const canvas = document.createElement("canvas");
    canvas.width = picture.width;
    canvas.height = picture.height;
    canvas.getContext("2d").drawImage(picture, 0, 0);
    const png = canvas.toDataURL("image/png");
    if (!png.startsWith("data:image/png;base64,")) throw new Error("The WebP image is too large to convert.");
    send({ ...reply, ok: true, data: png.slice(png.indexOf(",") + 1) });
  } catch (error) {
    send({ ...reply, ok: false, error: String(error?.message || error) });
  } finally { picture?.close(); }
}

function handle(m) {
  if (!m || typeof m !== "object") return;
  switch (m.type) {
    case "archiveReply": compounds.reply(m); break;
    case "archiveDropped": if (m.gen === docGen) compounds.dropped(m); break;
    case "watchArchive": if(m.gen===docGen){archiveWatching=true;publishArchiveLabels(true);} break;
    case "focusManuscript": edView()?.focus(); break;
    case "saveManuscript": flushChanged(true); break;
    case "openArchive": if (edView()) {if(host)send({type:"archiveNavigate",gen:docGen});else compounds.open();} break;
    case "insertArchiveFigure":
      if (m.gen === docGen && edView() && !figureGroups(edView().state.doc).some(g => g.id === m.objects?.[0]?.id)) insertFigure(m.markdown, m.objects);
      break;
    case "load": load(m.markdown || "", m); break;
    case "insertFigure": insertFigure(m.markdown || "", m.objects); break;
    case "preview":
      layoutRevision++;
      if (m.src && m.v) versions.set(norm(m.src), String(m.v));
      if (m.id) { const old = meta.get(m.id) || { id: m.id }; meta.set(m.id, { ...old, src: m.src || old.src, v: m.v || old.v, pages: m.pages != null ? m.pages : old.pages, kind: m.kind || old.kind }); }
      refreshViews((v) => v.id === m.id || norm(v.src) === norm(m.src) || overlaysOf(v.id).includes(m.id));
      break;
    case "objectState":
      if (m.state === "editing") { editingId = m.id; finishAsked = ""; } else if (editingId === m.id) editingId = "";
      refreshViews();
      break;
    case "lang": {
      setLanguage(m.lang);
      closeFind(false); closeMenu(); closePopups(); closeSettings();
      toolbar.applyTexts(); applyToolbarLayout(); refreshViews();
      renderTocs();
      const view = editorView();
      if (view) {
        for (const marker of view.dom.querySelectorAll(".rw-pagebreak")) marker.textContent = T("pagebreak");
        refreshNoteLabels(view);
      }
      break;
    }
    case "page": setOrientation(m.orientation, false); break;
    case "openPageSetup": toolbar.openPageSetup(); break;
    case "openSettings": showSettings(m.tab || ""); break;
    case "requestExport": if (m.gen == null || m.gen === docGen) sendExport(m.format || "docx"); break;
    case "requestWordCopy": {
      const snapshot = m.gen === docGen && !pendingCopy ? exportView() : null;
      send({ type: "wordCopyView", requestId: m.requestId, ...snapshot, model: snapshot ? exportModel(false) : null });
      break;
    }
    case "convertWebp": convertWebp(m); break;
    case "importWord":
      if (m.gen == null || m.gen === docGen || m.requestId) {
        if (!m.requestId) rememberObjects(m.objects);
        importWord(m);
      }
      break;
    case "completeWordImport":
      try { completeWordImport(m.requestId, m.commit === true); }
      finally { applyDeferredObjectFiles(); }
      break;
    case "duplicatesDone": finishFigureCopy(m); break;
    case "flush": renumberCaptions(true); flushChanged(); break;
    case "toast": toast(m.text || "", m.kind || ""); break;
    case "objectFile": deferredObjectFiles.push(m); applyDeferredObjectFiles(); break;
    case "insertText": { const v = editorView(); if (v && m.text && crepe && !crepe.readonly) { v.focus(); v.pasteText(String(m.text)); } break; }
  }
}

if (host) host.addEventListener("message", (ev) => { let m = ev.data; if (typeof m === "string") { try { m = JSON.parse(m); } catch (_) { } } handle(m); });
window.addEventListener("error", (e) => send({ type: "log", text: "page error: " + (e.message || e) }));
window.addEventListener("unhandledrejection", (e) => send({ type: "log", text: "page promise error: " + (e.reason && e.reason.message || e.reason) }));

// Used by the desktop program (ExecuteScriptAsync) and by the test harness.
window.rw = { load, handle, flush: () => { renumberCaptions(true); return flushChanged(); }, exportView, wordImportReady, getMarkdown: () => (crepe ? crepe.getMarkdown() : ""), outbox, T };
// Test hooks (used by the automated page test; harmless in normal use).
window.rw.test = {
  view: () => (crepe ? crepe.editor.ctx.get(editorViewCtx) : null),
  figureSlice(index) {
    const view = this.view(); let pos = -1, i = 0;
    view.state.doc.descendants((n, p) => { if (pos < 0 && n.type.name === "image") { if (i === index) pos = p; i++; } });
    return pos < 0 ? null : { pos, html: view.serializeForClipboard(NodeSelection.create(view.state.doc, pos).content()).dom.innerHTML };
  },
  pasteAtEnd(html) { const view = this.view(); view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc))); view.pasteHTML(html); },
  deleteAt(pos) { const view = this.view(); view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)).deleteSelection()); },
  placeCursorAt, toast, figureCaptions, renumberCaptions, figureMenu, captionMenu,
  groups() { const v = this.view(); return figureGroups(v.state.doc).map((g) => ({ id: g.id, img: g.img, marker: g.marker, cap: g.cap, side: g.side, label: g.c ? g.c.label : "", name: g.c ? g.c.name : "" })); },
  parse(md) { const v = this.view(); const d = this.parserDoc(md); return d ? Array.from({ length: d.childCount }, (_, i) => { const c = parseCaption(d.child(i)); return c ? { label: c.label, caption: c.caption, name: c.name, key: c.key, special: c.special } : null; }) : null; },
  parserDoc(md) { let d = null; crepe.editor.action((ctx) => { d = ctx.get(parserCtx)(md); }); return d; },
  // the same transaction as dragging the figure with this id (whole node) to the start of top-level block "toIndex"
  dragFigure(id, toIndex) {
    const view = this.view(), doc = view.state.doc, i = imageIndexOf(doc, id), pos = imagePosIn(doc, i, id);
    const tr = view.state.tr.setSelection(NodeSelection.create(doc, pos));
    const slice = tr.selection.content();
    tr.deleteSelection();
    const target = tr.mapping.map(topPos(doc, toIndex));
    tr.replaceRange(target, target, new Slice(Fragment.from(view.state.schema.nodes.paragraph.create(null, slice.content)), 0, 0));
    view.dispatch(tr.setMeta("uiEvent", "drop"));
  },
  selectText(from, to) { const view = this.view(); view.focus(); view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to))); },
  selectFigure(id) { const view = this.view(), doc = view.state.doc, i = imageIndexOf(doc, id); view.dispatch(view.state.tr.setSelection(NodeSelection.create(doc, imagePosIn(doc, i, id)))); view.focus(); },
  selectStart() { const view = this.view(); view.dispatch(view.state.tr.setSelection(TextSelection.atStart(view.state.doc))); },
  caretBeforeFigure(id) { const view = this.view(), doc = view.state.doc; view.focus(); view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, topPos(doc, imageIndexOf(doc, id)) + 1))); },
  insertPoint() { const view = this.view(); return insertKey.getState(view.state); },
  typeAtEnd(text) { const view = this.view(); const tr = view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)); view.dispatch(tr.insertText(text)); },
  // D24
  formulaMarks, applyFormula() { return applyFormula(this.view()); }, toggleMark(name) { return toggleNamedMark(this.view(), name); },
  insertSymbol(item) { insertSymbol(this.view(), item); }, clearFormatting() { clearFormatting(this.view()); },
  findbar: findTest, page: () => ({ orientation, ...pageSetup }), openPageSetup: () => toolbar.openPageSetup(), omml: texToOmml,
  insertFootnote: (endnote) => insertFootnote(window.rw.test.view(), endnote),
  comments: commentTest, wordImport: importTest,
  // D27
  formulaAnalysis, color: (c) => applyColor(window.rw.test.view(), c), colorAt: () => colorAt(window.rw.test.view().state),
  styles: () => docStyles, setStyles: (st) => setDocStyles(st, true), settings: (tab, key) => showSettings(tab, key), closeSettings,
  settingsOpen, shortcut: (id) => shortcutOf(id), keymap: () => Object.fromEntries(keymap()), formulaTyping: (on) => { if (on != null) setFormulaTyping(on); return formulaTypingOn(); },
  editorSettings: () => editorSettings,
  copyHtml: () => { const v = window.rw.test.view(), ser = v.someProp("clipboardSerializer"), d = document.createElement("div"); d.appendChild(ser.serializeFragment(v.state.selection.content().content, { document })); return d.innerHTML; },
  setWidth, widths: () => Object.fromEntries(figWidths), showName, renameTo, nameMode, textMenu, makeCaption, setOrientation, orientation: () => orientation,
  parts() { const v = this.view(), ps = partKey.getState(v.state); return Array.from(ps || []).map(([id, p]) => ({ id, from: p.from, to: p.to, text: partText(v.state.doc, p) })); },
  find(text) { const v = this.view(); let at = -1; v.state.doc.descendants((n, p) => { if (at < 0 && n.isText && n.text.indexOf(text) >= 0) at = p + n.text.indexOf(text); }); return at; },
  call: (name, payload) => toolbarHost.call(toolbarCommands[name], payload),
  // D25
  layout: () => Object.fromEntries(figLayout), setLayout, setAlign, attachOverlay, detachOverlay, attachToNeighbour, overlaysOf,
  tableCmd: (cmd, arg) => { const v = window.rw.test.view(); return tableCommand(v, cmd, arg); }, tableInfo: () => { const i = tableInfo(window.rw.test.view().state); return i ? { R: i.R, C: i.C, rect: { top: i.rect.top, bottom: i.rect.bottom, left: i.rect.left, right: i.rect.right }, spec: i.spec } : null; },
  insertTable: (r, c) => insertTable(window.rw.test.view(), r, c), align: (a) => setParagraphAlign(window.rw.test.view(), a), currentAlign: () => currentAlign(window.rw.test.view().state),
  insert: (k) => toolbarHost.insert(k), exportModel, groupsFull() { const v = this.view(); return figureGroups(v.state.doc).map((g) => ({ id: g.id, start: g.start, end: g.end, img: g.img, cap: g.cap, overlays: g.overlays || [] })); },
};
send({ type: "ready" });
