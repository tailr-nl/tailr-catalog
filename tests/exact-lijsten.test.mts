// Exact Online: de lijsten en boekhoudfuncties tonen een relatie als id of code, in beide vormen waarin
// Exact een lijst geeft (d en d.results). De lijsten voor apps houden de vorm en velden van Exact.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fails, makeCtx } from "./mock.mts";

const manifest = JSON.parse(readFileSync(new URL("../connectors/exact-online/connector.json", import.meta.url), "utf8"));
const spec = (name: string) => [...manifest.tools, ...manifest.scripts].find((t: any) => t.name === name);
const load = async (name: string) => (await import(new URL(`../connectors/exact-online/${spec(name).file}`, import.meta.url).href)).default;

const guid = (n: number) => `abcdef00-0000-4000-8000-00000000000${n}`;
const day = (iso: string) => `/Date(${Date.parse(`${iso}T00:00:00Z`)})/`;
// Alles wat niet mag terugkomen, heeft dit woord erin
const P = "Geheim";
const free = { AccountName: P, Description: P, Notes: P, PaymentReference: P, DocumentSubject: P, InvoiceToName: P, OrderedByName: P, Remarks: P, InvoiceToContactPersonFullName: P };

const invoice = { ...free, InvoiceID: guid(1), InvoiceNumber: 700, InvoiceDate: day("2026-11-01"), DueDate: day("2026-12-01"), Type: 8020, Status: 50, Journal: "70", InvoiceTo: guid(2), OrderedBy: guid(2), Currency: "EUR", YourRef: "456", AmountFC: 121, AmountFCExclVat: 100, VATAmountFC: 21 };
const line = { ...free, ID: guid(3), EntryID: guid(4), EntryNumber: 900, LineNumber: 1, Date: day("2026-11-02"), JournalCode: "70", GLAccountCode: "1300", AmountDC: 121, Account: guid(2), AccountCode: "   7", InvoiceNumber: 700, Status: 50, Type: 20 };
const receivable = { ...free, HID: "1", AccountCode: "                 7", Amount: 121, CurrencyCode: "EUR", DueDate: day("2026-12-01"), EntryNumber: 700, InvoiceDate: day("2026-11-01"), InvoiceNumber: 700, JournalCode: "70", YourRef: "456" };
const bank = { ...free, ID: guid(5), EntryID: guid(6), EntryNumber: 901, LineNumber: 1, Date: day("2026-11-03"), AmountFC: -10, Account: guid(2), Document: guid(7), GLAccount: guid(8), GLAccountCode: "4000", GLAccountDescription: "Kosten", OffsetID: null, OurRef: 5 };
const open = { ...free, ID: guid(9), EntryID: guid(4), AccountCode: "7", AmountDC: -121, EntryNumber: 700, InvoiceNumber: 700, Status: 20, GLAccountCode: "1300", Journal: "70", TransactionAmountDC: 121 };

function exact(shape: "list" | "results", over: Record<string, any[]> = {}) {
  const rows: Record<string, any[]> = {
    "salesinvoice/SalesInvoices": [invoice], "salesinvoice/SalesInvoiceLines": [{ ID: guid(3), InvoiceID: guid(1), LineNumber: 1, ItemCode: "ART", Description: "Uren week 44", Quantity: 1, AmountFC: 100, VATAmountFC: 21, VATCode: "2  " }],
    "crm/Accounts": [{ ID: guid(2), Code: "                 7", Name: P, Email: "a@example.invalid", Phone: P, BankAccounts: P, Division: 123 }],
    "financialtransaction/TransactionLines": [line], "read/financial/ReceivablesList": [receivable], "read/financial/PayablesList": [],
    "cashflow/Receivables": [open], "cashflow/Payments": [], "financialtransaction/BankEntryLines": [bank], "financial/GLAccounts": [],
    "documents/Documents": [{ ID: guid(7), HID: 55, Subject: "Factuur", Type: 20, Body: `${P} bestaande tekst` }], "documents/DocumentAttachments": [],
    "purchaseentry/PurchaseEntries": [{ EntryID: guid(4), Document: guid(7), Description: P }],
    "financial/FinancialPeriods": [{ ID: guid(1), FinYear: 2026, FinPeriod: 11, StartDate: day("2026-11-01"), EndDate: day("2026-11-30") }], "financial/ReportingBalance": [],
    "system/Divisions": [{ Code: 123, Description: "Test", Currency: "EUR" }], ...over,
  };
  // Zonder $select naar te kijken: ook velden die niet zijn gevraagd, mogen niet doorkomen
  const answer = (list: any[]) => ({ d: shape === "list" ? structuredClone(list) : { results: structuredClone(list) } });
  const routes: Record<string, any> = { [`PUT /123/documents/Documents(guid'${guid(7)}')`]: {} };
  for (const [resource, list] of Object.entries(rows)) for (const division of ["123", "124"]) routes[`GET /${division}/${resource}`] = () => answer(list);
  return makeCtx({ vars: { DIVISION: "123" }, routes });
}

for (const shape of ["list", "results"] as const) {
  for (const [name, args, seen] of [
    ["search_sales_invoices", { your_ref: "456" }, "121.00"],
    ["list_receivables", {}, "121.00"],
    ["list_transaction_lines", { gl_account_code: "1300" }, "121.00"],
    ["get_general_ledger_card", { gl_account_code: "1300", start_date: "2026-11-01", end_date: "2026-11-30" }, "121.00"],
    ["get_financial_entry", { entry_number: 900 }, "121.00"],
    ["get_matching_details", { invoice_number: 700 }, "121.00"],
    ["get_matching_details", { entry_number: 900 }, "121.00"],
    ["review_receipt_evidence", { start_date: "2026-11-01", end_date: "2026-11-30" }, "Kosten"],
    ["add_document_note", { document_number: 55, note: "Hoort bij project X" }, '"had_existing_text":true'],
  ] as [string, any, string][]) {
    const text = JSON.stringify(await (await load(name))(args, exact(shape).ctx));
    assert.ok(text.includes(seen), `${name} (${shape}): ${seen}`);
    assert.ok(!text.includes(P), `${name} (${shape}) returns a name or free text`);
  }
  // De openpostlijst als de boeking zelf nog niet in Receivables staat
  const listed = JSON.stringify(await (await load("get_matching_details"))({ entry_number: 700 }, exact(shape, { "cashflow/Receivables": [], "financialtransaction/TransactionLines": [] }).ctx));
  assert.ok(listed.includes("exact_receivables_list") && !listed.includes(P));

  // Relaties voor de AI: contactgegevens vallen in beide vormen weg
  const m = exact(shape);
  const find = await load("search_accounts");
  assert.deepEqual(await find({ filter: "substringof('jansen',tolower(Name)) and Status eq 'C'", orderby: "Name asc, Modified desc", top: 5 }, m.ctx), { accounts: [{ ID: guid(2), Code: "                 7", Name: P, City: null, Country: null, Status: null, IsSupplier: null }], complete: true });
  assert.deepEqual(m.requests, [{ method: "GET", path: "/123/crm/Accounts", query: { $filter: "substringof('jansen',tolower(Name)) and Status eq 'C'", $select: "ID,Code,Name,City,Country,Status,IsSupplier", $top: 5, $orderby: "Name asc, Modified desc" } }]);
  assert.deepEqual(await find({ select: "ID, Division", top: 1 }, exact(shape).ctx), { accounts: [{ ID: guid(2), Division: 123 }], complete: false });

  // Voor apps: de vraag en het antwoord zoals Exact ze kent
  const app = exact(shape);
  const query = { select: "YourRef,InvoiceNumber,InvoiceToName,Remarks,Division", filter: "YourRef eq '456'", top: 2, orderby: "InvoiceDate desc" };
  const wrap = (row: any) => ({ d: shape === "list" ? [row] : { results: [row] } });
  assert.deepEqual(await (await load("list_sales_invoices"))({ ...query, division: "124" }, app.ctx), wrap(invoice));
  assert.deepEqual(app.requests, [{ method: "GET", path: "/124/salesinvoice/SalesInvoices", query: { $select: query.select, $filter: query.filter, $top: 2, $orderby: query.orderby } }]);
  const accounts = await (await load("list_accounts"))({ select: "ID,Email,Division", filter: "Email eq 'a@example.invalid'", top: 2 }, app.ctx);
  assert.deepEqual(accounts, wrap({ ID: guid(2), Code: "                 7", Name: P, Email: "a@example.invalid", Division: 123 }));
  await fails((await load("list_sales_invoices"))({ division: "1/x" }, app.ctx), "invalid_input");
}
for (const name of ["list_sales_invoices", "list_accounts"]) {
  assert.equal(spec(name).audience, "api");
  assert.deepEqual(Object.keys(spec(name).params).sort(), ["division", "filter", "orderby", "select", "top"]);
}
for (const name of ["search_sales_invoices", "list_receivables", "list_transaction_lines"]) assert.ok(!spec(name).params.filter && !spec(name).params.select, name);

// Relaties voor de AI: contactgegevens ook niet via de velden, het filter of de volgorde, in geen enkele schrijfwijze
for (const field of ["Email", "email", "EMAIL", "Phone", "phoneExtension", "bankaccounts", "addressLine1", "postcode", "vatNumber", "chamberOfCommerce"]) {
  for (const args of [{ select: `ID,${field}` }, { filter: `startswith(${field},'a')` }, { orderby: `${field} desc` }]) {
    const m = exact("results");
    await fails((await load("search_accounts"))(args, m.ctx), "invalid_input");
    assert.equal(m.requests.length, 0, JSON.stringify(args));
  }
}
// Zonder losse functie op crm/Accounts vragen de andere functies geen extra recht
assert.ok(!manifest.tools.some((t: any) => t.path.endsWith("/crm/Accounts")));

// Zoeken met vaste parameters
const requested = async (name: string, args: any) => {
  const m = exact("results");
  await (await load(name))(args, m.ctx);
  return m.requests.map((r) => r.query?.$filter).filter(Boolean);
};
assert.ok((await requested("search_sales_invoices", { account_code: "7", status: 50, start_date: "2026-11-01", end_date: "2026-12-01" })).includes(`InvoiceDate ge datetime'2026-11-01T00:00:00' and InvoiceDate lt datetime'2026-12-01T00:00:00' and Status eq 50 and InvoiceTo eq guid'${guid(2)}'`));
assert.ok((await requested("list_transaction_lines", { account_code: "7", journal_code: "70" })).includes(`JournalCode eq '70' and Account eq guid'${guid(2)}'`));
for (const [name, args] of [
  ["search_sales_invoices", {}], ["search_sales_invoices", { status: 50 }], ["search_sales_invoices", { your_ref: "1' or InvoiceToName eq 'x" }], ["search_sales_invoices", { invoice_number: "1 or 1 eq 1" }],
  ["list_transaction_lines", {}], ["list_transaction_lines", { gl_account_code: "1' or '1' eq '1" }], ["list_transaction_lines", { start_date: "2026-13-01" }],
  ["list_receivables", { due_before: "morgen" }], ["list_receivables", { max_items: 0 }],
] as [string, any][]) {
  const m = exact("results");
  await fails((await load(name))(args, m.ctx), "invalid_input");
  assert.equal(m.requests.length, 0, name);
}
{
  const many = { "read/financial/ReceivablesList": [receivable, { ...receivable, HID: "2", AccountCode: "8", InvoiceNumber: 701, DueDate: day("2026-10-01") }] };
  const run = async (args: any) => (await load("list_receivables"))(args, exact("results", many).ctx);
  assert.deepEqual((await run({})).items.map((i: any) => i.invoice_number), [701, 700]);
  assert.deepEqual((await run({ account_code: "7" })).items.map((i: any) => i.invoice_number), [700]);
  assert.deepEqual((await run({ due_before: "2026-12-01" })).items.map((i: any) => i.invoice_number), [701]);
  const cut = await run({ max_items: 1 });
  assert.deepEqual([cut.found, cut.returned, cut.complete, cut.incomplete_reason], [2, 1, false, "max_items_reached"]);
}

// Eén factuur: elk veld heeft een gevoeligheid, en alle namen en vrije tekst zijn gemarkeerd
{
  const get = await load("get_sales_invoice");
  const { privacy } = spec("get_sales_invoice");
  const r = await get({ invoice_number: 700, weeks_for_month: "2026-11" }, exact("results").ctx);
  const check = (value: any, path: string): void => {
    if (path in privacy.sensitivity) {
      if (privacy.sensitivity[path] === "none") assert.ok(!JSON.stringify(value ?? null).includes(P), path);
    } else if (Array.isArray(value)) value.forEach((v) => check(v, path));
    else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) check(v, path ? `${path}.${k}` : k);
    else assert.fail(`${path} is not in sensitivity`);
  };
  check(r, "");
  assert.deepEqual([r.invoice.customer, r.invoice.remarks], [{ id: guid(2), name: P }, P]);
  assert.deepEqual(privacy.lookup, ["invoice_number", "account_code", "account_id"]);
  await assert.rejects(get({ account_code: "7" }, exact("results", { "salesinvoice/SalesInvoices": [] }).ctx), (e: any) => e.code === "not_found" && e.message === "No sales invoices for customer 7");
}

// Een nieuwe factuur: de klant als code, en alleen als alle eerdere facturen zijn gelezen
{
  const sale = { account_code: "7", invoice_date: "2026-12-01", lines: [{ item_code: "ART", unit_price: 10 }] };
  const over = { "logistics/Items": [{ ID: guid(4), Code: "ART", Description: "Uren", IsSalesItem: true, SalesVatCode: "2" }], "vat/VATCodes": [{ ID: guid(9), Code: "2  ", Percentage: 0.21, Type: "E" }] };
  const r = await (await load("preview_sales_invoice"))(sale, exact("results", over).ctx);
  assert.deepEqual(r.preview.customer, { id: guid(2), code: "7" });
  assert.ok(!JSON.stringify(r).includes(P));
  for (const name of ["preview_sales_invoice", "create_sales_invoice_draft"]) {
    const m = exact("results", over);
    let page = 0;
    const request = m.ctx.request;
    m.ctx.request = async (q: any) => {
      if (q.path !== "/123/salesinvoice/SalesInvoices" || !String(q.query?.$filter).startsWith("InvoiceTo")) return request(q);
      page++;
      return { status: 200, headers: {}, data: { d: { results: Array.from({ length: 60 }, (_, i) => ({ ...invoice, InvoiceID: `${page}-${i}` })), __next: `https://start.exactonline.nl/api/v1/123/salesinvoice/SalesInvoices?$skiptoken=${page}` } } };
    };
    await fails((await load(name))({ ...sale, allow_possible_duplicate: true }, m.ctx), "conflict", /could not be read completely/);
    assert.ok(page > 1 && m.requests.every((q) => q.method === "GET"), name);
  }
}
// Klaarzetten: Exact krijgt de omschrijving, het antwoord noemt de opgeslagen tekst niet
{
  const newId = guid(8);
  const creditLines = [{ ID: guid(3), InvoiceID: guid(1), LineNumber: 1, Item: guid(4), ItemCode: "ART", Description: "Uren", Quantity: 1, NetPrice: 100, UnitPrice: 100, AmountFC: 100, VATAmountFC: 21, VATPercentage: 0.21, VATCode: "2" }];
  const run = async (name: string, args: any, stored: any, sign: number) => {
    const m = exact("results", { "salesinvoice/SalesInvoiceLines": creditLines, "logistics/Items": [{ ID: guid(4), Code: "ART", Description: "Uren", IsSalesItem: true, SalesVatCode: "2" }], "vat/VATCodes": [{ ID: guid(9), Code: "2  ", Percentage: 0.21, Type: "E" }] });
    const request = m.ctx.request;
    let body: any;
    m.ctx.request = async (q: any) => {
      if (q.method === "POST") { body = q.body; return { status: 201, headers: {}, data: { d: { InvoiceID: newId } } }; }
      if (String(q.query?.$filter).includes(newId)) {
        const rows = q.path.endsWith("SalesInvoices") ? [{ ...invoice, ...stored, InvoiceID: newId, Status: 20, AmountFC: 121 * sign }] : [{ ...creditLines[0], InvoiceID: newId, Quantity: sign, AmountFC: 100 * sign, VATAmountFC: 21 * sign }];
        return { status: 200, headers: {}, data: { d: { results: rows } } };
      }
      return request(q);
    };
    return { r: await (await load(name))(args, m.ctx), body };
  };
  const credit = { invoice_number: 700, credit_date: "2026-12-01", whole_invoice: true };
  for (const name of ["preview_sales_credit_note", "create_sales_credit_note_draft"]) {
    const { r, body } = await run(name, credit, { Type: 8021, InvoiceDate: day("2026-12-01") }, -1);
    assert.deepEqual([r.preview.customer, r.preview.description, r.preview.description_from_invoice], [{ id: guid(2) }, null, true]);
    assert.ok(!JSON.stringify(r).includes(P), name);
    if (name.startsWith("create")) assert.deepEqual([body.Description, r.verified, r.mismatches], [P, true, []]);
    const own = (await run(name, { ...credit, description: "Credit" }, { Type: 8021, InvoiceDate: day("2026-12-01") }, -1)).r.preview;
    assert.deepEqual([own.description, own.description_from_invoice], ["Credit", false]);
  }
  const { r, body } = await run("create_sales_invoice_draft", { account_code: "7", invoice_date: "2026-12-02", description: "Eigen tekst", allow_possible_duplicate: true, lines: [{ item_code: "ART", unit_price: 100 }] }, { InvoiceDate: day("2026-12-02") }, 1);
  assert.deepEqual([body.Description, r.verified, r.mismatches, r.preview.description], ["Eigen tekst", true, [], "Eigen tekst"]);
  assert.ok(!JSON.stringify(r).includes(P));
}
