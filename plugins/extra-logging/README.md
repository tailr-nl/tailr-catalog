# Extra logging

[Nederlands](https://github.com/tailr-nl/tailr-catalog/blob/main/plugins/extra-logging/README.nl.md)

Forwards every function call and every admin change to a file (one JSON object per line), a webhook (POST with JSON) and/or syslog (UDP, RFC 5424). The log of Tailr Core itself stays as it is.

- **Settings** on the plugin page, *Settings* tab (`/plugins/extra-logging`, through *Plugins → Installed* → *Manage*), in two cards:
  - *What:* function calls (on by default), only write actions (off by default), admin changes (on by default);
  - *Where:* file, webhook, webhook secret and syslog (empty by default: nowhere).

  Tailr Core checks the values, asks for the sudo confirmation and records every change in the audit log; the secret never goes back to the browser (since 1.3.0, `api.settings.define`, plugin API 1.8). When updating from 1.2.x, the old settings are moved once.
- **The *Extra logging* tab** on the plugin page shows what goes where, how much was sent or failed since the restart, a button for a test message, and the *Reported answers*. If a destination is not valid (a relative path, an address without http(s), syslog not as host or host:port), this is shown at the top of that tab and in the log of the plugin (*Log* tab), and that destination is skipped until you change it.
- **Webhook address** (since 1.4.0): the same address check as Tailr Core. A public address always works, with https or http. Use https: over http the lines are sent unencrypted. An internal address (such as `localhost`, `10.…` or `192.168.…`) only works if the server administrator lists it in `OUTBOUND_ALLOWED_HOSTS`. Redirects are not followed: set the final address. If you use an internal log server, add it to that list before you update; otherwise nothing is sent to the webhook, and the *Extra logging* tab shows why.
- A webhook secret adds `X-Tailr-Signature: sha256=<HMAC of the body>`.
- For read calls, only the names of the parameters are sent, as in the log of Tailr Core.
- The file path must be absolute and writable for the gateway, for example `/data/logs/tailr-core.jsonl`.
- **Reported answers:** with the function `extra-logging__feedback`, users report through their AI that an answer is wrong. The reports are on the *Extra logging* tab and go to the same destinations as `type: "feedback"`. Give roles access under *Access → Permissions*, in the *Extra logging* row (level Write). At most 20 reports per person in 24 hours, and 10,000 in total. Existing reports are never removed automatically: when the list is full, new reports are refused until you choose *Delete all*.
- **Large lines to syslog** (since 1.5.0): a line that does not fit in one UDP packet is sent shortened, with `"truncated": true`, only the names of the parameters and long texts cut off. The file and the webhook get the full line.
