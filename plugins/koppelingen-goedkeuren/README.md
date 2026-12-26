# Approve connections

[Nederlands](https://github.com/tailr-nl/tailr-catalog/blob/main/plugins/koppelingen-goedkeuren/README.nl.md)

New connections, connectors (saving and updating) and Git sources that come through the AI wait for approval by an administrator. By default that is another administrator than the requester.

- **Where:** the requests are listed under **To confirm** in Tailr Core, with *From: Approve connections* (since 2.0.0, through `api.pending`). You confirm or reject them there, with a note if you like. They count in the number shown in the menu.
- **Connection through the AI:** you approve it in advance. The AI gets a setup link anyway, and the requester may then set up that connector for 24 hours, also with a guide. After that, the next step asks for approval again. If the request contains a connector itself, the approval only covers exactly that content.
- **Connection from the admin environment** (setting *always*, since 2.3.0): after approval, the requester finishes the connection on the setup page of Tailr Core. That page only works for the requester, with a button on the *Admin overview* and on the *Approve connections* tab; the approver reads in the request beforehand that the requester finishes it, and afterwards under *View result* of the handled request. The same applies to a new version of a connector that first needs new settings.
  - Secrets in the request are not passed on: the requester enters them again on the setup page. The other values are already filled in, except for a variant of a connector: the requester then enters everything again.
  - The button works for 24 hours. If the link has expired in the meantime (after 30 minutes), the button asks for a new one, for the same version of the connector. If that version was not recorded or the connector has changed, the requester makes the request again.
  - The link is only kept in memory, not in the email, the log or the stored result. After a restart of Tailr Core or a reload of the plugin the button is gone and the requester makes the request again. After only a reload, the old link keeps the short name in use for at most 30 minutes: wait that long, or choose another short name.
- **Connector with a connection:** if a request saves a connector and makes a connection with it right away (`connect`), the approver sees both. After approval the requester finishes it on the setup page, as above; the connector is saved at that moment too.
- **Connector or Git source:** after approval, the plugin carries out the request on behalf of the requester. If that fails, the item is set to *Failed* with the reason.
- **What the approver sees** (since 2.4.0): address, hosts, sign-in, functions, functions with code, their requests and the functions they call, the other connections the connector needs, the SQL of database functions, webhooks, files and the explanation for the AI; for an update the connection, the old and new version and what changes; for a source also the branch and folder. For a connection also the names of the settings that are filled in and the existing connections it uses. The content of code files is not shown, only their name and size. Long lists are shortened, with the number that was left out.
- **Changing a Git source:** another address, branch or folder needs approval too. Name, token and on or off do not.
- **Connector as a zip file:** is refused while the plugin guards that action, because the approver cannot see the content. Save the connector itself instead, with `files`.
- **Email:** approvers get an email from Tailr Core for each new request; the requester gets an email about the decision, in English and Dutch (if there is a mail server).
- **Secrets:** tokens in a request are only stored encrypted with the item and are erased after the decision.
- **Settings** on the plugin page, *Settings* tab (`/plugins/koppelingen-goedkeuren`, through *Plugins → Installed* → *Manage*). Tailr Core checks the values, asks for the sudo confirmation and records every change in the audit log (since 2.2.0, `api.settings.define`, plugin API 1.8):
  - **what waits for approval:** only what comes through the AI (default), or always;
  - **whether requesters may approve their own requests** (not by default; useful with a single administrator).
- **The *Approve connections* tab** on the plugin page shows the current situation and points to *To confirm*. If there is only one administrator and requesters may not approve their own requests, a warning is shown on the *Admin overview* (their own requests then stay waiting).
- **Who can approve:** all administrators. That is no longer a setting (since 2.2.0): a plugin does not manage access in its settings.
- **Updating from 2.1.x:** the old settings are moved to the separate fields once, when the plugin loads. If only certain administrators were approvers, a warning is written to the log of the plugin (*Log* tab): all administrators can now approve new requests.
- **Updating from 1.x:** open requests from the plugin's own list move to *To confirm* automatically at startup.
