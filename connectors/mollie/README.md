# Mollie

[Nederlands](https://github.com/tailr-nl/tailr-catalog/blob/main/connectors/mollie/README.nl.md)

Everything you do at Mollie, through the API v2: payments, refunds, captures, chargebacks, customers, mandates, subscriptions, payment links, checkout sessions, sales invoices, settlements and payouts, balances, profiles and payment methods, webhooks, terminals, the business account and the functions for partners and platforms (Connect). Every operation of the API is one function: 126 in total, plus an overview of customers for dashboards and two code functions.

Based on Mollie's public API; the descriptions are our own text.

## Setup

1. In the Mollie dashboard, create an **Advanced access token**: *Developers → API keys → Advanced access tokens*. You need the role Admin for this.
   - Choose **live**, or **test** to try it out first. If possible, link the token to the profile of the shop.
   - Only give the permissions you use: `.read` to read, `.write` to make changes. The setup steps in Tailr Core have two lists to copy.
2. In Tailr Core, add the connection **Mollie** and paste the token on the setup page. A `live_` or `test_` key is refused: it belongs to one profile and may not see settlements, balances and invoices, among other things.
3. Does the token not belong to one profile? Then choose the profile (the shop) from the list after connecting. From then on Tailr Core sends it as `profileId`.
4. Tailr Core tests the connection with *Balance* (`get_balance`).
5. Give each role the level that fits: read, write or admin.

## Webhooks: receiving notifications from Mollie

Mollie can report by itself that something changes. Tailr Core receives the notification, turns it into an event and forwards it, signed, to one address that you set. There are two kinds, each with its own address:

| | `payments` (classic) | `events` (new) |
| --- | --- | --- |
| At Mollie | `webhookUrl` with a payment, subscription or payment link | *Developers → Webhooks*, for the whole account |
| What Mollie sends | Only the id of the payment | A signed message, usually with the object included |
| Check | No signature: Tailr Core always fetches the current state from Mollie itself | Signature in `X-Mollie-Signature` |
| Choose this | If you create the payments yourself and can pass an address per payment | In other cases, for example if a shop creates the payments |

A payment has only one `webhookUrl`. So never replace the address that your shop uses: the shop would then no longer hear that a payment has been made.

### Setting up

Setting up is **one confirmation in Tailr Core**. For `events` you do not copy an address or secret. This needs **Tailr Core 0.4.13 or newer**.

1. **Give the token the permissions** from the table below. Without `webhooks.write`, registering fails.
2. **Set the destination** under *Webhooks* on the page of the connection in Tailr Core: your own app or automation.
3. **Turn on webhooks** and confirm. Tailr Core then creates a webhook at Mollie by itself with the name *Tailr Core* (`create_webhook`). Mollie returns the webhook secret in the response; Tailr Core stores it and shows it to nobody.
4. **Only for `payments`:** Tailr Core shows this address once. Pass it in your own app as `webhookUrl` with a payment, subscription or payment link. This is done per payment, so Tailr Core cannot register it by itself. For a subscription it applies to every payment that follows from it. The address contains a token: treat it like a password and do not paste it into a conversation with the AI. If you only use `events`, you do not need this address.

| Permission of the token | What for |
| --- | --- |
| `webhooks.write` | Registering and unregistering. Also needed if you only use `payments`: Tailr Core turns on both webhooks at the same time |
| `payments.read`, `payment-links.read`, `payouts.read`, `invoices.read` | The events of `events`; Mollie names one permission per type |
| `payments.read`, `refunds.read` | Fetching the current state for `payments` |

**Replacing the address.** Tailr Core first creates a new webhook with a new secret and then deletes the old one, by id. After that you put the new address for `payments` in your app yourself.

**Turning off.** Tailr Core deletes the webhook at Mollie.

**Did you already have a webhook that you created yourself?** Tailr Core does not know about it. It keeps working as long as the address and the secret stay the same. If you replace the address, delete the old webhook once yourself in the Mollie dashboard.

**Does registering fail?** Then nothing changes: webhooks stay off, or the old address stays valid. Tailr Core shows the reason.

- **No access:** the token lacks a permission. Create a new token with the permissions above.
- **Too many webhooks:** Mollie allows at most 3 active webhooks per organisation, and 2 in test mode. While replacing there are briefly two of Tailr Core, so one place has to be free.
- **A type of event refused:** Mollie calls `refund.*`, `chargeback.*` and `capture.*` beta and gives access to them on request. Ask Mollie's support for it. The documentation does not say whether Mollie refuses the registration without that access.

**Fallback: by hand.** Only on a Tailr Core older than 0.3.0. It ignores the automatic registration and shows both addresses. First enter a long random value as the webhook secret, turn on webhooks, create a webhook with the address of `events` in the Mollie dashboard under *Developers → Webhooks*, and then put Mollie's secret in Tailr Core.

**Renewing the secret.** You do that by replacing the address. If you choose *Roll secret* in the Mollie dashboard anyway, enter the new secret yourself in the settings of the connection. Until then Tailr Core refuses the messages.

### Checking that it works

- **`payments`:** create a payment with the address as `webhookUrl` and complete it. The list of events of the connection then shows `payment.paid`. To do that without real money, use a separate connection with a test token: a test payment is dropped on a connection with a live token, and the other way round.
- **`events`:** send a test message from Mollie or with `test_webhook`. Mollie does not describe its form; it can be shown in Tailr Core as *Ignored*. That is fine: the message has arrived and the signature is correct.
- **Is there nothing?** Then look in the error log of Tailr Core. `signature_invalid` means that the secret differs from the one at Mollie: in that case replace the address in Tailr Core. Mollie retries ten times in 26 hours.

### Events

**`payments`** gives the state of the payment at the moment of fetching, because Mollie does not say what changed:

| Event | When |
| --- | --- |
| `payment.paid`, `payment.authorized`, `payment.failed`, `payment.expired`, `payment.canceled` | The status of the payment |
| `payment.refunded` | Paid, and at least one refund is in progress or done |
| `payment.refund_failed` | Paid, and a refund has failed; no other refund is in progress |
| `payment.charged_back` | Paid, and there is a chargeback that has not been reversed. Takes precedence over `payment.refunded` |

The same event can come more than once, for example with every partial refund. So look at the id and at `refunds` and `chargebacks` in `data`, and never carry out an action twice. Ids other than `tr_…`, such as those of the Orders API (`ord_…`), are dropped.

**`events`** keeps Mollie's names: `payment.*`, `refund.*`, `chargeback.*`, `capture.*`, `payment-link.paid`, `payout.*` and `sales-invoice.*`. Other types, such as those of the business account, are dropped.

If you use both for the same payments, you get two events per change.

### What is in `data`

- **Included:** ids, mode (`live` or `test`), status, method, amounts with currency, times, and for `payments` the list of refunds and chargebacks. For `events` also `eventId` and `occurredAt`. A field that Mollie does not send is missing.
- **`reference`:** your own order number, if it is in `metadata` under `order_id`, `orderId`, `order_number`, `orderNumber` or `reference`.
- **Not included:** name, email, address, account and card number, the description, the rest of `metadata` and all web addresses. Description and `metadata` are free text, so they can contain a name. If you need more, fetch the object with the id.

## Moving to 4.6.0

- **`create_checkout_session`:** `shipping.callbackUrl` is now also marked as secret, like `payment`. Nothing changes in the input and the response.
- Tailr Core 0.4.14 or newer is needed. On an older version, an existing connection keeps using the version it has.

## Moving to 4.5.0

- **`create_webhook` is now a code function** and only accepts the address that Tailr Core is registering at that moment. An app or administrator that calls the function directly gets `invalid_input`. You create a webhook to another address in the Mollie dashboard.
- **`testmode` and `idempotency_key`** have been removed from `create_webhook`.
- **`update_webhook` no longer accepts a `url`.** Changing the name and events is still possible. You replace the address in Tailr Core (see *Setting up*), or in the Mollie dashboard if the webhook does not belong to Tailr Core.
- Webhooks that are already on keep working. Tailr Core 0.4.13 or newer is needed.

## Moving to 4.4.0

- **A list of events** (`eventTypes`) is accepted again by `create_webhook` and `update_webhook`. Tailr Core 0.4.8 and newer refused it with earlier versions of this connector, which made turning on webhooks or replacing the address fail.
- **`create_payment` and `create_capture`** ask for confirmation when the AI calls them. An app with its own key needs an explicit *Allow* per function; a level alone is not enough. Arrange that before updating.
- **`metadata` is no longer in lists** of payments per settlement, payment link, customer or subscription, of subscriptions, of sales invoices and of balance transfers. Nor is it in the response of `update_payment`, `cancel_payment`, `update_subscription`, `cancel_subscription` and `update_sales_invoice`, or in `get_webhook_event`. An app reads it one at a time with `get_payment`, `get_subscription`, `get_sales_invoice`, `get_transfer` or `get_connect_balance_transfer`.
- **`list_payments` keeps the order number.** Of `metadata`, only the fields `bestelling`, `order`, `order_id`, `orderId`, `order_number`, `orderNumber` and `reference` remain, if they contain a number or a short code with a digit. You read the other fields with `get_payment`.
- **Descriptions of transfers and bank transactions** are no longer in `list_unmatched_credit_transfers` (only `remittanceInformation.unstructured`), `list_business_account_transactions`, `list_draft_transfers`, `list_connect_balance_transfers`, `cancel_draft_transfer` and `get_webhook_event`. One at a time, an app simply gets them and the AI gets a pseudonym.
- **`get_webhook_event`** no longer returns the description of any object, including a payment, and leaves out an embedded payment (`_embedded.payment`). Request the object or the payment with the id.
- **`list_sales_invoices` is now a code function** and returns a fixed set of fields: number, status, amounts, dates and ids. In apps, read the invoices from `data._embedded.invoices`; `meta` is next to `data`. Lines, payment details, discount and `metadata` are in `get_sales_invoice`.
- **`list_clients`** no longer returns email, address, Chamber of Commerce number and VAT number. `get_client` returns them to an app, and to the AI as a pseudonym.
- **`get_organization`** returns email, address, Chamber of Commerce number and VAT number to an app, and to the AI as a pseudonym.
- **`details.remainderDetails`** (the rest of a payment that was partly paid with a gift card or voucher) is no longer in lists of payments, in a payment that comes along with `embed=payment` and in `get_webhook_event`. Request it one at a time with `get_payment`.
- **`get_client`, `get_organization`, `get_subscription` and `get_connect_balance_transfer`** have a privacy marking: per function, the AI can request at most 500 different objects per user per day. That maximum does not apply to an app; every access is recorded in the access log.
- **No longer in the Log:** `voucherPin`, and the input of `create_checkout_session` (only the names of the fields). The response of that function has stayed the same. Every call is in the access log.

## Moving to 4.3.0

- **`create_checkout_session` is only for apps (API).** The response contains `clientAccessToken`, with which the customer's browser starts the session. `get_checkout_session` no longer returns that token: store it when you create the session. `shipping.callbackUrl` is in neither response.
- **`metadata` is no longer in lists** of refunds, captures and chargebacks, nor in a payment that comes along with `embed=payment`. An app reads it one at a time with `get_payment_refund`, `get_capture`, `get_payment_chargeback`, `get_checkout_session` or `get_payment`. There, and in `get_sales_invoice`, the AI gets a pseudonym instead of `metadata`, and can request at most 500 different objects per user per day per function (`get_sales_invoice`: 100). The selection of fields, the pseudonyms and that maximum do not apply to an app; every access is recorded in the access log.
- **Pairing codes of terminals** (`list_terminal_pairing_codes`, `get_terminal_pairing_code`, `request_terminal_pairing_code`) are at level `admin` and ask for confirmation. As a result, an app with its own key can no longer call them.
- **`update_customer`, `enable_method` and `enable_method_issuer`** ask for confirmation when the AI calls them. An app with its own key needs an explicit *Allow* per function.
- **No longer in the response:** `billingAddress` and `shippingAddress` in `create_payment_link` and `update_payment_link`; name, account number and links in `cancel_draft_transfer`; the links to the pdf and the payment page in `create_sales_invoice` and `update_sales_invoice`. An app reads those two links with `get_sales_invoice`.

## Moving to 4.1.0

- **Tailr Core 0.3.0 is needed** for the automatic registration and to protect the webhook secret. An older version does install this version, but ignores the new fields. As a result, the response of `create_webhook` contains `webhookSecret` in readable form for an app or administrator that calls the function directly, and the address is in the Log. The secret does not end up in the Log and the AI does not get it. So update Tailr Core first.
- **`create_webhook` and `update_webhook` are only for apps (API), at level `admin` and with confirmation.** The AI does not see them. A webhook sends messages to an address; Tailr Core creates it by itself when you turn on webhooks.
- **No longer in the Log:** `webhookUrl`, the address of a webhook (`url`) and payment tokens (`cardToken`, `applePayPaymentToken`, `googlePayPaymentToken`) of functions that write.
- Webhooks that are already on keep working. See *Setting up*.

## Moving to 4.0.0

These fields are no longer in responses, not for apps either:

- `webhookUrl` of subscriptions, payment links and checkout sessions (of payments since 3.0.0);
- `redirectUrl` and `cancelUrl` of payments, payment links and checkout sessions: with WooCommerce they contain the order key;
- `url` in `list_webhooks`, `get_webhook`, `create_webhook` and `update_webhook`, and `webhookSecret` in `create_webhook` (since 4.1.0, Tailr Core takes that out of the response by itself).

These addresses can contain a secret or token, and with the webhook secret someone can forge messages. The fields have been left out and not masked, because a secret can also be in the path of an address. You recognise a webhook by its name; the address is in the Mollie dashboard. Setting them is still possible.

## Moving to 3.0.0

`list_payments` is now a code function. In apps, read the payments from `data._embedded.payments` and the next page from `data._links.next`. `meta` is next to `data`. When updating, check that the app has access to `list_payments`. `find_payments` uses this function too.

For both functions, pass `testmode: true` for test payments. Without that option the connector expects live payments. If the mode is different or missing, the connector refuses the whole page. In that case check the token permissions and the environment at Mollie. See [Mollie about test mode](https://docs.mollie.com/reference/list-payments).

## Levels

| Level | What |
| --- | --- |
| `read` (78) | Requesting everything (`GET`). |
| `write` (21) | Creating and changing: payments, payment links, customers, mandates, sales invoices, captures, profiles. Most ask for confirmation when the AI calls them. |
| `admin` (30) | Deleting and cancelling (`DELETE`), and everything where money goes out without the customer paying: `create_refund`, `create_customer_payment`, `create_subscription`, `update_subscription`, `create_transfer`, `create_draft_transfer`, `create_payout`, `create_connect_balance_transfer`, `create_payment_route`, `return_unmatched_credit_transfer`, `release_authorization`. Also creating and changing webhooks, and pairing codes of terminals. |

Note: `create_payment` with `sequenceType: recurring` and a mandate collects the money immediately. For the AI, the function always asks for confirmation. If you want that for apps too, or do not want the function at level `write`, set that per function.

## Personal data

The connector itself marks where data about people is. That is the lower limit: the administrator can only make it stricter per installation.

- **Lists contain no personal data.** In lists of payments, customers, mandates, sales invoices, payment links, unmatched credit transfers, transactions and draft transfers, the name, email, account number (IBAN), card holder and addresses are left out (`transform.exclude`). This also applies to payments that come along with `embed=payment` in captures, refunds and chargebacks, and to the object of a webhook event. Free text is missing there too: `metadata` (`list_payments` keeps the order number) and the description of transfers and bank transactions.
- **Looking up goes one at a time**, with `privacy`: `get_payment`, `get_customer`, `get_mandate`, `get_sales_invoice`, `get_unmatched_credit_transfer`, `get_business_account_transaction`, `get_transfer`, `get_draft_transfer`, `get_payment_refund`, `get_capture`, `get_payment_chargeback`, `get_checkout_session`, `get_subscription`, `get_connect_balance_transfer`, `get_client` and `get_organization`. For most of the last eight this concerns free text such as `metadata`, for `get_client` and `get_organization` contact details. The AI only gets the fields in `sensitivity`, with pseudonyms and a ceiling per day. An app gets the full response. Every access is in the access log.
- **An overview with names** only exists for *Apps (API)*, such as dashboards and tools: `list_customers_with_names` (`audience: "api"`). The AI does not see that function: it does not exist in *AI tools (MCP)*.
- **Write functions** keep their own level (`write` or `admin`) and have no privacy marking, except `create_checkout_session` (only for apps; there the required `amount` is the lookup field): changing and cancelling returns no name, email, account number, card holder or address that was already at Mollie. If a function creates something new, the response can contain what the caller passed.
- `list_business_accounts` has the parameter `account` (`iban` in the API): that is the IBAN of your own business account, not personal data.

## Function names

The names follow Mollie's operations, with a few exceptions so that existing names keep their meaning:

| Function | At Mollie |
| --- | --- |
| `get_balance` | The primary balance; by id it is `get_balance_by_id` |
| `list_refunds`, `list_chargebacks` | All refunds and chargebacks; per payment `list_payment_refunds`, `list_payment_chargebacks` |
| `list_payment_captures`, `get_payment_refund`, `get_payment_chargeback` | Per payment |
| `create_checkout_session`, `get_checkout_session` | The Checkout Sessions API |
| `list_terminal_pairing_codes` etc., `list_payment_routes` etc. | Without the prefix `terminals_` or `payment_` |

In lists, Tailr Core leaves out the `_links` of each item, so that responses stay small. The link to the next page stays.

## Code functions

| Function | What |
| --- | --- |
| `settlement_breakdown` | Breaks a settlement down into payments, Klarna captures, refunds, chargebacks and costs, and checks that the sum is right. Calculates with exact decimals. |
| `list_payments` | Checks the mode and leaves out personal data, the webhook URL and the return addresses. Of `metadata`, the order number remains. |
| `list_sales_invoices` | Returns only a fixed set of fields per sales invoice. |
| `find_payments` | Finds the payments for an order number in the description (in the 1000 newest payments). Returns no data about the payer. |
| `create_webhook` | Creates the webhook for `events`, only on the address that Tailr Core registers. Tailr Core calls it by itself when you turn on webhooks. |

The code does not see the token: Tailr Core adds the sign-in and checks the signature of a notification. Only `create_webhook` gets to see the webhook secret, in Mollie's response; Tailr Core takes it out and makes it unreadable for whoever calls the function. The code may only use `GET` on `api.mollie.com`, and `create_webhook` only `POST /webhooks`.

## Adding a function

Mollie publishes the API as an OpenAPI specification ([github.com/mollie/openapi](https://github.com/mollie/openapi)), but it has no license. So only take over the **interface** and write all text yourself.

1. **Taking over facts is allowed:** the path, the method, the names of parameters and fields, their type, whether they are required, and the allowed values (`enum`). Take those from the specification or the API reference.
2. **Texts are not:** no `summary`, `description` or examples from Mollie's specification or documentation, not translated or slightly changed either. At most read them to understand what the operation does, and then write from what the function does for a user.
3. Write the texts like the other functions:
   - `title` and `summary` in Dutch and English, for an employee without technical knowledge;
   - `description` in Dutch, for the AI: what comes back, when to use this function and not another one, and what the AI has to ask first;
   - a short `description` of your own per parameter; for nested objects (`schema`) only the fields the AI needs.
4. Choose the **level**: `read` for `GET`, `write` for creating and changing, `admin` for deleting and everything where money goes out without the customer paying.
5. **Personal data:** does the function return names, email, IBAN or addresses? Leave them out of a list with `transform.exclude`, and mark a function that requests one object with `privacy` (see *Personal data* above).
6. Raise `version` in `connector.json` and in `connectors/index.json`, and run `tailr check connectors/mollie`: without warnings.

## Targeted disclosure and confirmation

Individual detail functions mark the name fields that may be requested explicitly for *AI tools (MCP)* with `privacy.chat.allowReal`. Ordinary requests keep returning pseudonyms. In Tailr Core, the administrator chooses **Always allow**, **Ask every time** or **Block** per function, and can restrict the allowed fields. Email addresses, account numbers, addresses, descriptions of transfers and metadata are outside this exception. Lists and functions that are only for *Apps (API)* stay protected.

All functions at level `admin` require confirmation of every specific call with `confirmationRequired: true`. Output schemas guard the basic form of the individual privacy-sensitive detail responses; an incorrect response is not returned.
