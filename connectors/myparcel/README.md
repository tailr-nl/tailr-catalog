# MyParcel Netherlands

[Nederlands](https://github.com/tailr-nl/tailr-catalog/blob/main/connectors/myparcel/README.nl.md)

Beta, mainly for your own app. This connector looks up a shipment, prepares PostNL packages, PostNL returns and CheapCargo pallets, returns delivery options and pickup locations, and has separate functions for booking and for retrieving the label of a registered package. The tests only use fictitious data. The webhook, the return, the delivery options and pickup locations, the shipment options and the shipments with several packages have not been tested with a real MyParcel account yet.

## Access

Generate the API key in the [MyParcel backoffice](https://backoffice.myparcel.nl/settings/integration/), in the settings of the shop under Integration. Enter the original key as the secret `API_KEY`. Tailr Core must support `auth.encoding` for Bearer and encodes the key once when sending. All functions are for apps only, except `list_subscriptions` and `delete_subscription` for the administrator. Give an app only the functions it needs, and limit access to confirmations and execution logs with address details.

| Function | Permission | Use |
| --- | --- | --- |
| `get_shipment` | Read | One positive whole `shipment_id`. Returns the ID, status, carrier, package type, barcode if usable and whether there are several packages. |
| `find_shipment_by_reference` | Read | One `reference_identifier`. Returns only shipment IDs and the number of search results. |
| `pallet_dates` | Read | The CheapCargo collection dates for `cc` (NL or BE), `postal_code` and `number` of the recipient. Books nothing. |
| `delivery_options` | Read | The days and times on which PostNL can deliver to an address in the Netherlands. Books nothing. See *Choosing the delivery*. |
| `pickup_locations` | Read | The PostNL pickup locations near an address in NL or BE, with opening hours. Books nothing. |
| `get_multicollo` | Read | The main shipment of a shipment with several packages. Returns the ID, status and barcode of each package. |
| `create_package` | Write with confirmation | One package to NL or BE, optionally with a chosen delivery and shipment options. Also requires access to the reference check. |
| `create_multicollo` | Write with confirmation | One PostNL shipment of 2 to 10 packages to one address in NL or BE. See *Several packages in one shipment*. Also requires access to the reference check. |
| `create_pallet` | Write with confirmation | One pallet to NL or BE with a pickup contact in the Netherlands. Also requires access to the reference check. |
| `create_return` | Write with confirmation | One PostNL return for an existing shipment. MyParcel can charge for it and emails the customer with `send_email: true`. See *Return*. |
| `book_package` | Write with confirmation | Registers one PostNL draft at a cost and requests the A6 label. |
| `book_multicollo` | Write with confirmation | Registers all packages of one PostNL draft at a cost and requests the A6 labels. |
| `book_pallet` | Write with confirmation | Books one CheapCargo draft at a cost on the chosen collection date and requests the A4 label. |
| `get_label_a6` | Write with confirmation | One registered PostNL package with a barcode and status 2 or 7. With status 7 the original barcode is required in `expected_barcode`. The request can have consequences at the carrier. |
| `get_multicollo_labels_a6` | Write with confirmation | The labels of a registered shipment with several packages. `expected_barcode` is required. The request can have consequences at the carrier. |

The package functions, pallet functions, create_return and the label functions require separate permission per app and function. The app has the employee confirm the pallet and the collection date. For AI, confirmation in Tailr remains required.

## Webhook: status of a shipment

With webhooks on, MyParcel reports every status change to Tailr Core, which forwards `shipment.status_changed` to the chosen destination with only `shipment_id` and `status`. Turn it on on the page of the connection, under *Webhooks*. Tailr Core then registers itself. This requires Tailr Core 0.4.13 or newer.

- MyParcel does not sign its messages. The connector only uses the shipment ID from the message and looks up the status itself. An unknown ID is dropped after two minutes.
- `create_subscription` only accepts the address that Tailr Core is registering at that moment. An app or administrator that calls the function directly gets `invalid_input`.
- MyParcel has one webhook per kind for each shop and overwrites an existing one. If another system already uses `shipment_status_change`, registering is refused. Look at `list_subscriptions` and remove that webhook with `delete_subscription` if it is no longer needed.
- MyParcel requires a lowercase address. Tailr Core creates them that way too.
- The documentation does not say whether MyParcel resends a missed message. Have the app also look up the status itself from time to time with `get_shipment`.

## Preparing a shipment

Use a unique, fixed reference without personal data for each shipment. Pass the weight in whole grams as `weight_g`. The recipient in `recipient` needs `person`, `cc`, `postal_code`, `city`, `street` and `number`. Optional are `number_suffix`, `company`, `phone` and `email`. For a pallet, also pass the phone number and email address of the recipient (CheapCargo refuses a pallet without them), the three dimensions in whole centimetres (`length_cm`, `width_cm`, `height_cm`) and the complete pickup contact (`collection_contact`). See the [fictitious examples](../../tests/myparcel.test.mts).

The connector first searches by reference. Only an unambiguously empty result allows one POST. A successful creation returns `shipment_id` and the verified reference. Store them together. The call does not request a label or collection date. For a pallet, `label_description` puts a text of at most 45 characters on the label.

If MyParcel refuses the shipment, the error `invalid_input` ends with the error codes and field names, such as `(3501 recipient.phone)`. The explanation by MyParcel is left out, because it can repeat what was sent.

The search and the creation are separate requests. So have the app reserve and track one order per reference. Keep the same `_tailr_operation` for the same order. Do not start a second creation after a timeout or unclear result. Check the reference in MyParcel, even if the search result is still empty. Automatic retries and caching are off.

## Choosing the delivery

First look up what is possible, then pass the choice to `create_package` or `create_multicollo`. Without these fields the connector creates an ordinary package, as before.

`delivery_options` (NL only) and `pickup_locations` (NL and BE) ask for `cc`, `postal_code` without spaces and `number`. Optional are `days_ahead` (1 to 14 days ahead) and `dropoff_delay` (0 to 14 days before the package goes to PostNL). Without those fields the defaults of MyParcel apply: handing in from Monday to Friday, before 15:30. The connector does not use the settings of your shop.

| Field | Meaning |
| --- | --- |
| `delivery_type` | `morning`, `standard`, `evening` or `pickup`. Always together with `delivery_date`. |
| `delivery_date` | The chosen day, `YYYY-MM-DD`. |
| `pickup_location` | The `pickup_location` field from `pickup_locations`, unchanged. Only with `pickup`. |
| `signature` | Signature on receipt. NL only. |
| `only_recipient` | Deliver only to the address of the recipient. NL only, not for a pickup location. |
| `insurance_eur` | Insured amount in whole euros. NL: 100, 250, 500 or 5000. BE: 50 or 500. Only with `create_package`. |

The connector refuses in advance what MyParcel says is not possible:

- Morning and evening delivery require `only_recipient: true`.
- A pickup location in the Netherlands requires `signature: true`.
- Insurance in the Netherlands requires `signature: true` and, except for a pickup location, also `only_recipient: true`.
- For Belgium only a pickup location can be chosen, without `signature` and `only_recipient`.

The app has to pass the choice to `create_package` itself; the connector does not check whether the chosen day belongs to the address. MyParcel refuses an invalid choice. Options can cost money. The connector does not return prices.

## Several packages in one shipment

`create_multicollo` creates one shipment with several packages to the same address and for the same day. Pass the weight of each package in whole grams in `weights_g`; the first one is the main shipment. The chosen delivery and options apply to all packages. The whole shipment has one reference; the other packages do not get their own. You only get the ID of the main shipment back.

1. Store `shipment_id` and the reference.
2. Book with `book_multicollo`. Besides the reference and `confirm_costs: true`, also pass `colli`, the number of packages. If the number differs from MyParcel, the connector stops. One request registers **all** packages and can incur costs for each package.
3. The PDF should contain a separate label with its own barcode for each package. The connector does not count the labels; have the app or the employee do so before shipping.
4. Look up the barcode of each package with `get_multicollo`.

MyParcel does not state a maximum number. The limit of 10 comes from the connector, so that the PDF stays within the response size. Insurance is not possible here, because the documentation does not say whether the amount applies per package or per shipment. A pickup location is only possible in the Netherlands. The functions for one package, `create_return` and `get_label_a6` refuse a shipment with several packages, as before.

## Booking and collection

The functions `book_package` and `book_pallet` require the original `shipment_id`, the same `reference_identifier` and the boolean `confirm_costs: true`. Tailr must also have the specific order confirmed. Only a single draft with status 1, the right carrier, the right package type and a destination in NL or BE qualifies. For a pallet, `collect_date` is required as `YYYY-MM-DD` from today onward. Only the A4 request for the pallet sends this date. The carrier determines the availability.

Reserve the booking permanently in the app before the request. The carrier can charge costs and activate the collection on the **GET** request for the label. The current Core treats that underlying HTTP method as reading and does not deduplicate that step as a write action. The booking may also have been made when there is an error or a missing file. In that case, first check the shipment in MyParcel, without repeating the request.

## Return

`create_return` creates one return for a PostNL package that is already registered; MyParcel does not allow a return for a draft. Pass `shipment_id` and `original_reference_identifier` of the original shipment, a new `reference_identifier` for the return itself, and the `name` and `email` of the customer. MyParcel requires a name and email address even if no email is sent.

- **Email to the customer.** MyParcel emails the customer by default. That is why `send_email` is required: `true` has MyParcel send the email, `false` does not. An email that was sent cannot be recalled.
- **Costs.** `confirm_costs: true` is required. According to MyParcel, a package appears on the invoice once it has been handed to the carrier. What a return costs, and whether it works that way under your contract too, is not in the API documentation. With prepayment, MyParcel asks for payment before there is a label.
- **Label.** The function returns the ID of the return, not a label. If you want to send the label yourself, use `book_package` with the ID and reference of the return. That registers the return. This has not been tested with a real return yet; it only works if MyParcel stores the reference with the return.
- **Undoing.** As long as no label has been created, the return is a draft and you can delete it in MyParcel. After that you cannot.
- **Options.** The return is an ordinary package without insurance or signature; the default options for returns of your shop do not apply.
- **Reference.** Always store the ID of the return. `reference_confirmed: false` means that the return was created, but that MyParcel did not confirm your reference; in MyParcel's example that field is empty. Searching by reference may then not find the return.
- **Duplicate return.** The function refuses a reference that MyParcel already knows. It does not check whether the same shipment already has a return with another reference; keep track of that in the app.

For an unclear result the same applies as for creation: do not repeat, but look in MyParcel first. Pallets, shipments with several packages and a return without an original shipment are not possible.

## Labels

A label request can register a draft or generate several labels. The separate function `get_label_a6` refuses drafts, several packages, pallets and other carriers. This function only requests an A6 PDF, does not follow payment instructions and does not send a collection date. The booking functions and the label functions return `file_base64`, `size`, `content_type`, `file_name` and `shipment_id`; with several packages also `colli_shipment_ids`. A recent Core with binary responses and enough response size is required. The upper limit is 700 KiB before base64.

Check the PDF and the paper size in the receiving app before printing. The connector checks the response type, the file signature and the size. Store the PDF securely for reprints. A reprint only uses that copy. The connector does not print anything and does not store a file.

## Sources and open checks

The [API for shipments and labels](https://developer.myparcel.nl/api-reference/06.shipments.html), [carriers, package types and statuses](https://developer.myparcel.nl/api-reference/04.data-types.html), [objects](https://developer.myparcel.nl/api-reference/07.shipment-related-object-definitions.html) and the [official SDK](https://github.com/myparcelnl/sdk) describe the standard routes. The delivery options and pickup locations follow [chapter 8](https://developer.myparcel.nl/api-reference/08.delivery-options.html) and the OpenAPI description. The choice whether to email the customer (`send_return_mail`) and the fields of a return are in the [OpenAPI description](https://api.myparcel.nl/openapi.yaml). The codes are 1 and 1 for PostNL and 3 and 5 for CheapCargo. Carrier 6 has been discontinued.

The pallet fields for `collection_contact` and the units follow the existing integration. Check contract terms, required fields, allowed dimensions and the returned format for each account before using it. The public reference does not fully document the pickup contact and the query parameter `collect_date`. These parts and the choice of A4 for pallets follow the existing integration. The return has not been tested with a real account yet. The local tests only prove the outgoing request and the handling of simulated responses.

Still to be checked with a real account, because the documentation does not describe it or contradicts itself:

- **Response of `delivery_options`.** The examples and the OpenAPI description use different field names. The connector reads both and returns an error for any other format.
- **Belgium.** The text says that a signature is not possible for a pickup location there, while an older example does send it. The connector follows the text. For home delivery the documentation only lists morning and pickup for Belgium, while it says elsewhere that morning is only for the Netherlands; that is why no delivery type or day can be chosen there.
- **Time with the delivery date.** The connector sends `00:00:00`, as in the example for the Netherlands. Other examples send the pickup time.
- **Insured amounts between 500 and 5000 euros.** The documentation does not list them individually; the connector refuses them.
- **Contact details for a pickup location.** It is not clear whether MyParcel then requires an email address or phone number of the recipient. Preferably pass them.
- **Several packages.** The maximum number, the costs per package, the insurance and whether the webhook reports each package separately.

Carriers other than PostNL, early pickup, same-day delivery, express, extra large format, age check and return when not at home are not included.

## Local check

Run `node tests/run.mjs myparcel` in the catalog. For the manifest check, use the local CLI of Tailr Core with `tailr check connectors/myparcel --strict`. The tests do not send any request to the carrier.
