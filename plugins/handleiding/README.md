# Guide

[Nederlands](https://github.com/tailr-nl/tailr-catalog/blob/main/plugins/handleiding/README.nl.md)

A guide for everyone in your organisation, under *Guide* in the menu: what you can do with Tailr Core, the connections the reader can access with example questions, and who to ask. This used to be part of Tailr Core itself; it is now a plugin, because it is content and not access.

## What it does

- **Default text per language.** The plugin comes with a text in Dutch and English (`content/handleiding.<language>.md`). A new version of the plugin can update that text.
- **Editing in markdown.** On the plugin page, *Edit guide* tab (through *Plugins → Installed* → *Manage*), you edit the text per language, with a preview next to it. *Back to default* removes your changes.
- **After an update.** If the default text has changed since you edited it, you see a notice with the changes per line. Copy what you want and choose *Reviewed, keep my text*.
- **Placeholders,** filled in for each reader:

  | Placeholder | Becomes |
  | --- | --- |
  | `{{organisation}}` (`{{organisatie}}`) | the name of the organisation from the settings, otherwise "your organisation" |
  | `{{admin}}` (`{{beheerder}}`) | the contact from the settings, otherwise the administrators with their email address (an app, or an AI tool without access to `handleiding__read`, gets "your administrator") |
  | `{{connections}}` (`{{koppelingen}}`) | the connections the reader can access, with their level and up to two example questions per connection |

  `{{connections}}` comes from `api.users.tools`: exactly what the AI tool of the reader gets, with their roles and exceptions. My functions and functions of plugins are not included.
- **Safe formatting.** The markdown is converted to HTML by Tailr Core (`api.markdown.render`): all text escaped, no raw HTML, only safe links.
- ***Connected tools*** (in the menu under your name) has a block with a link to the guide (slot `connect`).

## For the AI

The function `handleiding__read` (level *read*) returns the user's guide in markdown, filled in with their own permissions. The MCP instructions have a line telling the AI when to read it (`api.help.instructions`).

Give roles access under **Access → Permissions**, row *Guide*, level *Read*. Without that permission the AI does not see the function or the line; the page in the menu still works.

## Setting up

1. Install the plugin under *Plugins → Available* (or through *Recommended plugins* in the welcome wizard).
2. Fill in the name of the organisation and the contact on the *Settings* tab of the plugin page, and edit the text on the *Edit guide* tab if you want.
3. Give roles access to `handleiding__read` if you want (see above).

Turning the plugin off (*Turn off* in the menu of the plugin page or of its row on *Plugins → Installed*) removes the menu item, the block on *Connected tools* and the function after the restart. The edited text is kept (`tp_handleiding_texts`).

## API

| Route | Who | What |
| --- | --- | --- |
| `GET /api/p/handleiding/guide?locale=nl` | everyone | `{ locale, markdown, html, customized, canEdit }` |
| `GET /api/admin/p/handleiding/texts` | administrator | per language the text, the default and the changes |
| `PUT /api/admin/p/handleiding/text/<language>` | administrator | `{ text }`: save the edited text |
| `DELETE /api/admin/p/handleiding/text/<language>` | administrator | back to the default |
| `POST /api/admin/p/handleiding/text/<language>/accept-default` | administrator | new default reviewed |
| `POST /api/p/handleiding/preview` | administrator | `{ text, locale }` → `{ html }`; a regular route, so the preview does not end up in the audit log |

Test: `node scripts/e2e-handleiding.mjs` in Tailr Core (starts a gateway itself).
