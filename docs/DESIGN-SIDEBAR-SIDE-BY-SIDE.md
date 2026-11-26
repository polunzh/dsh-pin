# 侧栏并排布局设计

## 背景

插件区当前固定在侧栏顶部、工作区上方（`DESIGN-TOP-PLUGIN-SECTION.md`）。工作区数量到十几个时，插件区虽然只占两三行，仍会把工作区往下推。

用户要的是同一份侧栏数据、两种摆法：保持现状，或把插件区拆成单独一列、工作区放到它右边；由设置在两者之间切换，都支持。

设计图：[design-mockups/sidebar-layout-setting.html](design-mockups/sidebar-layout-setting.html)

## 目标

- 设置里新增「侧栏布局」分区，一个选择、三种摆法：`上下堆叠`（默认，现状）、`并排 · 图标`、`并排 · 文字`。
- 并排时不复制任何列表：仍是宿主那份 `nav[class*="panelList"]` 和工作区 DOM，只改它们所在的网格位置。
- 两种并排用固定的插件栏宽度：图标 44px、文字 160px；选哪种由用户决定，不再按侧栏宽度自动切换。
- 面板置顶、工作区置顶、折叠插件区、rail 模式、宿主重渲染后的自愈全部保持。
- 契约不满足或插件卸载时，侧栏精确回到上下堆叠。

## 非目标

- 不做并排时的分栏拖拽（插件栏宽度由侧栏宽度自动决定，见下）。
- 不改宿主侧栏宽度、不改 DSH 自带设置。
- 不把偏好同步到远端 profile；与现有面板顺序、折叠状态一致，只存本机浏览器。

## 设置项

导航里新增与「侧边卡片」同级的分区「侧栏布局」（`settings.section`，id `sidebar-layout`，order 110，图标用分栏矩形）。

> 「侧边卡片」是 dsh-better-sidebar 自己的分区，DSH 的 `settings.section` 槽位没有子分区机制，其他插件不能往里加内容。同级入口是插件能做到的、视觉上等价的位置。

分区内容：

- 标题「侧栏布局」，一句说明：插件区在侧栏里的摆法；改完立即生效，只记在这台浏览器。
- 一张卡片，行标题「插件区排列」，三个带缩略图的单选卡：
  - 上下堆叠 —— 插件在上，工作区在下（默认）。
  - 并排 · 图标 —— 插件收成 44px 图标列，悬停出名字。
  - 并排 · 文字 —— 插件列 160px 带名称。
- 卡片底部一行说明：「并排 · 文字」占 160px，侧栏拖到 400px 以上再用，否则工作区标题会被压短。

选择立即写入 `dsh-pin.sidebar-layout.v1`（`stacked` / `columns`），并广播 `dsh-pin:layout` 事件，侧栏即时重排。设置页只是这份偏好的读写界面，不再有第二处开关。

## 并排形态

侧栏内容宽 = 侧栏宽 − 16px（侧栏 264–420px，默认 280）。

| 模式 | 插件栏 | 工作区栏 | 280px 侧栏下的工作区 | 420px 侧栏下的工作区 |
|---|---|---|---|---|
| 并排 · 图标 | 44px | 内容宽 − 53 | 211px | 351px |
| 并排 · 文字 | 160px | 内容宽 − 169 | 95px（标题压短，不推荐） | 235px（接近今天的 264） |

硬约束记录：工作区行固定吃 40px（内边距 18 + 图标 16 + 间距 6），悬停时动作区再吃 78px。280px 里选「并排 · 文字」，标题净宽只剩 55px、悬停时被动作区盖住，所以这个组合只在宽侧栏下成立；设置里用一行说明讲清楚，不做隐藏限制。另：并排时把面板行右侧为宿主 unpin 预留的 38px 收到 26px（原生 unpin 本来就被隐藏），让 160px 的插件列能放下「插件」「自动化任务」这类名字。

并排时插件区不再限高、不再显示高度拖拽条：工作区才是纵向压力的来源，插件列按内容高度排，页面继续由 `scrollArea` 滚动。折叠箭头属于上下堆叠：并排时标题隐藏、列表常驻，否则收起后只剩一条空列加一个箭头；折叠状态保留，切回堆叠时照旧生效。

## DOM 策略

不改宿主的 `display` 与滚动模型，只加一个属性和一个 CSS 变量：

1. 在 `scrollArea`（`[data-sidebar-scrollport]`）上写 `data-dsh-pin-panel-layout="columns"` 与 `--dsh-pin-plugin-col: 44px|120px`。
2. 用属性选择器改网格：
   - `scrollArea`：`grid-template-columns: 4px var(--dsh-pin-plugin-col) 9px minmax(0,1fr) calc(var(--dsh-sidebar-inline-padding) - 2px)`。
   - 插件区外壳（已有 `[data-dsh-pin-panel-section]`）：`grid-column: 2; grid-row: 2`。
   - 宿主工作区 `div[class*="regionArea"]`：`grid-column: 4; grid-row: 2 / span 3`。
3. `并排 · 图标`（44px）时：标题、计数与折叠箭头都隐藏，面板图钉隐藏（与宿主 rail 一致）、行内容居中；外壳、行和图标盒都 `overflow:hidden`，图标盒钉成 16×16。第三方插件在图标旁边画的角标/计数（未读数、99+）和挂到行按钮上的计时器（dsh-todo 的番茄倒计时 `span.todo-row-timer`）会把 44px 撑破，所以逐行把图标里「不含 svg 的叶子节点」隐藏（`data-dsh-pin-glyph-hidden` 标记，切走时复原），并把行/`panelEntry` 上除图标、标题、注入图钉之外的子节点一律 `display:none`，只留 Logo；纯文字当 Logo 的插件不动。图标列没有文字，悬停用自绘 `.dsh-pin-tip` tooltip 显示插件名（定位在插件列右缘，`pointer-events:none`，指针离开/滚动/切换布局即隐藏），不再依赖原生 `title`。`并排 · 文字`（160px）保持宿主原有行排版，仍用原生 `title` 补被截断的名字。
4. 只写一个属性加一个自定义属性，React 不管这两者，重渲染不会抹掉；宿主重建 `scrollArea` 时由现有 `MutationObserver` 重新同步。切回上下堆叠 = 删掉这两个东西，宿主网格按自己的 CSS 复原。

不满足契约（找不到工作区分支、`scrollArea` 结构变化、rail 模式）时不进入并排：沿用现有的 `restorePanelSection()` 回退。

## 状态与兼容性

- 新键：`dsh-pin.sidebar-layout.v1`（`stacked` | `columns-icons` | `columns-labels`），无值按 `stacked`；旧值或非法值一律按 `stacked`。
- 现有键不变：`dsh-pin.panel-section.v1`、`dsh-pin.panel-section-height.v1`、`dsh-pin.panels.v1`、工作区置顶记录。
- 并排时 `panel-section-height` 不生效（高度拖拽条隐藏），切回上下堆叠后原值照旧恢复。
- 宿主进入 rail（侧栏 56px）时移除外层属性，按宿主原生图标列表显示；重新展开后按偏好恢复。
- 偏好是本机浏览器级别，不随 profile 同步；卸载插件时移除属性、样式与设置分区。

## 设置分区实现

- 客户端 `require("react")`（与其他插件一致），用 `ctx.slots.inject("settings.section")` + `settings.section.icon` 注册。
- 分区是纯客户端组件：读 localStorage、写 localStorage、派发事件；不新增宿主 RPC、不改 `lib/index.js`。
- 文案走现有 `DICTIONARIES`（zh / en），随 `ctx.locale` 切换。

## 风险

- 宿主的滚轮接力（`scroll-handoff`）监听 `scrollArea`；并排不改它的滚动容器与行结构，只挪列，行为应保持不变——需在 lab 里实测滚动手感。
- `regionArea` 跨列后，宿主自己的 scroll-state 容器查询仍以 `scrollArea` 为容器，不依赖列位置。
- 工作区行宽降到 211px（280 侧栏）时，标题与悬停动作区要复测到不重叠；这也是选 44px 图标栏的原因。
- 宿主大版本升级可能改 `regionArea` 类名或网格：选择器沿用 `[class*="regionArea"]` 这类哈希无关写法，失效即回退上下堆叠。

## 验收标准

- 设置导航出现「侧栏布局」，与「侧边卡片」同级；三个选项各有缩略图，当前项有选中态，选择后侧栏立即重排、刷新后保持。
- `并排 · 图标 @280`：插件栏 44px 只显示图标，工作区 211px，标题不被悬停动作区吞掉。
- `并排 · 文字 @420`：插件栏 160px 显示完整标签，工作区 235px。
- 图标列只显示 Logo：注入一个 99+ 角标后角标不可见、列不溢出；悬停任意面板行出现名称 tooltip，离开消失，切到文字档角标复原。
- `并排 · 文字 @280`：允许选择，但工作区只剩 95px，标题按预期截断。
- 1140px 以下视口/rail 状态不进入并排。
- 面板置顶、工作区置顶、折叠插件区（堆叠态）、拖动高度（堆叠态）等现有行为不变。
- 切回「上下堆叠」后 DOM 与坐标还原到改造前；插件卸载后无残留属性、样式与设置分区。
