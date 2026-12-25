#!/usr/bin/env node
/**
 * test/e2e/ordering.mjs — 拖动排序 E2E 断言。
 *
 * 覆盖：
 *   - 面板顺序迁移（无顺序键时按置顶前缀 + 注册顺序生成）与持久化；
 *   - 面板行原生拖动、置顶区内互换、拖出置顶区清标记；
 *   - 键盘 Alt+↑/↓ 移动面板；
 *   - 工作区拖动后的置顶调和（不弹回、只清被挤出的标记）；
 *   - 并排 / rail 下仍可拖动；
 *   - 拖动结束后不残留插入线与拖动状态。
 *
 * 环境变量（与 cdp.mjs 一致）：
 *   DSH_PIN_LAB_URL / DSH_PIN_CDP / DSH_PIN_TARGET
 *
 * 运行：node test/e2e/ordering.mjs
 * 退出码：0 全部通过，1 有 FAIL。
 */

import { CDP, dismissBlockingDialogs } from './cdp.mjs';

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
}
function skip(name, detail = '') {
  results.push({ name, ok: true, skipped: true, detail });
  console.log(`SKIP  ${name}${detail ? `  — ${detail}` : ''}`);
}

const cdp = await CDP.connect();
await cdp.enable();
await cdp.bringToFront();

const READY = `!!window.__dshPin && !!document.querySelector('nav[class*="panelList"]')`;

async function waitFor(expression, timeoutMs = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      if (await cdp.evaluate(expression)) return true;
    } catch {
      /* 页面切换中，重试 */
    }
    await cdp.wait(300);
  }
  return false;
}

/** 让首屏英雄区/遮罩吃完第一次指针移动，避免后续拖动被透明层吞掉。 */
async function warmPointer() {
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 420, y: 420 });
  await cdp.wait(400);
  // 页面加载/抽屉退出动画期间可能残留一层模态遮罩；按 Esc 并点空白处清掉，
  // 否则真实鼠标事件会被它吞掉，拖动看起来「没反应」。
  const masked = await cdp.evaluate(`!!document.querySelector('[class*="_mask_"]')`).catch(() => false);
  if (masked) {
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 1200, y: 800, button: 'left', clickCount: 1 });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 1200, y: 800, button: 'left', clickCount: 1 });
    await cdp.wait(600);
  }
}

async function resetStorage(keys) {
  await cdp.evaluate(
    `(() => { for (const key of ${JSON.stringify(keys)}) localStorage.removeItem(key); location.reload(); return true; })()`,
  ).catch(() => {});
  await cdp.wait(1200);
  await waitFor(READY, 30000);
  await cdp.setViewport(1440, 960);
  await dismissBlockingDialogs(cdp);
  await warmPointer();
}

async function panelRows() {
  const raw = await cdp.evaluate(`(() => {
    const nav = document.querySelector('nav[class*="panelList"]');
    if (!nav) return [];
    const entries = [...nav.children].filter((node) => {
      const row = node.matches('button[class*="panelRow"]') ? node : node.querySelector('button[class*="panelRow"]');
      return !!row && !row.hasAttribute('aria-haspopup');
    });
    return entries.map((entry) => {
      const row = entry.matches('button[class*="panelRow"]') ? entry : entry.querySelector('button[class*="panelRow"]');
      const rect = entry.getBoundingClientRect();
      return {
        id: entry.querySelector('[data-dsh-pin="panel"]')?.getAttribute('data-pin-panel-id') || row.getAttribute('aria-label'),
        label: row.getAttribute('aria-label'),
        draggable: entry.getAttribute('draggable') === 'true',
        x: rect.x + Math.min(60, rect.width / 2),
        top: rect.y,
        mid: rect.y + rect.height / 2,
        bottom: rect.bottom,
      };
    });
  })()`);
  return raw;
}

async function workspaceRows() {
  const ids = await cdp.evaluate('window.__dshPin?.workspaceOrder() || []');
  return cdp.evaluate(`(() => {
    const ids = ${JSON.stringify(ids)};
    return ids.map((id) => {
      const row = document.querySelector('[data-row-key="workspace:' + id + '"]');
      if (!row) return null;
      const rect = row.getBoundingClientRect();
      return { id, x: rect.x + 80, top: rect.y, mid: rect.y + rect.height / 2, bottom: rect.bottom };
    }).filter(Boolean);
  })()`);
}

/** 用真实鼠标事件完成一次 HTML5 DnD；最后再挪一次并停住，给浏览器判定 drop 目标。 */
async function mouseDrag({ x, fromY, toY, releaseWait = 900 }) {
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: fromY });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y: fromY, button: 'left', clickCount: 1 });
  for (let step = 1; step <= 10; step += 1) {
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x,
      y: fromY + ((toY - fromY) * step) / 10,
      button: 'left',
      buttons: 1,
    });
    await cdp.wait(40);
  }
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: toY, button: 'left', buttons: 1 });
  await cdp.wait(280);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y: toY, button: 'left', clickCount: 1 });
  await cdp.wait(releaseWait);
}

/** 拖动中途停在目标上，读一次状态，再松手；用于验证 Dock 让位。 */
async function dragPanelWithProbe(rows, fromIndex, toY) {
  const src = rows[fromIndex];
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: src.x, y: src.mid });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: src.x, y: src.mid, button: 'left', clickCount: 1 });
  for (let step = 1; step <= 10; step += 1) {
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: src.x,
      y: src.mid + ((toY - src.mid) * step) / 10,
      button: 'left',
      buttons: 1,
    });
    await cdp.wait(45);
  }
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: src.x, y: toY, button: 'left', buttons: 1 });
  await cdp.wait(350);
  const mid = await snapshot();
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: src.x, y: toY, button: 'left', clickCount: 1 });
  await cdp.wait(900);
  return mid;
}

async function snapshot() {
  return cdp.evaluate(`(() => {
    const nav = document.querySelector('nav[class*="panelList"]');
    const entries = [...(nav?.children || [])].map((entry) => {
      const row = entry.matches('button[class*="panelRow"]') ? entry : entry.querySelector('button[class*="panelRow"]');
      if (!row || row.hasAttribute('aria-haspopup')) return null;
      const pin = entry.querySelector?.('[data-dsh-pin="panel"]');
      return {
        id: pin?.getAttribute('data-pin-panel-id') || row.getAttribute('aria-label'),
        label: row.getAttribute('aria-label'),
      };
    }).filter(Boolean);
    const hook = window.__dshPin;
    return {
      order: hook?.panelOrder ?? null,
      pins: hook?.panelPins ?? null,
      domIds: entries.map((item) => item.id),
      domLabels: entries.map((item) => item.label),
      storedOrder: localStorage.getItem('dsh-pin.panel-order.v1'),
      storedPins: localStorage.getItem('dsh-pin.panels.v1'),
      dropMarks: document.querySelectorAll('[data-dsh-pin-drop]').length,
      dragSources: document.querySelectorAll('[data-dsh-pin-drag-source]').length,
      sorting: !!document.querySelector('[data-dsh-pin-sorting]'),
      ghost: document.querySelector('[data-dsh-pin-ghost]')?.getAttribute('data-dsh-pin-ghost') ?? null,
      transformed: [...document.querySelectorAll('[data-dsh-pin-draggable]')].filter((el) => el.style.transform).length,
      motionStats: hook?.motionStats ?? { panelDrops: 0, workspaceSettles: 0 },
      dragImageKind: document.querySelector('[data-dsh-pin-drag-image]')?.getAttribute('data-dsh-pin-drag-image') ?? null,
      layout: hook?.sidebarLayout ?? null,
      records: hook?.workspaceRecords ?? null,
      workspaceOrder: hook?.workspaceOrder?.() ?? [],
    };
  })()`);
}

async function clickPanelPin(label) {
  await cdp.evaluate(`(() => {
    const row = [...document.querySelectorAll('nav[class*="panelList"] button[class*="panelRow"]')]
      .find((node) => node.getAttribute('aria-label') === ${JSON.stringify(label)});
    const entry = row?.closest('[class*="panelEntry"]') || row?.parentElement;
    const button = entry?.querySelector('[data-dsh-pin="panel"]');
    button?.click();
    return !!button;
  })()`);
  await cdp.wait(500);
}

async function clickWorkspacePin(id) {
  await cdp.evaluate(
    `document.querySelector('[data-dsh-pin="workspace"][data-pin-workspace-id="${id}"]')?.click()`,
  );
  await cdp.wait(700);
}

async function pressAltArrow(key) {
  const spec = key === 'ArrowUp'
    ? { key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38, nativeVirtualKeyCode: 38 }
    : { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40, nativeVirtualKeyCode: 40 };
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...spec, modifiers: 1 });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...spec, modifiers: 1 });
  await cdp.wait(700);
}

try {
  await cdp.setViewport(1440, 960);
  await cdp.navigate(undefined, { settleMs: 4500 });
  await cdp.setViewport(1440, 960);
  await waitFor(READY, 30000);
  await dismissBlockingDialogs(cdp);
  await cdp.evaluate(
    `(window.__dshPin && typeof window.__dshPin.setSidebarLayout === 'function') ? window.__dshPin.setSidebarLayout('stacked') : null`,
  ).catch(() => {});

  /* ---------- 0. 干净起点 ---------- */
  await resetStorage(['dsh-pin.panel-order.v1', 'dsh-pin.panels.v1', 'dsh-pin.workspaces.v1']);
  let state = await snapshot();
  const ids = state.domIds;
  const labels = state.domLabels;
  if (ids.length < 2) {
    skip('面板不足两行，跳过面板拖动断言', `ids=${JSON.stringify(ids)}`);
  } else {
    check('首次加载生成完整面板顺序（与 DOM 一致）', Array.isArray(state.order) && JSON.stringify(state.order) === JSON.stringify(ids), JSON.stringify({ order: state.order, dom: ids }));
    check('面板顺序写入 dsh-pin.panel-order.v1', state.storedOrder !== null, String(state.storedOrder));

    const rows = await panelRows();
    check('每个面板行（列表直接子元素）带 draggable=true', rows.every((row) => row.draggable), JSON.stringify(rows.map((row) => row.draggable)));

    /* ---------- 1. 拖动：第二行移到第一行前面（顺带验证 Dock 让位） ---------- */
    const mid = await dragPanelWithProbe(rows, 1, rows[0].top + 4);
    check(
      '拖动中：源行变空槽、其它行有位移、没有插入线',
      mid.ghost === ids[1] && mid.sorting === true && mid.transformed > 0 && mid.dropMarks === 0,
      JSON.stringify({ ghost: mid.ghost, sorting: mid.sorting, transformed: mid.transformed, lines: mid.dropMarks }),
    );
    check('堆叠拖起的是整行影像', mid.dragImageKind === 'row', String(mid.dragImageKind));
    state = await snapshot();
    check('拖动松手后跑完一次让位收尾', state.motionStats.panelDrops >= 1, JSON.stringify(state.motionStats));
    check('拖动后顺序立即变化', state.order[0] === ids[1], JSON.stringify(state.order));
    check('拖动后 DOM 顺序与记录一致', JSON.stringify(state.domIds) === JSON.stringify(state.order), JSON.stringify(state.domIds));
    check('拖动后无插入线/源行残留', state.dropMarks === 0 && state.dragSources === 0, JSON.stringify({ dropMarks: state.dropMarks, dragSources: state.dragSources }));

    await cdp.navigate(undefined, { settleMs: 4000 });
    await waitFor(READY, 30000);
    await dismissBlockingDialogs(cdp);
    await warmPointer();
    const persisted = await snapshot();
    check('刷新后保持拖动后的顺序', persisted.order[0] === ids[1], JSON.stringify(persisted.order));

    /* ---------- 2. 置顶区内互换保留图钉 ---------- */
    await clickPanelPin(labels[0]);
    await clickPanelPin(labels[1]);
    let pinned = await snapshot();
    check('点击图钉把面板移到最前并写入提示状态', pinned.order[0] === ids[1] && pinned.pins.length === 2, JSON.stringify({ order: pinned.order, pins: pinned.pins }));

    const pinnedRows = await panelRows();
    await mouseDrag({ x: pinnedRows[1].x, fromY: pinnedRows[1].mid, toY: pinnedRows[0].top + 4 });
    pinned = await snapshot();
    check('置顶区内互换保留两个图钉', pinned.pins.length === 2 && pinned.order[0] === ids[0], JSON.stringify({ order: pinned.order, pins: pinned.pins }));

    /* ---------- 3. 取消置顶让出顶部前缀 ---------- */
    await clickPanelPin(labels[0]);
    pinned = await snapshot();
    check('取消置顶后让出位置，剩余置顶项仍在顶部', pinned.pins.length === 1 && pinned.order[0] === ids[1], JSON.stringify({ order: pinned.order, pins: pinned.pins }));

    /* ---------- 4. 置顶项拖出顶部：清标记、不回弹 ---------- */
    await resetStorage(['dsh-pin.panel-order.v1', 'dsh-pin.panels.v1']);
    await clickPanelPin(labels[0]);
    const outRows = await panelRows();
    // 拖第一行到第二行下半部分之后
    await mouseDrag({ x: outRows[0].x, fromY: outRows[0].mid, toY: outRows[1].bottom - 5 });
    const out = await snapshot();
    check('置顶项拖出顶部后取消置顶', out.pins.length === 0, JSON.stringify(out.pins));
    check('拖出后的位置就是新顺序（不被拉回）', out.order[0] === ids[1], JSON.stringify(out.order));

    /* ---------- 5. 键盘 Alt+↓ ---------- */
    await resetStorage(['dsh-pin.panel-order.v1', 'dsh-pin.panels.v1']);
    await cdp.evaluate(`(() => {
      const rows = [...document.querySelectorAll('nav[class*="panelList"] button[class*="panelRow"]')];
      rows[0]?.focus();
      return rows[0]?.getAttribute('aria-label') || null;
    })()`);
    await pressAltArrow('ArrowDown');
    const kb = await snapshot();
    check('Alt+↓ 与拖动一致地移动面板', kb.order[0] === ids[1], JSON.stringify(kb.order));
    check('键盘移动后焦点留在原行', (await cdp.evaluate('document.activeElement?.getAttribute("aria-label")')) === labels[0]);
    check('键盘移动有 toast 播报', (await cdp.evaluate(`!!document.querySelector('[data-dsh-pin-toast]')`)) === true);
  }

  /* ---------- 6. 并排布局下可拖 ---------- */
  await cdp.evaluate(`window.__dshPin.setSidebarLayout('columns-labels')`);
  await cdp.wait(800);
  const columnRows = await panelRows();
  if (columnRows.length >= 2) {
    await mouseDrag({ x: columnRows[1].x, fromY: columnRows[1].mid, toY: columnRows[0].top + 4 });
    const columns = await snapshot();
    check('并排 · 文字下拖动仍然生效', columns.order[0] === columnRows[1].id, JSON.stringify(columns.order));
  } else {
    skip('并排布局下面板不足两行', String(columnRows.length));
  }
  await cdp.evaluate(`window.__dshPin.setSidebarLayout('columns-icons')`);
  await cdp.wait(800);
  const iconRows = await panelRows();
  if (iconRows.length >= 2) {
    const iconMid = await dragPanelWithProbe(iconRows, 1, iconRows[0].top + 4);
    const icons = await snapshot();
    check('并排 · 图标下拖动仍然生效', icons.order[0] === iconRows[1].id, JSON.stringify(icons.order));
    check('并排 · 图标拖起的是 Logo，不是整行卡片', iconMid.dragImageKind === 'icon', String(iconMid.dragImageKind));
  } else {
    skip('并排图标列下面板不足两行', String(iconRows.length));
  }
  await cdp.evaluate(`window.__dshPin.setSidebarLayout('stacked')`);
  await cdp.wait(600);

  /* ---------- 7. rail 下可拖 ---------- */
  const toggled = await cdp.evaluate(`(() => { const b = document.querySelector('[data-sidebar-toggle]'); b?.click(); return !!b; })()`);
  await cdp.wait(1000);
  const railWidth = await cdp.evaluate(`document.querySelector('nav[class*="panelList"]')?.getBoundingClientRect().width ?? 0`);
  if (toggled && railWidth > 0 && railWidth <= 80) {
    const railRows = await panelRows();
    if (railRows.length >= 2) {
      await mouseDrag({ x: railRows[1].x, fromY: railRows[1].mid, toY: railRows[0].top + 4 });
      const rail = await snapshot();
      check('rail 图标条里拖动仍然生效', rail.order[0] === railRows[1].id, JSON.stringify(rail.order));
    } else {
      skip('rail 下面板不足两行', String(railRows.length));
    }
    await cdp.evaluate(`document.querySelector('[data-sidebar-toggle]')?.click()`);
    await cdp.wait(900);
  } else {
    skip('未进入 rail 状态', `width=${railWidth}`);
  }

  /* ---------- 8. 工作区：置顶区互换保留、拖出清除、不回弹 ---------- */
  const wsOrder = await cdp.evaluate('window.__dshPin.workspaceOrder()');
  if (Array.isArray(wsOrder) && wsOrder.length >= 3) {
    await cdp.evaluate(`localStorage.removeItem('dsh-pin.workspaces.v1'); window.__dshPin.resync()`);
    await cdp.wait(500);
    await clickWorkspacePin(wsOrder[0]);
    await clickWorkspacePin(wsOrder[1]);
    let wsState = await snapshot();
    check('工作区置顶写入两条记录', wsState.records.length === 2, JSON.stringify(wsState.records));

    const wsRows = await workspaceRows();
    if (wsRows.length >= 3) {
      // 置顶区内：第二行拖到第一行前面
      await mouseDrag({ x: wsRows[1].x, fromY: wsRows[1].mid, toY: wsRows[0].top + 4, releaseWait: 1600 });
      wsState = await snapshot();
      check('工作区在置顶区内互换保留两条记录', wsState.records.length === 2, JSON.stringify(wsState.records));

      // 拖出置顶区：第一行拖到第三行后面
      const afterPins = await workspaceRows();
      const top = afterPins[0];
      const third = afterPins[2];
      await mouseDrag({ x: top.x, fromY: top.mid, toY: third.bottom - 5, releaseWait: 2000 });
      const first = await snapshot();
      check('置顶工作区拖出顶部后只清它自己的记录', first.records.length === 1, JSON.stringify(first.records));
      check('拖出的工作区没有被立刻拉回', first.workspaceOrder[0] !== top.id, JSON.stringify(first.workspaceOrder.slice(0, 3)));
      await cdp.wait(1600);
      const second = await snapshot();
      check('等一段时间后顺序仍然稳定（无回弹）', JSON.stringify(second.workspaceOrder) === JSON.stringify(first.workspaceOrder), JSON.stringify(second.workspaceOrder.slice(0, 3)));
      check('工作区松手后执行了一次滑入动画', second.motionStats.workspaceSettles >= 1, JSON.stringify(second.motionStats));

      // 键盘移动工作区
      const kbId = second.workspaceOrder[0];
      await cdp.evaluate(`document.querySelector('[data-row-key="workspace:${kbId}"]')?.focus()`);
      await pressAltArrow('ArrowDown');
      const wsKb = await snapshot();
      check('Alt+↓ 移动工作区并保持焦点', wsKb.workspaceOrder[1] === kbId && (await cdp.evaluate('document.activeElement?.getAttribute("data-row-key")')) === `workspace:${kbId}`, JSON.stringify(wsKb.workspaceOrder.slice(0, 3)));
    } else {
      skip('工作区不足三行', String(wsRows.length));
    }
  } else {
    skip('工作区不足三行，跳过拖动断言', JSON.stringify(wsOrder));
  }
  /* ---------- 9. 减少动态效果：回到插入线 ---------- */
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  await cdp.wait(300);
  await cdp.evaluate(`window.__dshPin.setSidebarLayout('stacked')`);
  await cdp.wait(500);
  const reducedRows = await panelRows();
  if (reducedRows.length >= 2) {
    const beforeDrops = (await snapshot()).motionStats.panelDrops;
    const reducedMid = await dragPanelWithProbe(reducedRows, 1, reducedRows[0].top + 4);
    check(
      '减少动态效果：没有空槽/位移，改为插入线',
      reducedMid.sorting === false && reducedMid.ghost === null && reducedMid.transformed === 0 && reducedMid.dropMarks >= 1,
      JSON.stringify({ sorting: reducedMid.sorting, ghost: reducedMid.ghost, transformed: reducedMid.transformed, lines: reducedMid.dropMarks }),
    );
    check('减少动态效果：不累加动画统计', reducedMid.motionStats.panelDrops === beforeDrops, JSON.stringify(reducedMid.motionStats));
  } else {
    skip('减少动态效果检查：面板不足两行', String(reducedRows.length));
  }
  await cdp.send('Emulation.setEmulatedMedia', { features: [] });

} finally {
  await cdp.evaluate(`(() => {
    try {
      localStorage.removeItem('dsh-pin.panel-order.v1');
      localStorage.removeItem('dsh-pin.panels.v1');
      localStorage.removeItem('dsh-pin.workspaces.v1');
      localStorage.removeItem('dsh-pin.sidebar-layout.v1');
      window.__dshPin?.setSidebarLayout?.('stacked');
    } catch {}
    return true;
  })()`).catch(() => {});
  await cdp.navigate(undefined, { settleMs: 2500 }).catch(() => {});
  cdp.close();
}

const failed = results.filter((item) => !item.ok);
const skipped = results.filter((item) => item.skipped);
console.log(`\n总计 ${results.length} 项断言：${results.length - failed.length - skipped.length} PASS，${failed.length} FAIL，${skipped.length} SKIP。`);
if (failed.length > 0) {
  console.error('失败项：');
  for (const item of failed) console.error(` - ${item.name} :: ${item.detail}`);
  process.exit(1);
}
