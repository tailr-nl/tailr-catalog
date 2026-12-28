# bol

[Nederlands](https://github.com/tailr-nl/tailr-catalog/blob/main/connectors/bol/README.nl.md)

Offers and why they are offline, orders with the latest delivery date, shipments, returns, invoices with specification, commission, insights per offer, search volumes, performance indicators, competing offers, price stars, ratings per product and the status of a process. **Writing only for offers, product content and reporting a shipment:** creating an offer and changing its price, stock, delivery time and more, and supplying the title, description, attributes and photos of a product, always after confirmation. Through Tailr Core, the connection also receives **notifications from bol** (webhooks), for example for a new order.

Based on bol's public documentation: the **Retailer API v10** (`api.bol.com/retailer`), the **Offer API v11** for the offers, the **Economic Operators API v1**, the **Delivery Promise API v1**, the **Product Content API v10** (`/retailer/content`), the **Subscriptions API v11** (`/retailer/subscriptions`) and the shared **Process Status API v10** (`api.bol.com/shared`). All descriptions are our own text; only the facts (paths, parameters, field names, allowed values, limits) come from bol's specifications and functional documentation.

## Versions

bol chooses the version with the `Accept` header. By default the connection sends `application/vnd.retailer.v10+json`. The offers use the **Offer API v11** (generally available; the offers of v10 end on 1 February 2027): `list_offers`, `get_offer`, `get_not_for_sale_reasons`, `create_offer` and `update_offer` are therefore code functions that send `application/vnd.retailer.v11+json` per request (when writing also as `Content-Type`). An ordinary function cannot do that: the fixed `headers` of a connection take precedence over a header parameter. The functions for product content are code functions because they check the input and make the response compact; they too send `application/vnd.retailer.v10+json` per request (for `POST` also as `Content-Type`, because an ordinary function sends `application/json`). For the same reason as with the offers, `list_economic_operators` (`application/vnd.economic-operator.v1+json`), `list_delivery_profiles` (`application/vnd.delivery-promise.v1+json`) and the functions for subscriptions (`application/vnd.subscriptions.v11+json`; bol's v10 subscriptions are deprecated) are code functions.

## What you need to create

1. Sign in to bol's **Seller Dashboard** and open *Settings → Services → API settings*.
2. Enter a **technical contact** and save. Without a contact, bol gives no access to the API.
3. Under *Client credentials for the Retailer API*, click **Create** and enter a name, e.g. *Tailr Core*.
4. Below the new Client ID, click **Show secret**.
5. In Tailr Core, add the connection **bol** and paste the Client ID and the secret on the setup page.

Tailr Core fetches a token by itself at `https://login.bol.com/token` (OAuth2 client credentials, Basic header) and uses it until it expires (about five minutes). bol temporarily blocks an IP address that requests too many tokens; that is why Tailr Core does not request a new token for every request.

**Permissions.** At bol, API credentials of the client credentials type can do everything, including making changes: fine-grained permissions (read-only per part) only exist at bol for integration partners with the *code flow*. This connection otherwise only reads because it only has read functions (`GET`), apart from `create_offer`, `update_offer`, `submit_product_content`, `create_shipment`, `add_track_and_trace` and the functions for subscriptions. Treat the secret like a password. bol has no test environment; the demo environment returns fixed sample responses.

## Functions

| Function | Level | What |
| --- | --- | --- |
| `list_offers` (code) | read | Offers (v11), per page with a cursor; filter by EANs, reference, for sale or changed since. Price, volume prices, stock, delivery, for sale per country, economic operator. |
| `get_offer` (code) | read | One offer (v11), with the reasons if it is not for sale somewhere. |
| `get_not_for_sale_reasons` (code) | read | Why an offer is offline, per country (v11). |
| `create_offer` (code) | **write**, confirmation for the AI | New offer (v11) for an EAN: unit price, stock, delivery time, economic operator; optionally reference, pausing and countries. See *Writing*. |
| `update_offer` (code) | **write**, confirmation for the AI | Change the price, stock, delivery time, economic operator, reference, pausing or countries of an offer (`PATCH`). |
| `list_economic_operators` (code) | read | Economic operators of the shop (id, name, status, country), to choose from for an offer. Without address and contact details. |
| `list_delivery_profiles` (code) | read | Your own delivery profiles (`profile_id`) with working days and order times. |
| `submit_product_content` (code) | **write**, confirmation for the AI | Supply the title, description, attributes and photos of 1 to 10 products; returns the `process_status_id` per product. See *Product content*. |
| `get_content_upload_report` (code) | read | Upload report: `PUBLISHED` or `DECLINED` per attribute and photo, with bol's reason. |
| `get_catalog_product` (code) | read | What bol currently shows for an EAN: published, product group (`chunk_id`), enrichment level, brand and attributes. |
| `get_chunk_recommendations` (code) | read (`POST`) | The three product groups that, according to bol, fit a title and description best. |
| `get_product_ratings` (code) | read | Ratings of an EAN: number per number of stars, total (`count`) and average to one decimal (`average`). No ratings yet: `found: false`, not an error. See *Ratings*. |
| `list_orders` (code) | read | Orders (by default open and FBR), per order with title, price, commission and latest delivery date per line; only the country of the customer. One extra request per order for the details. |
| `get_order` | read | One order with its lines; name, postcode and city of the customer as pseudonyms (`privacy`). No email, phone, street, or VAT or Chamber of Commerce number. |
| `get_order_items` | read | The lines of one order with price, commission and latest delivery date, and the country. Without other customer data; `list_orders` uses this function. |
| `get_order_addresses` (API only) | read | Delivery and billing address, email, phone and VAT/Chamber of Commerce number of one order, for an app that ships. The AI does not see this function. |
| `create_shipment` (code) | **write**, confirmation for the AI | Report a shipment for lines of an order, with carrier and track and trace. See *Reporting shipments*. |
| `add_track_and_trace` (code) | **write**, confirmation for the AI | Add a track and trace code to a shipment that has already been reported without a code. See *Reporting shipments*. |
| `list_shipments` | read | Shipments, without customer data. |
| `get_shipment` | read | One shipment with carrier and track and trace; customer as a pseudonym. |
| `list_returns` | read | Returns with reason and handling; without the customer's comment. |
| `get_return` | read | One return with the customer's comment and the customer as a pseudonym. |
| `list_invoices` (code) | read | Invoices over at most 31 days (four weeks by default), with amounts. |
| `get_invoice` (code) | read | One invoice: bol's UBL format made compact, with totals and lines per type. |
| `get_invoice_pdf` (code, API only) | read | One invoice as a pdf (base64, at most 700 kB), for an app that forwards it, for example to the scan service of Exact. The AI does not see this function. Needs a Tailr Core that passes on binary responses; an older one gives a clear error. |
| `get_invoice_specification` (code) | read | Transactions of an invoice, with totals per type, order or EAN. |
| `get_commission` | read | Commission for an EAN at a selling price, with temporary discounts. |
| `get_offer_insights` | read | Visitors and buy box percentage per offer, per day, week or month. |
| `get_sales_forecast` | read | Sales forecast per offer, 1 to 12 weeks ahead. |
| `get_search_terms` | read | Search volume on bol for a search term, with related search terms. |
| `get_performance_indicators` | read | Score on bol's standards per ISO week. |
| `list_competing_offers` | read | All offers on bol for an EAN, with price and buy box. |
| `get_price_star_boundaries` | read | Price limits for one to five price stars. |
| `get_process_status` | read | Status of one process (`processStatusId`); for product content, `entityId` is the `upload_id` when the status is `SUCCESS`. |
| `find_process_status` | read | Processes for an object and type of task. |
| `list_subscriptions` (code) | read | Subscriptions to notifications: about what, on or off, and whether the address belongs to this connection. Without the address. |
| `create_subscription` (code, API only) | **admin** | Create a subscription on the address of Tailr Core. Tailr Core calls it by itself when you turn on webhooks; the AI does not see it. See *Webhooks*. |
| `test_subscription` (code) | **write**, confirmation for the AI | Have bol send a test message. |
| `delete_subscription` (code) | **admin**, always confirmation | Delete a subscription. |

Not included: deleting an offer, setting volume prices, refurbished offers, bol's data model per product group (see *Product content*), product families, replacing a reported track and trace code, handling returns, creating economic operators or delivery profiles, FBB stock and inbound shipments, shipping labels (PDF), advertisements, changing a subscription, and notifications through Google Pub/Sub or AWS SQS.

## Recognising existing offers after a migration

Suppose that after a migration your shop no longer has a local publication record for an item of € 29.95. First check whether the offer already exists at bol. Read permissions are enough for this.

1. Call `list_offers` with `{"ean":["8712345678906"]}`. Leave out the filter `for_sale`, so you also find offline offers. For a next page, pass the value of `next_cursor` as `cursor` and keep the EAN filter.
2. For each result, compare the EAN, the condition (`condition`) and your own reference (`reference`) with your item. Check the unit price (`price`) and the sales status per country (`for_sale`).
3. Do you find one matching offer with `price: 29.95`, `for_sale.NL: true` and `for_sale.BE: false`? Then the offer already exists and is for sale in the Netherlands. With `get_offer` and the `offer_id` you found, you can check why it is offline in Belgium.

If the match is unambiguous, store the existing `offer_id` in your own records. A different price or an offline status is no reason to publish again. Check unclear or missing matches by hand before you use `create_offer`.

## Writing

`create_offer` and `update_offer` have level `write` and `confirmationRequired: "ai"`: if the AI calls them, the user confirms every call in Tailr Core. An app of your own that the administrator has set to *Allow* for exactly this function carries them out directly and takes care of the confirmation itself.

- **Delivery time.** Exactly one of two: `min_days` + `max_days` (bol's fixed delivery times, `BOL_DELIVERY_PROMISE`) or `profile_id` (your own delivery profile, `MY_DELIVERY_PROMISE`). bol only allows these combinations: **0-1** (within 24 hours), **1-2**, **2-3**, **3-5**, **4-8** and **1-8** days. For 0-1, bol also asks for the latest order time for next-day delivery: `ultimate_order_time`, a full hour from 12:00 up to and including 23:00. Another combination, both ways at the same time, or an order time with another delivery time gives `invalid_input` with the allowed choices, without a request to bol. Delivery time only applies to FBR: for an FBB offer, `update_offer` refuses it.
- **Price.** `unit_price` is the unit price including VAT (1 to 9999 euros, to the cent): the first `bundlePrices` with `quantity` 1. When something changes, bol replaces the whole list; `update_offer` therefore first reads the offer and leaves volume prices from 2 units in place. If a volume price then no longer ends up below the new price, you get `invalid_input` (first change the volume prices in the Seller Dashboard).
- **Stock.** `stock_amount` 0 to 999. When creating, the connection sets `managedByRetailer: false`: bol deducts open orders from the stock by itself.
- **Condition.** `condition` is `NEW` (default) or, for second-hand, `AS_NEW`, `GOOD`, `REASONABLE` or `MODERATE`. EAN and condition are the key of an offer at bol and cannot be changed.
- **Response.** bol processes offers in v11 immediately (`201` with `offerId`, `204` for a change). `create_offer` returns `offer_id` and, if bol sends it, `process_status_id`; `update_offer` returns `changed` with the changed fields. Whether the offer is then for sale is a separate decision by bol: see `get_offer`.
- **Conflict.** `409` gives `conflict`: for `update_offer`, bol is already processing another change to the same offer (nothing has been changed; read again and try once more), for `create_offer`, there already is an offer for that EAN and condition.

## Reporting shipments

`create_shipment` sends `POST /retailer/shipments` with one or more lines of one order. Without `quantity`, bol takes the full open number. `transporter_code` is a code from bol's list (`TNT` = PostNL, `OTHER` = other); bol mixes `-` and `_`, so the function checks the code beforehand. bol answers `202` with a `process_status_id`: the report has only succeeded when `get_process_status` returns `SUCCESS`. Shipping labels through bol (`shippingLabelId`) are not included.

`add_track_and_trace` sends `PUT /retailer/transports/{transport-id}` for a shipment that has already been reported without a code. `transport_id` is `transport.transportId` from `list_shipments`, not the `shipmentId`. The code is the bare code, without a link; `transporter_code` is only needed if the carrier is still missing. Here too, bol answers `202` with a `process_status_id`. According to [bol's explanation](https://api.bol.com/retailer/public/Retailer-API/v10/functional/retailer-api/orders-shipments.html), this only works while the code is still missing; bol advises against using it to change a code or carrier. The function does not check whether there already is a code: check that beforehand with `get_shipment`.

## Webhooks: receiving notifications from bol

bol can report by itself that something happens. Tailr Core receives the notification, turns it into an event and forwards it, signed, to one address that you set.

### Setting up

Setting up is **one confirmation in Tailr Core**. You copy no address and create nothing at bol yourself. This needs **Tailr Core 0.4.13 or newer**.

1. **Set the destination** under *Webhooks* on the page of the connection in Tailr Core: your own app or automation. Do this first: what arrives without a destination is not stored.
2. **Turn on webhooks** and confirm. Tailr Core then creates the subscription at bol by itself (`create_subscription`) for `ORDER`, `SHIPMENT` and `PROCESS_STATUS`, and stores the id.

For subscriptions, bol mentions a waiting time of up to about 15 minutes before a change works everywhere. Allow for that with the first notification too.

**Replacing the address.** Tailr Core first creates a new subscription and then deletes the old one, by id. Other subscriptions of your shop stay in place. After replacing, fetch the orders of the last hour with `list_orders` and `changed_since`, because the new subscription can start later than the old one stops.

**Turning off.** Tailr Core deletes the subscription at bol.

**Did you already have a subscription that you created yourself?** Tailr Core does not know about it. It keeps working as long as the address stays the same. If you replace the address, delete the old subscription once yourself with `delete_subscription`. You recognise it in `list_subscriptions` by `for_this_connection: true` with another `subscription_id`.

**Does registering fail?** Then nothing changes: webhooks stay off, or the old address stays valid. Tailr Core shows the reason.

- **No access:** check the API credentials of the connection.
- **Conflict:** use `list_subscriptions` to see what is already there. bol's documentation mentions no maximum and no ban on several subscriptions side by side, but does not confirm it either. If bol refuses a second subscription when replacing, turn webhooks off and on again: then the old one is removed first.
- **Unclear whether it succeeded:** use `list_subscriptions` to see whether a subscription has been added, and delete it with `delete_subscription` before you try again.

### What registering does exactly

- `create_subscription` first checks whether there already is a subscription on exactly this address. If so, no second one is added. If that subscription has other types or is off, you get `conflict` and nothing changes.
- The function uses `POST /retailer/subscriptions`. bol calls that route deprecated and points to `/with-removal-token`, but the real API still refuses that new route with `405` (20 December 2026). Only when bol removes the old route does the function use the new one.
- The old route returns no id. The function then looks up the subscription on this address in the list.
- The function never deletes a subscription.

### Checking that it works

- Run `test_subscription` with the `subscription_id` from `list_subscriptions`. Tailr Core refuses the same test a second time on one day (`duplicate_run`); in that case add `"_tailr_operation": "poging-2"`, with a new value each time. A line with *Ignored* then appears in the events of the connection. That is fine: the test message has arrived, but no order belongs to it.
- **Is there nothing?** Use `list_subscriptions` to check whether the subscription exists, is on (`enabled`) and belongs to this connection (`for_this_connection`). If that is right, wait up to a quarter of an hour after turning it on. If it stays quiet, replace the address in Tailr Core.
- **Does an event fail with `missing_permission`?** Then `get_order`, `get_order_addresses`, `get_shipment` or `get_process_status` is turned off for the connection. In that case Tailr Core does not let the webhook reach that path either.

**bol can turn off a subscription.** Tailr Core has to answer within 5 seconds. If delivery fails, bol tries nine more times in about 10 minutes. After that the message is dropped and bol turns the subscription off: `list_subscriptions` then shows `disabled_by_bol`. So this can happen if Tailr Core cannot be reached for more than 10 minutes. In that case replace the address in Tailr Core: it creates a new subscription and deletes the old one. bol does not send missed notifications later; fetch them with `list_orders` and `changed_since`. An app that must not miss any order should therefore also read `list_orders` itself from time to time.

### Events

| Event | When | At bol |
| --- | --- | --- |
| `order.created` | There is a new order | `ORDER`, `ORDER_CREATED` |
| `order.cancellation_requested` | The customer asks for cancellation, and at least one line carries that request | `ORDER`, `ORDER_ITEM_CANCELLATION_REQUEST` |
| `shipment.updated` | There is news about the transport, such as in transit or delivered | `SHIPMENT`, `UPDATE_TRANSPORT_EVENT` |
| `process.succeeded`, `process.failed`, `process.timed_out` | A process has finished, for example of `create_shipment` | `PROCESS_STATUS` |

What bol does **not** report through a webhook:

- **a return**: there is no notification for it, so read `list_returns`;
- **a completed cancellation** and **a new shipment**: only the customer's request and news about the transport;
- **price stars, competing offers and whether an offer is for sale**: bol only sends those to Google Pub/Sub or AWS SQS.

**Never carry out an action twice.** bol can send the same notification more than once, also in a different order, and does not give it an id of its own. So look at the id: process `order.created` only once per order.

### How the sender is checked

bol signs every notification. Tailr Core checks that signature with bol's public key and refuses a notification whose signature is not correct. Tailr Core fetches the keys by itself, with the sign-in of this connection, and refreshes them when needed. You do not have to set anything.

The notification only says that something has changed. The connector takes the type and the id from it, fetches the current state from bol and only passes on what bol confirms.

**Does Tailr Core report that the keys cannot be fetched?** Then no notifications get through until it works. Tailr Core shows the reason with the webhooks of the connection. Fetch orders with `list_orders` in the meantime.

If bol does not know the id yet, Tailr Core tries again after 30 seconds and after about 2 minutes. After that the message is marked *Ignored*.

### What is in `data`

Always the state at the moment of fetching, with bol's field names:

- **Order:** `orderId`, `orderPlacedDateTime` and per line in `items`: `orderItemId`, `ean`, `offerId`, `quantity`, `quantityShipped`, `quantityCancelled`, `cancellationRequest`, `latestChangedDateTime`, `fulfilmentMethod` (FBR or FBB), `latestDeliveryDate`, `exactDeliveryDate` and `expiryDate`.
- **Shipment:** `shipmentId`, `shipmentDateTime`, `orderId`, `orderPlacedDateTime`, `transportId`, `transporterCode`, the lines in `items`, and `transportEvents` with `eventCode` and `eventDateTime`.
- **Process:** `processStatusId`, `entityId` (what it is about), `eventType` (for example `CREATE_SHIPMENT`), `status` and `createTimestamp`.
- **Not:** name, address, email and phone of the customer, prices, product title, your own reference, the track and trace code, and the description and error message of a process. A field that bol does not send is missing. If you need more, fetch it with the id.

### Where the address stays

- `create_subscription` is only for the API (`audience: "api"`): the AI does not see the function and cannot run it. It only accepts the address that Tailr Core is registering at that moment. If you call it yourself, you get `invalid_input`.
- No function returns the address, and errors from bol get a text of their own because bol can repeat the address in them. bol's `removalToken` is left out too: anyone who has it can delete the subscription.
- Tailr Core keeps the address out of the Log (`"secret": true`).

## Product content

The way it works at bol: supply content, follow the process, and after about an hour see in the upload report per attribute what bol did with it.

1. **Preparing (reading).** `get_catalog_product` shows whether bol already knows the EAN (otherwise `not_found`), in which product group (`chunk_id`) the product is and what has already been filled in; that content can come from several sellers. For a new product, `get_chunk_recommendations` (name, optionally description) returns the three best-fitting product groups with their probability; the choice is up to the user.
2. **Supplying (`submit_product_content`, write).** Per product `ean`, `attributes` and `assets`; `language` is `nl` (default), `nl-BE`, `fr` or `fr-BE`. bol takes one product per request; the function sends at most ten one after another, once all input has been checked. Response `202` with a `processStatusId` per product.
3. **Following.** `get_process_status` with that id: `PENDING` → `SUCCESS` means that bol has stored the content and processing has started; `entityId` is then the `upload_id`.
4. **Upload report.** `get_content_upload_report` with the `upload_id`, at the earliest about an hour later (bol keeps it for 28 days): `status`, `sub_status` and `reason` per attribute and photo. `only_problems: true` only shows what has not been published. `IDENTICAL_VALUE_AS_BEFORE` and `REJECTED` (bol chose someone else's content) are not errors in what you supplied.

**Attributes.** The connector has no fixed list: every attribute is sent with the id from bol's data model (always English, exact spelling, such as `Name`, `Description`, `Brand`, `Product Classification`, `Manufacturer Name`), with the value in the chosen language. A value is text, a number, a list of values or `{ value, unit_id }` for a measurement (`unece.unit.CMT`). bol's list form (`[{ id, values: [{ value, unitId }] }]`) is accepted too. Empty values are dropped (`skipped_empty`). Only these get special treatment:

- `EAN` is added by the connector itself, from the field `ean`.
- `Name`: tags removed, whitespace collapsed, at most 250 characters (otherwise `invalid_input`).
- `Description`: only `b`, `br`, `h3`, `li`, `ol`, `ul`, `p` and `strong` stay, without attributes. Other tags are removed (the text stays; `script`, `style` and the like go including their content) and are listed in `description_removed_tags`; a loose `<` becomes `&lt;`. After that at most 3000 characters including tags (otherwise `invalid_input`, nothing is cut off).
- **Brand and manufacturer** (`Brand`, `Manufacturer Name`, `Manufacturer Address`, `Manufacturer Email`) are ordinary attributes: the connector never fills in a brand by itself. bol only allows a brand if it is registered with the BOIP for that kind of item; without a registered brand, the data model asks for *merkloos* (unbranded).

**Required.** For a product that bol does not know yet: `Name`, `Product Classification` (the `chunk_id`) and `Manufacturer Name`, `Address` and `Email` (GPSR), and for publication (enrichment level 1) usually also `Brand` and `Description`. What is missing is listed per product in `missing_for_new_product` and `missing_for_level_1`; that is a hint, not an error, because for an existing product you may send only the attributes you want to change. Which other attributes a product group has, which values are allowed and which photo labels there are, is in the data model.

**Photos.** `assets: [{ url, labels }]`, at most 30: a public `http(s)` URL directly to the file and one or two labels from the data model (e.g. `FRONT`, `SIDE`, `DETAIL`). The connector does not check which labels a product group has; a wrong label is shown in the upload report.

**Errors with several products.** All input is checked first: if one product is wrong, nothing is sent to bol. If a request fails at bol after earlier products have already been sent, the response says so per product (`sent: false` with `error`); on `rate_limited` the function stops and the rest gets `not_sent: true`. A single product that fails simply returns the error.

**The data model.** bol publishes the data model (product groups, attributes, allowed values, photo labels) as one JSON file per language at `productdatamodel.s-bol.com` (v10, updated daily, about 40 MB). A code function cannot fetch it: `ctx.request` may only go to the host of `baseUrl`, and Tailr Core refuses responses above about 32 MB (`response_too_large`). That is why there is no function (yet) for the data model per product group.

**Permissions.** `get_chunk_recommendations` changes nothing, but bol wants the question as a `POST`. Tailr Core counts a `POST` from a code function as writing (`readsWithPost` only exists for ordinary functions, and those send `application/json`, which bol refuses). So whoever uses the function needs write permission on the connection.

## Ratings

`get_product_ratings` reads `GET /retailer/products/{ean}/ratings` (Retailer API v10). bol returns the number of ratings per number of stars, for the product and therefore for all sellers of that EAN together. The function turns that into this:

```json
{ "ean": "8712345678951", "found": true, "count": 9, "average": 4.9, "stars": { "1": 0, "2": 0, "3": 0, "4": 1, "5": 8 } }
```

- `stars` always has the keys `"1"` up to and including `"5"`; stars that bol leaves out count as 0, unknown values do not count.
- `average` is the average to one decimal (ordinary rounding), `null` without ratings.
- If bol has no ratings yet, it answers with `404`; the function then returns `found: false`, `count: 0`, `average: null` and all stars at 0, not an error. Other errors (`401`, `429`, `5xx`) are simply returned.
- Through the Retailer API, bol gives no review texts and no names of customers.
- A code function cannot have its own storage time (`cacheTtlSeconds`) in the manifest. Ratings change slowly: an app that uses them should preferably read them at most once a day and store them itself.

## Limits

bol sets a separate limit per endpoint, from 9 per minute (invoice specification) to 50 per second (offers), and sends `X-RateLimit-Limit`, `X-RateLimit-Remaining` and `X-RateLimit-Reset` (seconds until the reset) with every response. Tailr Core reads those headers: if the remaining number is 0, the connection waits until the reset. For read functions, a `429` is retried up to two times and otherwise comes back as `rate_limited`; the code functions then state the limit and the waiting time. In addition, the connection keeps to 120 requests per minute and 2 at a time, and stores responses for a minute (commission, insights and price stars for an hour; process status not at all). The current list is at <https://api.bol.com/retailer/public/ratelimits>.

## What the code may do (manifest)

- **Hosts:** `api.bol.com` and `login.bol.com` (token).
- `list_offers`: `GET /retailer/offers`, one request.
- `get_offer`: `GET /retailer/offers/*` and, if it is not for sale, `GET /retailer/offers/*/not-for-sale-reasons`.
- `get_not_for_sale_reasons`: `GET /retailer/offers/*/not-for-sale-reasons`.
- `create_offer`: `POST /retailer/offers`, one request.
- `update_offer`: `PATCH /retailer/offers/*`, preceded by `GET /retailer/offers/*` if the price or delivery time changes.
- `list_economic_operators`: `GET /retailer/economic-operators`; `list_delivery_profiles`: `GET /retailer/delivery-promise/profiles`.
- `submit_product_content`: at most 10 times `POST /retailer/content/products`, one per product.
- `create_shipment`: `POST /retailer/shipments`, one request; `add_track_and_trace`: `PUT /retailer/transports/*`, one request.
- `get_content_upload_report`: `GET /retailer/content/upload-report/*`; `get_catalog_product`: `GET /retailer/content/catalog-products/*`; `get_chunk_recommendations`: `POST /retailer/content/chunk-recommendations`.
- `get_product_ratings`: `GET /retailer/products/*/ratings`, one request.
- `list_subscriptions`: `GET /retailer/subscriptions`; `create_subscription`: `GET /retailer/subscriptions` and `POST /retailer/subscriptions` (or `/with-removal-token` if that one no longer exists); `test_subscription`: `POST /retailer/subscriptions/test/*`; `delete_subscription`: `DELETE /retailer/subscriptions/*`.
- Webhook `notifications`: one `GET` per notification, on `/retailer/orders/*`, `/retailer/shipments/*` or `/shared/process-status/*`. Tailr Core also reads the public keys at `/retailer/subscriptions/signature-keys` from time to time; bol allows that 10 times per hour.
- `list_orders`: `GET /retailer/orders`, and at most 50 times the function `get_order_items`.
- `list_invoices`, `get_invoice`, `get_invoice_pdf`, `get_invoice_specification`: `GET /retailer/invoices`, `/retailer/invoices/*` and `/retailer/invoices/*/specification`.
- Ids from the input (offer id, invoice number, EAN, economic operator, delivery profile, upload id) are checked against a fixed pattern, so the path cannot change. The code does not see the secret or the token.

## Personal data

- **Lists without personal data:** `list_orders` only returns the country of the customer; `list_shipments` has no customer data; `list_returns` leaves out the customer's comment (`transform.exclude`).
- **One at a time, with pseudonyms:** `get_order`, `get_shipment` and `get_return` have a `privacy` marking: only the fields in `sensitivity` are passed on, and the AI gets name, postcode, city, company name and the name of a pickup point (and the comment on a return) as pseudonyms, one record per call. Email, phone, street, house number, VAT and Chamber of Commerce number are also in `transform.exclude`. The AI may only see the real first and last name with an order if the administrator allows it (`chat.allowReal`).
- **The full address only for apps:** `get_order_addresses` (`audience: "api"`) returns the real data per order to an authorised app. Only give this permission to an app that ships or invoices. If it says `ANONYMISED`, the app must also delete what it stored earlier.
- bol itself: the customer can hide their data (it then says `ANONYMISED`), the email address disappears after 61 days and the billing data after a month.
- `list_competing_offers` returns the `retailerId` of other sellers; that is the number of a shop, not of a person.
- `list_economic_operators` leaves out the address and contact details (email, phone) of the operator; only the country stays.

## Testing

`node tests/run.mjs bol` in the root of this repository runs the code functions against a simulated bol API (`tests/bol.test.mts`), without an account or network: the right `Accept` header per version, the form of the responses, the input checks, creating and changing against a simulated Offer API that remembers what has been created (the allowed delivery times, volume prices that stay in place, `409` as `conflict`, invalid input that does not reach bol), product content (attributes and photos in bol's form, the cleaned-up description, brand only if it was given, stopping at `429`, invalid input that does not reach bol, upload report, catalog product and product groups), ratings (total and average to one decimal, `404` as an empty result), and passing on `429` with the `X-RateLimit` headers and `401`, `403` and `404`. The webhook and the subscriptions are in `tests/bol-webhooks.test.mts` (`node tests/run.mjs bol-webhooks`). bol has no sandbox; after that, test with your own account and pause the shop for a moment if in doubt.

## Adding a function

Take only the facts from bol's specifications (`https://api.bol.com/retailer/public/apispec/Retailer%20API%20-%20v10`, `https://api.bol.com/registry/api-definitions/offers/offers-v11.yaml`, `https://api.bol.com/registry/api-definitions/product-content/product-content-v10.yaml`, `https://api.bol.com/registry/api-definitions/subscriptions/subscriptions-v11.yaml`) and write `title`, `summary` and `description` yourself. A write function gets `level: "write"` or `"admin"` and `confirmationRequired`. Raise `version` in `connector.json` and `connectors/index.json` and run `tailr check`.
