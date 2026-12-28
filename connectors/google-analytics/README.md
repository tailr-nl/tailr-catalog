# Google Analytics 4

[Nederlands](https://github.com/tailr-nl/tailr-catalog/blob/main/connectors/google-analytics/README.nl.md)

Reports from Google Analytics 4 through the Data API (v1beta): visitors, sessions, sources, pages, key events and revenue over any period, realtime visitors, pivot tables, several reports in one call, and searching all dimensions and metrics of the property. Also the setup of the property through the Admin API (v1beta): key events, custom dimensions and metrics, data streams, retention period, and links with Google Ads and Firebase. And from Google's alpha APIs: funnel reports, the quota status, audiences, channel groups, calculated metrics, annotations, BigQuery links, attribution settings, enhanced measurement and event rules. Everything is read-only: Tailr Core changes nothing in Google Analytics.

Based on Google's public Data API and Admin API; the descriptions are our own text.

## Setup

The connector signs in with a **service account** (a technical account with a JSON key), so the connection does not depend on one person and the sign-in does not expire. The setup steps in Tailr Core take you through this one step at a time:

1. In Google Cloud Console, enable the Google Analytics Data API and Admin API.
2. Create a service account and download a JSON key.
3. Paste or drag the key onto the setup page in Tailr Core.
4. In Google Analytics, give the service account the role **Viewer** on the property (*Admin → Property access management*). The setup steps give you the email address of the service account to copy; it is also in the key file (`client_email`).
5. Choose the property from the list.

Steps 1 and 2 can also be done in one go: with one command in **Cloud Shell** (in Google Cloud Console) you enable both APIs, create the service account *Tailr Core* (or use it if it already exists, for example from Search Console) and download the key. The setup steps offer this quick route at the first step.

Are you not an administrator of the property, or would you rather sign in with your own Google account? Then use the variant [Sign in with your own Google account](../google-analytics-signin/). It has the same functions, with an OAuth client instead of a service account.

Scope: `https://www.googleapis.com/auth/analytics.readonly`.

## Functions

| Function | What | For |
| --- | --- | --- |
| `list_properties` | Accounts and properties with their id (Admin API) | everyone |
| `run_report_flat` | Report over a period, as a plain table (code function) | everyone, recommended for the AI |
| `run_report` | The same report in Google's raw form | everyone |
| `run_report_with_identifiers` | Raw report, also with custom dimensions that identify one person | only *Apps (API)* |
| `run_realtime_report` | Visitors of the last 30 minutes, never from the cache | everyone |
| `run_pivot_report` | Pivot table, for example pages against device type | everyone |
| `batch_run_reports` | Up to five reports in one call | everyone |
| `check_compatibility` | Checks whether dimensions and metrics may be combined in one report | everyone |
| `find_dimensions_metrics` | Searches all dimensions and metrics of the property, including custom definitions (code function) | everyone |
| `get_metadata` | The full list of dimensions and metrics (large) | everyone; mainly for apps and dashboards |

Setup of the property (Admin API v1beta, `analyticsadmin.googleapis.com`):

| Function | What | For |
| --- | --- | --- |
| `get_property` | Name, time zone, currency, industry and creation date of the property | everyone |
| `get_data_retention` | How long Google keeps event and user data | everyone |
| `list_data_streams` | Which websites and apps are measured, with measurement id (G-…) | everyone |
| `get_data_stream` | One data stream by number | everyone |
| `list_key_events` | Which events count as a key event (conversion), and how | everyone |
| `list_custom_dimensions` | Custom dimensions with `parameterName` and scope | everyone |
| `list_custom_metrics` | Custom metrics with their unit | everyone |
| `list_google_ads_links` | Linked Google Ads accounts (without the email address of the creator) | everyone |
| `list_firebase_links` | The Firebase link, if there is one | everyone |
| `run_access_report` | Who requested report data and when (access log) | only *Apps (API)*, admin level |

Alpha APIs (Data API v1alpha and Admin API v1alpha). Note: Google calls these parts *alpha* and can change paths, fields and behaviour without notice. That is why every `description` for the AI starts with "Alpha-API van Google: kan veranderen." (Google alpha API: may change), and `context.md` asks the AI to say that it is an alpha function when an unexpected error occurs. If Google breaks something, it is fixed with a patch in this catalog.

| Function | What | For |
| --- | --- | --- |
| `run_funnel_report` | Funnel: how many users reach each step and where they drop out, also per day or broken down | everyone |
| `get_quota` | Quota status for reports, realtime and funnels, never from the cache | everyone |
| `list_audiences` | Audience definitions (not the members), for the dimension `audienceName` | everyone |
| `list_channel_groups` | Default and custom channel groups with their rules | everyone |
| `list_calculated_metrics` | Your own calculated metrics with their formula (`calcMetric:<id>`) | everyone |
| `list_annotations` | Notes on the timeline that explain peaks and dips, with `filter` | everyone |
| `list_bigquery_links` | Whether and how the raw data goes to BigQuery | everyone |
| `get_attribution_settings` | Attribution model and lookback windows | everyone |
| `get_enhanced_measurement` | Which events a web stream measures automatically | everyone |
| `list_event_create_rules` | Rules that create a new event from an event | everyone |
| `list_event_edit_rules` | Rules that rename events or change parameters | everyone |

All functions are `read`, except `run_access_report` (`admin`). That one therefore asks for confirmation from an app too; the administrator can turn that off for this function. The scope stays `analytics.readonly`; the Admin API functions and the alpha functions use a full URL in `path`, and their hosts are listed in `hosts` (or are the host of `baseUrl`).

## Code functions

| Function | What |
| --- | --- |
| `run_report_flat` | Calls `run_report` (`uses`) and turns the response into rows as objects with the dimension and metric name as key and metrics as numbers, with `rowCount`, `nextOffset` for paging, totals if requested, and the quota status if `returnPropertyQuota` is on. By going through `uses` instead of its own `POST`, the function stays at level `read`, and the cache and limits of `run_report` apply. |
| `find_dimensions_metrics` | Fetches the metadata of the property (`GET /properties/*/metadata`) and returns at most 50 matches for a search term, with `apiName`, `uiName`, category, a short description and `customDefinition`. |

The code does not see the key of the service account: Tailr Core adds the sign-in.

## Personal data

GA reports contain counts of groups of visitors, not data about individual people. Google also leaves out small numbers (*thresholding*). A custom dimension can contain something personal, however, such as a customer id. The reports therefore refuse a custom dimension whose name points to one person: a number, key or name of a user, customer, member or account, an email address or a phone number (for example `customUser:customer_id`). `run_report_flat` also looks in filters and comparisons; the other reports only in the dimensions. An app that needs such a dimension uses `run_report_with_identifiers`. Tailr Core only sees the name: if a dimension with personal data is called something else, the only safeguard is the request to the AI in `context.md` not to ask for such values per person. Audience exports with user ids (`audienceExports`) are deliberately not in this connector.

The Admin API is about people: the colleagues who use the property. The access report (`run_access_report`) contains their email address (`userEmail`) and is therefore only for *Apps (API)* (`audience: "api"`): a dashboard or tool can show it, the AI does not see it. A `privacy` marking works per field name, and in Google's row format (`rows[].dimensionValues[].value`) the email address is at a position, not under a name; the marking would then turn every cell into a pseudonym and make the report useless. For `list_google_ads_links`, the email address of whoever created the link (`creatorEmailAddress`) is left out with `transform.exclude`. Measurement Protocol secrets and access rights (access bindings) are not in the connector. According to Google's schema, the alpha responses (audiences, channel groups, calculated metrics, annotations, BigQuery links, settings and rules) contain no email addresses or other data of colleagues; titles and descriptions of annotations are free text written by a colleague.

## Quota

A standard property has 200,000 tokens per day and 40,000 per hour (and 14,000 per hour per Google Cloud project), and at most 10 concurrent requests. An ordinary report costs 1 to 10 tokens. Realtime and funnel reports each have their own quota of the same size; Google counts the access report (`run_access_report`) with the ordinary reports. `get_quota` shows the status of all three. The connector keeps to 1,400 requests per hour and 20,000 per day; by default, one user or app may use a quarter of that per day (*Settings → System & diagnostics*). Tailr Core keeps reports and funnels in the cache for 5 minutes, `check_compatibility` for an hour and `get_metadata` for a day; realtime and `get_quota` never. The Admin API (setup of the property) has its own quota, separate from the tokens: 1,200 requests per minute per project and 600 per minute per user; the setup functions and the alpha lists stay in the cache for an hour, the access report does not.

Google leaves out empty lists: a `list_*` function then returns an empty object `{}`. Every `description` and `context.md` say that this means "there are none", so the AI does not read it as an error.

## Adding a function

1. Take only facts from Google's discovery document (`https://analyticsdata.googleapis.com/$discovery/rest?version=v1beta`, for the Admin API `https://analyticsadmin.googleapis.com/$discovery/rest?version=v1beta`; for alpha `version=v1alpha`): path, method, parameter names, types and allowed values. Write the texts yourself. An Admin API function or alpha function gets a full URL in `path`; an alpha `description` starts with "Alpha-API van Google: kan veranderen."
2. Provide `title` and `summary` in Dutch and English, and a `description` in Dutch for the AI.
3. Raise `version` in `connector.json` and in `connectors/index.json`.
4. Generate the variant again: `node scripts/make-variants.mjs google-analytics` (see `CONTRIBUTING.md`).
5. Run `tailr check connectors/google-analytics` and `tailr check connectors/google-analytics-signin`: without warnings.
