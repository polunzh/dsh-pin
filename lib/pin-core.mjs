/**
 * dsh-pin 的纯逻辑核心。
 *
 * 这里只放可单测的纯函数：置顶/取消置顶的移动计划、多置顶记录维护、
 * 面板顺序计划、localStorage 记录解析。DOM 与 RPC 在 src/client-src.js。
 *
 * 记录约定：
 * - 工作区置顶记录：{ workspaceId, restoreBeforeId, pinnedAt }
 *   restoreBeforeId 是该工作区被置顶前，紧跟在它后面的工作区 id；
 *   取消置顶时插回这个锚点，从而实现「精确还原」。锚点消失时追加到末尾。
 * - 插件面板置顶：['panel-a', 'panel-b']，最近置顶的在前。
 */

export const WORKSPACE_RECORD_VERSION = 1;

/**
 * 解析顶部插件区的折叠状态。显式保存值优先；首次使用时窄视口默认收起。
 * @param {unknown} stored localStorage 中的字符串
 * @param {boolean} narrow 当前是否为窄视口
 * @returns {boolean} true 表示收起
 */
export function resolvePanelSectionCollapsed(stored, narrow) {
  if (stored === "collapsed") return true;
  if (stored === "expanded") return false;
  return narrow === true;
}

/** 侧栏布局的合法值：上下堆叠、并排（图标）、并排（图标 + 文字）。 */
export const SIDEBAR_LAYOUTS = ["stacked", "columns-icons", "columns-labels"];

/**
 * 解析侧栏布局偏好。缺失、旧值或非法值一律按上下堆叠处理。
 * @param {unknown} stored localStorage 中的原始值
 * @returns {"stacked"|"columns-icons"|"columns-labels"}
 */
export function resolveSidebarLayout(stored) {
  return SIDEBAR_LAYOUTS.includes(stored) ? stored : "stacked";
}

/**
 * 并排时插件列占的宽度（像素）；上下堆叠返回 0。
 * @param {unknown} layout 布局值
 * @returns {number}
 */
export function pluginColumnWidth(layout) {
  if (layout === "columns-icons") return 44;
  if (layout === "columns-labels") return 160;
  return 0;
}

/**
 * 归一化用户拖拽出来的插件区高度（像素）。
 * @param {unknown} value localStorage 原始值或数字
 * @param {{min:number, max:number, fallback:number|null}} bounds
 * @returns {number|null} 落在 [min,max] 的整数像素；无有效值时返回 fallback
 */
export function clampPanelSectionHeight(value, { min, max, fallback = null }) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  const lo = Number.isFinite(min) ? min : 0;
  const hi = Number.isFinite(max) && max >= lo ? max : lo;
  return Math.round(Math.min(hi, Math.max(lo, n)));
}

/** 只接受非空字符串 id。 */
export function cleanId(value) {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

/**
 * 解析工作区置顶记录。损坏或历史版本的数据退化为空表，不抛错。
 * @param {unknown} raw localStorage 里的原始字符串或已是数组
 * @returns {{workspaceId: string, restoreBeforeId: string|null, pinnedAt: number}[]}
 */
export function parseWorkspaceRecords(raw) {
  let value = raw;
  if (typeof raw === "string") {
    if (raw.trim() === "") return [];
    try {
      value = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const records = [];
  for (const item of value) {
    if (item === null || typeof item !== "object") continue;
    const workspaceId = cleanId(item.workspaceId);
    if (workspaceId === null || seen.has(workspaceId)) continue;
    seen.add(workspaceId);
    const restoreBeforeId = cleanId(item.restoreBeforeId);
    const pinnedAt = Number.isFinite(item.pinnedAt) ? item.pinnedAt : 0;
    records.push({ workspaceId, restoreBeforeId, pinnedAt });
  }
  return records;
}

/** 序列化工作区置顶记录。 */
export function serializeWorkspaceRecords(records) {
  return JSON.stringify(
    (Array.isArray(records) ? records : []).map((record) => ({
      workspaceId: record.workspaceId,
      restoreBeforeId: record.restoreBeforeId === undefined ? null : record.restoreBeforeId,
      pinnedAt: Number.isFinite(record.pinnedAt) ? record.pinnedAt : 0,
    })),
  );
}

/** 查找某工作区的置顶记录。 */
export function findWorkspaceRecord(records, workspaceId) {
  if (!Array.isArray(records)) return null;
  return records.find((record) => record.workspaceId === workspaceId) ?? null;
}

/** 写入一条记录（同 id 覆盖），返回新数组。 */
export function upsertWorkspaceRecord(records, record) {
  const base = Array.isArray(records) ? records : [];
  const next = base.filter((item) => item.workspaceId !== record.workspaceId);
  next.push(record);
  return next;
}

/** 删除某工作区的记录，返回新数组。 */
export function removeWorkspaceRecord(records, workspaceId) {
  return (Array.isArray(records) ? records : []).filter(
    (record) => record.workspaceId !== workspaceId,
  );
}

/**
 * 计划一次「置顶工作区」。
 *
 * @param {{order: string[], workspaceId: string, now?: number}} input
 *   order 是宿主当前工作区顺序（items.map(workspaceId)）。
 * @returns {null | {move: boolean, beforeId: string|undefined, record: object}}
 */
export function planPinWorkspace({ order, workspaceId, now = Date.now() }) {
  const id = cleanId(workspaceId);
  const list = Array.isArray(order) ? order.map(cleanId).filter(Boolean) : [];
  const index = list.indexOf(id);
  if (index === -1) return null;

  // 记录「被置顶前后面是谁」，供取消时精确还原。
  const restoreBeforeId = list[index + 1] ?? null;
  const record = { workspaceId: id, restoreBeforeId, pinnedAt: now };

  if (index === 0) {
    // 已经在最上面：仍写记录，让「取消置顶」可用，但不需要移动。
    return { move: false, beforeId: undefined, record };
  }
  return { move: true, beforeId: list[0], record };
}

/**
 * 计划一次「取消置顶工作区」。
 *
 * @param {{order: string[], workspaceId: string, record: object}} input
 * @returns {null | {move: boolean, beforeId: string|undefined}}
 *   beforeId 为 undefined 表示追加到末尾（insertBefore 省略锚点即追加）。
 */
export function planUnpinWorkspace({ order, workspaceId, record }) {
  const id = cleanId(workspaceId);
  const list = Array.isArray(order) ? order.map(cleanId).filter(Boolean) : [];
  const index = list.indexOf(id);
  if (index === -1) return null;

  const anchor = record ? cleanId(record.restoreBeforeId) : null;
  if (anchor !== null && anchor !== id && list.includes(anchor)) {
    const anchorIndex = list.indexOf(anchor);
    // 已经紧挨在锚点前面就是原位，无需移动。
    return { move: anchorIndex !== index + 1, beforeId: anchor };
  }
  // 锚点已消失（被删除/被移到别处）：回退到末尾。
  return { move: index !== list.length - 1, beforeId: undefined };
}

/** 两段 id 序列是否完全相同。 */
function sameSequence(left, right) {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

/**
 * 计算「置顶项在前」的目标顺序。
 *
 * 置顶项保持它们当前已经存在的先后顺序（用户拖拽过置顶项时尊重拖拽结果），
 * 其余工作区保持当前相对顺序。宿主新建工作区会插到最前面，所以这个顺序
 * 和目标顺序不一致时就说明置顶项被挤下去了。
 *
 * @param {{order: string[], pinnedIds: string[]}} input
 * @returns {string[]} 目标顺序；没有存活置顶项时返回当前顺序的副本。
 */
export function orderWithPinnedFirst({ order, pinnedIds }) {
  const list = (Array.isArray(order) ? order : []).map(cleanId).filter(Boolean);
  const pinned = new Set((Array.isArray(pinnedIds) ? pinnedIds : []).map(cleanId).filter(Boolean));
  const pinnedLive = list.filter((id) => pinned.has(id));
  if (pinnedLive.length === 0) return [...list];
  return [...pinnedLive, ...list.filter((id) => !pinned.has(id))];
}

/**
 * 计算把置顶项恢复到列表最前所需的最小移动序列（用于顺序自愈）。
 *
 * 每个 move 都是 `workspaces.insertBefore(workspaceId, beforeId)` 的一次调用，
 * 依次执行即可得到 `orderWithPinnedFirst` 的顺序；返回空数组表示已经正确。
 *
 * @param {{order: string[], pinnedIds: string[], limit?: number}} input
 *   limit 兜底上限，默认按存活置顶项数 + 1 截断，避免异常数据导致死循环。
 * @returns {{workspaceId: string, beforeId: string}[]}
 */
export function planPinRestore({ order, pinnedIds, limit }) {
  const list = (Array.isArray(order) ? order : []).map(cleanId).filter(Boolean);
  const pinned = new Set((Array.isArray(pinnedIds) ? pinnedIds : []).map(cleanId).filter(Boolean));
  const live = list.filter((id) => pinned.has(id));
  if (live.length === 0) return [];

  const target = orderWithPinnedFirst({ order: list, pinnedIds });
  if (sameSequence(list, target)) return [];

  const maxMoves = Number.isFinite(limit) && limit > 0 ? limit : live.length + 1;
  const current = [...list];
  const moves = [];
  // 前 live.length 个位置就是目标前缀；逐个位置把该在的置顶项挪过来。
  for (let index = 0; index < target.length && moves.length < maxMoves; index += 1) {
    const wanted = target[index];
    // 非置顶项处在目标位置说明它前面的置顶前缀已经就位。
    if (current[index] === wanted) continue;
    if (!pinned.has(wanted)) continue;
    const from = current.indexOf(wanted);
    const beforeId = current[index];
    if (from === -1 || beforeId === undefined || beforeId === wanted) continue;
    // 与宿主 insertBefore 同语义：先摘掉目标，再插到锚点前面。
    const without = current.filter((id) => id !== wanted);
    const at = without.indexOf(beforeId);
    if (at === -1) continue;
    current.length = 0;
    current.push(...without.slice(0, at), wanted, ...without.slice(at));
    moves.push({ workspaceId: wanted, beforeId });
  }
  return moves;
}

/**
 * 把置顶集合切换一次：已在置顶里则取消，否则插到最前（最近置顶优先）。
 * @param {string[]} pins
 * @param {string} panelId
 * @returns {string[]}
 */
export function togglePanelPin(pins, panelId) {
  const list = Array.isArray(pins) ? pins.map(cleanId).filter(Boolean) : [];
  const id = cleanId(panelId);
  if (id === null) return list;
  if (list.includes(id)) return list.filter((item) => item !== id);
  return [id, ...list];
}

/** 丢弃已不再注册的面板 id，保留置顶顺序。 */
export function prunePanelPins(pins, panelIds) {
  const live = new Set((Array.isArray(panelIds) ? panelIds : []).map(cleanId).filter(Boolean));
  return (Array.isArray(pins) ? pins.map(cleanId).filter(Boolean) : []).filter((id) =>
    live.has(id),
  );
}

/**
 * 计算面板列表的目标顺序：置顶面板按置顶新→旧在前，其余保持当前顺序。
 * @param {string[]} panelIds 当前 DOM/注册顺序
 * @param {string[]} pins 置顶 id（最近置顶在前）
 * @returns {string[]}
 */
export function planPanelOrder(panelIds, pins) {
  const ids = (Array.isArray(panelIds) ? panelIds : []).map(cleanId).filter(Boolean);
  const live = new Set(ids);
  const pinOrder = (Array.isArray(pins) ? pins.map(cleanId).filter(Boolean) : []).filter((id) =>
    live.has(id),
  );
  const pinned = new Set(pinOrder);
  return [...pinOrder, ...ids.filter((id) => !pinned.has(id))];
}

/** 解析面板置顶记录；损坏退化为空表。 */
export function parsePanelPins(raw) {
  let value = raw;
  if (typeof raw === "string") {
    if (raw.trim() === "") return [];
    try {
      value = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const pins = [];
  for (const item of value) {
    const id = cleanId(item);
    if (id === null || seen.has(id)) continue;
    seen.add(id);
    pins.push(id);
  }
  return pins;
}

/** 序列化面板置顶记录。 */
export function serializePanelPins(pins) {
  return JSON.stringify(Array.isArray(pins) ? pins : []);
}

/**
 * 取顺序开头的连续置顶项。
 *
 * 置顶项必须构成列表最前面的连续区块；拖动后只有仍在这个区块里的项保留置顶。
 * @param {string[]} order 当前完整顺序
 * @param {string[]} pins 置顶 id
 * @returns {string[]} 从第 1 位开始连续属于置顶集合的 id
 */
export function pinnedPrefix(order, pins) {
  const list = (Array.isArray(order) ? order : []).map(cleanId).filter(Boolean);
  const live = new Set((Array.isArray(pins) ? pins : []).map(cleanId).filter(Boolean));
  const prefix = [];
  for (const id of list) {
    if (!live.has(id)) break;
    prefix.push(id);
  }
  return prefix;
}

/**
 * 解析面板完整顺序。损坏、非数组、重复项一律归一为干净数组。
 * @param {unknown} raw localStorage 原始字符串或数组
 * @returns {string[]}
 */
export function parsePanelOrder(raw) {
  let value = raw;
  if (typeof raw === "string") {
    if (raw.trim() === "") return [];
    try {
      value = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const order = [];
  for (const item of value) {
    const id = cleanId(item);
    if (id === null || seen.has(id)) continue;
    seen.add(id);
    order.push(id);
  }
  return order;
}

/** 序列化面板完整顺序。 */
export function serializePanelOrder(order) {
  return JSON.stringify(
    (Array.isArray(order) ? order : []).map(cleanId).filter(Boolean),
  );
}

/**
 * 把保存的顺序归一成当前可用的顺序：保留已知 id 的顺序，补上缺失的，
 * 丢弃已卸载的。新出现（或从未排过序）的面板按注册顺序排在末尾。
 * @param {string[]} saved 保存的顺序
 * @param {string[]} live 当前存在的面板 id
 * @param {string[]} base 注册顺序（可选，用于补缺）
 * @returns {string[]}
 */
export function normalizePanelOrder(saved, live, base = []) {
  const liveIds = (Array.isArray(live) ? live : []).map(cleanId).filter(Boolean);
  const liveSet = new Set(liveIds);
  const seen = new Set();
  const order = [];
  for (const item of Array.isArray(saved) ? saved : []) {
    const id = cleanId(item);
    if (id === null || seen.has(id) || !liveSet.has(id)) continue;
    seen.add(id);
    order.push(id);
  }
  for (const item of Array.isArray(base) ? base : []) {
    const id = cleanId(item);
    if (id === null || seen.has(id) || !liveSet.has(id)) continue;
    seen.add(id);
    order.push(id);
  }
  for (const id of liveIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    order.push(id);
  }
  return order;
}

/**
 * 计算一次拖动落点后的完整顺序。
 * @param {{order: string[], draggedId: string, targetId: string, place: "before"|"after"}} input
 * @returns {string[]} 新顺序；目标无效或拖到自己身上时返回原顺序的副本
 */
export function planPanelDrop({ order, draggedId, targetId, place }) {
  const list = (Array.isArray(order) ? order : []).map(cleanId).filter(Boolean);
  const dragged = cleanId(draggedId);
  const target = cleanId(targetId);
  if (dragged === null || target === null || dragged === target) return [...list];
  if (!list.includes(dragged) || !list.includes(target)) return [...list];
  const without = list.filter((id) => id !== dragged);
  let index = without.indexOf(target);
  if (index === -1) return [...list];
  if (place === "after") index += 1;
  return [...without.slice(0, index), dragged, ...without.slice(index)];
}

/**
 * 把一项在顺序里移动一格。
 * @param {string[]} order
 * @param {string} id
 * @param {number} delta -1 上移，+1 下移
 * @returns {string[] | null} 新顺序；越界或 id 不存在时返回 null
 */
export function movePanelByStep(order, id, delta) {
  const list = (Array.isArray(order) ? order : []).map(cleanId).filter(Boolean);
  const target = cleanId(id);
  if (target === null) return null;
  const index = list.indexOf(target);
  if (index === -1) return null;
  const next = index + (Number(delta) < 0 ? -1 : Number(delta) > 0 ? 1 : 0);
  if (next === index || next < 0 || next >= list.length) return null;
  const copy = [...list];
  copy.splice(index, 1);
  copy.splice(next, 0, target);
  return copy;
}

/**
 * 置顶一个面板：移到最前，并写在置顶集合最前。
 * @param {{order: string[], pins: string[], id: string}} input
 * @returns {{order: string[], pins: string[]} | null}
 */
export function planPanelPin({ order, pins, id }) {
  const panelId = cleanId(id);
  if (panelId === null) return null;
  const list = (Array.isArray(order) ? order : []).map(cleanId).filter(Boolean);
  const pinList = (Array.isArray(pins) ? pins : []).map(cleanId).filter(Boolean);
  return {
    order: [panelId, ...list.filter((item) => item !== panelId)],
    pins: [panelId, ...pinList.filter((item) => item !== panelId)],
  };
}

/**
 * 取消置顶一个面板：清掉标记，把它移到剩余置顶区块之后。
 * 没有其它置顶项时位置不变。
 * @param {{order: string[], pins: string[], id: string}} input
 * @returns {{order: string[], pins: string[]}}
 */
export function planPanelUnpin({ order, pins, id }) {
  const panelId = cleanId(id);
  const list = (Array.isArray(order) ? order : []).map(cleanId).filter(Boolean);
  const pinList = (Array.isArray(pins) ? pins : []).map(cleanId).filter(Boolean);
  const nextPins = pinList.filter((item) => item !== panelId);
  if (panelId === null || !pinList.includes(panelId)) {
    return { order: list, pins: nextPins };
  }
  const without = list.filter((item) => item !== panelId);
  const prefix = pinnedPrefix(without, nextPins);
  if (prefix.length === 0) return { order: list, pins: nextPins };
  const anchor = prefix[prefix.length - 1];
  const at = without.indexOf(anchor);
  if (at === -1) return { order: list, pins: nextPins };
  return {
    order: [...without.slice(0, at + 1), panelId, ...without.slice(at + 1)],
    pins: nextPins,
  };
}

/**
 * 按视觉顺序计算每个槽位的顶坐标（相对列表内容）。
 * @param {string[]} order 视觉顺序
 * @param {Record<string, number>} heights 每行高度
 * @param {number} gap 行距（像素）
 * @param {number} base 第一行的顶坐标
 * @returns {Record<string, number>}
 */
export function panelSlotTops(order, heights, gap, base = 0) {
  const tops = {};
  let y = Number.isFinite(base) ? base : 0;
  const spacing = Number.isFinite(gap) && gap > 0 ? gap : 0;
  for (const rawId of Array.isArray(order) ? order : []) {
    const id = cleanId(rawId);
    if (id === null) continue;
    tops[id] = y;
    const height = Number(heights ? heights[id] : NaN);
    y += (Number.isFinite(height) && height > 0 ? height : 0) + spacing;
  }
  return tops;
}

/**
 * 指针落在哪个槽位：按当前视觉顺序的槽位中线判断，返回「源行插到其余行之间」的新顺序。
 * 用槽位中线而不是过渡中的实时中心，避免行还在动画时目标反复变化。
 *
 * @param {{order: string[], heights: Record<string, number>, gap?: number, base?: number,
 *          sourceId: string, pointerY: number}} input
 * @returns {{order: string[], index: number}} index 为插入到其余行之间的位置；源行无效时 index=-1
 */
export function resolvePanelGap({ order, heights, gap = 0, base = 0, sourceId, pointerY }) {
  const list = (Array.isArray(order) ? order : []).map(cleanId).filter(Boolean);
  const source = cleanId(sourceId);
  if (source === null || !list.includes(source)) return { order: [...list], index: -1 };
  const tops = panelSlotTops(list, heights, gap, base);
  const others = list.filter((id) => id !== source);
  const pointer = Number(pointerY);
  let index = 0;
  if (Number.isFinite(pointer)) {
    for (const id of list) {
      if (id === source) continue;
      const height = Number(heights ? heights[id] : NaN);
      const safeHeight = Number.isFinite(height) && height > 0 ? height : 0;
      const middle = tops[id] + safeHeight / 2;
      if (pointer < middle) break;
      index += 1;
    }
  }
  return {
    order: [...others.slice(0, index), source, ...others.slice(index)],
    index,
  };
}

/** 从 `data-row-key="workspace:<uuid>"` 里取工作区 id。 */
export function workspaceIdFromRowKey(key) {
  if (typeof key !== "string") return null;
  const prefix = "workspace:";
  if (!key.startsWith(prefix)) return null;
  return cleanId(key.slice(prefix.length));
}
