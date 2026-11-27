#!/usr/bin/env node
/**
 * test/e2e/sidebar-layout.mjs — 侧栏并排布局 E2E 断言。
 *
 * 覆盖：
 *   - 设置里的「侧栏布局」分区（三项、选中态、点击切换）；
 *   - 并排 · 图标（44px）与并排 · 文字（160px）的网格、列宽与行样式；
 *   - 切回上下堆叠后属性与坐标复原；
 *   - 刷新后按 localStorage 保持；
 *   - 宿主 rail（折叠）时不叠加并排。
 *
 * 选择器与 CSS Modules 哈希无关（data-* 与结构定位），可跨 DSH 小版本运行。
 *
 * 环境变量（与 cdp.mjs 一致）：
 *   DSH_PIN_LAB_URL / DSH_PIN_CDP / DSH_PIN_TARGET
 *
 * 运行：node test/e2e/sidebar-layout.mjs
 * 退出码：0 全部通过（允许 SKIP），1 有 FAIL。
 */

import { CDP } from './cdp.mjs';

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
}

function finish() {
  const failed = results.filter((item) => !item.ok);
  const skipped = results.filter((item) => item.skipped);
  console.log(`\n总计 ${results.length} 项断言：${results.length - failed.length - skipped.length} PASS，${failed.length} FAIL，${skipped.length} SKIP。`);
  if (failed.length > 0) {
    console.error('失败项：');
    for (const item of failed) console.error(` - ${item.name} :: ${item.detail}`);
    process.exit(1);
  }
}

const cdp = await CDP.connect();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 匿名 profile 首次进入会弹「Get started」模态框，挡住设置与侧栏命中。 */
async function dismissOnboarding() {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const open = await cdp.evaluate(`!!document.querySelector('[role="dialog"]')`).catch(() => false);
    if (!open) return true;
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
    await sleep(400);
  }
  return false;
}

async function waitFor(expression, timeoutMs = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      if (await cdp.evaluate(expression)) return true;
    } catch {
      /* 页面切换中，重试 */
    }
    await sleep(400);
  }
  return false;
}

const toggleSidebar = () =>
  cdp.evaluate(`(() => { const b = document.querySelector('button[class*="toggle"][aria-label]'); b?.click(); return !!b; })()`);

const rootWidth = () =>
  cdp.evaluate(`(() => {
    const nav = document.querySelector('nav[class*="panelList"]');
    const root = nav?.closest('[class*="_root"]');
    return root ? +root.getBoundingClientRect().width.toFixed(1) : null;
  })()`);

/** rail 状态下并排会被宿主关掉，跑断言前先把侧栏展开。 */
async function ensureExpanded() {
  const width = await rootWidth();
  if (width !== null && width <= 80) {
    await toggleSidebar();
    await waitFor(
      `(() => { const nav = document.querySelector('nav[class*="panelList"]'); const root = nav?.closest('[class*="_root"]'); return !!root && root.getBoundingClientRect().width > 80; })()`,
      8000,
    );
    await sleep(800);
  }
}

/** 上下堆叠的插件区可能被上一次运行收起：先展开，断言才有稳定的目标。 */
async function ensureSectionExpanded() {
  await cdp.evaluate(`(() => {
    const header = document.querySelector('[data-dsh-pin-panel-section-header]');
    if (header && header.getAttribute('aria-expanded') === 'false' && !header.hidden) {
      header.click();
      return true;
    }
    return false;
  })()`);
  await sleep(400);
}

/** 打开设置 → 点「侧栏布局」。返回分区是否渲染。 */
async function openSection() {
  await cdp.evaluate(`(() => {
    const account = [...document.querySelectorAll('button[aria-haspopup="menu"]')]
      .find((node) => /^(Account menu|账号菜单|账户菜单)$/.test(node.getAttribute('aria-label') || ''));
    account?.click();
    return !!account;
  })()`);
  await sleep(800);
  const opened = await cdp.evaluate(`(() => {
    const item = [...document.querySelectorAll('[role="menuitem"], button')]
      .find((node) => /^(Settings|设置)$/.test((node.innerText || '').trim().split(String.fromCharCode(10))[0].trim()));
    item?.click();
    return !!item;
  })()`);
  if (!opened) return false;
  await sleep(1000);
  const clicked = await cdp.evaluate(`(() => {
    const item = [...document.querySelectorAll('button')]
      .find((node) => /^(Sidebar layout|侧栏布局)$/.test((node.innerText || '').trim()));
    item?.click();
    return !!item;
  })()`);
  if (!clicked) return false;
  await sleep(700);
  return (await cdp.evaluate(`!!document.querySelector('.dsh-pin-settings')`)) === true;
}

async function closeSettings() {
  await cdp.evaluate(`(() => {
    const dialog = document.querySelector('[role="dialog"]');
    const close = dialog
      ? [...dialog.querySelectorAll('button')].find((b) => /close|关闭/i.test(b.getAttribute('aria-label') || ''))
      : null;
    close?.click();
    return !!close;
  })()`);
  await sleep(500);
}

/** 读一次并排/堆叠的几何与样式快照。 */
async function snapshot() {
  return cdp.evaluate(`(() => {
    const scrollport = document.querySelector('[data-sidebar-scrollport]');
    const section = document.querySelector('[data-dsh-pin-panel-section]');
    const nav = document.querySelector('nav[class*="panelList"]');
    const region = document.querySelector('[class*="regionArea"]');
    const rect = (el) => (el ? { x: +el.getBoundingClientRect().x.toFixed(1), w: +el.getBoundingClientRect().width.toFixed(1) } : null);
    const title = nav?.querySelector('[class*="panelTitle"]');
    const pin = document.querySelector('.dsh-pin-button[data-dsh-pin="panel"]');
    const row = nav?.querySelector('button[class*="panelRow"]');
    return {
      layout: window.__dshPin?.sidebarLayout ?? null,
      attr: scrollport?.getAttribute('data-dsh-pin-panel-layout') ?? null,
      colVar: scrollport?.style.getPropertyValue('--dsh-pin-plugin-col') ?? '',
      cols: scrollport ? getComputedStyle(scrollport).gridTemplateColumns : null,
      dividerBg: scrollport ? getComputedStyle(scrollport).backgroundImage : null,
      dividerSize: scrollport ? getComputedStyle(scrollport).backgroundSize : null,
      sectionDivider: section ? getComputedStyle(section).borderRightWidth : null,
      panelListCount: document.querySelectorAll('nav[class*="panelList"]').length,
      section: rect(section),
      nav: rect(nav),
      region: rect(region),
      titleDisplay: title ? getComputedStyle(title).display : null,
      pinDisplay: pin ? getComputedStyle(pin).display : null,
      headerHidden: document.querySelector('[data-dsh-pin-panel-section-header]')?.hidden ?? null,
      navHidden: nav?.hidden ?? null,
      rowTitle: row?.getAttribute('title') ?? null,
      rowTooltipAttr: row?.hasAttribute('data-dsh-pin-tooltip') ?? false,
      localStorageValue: localStorage.getItem('dsh-pin.sidebar-layout.v1'),
    };
  })()`);
}

await cdp.setViewport(1600, 1000);
await cdp.navigate(undefined, { settleMs: 4500 }).catch(() => {});
await cdp.setViewport(1600, 1000);
await waitFor('!!window.__dshPin && !!document.querySelector("[data-dsh-pin-panel-section]")');
await dismissOnboarding();
await ensureExpanded();
// 上一轮截图或手工操作可能留下别档布局：先复位再断言默认值。
await cdp.evaluate(`window.__dshPin.setSidebarLayout('stacked')`);
await sleep(500);
await ensureSectionExpanded();
const initial = await snapshot();
check('插件已挂载（window.__dshPin 可用）', initial.layout !== null);
check('默认布局为上下堆叠，且未写死并排属性', initial.layout === 'stacked', `layout=${initial.layout}`);

/* ---------- 1. 设置分区 ---------- */
const section = await openSection();
check('设置里出现「侧栏布局」分区', section === true);
if (section) {
  const ui = await cdp.evaluate(`(() => {
    const choices = [...document.querySelectorAll('.dsh-pin-settings-choice')];
    return {
      count: choices.length,
      labels: choices.map((b) => b.querySelector('.dsh-pin-settings-choice-title')?.textContent ?? ''),
      selected: choices.map((b) => b.getAttribute('data-selected')),
      minis: document.querySelectorAll('.dsh-pin-settings-mini svg').length,
      radios: choices.map((b) => b.getAttribute('role')),
      hint: document.querySelector('.dsh-pin-settings-hint')?.textContent ?? '',
    };
  })()`);
  check('分区提供三个带缩略图的单选卡', ui.count === 3 && ui.minis === 3 && ui.radios.every((r) => r === 'radio'), `labels=${JSON.stringify(ui.labels)}`);
  check('当前布局在分区里处于选中态', ui.selected[0] === 'true', JSON.stringify(ui.selected));

  /* ---------- 2. 并排 · 图标 ---------- */
  await cdp.evaluate(`document.querySelectorAll('.dsh-pin-settings-choice')[1]?.click()`);
  await sleep(600);
  const icons = await snapshot();
  check('切到并排·图标：写入属性与 44px 变量', icons.attr === 'columns-icons' && icons.colVar === '44px', `attr=${icons.attr} col=${icons.colVar}`);
  check('并排·图标：插件列 44px、工作区在右且变窄', icons.section?.w === 44 && icons.region.x > icons.section.x && icons.region.w < icons.nav.w + icons.region.w, JSON.stringify({ section: icons.section, region: icons.region }));
  check(
    '并排分割线画在滚动区背景上并铺满高度（不随插件列表结束）',
    /linear-gradient/.test(icons.dividerBg || '') && /100%/.test(icons.dividerSize || '') && icons.sectionDivider === '0px',
    JSON.stringify({ bg: icons.dividerBg?.slice(0, 40), size: icons.dividerSize, border: icons.sectionDivider }),
  );
  check('并排·图标：插件列表只有一份、标签隐藏', icons.panelListCount === 1 && icons.titleDisplay === 'none', `title=${icons.titleDisplay}`);
  check('并排·图标：面板图钉隐藏、不再挂原生 title', icons.pinDisplay === 'none' && icons.rowTooltipAttr === false && icons.rowTitle === null, `pin=${icons.pinDisplay} title=${icons.rowTitle}`);
  check('并排·图标：折叠箭头隐藏、面板列表常驻', icons.headerHidden === true && icons.navHidden === false, `header=${icons.headerHidden} nav=${icons.navHidden}`);

  // 悬浮名称：图标列只有 Logo，名字由自绘 tooltip 补
  const tip = await cdp.evaluate(`(async () => {
    const row = document.querySelectorAll('nav[class*="panelList"] button[class*="panelRow"]')[1];
    const label = row.getAttribute('aria-label');
    row.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 120));
    const tip = document.querySelector('[data-dsh-pin-tip]');
    const shown = tip ? { text: tip.textContent, x: Math.round(tip.getBoundingClientRect().x) } : null;
    document.body.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 60));
    return { label, shown, gone: !document.querySelector('[data-dsh-pin-tip]') };
  })()`);
  check('并排·图标：悬停显示插件名称 tooltip，离开即消失', tip.shown?.text === tip.label && tip.gone === true && tip.shown.x > 0, JSON.stringify(tip));

  // 第三方角标与运行时覆盖：图标列里只留 Logo，切走恢复
  const overlays = await cdp.evaluate(`(async () => {
    const row = document.querySelector('nav[class*="panelList"] button[class*="panelRow"]');
    const entry = row.closest('[class*="panelEntry"]');
    const glyph = row.querySelector('span[class*="panelGlyph"]');
    const badge = document.createElement('span');
    badge.id = 'dsh-pin-probe-badge';
    badge.textContent = '99+';
    glyph.appendChild(badge);
    const timer = document.createElement('span');
    timer.id = 'dsh-pin-probe-timer';
    timer.textContent = '12:34';
    row.appendChild(timer);
    const chip = document.createElement('span');
    chip.id = 'dsh-pin-probe-chip';
    chip.textContent = '3';
    entry.appendChild(chip);
    await new Promise((r) => setTimeout(r, 400));
    const display = (id) => getComputedStyle(document.getElementById(id)).display;
    return { badge: display('dsh-pin-probe-badge'), timer: display('dsh-pin-probe-timer'), chip: display('dsh-pin-probe-chip') };
  })()`);
  check(
    '并排·图标：插件角标、行内计时器、行外计数都被隐藏，只保留 Logo',
    overlays.badge === 'none' && overlays.timer === 'none' && overlays.chip === 'none',
    JSON.stringify(overlays),
  );
  check('并排·图标：偏好写入 localStorage', icons.localStorageValue === 'columns-icons', String(icons.localStorageValue));

  /* ---------- 3. 并排 · 文字 ---------- */
  await cdp.evaluate(`document.querySelectorAll('.dsh-pin-settings-choice')[2]?.click()`);
  await sleep(600);
  const labels = await snapshot();
  check('切到并排·文字：属性与 160px 变量', labels.attr === 'columns-labels' && labels.colVar === '160px', `attr=${labels.attr} col=${labels.colVar}`);
  check('并排·文字：插件列 160px、工作区在其右侧', labels.section?.w === 160 && labels.region.x === labels.section.x + labels.section.w + 9, JSON.stringify({ section: labels.section, region: labels.region }));
  check('并排·文字：插件名可见、图钉恢复', labels.titleDisplay === 'block' && labels.pinDisplay !== 'none', `title=${labels.titleDisplay} pin=${labels.pinDisplay}`);
  check('并排·文字：角标恢复、行上有原生 title', labels.rowTooltipAttr === true && labels.rowTitle !== null, `title=${labels.rowTitle}`);
  const overlaysBack = await cdp.evaluate(`(() => {
    const ids = ['dsh-pin-probe-badge', 'dsh-pin-probe-timer', 'dsh-pin-probe-chip'];
    const shown = ids.map((id) => {
      const node = document.getElementById(id);
      return node ? getComputedStyle(node).display !== 'none' : true;
    });
    for (const id of ids) document.getElementById(id)?.remove();
    return shown.every(Boolean);
  })()`);
  check('并排·文字：角标、计时器、行外计数恢复显示', overlaysBack === true);

  /* ---------- 4. 回到堆叠 ---------- */
  await cdp.evaluate(`document.querySelectorAll('.dsh-pin-settings-choice')[0]?.click()`);
  await sleep(600);
  const stacked = await snapshot();
  check('切回上下堆叠：属性与变量清掉', stacked.attr === null && stacked.colVar === '', `attr=${stacked.attr}`);
  check('切回上下堆叠：插件区与工作区回到同一列同宽', stacked.section?.x === stacked.region.x && stacked.section?.w === stacked.region.w, JSON.stringify({ section: stacked.section, region: stacked.region }));
  check('切回上下堆叠：面板标签与图钉恢复', stacked.titleDisplay === 'block' && stacked.pinDisplay !== 'none', `title=${stacked.titleDisplay}`);

  /* ---------- 5. 刷新后保持 ---------- */
  await cdp.evaluate(`document.querySelectorAll('.dsh-pin-settings-choice')[1]?.click()`);
  await sleep(500);
  await closeSettings();
  await cdp.send('Page.enable');
  await cdp.send('Page.reload', { ignoreCache: false });
  const ready = await waitFor('!!window.__dshPin && !!document.querySelector("[data-dsh-pin-panel-section]")', 30000);
  check('刷新后插件重新挂载', ready === true);
  const afterReload = await snapshot();
  check('刷新后保持并排·图标', afterReload.layout === 'columns-icons' && afterReload.attr === 'columns-icons' && afterReload.section?.w === 44, `layout=${afterReload.layout} w=${afterReload.section?.w}`);

  /* ---------- 6. rail 不叠加并排 ---------- */
  await toggleSidebar();
  const collapsed = await waitFor(
    `(() => { const nav = document.querySelector('nav[class*="panelList"]'); const root = nav?.closest('[class*="_root"]'); return !!root && root.getBoundingClientRect().width <= 80; })()`,
    8000,
  );
  const rail = await snapshot();
  check('rail：宿主折叠后移除并排属性', collapsed === true && rail.attr === null, `attr=${rail.attr} root=${await rootWidth()}`);

  await toggleSidebar();
  await waitFor('!!document.querySelector(\'[data-row-key^="workspace:"]\')', 8000);
  await sleep(600);
  const back = await snapshot();
  check('展开后按偏好恢复并排·图标', back.attr === 'columns-icons' && back.section?.w === 44, `attr=${back.attr} w=${back.section?.w} root=${await rootWidth()}`);

  /* ---------- 7. 收尾：恢复默认 ---------- */
  await cdp.evaluate(`window.__dshPin.setSidebarLayout('stacked')`);
  await sleep(500);
  const final = await snapshot();
  check('恢复默认布局', final.attr === null && final.layout === 'stacked');
}

cdp.close();
finish();
