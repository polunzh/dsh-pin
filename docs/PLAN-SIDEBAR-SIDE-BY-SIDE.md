# 侧栏并排布局实施计划

1. 在 `lib/pin-core.mjs` 增加纯逻辑：布局解析（`stacked` / `columns-icons` / `columns-labels`）、对应插件栏宽度（44 / 120）、非法值与旧值回落到 `stacked`；补 `test/pin-core.test.mjs` 用例。
2. `src/client-src.js` 增加布局状态与 `dsh-pin.sidebar-layout.v1` 读写，窗口 resize / 宿主重渲染后重新计算插件栏宽度。
3. 并排落地：给 `scrollArea` 写 `data-dsh-pin-panel-layout="columns"` 与 `--dsh-pin-plugin-col`，属性选择器把插件区外壳与 `[class*="regionArea"]` 排成两列；切回时只删这两个东西。
4. 两种并排样式：图标档隐藏标题文字/计数、面板行只留图标居中；文字档保持宿主行排版。并排时隐藏高度拖拽条与 `maxHeight` 写入，rail 下不进入并排。
5. 用 `require("react")` 注册 `settings.section` 与 `settings.section.icon`（id `sidebar-layout`，order 110）：标题、说明、三个带缩略图的单选卡、宽度说明；选择写 localStorage 并派发 `dsh-pin:layout`，侧栏即时重排。
6. 文案进 `DICTIONARIES`（zh / en），设置分区随 `ctx.locale` 重注册。
7. 更新 `docs/DOM-CONTRACTS.md`（新增一节记录属性、网格与回退条件）与中英文 README（新截图：设置分区、280 图标栏、420 文字栏，中英各一套）。
8. 浏览器 E2E（lab rc.5）：两种并排的坐标断言（插件列在工作区左侧、两份列表各一次）、44/120 两档、设置分区三选一切换与刷新保持、切回后属性与坐标还原、rail 不受影响。
9. 生成 `lib/client.js`，跑 `npm test`、`npm run check`、`npm run e2e`。
10. 版本升到 `1.3.0`，提交并推送 `main`，确认 GitHub Actions 与 npm 发布到新版本。
