# DataForSEO

[Nederlands](https://github.com/tailr-nl/tailr-catalog/blob/main/connectors/dataforseo/README.nl.md)

Search volumes per month, keyword suggestions, Google's results per country and keywords a competitor ranks for. Based on the public [DataForSEO API v3](https://docs.dataforseo.com/v3/); all descriptions are our own text.

**This connector spends money.** Every request except `get_account` and `list_locations` is charged to the balance at DataForSEO. There is no subscription.

## What you need to create

1. An account at [DataForSEO](https://app.dataforseo.com/register), with a confirmed email address.
2. On [API Access](https://app.dataforseo.com/api-access): the **API login** and the **API password**. That is a different password from the one of the account.
3. On [API Settings](https://app.dataforseo.com/api-settings): a low maximum amount per day. That is an extra brake at DataForSEO itself.
4. In Tailr Core: add the connection **DataForSEO** and enter the login and password. The login is an ordinary, visible setting, so you can spot a wrong login; only the password is secret. `get_account` tests the connection and is free.

**Test environment.** With *Environment* set to the test environment, requests go to `sandbox.dataforseo.com`. That is free and returns made-up data in the same form. Every response states `environment`: `live` or `sandbox`.

## Functions

| Function | Level | Cost | What |
| --- | --- | --- | --- |
| `get_account` (code) | read | free | Balance and the price per kind of request for this account. The login is not returned. |
| `list_locations` | read | free | Countries and languages with their codes. |
| `get_search_volume` (code) | write | per request | Search volume per month from Google Ads for 1 to 1000 keywords, up to 47 months back. |
| `get_top_results` (code) | write | per 10 results | Google's ordinary results for one keyword, with position, domain, page and title. |
| `get_keyword_suggestions` (code) | write | per request and per result | Keywords that contain a word, most searched first. |
| `get_competitor_keywords` (code) | write | per request and per result | Keywords a competitor ranks for and your own domain does not. |

The paid functions change nothing, but are at **write** because they cost money: that way they are never repeated automatically or served from a cache. A call by the AI always asks for confirmation (`confirmationRequired: "ai"`). An app that the administrator explicitly sets to Allow makes the request directly; that app then guards the budget itself.

Indicative prices in USD, read on 19 December 2026 at [dataforseo.com/pricing](https://dataforseo.com/pricing): search volume 0.09 per request, Google results 0.002 per 10 results, suggestions and competitors 0.012 per request plus 0.00012 per result. `get_account` returns the prices of your own account.

## Responses

Every paid response has `status`:

- `ok`: succeeded; `partial`: the source returned only a part; `no_results`: the source knows no results;
- `failed`: the source could not carry out the task, with `error.code` and `error.message`. A sign-in error or an outage gives an ordinary Tailr Core error. If DataForSEO refuses with HTTP 402 (balance too low), the message says so.

`cost_usd` is the cost that DataForSEO reports, excluding VAT. `null` means unknown, not zero. After a timeout you cannot see whether you were charged; check the [usage overview](https://app.dataforseo.com/) at DataForSEO.

A keyword without a figure gets `volume: null`. That too is different from 0.

**Google redirects.** Since the end of August 2026, Google puts redirects (`https://google.com/goto?url=…`) in the results instead of the real address. Without an extra option, DataForSEO passes them on with `domain: "google.com"`. `get_top_results` recognises such a result (host `google.com` or `www.google.com`, path `/goto`) and then returns `domain: null` and `unresolved_redirect: true`. The `url` stays the goto address, so the caller can follow it. Unknown is `null`, never `google.com`. Real results do not change.

The connector deliberately does not send `resolve_goto_urls`. That DataForSEO option is free, but makes a request up to 40 seconds longer, up to 260 seconds in total ([explanation](https://dataforseo.com/help-center/how-to-resolve-google-goto-urls-with-dataforseo), [parameters](https://docs.dataforseo.com/v3/serp/google/organic/live/regular/)). The time limit of this function is 125 seconds. After a timeout, the request may already have been paid for while the response is lost; an unresolved address is less bad.

## Limits

Search volume from Google Ads is allowed 12 times per minute per account; the connector applies that to all functions. Each call sends exactly one request to DataForSEO. Search operators such as `site:` are refused, also after a quotation mark, bracket or minus sign (so also `"site:`; an ordinary word with a colon, such as `website:`, is allowed), because DataForSEO charges a higher price for them. `resolve_poisoned_results` is deliberately off: that option costs an extra page.

## What the code may do (manifest)

- **Hosts:** `api.dataforseo.com` and `sandbox.dataforseo.com`.
- `list_locations`: `GET /dataforseo_labs/locations_and_languages`.
- `get_account`: `GET /appendix/user_data`.
- `get_search_volume`: `POST /keywords_data/google_ads/search_volume/live`.
- `get_top_results`: `POST /serp/google/organic/live/regular`.
- `get_keyword_suggestions`: `POST /dataforseo_labs/google/keyword_suggestions/live`.
- `get_competitor_keywords`: `POST /dataforseo_labs/google/domain_intersection/live`.
- The code does not get the password: Tailr Core signs in. The login is an ordinary setting and therefore readable for the code, but it is not used or returned.

## Personal data

The connector returns search figures, web addresses and page titles. `get_account` leaves out the account name. That is why there are no `privacy` markings.

## Testing

`node tests/run.mjs dataforseo` in the root of this repository runs the functions against a simulated DataForSEO API (`tests/dataforseo.test.mts`), without an account, network or costs. The recognition of redirects (0.1.2) has not been tested against the real DataForSEO; that test would cost money.
