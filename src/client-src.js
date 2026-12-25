/**
 * dsh-pin 客户端主体（源文件）。
 *
 * 构建脚本会把 lib/pin-core.mjs 内联到 /*__PIN_CORE__*\/ 占位处，再包进
 * window.__ModuleLoader__.load({ id: "dsh-pin", factory }) 生成 lib/client.js。
 *
 * 两件事：
 * 1) Workspaces 置顶：在侧边栏工作区行的悬停操作区注入 📌 按钮，
 *    点用宿主现成的 workspaces.insertBefore 把工作区挪到列表最上面；
 *    取消时按记录的前后锚点精确插回原位。
 * 2) 插件面板置顶：在侧边栏 sidebar.panellist 行右侧注入 📌 按钮，
 *    置顶后把该行移到面板列表顶部；顺序 + 置顶集合存 localStorage。
 */

/*__PIN_CORE__*/

// ── 常量 ──────────────────────────────────────────────────────────────

const NS = "dsh-pin";
const STORAGE_WORKSPACES = "dsh-pin.workspaces.v1";
const STORAGE_PANELS = "dsh-pin.panels.v1";
const STORAGE_PANEL_ORDER = "dsh-pin.panel-order.v1";
const STORAGE_PANEL_SECTION = "dsh-pin.panel-section.v1";
const STORAGE_PANEL_SECTION_HEIGHT = "dsh-pin.panel-section-height.v1";
const STORAGE_LAYOUT = "dsh-pin.sidebar-layout.v1";
/** 并排时插件列的固定宽度（像素）；与 pin-core 的 pluginColumnWidth 保持一致。 */
const PLUGIN_COLUMN_ICONS = 44;
const PLUGIN_COLUMN_LABELS = 160;
/** 拖拽出的高度边界（像素）。上限按侧栏可用高度动态收缩。 */
const PANEL_SECTION_MIN_HEIGHT = 120;
const PANEL_SECTION_MAX_RATIO = 0.72;
const STYLE_ID = "dsh-pin-style";
const PIN_BUTTON_SIZE = 20;
const PANEL_BUTTON_OFFSET = 6;
const OBSERVE_DEBOUNCE_MS = 120;
/** 自愈移动失败后的冷却时间：避免宿主持续拒绝时反复打 RPC。 */
const PIN_RESTORE_COOLDOWN_MS = 5000;

const SELECTOR = {
  panelList: '[class*="panelList"]',
  panelRow: 'button[class*="panelRow"]',
  workspaceRow: '[data-row-key^="workspace:"]',
  sidebarToggle: 'button[class*="toggle"][aria-label*="sidebar" i]',
  rowActions: '[class*="rowActions"]',
  pinButton: "[data-dsh-pin]",
};

const ATTR = {
  pin: "data-dsh-pin",
  workspaceId: "data-pin-workspace-id",
  panelId: "data-pin-panel-id",
  pinnedWorkspace: "data-dsh-pinned-workspace",
  pinnedPanel: "data-dsh-pinned-panel",
  marker: "data-dsh-pin-marker",
  markerKind: "data-pin-marker-kind",
  toast: "data-dsh-pin-toast",
  panelList: "data-dsh-pin-list",
  panelButtonVisible: "data-dsh-pin-visible",
  panelSection: "data-dsh-pin-panel-section",
  panelSectionHeader: "data-dsh-pin-panel-section-header",
  panelSectionOrigin: "data-dsh-pin-panel-section-origin",
  panelSectionMoved: "data-dsh-pin-panel-section-moved",
  panelSectionRail: "data-dsh-pin-panel-section-rail",
  panelSectionResizer: "data-dsh-pin-panel-section-resizer",
  panelDrop: "data-dsh-pin-drop",
  panelDragSource: "data-dsh-pin-drag-source",
  panelSorting: "data-dsh-pin-sorting",
  panelGhost: "data-dsh-pin-ghost",
  panelLanded: "data-dsh-pin-landed",
  workspaceSettling: "data-dsh-pin-ws-settling",
  layout: "data-dsh-pin-panel-layout",
  tip: "data-dsh-pin-tip",
  pluginCol: "--dsh-pin-plugin-col",
};

/*
 * 图钉图形直接取自 DSH 原生图标集（@deepseek-ai/dsh-client-ui-primitives 的
 * IconPinOutlineRegular / IconPinFillRegular，16×16，regular 线宽 1）：
 * 未置顶=空心针头，置顶=同一针头填实。这样插件注入的图钉和系统会话行的
 * 「置顶会话」按钮看起来是同一个图标，而不是自绘的直立图钉。
 */
const PIN_ICON = {
  viewBox: "0 0 16 16",
  strokeWidth: "1",
  head: "M9.96976 1.70572L13.1554 3.93629L10.9019 8.12317L11.5158 11.605L10.7192 12.7427L2.52767 7.00693L3.3243 5.86922L6.80612 5.25528L9.96976 1.70572Z",
  tail: "M6.05285 9.47511C6.27284 9.16094 6.70586 9.08458 7.02003 9.30457C7.3342 9.52455 7.41055 9.95757 7.19057 10.2717L3.98587 14.4708L3.21223 13.9291L6.05285 9.47511Z",
};

// ── 文案 ──────────────────────────────────────────────────────────────

const DICTIONARIES = {
  zh: {
    "action.pinWorkspace": "置顶工作区",
    "action.unpinWorkspace": "取消置顶工作区",
    "action.pinPanel": "置顶插件",
    "action.unpinPanel": "取消置顶插件",
    "section.plugins": "插件",
    "section.expandPlugins": "展开插件列表",
    "section.collapsePlugins": "收起插件列表",
    "section.resize": "调整插件区高度",
    "marker.pinned": "已置顶",
    "toast.pinnedWorkspace": "已置顶工作区「{title}」",
    "toast.unpinnedWorkspace": "已取消置顶「{title}」",
    "toast.pinnedPanel": "已置顶插件「{title}」",
    "toast.unpinnedPanel": "已取消置顶「{title}」",
    "toast.failed": "置顶失败：{message}",
    "toast.missing": "找不到要置顶的对象",
    "toast.movedUp": "已上移「{title}」",
    "toast.movedDown": "已下移「{title}」",
    "settings.nav": "侧栏布局",
    "settings.title": "侧栏布局",
    "settings.intro": "插件区在侧栏里的摆法。改完立即生效，只记在这台浏览器。",
    "settings.groupTitle": "插件区排列",
    "settings.groupDesc": "插件列表留在工作区上方，或者单独成列、工作区放到它右边。",
    "settings.optionStacked": "上下堆叠",
    "settings.optionStackedDesc": "插件在上，工作区在下。",
    "settings.optionIcons": "并排 · 图标",
    "settings.optionIconsDesc": "插件收成图标列，悬停出名字。",
    "settings.optionLabels": "并排 · 文字",
    "settings.optionLabelsDesc": "插件列带名称，需要把侧栏拖宽。",
    "settings.hint": "「并排 · 文字」占 160px：侧栏拖到 400px 以上再用，否则工作区标题会被压短。",
  },
  en: {
    "action.pinWorkspace": "Pin workspace",
    "action.unpinWorkspace": "Unpin workspace",
    "action.pinPanel": "Pin plugin",
    "action.unpinPanel": "Unpin plugin",
    "section.plugins": "Plugins",
    "section.expandPlugins": "Expand plugin list",
    "section.collapsePlugins": "Collapse plugin list",
    "section.resize": "Resize plugin section",
    "marker.pinned": "Pinned",
    "toast.pinnedWorkspace": "Pinned workspace \u201c{title}\u201d",
    "toast.unpinnedWorkspace": "Unpinned \u201c{title}\u201d",
    "toast.pinnedPanel": "Pinned plugin \u201c{title}\u201d",
    "toast.unpinnedPanel": "Unpinned \u201c{title}\u201d",
    "toast.failed": "Pin failed: {message}",
    "toast.missing": "The pin target is gone",
    "toast.movedUp": "Moved \u201c{title}\u201d up",
    "toast.movedDown": "Moved \u201c{title}\u201d down",
    "settings.nav": "Sidebar layout",
    "settings.title": "Sidebar layout",
    "settings.intro": "Where the plugin list sits. Changes apply at once and stay in this browser.",
    "settings.groupTitle": "Plugin list arrangement",
    "settings.groupDesc": "Keep the plugin list above the workspaces, or give it its own column to their left.",
    "settings.optionStacked": "Stacked",
    "settings.optionStackedDesc": "Plugins on top, workspaces below.",
    "settings.optionIcons": "Side by side · icons",
    "settings.optionIconsDesc": "A narrow icon column; names on hover.",
    "settings.optionLabels": "Side by side · labels",
    "settings.optionLabelsDesc": "An icon column with names; needs a wider sidebar.",
    "settings.hint": "\u201cSide by side \u00b7 labels\u201d takes 160px: use it once the sidebar is 400px or wider, otherwise the workspace titles get squeezed.",
  },
};

// ── 小工具 ────────────────────────────────────────────────────────────

function format(template, vars) {
  return String(template).replace(/\{(\w+)\}/g, (match, key) =>
    vars && Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : match,
  );
}

function readStorage(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* 隐私模式/配额满：本次会话仍可用，只是不持久化 */
  }
}

function sameArray(a, b) {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

function createPinIcon(size) {
  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("viewBox", PIN_ICON.viewBox);
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", PIN_ICON.strokeWidth);
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");

  // 针头：默认只描边（等同 IconPinOutlineRegular），置顶时由 CSS 填实（IconPinFillRegular）。
  const head = document.createElementNS(svgNS, "path");
  head.setAttribute("class", "dsh-pin-head");
  head.setAttribute("d", PIN_ICON.head);
  head.setAttribute("stroke", "currentColor");
  head.setAttribute("stroke-linejoin", "round");
  svg.appendChild(head);

  // 针尾：原生图标里始终是实心填充。
  const tail = document.createElementNS(svgNS, "path");
  tail.setAttribute("class", "dsh-pin-tail");
  tail.setAttribute("d", PIN_ICON.tail);
  tail.setAttribute("fill", "currentColor");
  svg.appendChild(tail);

  return svg;
}

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
.dsh-pin-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  margin: 0;
  flex: none;
  border: none;
  border-radius: var(--dsw-radius-xs, 6px);
  background: transparent;
  color: var(--dsw-alias-label-tertiary, #8b8f96);
  cursor: pointer;
  opacity: 1;
  transition: background-color 120ms ease, color 120ms ease, opacity 120ms ease;
}
.dsh-pin-button:hover {
  background: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.16));
  color: var(--dsw-alias-label-primary, #1d1d1f);
  opacity: 1;
}
.dsh-pin-button:focus-visible {
  outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4d6bfe));
  outline-offset: -2px;
  opacity: 1;
}
.dsh-pin-button[data-pinned="true"] {
  color: var(--dsw-alias-state-business-primary, #4d6bfe);
  opacity: 1;
}
.dsh-pin-button[data-pinned="true"] .dsh-pin-head {
  fill: currentColor;
}
.dsh-pin-button:disabled {
  cursor: default;
  opacity: 0.45;
}
/* 工作区行内的置顶按钮：给它与相邻原生按钮一致的 24px 热区与 -4px 负边距，层级置顶 */
.dsh-pin-button[data-dsh-pin="workspace"] {
  width: 24px;
  height: 24px;
  margin: -4px;
  position: relative;
  z-index: 2;
}
.dsh-pin-button[data-dsh-pin="panel"] {
  position: absolute;
  z-index: 3;
  right: ${PANEL_BUTTON_OFFSET}px;
  width: ${PIN_BUTTON_SIZE}px;
  height: ${PIN_BUTTON_SIZE}px;
  opacity: 0;
  pointer-events: none;
  background: color-mix(in srgb, var(--dsw-specific-sidebar-fill, #f4f4f5) 78%, transparent);
  -webkit-backdrop-filter: blur(4px);
  backdrop-filter: blur(4px);
}
/* 置顶状态的面板：常驻显示置顶按钮，用户一眼看出哪些面板已置顶 */
.dsh-pin-button[data-dsh-pin="panel"][data-pinned="true"] {
  opacity: 0.85;
  pointer-events: auto;
}
.dsh-pin-button[data-dsh-pin="panel"][data-pinned="true"]:hover {
  opacity: 1;
}
/* 悬停未置顶面板行时浮现图钉 */
.dsh-pin-button[data-dsh-pin="panel"][data-dsh-pin-visible="true"],
.dsh-pin-button[data-dsh-pin="panel"]:focus-visible {
  opacity: 1;
  pointer-events: auto;
}
/*
 * 新版 DSH 侧栏自带面板 pin/unpin 图钉（button[class*="panelUnpin"]，灰色实心，
 * 颜色 --dsw-alias-label-caption，只在行 hover/focus 时浮现）。面板图钉由 dsh-pin
 * 接管，这里把它隐藏：否则同一行右侧会同时出现两个图钉，且原生灰色和 dsh-pin 的
 * 置顶蓝色不一致——用户会看到「已置顶的图钉是灰的」。
 */
nav[class*="panelList"] button[class*="panelUnpin"] {
  display: none !important;
}
/*
 * 拖动排序：源行变淡，目标位置画 2px 插入线。插入线用属性选择器挂在列表的
 * 直接子元素上（新版是 div.panelEntry，旧版是行本身），不改布局、不挤动其它行。
 */
[${ATTR.panelDragSource}] {
  opacity: 0.45;
}
/*
 * Dock 式让位：拖动期间所有面板行只做 translateY，由 CSS 统一过渡；源行变成虚线空槽。
 * 行内内容用 visibility 隐藏而不是 display:none，保证槽位高度不变。
 */
[${ATTR.panelSorting}] > [data-dsh-pin-draggable] {
  transition: transform 260ms cubic-bezier(0.22, 1.18, 0.36, 1);
  will-change: transform;
}
[${ATTR.panelGhost}] {
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 9%, transparent);
  outline: 1px dashed color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 45%, transparent);
  outline-offset: -1px;
  border-radius: var(--dsw-radius-md, 10px);
  /* 源行被 transform 到目标槽位后，如果它还能命中，指针落在槽里时浏览器
     认为拖到了拖拽源自身，不再发 dragover/drop。让空槽对指针透明。 */
  pointer-events: none;
}
[${ATTR.panelGhost}] > * {
  visibility: hidden !important;
}
[${ATTR.panelLanded}] button[class*="panelRow"] {
  animation: dsh-pin-land 180ms cubic-bezier(0.22, 1.18, 0.36, 1);
}
@keyframes dsh-pin-land {
  0% { transform: scale(1); }
  45% { transform: scale(1.02); }
  100% { transform: scale(1); }
}
[${ATTR.workspaceSettling}] {
  transition: transform 260ms cubic-bezier(0.22, 1.18, 0.36, 1);
  will-change: transform;
}
[${ATTR.panelList}] > [${ATTR.panelDrop}] {
  position: relative;
}
[${ATTR.panelList}] > [${ATTR.panelDrop}="before"]::before,
[${ATTR.panelList}] > [${ATTR.panelDrop}="after"]::after {
  content: "";
  position: absolute;
  left: 8px;
  right: 8px;
  height: 2px;
  border-radius: 1px;
  background: var(--dsw-alias-state-business-primary, #4d6bfe);
  z-index: 4;
  pointer-events: none;
}
[${ATTR.panelList}] > [${ATTR.panelDrop}="before"]::before {
  top: -2px;
}
[${ATTR.panelList}] > [${ATTR.panelDrop}="after"]::after {
  bottom: -2px;
}
.dsh-pin-panel-section-header {
  display: flex;
  align-items: center;
  width: 100%;
  min-height: 30px;
  padding: 3px 8px 3px 10px;
  margin: 0;
  flex: none;
  border: 0;
  border-radius: var(--dsw-radius-sm, 8px);
  background: transparent;
  color: var(--dsw-alias-label-secondary, #5f6368);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  line-height: 20px;
  text-align: left;
  cursor: pointer;
}
.dsh-pin-panel-section-header:hover {
  background: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.12));
  color: var(--dsw-alias-label-primary, #1d1d1f);
}
.dsh-pin-panel-section-header[hidden] {
  display: none !important;
}
.dsh-pin-panel-section-header:focus-visible {
  outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4d6bfe));
  outline-offset: -2px;
}
.dsh-pin-panel-section-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-pin-panel-section-count {
  margin-left: 6px;
  color: var(--dsw-alias-label-caption, #8b8f96);
  font-variant-numeric: tabular-nums;
  font-weight: 500;
}
.dsh-pin-panel-section-chevron {
  width: 14px;
  height: 14px;
  margin-left: auto;
  flex: none;
  transition: transform 120ms ease;
}
.dsh-pin-panel-section-header[aria-expanded="false"] .dsh-pin-panel-section-chevron {
  transform: rotate(-90deg);
}
/*
 * 插件区外壳：把标题、列表、拖拽条包成一个普通块。
 *
 * 为什么需要外壳：DSH 0.2.2-rc.5 的侧栏滚动区是 CSS grid
 * （grid-template-columns: 4px minmax(0,1fr) …；grid-template-rows: 8px max-content 2px max-content），
 * 面板列表和下方工作区各自写死了 grid-area（2/2、4/2）。标题和拖拽条作为新增的 grid
 * 子元素没有 grid-area，会被自动塞进第一列那条 4px 宽的滚动条槽：标题被挤成「13 ⌄」、
 * 压在第一行面板上，拖拽条宽度归零。外壳作为单个 grid 子元素占住列表原来的格子，
 * 标题/列表/拖拽条在外壳内部按普通 flex 排列。格子坐标由 JS 从列表原样复刻。
 */
.dsh-pin-panel-section {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  flex: none;
  grid-column: 2;
  grid-row: 2;
}
nav[${ATTR.panelSectionMoved}] {
  max-height: min(36vh, 360px);
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  flex: 0 1 auto;
  scrollbar-gutter: stable;
}
nav[${ATTR.panelSectionMoved}][hidden] {
  display: none !important;
}
/* rail 里不给插件列表预留滚动条槽：宿主栏宽只有 56px，stable 的槽会再吃掉
 * 几个像素，把面板行压得比原生「More」行窄。 */
nav[${ATTR.panelSectionMoved}][${ATTR.panelSectionRail}] {
  scrollbar-gutter: auto;
}
[${ATTR.panelSectionOrigin}] {
  display: none !important;
}
.dsh-pin-panel-section-resizer {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 9px;
  margin: 1px 4px;
  flex: none;
  cursor: ns-resize;
  touch-action: none;
  border-radius: 5px;
  background: transparent;
}
.dsh-pin-panel-section-resizer::before {
  content: "";
  width: 30px;
  height: 2px;
  border-radius: 2px;
  background: var(--dsw-alias-border-secondary, rgba(128, 128, 128, 0.35));
  transition: background-color 120ms ease;
}
.dsh-pin-panel-section-resizer:hover::before,
.dsh-pin-panel-section-resizer:focus-visible::before {
  background: var(--dsw-alias-state-business-primary, #4d6bfe);
}
.dsh-pin-panel-section-resizer:focus-visible {
  outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4d6bfe));
  outline-offset: -2px;
}
.dsh-pin-panel-section-resizer[hidden] {
  display: none !important;
}
body.dsh-pin-resizing {
  cursor: ns-resize !important;
  user-select: none !important;
}
/* 键盘模态：工作区行没有 :focus-within 规则，注入的 📌 也需要能聚焦。 */
[data-row-key^="workspace:"]:focus-within [class*="rowActions"] {
  display: inline-flex;
}
/*
 * 已置顶工作区的常驻图钉（只读指示器）。
 *
 * 位置关键：它与 hover 时浮现的置顶按钮都贴在整行的最右端，所以鼠标移上去时
 * 图标几乎不动 —— 用户想点这个图钉，落点正好落在随后出现的可点击按钮上。
 * （早期版本把图钉放在 rowActions 之前，hover 后 rowActions 撑开会把图钉
 * 往左推 ~50px，鼠标下的元素瞬间换掉，看起来就是“按钮消失/点不到”。）
 */
.dsh-pin-marker {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 20px;
  height: 20px;
  margin: 0 2px 0 0;
  color: var(--dsw-alias-state-business-primary, #4d6bfe);
  pointer-events: none;
}
.dsh-pin-marker .dsh-pin-head {
  fill: currentColor;
}
/* hover / 菜单打开 / 键盘聚焦时让位给操作区里的真按钮，避免同时出现两个图钉 */
[data-row-key^="workspace:"]:hover .dsh-pin-marker,
[data-row-key^="workspace:"].JoiKIa_menuOpen .dsh-pin-marker,
[data-row-key^="workspace:"]:focus-within .dsh-pin-marker {
  display: none;
}
${SELECTOR.rowActions ? "" : ""}
/* ── 并排布局：插件区单独一列，工作区在右 ──────────────────────────
 * 只改宿主滚动区的网格轨道与两个直接子元素的位置：
 * 第 1 列 4px 是滚动条槽，第 2 列给插件区，第 3 列 9px 是分隔留白，
 * 第 4 列工作区，最后一列沿用宿主的 6px 内缩。宿主自己的滚动容器、
 * 行结构与滚轮接力都不动，切回堆叠时删掉属性和变量即可复原。 */
/*
 * 选择器故意提高一级优先级：DSH 0.3 起，宿主侧栏模块的 CSS 可能在插件样式之后
 * 注入，宿主 scrollArea 类的 grid-template-columns 与原来的属性选择器同权重，
 * 会盖掉这里的五列轨道。轨道被盖后插件区仍按 grid-column: 2 放置，浏览器补出
 * 隐式列，44px 图标列会被压到不到 2px，图标只剩一条竖线。带上 scrollport 和
 * :root 后权重始终高于宿主的类选择器，与注入顺序无关。
 */
:root [data-sidebar-scrollport][data-dsh-pin-panel-layout="columns-icons"],
:root [data-sidebar-scrollport][data-dsh-pin-panel-layout="columns-labels"] {
  grid-template-columns: 4px var(--dsh-pin-plugin-col, 44px) 9px minmax(0, 1fr) calc(var(--dsh-sidebar-inline-padding, 8px) - 2px);
  /*
   * 分割线画在滚动区自己的背景上，而不是插件外壳的 border-right：外壳高度只到
   * 插件列表末尾，工作区再长线也停在那里。背景随滚动区铺满可视高度，从第 2 行
   * （8px 留白之后）一直到底部；x = 4px 轨道 + 插件列宽 - 1px，正好落在原边框位置。
   */
  background-image: linear-gradient(
    to right,
    transparent 0,
    transparent calc(4px + var(--dsh-pin-plugin-col, 44px) - 1px),
    var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.16)) calc(4px + var(--dsh-pin-plugin-col, 44px) - 1px),
    var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.16)) calc(4px + var(--dsh-pin-plugin-col, 44px)),
    transparent calc(4px + var(--dsh-pin-plugin-col, 44px))
  );
  background-repeat: no-repeat;
  background-position: 0 8px;
  background-size: 100% calc(100% - 8px);
}
[data-dsh-pin-panel-layout="columns-icons"] > [data-dsh-pin-panel-section],
[data-dsh-pin-panel-layout="columns-labels"] > [data-dsh-pin-panel-section] {
  grid-column: 2;
  grid-row: 2;
  min-width: 0;
}
[data-dsh-pin-panel-layout="columns-icons"] > [class*="regionArea"],
[data-dsh-pin-panel-layout="columns-labels"] > [class*="regionArea"] {
  grid-column: 4;
  grid-row: 2 / span 3;
  min-width: 0;
}
[data-dsh-pin-panel-layout="columns-icons"] .dsh-pin-panel-section-resizer,
[data-dsh-pin-panel-layout="columns-labels"] .dsh-pin-panel-section-resizer {
  display: none !important;
}
/* 并排时纵向空间不再紧张：列表按内容排，不限高也不自己滚。 */
[data-dsh-pin-panel-layout="columns-icons"] nav[data-dsh-pin-panel-section-moved],
[data-dsh-pin-panel-layout="columns-labels"] nav[data-dsh-pin-panel-section-moved] {
  max-height: none;
  overflow-y: visible;
}
/* 窄图标列：标题只剩折叠箭头，面板行只留图标 */
[data-dsh-pin-panel-layout="columns-icons"] .dsh-pin-panel-section-header {
  justify-content: center;
  padding-inline: 0;
}
[data-dsh-pin-panel-layout="columns-icons"] .dsh-pin-panel-section-header .dsh-pin-panel-section-chevron {
  margin-left: 0;
}
[data-dsh-pin-panel-layout="columns-icons"] .dsh-pin-panel-section-title,
[data-dsh-pin-panel-layout="columns-icons"] .dsh-pin-panel-section-count {
  display: none;
}
[data-dsh-pin-panel-layout="columns-icons"] nav[data-dsh-pin-panel-section-moved] button[class*="panelRow"],
[data-dsh-pin-panel-layout="columns-labels"] nav[data-dsh-pin-panel-section-moved] button[class*="panelRow"] {
  padding-right: 26px;
}
[data-dsh-pin-panel-layout="columns-icons"] nav[data-dsh-pin-panel-section-moved] button[class*="panelRow"] {
  justify-content: center;
  padding-inline: 0;
  width: 100%;
}
[data-dsh-pin-panel-layout="columns-icons"] nav[data-dsh-pin-panel-section-moved] span[class*="panelTitle"] {
  display: none;
}
/*
 * 图标列只保留插件自己的 Logo：第三方插件会在行里画角标、计数、自定义徽标
 * （例如铃铛上的未读数、打印机上的 99+），这些内容比 16px 的图标宽，会顶出
 * 44px 的列、压到工作区上。这里把外壳、行和图标盒都裁死，只留图标本身。
 */
[data-dsh-pin-panel-layout="columns-icons"] [data-dsh-pin-panel-section] {
  overflow: hidden;
}
[data-dsh-pin-panel-layout="columns-icons"] nav[data-dsh-pin-panel-section-moved] {
  overflow-x: hidden;
}
[data-dsh-pin-panel-layout="columns-icons"] nav[data-dsh-pin-panel-section-moved] [class*="panelEntry"] {
  overflow: hidden;
}
[data-dsh-pin-panel-layout="columns-icons"] nav[data-dsh-pin-panel-section-moved] span[class*="panelGlyph"] {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  flex: none;
  overflow: hidden;
}
/*
 * 插件还会往行里/行外塞运行时节点：dsh-todo 把番茄倒计时 span 直接挂到行按钮上，
 * 个别插件把计数挂到 panelEntry 上。图标列只留 Logo，这些一律不画。
 */
[data-dsh-pin-panel-layout="columns-icons"] nav[data-dsh-pin-panel-section-moved] button[class*="panelRow"] > :not(span[class*="panelGlyph"]):not(span[class*="panelTitle"]) {
  display: none !important;
}
[data-dsh-pin-panel-layout="columns-icons"] nav[data-dsh-pin-panel-section-moved] [class*="panelEntry"] > :not(button[class*="panelRow"]):not(.dsh-pin-button) {
  display: none !important;
}
/* 图标列的悬浮名称：原生 title 太慢，插件自绘的角标又把行撑坏了，这里统一接管。 */
.dsh-pin-tip {
  position: fixed;
  z-index: 2147483000;
  max-width: 240px;
  padding: 4px 8px;
  border-radius: 6px;
  background: var(--dsw-alias-bg-inverse, #22262b);
  color: var(--dsw-alias-label-inverse, #ffffff);
  font-size: 12px;
  line-height: 1.4;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
  box-shadow: 0 4px 12px rgba(16, 24, 40, 0.18);
}
/* 图标列里放不下第二枚图钉（宿主 rail 也是同样处理）。 */
[data-dsh-pin-panel-layout="columns-icons"] .dsh-pin-button[data-dsh-pin="panel"] {
  display: none !important;
}
/* ── 设置分区 ─────────────────────────────────────────────────── */
.dsh-pin-settings {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.dsh-pin-settings-title {
  margin: 6px 0 2px;
  font-size: 16px;
  line-height: 24px;
  font-weight: 500;
  color: var(--dsw-alias-label-primary, #1d1d1f);
}
.dsh-pin-settings-intro {
  margin: 0 0 14px;
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--dsw-alias-label-caption, #8b8f96);
}
.dsh-pin-settings-card {
  border: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.2));
  border-radius: 16px;
  padding: 16px;
}
.dsh-pin-settings-row-title {
  font-size: 14px;
  line-height: 22px;
  font-weight: 500;
  color: var(--dsw-alias-label-primary, #1d1d1f);
}
.dsh-pin-settings-row-desc {
  margin-top: 2px;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--dsw-alias-label-caption, #8b8f96);
}
.dsh-pin-settings-choices {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
  margin-top: 14px;
}
.dsh-pin-settings-choice {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  padding: 10px;
  border: 1px solid var(--dsw-alias-border-l3, rgba(128, 128, 128, 0.3));
  border-radius: 12px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.dsh-pin-settings-choice:hover {
  background: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.1));
}
.dsh-pin-settings-choice[data-selected="true"] {
  border-color: var(--dsw-alias-state-business-primary, #4d6bfe);
  box-shadow: inset 0 0 0 1px var(--dsw-alias-state-business-primary, #4d6bfe);
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 6%, transparent);
}
.dsh-pin-settings-choice:focus-visible {
  outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4d6bfe));
  outline-offset: 1px;
}
.dsh-pin-settings-mini {
  display: block;
  height: 92px;
  padding: 6px;
  border: 1px solid var(--dsw-alias-border-l3, rgba(128, 128, 128, 0.22));
  border-radius: 8px;
  background: var(--dsw-specific-sidebar-fill, #f4f4f5);
  color: var(--dsw-alias-label-primary, #1d1d1f);
}
.dsh-pin-settings-mini svg {
  display: block;
  width: 100%;
  height: 100%;
}
.dsh-pin-settings-choice-title {
  font-size: 13px;
  font-weight: 500;
  line-height: 1.4;
  color: var(--dsw-alias-label-primary, #1d1d1f);
}
.dsh-pin-settings-choice-desc {
  font-size: 12px;
  line-height: 1.5;
  color: var(--dsw-alias-label-caption, #8b8f96);
}
.dsh-pin-settings-hint {
  margin: 12px 0 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--dsw-alias-label-caption, #8b8f96);
}
.dsh-pin-toast {
  position: fixed;
  left: 50%;
  bottom: 28px;
  z-index: 2147483000;
  transform: translateX(-50%);
  max-width: min(420px, calc(100vw - 32px));
  padding: 8px 14px;
  border-radius: 10px;
  border: 1px solid var(--dsw-alias-border-l3, rgba(128, 128, 128, 0.28));
  background: var(--dsw-alias-bg-layer-1, #ffffff);
  box-shadow: var(--dsw-shadow-lv2, 0 8px 28px rgba(0, 0, 0, 0.18));
  color: var(--dsw-alias-label-primary, #1d1d1f);
  font-size: 12.5px;
  line-height: 1.5;
  pointer-events: none;
  animation: dsh-pin-toast-in 140ms ease-out;
}
.dsh-pin-toast[data-variant="error"] {
  border-color: color-mix(in srgb, #d64545 55%, transparent);
  color: #b42318;
}
@keyframes dsh-pin-toast-in {
  from { opacity: 0; transform: translate(-50%, 4px); }
  to { opacity: 1; transform: translate(-50%, 0); }
}
@media (hover: none) {
  .dsh-pin-button[data-dsh-pin="panel"] {
    opacity: 1;
    pointer-events: auto;
  }
}
@media (prefers-reduced-motion: reduce) {
  .dsh-pin-toast { animation: none; }
  .dsh-pin-button,
  .dsh-pin-panel-section-chevron,
  .dsh-pin-panel-section-resizer::before { transition: none; }
  [${ATTR.panelSorting}] > [data-dsh-pin-draggable],
  [${ATTR.workspaceSettling}] { transition: none; }
  [${ATTR.panelLanded}] button[class*="panelRow"] { animation: none; }
}
`;
  document.head.appendChild(style);
}

/* ------------------------------------------------------------------ */
/* 安装                                                               */
/* ------------------------------------------------------------------ */

function install(ctx) {
  const workspacesService = ctx.workspaces;
  const slotsService = ctx.slots;

  // 翻译：注册失败（例如 locale 服务未就绪）时退化为中文原文。
  let translate = (key) => (DICTIONARIES.zh[key] ?? key);
  try {
    if (ctx.locale !== undefined) {
      ctx.effect(() => ctx.locale.register(NS, DICTIONARIES), "dsh-pin: dictionaries");
      const bound = ctx.locale.bind(NS);
      translate = (key) => {
        const text = bound(key);
        return text === undefined || text === null || text === key
          ? (DICTIONARIES.zh[key] ?? key)
          : text;
      };
    }
  } catch {
    /* 保持中文兜底 */
  }
  const tr = (key, vars) => format(translate(key), vars);

  ensureStyles();

  /** @type {{workspaceId: string, restoreBeforeId: string|null, pinnedAt: number}[]} */
  let workspaceRecords = parseWorkspaceRecords(readStorage(STORAGE_WORKSPACES));
  /** @type {string[]} */
  let panelPins = parsePanelPins(readStorage(STORAGE_PANELS));
  /**
   * 面板完整顺序（`dsh-pin.panel-order.v1`）。第一次加载时没有这个键，
   * 按「置顶项在前 + 注册顺序」生成，保持升级前的视觉。
   * @type {string[]}
   */
  let panelOrder = parsePanelOrder(readStorage(STORAGE_PANEL_ORDER));
  let panelOrderLoaded = panelOrder.length > 0;
  /** 正在拖动的面板 id；null 表示没有面板拖动。 */
  let draggingPanelId = null;
  /** 正在拖动的工作区 id；原生 DnD 由宿主处理，这里只做置顶调和。 */
  let draggingWorkspaceId = null;
  let workspaceDragStartOrder = [];
  /** 拖动结束后让置顶自愈静默一小段时间，等宿主顺序落定。 */
  let workspaceRestoreSuppressUntil = 0;
  /**
   * 面板拖动中的 Dock 式让位状态；null 表示没在动画模式拖动。
   * @type {null | {
   *   list: HTMLElement, sourceId: string, initialOrder: string[], visualOrder: string[],
   *   heights: Record<string, number>, gap: number, baseTop: number,
   *   entries: Map<string, HTMLElement>, lastY: number
   * }}
   */
  let panelMotion = null;
  /** 工作区拖动开始时的 groupSection 顶坐标，用于松手后的 FLIP。 */
  let workspaceDragRects = new Map();
  /** 自定义 drag image 的离屏节点；WebKit 需要它多存活一会儿。 */
  let panelDragImageNode = null;
  /** 动画清理定时器；卸载时统一清掉。 */
  const motionTimers = new Set();
  const motionStats = { panelDrops: 0, workspaceSettles: 0 };
  let panelSectionCollapsed = resolvePanelSectionCollapsed(
    readStorage(STORAGE_PANEL_SECTION),
    window.matchMedia?.("(max-width: 720px)")?.matches === true,
  );
  /** 用户拖拽出的插件区高度（像素）；null 表示用 CSS 默认上限。 */
  let panelSectionHeight = clampPanelSectionHeight(readStorage(STORAGE_PANEL_SECTION_HEIGHT), {
    min: PANEL_SECTION_MIN_HEIGHT,
    max: 100000,
    fallback: null,
  });
  /** @type {HTMLElement | null} */
  let panelSectionOrigin = null;
  /** @type {HTMLElement | null} */
  let panelSectionNav = null;
  /** @type {HTMLElement | null} */
  let panelSectionResizer = null;
  let resizingCleanup = null;
  /** 侧栏布局：stacked / columns-icons / columns-labels。 */
  let sidebarLayout = resolveSidebarLayout(readStorage(STORAGE_LAYOUT));

  // 置顶顺序自愈的状态：
  // workspaceMoveBusy  用户触发的 pin/unpin 移动执行中，自愈让路，避免重复移动；
  // pinRestoreRunning  自愈移动执行中，防止并发重入；
  // pinRestoreCooldownUntil 自愈失败后的冷却，避免持续打 RPC。
  let workspaceMoveBusy = false;
  let pinRestoreRunning = false;
  let pinRestoreCooldownUntil = 0;
  let lastError = null;

  const saveWorkspaceRecords = () => {
    writeStorage(STORAGE_WORKSPACES, serializeWorkspaceRecords(workspaceRecords));
  };
  const savePanelPins = () => {
    writeStorage(STORAGE_PANELS, serializePanelPins(panelPins));
  };
  const savePanelOrder = () => {
    writeStorage(STORAGE_PANEL_ORDER, serializePanelOrder(panelOrder));
  };

  function motionAllowed() {
    try {
      return window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches !== true;
    } catch {
      return true;
    }
  }

  function laterMotion(callback, ms) {
    const timer = setTimeout(() => {
      motionTimers.delete(timer);
      callback();
    }, ms);
    motionTimers.add(timer);
    return timer;
  }

  function clearMotionTimers() {
    for (const timer of motionTimers) clearTimeout(timer);
    motionTimers.clear();
  }

  // ── 侧栏布局 ──────────────────────────────────────────────────────

  function sidebarScrollArea() {
    return document.querySelector("[data-sidebar-scrollport]");
  }

  /** 宿主的 rail（56px 图标条）：整棵工作区行会卸载，不叠加并排。 */
  function sidebarIsRail(container) {
    const width = container?.getBoundingClientRect().width ?? 0;
    return width > 0 && width <= 80;
  }

  /** 并排时插件列的像素宽度（与 core 的 pluginColumnWidth 一致）。 */
  function pluginColumnFor(layout) {
    return layout === "columns-labels" ? PLUGIN_COLUMN_LABELS : PLUGIN_COLUMN_ICONS;
  }

  /**
   * 把布局写到宿主滚动区。并排 = 一个属性 + 一个自定义属性；堆叠或 rail 时清掉，
   * 网格立刻回到宿主自己的定义。
   */
  function applySidebarLayout(container) {
    const scrollArea = sidebarScrollArea();
    if (!scrollArea) return;
    const columns = sidebarLayout !== "stacked" && !sidebarIsRail(container);
    if (columns) {
      scrollArea.setAttribute(ATTR.layout, sidebarLayout);
      scrollArea.style.setProperty(ATTR.pluginCol, `${pluginColumnFor(sidebarLayout)}px`);
    } else {
      scrollArea.removeAttribute(ATTR.layout);
      scrollArea.style.removeProperty(ATTR.pluginCol);
    }
  }

  function clearSidebarLayout() {
    const scrollArea = sidebarScrollArea();
    if (!scrollArea) return;
    scrollArea.removeAttribute(ATTR.layout);
    scrollArea.style.removeProperty(ATTR.pluginCol);
  }

  /** 设置分区调用：写偏好并立刻重排侧栏。 */
  function setSidebarLayout(next) {
    const resolved = resolveSidebarLayout(next);
    if (resolved === sidebarLayout) return;
    sidebarLayout = resolved;
    writeStorage(STORAGE_LAYOUT, resolved);
    hidePanelTip();
    syncPanelSection();
  }

  let toastTimer = null;
  function toast(message, variant) {
    if (typeof message !== "string" || message === "") return;
    let node = document.querySelector(`[${ATTR.toast}]`);
    if (!node) {
      node = document.createElement("div");
      node.setAttribute(ATTR.toast, "");
      node.className = "dsh-pin-toast";
      node.setAttribute("role", "status");
      document.body.appendChild(node);
    }
    node.textContent = message;
    node.setAttribute("data-variant", variant === "error" ? "error" : "info");
    node.style.display = "block";
    if (toastTimer !== null) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastTimer = null;
      const current = document.querySelector(`[${ATTR.toast}]`);
      if (current) current.remove();
    }, variant === "error" ? 5000 : 2600);
  }

  // ── 通用 DOM 查找 ────────────────────────────────────────────────

  function sidebarNav() {
    const list =
      document.querySelector(`[${ATTR.panelList}]`) ??
      document.querySelector(SELECTOR.panelList);
    return list ? list.closest("nav") ?? list.parentElement : null;
  }

  function panelListElement() {
    const list =
      document.querySelector(`nav ${SELECTOR.panelList}`) ??
      document.querySelector(SELECTOR.panelList);
    if (!list) return null;
    if (!list.hasAttribute(ATTR.panelList)) {
      list.setAttribute(ATTR.panelList, "");
      if (getComputedStyle(list).position === "static") {
        list.style.position = "relative";
        list.setAttribute("data-dsh-pin-positioned", "");
      }
    }
    return list;
  }

  function directChildContaining(parent, node) {
    let current = node;
    while (current && current.parentElement !== parent) current = current.parentElement;
    return current?.parentElement === parent ? current : null;
  }

  function createSectionChevron() {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    svg.classList.add("dsh-pin-panel-section-chevron");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", "M4.25 6.25 8 10l3.75-3.75");
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "1.35");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    svg.appendChild(path);
    return svg;
  }

  function createPanelSectionHeader() {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "dsh-pin-panel-section-header";
    button.setAttribute(ATTR.panelSectionHeader, "");

    const title = document.createElement("span");
    title.className = "dsh-pin-panel-section-title";
    button.appendChild(title);

    const count = document.createElement("span");
    count.className = "dsh-pin-panel-section-count";
    count.setAttribute("aria-hidden", "true");
    button.appendChild(count);
    button.appendChild(createSectionChevron());

    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      panelSectionCollapsed = !panelSectionCollapsed;
      writeStorage(STORAGE_PANEL_SECTION, panelSectionCollapsed ? "collapsed" : "expanded");
      syncPanelSection();
      if (!panelSectionCollapsed) syncPanels();
    });
    return button;
  }

  function panelSectionBounds(nav) {
    const sidebar = nav.closest('[class*="_root"]') ?? nav.parentElement;
    const height = sidebar?.getBoundingClientRect().height || window.innerHeight || 720;
    return {
      min: PANEL_SECTION_MIN_HEIGHT,
      max: Math.max(PANEL_SECTION_MIN_HEIGHT, Math.round(height * PANEL_SECTION_MAX_RATIO)),
    };
  }

  function applyPanelSectionHeight(nav) {
    if (!nav) return;
    if (panelSectionHeight == null) {
      nav.style.maxHeight = "";
      return;
    }
    const { min, max } = panelSectionBounds(nav);
    const value = clampPanelSectionHeight(panelSectionHeight, { min, max, fallback: null });
    nav.style.maxHeight = `${value}px`;
  }

  function updateResizerA11y(nav, resizer) {
    if (!nav || !resizer) return;
    const { min, max } = panelSectionBounds(nav);
    const measured = Math.round(nav.getBoundingClientRect().height);
    const value = panelSectionHeight == null ? measured : Math.round(panelSectionHeight);
    resizer.setAttribute("aria-valuemin", String(min));
    resizer.setAttribute("aria-valuemax", String(max));
    resizer.setAttribute("aria-valuenow", String(value));
    resizer.setAttribute("aria-label", tr("section.resize"));
    resizer.setAttribute("title", tr("section.resize"));
  }

  function createPanelSectionResizer() {
    const el = document.createElement("div");
    el.className = "dsh-pin-panel-section-resizer";
    el.setAttribute(ATTR.panelSectionResizer, "");
    el.setAttribute("role", "separator");
    el.setAttribute("aria-orientation", "horizontal");
    el.tabIndex = 0;

    const currentNav = () =>
      el.previousElementSibling?.matches("nav") ? el.previousElementSibling : panelSectionNav;
    const persist = () => {
      if (panelSectionHeight == null) {
        try {
          window.localStorage.removeItem(STORAGE_PANEL_SECTION_HEIGHT);
        } catch {
          /* ignore */
        }
      } else {
        writeStorage(STORAGE_PANEL_SECTION_HEIGHT, String(panelSectionHeight));
      }
    };
    const setHeight = (px, { write = true } = {}) => {
      const nav = currentNav();
      if (!nav) return;
      const { min, max } = panelSectionBounds(nav);
      panelSectionHeight = clampPanelSectionHeight(px, { min, max, fallback: null });
      applyPanelSectionHeight(nav);
      updateResizerA11y(nav, el);
      if (write) persist();
    };
    const reset = () => {
      const nav = currentNav();
      panelSectionHeight = null;
      if (nav) {
        nav.style.maxHeight = "";
        updateResizerA11y(nav, el);
      }
      persist();
    };

    el.addEventListener("pointerdown", (event) => {
      const nav = currentNav();
      if (!nav) return;
      event.preventDefault();
      event.stopPropagation();
      const startY = event.clientY;
      const startHeight = nav.getBoundingClientRect().height;
      document.body.classList.add("dsh-pin-resizing");
      const move = (ev) => setHeight(startHeight + (ev.clientY - startY), { write: false });
      const up = () => {
        document.removeEventListener("pointermove", move, true);
        document.removeEventListener("pointerup", up, true);
        document.body.classList.remove("dsh-pin-resizing");
        resizingCleanup = null;
        persist();
      };
      resizingCleanup = up;
      document.addEventListener("pointermove", move, true);
      document.addEventListener("pointerup", up, true);
    });
    el.addEventListener("keydown", (event) => {
      const nav = currentNav();
      if (!nav) return;
      const step = event.shiftKey ? 64 : 24;
      const base = panelSectionHeight ?? nav.getBoundingClientRect().height;
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setHeight(base + step);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setHeight(base - step);
      } else if (event.key === "Home") {
        event.preventDefault();
        reset();
      }
    });
    el.addEventListener("dblclick", (event) => {
      event.preventDefault();
      reset();
    });
    return el;
  }

  function updatePanelSectionState(nav, header, resizer) {
    // rail 判断要用侧栏滚动区的宽度：并排时 nav 的父节点是我们 44/120px 的外壳，
    // 拿它测会把「并排」误判成宿主的 56px 图标条。
    const railHost = nav.closest("[data-sidebar-scrollport]") ?? nav.parentElement;
    const parentWidth = railHost?.getBoundingClientRect().width ?? 0;
    const rail = parentWidth > 0 && parentWidth <= 80;
    const expanded = !panelSectionCollapsed;
    const rows = panelRows(nav);
    const title = header.querySelector(".dsh-pin-panel-section-title");
    const count = header.querySelector(".dsh-pin-panel-section-count");
    if (title) title.textContent = tr("section.plugins");
    if (count) count.textContent = String(rows.length);
    // 并排时插件列常驻：折叠箭头只属于上下堆叠（否则收起来只剩一条空列和一个箭头）。
    const columns = nav.closest(`[${ATTR.layout}]`) !== null;
    header.hidden = rail || columns;
    header.setAttribute("aria-expanded", String(expanded));
    header.setAttribute(
      "aria-label",
      tr(expanded ? "section.collapsePlugins" : "section.expandPlugins"),
    );
    header.setAttribute(
      "title",
      tr(expanded ? "section.collapsePlugins" : "section.expandPlugins"),
    );
    nav.hidden = panelSectionCollapsed && !rail && !columns;
    nav.toggleAttribute(ATTR.panelSectionRail, rail);
    // 并排时纵向空间不紧张：列表按内容排，高度拖拽条不出现。
    if (columns) nav.style.maxHeight = "";
    else applyPanelSectionHeight(nav);
    if (resizer) {
      resizer.hidden = rail || panelSectionCollapsed || columns;
      updateResizerA11y(nav, resizer);
    }
  }

  /** nav 当前所在的插件区外壳；没包过外壳时返回 null。 */
  function panelSectionWrapper(nav) {
    const parent = nav?.parentElement;
    return parent && parent.hasAttribute(ATTR.panelSection) ? parent : null;
  }

  /**
   * 取得（必要时创建）插件区外壳，并把列表原来的 grid 格子复刻到外壳上。
   * 旧版侧栏是 flex 布局，grid-column/row 不生效，外壳只是普通块级容器。
   */
  function ensurePanelSectionWrapper(nav, container) {
    const wrapped = panelSectionWrapper(nav);
    if (wrapped) return wrapped;
    let wrapper = container.querySelector(`[${ATTR.panelSection}]`);
    if (!wrapper) {
      wrapper = document.createElement("div");
      wrapper.className = "dsh-pin-panel-section";
      wrapper.setAttribute(ATTR.panelSection, "");
      const placement = getComputedStyle(nav);
      if (placement.gridColumn && placement.gridColumn !== "auto") {
        wrapper.style.gridColumn = placement.gridColumn;
      }
      if (placement.gridRow && placement.gridRow !== "auto") {
        wrapper.style.gridRow = placement.gridRow;
      }
    }
    return wrapper;
  }

  function restorePanelSection() {
    if (typeof resizingCleanup === "function") {
      try {
        resizingCleanup();
      } catch {
        /* ignore */
      }
      resizingCleanup = null;
    }
    document.body.classList.remove("dsh-pin-resizing");
    clearSidebarLayout();
    const nav = panelSectionNav ?? document.querySelector(`nav[${ATTR.panelSectionMoved}]`);
    const wrapper = panelSectionWrapper(nav);
    const header = document.querySelector(`[${ATTR.panelSectionHeader}]`);
    const resizer = document.querySelector(`[${ATTR.panelSectionResizer}]`);
    const origin = panelSectionOrigin ?? document.querySelector(`[${ATTR.panelSectionOrigin}]`);
    if (nav) {
      nav.hidden = false;
      nav.style.maxHeight = "";
      nav.removeAttribute(ATTR.panelSectionMoved);
      nav.removeAttribute(ATTR.panelSectionRail);
      if (origin?.parentElement) {
        origin.insertAdjacentElement("afterend", nav);
      } else if (wrapper?.parentElement) {
        wrapper.parentElement.insertBefore(nav, wrapper);
      }
    }
    header?.remove();
    resizer?.remove();
    wrapper?.remove();
    origin?.remove();
    panelSectionNav = null;
    panelSectionOrigin = null;
    panelSectionResizer = null;
  }

  function syncPanelSection() {
    const list = panelListElement();
    const nav = list?.closest("nav") ?? null;
    if (!list || !nav || !nav.parentElement) {
      restorePanelSection();
      return false;
    }

    // 列表可能已经包进插件区外壳里，真正要插入的容器是外壳的父节点。
    const container = panelSectionWrapper(nav)?.parentElement ?? nav.parentElement;
    const workspaceRow = document.querySelector(SELECTOR.workspaceRow);
    // rail 模式会卸载全部 workspace 行；保留已建立的区域并强制显示原生图标。
    if (!workspaceRow) {
      const header = container.querySelector(`[${ATTR.panelSectionHeader}]`);
      const resizer = container.querySelector(`[${ATTR.panelSectionResizer}]`);
      if (nav.hasAttribute(ATTR.panelSectionMoved) && header) {
        applySidebarLayout(container);
        updatePanelSectionState(nav, header, resizer);
        return true;
      }
      return false;
    }

    const workspaceBranch = directChildContaining(container, workspaceRow);
    if (!workspaceBranch || workspaceBranch === nav) {
      restorePanelSection();
      return false;
    }

    const wrapper = ensurePanelSectionWrapper(nav, container);
    let origin = container.querySelector(`[${ATTR.panelSectionOrigin}]`);
    if (!origin) {
      origin = document.createElement("span");
      origin.setAttribute(ATTR.panelSectionOrigin, "");
      origin.setAttribute("aria-hidden", "true");
      container.insertBefore(origin, wrapper.parentElement === container ? wrapper : nav);
    }
    let header = wrapper.querySelector(`[${ATTR.panelSectionHeader}]`);
    if (!header) header = createPanelSectionHeader();
    let resizer = wrapper.querySelector(`[${ATTR.panelSectionResizer}]`);
    if (!resizer) resizer = createPanelSectionResizer();

    if (
      header.parentElement !== wrapper ||
      nav.parentElement !== wrapper ||
      resizer.parentElement !== wrapper ||
      header.nextElementSibling !== nav ||
      nav.nextElementSibling !== resizer
    ) {
      wrapper.replaceChildren(header, nav, resizer);
    }
    if (wrapper.parentElement !== container || wrapper.nextElementSibling !== workspaceBranch) {
      container.insertBefore(wrapper, workspaceBranch);
    }
    nav.setAttribute(ATTR.panelSectionMoved, "");
    panelSectionOrigin = origin;
    panelSectionNav = nav;
    panelSectionResizer = resizer;
    applySidebarLayout(container);
    updatePanelSectionState(nav, header, resizer);
    return true;
  }

  function workspaceOrder() {
    try {
      const snapshot = workspacesService.list.getSnapshot();
      return (snapshot?.items ?? []).map((item) => item.workspaceId).filter(Boolean);
    } catch {
      return [];
    }
  }

  function workspaceTitles() {
    const titles = new Map();
    try {
      const snapshot = workspacesService.list.getSnapshot();
      for (const item of snapshot?.items ?? []) {
        if (item.workspaceId) titles.set(item.workspaceId, item.title ?? item.path ?? "");
      }
    } catch {
      /* 快照不可用就用 DOM 文本 */
    }
    return titles;
  }

  // ── 工作区置顶 ───────────────────────────────────────────────────

  function workspaceRowTitle(row) {
    const text = (row.innerText ?? "").split("\n")[0].trim();
    return text !== "" ? text : "";
  }

  function ensureWorkspaceRow(row) {
    const id = workspaceIdFromRowKey(row.getAttribute("data-row-key"));
    if (id === null) return;
    if (!workspaceOrder().includes(id)) {
      // Ungrouped 桶 / 非真实工作区：不支持置顶，清理注入物。
      row.removeAttribute(ATTR.pinnedWorkspace);
      row.querySelector(`[${ATTR.marker}="workspace"]`)?.remove();
      row.querySelector('[data-dsh-pin="workspace"]')?.remove();
      return;
    }

    const pinned = findWorkspaceRecord(workspaceRecords, id) !== null;
    if (pinned) row.setAttribute(ATTR.pinnedWorkspace, id);
    else row.removeAttribute(ATTR.pinnedWorkspace);

    // 两个元素、同一位置：
    //   常驻指示器 `.dsh-pin-marker`（只读）贴在整行最右端，hover 时让位；
    //   可点击按钮放在 rowActions 的最后（也是整行最右端），hover 时出现。
    // 两者右对齐，所以鼠标移到图钉上时图标几乎不动，点击直接命中按钮。
    const bindPinClick = (node, label) => {
      node.setAttribute("aria-label", label);
      node.setAttribute("title", label);
      node.onclick = (event) => {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        void toggleWorkspace(id, node);
      };
      node.onpointerdown = (event) => {
        event.stopPropagation();
      };
      node.onmousedown = (event) => {
        event.stopPropagation();
      };
    };

    let marker = row.querySelector(`[${ATTR.marker}="workspace"]`);
    if (pinned) {
      if (!marker) {
        marker = document.createElement("span");
        marker.className = "dsh-pin-marker";
        marker.setAttribute(ATTR.marker, "workspace");
        marker.setAttribute("aria-hidden", "true");
        marker.appendChild(createPinIcon(14));
      }
      // 永远挂在行的最后（rowActions 之后），保证与按钮同为最右端。
      if (marker.parentElement !== row || row.lastElementChild !== marker) {
        row.appendChild(marker);
      }
      marker.setAttribute("title", tr("marker.pinned"));
    } else if (marker) {
      marker.remove();
    }

    let button = row.querySelector('[data-dsh-pin="workspace"]');
    if (!button) {
      button = document.createElement("button");
      button.type = "button";
      button.className = "dsh-pin-button";
      button.setAttribute(ATTR.pin, "workspace");
      button.setAttribute(ATTR.workspaceId, id);
      button.appendChild(createPinIcon(14));
    }
    // 放到 rowActions 的最后（最右端），与常驻指示器对齐。
    const actions = row.querySelector(SELECTOR.rowActions);
    const targetHost = actions ?? row;
    if (button.parentElement !== targetHost || targetHost.lastElementChild !== button) {
      targetHost.appendChild(button);
    }
    if (button.getAttribute(ATTR.workspaceId) !== id) {
      button.setAttribute(ATTR.workspaceId, id);
    }
    button.setAttribute("data-pinned", pinned ? "true" : "false");
    bindPinClick(button, pinned ? tr("action.unpinWorkspace") : tr("action.pinWorkspace"));
    button.setAttribute("aria-pressed", pinned ? "true" : "false");
  }

  function syncWorkspaceRows() {
    const order = workspaceOrder();
    if (order.length > 0) {
      const kept = workspaceRecords.filter((record) => order.includes(record.workspaceId));
      if (kept.length !== workspaceRecords.length) {
        workspaceRecords = kept;
        saveWorkspaceRecords();
      }
    }
    for (const row of document.querySelectorAll(SELECTOR.workspaceRow)) {
      try {
        ensureWorkspaceRow(row);
      } catch {
        /* 单行失败不影响其他行 */
      }
    }
  }

  // ── 置顶顺序自愈 ─────────────────────────────────────────────────
  /**
   * 宿主新建工作区时会把它插到持久顺序最前面（`dsh-workspace` 的 `create` 注释原文：
   * "A newly created workspace is prepended to the durable registry order"），
   * 于是之前置顶的工作区会被挤到它下面。这里在顺序变化后把置顶项拉回最前：
   * 只移动置顶项，保持它们之间以及其余工作区的相对顺序，移动次数不超过置顶数。
   *
   * 这是一次「纠偏」而不是每次渲染都重排：顺序已经正确时直接返回，不发 RPC。
   */
  async function restorePinnedPrefix() {
    if (pinRestoreRunning || workspaceMoveBusy) return;
    if (draggingWorkspaceId !== null) return;
    if (Date.now() < workspaceRestoreSuppressUntil) return;
    if (Date.now() < pinRestoreCooldownUntil) return;
    if (typeof workspacesService.insertBefore !== "function") return;
    const pinnedIds = workspaceRecords.map((record) => record.workspaceId);
    if (pinnedIds.length === 0) return;
    if (planPinRestore({ order: workspaceOrder(), pinnedIds }).length === 0) return;

    pinRestoreRunning = true;
    try {
      // 一次只执行一步、每步重读宿主顺序：和用户拖拽、其他客户端并发时也能收敛。
      for (let step = 0; step < pinnedIds.length + 1; step += 1) {
        const order = workspaceOrder();
        const moves = planPinRestore({ order, pinnedIds });
        if (moves.length === 0) return;
        const move = moves[0];
        await workspacesService.insertBefore(move.workspaceId, move.beforeId);
        if (sameArray(order, workspaceOrder())) {
          // 宿主没接受这次移动（锚点刚消失等）：先停手，冷却后再试，避免死循环。
          pinRestoreCooldownUntil = Date.now() + PIN_RESTORE_COOLDOWN_MS;
          return;
        }
      }
    } catch (error) {
      pinRestoreCooldownUntil = Date.now() + PIN_RESTORE_COOLDOWN_MS;
      lastError = String((error && error.message) || error);
    } finally {
      pinRestoreRunning = false;
    }
  }

  async function toggleWorkspace(workspaceId, button) {
    if (button.disabled) return;
    const order = workspaceOrder();
    if (!order.includes(workspaceId)) {
      toast(tr("toast.missing"), "error");
      return;
    }
    const row = button.closest('[data-row-key^="workspace:"]');
    const title = workspaceTitles().get(workspaceId) || (row ? workspaceRowTitle(row) : "");
    const record = findWorkspaceRecord(workspaceRecords, workspaceId);
    button.disabled = true;
    // 用户触发的移动执行期间，顺序自愈让路，避免对同一次移动重复发 RPC。
    const move = async (beforeId) => {
      workspaceMoveBusy = true;
      try {
        await workspacesService.insertBefore(workspaceId, beforeId);
      } finally {
        workspaceMoveBusy = false;
      }
    };
    try {
      if (record !== null) {
        const plan = planUnpinWorkspace({ order, workspaceId, record });
        workspaceRecords = removeWorkspaceRecord(workspaceRecords, workspaceId);
        saveWorkspaceRecords();
        syncWorkspaceRows();
        if (plan !== null && plan.move) {
          await move(plan.beforeId);
        }
        toast(tr("toast.unpinnedWorkspace", { title }));
      } else {
        const plan = planPinWorkspace({ order, workspaceId });
        if (plan === null) {
          toast(tr("toast.missing"), "error");
          return;
        }
        workspaceRecords = upsertWorkspaceRecord(workspaceRecords, plan.record);
        saveWorkspaceRecords();
        syncWorkspaceRows();
        if (plan.move) {
          await move(plan.beforeId);
        }
        toast(tr("toast.pinnedWorkspace", { title }));
      }
    } catch (error) {
      // 回滚记录，保持 UI 与宿主顺序一致。
      if (record !== null) {
        workspaceRecords = upsertWorkspaceRecord(workspaceRecords, record);
      } else {
        workspaceRecords = removeWorkspaceRecord(workspaceRecords, workspaceId);
      }
      saveWorkspaceRecords();
      syncWorkspaceRows();
      const message = error && error.message ? error.message : String(error);
      toast(tr("toast.failed", { message }), "error");
    } finally {
      button.disabled = false;
      syncWorkspaceRows();
      // 宿主顺序可能和置顶记录不一致（并发 / 失败回滚），再纠一次偏。
      void restorePinnedPrefix();
    }
  }

  // ── 插件面板置顶 ─────────────────────────────────────────────────

  function readPanelId(button) {
    const fiberKey = Object.keys(button).find((key) => key.startsWith("__reactFiber$"));
    if (fiberKey === undefined) return null;
    let fiber = button[fiberKey];
    for (let depth = 0; fiber && depth < 8; depth += 1, fiber = fiber.return) {
      const props = fiber.memoizedProps;
      if (
        props &&
        typeof props === "object" &&
        typeof props.id === "string" &&
        typeof props.wide === "boolean" &&
        props.selectPanel !== undefined
      ) {
        return props.id;
      }
    }
    return null;
  }

  function panelRows(list) {
    const rows = [];
    for (const row of list.querySelectorAll(SELECTOR.panelRow)) {
      if (row.hasAttribute("aria-haspopup")) continue; // More 启动器不是插件面板
      const id = readPanelId(row);
      if (id === null) continue;
      rows.push({ row, id });
    }
    return rows;
  }

  /**
   * 面板行的“列表直接子元素”。新版 DSH 把每行包进 `div[class*="panelEntry"]`，
   * 移动排序、减去坐标都必须针对这个直接子元素，而不是里面的 `button.panelRow`
   * （否则 offsetTop 相对 panelEntry 恒为 0，图钉会全挤到顶部）。旧版行本身是
   * 直接子元素，这里原样返回。
   */
  function pinEntryOf(list, node) {
    let el = node;
    while (el && el.parentElement && el.parentElement !== list) el = el.parentElement;
    return el && el.parentElement === list ? el : null;
  }

  function panelButton(list, panelId) {
    return list.querySelector(
      `.dsh-pin-button[${ATTR.pin}="panel"][${ATTR.panelId}="${CSS.escape(panelId)}"]`,
    );
  }

  function clearHideTimer() {
    if (hidePanelTimer !== null) {
      clearTimeout(hidePanelTimer);
      hidePanelTimer = null;
    }
  }

  function hidePanelButtons(list, exceptId) {
    clearHideTimer();
    for (const button of list.querySelectorAll(`[${ATTR.pin}="panel"]`)) {
      const id = button.getAttribute(ATTR.panelId);
      const isPinned = panelPins.includes(id);
      if (id !== exceptId && !isPinned) {
        button.setAttribute(ATTR.panelButtonVisible, "false");
      }
    }
  }

  function showPanelButton(list, panelId) {
    clearHideTimer();
    hidePanelButtons(list, panelId);
    const button = panelButton(list, panelId);
    if (button) button.setAttribute(ATTR.panelButtonVisible, "true");
  }

  /**
   * 把面板图钉放到「和面板行同级」的位置，并摆正坐标。
   *
   * 为什么必须和行同级：别的插件（如 dsh-todo 的番茄倒计时）会扫描面板行的兄弟节点里
   * 绝对定位的浮层，把它当作「行右端已被占用」来自动让位。新版 DSH 把行包进
   * `div[class*="panelEntry"]`（position:relative），所以图钉要挂进 panelEntry 才是行的
   * 兄弟；挂在 nav 上时它只是 panelEntry 的兄弟，行插件量不到，倒计时就会和图钉重叠。
   * 旧版侧栏行本身就是 nav 直接子元素（是 button，不能再塞 button），图钉仍挂 nav、
   * 按 nav 坐标定位，行为与之前一致。
   */
  function placePanelButton(list, row, button) {
    const entry = pinEntryOf(list, row) ?? row;
    const host = entry === row ? list : entry;
    if (button.parentElement !== host) host.appendChild(button);

    let top;
    if (host === entry) {
      // 面板行被包在 panelEntry 里：panelEntry 是定位上下文，top 相对它计算。
      if (
        typeof getComputedStyle === "function" &&
        getComputedStyle(entry).position === "static"
      ) {
        entry.style.position = "relative";
      }
      top = (entry.offsetHeight - PIN_BUTTON_SIZE) / 2;
    } else {
      // 旧版：行是 nav 直接子元素，图钉也挂 nav，按 nav 坐标计算。
      top = entry.offsetTop + (entry.offsetHeight - PIN_BUTTON_SIZE) / 2;
    }
    if (Number.isFinite(top) && top >= 0) button.style.top = `${top}px`;
    button.style.display = list.clientWidth <= 60 ? "none" : "inline-flex";
    return button;
  }

  function ensurePanelButton(list, row, panelId) {
    let button = panelButton(list, panelId);
    if (!button) {
      button = document.createElement("button");
      button.type = "button";
      button.className = "dsh-pin-button";
      button.setAttribute(ATTR.pin, "panel");
      button.setAttribute(ATTR.panelId, panelId);
      button.setAttribute(ATTR.panelButtonVisible, "false");
      button.appendChild(createPinIcon(14));
    }
    const pinned = panelPins.includes(panelId);
    button.setAttribute("data-pinned", pinned ? "true" : "false");
    const label = pinned ? tr("action.unpinPanel") : tr("action.pinPanel");
    button.setAttribute("aria-label", label);
    button.setAttribute("title", label);
    button.setAttribute("aria-pressed", pinned ? "true" : "false");

    button.onclick = (event) => {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      togglePanel(panelId);
    };
    button.draggable = false;
    button.onpointerdown = (event) => {
      event.stopPropagation();
    };
    button.onmousedown = (event) => {
      event.stopPropagation();
    };
    button.ondragstart = (event) => {
      event.preventDefault();
      event.stopPropagation();
    };

    placePanelButton(list, row, button);
    return button;
  }

  /** 面板的注册顺序（与应用 sidebar 的排序规则一致：ordder 升序）。 */
  function basePanelIds() {
    try {
      return slotsService
        .entriesOfSlot("sidebar.panellist")
        .map(({ options }) => ({ id: options.id, order: options.order ?? 0 }))
        .sort((left, right) => left.order - right.order)
        .map((entry) => entry.id)
        .filter((id) => typeof id === "string" && id !== "");
    } catch {
      return [];
    }
  }

  /** 第一次加载时按升级前的视觉生成顺序：置顶项在前，其余按注册顺序。 */
  function ensurePanelOrder(liveIds, base) {
    const liveSet = new Set(liveIds);
    const hasKnownId = panelOrder.some((id) => liveSet.has(id));
    if (!panelOrderLoaded || !hasKnownId) {
      const rest = liveIds.filter((id) => !base.includes(id));
      panelOrder = normalizePanelOrder(
        planPanelOrder([...base, ...rest], panelPins),
        liveIds,
        base,
      );
      panelOrderLoaded = true;
      savePanelOrder();
      return;
    }
    const normalized = normalizePanelOrder(panelOrder, liveIds, base);
    if (!sameArray(normalized, panelOrder)) {
      panelOrder = normalized;
      savePanelOrder();
    }
  }

  /** 面板行本身（或它的 panelEntry）加上 draggable，整行可拖。 */
  function setPanelEntryDraggable(list, row, draggable) {
    const entry = pinEntryOf(list, row) ?? row;
    if (draggable) {
      if (entry.getAttribute("draggable") !== "true") entry.setAttribute("draggable", "true");
      entry.setAttribute("data-dsh-pin-draggable", "");
      // WebKit 不会从 draggable 祖先里的 <button> 发起拖动；把行按钮本身也标成
      // draggable，Chrome 与 Safari 都能从按钮/图标上开始拖。
      if (row !== entry) {
        if (row.getAttribute("draggable") !== "true") row.setAttribute("draggable", "true");
        row.setAttribute("data-dsh-pin-draggable-row", "");
      }
    } else {
      if (entry.hasAttribute("draggable")) entry.removeAttribute("draggable");
      entry.removeAttribute("data-dsh-pin-draggable");
      if (row.hasAttribute("draggable")) row.removeAttribute("draggable");
      row.removeAttribute("data-dsh-pin-draggable-row");
    }
  }

  function applyPanelOrder(list, rows) {
    const liveIds = rows.map((entry) => entry.id);
    const base = basePanelIds().filter((id) => liveIds.includes(id));
    ensurePanelOrder(liveIds, base);

    // 移动的是面板行的列表直接子元素（新版是 div.panelEntry，旧版就是行本身）；
    // More 启动器同样取它所在的直接子元素作为锚点，插到它前面。
    const byId = new Map(rows.map((entry) => [entry.id, entry.row]));
    const moreRow = [...list.querySelectorAll(SELECTOR.panelRow)].find((row) =>
      row.hasAttribute("aria-haspopup"),
    );
    const anchor = moreRow ? pinEntryOf(list, moreRow) : null;

    if (!sameArray(panelOrder, liveIds)) {
      for (const id of panelOrder) {
        const row = byId.get(id);
        const entry = row ? pinEntryOf(list, row) : null;
        if (!entry) continue;
        list.insertBefore(entry, anchor);
      }
    }

    for (const { row } of rows) setPanelEntryDraggable(list, row, true);
    if (moreRow) setPanelEntryDraggable(list, moreRow, false);
  }

  /** 图标列里没有文字，用原生 tooltip 补上名字；切回其它布局时清掉。 */
  function syncPanelTooltips(list) {
    const labelMode = sidebarLayout === "columns-labels" && list.closest(`[${ATTR.layout}]`) !== null;
    for (const row of list.querySelectorAll(SELECTOR.panelRow)) {
      if (labelMode) {
        const label = row.getAttribute("aria-label");
        if (label && row.getAttribute("title") !== label) row.setAttribute("title", label);
        if (label) row.setAttribute("data-dsh-pin-tooltip", "");
      } else if (row.hasAttribute("data-dsh-pin-tooltip")) {
        row.removeAttribute("title");
        row.removeAttribute("data-dsh-pin-tooltip");
      }
    }
  }

  // ── 图标列只保留 Logo ─────────────────────────────────────────────

  /**
   * 第三方插件的面板图标组件常常在 svg 旁边再画角标/计数（未读数、99+）。
   * 图标列只有 44px，这些内容会把行撑破、压到工作区上。这里在图标列里
   * 把「不含 svg 的叶子节点」隐藏掉，只留下 Logo；切回其它布局时按标记复原。
   * 纯文字当 Logo 的插件（没有 svg）不动。
   */
  function simplifyPanelGlyphs(list) {
    const iconMode = sidebarLayout === "columns-icons" && list.closest(`[${ATTR.layout}]`) !== null;
    for (const row of list.querySelectorAll(SELECTOR.panelRow)) {
      const glyph = row.querySelector('span[class*="panelGlyph"]');
      if (!glyph) continue;
      if (!iconMode) {
        for (const node of glyph.querySelectorAll("[data-dsh-pin-glyph-hidden]")) {
          node.style.removeProperty("display");
          node.removeAttribute("data-dsh-pin-glyph-hidden");
        }
        continue;
      }
      if (!glyph.querySelector("svg")) continue;
      const walk = (parent) => {
        for (const child of [...parent.children]) {
          if (child.tagName.toLowerCase() === "svg") continue;
          if (child.querySelector("svg")) {
            walk(child);
            continue;
          }
          if (child.hasAttribute("data-dsh-pin-glyph-hidden")) continue;
          child.setAttribute("data-dsh-pin-glyph-hidden", "");
          child.style.setProperty("display", "none", "important");
        }
      };
      walk(glyph);
    }
  }

  // ── 图标列的悬浮名称 ───────────────────────────────────────────────

  /** 图标列里只显示 Logo，插件名靠这个 tooltip 补上。 */
  function showPanelTip(row) {
    const list = panelListElement();
    if (!list || sidebarLayout !== "columns-icons" || !list.closest(`[${ATTR.layout}]`)) {
      hidePanelTip();
      return;
    }
    const label = (row.getAttribute("aria-label") || "").trim();
    if (label === "") {
      hidePanelTip();
      return;
    }
    let tip = document.querySelector(`[${ATTR.tip}]`);
    if (!tip) {
      tip = document.createElement("div");
      tip.className = "dsh-pin-tip";
      tip.setAttribute(ATTR.tip, "");
      tip.setAttribute("role", "tooltip");
      document.body.appendChild(tip);
    }
    tip.textContent = label;
    const rowRect = row.getBoundingClientRect();
    const section = row.closest(`[${ATTR.panelSection}]`);
    const anchorRight = section ? section.getBoundingClientRect().right : rowRect.right;
    const height = tip.offsetHeight;
    const width = tip.offsetWidth;
    const left = Math.min(window.innerWidth - width - 8, anchorRight + 8);
    const top = Math.min(
      window.innerHeight - height - 8,
      Math.max(8, rowRect.top + rowRect.height / 2 - height / 2),
    );
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(top)}px`;
  }

  function hidePanelTip() {
    document.querySelector(`[${ATTR.tip}]`)?.remove();
  }

  function syncPanels() {
    const list = panelListElement();
    if (!list) return;
    const rows = panelRows(list);
    if (rows.length === 0) {
      for (const button of list.querySelectorAll(`[${ATTR.pin}="panel"]`)) button.remove();
      return;
    }
    if (draggingPanelId !== null && !rows.some((entry) => entry.id === draggingPanelId)) {
      endPanelDrag();
    } else if (panelMotion) {
      const sourceEntry = panelMotion.entries.get(panelMotion.sourceId);
      if (!sourceEntry || !sourceEntry.isConnected || !list.contains(sourceEntry)) endPanelDrag();
    }

    // 丢弃已卸载面板的置顶记录。
    const liveIds = rows.map((entry) => entry.id);
    const pruned = prunePanelPins(panelPins, liveIds);
    if (!sameArray(pruned, panelPins)) {
      panelPins = pruned;
      savePanelPins();
    }

    // 清掉不再存在的面板按钮。
    const liveSet = new Set(liveIds);
    for (const button of list.querySelectorAll(`[${ATTR.pin}="panel"]`)) {
      if (!liveSet.has(button.getAttribute(ATTR.panelId))) button.remove();
    }

    applyPanelOrder(list, rows);

    for (const { row, id } of rows) {
      ensurePanelButton(list, row, id);
      if (panelPins.includes(id)) row.setAttribute(ATTR.pinnedPanel, id);
      else row.removeAttribute(ATTR.pinnedPanel);
    }
    // 面板行可能因折叠/重排换了位置，按钮重算一次坐标（同时保证挂在正确的宿主里）。
    for (const { row, id } of panelRows(list)) {
      const button = panelButton(list, id);
      if (!button) continue;
      placePanelButton(list, row, button);
    }
    syncPanelTooltips(list);
    simplifyPanelGlyphs(list);
  }

  function togglePanel(panelId) {
    const list = panelListElement();
    const label = (() => {
      if (!list) return "";
      const row = panelRows(list).find((entry) => entry.id === panelId)?.row;
      return row?.getAttribute("aria-label") ?? "";
    })();
    const pinned = panelPins.includes(panelId);
    if (pinned) {
      const next = planPanelUnpin({ order: panelOrder, pins: panelPins, id: panelId });
      panelOrder = next.order;
      panelPins = next.pins;
      savePanelOrder();
    } else {
      const next = planPanelPin({ order: panelOrder, pins: panelPins, id: panelId });
      if (next !== null) {
        panelOrder = next.order;
        panelPins = next.pins;
        savePanelOrder();
      }
    }
    savePanelPins();
    syncPanels();
    toast(tr(pinned ? "toast.unpinnedPanel" : "toast.pinnedPanel", { title: label }));
  }

  // ── 拖动排序 ─────────────────────────────────────────────────────

  /** 面板行 + 它们的列表直接子元素（新版是 panelEntry，旧版是行本身）。 */
  function panelDragEntries(list) {
    return panelRows(list)
      .map(({ row, id }) => ({ id, row, entry: pinEntryOf(list, row) }))
      .filter((item) => item.entry !== null);
  }

  function clearPanelDropMarks() {
    for (const node of document.querySelectorAll(`[${ATTR.panelDrop}]`)) {
      node.removeAttribute(ATTR.panelDrop);
    }
  }

  function clearPanelMotionStyles(list) {
    const target = list ?? panelListElement();
    target?.removeAttribute(ATTR.panelSorting);
    for (const node of document.querySelectorAll(`[${ATTR.panelGhost}]`)) {
      node.removeAttribute(ATTR.panelGhost);
    }
    for (const node of document.querySelectorAll(
      `[${ATTR.panelDragSource}], [data-dsh-pin-draggable]`,
    )) {
      node.removeAttribute(ATTR.panelDragSource);
      if (!(node instanceof HTMLElement)) continue;
      node.style.transform = "";
      node.style.transition = "";
      node.style.willChange = "";
    }
    for (const node of document.querySelectorAll(`[${ATTR.panelLanded}]`)) {
      node.removeAttribute(ATTR.panelLanded);
    }
  }

  function endPanelDrag() {
    draggingPanelId = null;
    panelMotion = null;
    clearPanelDropMarks();
    clearPanelMotionStyles();
    clearPanelDragImage();
  }

  function clearPanelDragImage() {
    panelDragImageNode?.remove();
    panelDragImageNode = null;
  }

  /** 图标列 / rail 里行只剩一个 Logo，拖起时也只浮 Logo，不要整行白卡片。 */
  function createCompactPanelDragImage(entry) {
    const glyph = entry.querySelector('span[class*="panelGlyph"]');
    if (!glyph || !glyph.querySelector("svg")) return null;
    const wrapper = document.createElement("div");
    const icon = glyph.cloneNode(true);
    const color = typeof getComputedStyle === "function" ? getComputedStyle(glyph).color : "";
    wrapper.style.cssText = [
      "position:fixed",
      "left:-4000px",
      "top:-4000px",
      "width:36px",
      "height:36px",
      "display:flex",
      "align-items:center",
      "justify-content:center",
      "pointer-events:none",
      "filter:drop-shadow(0 6px 14px rgba(16,24,40,.28))",
      "transform:scale(1.12)",
      "transform-origin:center center",
      "z-index:-1",
    ].join(";");
    if (color) wrapper.style.color = color;
    icon.style.display = "inline-flex";
    icon.style.alignItems = "center";
    icon.style.justifyContent = "center";
    wrapper.setAttribute("data-dsh-pin-drag-image", "icon");
    wrapper.appendChild(icon);
    document.body.appendChild(wrapper);
    panelDragImageNode = wrapper;
    return { node: wrapper, width: 36, height: 36 };
  }

  /** 行宽、行高都从实际 DOM 取；自定义 drag image 用它们保持 1:1。 */
  function createPanelDragImage(entry) {
    clearPanelDragImage();
    const width = entry.offsetWidth;
    const height = entry.offsetHeight;
    if (!width || !height) return null;
    const compact =
      !!entry.closest('[data-dsh-pin-panel-layout="columns-icons"]') ||
      !!entry.closest(`[${ATTR.panelSectionRail}]`);
    if (compact) {
      const iconImage = createCompactPanelDragImage(entry);
      if (iconImage) return iconImage;
    }
    const clone = entry.cloneNode(true);
    clone.removeAttribute(ATTR.panelGhost);
    clone.removeAttribute(ATTR.panelLanded);
    clone.removeAttribute("draggable");
    clone.removeAttribute("id");
    clone.setAttribute("data-dsh-pin-drag-image", "row");
    for (const node of clone.querySelectorAll(
      `[${ATTR.pin}], [${ATTR.marker}], [${ATTR.tip}]`,
    )) {
      node.remove();
    }
    Object.assign(clone.style, {
      position: "fixed",
      left: "-4000px",
      top: "-4000px",
      width: `${width}px`,
      height: `${height}px`,
      margin: "0",
      transform: "scale(1.03)",
      transformOrigin: "center center",
      borderRadius: "var(--dsw-radius-md, 10px)",
      background: "var(--dsw-specific-sidebar-fill, #f9fafb)",
      boxShadow: "0 10px 24px rgba(16, 24, 40, 0.18)",
      opacity: "0.95",
      pointerEvents: "none",
      zIndex: "2147483647",
      transition: "none",
      overflow: "hidden",
    });
    document.body.appendChild(clone);
    panelDragImageNode = clone;
    return { node: clone, width, height };
  }

  /** 开始 Dock 让位：记录每行自然位置，源行变虚线槽，其余行等 CSS 过渡。 */
  function startPanelMotion(list, entry, sourceId) {
    const items = panelDragEntries(list);
    if (items.length < 2) return null;
    for (const item of items) {
      item.entry.style.transition = "";
      item.entry.style.transform = "";
      item.entry.removeAttribute(ATTR.panelLanded);
    }
    const listRect = list.getBoundingClientRect();
    const heights = {};
    const naturalTops = {};
    for (const item of items) {
      const rect = item.entry.getBoundingClientRect();
      heights[item.id] = item.entry.offsetHeight;
      naturalTops[item.id] = rect.top - listRect.top + list.scrollTop;
    }
    const gap = Math.max(
      0,
      naturalTops[items[1].id] - naturalTops[items[0].id] - heights[items[0].id],
    );
    panelMotion = {
      list,
      sourceId,
      initialOrder: items.map((item) => item.id),
      visualOrder: items.map((item) => item.id),
      heights,
      naturalTops,
      gap,
      baseTop: naturalTops[items[0].id],
      entries: new Map(items.map((item) => [item.id, item.entry])),
      lastY: 0,
    };
    list.setAttribute(ATTR.panelSorting, "");
    entry.setAttribute(ATTR.panelGhost, sourceId);
    applyPanelMotion(panelMotion.visualOrder);
    return panelMotion;
  }

  /** 按视觉顺序给每行写 translateY；目标坐标用自然位置 + 槽位偏移。 */
  function applyPanelMotion(order) {
    const motion = panelMotion;
    if (!motion) return;
    const tops = panelSlotTops(order, motion.heights, motion.gap, motion.baseTop);
    for (const [id, entry] of motion.entries) {
      const top = tops[id];
      if (top === undefined) continue;
      const delta = top - motion.naturalTops[id];
      entry.style.transform = Math.abs(delta) < 0.5 ? "" : `translateY(${delta.toFixed(2)}px)`;
    }
    motion.visualOrder = [...order];
  }

  /** 指针的列表内容坐标：滚动后仍然能用同一套槽位坐标。 */
  function panelPointerContentY(list, clientY) {
    const rect = list.getBoundingClientRect();
    return clientY - rect.top + list.scrollTop;
  }

  function updatePanelMotion(clientY) {
    const motion = panelMotion;
    if (!motion) return;
    motion.lastY = clientY;
    const pointerY = panelPointerContentY(motion.list, clientY);
    const next = resolvePanelGap({
      order: motion.visualOrder,
      heights: motion.heights,
      gap: motion.gap,
      base: motion.baseTop,
      sourceId: motion.sourceId,
      pointerY,
    });
    if (next.order.length > 0 && !sameArray(next.order, motion.visualOrder)) {
      applyPanelMotion(next.order);
    }
  }

  /** 放下时的 FLIP：先记旧矩形，提交 DOM 后从旧位置过渡到新位置。 */
  function applyPanelFlip(oldRects) {
    const list = panelListElement();
    if (!list) return;
    const entries = panelDragEntries(list);
    const moving = [];
    for (const item of entries) {
      const old = oldRects.get(item.id);
      if (!old) continue;
      const rect = item.entry.getBoundingClientRect();
      const delta = old.top - rect.top;
      if (Math.abs(delta) < 0.5) continue;
      item.entry.style.transition = "none";
      item.entry.style.transform = `translateY(${delta.toFixed(2)}px)`;
      moving.push(item.entry);
    }
    if (moving.length === 0) return;
    void list.offsetWidth;
    for (const entry of moving) {
      entry.style.transition = "transform 260ms cubic-bezier(0.22, 1.18, 0.36, 1)";
      entry.style.transform = "";
    }
    laterMotion(() => {
      if (panelMotion || draggingPanelId !== null) return;
      for (const entry of moving) {
        entry.style.transition = "";
        entry.style.transform = "";
        entry.style.willChange = "";
      }
    }, 300);
  }

  /** 松手提交：顺序写盘、DOM 重排、FLIP 收尾、落点行回弹。 */
  function finishPanelMotionDrop() {
    const motion = panelMotion;
    if (!motion) {
      endPanelDrag();
      return false;
    }
    const nextOrder = [...motion.visualOrder];
    const changed = !sameArray(nextOrder, motion.initialOrder);
    const oldRects = new Map();
    for (const [id, entry] of motion.entries) {
      oldRects.set(id, entry.getBoundingClientRect());
      entry.removeAttribute(ATTR.panelGhost);
      entry.style.transition = "";
      entry.style.transform = "";
      entry.style.willChange = "";
    }
    motion.list.removeAttribute(ATTR.panelSorting);
    const landedId = motion.sourceId;
    const landed = motion.entries.get(landedId) ?? null;
    draggingPanelId = null;
    panelMotion = null;
    clearPanelDragImage();

    if (changed) {
      panelOrder = nextOrder;
      panelPins = pinnedPrefix(nextOrder, panelPins);
      savePanelOrder();
      savePanelPins();
      syncPanels();
      if (motionAllowed()) {
        applyPanelFlip(oldRects);
        motionStats.panelDrops += 1;
      }
    }
    if (landed && changed && motionAllowed()) {
      landed.setAttribute(ATTR.panelLanded, "");
      laterMotion(() => landed.removeAttribute(ATTR.panelLanded), 240);
    }
    return true;
  }

  /** 取消：行用现有 CSS 过渡回到自然位置，源行内容立即恢复，随后清理。 */
  function cancelPanelMotion() {
    const motion = panelMotion;
    if (!motion) {
      endPanelDrag();
      return;
    }
    const list = motion.list;
    draggingPanelId = null;
    panelMotion = null;
    clearPanelDragImage();
    for (const [, entry] of motion.entries) {
      entry.removeAttribute(ATTR.panelGhost);
      entry.style.transform = "";
    }
    laterMotion(() => {
      if (panelMotion || draggingPanelId !== null) return;
      list.removeAttribute(ATTR.panelSorting);
      for (const entry of list.querySelectorAll("[data-dsh-pin-draggable]")) {
        entry.style.transform = "";
        entry.style.transition = "";
        entry.style.willChange = "";
      }
    }, 300);
  }

  /**
   * 指针落在哪一行：按行中线决定插到前面还是后面；落在列表空白处算最后一行之后。
   * 拖动中的行本身不参与命中，避免出现「插到自己前面」的假目标。
   */
  function panelDropAt(list, clientY) {
    const entries = panelDragEntries(list).filter((item) => item.id !== draggingPanelId);
    if (entries.length === 0) return null;
    for (const item of entries) {
      const rect = item.entry.getBoundingClientRect();
      if (clientY < rect.top + rect.height / 2) {
        return { entry: item.entry, targetId: item.id, place: "before" };
      }
    }
    const last = entries[entries.length - 1];
    return { entry: last.entry, targetId: last.id, place: "after" };
  }

  /** 拖到列表上下边缘时自动滚动，长列表也能拖到看不见的位置。 */
  function scrollPanelList(list, clientY) {
    const rect = list.getBoundingClientRect();
    const edge = 24;
    if (clientY < rect.top + edge) list.scrollTop -= 10;
    else if (clientY > rect.bottom - edge) list.scrollTop += 10;
  }

  /** 放下：写顺序、按置顶前缀保留/清除标记，并立即重排。 */
  function commitPanelDrop(clientY) {
    const list = panelListElement();
    const draggedId = draggingPanelId;
    if (!list || draggedId === null) return;
    const drop = panelDropAt(list, clientY);
    if (drop === null) return;
    const liveIds = panelRows(list).map((entry) => entry.id);
    const base = basePanelIds().filter((id) => liveIds.includes(id));
    const order = normalizePanelOrder(panelOrder, liveIds, base);
    const next = planPanelDrop({ order, draggedId, targetId: drop.targetId, place: drop.place });
    if (sameArray(next, order)) return;
    panelOrder = next;
    panelPins = pinnedPrefix(next, panelPins);
    savePanelOrder();
    savePanelPins();
    syncPanels();
  }

  function workspaceRowIdFromTarget(target) {
    const node = target instanceof Element ? target : null;
    const row = node ? node.closest(SELECTOR.workspaceRow) : null;
    return row ? workspaceIdFromRowKey(row.getAttribute("data-row-key")) : null;
  }

  /**
   * 用户手动拖动工作区后，只保留仍在顺序最前面的连续置顶记录。
   * 被拖出置顶区的项取消置顶，顺序本身由宿主保存。
   */
  function reconcileWorkspacePins() {
    const order = workspaceOrder();
    const recordIds = workspaceRecords.map((record) => record.workspaceId);
    const keptIds = pinnedPrefix(order, recordIds);
    if (keptIds.length === recordIds.length) return false;
    const byId = new Map(workspaceRecords.map((record) => [record.workspaceId, record]));
    workspaceRecords = keptIds.map((id) => byId.get(id)).filter(Boolean);
    saveWorkspaceRecords();
    syncWorkspaceRows();
    return true;
  }

  /** 记录拖动前每个工作区组的位置，供松手后的 FLIP 使用。 */
  function recordWorkspaceDragRects() {
    workspaceDragRects = new Map();
    if (!motionAllowed()) return;
    const scroller = document.querySelector("[data-sidebar-scrollport]");
    const scrollTop = scroller?.scrollTop ?? 0;
    for (const row of document.querySelectorAll(SELECTOR.workspaceRow)) {
      const id = workspaceIdFromRowKey(row.getAttribute("data-row-key"));
      if (id === null) continue;
      const group = row.closest('[class*="groupSection"]') ?? row;
      workspaceDragRects.set(id, { top: group.getBoundingClientRect().top + scrollTop });
    }
  }

  /**
   * 工作区松手后的 FLIP：宿主已经按新顺序重排，这里让移动过的 groupSection
   * 从拖动前的位置滑到新位置。含展开会话的整组一起移动。
   */
  function applyWorkspaceSettle(oldRects) {
    if (!motionAllowed() || !(oldRects instanceof Map) || oldRects.size === 0) return;
    const scroller = document.querySelector("[data-sidebar-scrollport]");
    const scrollTop = scroller?.scrollTop ?? 0;
    const moving = [];
    for (const row of document.querySelectorAll(SELECTOR.workspaceRow)) {
      const id = workspaceIdFromRowKey(row.getAttribute("data-row-key"));
      if (id === null) continue;
      const old = oldRects.get(id);
      if (!old) continue;
      const group = row.closest('[class*="groupSection"]') ?? row;
      const delta = old.top - (group.getBoundingClientRect().top + scrollTop);
      if (Math.abs(delta) < 0.5) continue;
      group.style.transition = "none";
      group.style.transform = `translateY(${delta.toFixed(2)}px)`;
      group.setAttribute(ATTR.workspaceSettling, "");
      moving.push(group);
    }
    if (moving.length === 0) return;
    void document.body.offsetWidth;
    for (const group of moving) {
      group.style.transition = "transform 260ms cubic-bezier(0.22, 1.18, 0.36, 1)";
      group.style.transform = "";
    }
    motionStats.workspaceSettles += 1;
    laterMotion(() => {
      if (draggingWorkspaceId !== null) return;
      for (const group of moving) {
        group.removeAttribute(ATTR.workspaceSettling);
        group.style.transition = "";
        group.style.transform = "";
        group.style.willChange = "";
      }
    }, 300);
  }

  /**
   * 宿主 drop 是异步 RPC，dragend 时顺序可能还没落定。等顺序变化（或超时）
   * 后再调和置顶记录，期间继续让自愈静默。
   */
  async function settleWorkspaceDrag(startOrder) {
    let order = workspaceOrder();
    for (let step = 0; step < 30 && sameArray(order, startOrder); step += 1) {
      await new Promise((resolve) => setTimeout(resolve, 60));
      order = workspaceOrder();
    }
    const oldRects = workspaceDragRects;
    workspaceDragRects = new Map();
    try {
      reconcileWorkspacePins();
      applyWorkspaceSettle(oldRects);
    } finally {
      workspaceRestoreSuppressUntil = Date.now() + 500;
      void restorePinnedPrefix();
    }
  }

  function focusPanelRow(panelId) {
    const list = panelListElement();
    if (!list) return;
    const row = panelRows(list).find((entry) => entry.id === panelId)?.row;
    if (row && typeof row.focus === "function") row.focus({ preventScroll: true });
  }

  function focusWorkspaceRow(workspaceId) {
    const row = document.querySelector(`[data-row-key="workspace:${CSS.escape(workspaceId)}"]`);
    if (row && typeof row.focus === "function") row.focus({ preventScroll: true });
  }

  function panelLabel(panelId) {
    const list = panelListElement();
    if (!list) return "";
    const row = panelRows(list).find((entry) => entry.id === panelId)?.row;
    return row?.getAttribute("aria-label") ?? "";
  }

  /** 键盘上移/下移面板：与拖动共用顺序与置顶前缀规则。 */
  function movePanelByKeyboard(panelId, delta) {
    if (draggingPanelId !== null) return false;
    const list = panelListElement();
    if (!list) return false;
    const liveIds = panelRows(list).map((entry) => entry.id);
    const base = basePanelIds().filter((id) => liveIds.includes(id));
    const order = normalizePanelOrder(panelOrder, liveIds, base);
    const next = movePanelByStep(order, panelId, delta);
    if (next === null) return false;
    panelOrder = next;
    panelPins = pinnedPrefix(next, panelPins);
    savePanelOrder();
    savePanelPins();
    syncPanels();
    focusPanelRow(panelId);
    toast(tr(delta < 0 ? "toast.movedUp" : "toast.movedDown", { title: panelLabel(panelId) }));
    return true;
  }

  /** 键盘上移/下移工作区：一次 insertBefore，随后同样调和置顶记录。 */
  async function moveWorkspaceByKeyboard(workspaceId, delta) {
    if (workspaceMoveBusy || draggingWorkspaceId !== null) return false;
    if (typeof workspacesService.insertBefore !== "function") return false;
    const order = workspaceOrder();
    const index = order.indexOf(workspaceId);
    const nextIndex = index + delta;
    if (index === -1 || nextIndex < 0 || nextIndex >= order.length) return false;
    const beforeId = delta < 0 ? order[index - 1] : order[index + 2];
    const title = workspaceTitles().get(workspaceId) || workspaceId;
    workspaceMoveBusy = true;
    workspaceRestoreSuppressUntil = Date.now() + 5000;
    try {
      await workspacesService.insertBefore(workspaceId, beforeId);
      reconcileWorkspacePins();
      syncWorkspaceRows();
      focusWorkspaceRow(workspaceId);
      toast(tr(delta < 0 ? "toast.movedUp" : "toast.movedDown", { title }));
      return true;
    } catch (error) {
      lastError = String((error && error.message) || error);
      toast(tr("toast.failed", { message: lastError }), "error");
      return false;
    } finally {
      workspaceMoveBusy = false;
      workspaceRestoreSuppressUntil = Date.now() + 250;
      void restorePinnedPrefix();
    }
  }

  // ── DOM 事件与观察 ───────────────────────────────────────────────

  /**
   * 坐标兜底命中：某些主题 / 第三方插件（例如自绘侧栏、悬浮遮罩）会在图钉上方
   * 盖一层透明元素，`event.target` 就不再是图钉本身。这里按点击坐标反查图钉，
   * 只要落点在图钉矩形内就当作命中，保证「看得见的图钉一定点得到」。
   * @param {MouseEvent} event 点击/按下事件。
   * @returns {Element | null} 命中的图钉或其指示器。
   */
  function pinAtPoint(event) {
    const x = event.clientX;
    const y = event.clientY;
    if (!Number.isFinite(x) || !Number.isFinite(y) || (x === 0 && y === 0)) return null;
    for (const node of document.querySelectorAll(`[${ATTR.pin}], [${ATTR.marker}]`)) {
      const rect = node.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return node;
    }
    return null;
  }

  function resolvePinTarget(event) {
    const target = event.target instanceof Element ? event.target : null;
    const direct = target ? target.closest(`[${ATTR.pin}], [${ATTR.marker}]`) : null;
    return direct ?? pinAtPoint(event);
  }

  function onClick(event) {
    const button = resolvePinTarget(event);
    if (!button) return;
    // 阻止行自身的点击/展开折叠/选择逻辑。
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    const pinKind = button.getAttribute(ATTR.pin) || button.getAttribute(ATTR.marker);
    if (pinKind === "workspace") {
      const id =
        button.getAttribute(ATTR.workspaceId) ||
        workspaceIdFromRowKey(button.closest(SELECTOR.workspaceRow)?.getAttribute("data-row-key"));
      if (id) {
        const row = button.closest(SELECTOR.workspaceRow);
        const realButton = row?.querySelector('[data-dsh-pin="workspace"]') ?? button;
        void toggleWorkspace(id, realButton);
      }
    } else if (pinKind === "panel") {
      const id = button.getAttribute(ATTR.panelId);
      if (id) togglePanel(id);
    }
  }

  function onPointerDown(event) {
    const button = resolvePinTarget(event);
    if (!button) return;
    event.stopPropagation();
    event.stopImmediatePropagation();
  }

  function onDragStart(event) {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    // 图钉与行内按钮不启动拖动（原生拖拽从按钮上开始也不该带走整行）。
    if (target.closest(`[${ATTR.pin}], [${ATTR.marker}]`)) {
      event.preventDefault();
      return;
    }
    const workspaceId = workspaceRowIdFromTarget(target);
    if (workspaceId !== null) {
      draggingWorkspaceId = workspaceId;
      workspaceDragStartOrder = workspaceOrder();
      recordWorkspaceDragRects();
      // 拖动期间与结束后的一小段时间都别纠偏，等宿主把顺序落定。
      workspaceRestoreSuppressUntil = Date.now() + 5000;
      return;
    }
    // 原生 DnD 的 dragstart 触发在 draggable 元素上：新版是 panelEntry，
    // 而不是里面的 button.panelRow。两种形态都认。
    const entryHost = target.closest('[class*="panelEntry"]');
    const row =
      target.closest(SELECTOR.panelRow) ??
      (entryHost ? entryHost.querySelector(SELECTOR.panelRow) : null);
    if (!row || row.hasAttribute("aria-haspopup")) return;
    const list = panelListElement();
    if (!list || !list.contains(row)) return;
    const panelId = readPanelId(row);
    if (panelId === null) return;
    const entry = pinEntryOf(list, row);
    if (!entry) return;
    const usesMotion = motionAllowed();
    const dragImage = usesMotion ? createPanelDragImage(entry) : null;
    draggingPanelId = panelId;
    if (!usesMotion) {
      entry.setAttribute(ATTR.panelDragSource, panelId);
    } else {
      /*
       * WebKit 会在 dragstart 里改动拖拽源（隐藏内容、加 transform）时取消拖动。
       * 等 dragstart 返回后的下一个任务再进入让位状态；Chrome 也不受影响。
       */
      laterMotion(() => {
        if (draggingPanelId !== panelId || panelMotion) return;
        startPanelMotion(list, entry, panelId);
        clearPanelDropMarks();
      }, 0);
    }
    try {
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", `dsh-pin-panel:${panelId}`);
      if (usesMotion && dragImage) {
        // hotspot 放在影像下缘下方 12px：影像浮在指针上方，不遮住空槽。
        event.dataTransfer.setDragImage(
          dragImage.node,
          Math.round(dragImage.width / 2),
          dragImage.height + 12,
        );
      }
    } catch {
      /* 某些环境下 dataTransfer 只读；拖动本身仍可用 */
    }
  }

  function onDragOver(event) {
    if (draggingPanelId === null) return;
    const list = panelListElement();
    const target = event.target instanceof Element ? event.target : null;
    if (!list || !target || !list.contains(target)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    if (panelMotion) {
      clearPanelDropMarks();
      scrollPanelList(list, event.clientY);
      updatePanelMotion(event.clientY);
      return;
    }
    clearPanelDropMarks();
    const drop = panelDropAt(list, event.clientY);
    if (drop) drop.entry.setAttribute(ATTR.panelDrop, drop.place);
    scrollPanelList(list, event.clientY);
  }

  function onDrop(event) {
    if (draggingPanelId === null) return;
    const list = panelListElement();
    const target = event.target instanceof Element ? event.target : null;
    if (!list || !target || !list.contains(target)) return;
    event.preventDefault();
    if (panelMotion) {
      finishPanelMotionDrop();
      return;
    }
    commitPanelDrop(event.clientY);
    endPanelDrag();
  }

  function onDragEnd() {
    if (draggingPanelId !== null) {
      if (panelMotion) cancelPanelMotion();
      else endPanelDrag();
    }
    if (draggingWorkspaceId !== null) {
      const startOrder = workspaceDragStartOrder;
      draggingWorkspaceId = null;
      workspaceDragStartOrder = [];
      // 拖了很久才松手时，dragstart 设的抑制窗口可能已经过期；补一段时间，
      // 避免拖拽刚放下、宿主顺序还没落定就被置顶自愈拉回去。
      workspaceRestoreSuppressUntil = Date.now() + 5000;
      void settleWorkspaceDrag(startOrder);
    }
  }

  function onKeyDown(event) {
    if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    if (target.closest('input, textarea, select, [contenteditable="true"]')) return;
    const delta = event.key === "ArrowUp" ? -1 : 1;
    const panelRow = target.closest(SELECTOR.panelRow);
    if (panelRow) {
      const list = panelListElement();
      if (!list || !list.contains(panelRow) || panelRow.hasAttribute("aria-haspopup")) return;
      const panelId = readPanelId(panelRow);
      if (panelId === null) return;
      event.preventDefault();
      event.stopPropagation();
      movePanelByKeyboard(panelId, delta);
      return;
    }
    const workspaceId = workspaceRowIdFromTarget(target);
    if (workspaceId !== null) {
      event.preventDefault();
      event.stopPropagation();
      void moveWorkspaceByKeyboard(workspaceId, delta);
    }
  }

  let hidePanelTimer = null;

  function onPointerOver(event) {
    if (draggingPanelId !== null) {
      hidePanelTip();
      return;
    }
    const list = panelListElement();
    if (!list || !(event.target instanceof Element)) {
      hidePanelTip();
      return;
    }
    const button = event.target.closest(`[${ATTR.pin}="panel"]`);
    if (button) {
      clearHideTimer();
      button.setAttribute(ATTR.panelButtonVisible, "true");
      hidePanelTip();
      return;
    }
    const row = event.target.closest(SELECTOR.panelRow);
    if (!row) {
      hidePanelTip();
      return;
    }
    showPanelTip(row);
    if (row.hasAttribute("aria-haspopup")) return;
    const id = readPanelId(row);
    if (id !== null) showPanelButton(list, id);
  }

  function onPointerOut(event) {
    const list = panelListElement();
    if (!list || !(event.target instanceof Element)) return;
    const row = event.target.closest(SELECTOR.panelRow);
    const button = event.target.closest(`[${ATTR.pin}="panel"]`);
    if (!row && !button) return;
    const related = event.relatedTarget;
    if (related instanceof Node) {
      if (row?.contains(related) || button?.contains(related)) return;
      if (row && related instanceof Element && related.closest(`[${ATTR.pin}="panel"]`)) return;
      if (button && related instanceof Element && related.closest(SELECTOR.panelRow)) return;
    }
    clearHideTimer();
    hidePanelTimer = setTimeout(() => {
      hidePanelTimer = null;
      hidePanelButtons(list, null);
    }, 120);
    const nextRow = related instanceof Element ? related.closest(SELECTOR.panelRow) : null;
    if (!nextRow) hidePanelTip();
  }

  function onFocusIn(event) {
    const list = panelListElement();
    if (!list || !(event.target instanceof Element)) return;
    const row = event.target.closest(SELECTOR.panelRow);
    if (!row) return;
    showPanelTip(row);
    if (row.hasAttribute("aria-haspopup")) return;
    const id = readPanelId(row);
    if (id !== null) showPanelButton(list, id);
  }

  const observer = new MutationObserver(() => {
    schedule();
  });

  let scheduled = null;
  function schedule() {
    if (scheduled !== null) return;
    scheduled = setTimeout(() => {
      scheduled = null;
      try {
        syncPanelSection();
        syncWorkspaceRows();
        syncPanels();
      } catch (error) {
        lastError = String((error && error.stack) || error);
        /* 一次同步失败不致命，下一次 DOM 变更会重试 */
      }
      // DOM 同步之外单独纠偏：新工作区插入后把置顶项拉回最前。
      void restorePinnedPrefix();
    }, OBSERVE_DEBOUNCE_MS);
  }

  function attach() {
    document.addEventListener("click", onClick, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("mousedown", onPointerDown, true);
    document.addEventListener("pointerover", onPointerOver);
    document.addEventListener("pointerout", onPointerOut);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("dragstart", onDragStart, true);
    document.addEventListener("dragover", onDragOver, true);
    document.addEventListener("drop", onDrop, true);
    document.addEventListener("dragend", onDragEnd, true);
    document.addEventListener("keydown", onKeyDown, true);
    observer.observe(document.body, { childList: true, subtree: true });
    schedule();

    let unsubscribe = null;
    try {
      if (workspacesService.list && typeof workspacesService.list.subscribe === "function") {
        // 置顶项被挤下去时立刻纠偏（不经 120ms 的 DOM 防抖），减少「新工作区闪在最上面」。
        unsubscribe = workspacesService.list.subscribe(() => {
          schedule();
          void restorePinnedPrefix();
        });
      }
    } catch {
      /* 没有订阅能力也不影响按钮刷新 */
    }

    const onResize = () => {
      hidePanelTip();
      schedule();
    };
    window.addEventListener("resize", onResize);
    document.addEventListener("scroll", hidePanelTip, true);

    return () => {
      observer.disconnect();
      if (scheduled !== null) {
        clearTimeout(scheduled);
        scheduled = null;
      }
      clearHideTimer();
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("mousedown", onPointerDown, true);
      document.removeEventListener("pointerover", onPointerOver);
      document.removeEventListener("pointerout", onPointerOut);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("dragstart", onDragStart, true);
      document.removeEventListener("dragover", onDragOver, true);
      document.removeEventListener("drop", onDrop, true);
      document.removeEventListener("dragend", onDragEnd, true);
      document.removeEventListener("keydown", onKeyDown, true);
      endPanelDrag();
      clearMotionTimers();
      workspaceDragRects = new Map();
      draggingWorkspaceId = null;
      workspaceDragStartOrder = [];
      workspaceRestoreSuppressUntil = 0;
      window.removeEventListener("resize", onResize);
      document.removeEventListener("scroll", hidePanelTip, true);
      hidePanelTip();
      if (typeof unsubscribe === "function") {
        try {
          unsubscribe();
        } catch {
          /* ignore */
        }
      }
      restorePanelSection();
      for (const node of document.querySelectorAll(
        `[${ATTR.pin}], [${ATTR.marker}], [${ATTR.toast}]`,
      )) {
        node.remove();
      }
      for (const row of document.querySelectorAll("[data-dsh-pin-tooltip]")) {
        row.removeAttribute("title");
        row.removeAttribute("data-dsh-pin-tooltip");
      }
      for (const node of document.querySelectorAll("[data-dsh-pin-glyph-hidden]")) {
        node.style.removeProperty("display");
        node.removeAttribute("data-dsh-pin-glyph-hidden");
      }
      for (const group of document.querySelectorAll(`[${ATTR.workspaceSettling}]`)) {
        group.removeAttribute(ATTR.workspaceSettling);
        group.style.transition = "";
        group.style.transform = "";
        group.style.willChange = "";
      }
      for (const entry of document.querySelectorAll("[data-dsh-pin-draggable]")) {
        entry.removeAttribute("draggable");
        entry.removeAttribute("data-dsh-pin-draggable");
      }
      for (const row of document.querySelectorAll("[data-dsh-pin-draggable-row]")) {
        row.removeAttribute("draggable");
        row.removeAttribute("data-dsh-pin-draggable-row");
      }
      for (const list of document.querySelectorAll(`[${ATTR.panelList}]`)) {
        list.removeAttribute(ATTR.panelList);
        if (list.hasAttribute("data-dsh-pin-positioned")) {
          list.style.position = "";
          list.removeAttribute("data-dsh-pin-positioned");
        }
      }
      try {
        delete window.__dshPin;
      } catch {
        /* ignore */
      }
      document.getElementById(STYLE_ID)?.remove();
    };
  }

  // 测试/诊断钩子（只读为主，不参与任何业务逻辑）。
  try {
    window.__dshPin = {
      get workspaceRecords() {
        return workspaceRecords;
      },
      get panelPins() {
        return panelPins;
      },
      get panelOrder() {
        return panelOrder;
      },
      get panelSectionCollapsed() {
        return panelSectionCollapsed;
      },
      get panelSectionHeight() {
        return panelSectionHeight;
      },
      get sidebarLayout() {
        return sidebarLayout;
      },
      setSidebarLayout(value) {
        setSidebarLayout(value);
      },
      workspaceOrder,
      resync() {
        syncPanelSection();
        syncWorkspaceRows();
        syncPanels();
        void restorePinnedPrefix();
      },
      /** 手动触发一次置顶顺序纠偏（返回结果 promise，测试用）。 */
      reassertPins() {
        return restorePinnedPrefix();
      },
      get panelMotionActive() {
        return panelMotion !== null;
      },
      get motionStats() {
        return { ...motionStats };
      },
      get lastError() {
        return lastError;
      },
      get serviceAvailable() {
        return workspacesService !== undefined && workspacesService !== null;
      },
    };
  } catch {
    /* ignore */
  }

  // ── 设置分区 ──────────────────────────────────────────────────────

  const LAYOUT_OPTIONS = [
    { value: "stacked", title: "settings.optionStacked", desc: "settings.optionStackedDesc" },
    { value: "columns-icons", title: "settings.optionIcons", desc: "settings.optionIconsDesc" },
    { value: "columns-labels", title: "settings.optionLabels", desc: "settings.optionLabelsDesc" },
  ];

  /** 设置卡片里的三张小示意图（纯 SVG，跟随文字色）。 */
  function layoutMiniDiagram(h, mode) {
    const bar = (key, x, y, width, height, opacity) =>
      h("rect", { key, x, y, width, height, rx: 2, fill: "currentColor", opacity });
    const frame = h("rect", {
      key: "frame",
      x: 0.5,
      y: 0.5,
      width: 75,
      height: 65,
      rx: 5,
      fill: "none",
      stroke: "currentColor",
      strokeOpacity: 0.24,
    });
    const lines = (x, width, startY) =>
      [0, 1, 2, 3].map((index) => bar(`row-${index}`, x, startY + index * 9, width, 4, 0.12));
    if (mode === "stacked") {
      return h("svg", { viewBox: "0 0 76 66", role: "presentation", "aria-hidden": "true" }, [
        frame,
        bar("block", 6, 6, 64, 16, 0.2),
        ...lines(6, 64, 29),
      ]);
    }
    const columnWidth = mode === "columns-icons" ? 14 : 30;
    const items = [0, 1, 2].map((index) =>
      h("g", { key: `item-${index}` }, [
        bar(`dot-${index}`, 6, 9 + index * 12, 10, 10, 0.22),
        mode === "columns-labels" ? bar(`label-${index}`, 20, 12 + index * 12, 8, 4, 0.14) : null,
      ]),
    );
    return h("svg", { viewBox: "0 0 76 66", role: "presentation", "aria-hidden": "true" }, [
      frame,
      ...items,
      h("path", {
        key: "divider",
        d: `M${6 + columnWidth + 4} 4V62`,
        stroke: "currentColor",
        strokeOpacity: 0.18,
      }),
      ...lines(6 + columnWidth + 8, 64 - columnWidth - 4, 9),
    ]);
  }

  /**
   * 注册设置里的「侧栏布局」分区：与 dsh-better-sidebar 的「侧边卡片」同级。
   * 只用客户端 slot，不新增宿主 RPC；偏好写 localStorage 后立刻重排侧栏。
   */
  function registerSettingsSection() {
    if (typeof require !== "function" || !ctx.slots) return;
    let React = null;
    try {
      React = require("react");
    } catch {
      return;
    }
    if (React === null || typeof React.createElement !== "function") return;
    const h = React.createElement;

    function LayoutNavIcon({ size }) {
      return h(
        "svg",
        {
          width: size,
          height: size,
          viewBox: "0 0 16 16",
          fill: "none",
          "aria-hidden": "true",
          focusable: "false",
        },
        [
          h("rect", {
            key: "frame",
            x: 2.4,
            y: 3.2,
            width: 11.2,
            height: 9.6,
            rx: 1.8,
            stroke: "currentColor",
            strokeWidth: 1.3,
          }),
          h("path", {
            key: "split",
            d: "M6.2 3.2v9.6",
            stroke: "currentColor",
            strokeWidth: 1.3,
          }),
        ],
      );
    }

    function SidebarLayoutSection() {
      const [selected, setSelected] = React.useState(() => sidebarLayout);
      const choose = (value) => {
        setSelected(value);
        setSidebarLayout(value);
      };
      const choices = LAYOUT_OPTIONS.map((option) =>
        h(
          "button",
          {
            key: option.value,
            type: "button",
            role: "radio",
            "aria-checked": selected === option.value ? "true" : "false",
            "data-selected": selected === option.value ? "true" : "false",
            className: "dsh-pin-settings-choice",
            onClick: () => choose(option.value),
          },
          [
            h("span", { key: "mini", className: "dsh-pin-settings-mini" }, layoutMiniDiagram(h, option.value)),
            h("span", { key: "title", className: "dsh-pin-settings-choice-title" }, tr(option.title)),
            h("span", { key: "desc", className: "dsh-pin-settings-choice-desc" }, tr(option.desc)),
          ],
        ),
      );
      return h("div", { className: "dsh-pin-settings" }, [
        h("h2", { key: "title", className: "dsh-pin-settings-title" }, tr("settings.title")),
        h("p", { key: "intro", className: "dsh-pin-settings-intro" }, tr("settings.intro")),
        h("div", { key: "card", className: "dsh-pin-settings-card" }, [
          h("div", { key: "group-title", className: "dsh-pin-settings-row-title" }, tr("settings.groupTitle")),
          h("div", { key: "group-desc", className: "dsh-pin-settings-row-desc" }, tr("settings.groupDesc")),
          h(
            "div",
            {
              key: "choices",
              className: "dsh-pin-settings-choices",
              role: "radiogroup",
              "aria-label": tr("settings.groupTitle"),
            },
            choices,
          ),
          h("p", { key: "hint", className: "dsh-pin-settings-hint" }, tr("settings.hint")),
        ]),
      ]);
    }

    try {
      ctx.slots.inject("settings.section.icon", () =>
        ctx.slots.register(
          {
            name: "settings.section.icon",
            id: "sidebar-layout",
            order: 110,
            label: () => tr("settings.nav"),
          },
          LayoutNavIcon,
        ),
      );
      ctx.slots.inject("settings.section", () =>
        ctx.slots.register(
          {
            name: "settings.section",
            id: "sidebar-layout",
            order: 110,
            label: () => tr("settings.nav"),
          },
          SidebarLayoutSection,
        ),
      );
    } catch (error) {
      lastError = String((error && error.message) || error);
    }
  }

  registerSettingsSection();

  ctx.effect(() => attach(), "dsh-pin: sidebar pins");
}

const inject = ["locale", "slots", "workspaces"];

function apply(ctx) {
  install(ctx);
}
