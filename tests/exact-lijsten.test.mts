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
    "financialtransaction/TransactionLines": [line], "read/financial/ReceivablesList": [receivable], "read/financial/PayablesList": [{ ...receivable, AccountId: guid(2) }],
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
    ["search_payables", {}, "121.00"],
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
  assert.deepEqual(await find({ select: "Division", top: 1 }, exact(shape).ctx), { accounts: [{ ID: guid(2), Division: 123 }], complete: false });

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
// Openstaande leveranciersposten: de app houdt naam en omschrijving, de AI vraagt ze niet op
{
  const app = await (await load("list_payables"))({ max_items: 200 }, exact("results").ctx);
  assert.deepEqual([app.items[0].account_name, app.items[0].description, app.accounts[0].account_name], [P, P, P]);
  assert.deepEqual([spec("list_payables").audience, spec("search_payables").audience], ["api", undefined]);
  const m = exact("results");
  const own = await (await load("search_payables"))({ max_items: 200 }, m.ctx);
  assert.ok(!m.requests[0]!.query.$select.split(",").some((f: string) => ["AccountName", "Description"].includes(f)));
  const strip = ({ account_name: _n, description: _d, ...rest }: any) => rest;
  assert.deepEqual([own.items, own.accounts, own.totals], [app.items.map(strip), app.accounts.map(strip), app.totals]);
}
// search_accounts: elk veld heeft een gevoeligheid; naam, plaats en zoekcode zijn gemarkeerd
{
  const { privacy, params } = spec("search_accounts");
  assert.deepEqual([params.filter.required, privacy.lookup, privacy.records, privacy.subject, privacy.maxRecords], [true, ["filter"], "accounts", "ID", 50]);
  assert.deepEqual(Object.keys(privacy.sensitivity).filter((k) => privacy.sensitivity[k] !== "none"), ["Name", "City", "SearchCode"]);
  const find = await load("search_accounts");
  const all = await find({ filter: "Status eq 'C'", select: Object.keys(privacy.sensitivity).join(",") }, exact("results").ctx);
  assert.deepEqual(Object.keys(all.accounts[0]), Object.keys(privacy.sensitivity));
  const m = exact("results", { "crm/Accounts": Array.from({ length: 60 }, (_, i) => ({ ID: `${i}` })) });
  // Een zoekwoord mag lijken op een veldnaam; het veld zelf niet
  for (const filter of ["substringof('smartphone',tolower(Name))", "Name eq 'O''Phone' and Status eq 'C'"]) assert.equal((await find({ filter }, exact("results").ctx)).accounts.length, 1);
  for (const filter of ["Phone eq '1'", "Name eq 'a' or startswith(Email,'a')", "Name eq 'a''' or Email eq 'b'", "Name eq 'a' or Email eq 'b"]) await fails(find({ filter }, exact("results").ctx), "invalid_input", /not on email/);
  const many = await find({ filter: "Status eq 'C'", top: 60 }, m.ctx);
  assert.deepEqual([m.requests[0]!.query.$top, many.accounts.length, many.complete], [50, 50, false]);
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
  assert.deepEqual([r.invoice.customer, r.invoice.remarks], [{ id: guid(2), code: "7", name: P }, P]);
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

// Een creditnota: eerdere creditnota's tellen mee in aantal en bedrag, ook directe (8024), en alleen met de hele lijst
{
  const item = (n: number, code: string, price: number, over: any = {}) => ({ ID: `l${n}`, InvoiceID: guid(1), LineNumber: n, Item: guid(4), ItemCode: code, Description: "Uren", Quantity: 1, NetPrice: price, UnitPrice: price, AmountFC: price, VATAmountFC: 0, VATPercentage: 0, VATCode: "0", ...over });
  const setup = (lines: any[], earlier: { type?: number; lines: any[]; currency?: string; remarks?: string }[] = [], next?: string) => {
    const net = lines.reduce((t, l) => t + l.AmountFC, 0);
    const heads = [{ ...invoice, AmountFC: net, AmountFCExclVat: net, VATAmountFC: 0 }, ...earlier.map((e, i) => ({ ...invoice, InvoiceID: guid(5 + i), InvoiceNumber: 800 + i, Type: e.type ?? 8021, Currency: e.currency ?? "EUR", ...(e.remarks ? { Remarks: e.remarks } : {}), AmountFC: 0 }))];
    const m = exact("results");
    const request = m.ctx.request;
    let posts = 0;
    m.ctx.request = async (q: any) => {
      if (q.method === "POST") posts++;
      const f = String(q.query?.$filter);
      const answer = (results: any[], more?: string) => ({ status: 200, headers: {}, data: { d: { results, ...(more ? { __next: more } : {}) } } });
      if (q.path.endsWith("/SalesInvoices")) {
        if (f.startsWith("InvoiceNumber")) return answer([heads[0]]);
        if (f.startsWith("InvoiceTo")) {
          // Zoals Exact: alleen de gevraagde soorten, zonder volgorde
          return answer(heads.filter((h) => f.includes(`Type eq ${h.Type}`)), next);
        }
        return answer(heads.filter((h) => f.includes(h.InvoiceID)));
      }
      if (q.path.endsWith("/SalesInvoiceLines")) return answer(f.includes(guid(1)) ? lines : earlier.find((_, i) => f.includes(guid(5 + i)))!.lines);
      return request(q);
    };
    return { ctx: m.ctx, posts: () => posts };
  };
  const preview = await load("preview_sales_credit_note"), create = await load("create_sales_credit_note_draft");
  const ask = { invoice_number: 700, credit_date: "2026-12-01" };
  const refused = async (args: any, s: () => ReturnType<typeof setup>, code: string, re: RegExp) => {
    for (const tool of [preview, create]) { const m = s(); await fails(tool({ ...ask, allow_possible_duplicate: true, ...args }, m.ctx), code, re); assert.equal(m.posts(), 0); }
  };
  const back = (price: number, over: any = {}) => item(1, "ART", price, { Quantity: -1, AmountFC: -price, ...over });
  const one = [item(1, "ART", 100)], two = [item(1, "ART", 100), item(2, "ART", 10)];

  assert.equal((await preview({ ...ask, whole_invoice: true }, setup(one).ctx)).preview.total_incl_vat, "-100.00");
  // Een directe creditnota telt mee, ook met een positief aantal en een negatieve prijs
  await refused({ whole_invoice: true }, () => setup(one, [{ type: 8024, lines: [back(100)] }]), "invalid_input", /already been credited in full/);
  await refused({ whole_invoice: true }, () => setup(one, [{ type: 8024, lines: [back(100, { Quantity: 1, UnitPrice: -100 })] }]), "invalid_input", /already been credited in full/);
  // Hetzelfde artikel met twee prijzen: na de regel van 100 is alleen die van 10 nog over
  await refused({ lines: [{ line_number: 1 }] }, () => setup(two, [{ lines: [back(100)] }]), "invalid_input", /higher amount than invoice 700 has for this item/);
  assert.equal((await preview({ ...ask, lines: [{ line_number: 2 }] }, setup(two, [{ lines: [back(100)] }]).ctx)).preview.total_incl_vat, "-10.00");
  // Een creditregel zonder artikel, en een korting op de factuur, tellen mee in het totaal
  await refused({ whole_invoice: true }, () => setup(one, [{ lines: [back(40, { Item: null, ItemCode: null })] }]), "invalid_input", /higher amount than the total/);
  await refused({ whole_invoice: true }, () => setup([...one, item(2, "", -10, { Item: null })]), "invalid_input", /higher amount than the total/);
  // Afronden op de cent bij delen van een regel mag: 3 x 1.665 = 5.00 (afgerond), in drie keer 1.67
  const parts = [item(1, "ART", 1.665, { Quantity: 3, AmountFC: 5 })], part = { lines: [back(1.665, { AmountFC: -1.67 })] };
  assert.equal((await preview({ ...ask, lines: [{ line_number: 1, quantity: 1 }] }, setup(parts, [part, part]).ctx)).preview.total_incl_vat, "-1.67");
  await refused({ whole_invoice: true }, () => setup(one, [{ lines: [back(10)], currency: "USD" }]), "conflict", /another currency/);
  await refused({ whole_invoice: true }, () => setup(one, [{ lines: [back(10, { AmountFC: null })] }]), "source_error", /without an amount/);
  // Een vaste klantreferentie: een creditnota die zelf een andere factuur noemt, telt hier niet mee
  assert.equal((await preview({ ...ask, whole_invoice: true }, setup(one, [{ lines: [back(100)], remarks: "Credit bij factuur 650" }]).ctx)).preview.total_incl_vat, "-100.00");
  await refused({ whole_invoice: true }, () => setup(one, [{ lines: [back(100)], remarks: "Credit bij factuur 700" }]), "invalid_input", /already been credited in full/);
  // Een tekstregel zonder aantal en bedrag houdt niets tegen
  assert.equal((await preview({ ...ask, whole_invoice: true }, setup(two, [{ lines: [back(10, { Item: null, Quantity: null, AmountFC: null })] }]).ctx)).preview.total_incl_vat, "-110.00");
  // Zonder de hele lijst geen creditnota
  await refused({ whole_invoice: true }, () => setup(one, [{ lines: [back(1)] }], "https://start.exactonline.nl/api/v1/123/salesinvoice/SalesInvoices?$skiptoken=1"), "conflict", /could not be read completely/);
}

// Een opmerking: is de tekst net gewijzigd, dan wordt er niets geschreven; daarna moet ook de oude tekst er nog staan
{
  const note = await load("add_document_note");
  const run = async (bodies: (string | null)[]) => {
    const writes: string[] = [];
    let reads = 0;
    const ctx = { ...exact("results").ctx, request: async (q: any) => {
      if (q.method === "PUT") { writes.push(q.body.Body); return { data: {} }; }
      if (q.path.endsWith("/Divisions")) return { data: { d: [] } };
      const body = reads < bodies.length ? bodies[reads] : writes[0]!;
      reads++;
      return { data: { d: { results: [{ ID: guid(7), HID: 55, Type: 20, Body: body }] } } };
    } };
    return { writes, result: note({ document_number: 55, note: "Project X" }, ctx) };
  };
  const changed = await run(["Eerste", "Eerste<br>van een ander"]);
  await fails(changed.result, "conflict", /changed by someone else/);
  assert.equal(changed.writes.length, 0);
  const long = "Lange tekst ".repeat(100);
  const ok = await run([long, long]);
  assert.equal((await ok.result).verified, true);
  assert.ok(ok.writes[0]!.startsWith(long.trim()));
  const lost = await run(["Eerste", "Eerste", "[2026-12-14 Tailr] Project X"]);
  assert.equal((await lost.result).verified, false);
}
