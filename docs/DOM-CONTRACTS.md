# dsh-pin DOM 契约（侧边栏）

> 面向 `dsh-pin` 实现者的浏览器侧 DOM/React 契约说明。所有结论均在 scratch 实例
> `http://127.0.0.1:3091`（profile `pin-lab`）+ headless Chrome CDP 上实测，测量时间
> 2026-11-07 13:43–14:05（Asia/Shanghai）。可复跑的断言脚本见 `test/e2e/run.mjs`。

## 0. TL;DR（给实现者的 7 条硬结论）

1. **选择器稳定**：`nav[class*="panelList"]`、`button[class*="panelRow"]`（需排除
   `[aria-haspopup]` 的 More）、`[data-row-key^="workspace:"]`、`[data-row-key^="session:"]`
   在本版本稳定；类名前缀 `kB3qhq_`/`JoiKIa_` 是 CSS Modules 哈希，**不要**直接依赖。
2. **panel id 只能靠 React fiber 取**：从 `button[class*="panelRow"]` 的
   `__reactFiber$*` 向上找第 3 层 `PanelRow`，`memoizedProps.id` 可用（见 §4 的
   `getFiberProps`，用谓词匹配而不是组件名，避免压缩后名字变化）。
3. **React 不会在普通重渲染时还原你手动移动的面板行 DOM 顺序**（切换面板、折叠/展开、
   改窗口大小都不还原，节点复用）。因此“置顶面板”必须由插件自己保持顺序；面板行被
   React 卸载/重挂（如面板注册变化）后顺序会回到应用状态顺序，需要重新应用。
4. **workspace 置顶不要靠 DOM 顺序**：workspace 组在 rail 折叠/展开时会整棵卸载重挂，
   DOM 顺序会被应用 state 顺序覆盖。必须用宿主 API（`workspaces.insertBefore`，当前
   实现如此）。
5. **侧栏折叠成 56px rail 时**：panel 行**不卸载**（同一 `nav` 节点、行 36×36、标题 span
   被移除）；workspace 行**全部卸载**（`wsRows=0`）。所以注入的 workspace 按钮/标记
   在折叠后消失、展开后必须重新注入；panel 的绝对定位按钮需要随 `nav.clientWidth`
   变化隐藏/重算坐标。
6. **注入节点用 `data-*` 表达状态**：React 会重写 `className`（实测：手动加的 class
   在一次面板切换后丢失），但不会清除它不管理的 `data-*` 属性；行内追加的按钮在
   普通重渲染中存活（同一 DOM 节点），随行卸载而消失。
7. **新建工作区会插到持久顺序最前面**：`dsh-workspace` 的 `create` 源码注释写明
   "A newly created workspace is prepended to the durable registry order"，客户端
   `ClientWorkspaceModel.upsert` 同样把新行放在 `items[0]`。因此「置顶」不能只在点击时
   移动一次：顺序变化后必须把置顶项重新拉回最前（`planPinRestore`），否则新工作区会
   出现在置顶项上面。宿主顺序是唯一事实来源，插件只按置顶记录纠偏。

## 1. 环境与版本

| 项 | 值 |
| --- | --- |
| DSH 客户端 | 0.2.2-rc.1-c59d10a（`dsh-client-ui-sidebar` / `dsh-client-ui-workspace` / `dsh-client-ui-layout`） |
| 浏览器 | HeadlessChrome 156（CDP `http://127.0.0.1:9222`，user-data-dir `/tmp/pin-chrome`） |

> 说明：本文记录的 scratch 实例、headless Chrome 和 `~/.dsh/profiles/pin-lab` 都是开发期临时实验环境，实验结束后已清理。
> 复跑方法见 `README.md` 的「开发 / E2E」一节：新建一个含 `dsh-pin` 的 profile，`dsh --profile <name> --no-open --port 3091` 启动，
> 再起 headless Chrome 的 CDP，然后 `DSH_PIN_LAB_URL=… node test/e2e/run.mjs`。
| 视口 | 1600×1000（`Emulation.setDeviceMetricsOverride`，DPR 1） |
| 平台属性 | Web 模式，`<html>` 上**没有** `data-platform`（macOS 桌面壳才会是 `darwin`；这会影响折叠宽度行为，见 §6） |
| scratch 实例 | `http://127.0.0.1:3091`，token 会随实例重启变化 → 用 `DSH_PIN_LAB_URL` 覆盖 |

> **面板数量是动态的**：测量时 scratch profile 里注册了 5 个面板（`plugins`、`schedules`
> 以及另外 3 个插件面板 `token-stats`/`sticky-notes`/`recall`）。写选择器/断言时不要
> 硬编码面板数或 `aria-label` 文案；用 fiber 的 `props.id` 做身份。

## 2. 选择器表

| 目标 | 选择器 | 备注 |
| --- | --- | --- |
| 侧栏根 | `[class*="kB3qhq_root"]` | 宽 280px；折叠时加 `kB3qhq_collapsed` |
| 面板列表 | `nav[class*="panelList"]` | `aria-label="Global panels"`；`display:flex; flex-direction:column; gap:2px`；**原生 position 为 static**（当前插件给它设了内联 `position:relative`） |
| 面板行 | `button[class*="panelRow"]` | 面板行都是 `nav` 的直接子元素；通用选择器会把 More 也算进来 |
| 面板行（排除 More） | `button[class*="panelRow"]:not([aria-haspopup])` | More 是 `aria-haspopup="menu"`，且被 `<span class="...moreAnchor">` 包住，不是 `nav` 直接子元素 |
| 面板置顶按钮（当前实现） | `[data-dsh-pin="panel"][data-pin-panel-id]` | `position:absolute`，`nav` 直接子元素 |
| workspace 列表 | `.Kjh-qa_list[role="tree"]` | `aria-label="Sessions"`；其直接子元素是 29 个 `.Kjh-qa_groupSection`（含 Ungrouped） |
| workspace 组 | `.Kjh-qa_list > .Kjh-qa_groupSection` | 每组的 DOM：`groupSection > span._root_bgejw_3 > div[data-row-key]` |
| workspace 行 | `[data-row-key^="workspace:"]` | `div[role="treeitem"]`，高 34px，可拖拽 |
| session 行 | `[data-row-key^="session:"]` | `div[role="treeitem"]`，高 32px |
| 行操作区 | `[class*="rowActions"]` | workspace 行的原生按钮容器（hover 才显示） |
| 行文本 | `[class*="projectText"]` / `[class*="title"]` | 标题文本 |
| 折叠按钮 | `button[class*="toggle"][aria-label="Collapse sidebar"]` | 折叠后 aria-label 变为 Expand sidebar |
| 诊断钩子 | `window.__dshPin` | `{ workspaceRecords, panelPins, workspaceOrder(), resync(), lastError, serviceAvailable }`（当前实现提供，见 §8） |

**行 key 格式（实测）**

| 行类型 | `data-row-key` | 说明 |
| --- | --- | --- |
| workspace | `workspace:<uuid>` | 例 `workspace:5fa81607-f03d-4f2d-ac39-d0567521628f` |
| Ungrouped | `workspace:`（空后缀） | `draggable="false"`、无 `tabindex`，**不能置顶**（实现需跳过） |
| session | `session:session-<uuid>` | 例 `session:session-48d6dd0a-4f32-473c-98f0-accc897415bc`（注意重复前缀 `session-`） |
| 溢出组 | `overflow:<groupKey>` | 仅出现在分组会话溢出时（源码 `Rows` 中有该分支；本次实测未出现） |
| 空态 | `empty` | 源码中的空列表占位（本次实测未出现） |

## 3. workspace 行内部结构（原生）

```html
<div class="JoiKIa_projectRow" data-row-key="workspace:5fa81607-f03d-4f2d-ac39-d0567521628f"
     role="treeitem" aria-expanded="false" tabindex="0" draggable="true">
  <span class="JoiKIa_slot JoiKIa_folder"><svg data-icon="dsw-icon-folder-close-regular"/></span>
  <span class="JoiKIa_slot JoiKIa_chevron"><svg class="JoiKIa_arrow" data-icon="dsw-icon-triangle-right-fill-regular"/></span>
  <span class="JoiKIa_projectText"><span class="JoiKIa_title">dsh-pin</span></span>
  <span class="JoiKIa_rowActions">
    <button class="JoiKIa_iconButton" data-context-menu-trigger="true"
            aria-label="Workspace actions for dsh-pin" aria-haspopup="menu" aria-expanded="false">…</button>
    <button class="JoiKIa_iconButton" aria-label="New session in dsh-pin">…</button>
  </span>
</div>
```

| 测点 | 实测值 |
| --- | --- |
| 行高 | `34px`（CSS 固定），`padding-inline-start: 9px`，`display:flex` |
| 原生 rowActions | `display:none`；`@media (hover:hover)` 下 `.projectRow:hover .rowActions{display:inline-flex}` |
| hover 后 | `display:flex`、`gap:13px`、宽 78px；两个原生 `24×24` iconButton；`projectText` 从 x=42 起、宽 135（280px 侧栏、无注入按钮时） |
| 键盘 | 行是 `div[role=treeitem][tabindex=0]`；**projectRow 没有 `:focus-within` 显示 rowActions 的规则**（只有 sessionRow 有）。实测 keyboard 模态下 focus 行后 rowActions 仍 `display:none`、注入按钮 `offsetParent=null`、无法聚焦 → 注入到 rowActions 的按钮键盘不可达（见 §9 建议） |
| 触屏 | `@media (hover:none)` 下 DSH 强制 `.projectRow .rowActions{display:inline-flex}` |

## 4. panel 行与 React fiber 取 `props.id`

`PanelRow` 组件结构（源码 `dsh-client-ui-sidebar/lib/client.js`）：

```
button.kB3qhq_panelRow  →  Provider  →  Tooltip(Mn)  →  PanelRow  →  ...
        depth 0                1              2             3
```

- 从 button 元素上取 `Object.keys(el).find(k => k.startsWith('__reactFiber$'))` 得到 fiber；
- 向上 3 层 `fiber.return` 是 `PanelRow`，`fiber.memoizedProps` 含
  `{ id, label, wide, usePanelInfo, selectPanel, trackEntryClick, renderSlot }`；
- `fiber.key` 也等于 `id`（例 `"plugins"`、`"schedules"`、`"token-stats"`），但 **depth
  和组件名都可能随构建压缩/内部结构变化**，推荐用「谓词向上找」而不是写死 depth：

```js
// 可直接粘贴到页面 Runtime.evaluate 里使用
function getFiberProps(el, predicate, maxDepth = 12) {
  const key = Object.keys(el).find((k) => k.startsWith('__reactFiber$'));
  let fiber = key ? el[key] : null;
  for (let depth = 0; fiber && depth < maxDepth; depth++, fiber = fiber.return) {
    const props = fiber.memoizedProps;
    if (props && typeof props === 'object' && predicate(props, fiber, depth)) {
      return { depth, type: fiber.type, key: fiber.key, props };
    }
  }
  return null;
}

// 面板行：id 是 string、有 label、selectPanel 是函数
const readPanel = (button) =>
  getFiberProps(button, (p) =>
    typeof p.id === 'string' &&
    typeof p.label === 'string' &&
    typeof p.selectPanel === 'function'
  );

// 面板 id 列表（排除 More：More 的 fiber 链是 button → Provider → Tooltip → span，没有 props.id）
const ids = [...document.querySelectorAll('nav[class*="panelList"] > button[class*="panelRow"]')]
  .filter((b) => !b.hasAttribute('aria-haspopup'))
  .map((b) => readPanel(b)?.props.id);
// 实测：["plugins","schedules","token-stats","sticky-notes","recall"]
```

同一套 `getFiberProps` 还能取其它行的数据（辅助定位行）：

```js
// workspace 行：ProjectRow（depth 3），props.group = { key, workspaceId, cwd, label, expanded, sessions, ... }
getFiberProps(row, (p) => p.group && typeof p.group === 'object' && 'workspaceId' in p.group);
// session 行：SessionNodeItem（depth 3），props.node = { id, title, blank, running, pinned, archived, updatedAt, cwd, ... }
getFiberProps(row, (p) => p.node && typeof p.node === 'object' && typeof p.node.id === 'string');
```

## 5. panelList 几何（1600×1000、5 个面板时）

| 测点 | 实测值 |
| --- | --- |
| `nav` rect | x=8, y=114, w=264, h=226（flex column） |
| `nav` position | 原生 `static`；**当前插件**加了 `data-dsh-pin-list` + 内联 `position:relative` |
| `nav` offsetParent | `div.PIRFFq_frame`（网格容器），但给 nav 设 `position:relative` 后，行的 `offsetParent` 变成 `nav` 本身 |
| 行几何 | 每行 `offsetTop = 0, 38, 76, 114, 152`、`offsetHeight=36`、`gap=2px` |
| 绝对定位公式 | `top = row.offsetTop + (row.offsetHeight - 20) / 2 = row.offsetTop + 8`（实测插件 `inline top` = 8/46/84/122/160，与公式完全一致） |
| More 行 | 在 `span._root_1p5el_1.kB3qhq_moreAnchor` 内，是 nav 直接子元素；重排面板行时用它作为锚点（插到 span 前） |

结论：把置顶按钮作为 `nav` 的直接子元素、`position:absolute; right:6px; z-index:3;`，用
`row.offsetTop + 8` 计算 top 是可行的；前提是 nav 是定位上下文（原生 static → 需要
插件设置 `position:relative`，React 不管理 nav 的 `style`，重渲染不会清除）。

## 6. 侧栏折叠（56px rail）

折叠前后对比（实测，2026-11-07）：

| 测点 | 展开 280px | 折叠 rail |
| --- | --- | --- |
| 根节点 | `div.kB3qhq_root` | 加 `kB3qhq_collapsed`（短时还有 `kB3qhq_railIn`） |
| frame 内联 grid | `280px minmax(0px,1fr) minmax(0px,0px)` | `56px …`（`56 - 1px` 边框 → root 实测 **55px**；见下方注意） |
| `nav` | 同一 DOM 节点 | **同一节点**（`data-dsh-pin-list`/内联 style 保留） |
| `nav.clientWidth` | 264 | 35 |
| `nav` gap | 2px | 12px |
| panel 行 | 264×36，含 `span.panelTitle` | 36×36，**不卸载**；标题 span 从 DOM 移除（React 卸载，`titles=0`） |
| workspace 行 | 29 个 | **0 个（全部卸载）**；`regionArea` 容器还在但为空 |
| 插件面板按钮 | 可见（hover 时 opacity 1） | 当前实现设 `inline display:none`（`nav.clientWidth<=60` 时），实测 5 个按钮全部隐藏 |

注意：
- 本机是 **Web 模式（`<html>` 无 `data-platform`）**，DSH layout 的 `collapsedWidth=56`；
  若 `<html data-platform="darwin">`（桌面壳），`collapsedWidth=0`，rail 会改成覆盖式
  （grid 轨道保持 280、rail 内容浮在内容区左侧）。写死 56px 只用在本实验环境。
- 无头 Chrome 标签页不可见时 CSS transition 会冻结，`grid-template-columns` 计算值可能停在
  280px（`data-animating` 一直为 true）。截图/尺寸断言前调 `Page.bringToFront`
  （`test/e2e/cdp.mjs` 的 `navigate()` 已内置）。
- 折叠/展开时 MutationObserver 能稳定观察到：首次 mutation ≈16ms；workspace 行消失
  ≈174ms；展开后重新出现 ≈15ms。插件用 ~120ms debounce 重新同步是够的。

## 7. DOM 重排稳定性（实验结论）

### 7.1 React 是否还原手动重排？— **不会（普通重渲染）**

实验（`test/e2e/run.mjs` §7a 复跑）：把 panelList 最后一个面板行 `insertBefore` 到第一行，
然后 `click()` 另一个面板行触发 React 状态更新，等两个 `requestAnimationFrame` 后读顺序：

```
moved      = ["记忆卡","Plugins","Automation tasks","用量统计","便签墙"]
afterRender= ["记忆卡","Plugins","Automation tasks","用量统计","便签墙"]   // React 未还原
```

另在 exp3 中做了更激进的实验（临时挂起插件的 120ms debounce，然后依次触发：切换面板、
折叠/展开侧栏、视口 1600→1500→1600 改大小）：面板行顺序始终保留手动顺序，且 `nav`、
各行 DOM 节点都是同一批（`sameNodes=true`）。**结论：React 不会主动把顺序恢复成 state
顺序；面板行只要不卸载，手动移动的顺序会一直保留。**

### 7.2 但顺序会丢/被覆盖的两种场景

1. **面板行被卸载重挂**（面板注册列表变化等）：顺序回到应用状态顺序 → 插件需要重新
   `applyPanelOrder`（当前实现靠 body 级 MutationObserver + 120ms debounce）。
2. **workspace 组在 rail 折叠/展开时整棵卸载重挂**：实测手动移动的 `.Kjh-qa_groupSection`
   顺序在展开后被状态顺序覆盖（`after=["workspace-a","workspace-b","workspace-c",…]`）。→ workspace
   置顶必须走宿主 API（`workspaces.insertBefore`），DOM 移动只适合面板行。

### 7.3 MutationObserver 兜底可行

- `observer.observe(document.body, { childList: true, subtree: true })` 足以：
  两轮 rail 折叠/展开记录到 3 次事件、20 added / 20 removed（exp3）。
- 在观察者回调里重新注入/修复不会自激（实测 fixer 只触发 1 次；注意在修复时先判断
  `data-dsh-pin` 是否已存在，避免死循环）。
- 插件实测：手动重排面板行后，插件在 ~150ms（debounce 120ms + 渲染）内把顺序还原到
  期望顺序（run.mjs 断言通过）。

### 7.4 注入节点的存活规律（实测）

| 注入位置 | 普通重渲染 | 折叠/展开 rail | 面板切换 |
| --- | --- | --- | --- |
| workspace 行 `[class*="rowActions"]` 内按钮 + projectText 内 marker + 行 `data-*` 属性 | 存活（同一节点、属性保留） | **丢失**（workspace 行全部卸载；展开后需重注入） | 存活 |
| `nav` 直接子元素的绝对定位按钮 | 存活（nav 节点复用） | 存活（nav 不卸载；但需按 rail 宽度隐藏） | 存活 |
| 面板行（React 管理节点）上的 `className` 追加 | **丢失**（React 重写 className，如 `panelActive` 变化时） | — | 丢失 |
| 面板行上的 `data-*` 自定义属性 | 存活（React 不清除它不管理的属性） | 存活 | 存活 |

→ 状态表达一律用 `data-*`；不要靠给 React 管理的元素加 class 来标记状态。

## 8. dsh-pin 注入契约（以当前已生效实现为准）

> 当前 scratch profile 中 dsh-pin 已安装并生效；`test/e2e/run.mjs` 会校验以下契约
> （37 项断言全部通过）。任务说明中提到的 `data-dsh-pinned="workspace|panel"` 实际实现
> 拆成了两个属性，见下表。

| 元素 | 契约 |
| --- | --- |
| 面板列表定位 | `nav[class*="panelList"]` 上 `data-dsh-pin-list=""`；若 `getComputedStyle(nav).position === "static"` 则设 `nav.style.position = "relative"` |
| 面板置顶按钮 | `<button type="button" class="dsh-pin-button" data-dsh-pin="panel" data-pin-panel-id="<PanelRow.id>" data-dsh-pin-visible="false" data-pinned="false" aria-label="Pin plugin" aria-pressed="false" style="top: <row.offsetTop + 8>px; display: inline-flex;">`，**nav 直接子元素**、`position:absolute; right:6px; z-index:3`，默认 `opacity:0; pointer-events:none`，hover/focus 时 `data-dsh-pin-visible="true"` → opacity 1 |
| workspace 置顶按钮 | `<button type="button" class="dsh-pin-button" data-dsh-pin="workspace" data-pin-workspace-id="<uuid>" data-pinned="false" aria-label="Pin workspace" aria-pressed="false">`，追加到行的 `[class*="rowActions"]`（找不到时回退到行末尾） |
| workspace 置顶标记 | `<span class="dsh-pin-marker" data-dsh-pin-marker="workspace" aria-hidden="true">`，置顶时**插到 `[class*="rowActions"]` 之前** |
| 行级状态 | `data-dsh-pinned-workspace="<uuid>"`（workspace 行）、`data-dsh-pinned-panel="<PanelRow.id>"`（面板行） |
| 跳过 Ungrouped | `data-row-key="workspace:"` 不支持置顶（当前实现通过 `workspaceOrder()` 判断并清理注入物） |
| 诊断钩子 | `window.__dshPin = { workspaceRecords, panelPins, workspaceOrder(), resync(), lastError, serviceAvailable }`，用于 E2E/排障 |

实测校验结果（1600×1000，5 个面板 / 29 个 workspace 行）：

- `[data-dsh-pin="workspace"]` = **28** 个（29 行 - Ungrouped），且全部在
  `[data-row-key^="workspace:"] [class*="rowActions"]` 内；
- `[data-dsh-pin="panel"]` = **5** 个，全部是 `nav` 直接子元素、`position:absolute`，
  `data-pin-panel-id` 与 fiber 取到的 `PanelRow.id` 一一对应；
- 置顶后：行属性出现、marker 出现、`aria-label` 变为 `Unpin …`、`aria-pressed="true"`；
  取消置顶后全部还原；
- `window.__dshPin.lastError === null`，`workspaceOrder()` 长度 = 28。

## 9. 可访问性与输入模态（实现注意）

- workspace 行是 `div[role=treeitem][tabindex=0]`，但 `projectRow` 只在 `:hover` /
  菜单打开时显示 rowActions；**没有 `:focus-within` 规则**。实测 keyboard 模态下
  focus 行后 rowActions 仍 `display:none`，注入的置顶按钮无法聚焦。
  建议插件 CSS 增加：
  `[data-row-key^="workspace:"]:focus-within [class*="rowActions"]{display:inline-flex}`。
- panel 行本身就是 `button`，focus 时插件 `focusin` 能显示置顶按钮（实测 focus 可落到
  `[data-dsh-pin="panel"]`）。
- 触屏：`@media (hover:none)` 下 DSH 强制显示 projectRow 的 rowActions；插件自己的
  CSS 也对 panel 按钮做了 `@media (hover:none)` 常显。
- `:has()` 可用（`CSS.supports('selector(:has(*))') === true`），可用于 hover 定位；
  但面板按钮是行的**兄弟节点**而不是子节点，`row:has(button)` 不成立，需用
  `nav:has(> [data-dsh-pin="panel"]:hover)` 之类的兄弟/父级选择器或直接 JS 控制。

## 10. 截图索引

开发期截图按 workspace 名单做过脱敏处理，仓库中只保留 README 使用的演示截图：

| 截图 | 说明 |
| --- | --- |
| [01-sidebar-baseline.png](../../assets/01-sidebar-baseline.png) | 1600×1000 视口下侧栏基线（未 hover 时置顶按钮不可见） |
| [02-workspace-hover.png](../../assets/02-workspace-hover.png) | workspace 行 hover：原生操作按钮 + 插件置顶按钮 |
| [03-sidebar-pinned.png](../../assets/03-sidebar-pinned.png) | workspace 置顶后：置顶标记/蓝色按钮可见 |
| [04-panel-hover.png](../../assets/04-panel-hover.png) | 面板行 hover：右侧浮出置顶按钮；置顶面板在列表顶部 |

> 其余开发期细节截图（panel-list / panel-row-hover / panel-pinned-top / rail-56px 等）只存在于本地实验记录，未随仓库发布。

## 11. 新版侧栏：panelEntry 包裹 + 原生 panelUnpin（2026-11 构建）

> 从 `app.asar`（DSH 0.2.2-rc.1，2026-11-11 构建）的 `dsh-client-ui-sidebar/lib/client.js` 实测。
> 这一版给侧栏加了原生面板 pin/unpin，上文（基于 11-07 的 0.2.2-rc.1-c59d10a）里「行是 nav 直接子元素」的假设已过时。

- **DOM 变了**：`nav[class*="panelList"]` 的直接子元素现在是 `div[class*="panelEntry"]`，里面再放 `button[class*="panelRow"]`（`padding-right:38px` 给图钉留位）+ `button[class*="panelUnpin"]`。
- **原生 panelUnpin**：`IconPinFillRegular`（实心图钉），`color: var(--dsw-alias-label-caption)`（灰），`position:absolute; right:0; top:2px; 28×28`，`opacity:0` 只在 `panelEntry:hover` / `:has(:focus-visible)` 时显示；点击 `setPinned(id,false)` 把面板收进「更多」。`plugins` 行不显示（`id!=="plugins"` 才给）。
- **dsh-pin 的处理**：
  1. CSS 隐藏原生的 `button[class*="panelUnpin"]`（`display:none !important`），面板图钉统一由 dsh-pin 提供，避免一行两个图钉、以及原生灰色与置顶蓝色不一致。
  2. 排序/定位都改用「行的列表直接子元素」（`div.panelEntry`，旧版则是行本身）：`pinEntryOf(list,node)` 向上找到 `parentElement === list` 的元素再移动 / 用它的 `offsetTop`。否则 `row.offsetTop` 相对 `panelEntry` 恒为 0，图钉会全挤到顶部。
  3. **图钉挂进 `panelEntry`（行的同级），不再挂 `nav`**：其它插件（如 dsh-todo 的番茄倒计时）会扫描面板行的**兄弟节点**里绝对定位的浮层，把它的左缘当作行右端占用来自动让位。挂 `nav` 时图钉只是 `panelEntry` 的兄弟、行插件量不到，倒计时就和图钉重叠（截图为证）。挂进 `panelEntry` 后 `top` 相对 `panelEntry`（`(offsetHeight-20)/2`），旧版侧栏仍挂 `nav`、按 `nav` 坐标算。
- 选择器保持 `[class*="panelRow"]` / `[class*="panelUnpin"]` 这类哈希无关写法，仍可用。

## 12. 顶部插件区：移动原生 panelList（2026-11 实测）

> 在 DSH 0.2.2-rc.3 客户端实测（`hHd-Xa_root` / `hHd-Xa_panelList` 等哈希与上文不同）。
> 实现只依赖类名后缀与 `data-*`，不依赖具体哈希。

- **结构**：`nav[class*="panelList"]` 是侧栏根 `[class*="_root"]` 的直接子元素；工作区树的直接子元素（`groupSection` 或容器）与它同级，且排在它后面。
- **移动策略**：在 `nav` 前插入一个隐藏 `span[data-dsh-pin-panel-section-origin]` 作为原位锚点，然后把 `nav` 与其标题 `button[data-dsh-pin-panel-section-header]` 一起插到工作区分支之前。整份列表只有一份，不克隆。
- **rail**：侧栏收成 56px 时 workspace 行整棵卸载，`nav` 仍挂在根下。插件区标题隐藏、`nav` 强制可见（`data-dsh-pin-panel-section-rail`），所以原生图标照常可点。
- **失败回退**：找不到工作区分支、或 `nav` 不再是根的直接子元素时，`restorePanelSection()` 把 `nav` 插回 origin 锚点后并移除标题，保留原侧栏。
- **高度**：展开时 `max-height: min(36vh, 360px)`（约侧栏三分之一），`overflow-y:auto` 独立滚动。
- **状态**：`dsh-pin.panel-section.v1` = `expanded` | `collapsed`；无值时窄视口（≤720px）默认收起，否则展开。
- **可测钩子**：`window.__dshPin.panelSectionCollapsed`；E2E 见 `test/e2e/panel-section.mjs`。
> **rc.5 起改成了 grid 侧栏，标题/拖拽条不能再与 `nav` 平级挂在容器上，见 §13。**

- **可调高度**：列表下方插一条 `div[data-dsh-pin-panel-section-resizer]`（`role=separator`，`tabindex=0`）。指针上下拖动改 `nav.style.maxHeight`（像素），按 `dsh-pin.panel-section-height.v1` 持久化；`↑/↓` 步进 24px（Shift 64px），`Home` 或双击恢复默认上限。收起或 rail 时该条 `hidden`。上限上限为侧栏高度的 72%，下限 120px。

## 13. grid 版侧栏：插件区外壳（2026-11-26，DSH 0.2.2-rc.5）

> 在 Desktop 0.2.2-rc.5（`kB3qhq_*` 哈希）实测。这一版把侧栏滚动区改成了 CSS grid，
> §12 里「标题/列表作为根的直接 flex 子元素」的假设失效，直接表现为样式错乱。

### 13.1 宿主结构

```html
<div class="kB3qhq_scrollRegion">
  <div class="kB3qhq_scrollArea" data-sidebar-scrollport>   <!-- display:grid -->
    <span class="kB3qhq_scrollArea:before"/>                 <!-- 占位伪元素 -->
    <nav class="kB3qhq_panelList"/>                          <!-- grid-area: 2/2 -->
    <div class="kB3qhq_regionArea">…工作区…</div>            <!-- grid-area: 4/2 -->
    <span class="kB3qhq_scrollArea:after"/>
  </div>
</div>
```

- `scrollArea`：`grid-template-columns: 4px minmax(0,1fr) calc(var(--dsh-sidebar-inline-padding) - 2px)`；
  `grid-template-rows: 8px max-content 2px max-content`，`align-content:start`。
  第 1 列 4px 是滚动条槽，第 1/3 行是 8px / 2px 的留白行。
- `panelList` 与 `regionArea` 各自写死 `grid-area: 2/2`、`4/2`；**新增的 grid 子元素没有
  指定行列时会被自动放进第一行第一列（4px 宽）**。

### 13.2 rc.5 上的故障现象

旧实现把标题 `button[data-dsh-pin-panel-section-header]` 和拖拽条
`div[data-dsh-pin-panel-section-resizer]` 与 `nav` 平级插进 `scrollArea`：

- 标题落到 4px 槽里，`width:100%` 解析成 4px：标题文字被裁掉、只剩数字和箭头「13 ⌄」，
  且 `min-height:30px` 溢出行高，压在第一行面板上；
- 拖拽条被塞进第三列，宽度归零，看不到也拖不动；
- 实测：`header {x:16, w:4, h:30}`、`nav {y:128}`，重叠 22px。

### 13.3 现在的做法：一个外壳装三件东西

```html
<div data-dsh-pin-panel-section class="dsh-pin-panel-section"> <!-- 单个 grid 子元素 -->
  <button data-dsh-pin-panel-section-header>插件 13 ⌄</button>
  <nav class="…panelList" data-dsh-pin-panel-section-moved>…</nav>
  <div data-dsh-pin-panel-section-resizer></div>
</div>
<div class="kB3qhq_regionArea">…</div>
```

- 外壳 CSS：`display:flex; flex-direction:column; min-width:0; min-height:0`，
  并用 `grid-column: 2; grid-row: 2` 兜底。
- JS 在创建外壳时把 `nav` 的 computed `grid-column`/`grid-row` 复刻到外壳上，宿主以后
  换格子也跟随；旧版 flex 侧栏里这两个属性不生效，外壳就是普通块级容器。
- 标题/列表/拖拽条的插入、收起、rail、拖拽改高逻辑不变，只是父节点从 `scrollArea`
  换成外壳；`restorePanelSection()` 会先把 `nav` 移到 origin 锚点之后，再移除外壳。
- 代价：`nav` 不再是 `scrollArea` 的直接子元素。React 在这一版不会重排/卸载 `nav`
  （面板列表始终存在，子节点顺序固定），实测普通重渲染、切换面板、rail 折叠展开都不
  触发父级 DOM 操作；如果未来宿主开始移动 `nav`，需要重新评估。
- 附带修复：标题在 rail 下由 `header.hidden = true` 隐藏，但 `.dsh-pin-panel-section-header`
  的 `display:flex` 会盖过 UA 的 `[hidden]{display:none}`，导致 56px 窄条里仍露出一条
  30px 高的标题。补了 `.dsh-pin-panel-section-header[hidden]{display:none !important}`。

### 13.4 复跑方式

```bash
# 临时目录里装 rc.5 的 CLI（不要动全局安装）
npm_config_cache=/tmp/npm-cache npm i @deepseek-ai/dsh@0.2.2-rc.5 --prefix /tmp/pin-dsh
# 用临时 DSH_HOME + 链接了本仓库的 pin-lab2 profile 启动
DSH_HOME=/tmp/pin-dsh-home /tmp/pin-dsh/node_modules/.bin/dsh --profile pin-lab2 --no-open --port 3092
# 无头 Chrome + e2e（URL 要带启动日志里的 token）
DSH_PIN_CDP=http://127.0.0.1:9222 \
DSH_PIN_LAB_URL='http://127.0.0.1:3092/?token=…' \
DSH_PIN_TARGET=127.0.0.1:3092 node test/e2e/panel-section.mjs
```

`test/e2e/panel-section.mjs` 增加了两条回归断言：标题/列表/拖拽条同属一个外壳且顺序
正确；标题宽度等于列表宽度、与第一行重叠为 0。实测 rc.5：`header 264×30 @ y=116`、
`nav 264×100 @ y=146`、重叠 0；rc.1（flex 侧栏）同一组坐标为 `114 / 144 / 265 / 275`，
与改造前一致。

## 14. 并排布局：插件列 + 工作区列（2026-11-26，DSH 0.2.2-rc.5 实测）

> 设置里的「侧栏布局」切换三种摆法：`stacked`（默认，§13 的上下堆叠）、`columns-icons`（插件列 44px 只显示图标）、
> `columns-labels`（插件列 160px 带名称）。偏好存 `dsh-pin.sidebar-layout.v1`，只写本机浏览器。

### 14.1 只改宿主的网格轨道与两个格子

并排时在 `scrollArea`（`[data-sidebar-scrollport]`）上写两个东西，别的一概不动：

```html
<div data-sidebar-scrollport data-dsh-pin-panel-layout="columns-icons"
     style="--dsh-pin-plugin-col: 44px">
```

对应的 CSS（属性选择器，哈希无关）：

```css
[data-dsh-pin-panel-layout] {
  grid-template-columns: 4px var(--dsh-pin-plugin-col) 9px minmax(0, 1fr) calc(var(--dsh-sidebar-inline-padding) - 2px);
}
[data-dsh-pin-panel-layout] > [data-dsh-pin-panel-section] { grid-column: 2; grid-row: 2; }
/* 分割线是 scrollArea 上的背景渐变，从第 2 行（8px）铺到滚动区底部；
   不用 border-right，否则外壳高度只到插件列表末尾，线会在工作区中间断掉。 */
[data-dsh-pin-panel-layout] > [class*="regionArea"] { grid-column: 4; grid-row: 2 / span 3; }
```

- 分割线不再用插件外壳的 `border-right`（外壳只到插件列表末尾，线会停在半空）：改为 `scrollArea` 的
  `background-image` 1px 竖线，`background-position: 0 8px`、`background-size: 100% calc(100% - 8px)`，
  横坐标 `4px + --dsh-pin-plugin-col - 1px`（正好落在原边框位置），随滚动区铺满可视高度。
- 第 1 列 4px 仍是滚动条槽，第 3 列 9px 是分隔留白，第 5 列沿用宿主的 6px 内缩；`scrollArea` 仍是滚动容器，
  宿主的工作区滚动与滚轮接力（`scroll-handoff`）不换容器。
- 切回 `stacked` = 删掉属性与 `--dsh-pin-plugin-col`，宿主网格按自己的 CSS 复原。
- 宿主进入 rail（`scrollArea` 宽度 ≤ 80）时也删掉这两个东西，并排不叠加。

实测（280px 侧栏，`scrollArea` 274px）：

| 布局 | 网格 | 插件区 | 工作区 |
|---|---|---|---|
| stacked | `4px 264px 6px` | x=8 w=264 | x=8 w=264 |
| columns-icons | `4px 44px 9px 211px 6px` | x=8 w=44 | x=61 w=211 |
| columns-labels | `4px 160px 9px 95px 6px` | x=8 w=160 | x=177 w=95 |

420px 侧栏下 `columns-labels` 为 `4px 160px 9px 235px 6px`。

### 14.2 行的样式调整

- 图标列：隐藏标题文字/计数与面板行的 `[class*="panelTitle"]`，行内容居中；面板图钉 `display:none`（与宿主 rail 一致，
  44px 放不下两枚图标）。
- 图标列只保留 Logo：外壳 `overflow:hidden`、行 `overflow:hidden`、`span[class*="panelGlyph"]` 钉成 16×16 且 `overflow:hidden`；
  行按钮与 `panelEntry` 上除图标/标题/注入图钉之外的子节点一律 `display:none` —— dsh-todo 把番茄倒计时 `span.todo-row-timer`
  直接挂到行按钮上，不改这条会露在 44px 列里被裁成「0:0」；
  逐行把图标里「不含 svg 的叶子节点」（插件自绘的角标/未读计数）打上 `data-dsh-pin-glyph-hidden` 并 `display:none`，切走布局或卸载时复原。
  没有 svg 的纯文字 Logo 不处理。
- 图标列的悬浮名称：自绘 `.dsh-pin-tip`（`data-dsh-pin-tip`），定位在插件列右缘 +8px，`role=tooltip`、`pointer-events:none`；
  pointerover/pointerout、滚动、resize、切换布局、卸载时同步显示/移除。`并排 · 文字` 不显示 tooltip，改回原生 `title`（`data-dsh-pin-tooltip` 标记）。
- 两种并排都把面板行的 `padding-right` 从宿主的 38px 收到 26px：原生 `panelUnpin` 本来就被隐藏，26px 刚好留给注入的图钉。
- 并排时不写 `nav.style.maxHeight`，高度拖拽条 `hidden`；列表按内容排，页面仍由 `scrollArea` 滚动。
- 并排时 `header.hidden = true` 且 `nav.hidden = false`：折叠状态只在上下堆叠生效，否则收起后只剩一条空列加一个箭头。

### 14.3 rail 判定

`updatePanelSectionState()` 早先用 `nav.parentElement` 的宽度判断 rail；并排后 nav 的父节点是 44/160px 的外壳，
会被误判成 56px 图标条（表现为标题被隐藏、拖拽条消失）。现在改成用 `nav.closest("[data-sidebar-scrollport]")`
的宽度判断，阈值仍是 ≤ 80px。

### 14.4 设置分区

- 注册 `settings.section` + `settings.section.icon`（id `sidebar-layout`，order 110），导航里与「侧边卡片」同级。
- 组件用 `require("react")`（宿主模块表提供），纯客户端：读/写 localStorage，然后调 `syncPanelSection()` 即时重排；
  不新增宿主 RPC，`lib/index.js` 不变。
- 分区 DOM：`.dsh-pin-settings*` 一组类名；三个 `button[role="radio"][data-selected]`，点选中项立即生效。
- 文案进 `DICTIONARIES`（zh/en）：`settings.*`。

### 14.5 复跑

```bash
DSH_PIN_CDP=http://127.0.0.1:9222 \
DSH_PIN_TARGET=127.0.0.1:3092 \
node test/e2e/sidebar-layout.mjs
```

21 项断言：设置分区三项与选中态、两种并排的列宽与行样式、切回堆叠复原、刷新保持、rail 不叠加并排、收尾恢复默认。

## 15. 拖动排序（2026-11-27，DSH 0.2.2-rc.5 实测）

> 面板顺序不再只由置顶决定：新增完整顺序 `dsh-pin.panel-order.v1`；工作区顺序仍由宿主保存，
> 插件只在拖动结束后调和置顶记录。设计见 `DESIGN-ORDERING.md`，E2E 见 `test/e2e/ordering.mjs`。

### 15.1 面板

| 项 | 契约 |
|---|---|
| 可拖元素 | `nav[data-dsh-pin-list]` 的每个面板直接子元素（新版 `div.panelEntry`，旧版行本身）加 `draggable="true"` 与 `data-dsh-pin-draggable`；行按钮本身也加 `draggable="true"`（WebKit 不会从 draggable 祖先里的 `<button>` 发起拖动）；More 启动器不加 |
| dragstart | 原生 DnD 在 draggable 元素上触发（不是里面的 `button.panelRow`）；插件同时接受行按钮与 `panelEntry` 两种 target |
| 拖动中源行 | 减少动态效果时 `data-dsh-pin-drag-source="<panelId>"`，CSS 透明度 0.45；默认走 §15.4 的 `data-dsh-pin-ghost` 空槽 |
| 目标插入线 | 减少动态效果时，目标 direct child 上 `data-dsh-pin-drop="before|after"`；2px `--dsw-alias-state-business-primary`，左右各内缩 8px，`::before/::after` 绘制 |
| 放下 | 按指针 `clientY` 与目标行中线判断前后；顺序写 `dsh-pin.panel-order.v1`，`dsh-pin.panels.v1` 裁成「从第 1 位起连续的置顶 id」 |
| 新面板 | 不在顺序里的 id 按注册顺序追加到末尾；卸载的 id 从顺序与置顶集合剔除 |
| 首次迁移 | 没有顺序键（或全是未知 id）时，按 `planPanelOrder(注册顺序, 置顶)` 生成并写盘 |
| 取消置顶 | 面板落到剩余置顶项之后；唯一置顶项取消时位置不变 |
| 键盘 | 聚焦 `button.panelRow` 后 `Alt+↑/↓` 单步移动，重排后重新聚焦原行，toast 播报 |
| 清理 | 卸载时移除 `draggable`/`data-dsh-pin-draggable`/`data-dsh-pin-drop`/`data-dsh-pin-drag-source` 与全部 DnD/keydown 监听 |

- 拖动事件挂在 document capture（`dragstart` / `dragover` / `drop` / `dragend`）；`dragover` 只 `preventDefault()` 不 `stopPropagation()`，否则浏览器会把 drop 目标判成 document。
- 自动滚动：指针进入列表上下 24px 时按 10px 步进调整 `list.scrollTop`。
- 并排图标列、并排文字列、56px rail 都在同一个列表上，拖动逻辑共用；rail 下工作区行本来就不渲染。
- 图钉按钮 `draggable="false"`，并在 dragstart 阶段阻止，避免拖图钉变成拖整行。

### 15.2 工作区

| 项 | 契约 |
|---|---|
| 拖动检测 | document capture `dragstart`，target 命中 `[data-row-key^="workspace:"]` 时记录 id 与起始顺序；不阻止宿主自己的 DnD |
| 拖动期间 | `restorePinnedPrefix()` 直接返回；`workspaceRestoreSuppressUntil` 覆盖拖动全程 + 松手后 5s |
| dragend | 等宿主顺序变化（最多约 1.8s）后调和：置顶记录只保留 `pinnedPrefix(order, recordIds)`，其余删除并刷新行 |
| 不回弹 | 拖动把置顶项放到非置顶项之后时，该记录在调和阶段被删除，宿主顺序保持不变 |
| 取消置顶 | 仍按 `restoreBeforeId` 插回；锚点消失则追加到末尾 |
| 键盘 | 聚焦工作区行后 `Alt+↑/↓` 发一次 `workspaces.insertBefore`，随后同样调和置顶记录并保持焦点 |

### 15.3 可测钩子

`window.__dshPin` 新增 `panelOrder`（当前完整顺序，只读 getter）。E2E 通过
`dsh-pin.panel-order.v1` / `dsh-pin.panels.v1` / `dsh-pin.workspaces.v1` 与 DOM 顺序交叉验证。

### 15.4 Dock 式让位（2026-11-27，DSH 0.2.2-rc.5 实测）

| 项 | 契约 |
|---|---|
| 启用条件 | `matchMedia("(prefers-reduced-motion: reduce)")` 为 false 且面板行 ≥ 2；否则沿用 15.1 的插入线路径 |
| 拖动状态 | 列表 `nav[data-dsh-pin-sorting]`；源行（列表直接子元素）`data-dsh-pin-ghost="<panelId>"`；进入实际让位推迟到 dragstart 返回后的下一个任务，避免 WebKit 因源元素被改动而取消拖动 |
| 空槽 | 源行内容 `visibility:hidden`，entry 保留高度；背景 9% 强调色、`outline:1px dashed`、`outline-offset:-1px`；`pointer-events:none`，否则源行被 transform 到目标槽后浏览器会把它当拖拽源自身而不发 dragover/drop |
| 让位 | 每行只写 `transform: translateY(...)`；目标槽由 `panelSlotTops()` 按视觉顺序、行高、行距计算；行过渡 260ms `cubic-bezier(.22,1.18,.36,1)` |
| 目标判定 | 指针的列表内容坐标（`clientY - listRect.top + scrollTop`）与槽位中线比较；不读正在过渡中的实时行中心，避免抖动 |
| 浮动影像 | 堆叠/文字列：克隆 entry，去掉图钉，`scale(1.03)`、阴影、95% 不透明；并排图标列/rail：只克隆 `span[class*="panelGlyph"]`，36px、`scale(1.12)`、`drop-shadow`，不出现整行白底卡片；两种都 `setDragImage(clone, w/2, h+12)`，影像浮在指针上方、不挡空槽；节点 `data-dsh-pin-drag-image="row|icon"`，保留到拖动结束 |
| 放下 | 顺序写 `panel-order.v1`，置顶裁前缀；DOM 重排后对每行做 FLIP（反向 transform → 0，260ms）；落点 entry 加 `data-dsh-pin-landed` 做 180ms 回弹 |
| 取消 | 移除 ghost，`transform` 过渡归零，300ms 后清 `data-dsh-pin-sorting`；顺序不变 |
| 减少动态效果 | 不建 ghost/浮动影像/transform；`data-dsh-pin-drop` 插入线恢复；松手立即重排 |
| 工作区落点 | 拖动中不动行；`dragstart` 记 groupSection 的内容坐标，宿主顺序落定后对移动过的组做一次 FLIP，组上临时 `data-dsh-pin-ws-settling` |
| 可测钩子 | `window.__dshPin.motionStats`（`panelDrops` / `workspaceSettles` 计数）、`panelMotionActive` |

实测校验（lab rc.5，6 个面板 / 9 个工作区）：
- 拖动中 `data-dsh-pin-sorting` 存在、源 entry 有 `data-dsh-pin-ghost`、至少两行带非零 transform、`data-dsh-pin-drop` 为 0；
- 松手后 `motionStats.panelDrops` +1，`data-dsh-pin-sorting`/ghost/transform 在 300ms 内清空；
- Esc 取消后顺序不变、无残留；
- `Emulation.setEmulatedMedia` 设 `prefers-reduced-motion: reduce` 后没有 ghost/transform，插入线存在；
- 工作区拖动放下后 `motionStats.workspaceSettles` +1，settling 属性 300ms 后消失。
