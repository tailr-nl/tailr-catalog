# Tailr catalog

The official catalog of **connectors**, **plugins** and **translations** for [Tailr Core](https://tailr.nl): the open-source gateway that gives an organisation central, controlled access to AI on top of its own business systems.

Tailr Core uses this repository as its default source. Nothing from it is installed automatically: an administrator chooses what to add, in *Connections → Available* or *Plugins → Available*. You can also add it, a fork, or your own repository with the same layout as a source for your own installation, in *Settings → Sources*.

## Layout

```
connectors/     Connectors: how Tailr Core reaches a system (REST, GraphQL, SOAP, MCP, databases).
                index.json lists them. Code in a connector always runs in Tailr Core's sandbox.
plugins/        Plugins: new capabilities in Tailr Core itself (trusted code, no sandbox).
                One folder per plugin; recommended.json lists the ones the setup wizard suggests.
translations/   Translations of the admin environment: index.json and one file per language.
                English is built into Tailr Core; Dutch (nl.json) and other languages come from here.
tests/          Tests of connector code against mocked APIs: node tests/run.mjs [connector].
schemas/        JSON schemas for connector.json, plugin.json, translation files and translations/index.json.
scripts/        Tools for maintainers: variants of connectors, and making a release (RELEASING.md).
```

| Connector | What |
| --- | --- |
| [bol](connectors/bol/) | Offers and why they are offline, orders with the latest delivery date, shipments, returns, invoices, commission, insights, performance indicators and competing offers; creates offers and changes price, stock and delivery time after confirmation, and incoming webhooks (Retailer API v10, Offer API v11, Subscriptions API v11, client credentials, code functions) |
| [DataForSEO](connectors/dataforseo/) | Monthly search volumes, keyword suggestions, Google results per country and keywords of competitors; paid per request, always after confirmation (API v3, code functions) |
| [Exact Online](connectors/exact-online) | General ledger, entries, matching status, bank lines (OAuth2, code functions) |
| [GitHub](connectors/github.json) | Repositories, files, issues and pull requests |
| [Google Analytics 4](connectors/google-analytics) | Reports, realtime visitors, pivot tables, funnels and a search through all dimensions and metrics (Data API), the setup of the property such as key events and custom dimensions (Admin API), annotations and quota (alpha APIs); read only (service account, code functions; [signing in with your own Google account](connectors/google-analytics-signin) as a variant) |
| [Google Merchant Center](connectors/google-merchant-center/) | Products and their status, disapprovals with reasons, a summary per status, and clicks and impressions from the free listings (Merchant API v1, service account, code functions) |
| [Google Search Console](connectors/google-search-console/) | Search performance (also Discover and Google News), sitemaps and URL inspection, read only (service account; [signing in with your own Google account](connectors/google-search-console-signin/) as a variant) |
| [Matomo](connectors/matomo.json) | Website statistics, read only |
| [Mollie](connectors/mollie) | Payments, refunds, customers, mandates, subscriptions, settlements and more: the full API v2 (126 functions, code functions for settlements), and incoming webhooks |
| [MyParcel](connectors/myparcel/) (beta) | Dutch shipments: look up the status, prepare and book PostNL packages and CheapCargo pallets, create PostNL returns, fetch A6 labels, and incoming webhooks for status changes; mostly for an app of your own (code functions) |
| [Pinterest](connectors/pinterest/) | Boards, your own pins, placing a pin after confirmation, and analytics per pin or account (API v5, OAuth2, code functions) |

| Plugin | What |
| --- | --- |
| [ai-clients](plugins/ai-clients) | Decide which AI tools and apps (OAuth clients) may connect |
| [dashboards](plugins/dashboards) | Let employees have their AI build dashboards that run sandboxed, with their own permissions |
| [extra-logging](plugins/extra-logging) | Send every call and admin change to a file, a webhook or syslog |
| [handleiding](plugins/handleiding) | A guide for everyone, with example questions per connection; the admin edits it in markdown |
| [koppelingen-goedkeuren](plugins/koppelingen-goedkeuren) | Connections and sources created through the AI wait for an admin's approval |
| [mededeling](plugins/mededeling) | An announcement at the top of every page, for everyone or certain roles |

Tailr Core is in English; the Dutch translation is [translations/nl.json](translations/nl.json). Connectors and plugins give their titles in English, with Dutch where the screens need it (`{ "en": "…", "nl": "…" }`).

## Make your own

- Start from an existing connector or plugin, and keep the `"$schema"` line: your editor then completes and checks `connector.json` and `plugin.json`.
- Check before you open a pull request or upload: `pnpm exec tailr check <folder>`, inside a checkout of Tailr Core (not `npx tailr`: on npm that is an unrelated package). It runs the same check Tailr Core runs when installing (schema, references, placeholders, plugin API version).
- Mark personal data in a connector (`privacy`, `sensitivity`, `audience`). The connector sets the minimum protection; an administrator can only make it stricter.

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[Apache License 2.0](LICENSE). See [NOTICE](NOTICE) for third-party material. "Tailr" is a trademark; the license does not grant rights to the name.
