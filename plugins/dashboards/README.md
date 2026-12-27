# My dashboards

[Nederlands](https://github.com/tailr-nl/tailr-catalog/blob/main/plugins/dashboards/README.nl.md)

Employees let their AI tool (for example Claude.ai, without installing anything) make a dashboard: *"make a dashboard with the revenue per week and the outstanding invoices"*. The design and the security considerations are in `docs/dashboards.md` (Tailr Core).

## How it works

1. The AI builds an HTML page and saves it with `dashboards__save`, with the functions the page calls in `uses`.
2. The dashboard is listed in *My dashboards* under **To confirm**. The employee sees which functions it uses, can view the code and a preview without data, and confirms it (only in the admin environment, not through the AI).
3. After that they open it under *My dashboards*. It runs in the sandboxed frame of Tailr Core: no normal network requests, no cookies, no access to the admin environment. A browser frame does not stop everything: only confirm a dashboard you asked for. Data only comes through `tailr.call(...)`, only for functions in `uses`, and with the permissions of the viewer.
4. A new version (the AI saves again with the same name) must be confirmed first as well. You can restore older confirmed versions. You can turn dashboards off and delete them.
5. At most 50 dashboards per person and 100 versions per dashboard. Dashboards and versions you already have above that stay and keep working; only saving a new one is refused. *Delete old versions* in the menu of a dashboard makes room: the active version, the newest version and a version awaiting confirmation are kept.

An app or AI tool that signs in for you only reads your dashboards if it may use `dashboards__list` and `dashboards__get`.

## Setting up

1. Install the plugin under *Plugins → Available*.
2. Give roles access under **Access → Permissions**, row *My dashboards*: *Write* to make dashboards (`dashboards__save`), *Read* for `dashboards__list` and `dashboards__get`. Who may make dashboards is therefore a permission, not a setting of the plugin.
3. The settings are on the plugin page, *Settings* tab (`/plugins/dashboards`): through *Plugins → Installed* → *Manage*, or the *Dashboards* menu item for administrators. Tailr Core shows and checks the fields, asks for the sudo confirmation and records every change in the audit log (since 1.3.0, `api.settings.define`, plugin API 1.8):
   - **Maximum size per dashboard** (200 kB by default, at most 2048 kB).
   - **Libraries** from the fixed list of Tailr Core (Chart.js by default).
   - **Read functions only** (on by default): a dashboard cannot change anything then.

You turn the plugin itself on and off in the menu of the plugin page or of its row on *Plugins → Installed* (*Turn off*); it no longer has its own on/off setting. On *My dashboards*, an administrator also sees how many dashboards there are, of how many employees, and how many are waiting for confirmation by their owner.

**Updating from 1.2.x:** the old settings (one `config` object) are moved to the separate fields once, when the plugin loads. Two old settings no longer exist; if there is a warning in the log of the plugin (*Log* tab on the plugin page):
- *Turn on dashboards* was off: turn the plugin off on *Plugins → Installed* (*Turn off* in the menu);
- *Who may make dashboards* was limited to roles: give only those roles *Write* on *My dashboards* under *Access → Permissions*.

## Functions for the AI

| Function | Level | What |
| --- | --- | --- |
| `dashboards__save` | write | Save a dashboard or a new version; always needs confirmation |
| `dashboards__list` | read | The user's own dashboards |
| `dashboards__get` | read | HTML and `uses` of a dashboard, for editing |

**Explanation for the AI** (`api.help`, since plugin API 1.3): a line in the MCP instructions (*"offer to build a dashboard with dashboards__save"*) and the topic `tailr__help topic=dashboards__building`. Only for users who may use a function of this plugin.

In the page: `await tailr.call("webshop__list_orders", { status: "open" })`, `await tailr.tools()`, `tailr.locale`, `tailr.theme`. With `libraries: ["chartjs"]`, `Chart` is available.

## Not in this version

Sharing with colleagues, connecting a server as a workshop, and automatic refreshing. See *Buiten scope* (out of scope) in the design.
