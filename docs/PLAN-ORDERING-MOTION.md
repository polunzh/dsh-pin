# 拖动排序动画实施计划

1. `lib/pin-core.mjs` 增加槽位计算的纯函数：给定「非源行的视觉顺序 + 指针位置/行中心」，算出空槽插入 index；给定行高数组，把视觉顺序换算成每行的 `translateY`；补单测覆盖首/尾/单行/不等高。
2. `src/client-src.js` 增加拖动视觉状态：`dragSourceId`、`visualOrder`、`gapIndex`、`rowMetrics`、`dragImageHost`、`settleTimer`；拖动开始记录每行 `offsetTop/offsetHeight`。
3. 拖动开始：源行加 `data-dsh-pin-ghost`（内容隐藏、虚线强调色槽），生成带阴影和 1.03 倍放大的自定义 drag image；去掉插入线；`prefers-reduced-motion` 时跳过 ghost 与影像。
4. 拖动中：`dragover` 里按指针 Y 求空槽 index；计算每行目标顶并写 `transform: translateY(...)`，行统一过渡 260ms 弹簧曲线；只在 index 变化或列表滚动时重算，用 rAF 合并。More 行与置顶图钉不参与变换。
5. 放下：按视觉顺序提交 `panel-order.v1` / 置顶前缀，在同一个动画帧去掉 ghost、清空 transform、重排 DOM；落点行播放 180ms `scale(1→1.02→1)` 回弹；同位置放下只回弹不写盘。取消时 transform 归零、等过渡结束再清理，顺序不变。
6. 工作区：拖动中保持宿主原生 DnD；`dragstart` 记录 groupSection 的 key→rect；`settleWorkspaceDrag` 在宿主顺序落定后做 FLIP：先按新顺序测量新 rect，再给移动过的组反向 transform 并过渡到 0（260ms 同曲线），置顶调和逻辑不变。
7. 清理与降级：`attach()` 卸载时移除所有 transform/transition/ghost、drag image 容器与 rAF/定时器；`prefers-reduced-motion: reduce` 时不启用动画，恢复现有插入线；单行列表不启用让位。
8. CSS：`--dsh-pin-spring`、空槽背景/虚线、浮动影像容器、落点回弹 keyframes；全部用 DSH token；`@media (prefers-reduced-motion: reduce)` 关闭过渡。
9. 测试：
   - 单测补槽位/位移纯函数；
   - `test/e2e/ordering.mjs` 增加：拖动中源行是 ghost、目标行有 transform 位移、无插入线；松手顺序正确、transform 清零；取消后无残留；`prefers-reduced-motion` 模拟（`Emulation.setEmulatedMedia`）下仍有插入线且无 ghost；并排/rail 下同样生效。
   - 工作区：拖动后顺序稳定，新增断言检查放下后曾出现过渡（可通过计算样式/一次性标记验证），不破坏现有回弹断言。
10. 文档与截图：更新 `docs/DOM-CONTRACTS.md`（ghost/transform/动画契约）、`docs/DESIGN-ORDERING.md` 的拖动描述、中英文 README（替换「只有插入线」的描述，说明 Dock 式让位与 reduced-motion）；lab 截拖动中空槽 + 松手后两张中英文图（`assets/09-order-motion-zh/en.png`）。
11. 构建并跑 `npm test`、`npm run check`、`npm run test:order`、`npm run test:pin`、`npm run test:panel`、`npm run test:layout`。
12. 版本升到 `1.5.0`，提交推送 `main`，确认 CI 与 npm trusted publishing 发布到新版本。
