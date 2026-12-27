import { Decimal } from "@tailr/connector";
import { CODE, collect, dayNumber, exactDate, GUID, money, salesInvoiceUrl, sum, type Row } from "./exact";
import { findAccount, INVOICE_FIELDS, readInvoice, STATUS } from "./sales";

/**
 * Het voorstel voor een nieuwe verkoopfactuur: invoer controleren, klant, artikelen en btw-codes
 * opzoeken, standaarden uit de laatste factuur van de klant halen en de bedragen met exacte
 * decimalen uitrekenen. Alleen lezen; gedeeld door preview_sales_invoice en create_sales_invoice_draft.
 */

export interface LineIn {
  item_code: string;
  description?: string;
  quantity?: number;
  unit_price?: number;
  amount_incl_vat?: number;
  vat_code?: string;
  gl_account_code?: string;
}

export interface InvoiceArgs {
  account_code?: string;
  account_id?: string;
  invoice_date: string;
  lines: LineIn[];
  payment_condition?: string;
  journal?: string;
  description?: string;
  your_ref?: string;
  allow_possible_duplicate?: boolean;
  /** Oude naam van allow_possible_duplicate (tot 0.11.3). */
  allow_same_date?: boolean;
}

const MAX_LINES = 50;

const ARG_KEYS = new Set(["account_code", "account_id", "invoice_date", "lines", "payment_condition", "journal", "description", "your_ref", "allow_possible_duplicate", "allow_same_date"]);
const LINE_KEYS = new Set(["item_code", "description", "quantity", "unit_price", "amount_incl_vat", "vat_code", "gl_account_code"]);

/**
 * Onbekende velden weigeren. Een AI met een oude toollijst stuurde dry_run: true mee (uit 0.10.0);
 * de kern liet dat stil weg en de factuur werd echt aangemaakt. Sleutels van Tailr zelf (_tailr...)
 * mogen wel.
 */
export function rejectUnknown(ctx: any, obj: Record<string, unknown>, allowed: Set<string>, at: string, previewTool = "preview_sales_invoice") {
  const unknown = Object.keys(obj).filter((k) => !allowed.has(k) && !k.startsWith("_tailr"));
  if (unknown.length === 0) return;
  const hint = unknown.includes("dry_run") ? ` There is no dry_run: call ${previewTool} for a preview (it writes nothing). Your tool list may be outdated; ask the user to refresh it.` : "";
  ctx.fail("invalid_input", `${at}: unknown field(s) ${unknown.join(", ")}; nothing was created.${hint}`);
}
export const TEXT = /^[^\u0000-\u001f\u007f<>]*$/;

export function dec(n: number): Decimal {
  return new Decimal(String(n));
}

export function round2(d: Decimal): Decimal {
  return new Decimal(d.toFixed(2));
}

export function text(ctx: any, value: unknown, name: string, max: number): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const s = String(value).trim();
  if (s.length < 1 || s.length > max || !TEXT.test(s)) ctx.fail("invalid_input", `${name}: plain text, at most ${max} characters, without < > or control characters`);
  return s;
}

/** Exact geeft percentages soms als fractie (0.21), soms als getal (21). */
export function fraction(p: unknown): Decimal {
  const d = new Decimal(String(p ?? 0));
  return d.gt(1) ? d.div(100) : d;
}

/**
 * De omzetrekening die op het artikel zelf staat. Heeft het artikel er geen, dan neemt Exact die van
 * de artikelgroep; die staat niet op het artikel, dus dan null in plaats van een gok.
 */
function itemRevenueAccount(item: Row): { code: string; description: string | null; source: string } | null {
  const code = typeof item.GLRevenueCode === "string" ? item.GLRevenueCode.trim() : "";
  return item.GLRevenue && code ? { code, description: item.GLRevenueDescription ?? null, source: "item" } : null;
}

/** Controleert de invoer en rekent het voorstel uit, zonder iets te schrijven. */
export async function planInvoice(args: InvoiceArgs, ctx: any) {
  // --- invoer controleren
  if (!args || typeof args !== "object") ctx.fail("invalid_input", "arguments must be an object");
  rejectUnknown(ctx, args as unknown as Record<string, unknown>, ARG_KEYS, "arguments");
  if (dayNumber(args.invoice_date) === null) ctx.fail("invalid_input", "invoice_date must be a valid date YYYY-MM-DD");
  if (!Array.isArray(args.lines) || args.lines.length === 0 || args.lines.length > MAX_LINES) ctx.fail("invalid_input", `lines: 1–${MAX_LINES} lines`);
  const description = text(ctx, args.description, "description", 60);
  const yourRef = text(ctx, args.your_ref, "your_ref", 30);
  const paymentConditionIn = text(ctx, args.payment_condition, "payment_condition", 10);
  const journalIn = text(ctx, args.journal, "journal", 10);
  if (paymentConditionIn && !/^[0-9A-Za-z]+$/.test(paymentConditionIn)) ctx.fail("invalid_input", "payment_condition: the code in Exact, letters and digits");
  if (journalIn && !/^[0-9A-Za-z]+$/.test(journalIn)) ctx.fail("invalid_input", "journal: the journal code in Exact, letters and digits");

  for (const [i, l] of args.lines.entries()) {
    const at = `lines[${i}]`;
    if (!l || typeof l !== "object") ctx.fail("invalid_input", `${at} must be an object`);
    rejectUnknown(ctx, l as unknown as Record<string, unknown>, LINE_KEYS, at);
    if (typeof l.item_code !== "string" || !/^[0-9A-Za-z._-]{1,30}$/.test(l.item_code.trim())) ctx.fail("invalid_input", `${at}.item_code: the item code in Exact`);
    text(ctx, l.description, `${at}.description`, 60);
    const hasUnit = l.unit_price !== undefined && l.unit_price !== null;
    const hasIncl = l.amount_incl_vat !== undefined && l.amount_incl_vat !== null;
    if (hasUnit === hasIncl) ctx.fail("invalid_input", `${at}: give either unit_price (excl. VAT) or amount_incl_vat (line total incl. VAT)`);
    if (l.quantity !== undefined && l.quantity !== null && (typeof l.quantity !== "number" || !(l.quantity > 0) || l.quantity > 100000 || !dec(l.quantity).eq(round2(dec(l.quantity))))) ctx.fail("invalid_input", `${at}.quantity: a positive number with at most 2 decimals`);
    if (hasIncl && (l.quantity ?? 1) !== 1) ctx.fail("invalid_input", `${at}: amount_incl_vat is a line total; use quantity 1 (or leave it out)`);
    const price = hasUnit ? l.unit_price : l.amount_incl_vat;
    if (typeof price !== "number" || !Number.isFinite(price) || Math.abs(price) > 10_000_000 || !dec(price).eq(round2(dec(price)))) ctx.fail("invalid_input", `${at}: amounts are numbers with at most 2 decimals`);
    if (l.vat_code !== undefined && l.vat_code !== null && !/^[0-9A-Za-z]{1,3}$/.test(String(l.vat_code).trim())) ctx.fail("invalid_input", `${at}.vat_code: the VAT code in Exact (1–3 letters or digits)`);
    if (l.gl_account_code !== undefined && l.gl_account_code !== null && (typeof l.gl_account_code !== "string" || !CODE.test(l.gl_account_code.trim()))) ctx.fail("invalid_input", `${at}.gl_account_code: the general ledger account code in Exact as text (letters and digits)`);
  }

  // --- klant en standaarden uit de laatste factuur
  const account = await findAccount(ctx, args);
  if (account.Blocked === true) ctx.fail("invalid_input", `Customer ${account.Code} is blocked in Exact`);
  const accountId = String(account.ID).toLowerCase();

  const previous = await collect(ctx, "salesinvoice/SalesInvoices", INVOICE_FIELDS, `InvoiceTo eq guid'${accountId}' and Type eq 8020`, { maxRows: 2000, maxPages: 40 });
  // Zonder de hele lijst is niet te zien of er al zo'n factuur klaarstaat, en welke de laatste is
  if (!previous.complete) ctx.fail("conflict", `The list of earlier sales invoices of customer ${account.Code} could not be read completely (${previous.incompleteReason}), so a duplicate cannot be ruled out; nothing was created. Make this invoice in Exact`);
  const byDate = [...previous.items].sort((a, b) => String(exactDate(b.InvoiceDate) ?? "").localeCompare(String(exactDate(a.InvoiceDate) ?? "")) || (b.InvoiceNumber ?? 0) - (a.InvoiceNumber ?? 0));
  const last = byDate[0] ?? null;

  const journal = journalIn ?? (last?.Journal ? String(last.Journal).trim() : undefined);
  if (!journal) ctx.fail("invalid_input", "This customer has no earlier sales invoice: give journal (the sales journal code, e.g. 70)");
  const paymentCondition = paymentConditionIn ?? (last?.PaymentCondition ? String(last.PaymentCondition).trim() : undefined) ?? (account.PaymentConditionSales ? String(account.PaymentConditionSales).trim() : undefined);
  const currency = last?.Currency ?? account.SalesCurrency ?? undefined;

  let lastLines: Row[] = [];
  if (last) {
    const full = await readInvoice(ctx, String(last.InvoiceID).toLowerCase());
    lastLines = full?.lines ?? [];
  }

  // --- artikelen en btw-codes
  const codes = [...new Set(args.lines.map((l) => l.item_code.trim()))];
  const items = new Map<string, Row>();
  for (const code of codes) {
    const r = await collect(ctx, "logistics/Items", ["ID", "Code", "Description", "IsSalesItem", "SalesVatCode", "GLRevenue", "GLRevenueCode", "GLRevenueDescription"], `Code eq '${code}'`, { maxRows: 5, maxPages: 1 });
    const found = r.items.filter((it) => String(it.Code ?? "").trim() === code);
    if (found.length !== 1) ctx.fail("not_found", `Item ${code}: ${found.length === 0 ? "not found" : "more than one item"} in Exact`);
    if (found[0]!.IsSalesItem === false) ctx.fail("invalid_input", `Item ${code} is not a sales item in Exact`);
    items.set(code, found[0]!);
  }
  // Omzetrekening per regel, alleen als die is opgegeven: precies één rekening met die code
  const glByCode = new Map<string, Row>();
  for (const code of new Set(args.lines.flatMap((l) => (l.gl_account_code ? [l.gl_account_code.trim()] : [])))) {
    const r = await collect(ctx, "financial/GLAccounts", ["ID", "Code", "Description", "IsBlocked"], `Code eq '${code}'`, { maxRows: 5, maxPages: 1 });
    const found = r.items.filter((g) => String(g.Code ?? "").trim() === code);
    if (found.length !== 1) ctx.fail(found.length === 0 ? "not_found" : "conflict", `gl_account_code ${code}: ${found.length === 0 ? "no general ledger account" : "more than one general ledger account"} with that code in Exact; nothing was created`);
    if (found[0]!.IsBlocked === true) ctx.fail("invalid_input", `gl_account_code ${code}: this general ledger account is blocked in Exact; nothing was created`);
    if (!GUID.test(String(found[0]!.ID ?? "").toLowerCase())) ctx.fail("source_error", `gl_account_code ${code}: Exact returned no valid id for this account; nothing was created`);
    glByCode.set(code, found[0]!);
  }
  const vatAll = await collect(ctx, "vat/VATCodes", ["ID", "Code", "Description", "Percentage", "Type", "VATTransactionType", "IsBlocked"], undefined, { maxRows: 500, maxPages: 5 });
  const vatByCode = new Map(vatAll.items.map((v) => [String(v.Code ?? "").trim(), v]));

  const planned = args.lines.map((l, i) => {
    const code = l.item_code.trim();
    const item = items.get(code)!;
    const fromLast = lastLines.find((x) => String(x.ItemCode ?? "").trim() === code);
    const vatCode = (l.vat_code !== undefined && l.vat_code !== null ? String(l.vat_code).trim() : undefined)
      ?? (fromLast?.VATCode ? String(fromLast.VATCode).trim() : undefined)
      ?? (item.SalesVatCode ? String(item.SalesVatCode).trim() : undefined);
    if (!vatCode) ctx.fail("invalid_input", `lines[${i}]: no VAT code known for item ${code}; give vat_code`);
    const vat = vatByCode.get(vatCode!);
    if (!vat) ctx.fail("not_found", `lines[${i}]: VAT code ${vatCode} not found in Exact`);
    if (vat!.IsBlocked === true) ctx.fail("invalid_input", `lines[${i}]: VAT code ${vatCode} is blocked in Exact`);
    if (vat!.VATTransactionType === "P") ctx.fail("invalid_input", `lines[${i}]: VAT code ${vatCode} is for purchases only`);
    const pct = fraction(vat!.Percentage);
    const type = String(vat!.Type ?? "E");
    const quantity = l.quantity ?? 1;

    let net: Decimal, vatAmount: Decimal, unitPriceSent: Decimal;
    if (l.amount_incl_vat !== undefined && l.amount_incl_vat !== null) {
      const incl = dec(l.amount_incl_vat);
      net = round2(incl.div(pct.plus(1)));
      vatAmount = incl.minus(net);
      // Exact rekent UnitPrice altijd als prijs zonder btw, ook bij een btw-code "inclusief" (Type I):
      // bij 0.10.0 werd 152,50 met code 4 (21% inclusief) een regel van 152,50 + btw.
      unitPriceSent = net;
    } else {
      const unit = dec(l.unit_price!);
      net = round2(unit.times(quantity));
      vatAmount = round2(net.times(pct));
      unitPriceSent = unit;
    }
    const lineDescription = text(ctx, l.description, `lines[${i}].description`, 60) ?? String(item.Description ?? code);
    const gl = l.gl_account_code ? glByCode.get(l.gl_account_code.trim())! : null;
    return {
      glAccountId: gl ? String(gl.ID).toLowerCase() : null,
      revenueAccount: gl ? { code: String(gl.Code).trim(), description: gl.Description ?? null, source: "given" } : itemRevenueAccount(item),
      code, item, quantity, vatCode: String(vat!.Code), vatCodeTrim: vatCode!, vatType: type, pct, net, vatAmount, unitPriceSent,
      description: lineDescription,
      gl_from_last_invoice: fromLast?.GLAccountDescription ?? null,
    };
  });

  const totalNet = sum(planned.map((p) => p.net));
  const totalVat = sum(planned.map((p) => p.vatAmount));
  const totalIncl = money(totalNet.plus(totalVat));
  if (totalNet.lt(0) || totalNet.plus(totalVat).lt(0)) ctx.fail("invalid_input", "The total of this invoice is negative; nothing was created. To give money back on an earlier invoice, use preview_sales_credit_note; otherwise make a credit note in Exact");

  // Mogelijk dubbel: een niet-verwerkte factuur aan dezelfde klant met hetzelfde totaal, dezelfde
  // referentie of dezelfde datum. Niet alleen op datum: Exact zet de factuurdatum bij het invoeren
  // op de invoerdatum (pas bij verwerken op de echte datum), dus een factuur die gisteren is
  // klaargezet voor 01-12 staat nog op de datum van gisteren.
  const possibleDuplicates = previous.items
    .filter((h) => h.Status !== 50)
    .map((h) => {
      const matched: string[] = [];
      if (h.AmountFC !== null && h.AmountFC !== undefined && money(new Decimal(String(h.AmountFC))) === totalIncl) matched.push("total_incl_vat");
      if (yourRef && typeof h.YourRef === "string" && h.YourRef.trim() === yourRef) matched.push("your_ref");
      if (exactDate(h.InvoiceDate) === args.invoice_date) matched.push("invoice_date");
      return { h, matched };
    })
    .filter((x) => x.matched.length > 0)
    .map(({ h, matched }) => ({
      invoice_id: String(h.InvoiceID).toLowerCase(),
      invoice_number: h.InvoiceNumber ?? null,
      invoice_date_in_exact: exactDate(h.InvoiceDate),
      total_incl_vat: h.AmountFC !== null && h.AmountFC !== undefined ? money(new Decimal(String(h.AmountFC))) : null,
      your_ref: h.YourRef ?? null,
      status_label: STATUS[h.Status] ?? "unknown",
      matched_on: matched,
      exact_url: salesInvoiceUrl(ctx, String(h.InvoiceID ?? "")),
    }));

  const preview = {
    customer: { id: accountId, code: account.Code },
    invoice_date: args.invoice_date,
    journal,
    payment_condition: paymentCondition ?? null,
    currency: currency ?? null,
    description: description ?? null,
    your_ref: yourRef ?? null,
    defaults_from_invoice: last ? { invoice_number: last.InvoiceNumber ?? null, invoice_date: exactDate(last.InvoiceDate) } : null,
    lines: planned.map((p, i) => ({
      line: i + 1,
      item_code: p.code,
      description: p.description,
      quantity: p.quantity,
      amount_excl_vat: money(p.net),
      vat_code: p.vatCodeTrim,
      vat_percentage: p.pct.times(100).toFixed(2),
      vat_type: p.vatType,
      unit_price_sent_excl_vat: money(p.unitPriceSent),
      vat_amount: money(p.vatAmount),
      amount_incl_vat: money(p.net.plus(p.vatAmount)),
      revenue_account: p.revenueAccount,
      revenue_account_last_time: p.gl_from_last_invoice,
    })),
    total_excl_vat: money(totalNet),
    vat_amount: money(totalVat),
    total_incl_vat: totalIncl,
    possible_duplicates: possibleDuplicates,
  };

  return { preview, planned, accountId, journal: journal!, paymentCondition, currency, description, yourRef, possibleDuplicates };
}
