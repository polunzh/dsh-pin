# Security

## Scope

`@polunzh/dsh-pin` is a browser-side DSH client plugin. The host entry
(`lib/index.js`, `apply()`) is an empty function that exists only so the profile
bundle can mount one Loader row.

- It adds no HTTP routes, no background services, no network requests and no
  install-time scripts (`preinstall` / `postinstall` / `prepare`).
- Because it registers no route on `webServer`, no request admission is needed;
  nothing here can be reached over HTTP.
- It reads/writes only:
  - the Host's existing `workspaces.insertBefore` RPC, for workspace ordering,
    which stays under the Host's own permissions;
  - its own `localStorage` keys, all under the `dsh-pin.` prefix:
    - `dsh-pin.workspaces.v1`: pinned workspace ids, the anchor each one
      returns to when unpinned, and when it was pinned
    - `dsh-pin.panels.v1`: pinned panel ids
    - `dsh-pin.panel-order.v1`: panel ids in display order
    - `dsh-pin.panel-section.v1`: whether the plugin section is collapsed
    - `dsh-pin.panel-section-height.v1`: height cap of the plugin section
    - `dsh-pin.sidebar-layout.v1`: stacked or side-by-side layout
- It never reads session content, credentials, files, or environment variables.

The DOM injection depends on DSH internal markup (`data-row-key`, `panelRow`,
React fiber). A DSH upgrade can break the buttons; it cannot make them exfiltrate
data. The plugin section fails open: when the expected markup is missing it
restores the original sidebar and leaves it working.

## Reporting

Please report vulnerabilities privately via GitHub Security Advisories:
https://github.com/polunzh/dsh-pin/security/advisories/new

Do not open a public issue for a security report.
