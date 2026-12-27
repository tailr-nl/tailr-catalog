import { Decimal } from "@tailr/connector";
import { collect, dayNumber, divisionInfo, divisionOf, GUID, money, salesInvoiceUrl, type Row } from "./exact";
import { dec, rejectUnknown, round2 } from "./plan";
import { findAccount, headerOut, INVOICE_FIELDS, INVOICE_LINE_FIELDS, lineOut, readInvoice } from "./sales";
import { lower, sameGuid } from "./shop";

/**
 * Eén klaargezette verkoopfactuur of creditnota definitief verwerken in Exact, zonder haar te mailen of te
 * versturen. Gedeeld door process_sales_invoice en process_sales_credit_note.
 *
 * - Leest eerst het concept en weigert als het geen open document van de juiste soort met regels is, of als het
 *   klant, factuurdatum, regels of totaal incl. btw niet kloppen met wat de gebruiker heeft gezien en
 *   bevestigt (de expected_-velden staan op de bevestigingskaart). Dan is er niets geschreven.
 * - Het concept is het laatste wat de functie leest vóór het verwerken. Exact kent geen voorwaarde bij
 *   het verwerken: een wijziging in het korte moment daartussen ziet de nacontrole (mismatches).
 * - Daarna één POST op PrintedSalesInvoices, met de factuurdatum van het concept (anders kiest Exact
 *   zelf een datum) en alle verzendopties uit.
 * - Een fout op die POST wordt niet opgevangen: Tailr Core meldt hem met de onzekere schrijfstap erbij
 *   en houdt dezelfde aanroep tegen.
 * - Is de POST gelukt, dan stopt de functie nooit meer met een fout. Een verschil of een mislukte
 *   nacontrole staat in het antwoord (processed, verified, mismatches), zodat niemand opnieuw boekt.
 */
export const ARG_KEYS = new Set(["invoice_id", "expected_account_code", "expected_invoice_date", "expected_lines", "expected_total_incl_vat"]);
const LINE_KEYS = new Set(["item_code", "description", "quantity", "amount_excl_vat"]);

export interface ExpectedLine { item_code?: string; description?: string; quantity: number; amount_excl_vat: number }
export interface ProcessArgs { invoice_id: string; expected_account_code: string; expected_invoice_date: string; expected_lines: ExpectedLine[]; expected_total_incl_vat: number }

/** Wat er per soort verschilt. `prepare` leest wat nodig is vóór het concept en geeft de extra controle op het concept terug. */
export interface Kind {
  type: number;
  noun: string;
  argKeys: Set<string>;
  /** Een reden om dit totaal te weigeren, of null. */
  badTotal: (total: Decimal) => string | null;
  prepare?: (ctx: any, id: string) => Promise<(draft: Draft) => void>;
  doneNote: string;
  extraNotes?: string[];
}
export type Draft = NonNullable<Awaited<ReturnType<typeof readInvoice>>>;

const flat = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();
const cents = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && dec(v).eq(round2(dec(v)));

/** De verschillen per regel, met alleen de naam van het veld: de echte waarde hoort de gebruiker in het concept te zien. */
function lineDifferences(expected: ExpectedLine[], lines: Row[]): string[] {
  if (lines.length !== expected.length) return ["the number of lines"];
  return expected.flatMap((e, i) => {
    const l = lineOut(lines[i]!);
    // Een leeg aantal of bedrag (een tekstregel) is hetzelfde als 0; expected_lines kent alleen getallen
    return Object.entries({
      item_code: flat(l.item_code) === flat(e.item_code),
      description: flat(l.description) === flat(e.description),
      quantity: dec(l.quantity ?? 0).eq(dec(e.quantity)),
      amount_excl_vat: (l.amount_excl_vat ?? "0.00") === money(dec(e.amount_excl_vat)),
    }).filter(([, ok]) => !ok).map(([name]) => `line ${i + 1} ${name}`);
  });
}

export async function processDraft(args: ProcessArgs, ctx: any, kind: Kind) {
  const { noun } = kind;
  // --- invoer controleren
  if (!args || typeof args !== "object") ctx.fail("invalid_input", "arguments must be an object");
  rejectUnknown(ctx, args as unknown as Record<string, unknown>, kind.argKeys, "arguments", "get_sales_invoice");
  const invoiceId = String(args.invoice_id ?? "").trim().toLowerCase();
  if (!GUID.test(invoiceId)) ctx.fail("invalid_input", `invoice_id must be the id (GUID) of the draft ${noun}, as ${kind.type === 8021 ? "create_sales_credit_note_draft" : "create_sales_invoice_draft"} or get_sales_invoice returns it`);
  const total = args.expected_total_incl_vat;
  if (!cents(total)) ctx.fail("invalid_input", "expected_total_incl_vat must be a number with at most 2 decimals");
  const expectedTotal = money(dec(total));
  if (typeof args.expected_account_code !== "string" || !args.expected_account_code.trim()) ctx.fail("invalid_input", "expected_account_code must be the customer code the user has seen (invoice.customer.code in get_sales_invoice)");
  if (dayNumber(args.expected_invoice_date) === null) ctx.fail("invalid_input", "expected_invoice_date must be the invoice date the user has seen (YYYY-MM-DD)");
  const expectedLines = args.expected_lines;
  if (!Array.isArray(expectedLines) || expectedLines.length === 0 || expectedLines.length > 500) ctx.fail("invalid_input", "expected_lines must list every line of the draft, in order (1–500)");
  for (const [i, l] of expectedLines.entries()) {
    const at = `expected_lines[${i}]`;
    if (!l || typeof l !== "object") ctx.fail("invalid_input", `${at} must be an object`);
    rejectUnknown(ctx, l as unknown as Record<string, unknown>, LINE_KEYS, at, "get_sales_invoice");
    if (typeof l.quantity !== "number" || !Number.isFinite(l.quantity)) ctx.fail("invalid_input", `${at}.quantity must be a number`);
    if (!cents(l.amount_excl_vat)) ctx.fail("invalid_input", `${at}.amount_excl_vat must be a number with at most 2 decimals`);
  }

  const account = await findAccount(ctx, { account_code: args.expected_account_code });
  const division = await divisionInfo(ctx);
  const checkDraft = await kind.prepare?.(ctx, invoiceId);

  // --- het concept lezen en controleren; tot de POST wordt er niets geschreven
  const draft = await readInvoice(ctx, invoiceId);
  if (!draft || !sameGuid(draft.header.InvoiceID, invoiceId)) ctx.fail("not_found", `No sales ${noun} with that invoice_id in this administration; nothing was processed`);
  const before = headerOut(draft!.header);
  if (before.type !== kind.type) ctx.fail("conflict", `type: this is not a regular sales ${noun} (type ${before.type}, expected ${kind.type}); nothing was processed`);
  if (before.status === 50) ctx.fail("conflict", `status: this ${noun} is already processed (status 50); nothing was done. Do not process it again`);
  if (before.status !== 20) ctx.fail("conflict", `status: this ${noun} is not open (status ${before.status}, expected 20); nothing was processed`);
  if (draft!.lines.length === 0) ctx.fail("conflict", `lines: this ${noun} has no lines; nothing was processed`);
  // Het echte totaal staat niet in de melding: dan zou de AI het kunnen overnemen zonder de gebruiker.
  if (before.total_incl_vat === null || !new Decimal(String(draft!.header.AmountFC)).eq(expectedTotal)) ctx.fail("conflict", `total: the total incl. VAT in Exact is not ${expectedTotal}; nothing was processed. Show the draft to the user again with get_sales_invoice`);
  if (!before.invoice_date) ctx.fail("conflict", `invoice date: this ${noun} has no invoice date in Exact; nothing was processed`);
  const again = "nothing was processed. Show the draft to the user again with get_sales_invoice";
  if (!draft!.complete) ctx.fail("conflict", `lines: the lines of this ${noun} could not be read completely; nothing was processed. Process it in Exact`);
  const badTotal = kind.badTotal(dec(total));
  if (badTotal) ctx.fail("conflict", `total: ${badTotal}`);
  if (!sameGuid(draft!.header.InvoiceTo, account.ID)) ctx.fail("conflict", `customer: this ${noun} is not for customer ${account.Code}; ${again}`);
  if (before.invoice_date !== args.expected_invoice_date) ctx.fail("conflict", `invoice date: the draft does not have date ${args.expected_invoice_date}; ${again}`);
  const differences = lineDifferences(expectedLines, draft!.lines);
  if (differences.length) ctx.fail("conflict", `lines: the draft differs from expected_lines (${differences.slice(0, 5).join(", ")}); ${again}`);
  checkDraft?.(draft!);

  // --- verwerken
  const res = await ctx.request({
    method: "POST",
    path: `/${divisionOf(ctx)}/salesinvoice/PrintedSalesInvoices`,
    body: {
      InvoiceID: invoiceId,
      InvoiceDate: `${before.invoice_date}T00:00:00`,
      SendEmailToCustomer: false,
      SendInvoiceToCustomerPostbox: false,
      SendInvoiceViaPeppol: false,
      SendOutputBasedOnAccount: false,
    },
  });
  const printed: Row = res?.data?.d ?? {};
  const documentId = typeof printed.Document === "string" && GUID.test(printed.Document.toLowerCase()) ? String(lower(printed.Document)) : null;

  // --- teruglezen en vergelijken
  let after: ReturnType<typeof headerOut> | null = null;
  try {
    const r = await collect(ctx, "salesinvoice/SalesInvoices", INVOICE_FIELDS, `InvoiceID eq guid'${invoiceId}'`, { maxRows: 2, maxPages: 1 });
    if (r.items.length === 1 && sameGuid(r.items[0]!.InvoiceID, invoiceId)) after = headerOut(r.items[0]!);
  } catch {
    after = null;
  }
  let linesAfter: string[] | null = null;
  if (after) try {
    const r = await collect(ctx, "salesinvoice/SalesInvoiceLines", INVOICE_LINE_FIELDS, `InvoiceID eq guid'${invoiceId}'`, { maxRows: 500, maxPages: 10 });
    if (r.complete) linesAfter = lineDifferences(expectedLines, [...r.items].sort((a, b) => (a.LineNumber ?? 0) - (b.LineNumber ?? 0)));
  } catch {
    linesAfter = null;
  }

  const mismatches: string[] = [];
  if (printed.DocumentCreationError) mismatches.push(`Exact reported an error while creating the ${noun} document`);
  if (after) {
    if (after.status !== 50) mismatches.push(`status ${after.status}, expected 50 (processed)`);
    if (!Number.isSafeInteger(after.invoice_number) || after.invoice_number <= 0) mismatches.push(`invoice number ${after.invoice_number}, expected a positive whole number`);
    if (after.total_excl_vat !== before.total_excl_vat) mismatches.push(`total excl. VAT ${after.total_excl_vat}, expected ${before.total_excl_vat}`);
    if (after.vat_amount !== before.vat_amount) mismatches.push(`VAT ${after.vat_amount}, expected ${before.vat_amount}`);
    if (after.total_incl_vat !== before.total_incl_vat) mismatches.push(`total incl. VAT ${after.total_incl_vat}, expected ${before.total_incl_vat}`);
    if (after.invoice_date !== before.invoice_date) mismatches.push(`invoice date ${after.invoice_date}, expected ${before.invoice_date}`);
    if (!sameGuid(after.customer.id, account.ID)) mismatches.push(`customer: not ${account.Code}`);
    if (linesAfter === null) mismatches.push("the lines could not be read back");
    else mismatches.push(...linesAfter.map((d) => `lines: ${d} differs`));
  }
  // true: Exact zegt zelf verwerkt. null: Exact nam het verzoek aan, maar de uitkomst is niet bevestigd.
  const processed = after?.status === 50 ? true : null;
  const shown = after ?? before;

  return {
    division,
    processed,
    verified: after ? mismatches.length === 0 : null,
    mismatches,
    invoice_id: invoiceId,
    invoice_number: after?.invoice_number ?? null,
    invoice_date: shown.invoice_date,
    due_date: shown.due_date,
    status_label: after?.status_label ?? "unknown",
    customer: shown.customer,
    currency: shown.currency,
    total_excl_vat: shown.total_excl_vat,
    vat_amount: shown.vat_amount,
    total_incl_vat: shown.total_incl_vat,
    document_id: documentId,
    exact_url: salesInvoiceUrl(ctx, invoiceId),
    notes: [
      ...(processed
        ? [`The ${noun} is processed in Exact. This is final: do not process it again. ${kind.doneNote}`]
        : [`OUTCOME UNCERTAIN: Exact accepted the request to process this ${noun}, but it could not be confirmed as processed. Do NOT process it again and do not create a new ${noun}; ask the user to check it in Exact first (exact_url).`]),
      ...(after ? [] : [`The ${noun} could not be read back; the date, customer and totals shown are those of the draft before processing.`]),
      ...(processed && mismatches.length ? [`The ${noun} IS processed, but the check afterwards found a difference (see mismatches). Tell the user exactly what differs and let them check it in Exact.`] : []),
      ...(kind.extraNotes ?? []),
      `Nothing was emailed or sent to the customer. The user can send the ${noun} from Exact; exact_url works for a person signed in to Exact, you cannot open it.`,
    ],
  };
}
