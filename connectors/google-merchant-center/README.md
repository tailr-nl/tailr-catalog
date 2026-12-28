# Google Merchant Center

[Nederlands](https://github.com/tailr-nl/tailr-catalog/blob/main/connectors/google-merchant-center/README.nl.md)

Products and their status, disapprovals with reason and solution, a summary per status, and clicks and impressions from the free listings. **Read-only** in normal use; the only exception is the one-time registration of the project during setup (see below).

Based on Google's public **Merchant API v1** (`merchantapi.googleapis.com`; discovery documents `products_v1`, `issueresolution_v1`, `reports_v1` and `accounts_v1`); all descriptions are our own text.

## Why the Merchant API and not the Content API

The Merchant API has been generally available since July 2025 and is, according to Google, the successor of the Content API for Shopping. The Content API was sunset on 18 August 2026: since 1 September 2026 it returns `410 Gone` more and more often, and at the beginning of 2027 it is switched off completely. The beta version `v1beta` of the Merchant API no longer exists either. This connector therefore only uses `v1`.

## What you need to create

1. **Enable the Merchant API** in a Google Cloud project (a project you already use for Google Analytics or Search Console is fine too).
2. A **service account** with a **JSON key** in the same project. Roles in the project are not needed. Steps 1 and 2 can be done in one go with the **Cloud Shell** command that the setup steps offer.
3. In Tailr Core: add the connection **Google Merchant Center** and paste or drag the key file onto the setup page.
4. In Merchant Center (*Settings → People and access → Add person*): add the email address of the service account, **with Admin access for now**. The setup steps give you the address to copy; it is also in the key file (`client_email`).
5. Fill in the **Merchant Center account** of the connection (the number at the top right in Merchant Center, or choose it from `list_accounts`).
6. **Register the project once**: in Tailr Core, run the function `register_gcp_project` one time (test button of the function on the page of the connection). Google has required this since the Merchant API: without registration, every call returns `401` with *GCP project … is not registered with the merchant account*. Registering only works with Admin access, for an account with a **verified website**, and not for a test account. `developerEmail` is optional: an ordinary Google account (not a service account) that receives messages about the API.
7. **Set the access back**: in Merchant Center, give the service account **Read-only** plus **Performance and insights**, and remove Admin. In Tailr Core, turn off `register_gcp_project` for all roles.

Google has no read-only scope for the Merchant API: the connector asks for `https://www.googleapis.com/auth/content`. You therefore use the access in Merchant Center to make sure the service account cannot change anything (step 7). *Read-only* is enough for products and statuses; *Performance and insights* is needed for the reports (`search_reports`, `free_listing_performance`).

## Functions

| Function | Level | What |
| --- | --- | --- |
| `list_accounts` | read | Accounts the service account can reach. Tests the connection and is the list to choose the account from. |
| `list_products` (code) | read | Products, one page per call: offer id, title, link, image, price, availability, brand, GTIN, MPN, verdict (`approved`, `pending`, `disapproved`), status per destination and number of issues. |
| `list_product_issues` (code) | read | Products with issues (by default disapproved or shown less), with code, severity, field, reason, solution, countries and link to the explanation per issue; plus a count per issue. Pages through the products by itself up to `max_products`. |
| `product_status_summary` | read | Numbers of active, pending, disapproved and expiring products per destination and country, with the issues and the number of products per issue (`aggregateProductStatuses`). |
| `free_listing_performance` (code) | read | Impressions, clicks and click-through rate from the free listings (`marketing_method = 'ORGANIC'`) over a period, per product, per day or in total. |
| `search_reports` | read | Your own report query (Merchant Center Query Language), e.g. on `product_performance_view`. Reads with `POST` (`readsWithPost`). |
| `register_gcp_project` | admin | Only during setup: registers the project once. Asks for confirmation on every call. Turn it off afterwards. |

## Limits

Google publishes no fixed numbers for the Merchant API. Each group of methods has a daily limit and a limit per minute, which Google sets itself (for products about twice the number of products per day); the daily limit restarts at 12:00 UTC. Too many requests give `429 RESOURCE_EXHAUSTED`. The connector keeps to 120 requests per minute and stores responses for 10 minutes (accounts for an hour). Changed products are visible after a few minutes.

## What the code may do (manifest)

- **Hosts:** `merchantapi.googleapis.com` and `oauth2.googleapis.com` (token).
- `list_products`: `GET /products/v1/accounts/*/products`, one request.
- `list_product_issues`: the same path, at most 12 pages of 1,000 products (ceiling 10,000).
- `free_listing_performance`: no requests of its own; only calls `search_reports` (`uses`), so it stays a read function. The account id is checked (digits only) and offer ids may not contain quotation marks, so the input cannot change the query.
- The code does not see the key: Tailr Core adds the sign-in.

## Personal data

Merchant Center contains no personal data here: products, statuses and aggregated figures. That is why there are no `privacy` markings.

## Testing

`node tests/run.mjs google-merchant-center` in the root of this repository runs the code functions against a simulated Merchant API (`tests/google-merchant-center.test.mts`), without an account or network.

## Adding a function

Take only the facts from Google's discovery documents (`https://merchantapi.googleapis.com/$discovery/rest?version=products_v1`, etc.): path, method, parameters, field names, allowed values. Write `title`, `summary` and `description` yourself. Write functions (inserting or changing products) do not belong in this connector. Raise `version` in `connector.json` and `connectors/index.json` and run `tailr check`.

## Shipping settings (0.2.0)

Give your own app read access to get_shipping_settings. This function uses the existing Merchant connection. It reads the services and rate groups of the account without returning the addresses of warehouses, and for a carrier rate without the postcode of origin. An account rate does not prove which amount is shown for an individual item. Check the feed as well.
