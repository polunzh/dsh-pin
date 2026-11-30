[English](./README.md) | **中文**

# dsh-pin

[![npm](https://img.shields.io/npm/v/@polunzh/dsh-pin)](https://www.npmjs.com/package/@polunzh/dsh-pin)
[![开放插件市场](https://img.shields.io/endpoint?url=https%3A%2F%2Fdshopen.org%2Fbadge%2F%2540polunzh%2Fdsh-pin.json)](https://dshopen.org/zh/plugins/@polunzh/dsh-pin/)
[![CI](https://github.com/polunzh/dsh-pin/actions/workflows/ci.yml/badge.svg)](https://github.com/polunzh/dsh-pin/actions/workflows/ci.yml)
[![license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

把工作区和侧边栏插件面板钉到 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 侧边栏顶部，也支持直接拖动插件行或工作区行调整顺序。它还会把整份插件面板列表移到工作区浏览区上方，放在一个可折叠、会记住状态的「插件」标题下；也可以在设置里把插件区并排到工作区左侧，单独成列。悬停行、点 📌 一键移到最上面；把行拖出顶部置顶区后图钉自动消失。顺序和置顶刷新、重启后保持。

![置顶效果](assets/03-pinned.png)

| 工作区行悬停 | 插件面板行悬停 |
|---|---|
| ![工作区行](assets/02-workspace-hover.png) | ![插件面板行](assets/04-panel-hover.png) |

插件列表在顶部、工作区之上：

![顶部插件区](assets/05-top-plugins-zh.png)

## 安装

```bash
dsh plugin --profile desktop add @polunzh/dsh-pin
```

也可以从 GitHub（`github:polunzh/dsh-pin`）、本地目录（`link:/path/to/dsh-pin`）安装，或在 DSH 设置里的插件市场搜索安装。装完重启 DSH 或重载 profile。

已收录到[开放插件市场](https://dshopen.org/zh/plugins/@polunzh/dsh-pin/)（站上叫「侧栏整理」）：在「插件 → 实验性插件」里打开「自定义插件市场」，再到「发现 → 添加索引源」粘贴 `https://dshopen.org/index.json`，就能在里面搜到并安装。需要 DSH 0.2.2-rc.5 或更新版本（低于 0.3.0）。

## 使用

- **置顶工作区** — 悬停 Workspaces 里的任意一行，点 📌，该工作区移到最上面；多个置顶按最近置顶优先排列。
- **置顶面板** — 悬停侧边栏任意插件行（第三方面板、`Plugins`、`Automation tasks`），点 📌，该面板移到面板列表顶部，其余面板保持当前顺序。
- **取消置顶** — 再点一次 📌，或点已置顶行上常驻的小图钉。面板会落到剩余置顶项之后；工作区仍插回置顶前的位置（锚点还在时）。

按钮和原生行内按钮同尺寸（24×24 热区），点击不会连带展开或折叠所在的工作区文件夹。已置顶的行常显一个小图钉，不用悬停也能看出状态。

## 拖动调整顺序

拖起插件行时，行会轻微浮起，原位置变成一块虚线强调色空槽；其余行像 macOS Dock 一样弹开让位，空槽跟着指针走，松手就落在槽里。工作区拖动中保留宿主原生的落点指示，松手后整组滑到新位置。

![拖动插件行](assets/09-order-motion-zh.png)

拖动时源行变成虚线空槽并隐藏内容，浮动影像跟着指针，静态截图里只留得下空槽。

- **插件**：完整顺序按浏览器存在 `dsh-pin.panel-order.v1`。新注册的面板追加到末尾。在置顶区内部换位保留图钉；拖出置顶区后取消图钉，位置就是你放下的地方。
- **工作区**：顺序仍由宿主通过 `workspaces.insertBefore` 持久化。置顶项被拖走后不再弹回；被挤到非置顶项下面的置顶标记会自动清除。放下后，包含展开会话的整组会滑到新位置。
- **键盘** — 聚焦行后按 `Alt+↑` / `Alt+↓` 移动一位，toast 会播报，焦点留在原行。
- **减少动态效果** — 系统开启该设置时，不播放让位/滑入动画，目标位置回到 2px 插入线，松手仍按线落位。
- 并排图标列和 56px 图标条里，拖起的是插件自己的 Logo，不是一整块白底卡片；图标条下工作区行不渲染。
- 触屏不参与拖拽，与宿主原生工作区拖拽一致。

## 顶部插件区

移动的就是宿主渲染的那份插件列表，不复制、不新增第二份入口。列表上方是一个带面板数量、可展开的「插件」标题。

- 点标题，或聚焦后按 Enter，收起或展开列表；状态按浏览器存在 `dsh-pin.panel-section.v1`。
- 首次使用时，常规桌面宽度默认展开，窄宽度默认收起；用户显式选择后以选择为准。
- 展开时列表高度上限约为侧边栏三分之一，并独立滚动，插件再多也不会把工作区挤到看不着。
- 拖动列表下方的细条抬高或压低这个上限；方向键微调，双击复位。高度按浏览器存在 `dsh-pin.panel-section-height.v1`。
- 收起只隐藏列表，不会切换或关闭当前选中的面板。
- 侧边栏收成 56px 图标条时，标题隐藏，原生图标列表照常显示。

## 侧栏布局

设置 → 侧栏布局，选插件区怎么摆：上下堆叠（默认），或者并排成一列 —— 图标列或带名字的列。选完立即生效，只记在这台浏览器（`dsh-pin.sidebar-layout.v1`），列表始终只有一份。

![设置里的侧栏布局](assets/06-sidebar-layout-zh.png)

默认 280px 侧栏下的「并排 · 图标」：插件列 44px，工作区还有 211px。

![并排的图标列](assets/07-columns-zh.png)

- **并排 · 图标** —— 44px 的列，只保留插件自己的 Logo：第三方插件画的角标、未读计数（99+、铃铛上的 1）、挂到行上的计时器（dsh-todo 的番茄倒计时）都会被隐藏，不会把行撑破压到工作区上；文字型 Logo（没有 svg 的插件）原样保留。悬停显示插件名（自绘 tooltip，立即出现）。这一列放不下第二枚图标，所以面板置顶按钮在这里隐藏；要置顶面板，切到文字档或上下堆叠。并排时不显示折叠箭头，插件列常驻（折叠状态留给上下堆叠）。
- **并排 · 文字** —— 160px 的列。它要占宽度：把侧栏拖到 400px 以上再用，否则工作区只剩 95px，标题会被压短。
- 切回上下堆叠会删掉属性和网格覆盖，侧栏回到原来的布局。

## DSH 自带的能力

| | 官方现状 | dsh-pin 补的 |
|---|---|---|
| 工作区顺序 | 只能拖拽 | 拖到任意位置，置顶项不再弹回 |
| 工作区置顶状态 | 没有 | 持久化；拖动时清掉被挤出的标记 |
| 会话置顶 | `pinnedSessionIds` | 不碰 |
| 面板 `order` | 注册时固定 | 拖动排序 + 置顶，按浏览器保存 |
| 面板 pin/unpin | 官方悬停图钉（把面板收进「更多」） | 接管：隐藏原生灰图钉，改为钉到顶部 |
| 插件区位置 | 固定在工作区上方 | 上下堆叠，或并排到工作区左侧 |

## 工作原理

- 工作区顺序走宿主的 `workspaces.insertBefore` RPC，由持久注册表保存，所有客户端一致。
- 取消工作区置顶时插回「置顶前紧跟在它后面的工作区」之前；锚点已不存在就追加到列表末尾。
- 新建工作区会插到注册表最前。插件监听顺序变化，只把仍在顶部的置顶前缀拉回来，其余顺序不动。
- 面板顺序只走 DOM：重排行，完整顺序存在 `dsh-pin.panel-order.v1`；首次加载按「置顶前缀 + 注册顺序」生成，新面板追加到末尾。
- 拖动复用宿主已经在用的原生 HTML5 DnD；拖动期间不重排面板 DOM，每行只做 `translateY` 到视觉槽位，源行变成空槽；松手才提交顺序，并用 FLIP 收尾。置顶集合裁成「列表最前面的连续置顶项」。
- 工作区拖动不碰宿主的命中逻辑；顺序落定后，移动过的 `groupSection` 做一次 FLIP 滑入。
- 工作区拖动期间暂停置顶自愈；松手后等宿主顺序落定，再清理已经不在顶部的置顶记录，手动拖动的结果不会被拉回。
- 移动列表复用宿主自己的 `nav[class*="panelList"]`：先留一个隐藏的原位标记，再把原生 `nav` 插到工作区分支前。宿主 DOM 变化时按标记把 `nav` 放回原位，保持原侧边栏可用。
- 新版 DSH 自带面板 unpin 图钉（悬停行时出现的灰色实心钉，点了把面板收进「更多」）。dsh-pin 把它隐藏、改用自己的图钉，一行只留一个图钉，置顶时变成强调蓝。
- 面板图钉挂在行的 `panelEntry` 里（与行同级），所以自绘行右端内容的插件（如 dsh-todo 的番茄倒计时）能测到它并自动让位，不会重叠。
- React 重渲染后由 `MutationObserver` 重新注入按钮并重放面板顺序。
- 宿主半是 no-op，逻辑全在 `lib/client.js`。

## 边界

- 只适用于 Web GUI 和桌面端的 Web 渲染层；TUI 没有侧边栏。
- 「未分组（Ungrouped）」不是真实工作区，不能置顶。
- 工作区顺序是宿主全局的；面板顺序和侧栏布局按浏览器本地。
- 触屏不支持拖拽。
- 系统开启「减少动态效果」时不播放让位与滑入动画，改用 2px 插入线。
- 「更多」不是面板，永远排在最后。
- 取消面板置顶后落在剩余置顶项之后，不回到注册时的旧位置。
- 「并排 · 图标」里不显示面板置顶按钮（44px 放不下第二枚图标）；「并排 · 文字」要 400px 以上的侧栏才宽松。
- 依赖应用内部 DOM（`data-row-key`、`panelRow`/`panelEntry`、React fiber），DSH 大版本升级后按钮可能失效，适配选择器即可恢复。顶部插件区失效即回退：找不到匹配标记就把布局还原，不影响原侧边栏。
- 调试钩子：`window.__dshPin`（`workspaceOrder()`、`panelOrder`、`panelPins`、`panelSectionCollapsed`、`panelSectionHeight`、`sidebarLayout`、`setSidebarLayout()`、`lastError`、`reassertPins()`）。

## 开发

```bash
npm test        # 纯逻辑单测（node:test，零依赖）
npm run build   # 由 src/client-src.js 重新生成 lib/client.js
npm run check   # 校验提交的 bundle 与源码一致
```

端到端测试需要一台跑着的 DSH web 实例，以及可通过 CDP 连接的 headless Chrome：

```bash
DSH_PIN_LAB_URL="http://127.0.0.1:3091/?token=…" npm run test:e2e     # 侧边栏 DOM 与注入契约
DSH_PIN_LAB_URL="http://127.0.0.1:3091/?token=…" npm run test:pin     # 置顶按钮可点击性与回归
DSH_PIN_LAB_URL="http://127.0.0.1:3091/?token=…" npm run test:panel   # 顶部插件区（位置、折叠、持久化、rail）
DSH_PIN_LAB_URL="http://127.0.0.1:3091/?token=…" npm run test:layout # 侧栏布局（设置分区、并排两档、复原、刷新保持、rail）
DSH_PIN_LAB_URL="http://127.0.0.1:3091/?token=…" npm run test:order  # 拖动排序（插件、工作区、置顶、键盘、并排、rail）
```

API 契约与 DOM 实验记录：[docs/API-NOTES.md](docs/API-NOTES.md)、[docs/DOM-CONTRACTS.md](docs/DOM-CONTRACTS.md)。

## 发布

CI 跑单测和 bundle 校验。push 到 `main` 后，若 `package.json` 的版本是新的，就走 npm trusted publishing（OIDC）自动发布，仓库里不放长期 token。

## 许可

MIT，见 [LICENSE](LICENSE)。
