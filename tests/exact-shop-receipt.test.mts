// shop_receipt_status, shop_receipt_book and shop_receipt_match against an imitation of Exact that keeps its own books:
// a POST creates the entry and its open items, and an XML upload closes them. All values are made up.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fails, makeCtx } from "./mock.mts";
import { decimal, toCents } from "../connectors/exact-online/tools/lib/shop_receipt.ts";
import status from "../connectors/exact-online/tools/shop_receipt_status.ts";
import book from "../connectors/exact-online/tools/shop_receipt_book.ts";
import match from "../connectors/exact-online/tools/shop_receipt_match.ts";

const manifest = JSON.parse(readFileSync(new URL("../connectors/exact-online/connector.json", import.meta.url), "utf8"));
const id = (n: number) => `abcdef00-0000-4000-8000-${String(n).padStart(12, "0")}`;
const when = (iso: string) => `/Date(${Date.parse(iso + "T00:00:00Z")})/`;
const ACCOUNTS: Record<string, any> = {
  "1790": { ID: id(901), Code: "1790", Type: 32, IsBlocked: false, VATCode: null },
  "1300": { ID: id(902), Code: "1300", Type: 20, IsBlocked: false, VATCode: null },
  "9500": { ID: id(903), Code: "9500", Type: 90, IsBlocked: false, VATCode: "0  " },
};
const SETTLEMENT = "stl_Test123";
const input = (lines: any[], change: any = {}) => ({
  division: "123", settlement_id: SETTLEMENT, settled_on: "2026-03-10",
  total_cents: lines.reduce((n, l) => n + l.received_cents, 0), lines,
  clearing_account: "1790", receivable_account: "1300", difference_account: "9500",
  payment_journal: "5", sales_journal: "70", general_journal: "90", ...change,
});
const line = (n: number, received: number, open = received, account = String(n)) =>
  ({ reference: String(1000 + n), invoice_number: 2600 + n, account_code: account, received_cents: received, open_cents: open });

/** An administration with the invoices and the payout of `a`. */
function exact(a: any, now = "2026-03-11") {
  const books = {
    tx: [] as any[], open: [] as any[], journal: { ID: id(990), Code: "90", Type: 90, IsBlocked: false, AllowVAT: true } as any,
    gl: structuredClone(ACCOUNTS), posts: [] as any[], uploads: [] as any[],
    postError: null as any, postLost: false, afterPost: null as null | ((lines: any[]) => void),
    /** What an upload does: "match" (default), "ignore" (says it worked, changes nothing) or an error to throw */
    upload: "match" as "match" | "ignore" | "text" | Error, listStep: null as any,
  };
  const customer = (code: string) => id(100 + Number(code));
  const add = (row: any) => { books.tx.push({ LineNumber: 1, Currency: "EUR", Status: 20, Account: null, AccountCode: null, InvoiceNumber: null, YourRef: null, Description: null, ...row, ID: id(10000 + books.tx.length) }); return books.tx.at(-1); };
  const openItem = (row: any) => books.open.push({ HID: String(1 + books.open.length), CurrencyCode: "EUR", InvoiceNumber: null, ...row });
  a.lines.forEach((l: any, i: number) => {
    // Exact pads: the code of a customer in front, the code of a journal behind
    add({ EntryID: id(200 + i).toUpperCase(), EntryNumber: l.invoice_number, Date: when("2026-02-20"), FinancialYear: 2026, FinancialPeriod: 2, JournalCode: "70  ", GLAccountCode: "1300", AmountDC: l.open_cents / 100, Account: customer(l.account_code), AccountCode: l.account_code.padStart(18), InvoiceNumber: l.invoice_number, YourRef: l.reference, Description: "Private name" });
    openItem({ AccountCode: l.account_code.padStart(18), Amount: l.open_cents / 100, EntryNumber: l.invoice_number, InvoiceNumber: l.invoice_number, JournalCode: "70" });
  });
  const payout = { EntryID: id(300), EntryNumber: 26050, Date: when(a.settled_on), FinancialYear: 2026, FinancialPeriod: 3, JournalCode: "5", GLAccountCode: "1790" };
  add({ ...payout, AmountDC: (a.total_cents - 100) / 100 });
  add({ ...payout, LineNumber: 3, AmountDC: -a.total_cents / 100 });

  /** The OData filters of these functions, applied like Exact does. */
  const holds = (row: any, filter: string): boolean => {
    const parts = filter.replace(/^\((.*?)\)(.*)$/, (_, or, rest) => { alternatives = or.split(" or "); return rest.replace(/^ and /, ""); });
    const one = (c: string) => {
      const m = /^(\w+) (eq|ge|lt) (?:'(.*)'|guid'(.*)'|datetime'(.*)T00:00:00'|(\d+))$/.exec(c.trim());
      if (!m) throw new Error("unexpected filter " + c);
      const have = row[m[1]!];
      if (m[5]) { const t = Number(/-?\d+/.exec(have)![0]), w = Date.parse(m[5] + "T00:00:00Z"); return m[2] === "ge" ? t >= w : t < w; }
      if (m[6]) return have === Number(m[6]);
      return typeof have === "string" && have.trim().toLowerCase() === (m[3] ?? m[4])!.toLowerCase();
    };
    return (!alternatives.length || alternatives.some(one)) && (!parts || parts.split(" and ").every(one));
  };
  let alternatives: string[] = [];
  const list = (rows: () => any[]) => (req: any) => {
    alternatives = [];
    const fields = String(req.query.$select).split(",");
    const found = rows().filter((r) => { alternatives = []; return !req.query.$filter || holds(r, req.query.$filter); });
    // Pages of 60, like Exact
    const from = Number(req.query.$skiptoken ?? 0);
    return { d: { results: structuredClone(found.slice(from, from + 60)).map((r) => Object.fromEntries(fields.map((f) => [f, r[f] ?? null]))),
      ...(found.length > from + 60 ? { __next: `https://start.exactonline.nl/api/v1${req.path}?$skiptoken=${from + 60}` } : {}) } };
  };
  const create = (req: any) => {
    books.posts.push(req.body);
    if (books.postError) throw books.postError;
    const entry = { EntryID: id(400 + books.posts.length), EntryNumber: 26900 + books.posts.length, FinancialYear: req.body.FinancialYear, FinancialPeriod: req.body.FinancialPeriod, JournalCode: "90" };
    const made = req.body.GeneralJournalEntryLines.map((l: any, i: number) => {
      const account = Object.values(books.gl).find((g: any) => g.ID === l.GLAccount) as any;
      const own = books.tx.find((t) => l.Account && t.Account === l.Account);
      if (own) openItem({ AccountCode: own.AccountCode, Amount: l.AmountFC, EntryNumber: entry.EntryNumber, JournalCode: "90" });
      return add({ ...entry, LineNumber: i + 1, Date: when(l.Date.slice(0, 10)), GLAccountCode: account.Code, AmountDC: l.AmountFC, Account: l.Account ?? null, AccountCode: own?.AccountCode ?? null, Description: l.Description });
    });
    books.afterPost?.(made);
    if (books.postLost) throw Object.assign(new Error("timeout"), { code: "timeout" });
    return { d: { EntryID: entry.EntryID.toUpperCase(), EntryNumber: null } };
  };
  const upload = (args: any) => {
    books.uploads.push(args);
    const tool = manifest.tools.find((t: any) => t.name === "shop_receipt_match_set");
    for (const [name, v] of Object.entries(args)) assert.ok(tool.params[name] && typeof v === "string", name);
    for (const [name, p] of Object.entries<any>(tool.params)) assert.ok(!p.required || (args as any)[name], name);
    if (books.upload instanceof Error) throw books.upload;
    if (books.upload === "match") for (const side of ["invoice", "receipt"]) {
      const i = books.open.findIndex((o) => o.EntryNumber === Number(args[side + "_entry"]) && o.JournalCode === args[side + "_journal"] && o.AccountCode.trim() === args.account_code && o.Amount.toFixed(2) === args[side + "_amount"]);
      assert.ok(i >= 0, "an open item for the " + side);
      books.open.splice(i, 1);
    }
    return { "?xml": "", eExact: { Messages: { Message: books.upload === "text" ? [{ Description: "First" }, { Description: "Second  text" }] : { Topic: "", Date: "2026-03-11", Description: "Aangemaakt" } } } };
  };
  const { ctx, requests } = makeCtx({ now, vars: { DIVISION: "123", EXACT_HOST: "start.exactonline.nl" },
    routes: {
      "GET /123/financialtransaction/TransactionLines": list(() => books.tx),
      "GET /123/read/financial/ReceivablesList": (req: any) => books.listStep ? books.listStep(req) : list(() => books.open)(req),
      "GET /123/financial/Journals": list(() => [books.journal]),
      "GET /123/financial/GLAccounts": list(() => Object.values(books.gl)),
      "POST /123/generaljournalentry/GeneralJournalEntries": create,
    },
    calls: { shop_receipt_match_set: upload } });
  return { ctx, requests, books, add, openItem };
}
const state = async (a: any, e: any) => { const s = await status(a, e.ctx); return [s.state, ...s.reasons]; };
const unwritten = (e: any) => assert.deepEqual([e.books.posts.length, e.books.uploads.length], [0, 0]);

// --- amounts
assert.deepEqual([toCents(100.01), toCents("-0.05"), toCents(0), toCents(-0), toCents(1.005), toCents(null), toCents(""), toCents("1,00")], [10001, -5, 0, 0, null, null, null, null]);
assert.deepEqual([decimal(10001), decimal(-10001), decimal(-5), decimal(100000)], ["100.01", "-100.01", "-0.05", "1000.00"]);

// --- the whole route: exact, one cent too little, two cents too much, and differences that cancel out
for (const [lines, difference] of [
  [[line(1, 10001)], null],
  [[line(1, 10000, 10001), line(2, 5000)], 0.01],
  [[line(1, 10003, 10001)], -0.02],
  [[line(1, 10000, 10001), line(2, 5001, 5000)], null],
] as const) {
  const a = input(lines as any);
  const e = exact(a);
  const first = await status(a, e.ctx);
  assert.deepEqual(first, { division: "123", settlement_id: SETTLEMENT, state: "ready", entry: null, clearing: { found: true, amount_cents: a.total_cents },
    lines: lines.map((l) => ({ reference: l.reference, invoice_number: l.invoice_number, open_cents: l.open_cents, matched: false })), reasons: [] });
  const made = await book(a, e.ctx);
  assert.deepEqual(made, { verified: true, entry_id: id(401), entry_number: 26901, entry_date: "2026-03-10", financial_year: 2026, financial_period: 3 });
  assert.equal(e.books.posts.length, 1);
  const body = e.books.posts[0];
  assert.deepEqual([body.JournalCode, body.Currency, body.FinancialYear, body.FinancialPeriod], ["90", "EUR", 2026, 3]);
  assert.equal(body.GeneralJournalEntryLines.reduce((n: number, l: any) => n + Math.round(l.AmountFC * 100), 0), 0);
  assert.deepEqual(body.GeneralJournalEntryLines[0], { GLAccount: id(901), AmountFC: a.total_cents / 100, Date: "2026-03-10T00:00:00", Description: `Uitbetaling ${SETTLEMENT}` });
  assert.deepEqual(body.GeneralJournalEntryLines[1], { GLAccount: id(902), AmountFC: -100.01, Date: "2026-03-10T00:00:00", Description: `Bestelling 1001, ${SETTLEMENT}`, Account: id(101) });
  assert.deepEqual(body.GeneralJournalEntryLines.filter((l: any) => l.GLAccount === id(903)).map((l: any) => l.AmountFC), difference === null ? [] : [difference]);
  assert.ok(body.GeneralJournalEntryLines.every((l: any) => l.Description.includes(SETTLEMENT) && l.Description.length <= 60 && !l.Description.includes("Private")));

  const booked = await status(a, e.ctx);
  assert.deepEqual([booked.state, booked.reasons, booked.entry], ["booked", [], { entry_id: made.entry_id, entry_number: 26901, date: "2026-03-10", status: 20 }]);
  // Already booked: never a second entry
  await fails(book(a, e.ctx), "conflict", /state is booked, not ready/);
  assert.equal(e.books.posts.length, 1);

  const result = await match({ ...a, entry_id: made.entry_id }, e.ctx);
  assert.deepEqual(result, { verified: true, lines: lines.map((l) => ({ reference: l.reference, invoice_number: l.invoice_number, matched: true })), messages: ["Aangemaakt"] });
  assert.equal(e.books.uploads.length, lines.length);
  assert.deepEqual(e.books.uploads[0], { division: "123", gl_account: "1300", account_code: "1", invoice_year: "2026", invoice_period: "2", invoice_journal: "70", invoice_entry: "2601",
    invoice_amount: "100.01", receipt_year: "2026", receipt_period: "3", receipt_journal: "90", receipt_entry: "26901", receipt_amount: "-100.01" });
  assert.deepEqual(await state(a, e), ["done"]);
  // Already matched: verified, without another request
  assert.deepEqual([(await match({ ...a, entry_id: made.entry_id }, e.ctx)).verified, e.books.uploads.length], [true, lines.length]);
  await fails(book(a, e.ctx), "conflict", /state is done/);
}

// --- nothing is written in any state other than ready
const one = () => input([line(1, 10001)]);
const two = () => input([line(1, 10000), line(2, 5000)]);
type Case = [string, () => any, (e: any, a: any) => void, string[]];
const cases: Case[] = [
  ["matched by hand", two, (e) => { e.books.open.length = 0; }, ["closed_elsewhere"]],
  ["one of two matched by hand", two, (e) => { e.books.open.shift(); }, ["mismatch", "invoice_closed"]],
  ["partly paid", one, (e) => { e.books.open[0].Amount = 50; }, ["mismatch", "invoice_partly_paid", "open_amount_differs"]],
  ["partly paid, and the app knows", one, (e, a) => { e.books.open[0].Amount = 50; a.lines[0].open_cents = 5000; a.lines[0].received_cents = a.total_cents = 5000; e.books.tx.at(-1).AmountDC = -50; }, ["mismatch", "invoice_partly_paid"]],
  ["another customer", one, (_e, a) => { a.lines[0].account_code = "9"; }, ["mismatch", "account_differs"]],
  ["another order", one, (_e, a) => { a.lines[0].reference = "777"; }, ["mismatch", "reference_differs"]],
  ["no order in Exact", one, (e) => { e.books.tx[0].YourRef = null; }, ["mismatch", "reference_differs"]],
  ["unknown invoice", one, (_e, a) => { a.lines[0].invoice_number = 9999; }, ["mismatch", "invoice_not_found"]],
  ["foreign currency", one, (e) => { e.books.tx[0].Currency = "USD"; }, ["mismatch", "currency"]],
  ["clearing has another amount", one, (e) => { e.books.tx.at(-1).AmountDC = -99; }, ["mismatch", "clearing_amount_differs"]],
  ["no payout on this day", one, (e) => { e.books.tx.at(-1).Date = when("2026-03-11"); }, ["mismatch", "clearing_not_found"]],
  ["two payouts of this amount", one, (e) => { e.add({ ...e.books.tx.at(-1) }); }, ["mismatch", "clearing_ambiguous"]],
  ["the sum is wrong", one, (_e, a) => { a.lines[0].received_cents = 10000; }, ["mismatch", "total_differs"]],
  ["three cents of difference", () => input([line(1, 9998, 10001)]), () => {}, ["mismatch", "difference_too_large"]],
  ["two invoices of one customer", () => input([line(1, 10000), line(2, 5000, 5000, "1")]), () => {}, ["mismatch", "account_twice"]],
  ["the same invoice twice", () => input([line(1, 10000), line(1, 10000)]), (e) => { e.books.tx.splice(1, 1); e.books.open.splice(1, 1); }, ["mismatch", "account_twice", "invoice_twice"]],
  ["booked by hand, not matched", one, (e) => { e.add({ EntryID: id(500), EntryNumber: 26950, Date: when("2026-03-20"), JournalCode: "90", GLAccountCode: "1790", AmountDC: 100.01, Description: "Klarna" }); }, ["mismatch", "clearing_already_offset"]],
  ["another payout of the same amount was booked", one, (e) => { e.add({ EntryID: id(500), EntryNumber: 26950, Date: when("2026-03-20"), JournalCode: "90", GLAccountCode: "1790", AmountDC: 100.01, Description: "Uitbetaling stl_Test1234" }); }, ["ready"]],
  ["two lines with this invoice number", one, (e) => { e.add({ ...e.books.tx[0], AmountDC: 5 }); }, ["mismatch", "invoice_ambiguous"]],
  ["an invoice in two terms", one, (e) => { e.books.open[0].Amount = 50; e.openItem({ ...e.books.open[0], HID: "2", Amount: 50.01 }); }, ["mismatch", "invoice_split"]],
  ["the open item is of another customer", one, (e) => { e.books.open[0].AccountCode = "9"; }, ["mismatch", "open_item_differs"]],
  ["the customer has an open credit", one, (e) => { e.openItem({ AccountCode: "1", Amount: -100.01, EntryNumber: 26950, JournalCode: "90" }); }, ["mismatch", "account_has_open_credit"]],
];
for (const [name, make, change, expected] of cases) {
  const a = make();
  const e = exact(a);
  change(e, a);
  assert.deepEqual(await state(a, e), expected, name);
  if (expected[0] !== "ready") await fails(book(a, e.ctx), "conflict", new RegExp(`Nothing was booked: the state is ${expected[0]}.*${expected[1] ?? ""}`));
  await fails(match({ ...a, entry_id: id(401) }, e.ctx), "conflict", /Nothing was matched/);
  unwritten(e);
}
// The amount that is there is shown; no guess when there are more
{
  const e = exact(one());
  e.books.tx.at(-1).AmountDC = -99;
  assert.deepEqual((await status(one(), e.ctx)).clearing, { found: false, amount_cents: 9900 });
  e.add({ ...e.books.tx.at(-1), AmountDC: -1 });
  assert.deepEqual((await status(one(), e.ctx)).clearing, { found: false, amount_cents: null });
}

// --- input that is not in the agreed form
for (const [change, label] of [[{ division: "999" }, "division"], [{ settlement_id: "x' or 1 eq 1" }, "settlement_id"], [{ settled_on: "2026-02-30" }, "settled_on"], [{ total_cents: 0 }, "total_cents"],
  [{ lines: [] }, "lines"], [{ clearing_account: "1' or" }, "clearing_account"], [{ clearing_account: "1300" }, "accounts"], [{ general_journal: "70" }, "journals"],
  [{ lines: [{ ...line(1, 10001), invoice_number: "2601" }] }, "lines\\[1\\].invoice_number"], [{ lines: [{ ...line(1, 10001), account_code: " 1" }] }, "lines\\[1\\].account_code"]] as const) {
  const e = exact(one());
  for (const run of [status, book, match]) await fails(run({ ...one(), entry_id: id(1), ...change }, e.ctx), "conflict", new RegExp(`check: input\\.${label}\\)`));
  assert.equal(e.requests.length, 0);
}

// --- the journal and the accounts must be able to hold the entry
for (const [change, label] of [[(b: any) => { b.journal.Type = 20; }, "book.journal"], [(b: any) => { b.journal.IsBlocked = true; }, "book.journal"], [(b: any) => { b.gl["1300"].Type = 90; }, "book.account.type"],
  [(b: any) => { delete b.gl["1790"]; }, "book.account.1790"], [(b: any) => { b.gl["9500"].VATCode = "2  "; }, "book.account.vat"]] as const) {
  const a = input([line(1, 10000, 10001)]);
  const e = exact(a);
  change(e.books);
  await fails(book(a, e.ctx), "conflict", new RegExp(label.replace(/\./g, "\\.")));
  unwritten(e);
}

// --- an incomplete list is not a proof that an invoice is closed
{
  const e = exact(one());
  e.books.listStep = () => ({ d: { results: [], __next: "https://start.exactonline.nl/api/v1/123/other?$skiptoken=1" } });
  await fails(status(one(), e.ctx), "source_error");
  e.books.listStep = () => ({ d: { results: [{ HID: "1", AccountCode: "1", Amount: null }] } });
  await fails(book(one(), e.ctx), "conflict", /receivables\.Amount/);
  e.books.listStep = null;
  for (let i = 0; i < 3001; i++) e.openItem({ AccountCode: "9", Amount: 1, EntryNumber: 5000 + i, JournalCode: "70" });
  await fails(book(one(), e.ctx), "conflict", /receivables\.complete/);
  // Our invoice on a later page still counts as open
  e.books.open = [...e.books.open.slice(1, 131), e.books.open[0]];
  assert.deepEqual(await state(one(), e), ["ready"]);
  e.books.tx.at(-1).FinancialPeriod = null;
  await fails(book(one(), e.ctx), "conflict", /book\.period/);
  for (let i = 0; i < 2100; i++) e.add({ ...e.books.tx.at(-1), AmountDC: -1 });
  await fails(book(one(), e.ctx), "conflict", /clearing\.complete/);
  unwritten(e);
}

// --- a time-out on the POST: one attempt, the error passes, and the status shows what happened
for (const lost of [true, false]) {
  const e = exact(one());
  if (lost) e.books.postLost = true;
  else e.books.postError = Object.assign(new Error("timeout"), { code: "timeout" });
  await fails(book(one(), e.ctx), "timeout");
  assert.equal(e.books.posts.length, 1);
  assert.deepEqual(await state(one(), e), [lost ? "booked" : "ready"]);
  if (lost) {
    const s = await status(one(), e.ctx);
    assert.equal((await match({ ...one(), entry_id: s.entry!.entry_id }, e.ctx)).verified, true);
  }
}

// --- Exact books something else than was asked (such as a VAT line): an error, and no matching afterwards
{
  const e = exact(one());
  e.books.afterPost = (made) => { made[0].AmountDC = 99; };
  await fails(book(one(), e.ctx), "conflict", /Do not book again.*book\.after\.lines/);
  assert.deepEqual(await state(one(), e), ["mismatch", "entry_differs"]);
  await fails(book(one(), e.ctx), "conflict", /entry_differs/);
  await fails(match({ ...one(), entry_id: id(401) }, e.ctx), "conflict", /entry_differs/);
  assert.deepEqual([e.books.posts.length, e.books.uploads.length], [1, 0]);
}

// --- the credit line does not become an open item: refuse to match instead of guessing
{
  const e = exact(one());
  e.books.afterPost = () => { e.books.open.pop(); };
  const made = await book(one(), e.ctx);
  assert.deepEqual(await state(one(), e), ["mismatch", "receipt_not_open"]);
  await fails(match({ ...one(), entry_id: made.entry_id }, e.ctx), "conflict", /receipt_not_open/);
  assert.equal(e.books.uploads.length, 0);
}

// --- somebody changed the entry: another text on one line, or another date
{
  const e = exact(one());
  await book(one(), e.ctx);
  const own = e.books.tx.filter((t) => t.JournalCode === "90");
  own[0].Description = `Klarna (${SETTLEMENT})`;
  assert.deepEqual(await state(one(), e), ["booked"]);
  own[0].Description = `Uitbetaling ${SETTLEMENT}`;
  for (const l of own) l.Date = when("2026-03-01");
  assert.deepEqual(await state(one(), e), ["mismatch", "entry_differs"]);
  await fails(book(one(), e.ctx), "conflict", /entry_differs/);
  // Two entries for one payout
  for (const l of own) l.Date = when("2026-03-10");
  for (const l of own) e.add({ ...l, EntryID: id(450), EntryNumber: 26990 });
  assert.ok((await state(one(), e)).includes("entry_ambiguous"));
}

// --- matching: the text of Exact is no proof, an error stops, and a later attempt only does what is still open
{
  const a = two();
  const e = exact(a);
  const made = await book(a, e.ctx);
  const again = { ...a, entry_id: made.entry_id };
  await fails(match({ ...a, entry_id: id(999) }, e.ctx), "conflict", /input\.entry_id/);
  assert.equal(e.books.uploads.length, 0);

  e.books.upload = "ignore";
  assert.deepEqual(await match(again, e.ctx), { verified: false, lines: [{ reference: "1001", invoice_number: 2601, matched: false }, { reference: "1002", invoice_number: 2602, matched: false }], messages: ["Aangemaakt"] });
  e.books.upload = "text";
  assert.deepEqual((await match(again, e.ctx)).messages, ["First", "Second text"]);

  e.books.upload = Object.assign(new Error("Exact Online returned status 500"), { code: "source_error" });
  e.books.uploads.length = 0;
  await fails(match(again, e.ctx), "source_error");
  assert.equal(e.books.uploads.length, 1);
  assert.deepEqual(await state(a, e), ["booked"]);

  // The first one is matched by now
  e.books.open = e.books.open.filter((o) => o.AccountCode.trim() !== "1");
  assert.deepEqual((await status(a, e.ctx)).lines.map((l) => [l.open_cents, l.matched]), [[0, true], [5000, false]]);
  e.books.upload = "match";
  e.books.uploads.length = 0;
  assert.equal((await match(again, e.ctx)).verified, true);
  assert.deepEqual(e.books.uploads.map((u) => u.account_code), ["2"]);
  assert.equal(e.books.posts.length, 1);

  // The invoice was closed with something else, and our receipt is still open
  e.openItem({ AccountCode: "1", Amount: -100, EntryNumber: made.entry_number, JournalCode: "90" });
  assert.deepEqual(await state(a, e), ["mismatch", "receipt_still_open"]);
}

// --- fifty invoices stay within the limits of the manifest
{
  const a = input(Array.from({ length: 50 }, (_, i) => line(i + 1, 1000 + i)));
  const e = exact(a);
  const made = await book(a, e.ctx);
  e.requests.length = 0;
  assert.equal((await match({ ...a, entry_id: made.entry_id }, e.ctx)).verified, true);
  assert.ok(e.requests.length + e.books.uploads.length <= 100);
}

// --- the manifest: only for an app, the writes only where they belong, and the upload only for one topic
const byName = (name: string) => [...manifest.tools, ...manifest.scripts].find((t: any) => t.name === name);
for (const [name, level] of [["shop_receipt_status", "read"], ["shop_receipt_book", "write"], ["shop_receipt_match", "write"], ["shop_receipt_match_set", "write"]] as const) {
  assert.deepEqual([byName(name).audience, byName(name).level], ["api", level], name);
}
assert.deepEqual(manifest.scripts.filter((s: any) => s.uses?.includes("shop_receipt_match_set")).map((s: any) => s.name), ["shop_receipt_match"]);
assert.deepEqual(manifest.scripts.filter((s: any) => s.requests.some((r: any) => /GeneralJournalEntries/.test(r.path))).map((s: any) => s.name), ["shop_receipt_book"]);
const set = byName("shop_receipt_match_set");
assert.deepEqual([set.params.topic.enum, set.params.host.default], [["MatchSets"], "{{EXACT_HOST}}"]);
for (const name of Object.keys(set.params).filter((n) => set.params[n].in === "body")) assert.equal(set.soap.envelope.split(`{{${name}}}`).length, 2, name);
