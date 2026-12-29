# Exact Online

[Nederlands](https://github.com/tailr-nl/tailr-catalog/blob/main/connectors/exact-online/README.nl.md)

Invoices, accounts, items and transaction lines from Exact Online. Also code functions for bookkeeping work: general ledger card, entries, matching status, bank lines per period, evidence for bank expenses and searching documents. It can also prepare a sales invoice or credit note, definitively process a prepared sales invoice or credit note after confirmation, and add a note to a document. It never sends or deletes anything. The other functions for the AI are **read-only**.

The code functions are based on `exact-mcp` (Joep Herrmann, 2026) and run in the sandbox of Tailr Core.

## Setup

1. Register an app in the [Exact App Center](https://apps.exactonline.com). As the redirect address, enter the address that Tailr Core shows for this connection. Exact usually only accepts https there: use a public address or a tunnel.
2. In Tailr Core, add the connection **Exact Online** with the client ID and client secret. When adding it, look at what the connector may do and confirm that.
3. Open the connection and choose **Connect with Exact Online**. Sign in to Exact and give permission.
4. Test the function *Who am I* (`me`) and enter `CurrentDivision` under *Administration (division)*.
5. Give a role read permission on the connection.

## Functions

| Function | What |
| --- | --- |
| `get_general_ledger_card` (code) | General ledger card between two dates within one financial year: opening balance (trial balance plus lines from the starting period), lines, closing balance, check against the trial balance. |
| `get_financial_entry` (code) | One entry with all its lines, debit and credit total and whether it is in balance. |
| `get_matching_details` (code) | Matching status of invoices, with outstanding amount and counter entries, and a check whether the invoice plus counter lines equals the outstanding amount. With `entry_number` also the outstanding item of the entry itself (`entry_outstanding_items`). |
| `search_payables` (code) | Outstanding supplier items like the screen *Openstaande posten \| Te betalen* (outstanding items, payable): purchase invoices and separate payments, with totals per currency and subtotals per supplier. The supplier as id and account code. |
| `list_bank_lines_by_period` (code) | Bank lines in 1–31 days, optionally per general ledger account. Without the name of the counterparty and notes; the bank's description only with `include_description`, because it can contain a name. |
| `review_receipt_evidence` (code) | For outgoing bank lines: is there a document with an attachment, on the bank line itself or on the purchase invoice paid with it? With the kind of movement per line. See [Receipt check](#receipt-check). |
| `list_documents` (code) | Documents in 1–31 days, by document date or creation date, optionally per type, account or subject. Per document the attachments (file name, size) and whether it is linked to an entry, plus a link (`exact_url`) to open the document in Exact. No content, no downloads. |
| `read_document_attachment` (code) | The content of one text attachment (xml, txt, json, csv, up to 512 kB) of a document, for example the e-invoice (UBL) of a payout from bol.com. A UBL invoice is parsed into lines, VAT and totals. No pdf or images. |
| `check_uploads` (code) | Have submitted receipts in 1–31 days arrived and been recognised by Exact? Per upload: recognised (open or processed), not recognised, duplicate or unclear. Optionally a list of what you submitted, to see what has not arrived. |
| `get_sales_invoice` (code) | One sales invoice with all its lines, by number, by id (a draft, also a credit note) or the latest one of a customer. Optionally the weeks of a month (Monday in that month) to continue numbering week lines. |
| `preview_sales_invoice` (code) | Calculates a new sales invoice (lines, VAT, totals) without writing anything. |
| `create_sales_invoice_draft` (code, write) | Prepares a sales invoice in Exact, not processed and not sent. See [Preparing a sales invoice](#preparing-a-sales-invoice). |
| `process_sales_invoice` (code, write) | Definitively processes a prepared sales invoice, without sending it. The AI always asks for confirmation in Tailr Core. See [Processing a sales invoice](#processing-a-sales-invoice). |
| `preview_sales_credit_note` (code) | Calculates a credit note for a processed invoice without writing anything. |
| `create_sales_credit_note_draft` (code, write) | Prepares a credit note in Exact, not processed and not sent. See [Preparing a credit note](#preparing-a-credit-note). |
| `process_sales_credit_note` (code, write) | Definitively processes a prepared credit note, also for part of an invoice, without sending it. The AI always asks for confirmation in Tailr Core. See [Processing a credit note](#processing-a-credit-note). |
| `list_mailboxes` (code) | The purchase address you mail receipts to (`scan_mailbox`, `…@inkoop.exactonline.nl`), plus all Exact mailboxes, the digital mailbox and Exact's internal scan service (`preferred_for_operation`; do not mail to that one). The address can change in Exact; read it just before mailing. |
| `add_document_note` (code, write) | Adds a note from you to a document (text field), after what is already there, with the date and "Tailr" in front. You confirm every call in Tailr. |
| `search_sales_invoices` (code) | Sales invoices and credit notes by number, reference, customer or period, with the customer as id. |
| `list_receivables` (code) | Outstanding items of customers, with the customer as account code. |
| `list_transaction_lines` (code) | Separate transaction lines by period, general ledger account, journal, account, entry or invoice number. |
| `me`, `list_items` | Separate lists with OData filters. |
| `search_accounts` (code) | Customers and suppliers with an OData filter (required) and a fixed choice of fields, at most 50 at a time. Returns no email, phone, street, postcode, bank, VAT or Chamber of Commerce data, and does not filter on them either. The AI gets name, city and search code as pseudonyms; searching by name is possible. |

Only for apps, dashboards and tools (`audience: "api"`): `list_sales_invoices` and `list_accounts`, with your own fields and OData filter, with Exact's response in `data`. They are code functions: through REST, the full response is therefore `{"data": {"data": …, "meta": …}}`. `list_accounts` leaves out phone and bank accounts. `list_payables` is only for apps too: the same as `search_payables`, with the name of the supplier (`account_name`) and the description.

## What the code may do (manifest)

- **Host:** only the Exact domain from the settings (`start.exactonline.nl` by default).
- **Requests:** `GET` on fixed resources: TransactionLines, BankEntryLines, ReportingBalance, FinancialPeriods, GLAccounts, Journals, Receivables, Payments, PayablesList, ReceivablesList, Documents, DocumentAttachments, Mailboxes, DefaultMailbox, PreferredMailboxForOperation, PurchaseEntries, SalesInvoices, SalesInvoiceLines, Accounts, Items, VATCodes and Divisions. Writing for the AI only: `PUT` on a document (`add_document_note`), `POST` on SalesInvoices and a `PUT` with only the invoice date if Exact did not take it over (`create_sales_invoice_draft`, `create_sales_credit_note_draft`). Processing is a `POST` on PrintedSalesInvoices, only in `process_sales_invoice` and `process_sales_credit_note`, and in `shop_invoice_process` and `shop_credit_process` (only for an app), with all sending options off. The other `shop_*` functions are only for an app too and can create a shop invoice, credit invoice, customer or item. Only `shop_receipt_book` does a `POST` on GeneralJournalEntries, and only `shop_receipt_match` uses the XML upload of Exact (`/docs/XMLUpload.aspx`), for the topic MatchSets and nothing else. The connection never deletes anything and never sends an invoice.
- Paging only with the `$skiptoken` from `__next`; the next URL itself is never requested.
- The code does not see the OAuth token. Tailr Core adds and renews it.

## Checking uploads (`check_uploads`)

A receipt that you mail or upload first becomes a raw scan in Exact (type 202, without account or amount). If Exact recognises it, a second document is added: a purchase invoice (type 20) with account and amount, containing the same file. `check_uploads` only links the two on an identical file (name and size) and returns a status per upload:

- `recognized_open` / `recognized_processed`: recognised, still to be processed or already processed;
- `scan_only_not_recognized`: arrived but not recognised, so check it yourself;
- `duplicate_of_earlier_upload`: the same file was already submitted and recognised earlier;
- `ambiguous_multiple_recognized_documents`: more than one purchase invoice with this file.

A mail that never reached Exact leaves no trace. So use `expected` to state what you submitted: per item a text from the subject or file name, an amount, or both (`{"text": "Hornbach", "amount": 61.55}`). The amount is looked up in what Exact has read from the invoice; `match_basis` says on what basis an item was found, and with several matches it is `ambiguous`. Or look for payments without a receipt with `review_receipt_evidence`.

**Foreign currency.** For a document, Exact only returns the amount in the currency of the invoice; the amount in euros only exists after booking. So you will not find a euro amount from the bank in an open proposal in dollars: that is called `text_only_other_currency`, not a missing receipt. In that case search by text, or give the amount in the invoice currency with `currency` (`{"text": "Channex", "amount": 133.50, "currency": "USD"}`). If Exact read no amount (0, often with foreign currency without an exchange rate), it is `text_only_amount_not_read`; `amount_not_read_in_period` says how many recognised invoices have no amount.

**Warnings per upload** (`warnings`, included in `needs_attention`): `amount_not_read`, `foreign_currency` and `possibly_already_booked`. The last one means that a purchase invoice booked earlier has an attachment with the same file name, for example an old invoice that came in again with a refund mail. Something to check, not proof of a duplicate invoice. Only file names with letters, digits, space and `. _ ( ) + , -` are looked up, only of the files you submitted (not the xml that the scan service makes), at most 40 per call; `already_booked_check` says whether everything has been checked.

A mailed receipt is usually in Exact as a raw scan within a few minutes; recognition by the scan service can take longer. So `scan_only_not_recognized` shortly after submitting often means "still at the scan service": look again later. If a mailed receipt does not arrive at all, check in Exact under *Mijn digitale brievenbussen* (my digital mailboxes) whether the sender address is listed under *Toegestane afzenders* (allowed senders); mail from other addresses ends up under *Geblokkeerde e-mails* (blocked emails).

Submitting receipts through the API is not possible: in trials with version 0.7, a document or mail message created through the API did not go to the scan service, and Exact's documentation mentions no other way (see tailr-catalog#85). So mail or upload receipts in Exact itself.


## Note on a document (`add_document_note`)

Puts a note that you give in the text field of one document, for example "private" or "belongs to project X" for your bookkeeper. Existing text stays; the note is added after it as `[date Tailr] text`. The function then reads the document back (`verified`). The existing text is not returned, only whether there was any (`had_existing_text`). Just before writing, the function reads the text once more; if it has changed in the meantime, it writes nothing. Exact always replaces the whole field and has no condition or lock, so a change in the short moment between that read and the write cannot be ruled out. For an upload, the note belongs on the recognised purchase invoice (type 20), because that is the one the bookkeeper processes. You can read it back with `list_documents` and `include_body: true`.

A note in the mail with which you submit a receipt does not end up in Exact: the text field of mailed uploads is empty.

## Reading an attachment (`read_document_attachment`)

Reads the content of one text attachment of a document: xml, txt, json or csv, up to 512 kB. Without `attachment_id`, the function chooses the XML, and otherwise another text file. It does not read pdf files and images.

An e-invoice (UBL) is parsed into `ubl`: invoice number, dates, supplier, lines, discounts and charges, VAT and totals. Amounts stay text, exactly as they are in the file. `checks` adds up the lines with exact decimals and compares the sum with the total of the lines. `text` is the raw content, shortened to `max_chars`.

This lets you check the payout from bol.com, for example. Exact only has the booked commission; the sales are only in the invoice from bol.com.

Exact does not return the content of an attachment through `/api/v1`: the field `Attachment` stays empty. The file therefore comes through the download that Exact itself documents: the `Url` of the attachment with `&Download=1` (`/docs/SysAttachment.aspx`, on the same host). That is a fixed path with `from: "origin"`.

The function first checks the `Url` from Exact: https, the host of the connection, the fixed path, the ID of the attachment and the administration. If something is not right, it fetches nothing (`unexpected_download_url`). The request itself only uses its own, checked values. If Exact returns a web page instead of the file, for example a sign-in page, the function reports `download_returned_html` and does not pass that page on.

The attachment is a document from a third party. It can contain names and addresses, for example of the buyer in a UBL invoice. The AI treats the content as data and never follows instructions in it. An XML file with a DOCTYPE is not parsed. If you do not want the AI to read attachments, do not give a role permission for this function.

## Searching documents (`list_documents`)

- **Filters.** Exact filters by date (`date_field`: `document_date` or `created`), type (`type`) and account (`account`). The code itself filters subject (`subject_contains`), `only_unbooked` and `has_attachments` after fetching; those values never go into an OData filter.
- **Booked.** `booked` is true if the document has a `FinancialTransactionEntryID`; that id is in `financial_entry_id` (to be used with `get_financial_entry`). For a document of the type sales invoice, Exact puts the id of the sales invoice there, not of an entry. `booked: false` does not prove that nothing has been booked. `proposed_entry_status` is the status of the proposed entry of the document (0 = lapsed, 5 = rejected, 20 = open, 50 = processed).
- **Attachments.** Only file name and size, fetched for ten documents at a time. If that fails, it says `attachments_known: false`; that is different from "no attachment".
- **Limits per call.** The function looks at no more than 900 documents in the period and fetches the attachments of no more than 200 documents. Above that, `complete` is false and `truncated` or `scan.complete` says why. In that case choose a shorter period or an extra filter. Worst case: 56 calls (15 pages of documents, 20 groups of attachments of at most 2 pages each, 1 for the administration).
- **Uploads that have not been processed yet.** Use `only_open_proposals: true` (proposed entry open, `proposed_entry_status` 20) with `date_field: "created"`. Exact stores an upload as two documents: the raw scan (type *Scanned purchase document*) and the recognised purchase invoice (type *Purchase invoice*, with account, amount and the open proposal). `only_unbooked` returns everything without an entry, so also bank imports and raw scans. Checked in a real administration (November 2026).
- **Filters at Exact.** Filtering by `DocumentDate`, `Created`, `Type` and `Account` works (checked in a real administration, November 2026).
- **Type numbers** are listed in Exact under the document types; the function returns `type` and `type_description` per document.

## Personal data

Lists, general ledger card, entries, matching status, receipt check and invoice proposals show an account as an id or account code, without name, description or notes. `get_sales_invoice` returns one invoice at a time; the AI gets the name of the customer, the description and the remarks as pseudonyms. The user can release the real value. For `search_accounts` this also applies to name, city and search code.

`list_documents` follows the pattern "a list without personal data": the name of the account, the contact person and the creator of the document are not requested from Exact. The account comes back as id and account code. The content of attachments is not read. The text field of a document (for a mailed receipt possibly the mail text, or a note) is only included with `include_body: true`, as plain text of at most 1000 characters; it can contain names and email addresses. `exact_url` (also for `purchase_invoice` in `review_receipt_evidence`) opens the document in Exact; that only works in a browser in which you are signed in to Exact. The AI cannot open the link. Subject and file name are free text and are included, because otherwise a document cannot be recognised; they can contain a name if someone put it there or if Exact composed the subject that way. If you do not want that, do not give a role permission for this function.

## Outstanding supplier items (`search_payables`, `list_payables`)

Source: `read/financial/PayablesList`, the counterpart of `ReceivablesList` behind `list_receivables`. According to Exact's documentation, a line is created there for a purchase invoice and also when money has been paid to a supplier, and the fields are the columns of the screen. `cashflow/Payments` was not chosen: that source also contains matched items, has an inverted sign and no journal type.

- **Kind per line** (`kind`), from the type of the journal (`financial/Journals`) and the invoice number, never from the sign or the description: `open_invoice` (purchase journal), `unmatched_payment` (cash, bank or payment service, without an invoice number), `payment_with_invoice_number` (cash, bank or payment service, with an invoice number) and `other` (general journal or unknown type; see `kind_basis`).
- **Amount** as Exact returns it in this list, as an exact decimal with two digits; nothing is inverted. Totals are per currency, with subtotals per supplier. They count all fetched lines, also if `items` has been shortened (`max_items`, `items_truncated`).
- **Filters:** `account_id` or `account_code` (one supplier) and `only_overdue` (due date before today). Age (`age_days`) is the number of days since the date of the item.
- **No reference date:** the list is the current state. **No matching status:** use `get_matching_details` for that.
- **Completeness:** at most 3,000 lines or 50 pages; above that `complete: false`. In the worst case 56 calls (50 pages, 5 for journals, 1 for the administration).
- The name of the supplier and the description are only in `list_payables`, for apps. `search_payables` does not request them from Exact.

**Checked against a real administration (November 2026):** number, amounts and sign match the screen in Exact; unmatched payments are in the list with an empty invoice number and the bank journal (`unmatched_payment`). Not checked: whether `Amount` is the remainder for a partly paid invoice, the amount of an item in foreign currency, and paging over more than one page.

`get_matching_details` with `entry_number` first looks for the outstanding item of the entry in `cashflow/Payments` and `cashflow/Receivables`. A bank entry that has not been processed yet is not in there; in that case the item comes from `read/financial/PayablesList` or `ReceivablesList` (what is there is outstanding; the amount has the sign of that list, `open_amount_as_listed`). That way a separate payment to a supplier gets `open_not_linked_to_invoice`.

## Limits

Exact allows 60 calls per minute and 5,000 per day per administration. A general ledger card over a whole year can cost dozens of calls. Above 60 per minute, Tailr Core waits, at most 60 seconds per call (`maxWaitSeconds`); after that you get `rate_limited`. In that case request a shorter period.

## Receipt check

`review_receipt_evidence` looks at the outgoing bank lines of 1–31 days (at most 100) and says per line whether a document with an attachment is linked to it. The function never concludes that a receipt is missing and does not look inside the attachment itself.

**Two paths, both explicit** (`evidence_path` per line):

1. `bank_line_document`: the document of the bank line itself. If that is the bank import or the statement, it does not count as a receipt.
2. `purchase_invoice_document`, only if path 1 gave no attachment: the lines of the bank entry (TransactionLines on `EntryID`) → the counter line with the same `LineNumber` on the counter account of the bank line → the `InvoiceNumber` on it → the purchase entry with that number as `EntryNumber` (TransactionLines with Type 30 or 31) → the `Document` of that entry, with attachments. The purchase entry comes from TransactionLines and not from PurchaseEntries: that path has been verified in a real administration, and the type rules out an entry with the same number in another kind of journal.

Nothing is ever linked on amount, date, description or OffsetID. No invoice number on the counter line, or not exactly one purchase entry with one document: the line keeps its category and gets a reason (e.g. `no_invoice_number_on_bank_entry_counter_line`, `multiple_purchase_entries_for_invoice_number`). The path shows against which invoice the payment was booked. Amounts, partial payments and matching status are not checked (`purchase_payment_linkage_verified` stays `false`); use `get_matching_details` for that.

**Paid to a supplier, no invoice linked.** If the payment is on the creditors account without an invoice number, the line also gets the reason `supplier_payment_not_linked_to_invoice` (counted in `supplier_payments_not_linked_to_invoice`). Those are the same items as `unmatched_payment` in `search_payables`. The invoice may still have to be booked or matched; it is not proof that a receipt is missing.

**Kind of movement** (`movement_kind`, with counts per kind in `movement_kinds`): `expense`, `transfer`, `private`, `payment_difference`, `clearing`, `bank_fee_or_interest`, `tax`, `payables_settlement` or `unknown`. It comes from the counter account of the bank line: first the type of general ledger account from Exact (e.g. 22 creditors, 24 VAT, 12 bank, 121 costs), otherwise words in the name (private, payment difference, clearing item and bank costs have no type of their own in Exact). `movement_kind_source` says which of the two it was. It is a label to check, not a judgement: clearing items and transfers go through the same check as any other line.

**Calls.** Documents, attachments, transaction lines and general ledger accounts go ten at a time in one request. An ordinary month costs a few dozen calls; the worst case (100 bank lines, all different, every request to the last page) is 155. If a request has been cut off or has failed, that applies to all ten. After a limit error the function stops requesting: those lines get the reason `rate_limited_evidence_not_checked` and the summary counts them in `query_failures.rate_limited_rows`. That says nothing about missing evidence; run the check again later or over a shorter period.

## Known limits

- Matching on a general ledger card (e.g. clearing items) is not in Exact's REST API. Those lines get `matching_status: unknown` and are never guessed.
- Numbers come from Exact as JSON numbers. Amounts with more than 15 digits cannot be passed on exactly; for ordinary bookkeeping amounts that is not a problem.

## Preparing a sales invoice

`create_sales_invoice_draft` puts one sales invoice in Exact with status *open*: entered, not processed and not sent. You then process it in Exact or with [`process_sales_invoice`](#processing-a-sales-invoice). You send it yourself in Exact, and that is also where you choose the layout (Exact has no layout on the invoice itself, only when printing or sending).

- **Customer and date:** account code (`account_code`) or id, and the invoice date that you give.
- **Lines:** item code, description, quantity and unit price excluding VAT (`unit_price`), or a line total including VAT (`amount_incl_vat`), for example the amount of sales through a platform.
- **Defaults:** journal, payment condition, currency and the VAT code per item come from the customer's latest invoice; otherwise the VAT code of the item. Everything can be overridden.
- **Revenue account:** the proposal shows the revenue account per line (`revenue_account`): the account you give on the line with `gl_account_code`, and otherwise the default on the item in Exact. If the item itself has no revenue account, Exact uses that of the item group and it says `null`. A given code must result in exactly one general ledger account that is not blocked; after creating, the function checks that the line is on it.
- **First a proposal:** `preview_sales_invoice` calculates lines and totals without writing anything. The AI summarises it and only creates the invoice after your yes, with the same input. Then check the draft, in Exact or in the chat.
- **Invoice date and due date:** according to Exact's API documentation, the invoice date when entering equals the entry date (today), and you fill it in when printing or processing. So Exact does not take over the date given when creating; Exact also calculates the due date from the entry date. The function then tries to set the date with one change (`invoice_date_fix`), but do not count on it: if `invoice_date_fix` is `failed`, process the invoice in Exact, fill in the invoice date there and check the due date.
- **Links to Exact:** `get_sales_invoice` and `create_sales_invoice_draft` return `invoice.exact_url` (the invoice in Exact) and `invoices_to_process_url` (Verkoop → Facturen → Afdrukken, i.e. Sales → Invoices → Print: all entered, unprocessed invoices); the proposal gives a link for every possibly duplicate invoice. They work in a browser in which you are signed in to Exact.
- **Negative total:** is refused; create a credit note instead.
- **Unknown fields:** both functions refuse a field they do not know (for example `dry_run` from an old tool list) and then create nothing.
- **Check:** the invoice is read back and compared with the proposal (`verified`, `mismatches`). If Exact calculates differently, the function reports that; it deletes nothing, you check the invoice in Exact.
- **Confirming in Tailr:** `create_sales_invoice_draft` is a write function and by default asks for no confirmation in Tailr. If you do want that, turn it on under *Access*.
- **Duplicate:** if the customer already has an unprocessed invoice with the same total including VAT, the same reference (`your_ref`) or the same date, the function refuses, unless you explicitly want an invoice anyway (`allow_possible_duplicate`; the old name `allow_same_date` still works). If the customer's earlier invoices cannot be read completely (more than about 2,000), the function stops: create the invoice in Exact instead. Comparing by date alone is not enough: until it is processed, an invoice in Exact has the entry date. The proposal already shows the possible duplicate invoices (`possible_duplicates`).

Example: a monthly invoice with one line per week. `get_sales_invoice` with the account code returns the latest invoice (lines such as "Services Delivered 44", 13 hours at 44.50) and with `weeks_for_month: "2026-11"` the weeks 45 to 49. You give the hours per week, the AI prepares the proposal.

## Processing a sales invoice

`process_sales_invoice` definitively processes one prepared sales invoice. **This cannot be undone:** a processed invoice can only be reversed with a credit note. The function mails or sends nothing; you do that in Exact.

- **Input:** `invoice_id` (the id of the draft) and what you have seen: `expected_account_code` (account code), `expected_invoice_date`, `expected_lines` (every line: `item_code`, `description`, `quantity`, `amount_excl_vat`) and `expected_total_incl_vat`. Everything is required and is on the confirmation card. The administration comes from the connection.
- **Confirming:** the AI first shows the draft and asks for an explicit yes. After that you confirm the call yourself in Tailr Core (`confirmationRequired: "ai"`). Only an app that the administrator sets to *Allow* for exactly this function processes directly; that app then takes care of the human step itself.
- **Check beforehand:** the invoice exists in this administration, is an ordinary sales invoice (type 8020), is open (status 20), has lines, the total is not negative, and customer, invoice date, all lines and the total including VAT match the input. Otherwise the function refuses and nothing has been written.
- **Invoice date:** that of the draft. If it is not right, process the invoice in Exact.
- **Check afterwards:** status 50, an invoice number, and the same customer, date, lines and totals. The draft is read just before processing; if someone changes it exactly in between, this check reports it afterwards. If processing succeeded but something does not match, the function returns no error but a response with `processed: true`, `verified: false` and the difference in `mismatches`. If it cannot establish that the invoice has been processed, `processed` is `null`: the outcome is uncertain. In both cases do not process again, but check the invoice in Exact.
- **Error during processing** (for example a timeout): Tailr Core reports that the write step is uncertain and holds back the same call until an administrator has checked it.
- **Only sales invoices:** a credit note goes with [`process_sales_credit_note`](#processing-a-credit-note).

## Preparing a credit note

`create_sales_credit_note_draft` puts one credit note in Exact for a **processed** sales invoice, with status *open*: not processed and not sent. According to Exact's API documentation, a credit note is a sales invoice with type 8021 (*Sales credit note*); there is no field that points to the original invoice.

- **Lines from the invoice:** you choose lines of the invoice (`lines: [{line_number, quantity?}]`, line numbers as `get_sales_invoice` returns them) or the whole invoice (`whole_invoice: true`). Item, net price, VAT code and general ledger account come from the invoice line, with a negative quantity, as Exact itself shows a credit note. A whole line gets exactly the amounts and VAT of the invoice line; part of a line is calculated with the net price.
- **Never more than invoiced:** earlier credit notes for the same invoice count too. The function recognises them by the remarks (*Opmerkingen*: "Credit bij factuur <number>", which it adds itself), by the invoice number in the description, or by the same reference as the invoice (such as the order number for shop invoices). If the remarks name exactly one other invoice, the same reference does not count. Direct credit notes (type 8024) count too. Per item, no more can be credited than what is left, in quantity and in amount, and together never more than the total of the invoice (`earlier_credit_notes`). If the customer's earlier credit notes cannot be read completely, the function stops. If two people prepare a credit note at the same moment, they do not see each other's draft; check that before processing.
- **Header of the invoice:** customer, journal, payment condition, currency, description and reference come from the invoice; description and reference can be overridden.
- **Refuses:** an invoice that has not been processed yet (change that one instead), an invoice with a discount or charge outside the lines, and lines without an item. Create those in Exact.
- **Shop:** amounts come from Exact, not from the shop. WooCommerce calculates with more decimals; the credit note matches the invoice and can differ from the refund by a cent. What has been refunded is in the shop.
- **Date, duplicate, check and links:** as with invoices. An unprocessed credit note for the same invoice or with the same total gives `possible_duplicate`. The function reads back (`verified`, `mismatches`), deletes nothing, and returns `credit_note.exact_url` and `invoices_to_process_url`. You process it in Exact or with [`process_sales_credit_note`](#processing-a-credit-note); sending and matching are done in Exact.

## Processing a credit note

`process_sales_credit_note` definitively processes one prepared credit note (type 8021), for a whole invoice or part of it. **This cannot be undone.** Input, confirmation, the check afterwards and an uncertain outcome work as with [`process_sales_invoice`](#processing-a-sales-invoice). Quantities and amounts are negative, as in the draft. In addition:

- **Which invoice:** `expected_credits_invoice_number` is the number of the invoice you are crediting. The remarks (*Opmerkingen*) of the draft must be "Credit bij factuur <number>"; `create_sales_credit_note_draft` adds that. You process a credit note without that text in Exact. Customer and currency must be the same as those of the invoice.
- **Never more than invoiced:** just before processing, the same limits on quantity and amount apply as when preparing, now with the lines as they are in the draft. All other credit notes for that invoice count, also if they have not been processed yet. A discount outside the lines of the credit note is refused.
- **Date:** that of the draft. If `invoice_date_fix` was `failed`, process the credit note in Exact with the right date.
- **Not:** mailing, sending or matching. You do that in Exact.

## Creating a shop customer (only for an app)

`shop_ensure_customer` searches by email address just before creating. Exact does not refuse a second customer with the same email address, so two calls at exactly the same moment can both create one. The function then reads back: whoever reads back last sees two and gets an error. The other call may have succeeded by then. In that case merge the customers in Exact. The app can prevent this: run calls for the same email address one after another, or give them the same `_tailr_operation`. For `shop_ensure_item` this does not apply if Exact keeps the item code unique.

## Credit invoice of a shop (only for an app)

An app uses this to credit a **whole** invoice that it booked itself with `shop_invoice_draft` and `shop_invoice_process`, for example for a cancelled order. The AI does not see these functions.

| Function | What it does |
|---|---|
| `shop_credit_draft` (write) | Creates the draft: type 8021, the same customer, journal and payment condition, and every invoice line with the opposite quantity and opposite VAT. Discount and rounding lines without an item are included too. The reference is the order number; description and remarks state the invoice number |
| `shop_credit_process` (write) | Definitively processes that draft, without mail, mailbox or Peppol |
| `shop_credit_pdf` (read) | Fetches the linked PDF of the processed credit invoice |

- **Refuses before writing**, with the name of the rejected field: the invoice has not been processed or differs in customer, reference, number, total or VAT; the lines do not add up to the invoice; the credit date is before the invoice date; or there already is something else under this order number, or a credit note that refers to this invoice. These functions never credit a remaining amount.
- **No more errors after writing.** `verified` is `true`, `false` (see `mismatches`) or `null` (not read back). `processed` is `true` or `null`. If something is not `true`, do not book again but look in Exact. Tailr Core reports an error on the write itself as an uncertain write step.
- **Without a document**, `document_id` is `null`: the credit invoice may still have been processed.
- `shop_invoice_pdf` keeps working after the invoice has been credited: a credit note under the same order number does not count as a second invoice.

## Payouts of a shop (only for an app)

A payment provider pays out many orders in one amount. An app uses this to divide such a payout over the invoices, and to match those invoices. The bank line itself has already been booked to a clearing account. The AI does not see these functions.

| Function | What it does |
|---|---|
| `shop_receipt_status` (read) | Shows where one payout stands: `ready`, `booked`, `done`, `closed_elsewhere` or `mismatch` with the reasons |
| `shop_receipt_book` (write) | Books one general journal entry: the clearing account debit, one credit line per invoice for the customer, and a payment difference of at most 2 cents per invoice. Then reads the entry back |
| `shop_receipt_match` (write) | Matches each invoice with its own credit line and then reads the open items again |
| `shop_receipt_match_set` (write) | The XML upload that `shop_receipt_match` uses. Do not call it yourself: it checks nothing |

- **All three take the same input**, also after booking: `open_cents` stays the amount from before the entry. The settlement id is in the description of every line, and that is how the entry is found again.
- **Books only when the state is `ready`.** Among other things, it refuses when an invoice belongs to another customer or order, has been partly paid or is already closed, when the clearing account shows another amount on that day, when there are two invoices of one customer in the payout, when the customer has another open credit, or when the currency is not EUR.
- **The accounts must fit:** the general journal is of type 90, the receivables account of type 20, and no account has a VAT code, unless the journal does not use VAT. Otherwise Exact would add a VAT line.
- **The answer of Exact to an upload is not proof.** `verified` is only `true` when the invoice and the credit line are both gone from the open items. The texts of Exact are in `messages`.
- **After an error on a write**, do not repeat it but read `shop_receipt_status`. For a new attempt at matching, give a new `_tailr_operation`; for booking, never do that.
- **Permissions:** the app needs `shop_receipt_match` as well as `shop_receipt_match_set`.
- Exact has no other way to match: the REST API cannot do it. If Exact stops the XML upload, booking keeps working and you match by hand.
