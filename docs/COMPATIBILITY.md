# Compatibility

Verified against DSH `0.4.0-alpha.1` on 2026-12-25 (macOS Desktop Web UI, headless Chrome 159, Node 24).

`engines.dsh` is `^0.3.0-rc.1 || ^0.4.0-alpha.1`.

## 0.4 surfaces reviewed

- Workspace storage v3 / environments: dsh-pin only reads `workspaces.list` (`workspaceId`, `title`) and calls `workspaces.insertBefore`; both remain in the 0.4.0 client service.
- `workspace/follow` environment increments, the Edit workspace dialog and the `workspace.rename` → `workspace.edit` context action rename are not consumed by dsh-pin.
- Panel rows still ship `button.panelRow` inside `div.panelEntry`, with the same class-name substrings and native `panelUnpin` button.
- Workspace rows are 32 px tall in 0.4.0 (34 px in 0.3); the workspace pin button still fits the native row actions.
- In the collapsed rail, the plugin list no longer reserves a scrollbar gutter, keeping panel rows at the native 35–36 px width instead of shrinking them.

## Verified

- `npm test` — 34 pass
- `npm run check` — committed client bundle matches source
- `npm run test:e2e` — 37 pass
- `npm run test:pin` — 15 pass
- `npm run test:panel` — 16 pass
- `npm run test:layout` — 27 pass
- `npm run test:order` — 31 pass
