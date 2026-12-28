# Google Search Console

[Nederlands](https://github.com/tailr-nl/tailr-catalog/blob/main/connectors/google-search-console/README.nl.md)

Search performance, sitemaps and URL inspection from Google Search Console. **Read-only**: the connector only asks for the scope `webmasters.readonly` and changes nothing in Search Console.

Based on Google's public Search Console API (v3 for sites, sitemaps and search performance; v1 for URL inspection); all descriptions are our own text.

There is a variant [Google Search Console (sign in)](../google-search-console-signin/README.md) with the same functions, where you sign in with your own Google account instead of a service account. That folder is generated with `node scripts/make-variants.mjs google-search-console`; only change this main connector.

## Setup

1. In Google Cloud Console, enable the **Search Console API** (a new project is fine; so is a project you already use for Google Analytics).
2. In the same project, create a **service account** and download a **JSON key**. Roles in the project are not needed.
3. In Tailr Core, add the connection **Google Search Console** and paste or drag the key file onto the setup page.
4. In Search Console, give the service account access to the property: *Settings → Users and permissions → Add user*, with the permission **Restricted**. Reading is enough. The setup steps give you the email address of the service account to copy; it is also in the key file (`client_email`).
5. Choose the website from the list (*Websites*, `list_sites`); Tailr Core also uses that to test the connection. The website is the default for all functions; the AI can choose another property per call.

Steps 1 and 2 can also be done in one go: with one command in **Cloud Shell** (in Google Cloud Console) you enable the API, create the service account *Tailr Core* (or use it if it already exists, for example from Google Analytics) and download the key. The setup steps offer this quick route at the first step.

The setup steps in Tailr Core take you through these steps, with the right links.

## Functions

All functions have level `read`.

| Function | What |
| --- | --- |
| `list_sites` | All properties the service account can reach, with permission level. |
| `get_site` | One property with the permission level; checks whether a property exists and can be reached. |
| `search_analytics` | Clicks, impressions, CTR and position per search term, page, country, device, day or search appearance. Also for Discover and Google News (`type`), with fresh days (`dataState: all`), counting per page or per property (`aggregationType`) and paging (`startRow`). At most 25,000 rows per call. |
| `search_analytics_all` (code) | Same input as `search_analytics`, but pages through all pages by itself up to `maxRows` (100,000 by default) and returns `complete: true/false`. |
| `list_sitemaps` | Submitted sitemaps with type, last download, errors, warnings and number of URLs; optionally only the sitemaps from one sitemap index. |
| `get_sitemap` | One sitemap with the same fields. `feedpath` is the full URL of the sitemap; Tailr Core encodes it for the address. |
| `inspect_url` | Is a page indexed, and if not, why not: coverage, Google's canonical versus that of the site, last crawl, robots.txt, mobile, rich results, AMP. |

## Limits

- Search performance: Google states 1,200 requests per minute per site and per user (and 40,000 per minute per Google Cloud project); the connector keeps to 600 per minute and stores responses for 10 minutes (sites and sitemaps for an hour).
- Google leaves out empty lists: `list_sites` and `list_sitemaps` then return an empty object `{}`. The `description` and `context.md` say that this means "there are none".
- **URL inspection has its own quota: 2,000 inspections per day and 600 per minute per property.** Tailr Core stores an inspection for an hour, but every new URL counts. The explanation for the AI (`context.md`) therefore says: only inspect what the user mentions, never a whole sitemap. The connector format has no separate limit per function; if you want a stricter limit, turn the function off for roles that do not need it.
- Search performance runs 2 to 3 days behind. With `dataState: all` you also get the fresh days, which can still change.

## What the code may do (manifest)

- **Hosts:** `www.googleapis.com` (sites, sitemaps, search performance), `searchconsole.googleapis.com` (URL inspection) and `oauth2.googleapis.com` (token).
- **Code function `search_analytics_all`:** no requests of its own to Google; it only calls the function `search_analytics` (`uses`), so it stays a read function and the cache and limits of `search_analytics` apply. At most 12 calls per run (10 pages of 25,000 rows is the hard ceiling of 250,000), 120 seconds. The code does not see the key: Tailr Core adds the sign-in.

## Personal data

Search Console contains no personal data: search terms, pages, countries and devices are aggregated. `inspect_url` only shows data about your own pages. The connector therefore has no `privacy` markings.

## Adding a function

The Search Console API is described in Google's discovery document (`https://searchconsole.googleapis.com/$discovery/rest?version=v1`). Take only the facts from it (path, method, parameters, field names, allowed values) and write `title`, `summary` and `description` yourself, like the other functions. Write functions (submitting or deleting a sitemap) need the wider scope `webmasters` and a higher role for the service account; those belong in a separate step, not among the read functions. Raise `version` in `connector.json` and `connectors/index.json`, generate the variant again with `node scripts/make-variants.mjs google-search-console` (see `CONTRIBUTING.md`) and run `tailr check` on both: without warnings.
