# Pinterest

[Nederlands](https://github.com/tailr-nl/tailr-catalog/blob/main/connectors/pinterest/README.nl.md)

Boards, your own pins, placing a pin after confirmation, and impressions, saves and clicks per pin or for the whole account. Based on the public Pinterest API v5 (OpenAPI description in [pinterest/api-description](https://github.com/pinterest/api-description)); all descriptions are our own text.

## What you need to create

1. A **Pinterest business account** (free). You can convert a personal account through *Settings → Account management*.
2. An **app** at [developers.pinterest.com/apps](https://developers.pinterest.com/apps/) (*Connect app*), signed in with that account. Pinterest reviews the request; the app starts with **Trial access**.
3. In the app (*Manage*): under *Redirect URIs*, the **redirect address** that Tailr Core shows for this connection (the setup steps give it to you to copy). Note the **App ID** and the **App secret key**.
4. In Tailr Core: add the connection **Pinterest**, enter the App ID and secret key and click **Connect**. Sign in to Pinterest and give permission.
5. Choose the **Default board** for new pins (from `list_boards`). Optional: fill in **Allowed domains** (e.g. `voorbeeld.nl`), so that `create_pin` can only use images and links of your own shop.

**Trial and Standard.** With Trial access the app can read, but **cannot place pins** on your real account: Pinterest refuses `POST /pins` with 403 ("Apps with Trial access may not create Pins in production"). `create_pin` then returns a message that says so. Daily limits also apply (see below). For real pins, request *Standard access* on the page of the app; Pinterest asks for a short video in which the app places a pin.

**Sandbox.** With the setting *Pinterest environment* you choose between the real account and the sandbox (`api-sandbox.pinterest.com`). In the sandbox, an app with Trial access can place pins; they do not appear on your real account. This is useful for testing and for recording the video for Standard access. Both addresses are fixed in the connector, so the secret key stays in place when you switch. Pinterest does give a separate sign-in per environment: after switching, connect with Pinterest again. Set the choice back to the real account as soon as Standard access has been approved.

## Permissions (scopes)

The connector only asks for `boards:read`, `boards:write`, `pins:read`, `pins:write` and `user_accounts:read`. Pinterest requires `boards:write` in addition to `pins:write` for placing a pin; the connector itself does not create or change boards. Secret boards and pins (`*_secret`) are not requested.

Pinterest gives an access token of 30 days and a refresh token of 60 days, which is valid for another 60 days after each renewal. Tailr Core renews by itself; if the connection is not used for 60 days, you sign in again.

## Functions

| Function | Level | What |
| --- | --- | --- |
| `get_user_account` | read | The connected account: type, business name, website, counts. Tests the connection. |
| `list_boards` (code) | read | Boards with id, name, description, privacy and number of pins; paging with `bookmark`. If Pinterest returns no boards while the account does have them, you get `items: null` with a reason (see below). |
| `list_pins` (code) | read | Your own pins, newest first, of the account or of one board: compact (title, description, link, board, image), optionally with `pin_metrics`. |
| `create_pin` (code) | write | One pin with an image from an https address, title (≤100), description (≤800), link (≤2048) and alt text (≤500). A call by the AI always asks for confirmation in Tailr Core (`confirmationRequired: "ai"`). An app that the administrator explicitly sets to Allow for `create_pin` places the pin directly; the app takes care of the human step itself. Refuses a pin with the same title and link as one of the newest pins on the board, unless `allow_duplicate`. |
| `get_pin_analytics` (code) | read | Impressions, saves, pin clicks and outbound clicks (or other metrics) over a period of at most 90 days, per pin (at most 25) or for the account; optionally per day. |

**No boards, but the account does have them.** If `GET /boards` returns an empty list on the first page, `list_boards` requests `GET /user_account` once. If the account has boards according to Pinterest (`board_count` > 0), the response is not a bare empty list but:

```json
{ "environment": "sandbox", "items": null, "bookmark": null, "board_count": 3,
  "reden_code": "sandbox_omgeving", "reden": "De koppeling staat op de sandbox van Pinterest …", "bron_melding": null }
```

`reden_code` is `sandbox_omgeving` (the setting *Pinterest environment* is on the sandbox; the boards of the real account are not there), `bron_gaf_geen_borden` (real environment, but still empty: e.g. only secret boards or another account), `aantal_onbekend` (number unknown), `controle_mislukt` (the check itself failed; `bron_melding` then has the message from Pinterest) or `onverwacht_antwoord` (unexpected response). Pinterest gives no message with an empty list; `bron_melding` is then `null`. An account that really has no boards (`board_count` 0) returns `items: []`. Every response states `environment` (`live` or `sandbox`).

**Preparing a pin as a draft** is not part of this connector: Pinterest has no drafts in the API. The application that uses the connector does that (e.g. your own work app), and calls `create_pin` only after the user has confirmed.

## Limits

Pinterest counts per user and app, in categories: reading (`org_read`) 1,000 per minute, writing (`org_write`, placing pins) 100 per minute, analytics (`org_analytics`) 60 per minute, and at most 100 requests per second. **With Trial access** these are daily limits: 1,000 reads, 300 writes, 1,000 analytics and 1,000 requests per day in total. The connector keeps to 100 per minute and stores the response of `get_user_account` for an hour. The code functions (including `list_boards`) always fetch fresh data. Analytics go back at most 90 days.

## What the code may do (manifest)

- **Hosts:** `api.pinterest.com` (API and token), `api-sandbox.pinterest.com` (the same for the sandbox) and `www.pinterest.com` (sign-in page).
- `list_boards`: `GET /boards`, and with an empty first page one `GET /user_account`.
- `list_pins`: `GET /pins` and `GET /boards/*/pins`.
- `create_pin`: `GET /boards/*/pins` (check for a duplicate pin) and `POST /pins`. A board id is checked (digits only) before it goes into a path.
- `get_pin_analytics`: `GET /pins/*/analytics` and `GET /user_account/analytics`; at most 26 requests per run.
- The code sees no token or secret: Tailr Core adds the sign-in.

## Personal data

The connector returns no data about other people: only your own boards, your own pins and aggregated figures. `get_user_account` leaves out the username and only returns data of the business account. That is why there are no `privacy` markings.

## Testing

`node tests/run.mjs pinterest` in the root of this repository runs the code functions against a simulated Pinterest API (`tests/pinterest.test.mts`), without an account or network.
