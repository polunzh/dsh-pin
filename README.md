**English** | [中文](./README.zh-CN.md)

# dsh-pin

[![npm](https://img.shields.io/npm/v/@polunzh/dsh-pin)](https://www.npmjs.com/package/@polunzh/dsh-pin)
[![Open Plugin Market](https://img.shields.io/endpoint?url=https%3A%2F%2Fdshopen.org%2Fbadge%2F%2540polunzh%2Fdsh-pin.json)](https://dshopen.org/plugins/@polunzh/dsh-pin/)
[![CI](https://github.com/polunzh/dsh-pin/actions/workflows/ci.yml/badge.svg)](https://github.com/polunzh/dsh-pin/actions/workflows/ci.yml)
[![license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

Pin workspaces and sidebar plugin panels to the top of the [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) sidebar — and drag any plugin or workspace row to put it exactly where you want. It also moves the whole plugin panel list above workspace browsing, under a collapsible "Plugins" header that remembers its state, or beside the workspaces as its own column from Settings → Sidebar layout. Hover a row and click 📌 for a one-click move to the top; the pin disappears when you drag that row out of the top block. Order and pins survive reloads and restarts.

![Pinned workspaces and panels](assets/03-pinned.png)

| Hover a workspace row | Hover a plugin panel row |
|---|---|
| ![Workspace row](assets/02-workspace-hover.png) | ![Plugin panel row](assets/04-panel-hover.png) |

The plugin list sits at the top, above Workspaces:

![Plugin section on top](assets/05-top-plugins-en.png)

## Install

```bash
dsh plugin --profile desktop add @polunzh/dsh-pin
```

GitHub and local checkouts work too (`github:polunzh/dsh-pin`, `link:/path/to/dsh-pin`), as does the plugin marketplace in DSH settings. Restart DSH or reload the profile afterwards.

It is listed on [Open Plugin Market](https://dshopen.org/plugins/@polunzh/dsh-pin/) as **DSH Pin**: turn on Custom plugin markets under Plugins → Experimental, then paste `https://dshopen.org/index.json` into Discover → Add index source and install from there. Requires DSH 0.2.2-rc.5 or newer (up to 0.3.0).

## Use

- **Pin a workspace** — hover any row under Workspaces, click 📌. It moves to the top; with several pins the most recent comes first.
- **Pin a panel** — hover any sidebar plugin row (third-party panels, `Plugins`, `Automation tasks`), click 📌. It moves to the front; the other panels keep their current order.
- **Unpin** — click 📌 again, or click the small pin pinned items always display. A panel drops just below the remaining pinned rows. A workspace returns to the slot it held before pinning while that anchor still exists.

The button matches the native row buttons (24×24 hit area) and never opens or collapses the workspace folder behind it. Pinned rows keep a visible pin so their state reads without hovering.

## Reorder by dragging

Drag a plugin row and it lifts under the pointer while its old slot becomes a dashed, accent-tinted gap. The rows spring aside like the macOS Dock, the gap follows the pointer, and the row lands exactly where the gap sits. Workspace rows keep DSH's native drop indicator while dragging and slide into their new position after the drop.

![Dragging a plugin row](assets/09-order-motion-en.png)

The row itself becomes the dashed gap and is hidden while the floating drag image follows the pointer, so the static screenshot only shows the gap.

- **Plugins** keep their order in this browser (`dsh-pin.panel-order.v1`). New panels join at the end. Reordering inside the pinned block keeps the pins; a panel dragged out of the block loses its pin and stays where you dropped it.
- **Workspaces** are persisted by the host through `workspaces.insertBefore`. A pinned workspace dragged away no longer snaps back; pins that end up below an unpinned row are cleared. The dropped group (including expanded sessions) slides into place.
- **Keyboard** — focus a row and press `Alt+↑` / `Alt+↓` to move it one slot. The move is announced with a toast and focus stays on the row.
- **Reduce Motion** — with the system setting on, the gap/lift animation is replaced by the 2px accent line; the drop still lands on the indicated slot.
- In the icon column and the 56px rail only the plugin logo lifts, not a white row card; workspace rows are not rendered in the rail.
- Touch drag is not supported, matching the host's own workspace drag.

## Plugin section on top

The whole plugin list move is the same list the host renders — no copy, no second entry per plugin. A small "Plugins" header with a panel count and a chevron for expansion sits above it.

- Click the header, or focus it and press Enter, to collapse or expand the list. The state is stored per browser under `dsh-pin.panel-section.v1`.
- On a first visit the list is expanded on a normal desktop width and collapsed on a narrow one; an explicit choice always wins afterwards.
- Expanded, the list is capped near one third of the sidebar height and scrolls on its own, so a long plugin list never pushes workspace browsing out of reach.
- Drag the thin grip below the list to raise or lower that cap; arrow keys nudge it and double-click resets. The height is stored per browser under `dsh-pin.panel-section-height.v1`.
- Collapsing only hides the list — it never changes or closes the selected panel.
- When the sidebar collapses to the 56px icon rail, the header hides and the native icon list shows as before.

## Sidebar layout

Settings → Sidebar layout picks how the plugin area sits: stacked on top (default), or side by side as a narrow icon column or a labelled one. The choice applies immediately, stays in this browser (`dsh-pin.sidebar-layout.v1`), and no list is duplicated.

![Settings → Sidebar layout](assets/06-sidebar-layout-en.png)

Side by side with icons at the default 280px sidebar — the plugin column takes 44px, workspaces keep 211px:

![Side by side icon column](assets/07-columns-en.png)

- **Side by side · icons** — 44px column that keeps only the plugin's own logo: badges, unread counters (99+, a bell count) and timers plugins mount on the row (dsh-todo's pomodoro) are hidden so they cannot spill over the workspaces; text-only logos stay. Hovering shows the plugin name in a custom tooltip. Panel pins are hidden here (no room for a second icon next to a 16px glyph), so pin panels in the labelled mode or the stacked layout. There is no collapse chevron in either column mode: the column stays, and the collapse state applies again in the stacked layout.
- **Side by side · labels** — 160px column. It needs the width: drag the sidebar to about 400px or wider, otherwise workspaces keep only 95px and titles get squeezed.
- Switching back to stacked drops the attribute and the grid override, and the sidebar returns to its original layout.

## What DSH already ships

| | Built in | dsh-pin adds |
|---|---|---|
| Workspace order | drag only | drag anywhere, pinned rows no longer spring back |
| Workspace pin state | none | persisted; displaced pins cleared on drag |
| Session pin | `pinnedSessionIds` | left alone |
| Panel `order` | fixed at registration | drag order and pin, saved per browser |
| Panel pin/unpin | native hover pin (sends the panel to "More") | replaced: native pin hidden, dsh-pin's pin pins to top |
| Plugin area position | fixed above workspaces | stacked, or a column beside workspaces |

## How it works

- Workspace order uses the host's own `workspaces.insertBefore` RPC, so the durable registry stores it and every client agrees on it.
- Unpinning a workspace inserts it before the workspace that used to follow it; a missing anchor falls back to the end of the list.
- New workspaces are created at the head of the registry. The plugin watches order changes and pulls the surviving pinned prefix back up, leaving the rest alone.
- Panel order is DOM-only: rows are moved and the full order is stored under `dsh-pin.panel-order.v1`. The first load seeds it from the pinned prefix plus registration order; new panels append.
- Dragging uses the same native HTML5 drag the host already uses for workspaces. During the drag the plugin list is not reordered: every row is translated to its visual slot, the source row becomes the gap, and the DOM commits on drop with a FLIP settle. Pins are trimmed to the contiguous top block.
- Workspace drops keep the host's drag target logic untouched; after the order settles, moved `groupSection`s get one FLIP slide.
- While a workspace is being dragged, the pin self-heal pauses. When the drop settles, pin records that are no longer in the top block are removed, so a manual move is never pulled back.
- Moving the list reuses the host's own `nav[class*="panelList"]`: it records a hidden origin marker, then inserts the native `nav` before the workspace branch. If the expected DOM changes, it puts the `nav` back by the marker and leaves the original sidebar working.
- Newer DSH builds ship their own panel unpin pin (a gray filled pin shown on row hover). dsh-pin hides it and draws its own pin, so each row shows a single pin that turns accent-blue when pinned.
- The panel pin sits inside the row's `panelEntry` (a sibling of the row), so plugins that draw their own right-edge content — like dsh-todo's pomodoro countdown — can measure it and shift aside instead of overlapping.
- A `MutationObserver` re-injects buttons after React re-renders and replays panel order.
- The host half is a no-op; all logic lives in `lib/client.js`.

## Limits

- Web GUI and the desktop web layer only; the TUI has no sidebar.
- "Ungrouped" is not a real workspace and cannot be pinned.
- Workspace order is global to the host; panel order is per browser.
- Touch drag is not supported.
- Reduce Motion disables the Dock gap animation and the drop slide; the accent line returns.
- "More" is not a panel and always stays last.
- Unpinning a panel moves it below the remaining pinned rows rather than back to its old registration slot.
- Depends on internal DOM (`data-row-key`, `panelRow`/`panelEntry`, React fiber), so a major DSH upgrade can disable the buttons until the selectors are updated. The plugin section fails open: with no matching marker it restores the original layout.
- Debug hook: `window.__dshPin` (`workspaceOrder()`, `panelOrder`, `panelPins`, `panelSectionCollapsed`, `panelSectionHeight`, `sidebarLayout`, `setSidebarLayout()`, `lastError`, `reassertPins()`).

## Development

```bash
npm test        # pure-logic unit tests (node:test, no dependencies)
npm run build   # regenerate lib/client.js from src/client-src.js
npm run check   # verify the committed bundle matches the source
```

End-to-end tests need a running DSH web instance and headless Chrome reachable over CDP:

```bash
DSH_PIN_LAB_URL="http://127.0.0.1:3091/?token=…" npm run test:e2e     # sidebar DOM and injection contracts
DSH_PIN_LAB_URL="http://127.0.0.1:3091/?token=…" npm run test:pin     # pin button clickability and regressions
DSH_PIN_LAB_URL="http://127.0.0.1:3091/?token=…" npm run test:panel   # top plugin section (placement, collapse, persistence, rail)
DSH_PIN_LAB_URL="http://127.0.0.1:3091/?token=…" npm run test:layout  # sidebar layout (settings section, both columns, restore, reload, rail)
DSH_PIN_LAB_URL="http://127.0.0.1:3091/?token=…" npm run test:order   # drag reordering (panels, workspaces, pins, keyboard, columns, rail)
```

API contracts and DOM experiments: [docs/API-NOTES.md](docs/API-NOTES.md), [docs/DOM-CONTRACTS.md](docs/DOM-CONTRACTS.md).

## Publishing

CI runs the unit tests and the bundle check. A push to `main` publishes through npm trusted publishing (OIDC) whenever `package.json` carries a new version, so the repo holds no long-lived token.

## License

MIT — see [LICENSE](LICENSE).
