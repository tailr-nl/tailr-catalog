# Announcement

[Nederlands](https://github.com/tailr-nl/tailr-catalog/blob/main/plugins/mededeling/README.nl.md)

A short announcement at the top of every page of Tailr Core, for example *"From Monday you can also use Exact."* This used to be part of Tailr Core itself (*Message to everyone* on the admin overview); it is now a plugin, because it is not about access.

## What it does

- **Text in markdown,** in Dutch and optionally in English. Without an English text, everyone sees the Dutch one. Below the text is who wrote it and when.
- **End date** (optional): up to and including that day, in the time zone of the server. After that nobody sees it anymore; the *Announcement* tab then shows *Expired*.
- **Audience:** everyone, or only certain roles. If a chosen role is deleted and no other is left, nobody sees the announcement until you choose again; the *Announcement* tab says so.
- **Colour:** information, good news or warning.
- **Dismissing** (on by default): whoever clicks *Dismiss* no longer sees this announcement. If you change it, everyone sees it again.
- Administrators see an *Edit* button with the announcement.

The announcement is shown in the `banner` slot (`api.slots`). Tailr Core draws the block with its safe markdown converter: all text escaped, no raw HTML, only safe links.

## Setting up

1. Install the plugin under *Plugins → Available*.
2. On the plugin page, *Settings* tab (`/plugins/mededeling`; through *Plugins → Installed* → *Manage*, or *Edit* on the *Announcement* tab or in the banner), write the text, choose the end date, the roles and the colour, and save. Tailr Core checks the values, asks for the sudo confirmation and records every change in the audit log (since 1.2.0, `api.settings.define`, plugin API 1.8). The markdown preview is in the field itself.
3. To remove it: clear the Dutch text and save.

| Field | Default | |
| --- | --- | --- |
| Text (Dutch) | empty | markdown, at most 2000 characters; empty = no announcement |
| Text (English) | empty | without an English text, everyone sees the Dutch one |
| End date | empty | `YYYY-MM-DD` (or `DD-MM-YYYY`), up to and including that day; empty = no end. If the date is not valid, nobody sees the announcement; this is shown on the *Announcement* tab and in the log |
| For whom | everyone | everyone, or only the roles below. Choosing a role sets this to the roles; to show it to everyone again, choose *Everyone* |
| Roles | nothing selected | the roles that see it |
| Colour | information | information, good news or warning |
| Allow dismissing | on | |

The *Announcement* tab on the plugin page shows the current situation (for whom, until when, how often dismissed, expired) and a preview in the chosen colour. When updating from 1.1.x, the existing announcement is moved once, and whoever had already dismissed it does not see it again.

Turning the plugin off (*Turn off* in the menu of the plugin page or of its row on *Plugins → Installed*) removes the banner. The settings are kept.

## API

| Route | Who | What |
| --- | --- | --- |
| `GET`/`PUT /api/admin/plugins/mededeling/settings` | administrator | the *Settings* tab of Tailr Core: `PUT` with `{ values: { textNl, textEn, until, audience, roles, tone, dismissible } }` |
| `GET /api/admin/p/mededeling/status?locale=nl` | administrator | `{ announcement, expired, dismissed, today, html }` for the screen |
| `POST /api/p/mededeling/dismiss` | user | dismiss this version |

Test: `node scripts/e2e-mededeling.mjs` in Tailr Core (starts a gateway itself).
