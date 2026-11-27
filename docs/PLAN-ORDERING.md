# 拖动排序实施计划

1. `lib/pin-core.mjs` 增加纯逻辑：置顶前缀裁剪（`pinnedPrefix`）、面板顺序归一化（已知 id 保序、缺失 id 追加、失效 id 剔除）、拖动落点计算（`planPanelDrop`，处理 before/after）、键盘单步移动、pin/unpin 对顺序的变换；坏数据回退。补 `test/pin-core.test.mjs` 用例。
2. `src/client-src.js` 增加 `panelOrder` 状态与 `dsh-pin.panel-order.v1` 读写；首次加载按现有视觉（`planPanelOrder(注册顺序, pins)`）生成并落盘。
3. `applyPanelOrder()` 改为按 `panelOrder` 排列，不再每次渲染时按 pins 重排；`syncPanels()` 只做「剔除失效 id、补新 id、应用顺序」，写盘仅发生在用户操作与首次迁移。
4. 面板 DnD：在列表上做事件委托，给列表直接子元素（`panelEntry`，旧版为行）设 `draggable`；实现 `dragstart` / `dragover` / `drop` / `dragend`，维护源行透明度与 `data-dsh-pin-drop="before|after"` 插入线；列表边缘自动滚动；拖出列表或 `Esc` 取消；图钉/More 不触发拖动。
5. 置顶语义调整：pin 时把面板移到顺序最前并写 `dsh-pin.panels.v1`；unpin 时清除标记并把该面板移到剩余置顶项之后；拖动结束按「置顶前缀」规则保留/清除标记。
6. 工作区：capture 监听 `dragstart` / `dragend`；拖动期间置顶自愈直接返回；`dragend` 后等宿主顺序落定（最多 1s），按新的顺序裁剪置顶记录（前缀规则）并清理行上注入物；工作区取消置顶仍走原锚点还原。
7. 键盘：在 document 上监听 `keydown`，`Alt+↑/↓` 对聚焦的面板行/工作区行做单步移动，复用拖动后的顺序与置顶调和逻辑，移完重新聚焦并 toast 播报。
8. 视觉：CSS 增加源行透明度、插入线（`::before`/`::after`，2px，强调色，左右内缩 8px）、`prefers-reduced-motion` 下无过渡；`attach()` 清理时移除所有属性、监听与拖动状态。
9. 新增浏览器 E2E `test/e2e/ordering.mjs`（复用 `test/e2e/cdp.mjs`）：CDP 鼠标真实拖动面板行并断言顺序 + 刷新保持；置顶区内拖动保留图钉、拖出后图钉消失；工作区拖动后不回弹；键盘移动；并排与 rail 可拖；切回后无残留。`test/e2e/panel-section.mjs` 补「面板拖动不破坏顶部插件区」断言。
10. 更新 `docs/DOM-CONTRACTS.md`（新增拖动排序契约：`draggable`、`data-dsh-pin-drop`、`panel-order.v1`、置顶调和时机）、`docs/API-NOTES.md` 相关条目、中英文 README（使用说明、取消置顶语义、键盘、边界）；用 lab 实例截中英文各一张拖动状态图与放下后的顺序图。
11. `npm run build` 生成 `lib/client.js`；跑 `npm test`、`npm run check`、`npm run e2e`、`npm run test:panel`、`npm run test:pin`、`npm run test:layout`。
12. 版本升到 `1.4.0`，提交并推送 `main`，确认 CI 与 npm trusted publishing 发布到新版本。
