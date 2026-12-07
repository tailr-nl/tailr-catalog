import { Decimal } from "@tailr/connector";
import { collect, dayNumber, divisionInfo, divisionOf, exactDate, money, sum, type Row } from "./lib/exact";
import { findAccount, headerOut, INVOICE_FIELDS, lineOut, readInvoice } from "./lib/sales";

/**
 * Een verkoopfactuur klaarzetten in Exact, zonder haar te verwerken of te versturen.
 *
 * - Eén POST op SalesInvoices met de regels erin. Exact geeft een nieuwe factuur status 20
 *   (open, nog niet verwerkt). Verwerken gebeurt pas bij printen of versturen (PrintedSalesInvoices);
 *   dat doet deze functie nooit, en de layout kies je dan in Exact.
 * - Standaarden (dagboek, betalingsconditie, valuta, btw-code per artikel) uit de laatste factuur
 *   van de klant, anders van het artikel.
 * - Rekent de verwachte bedragen vooraf uit (exacte decimalen), leest de factuur daarna terug en
 *   vergelijkt. Wijkt Exact af, dan wordt de net aangemaakte factuur weer verwijderd.
 * - dry_run: alleen het voorstel, er wordt niets aangemaakt.
 */

interface LineIn {
  item_code: string;
  description?: string;
  quantity?: number;
  unit_price?: number;
  amount_incl_vat?: number;
  vat_code?: string;
}

interface Args {
  account_code?: string;
  account_id?: string;
  invoice_date: string;
  lines: LineIn[];
  payment_condition?: string;
  journal?: string;
  description?: string;
  your_ref?: string;
  dry_run?: boolean;
  allow_same_date?: boolean;
}

const MAX_LINES = 50;
const TEXT = /^[^\u0000-\u001f\u007f<>]*$/;

function dec(n: number): Decimal {
  return new Decimal(String(n));
}

function round2(d: Decimal): Decimal {
  return new Decimal(d.toFixed(2));
}

function text(ctx: any, value: unknown, name: string, max: number): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const s = String(value).trim();
  if (s.length < 1 || s.length > max || !TEXT.test(s)) ctx.fail("invalid_input", `${name}: plain text, at most ${max} characters, without < > or control characters`);
  return s;
}

/** Exact geeft percentages soms als fractie (0.21), soms als getal (21). */
function fraction(p: unknown): Decimal {
  const d = new Decimal(String(p ?? 0));
  return d.gt(1) ? d.div(100) : d;
}

export default async function createSalesInvoiceDraft(args: Args, ctx: any) {
  // --- invoer controleren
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
  }

  // --- klant en standaarden uit de laatste factuur
  const account = await findAccount(ctx, args);
  if (account.Blocked === true) ctx.fail("invalid_input", `Customer ${account.Code} is blocked in Exact`);
  const accountId = String(account.ID).toLowerCase();

  const previous = await collect(ctx, "salesinvoice/SalesInvoices", INVOICE_FIELDS, `InvoiceTo eq guid'${accountId}' and Type eq 8020`, { maxRows: 2000, maxPages: 40 });
  const byDate = [...previous.items].sort((a, b) => String(exactDate(b.InvoiceDate) ?? "").localeCompare(String(exactDate(a.InvoiceDate) ?? "")) || (b.InvoiceNumber ?? 0) - (a.InvoiceNumber ?? 0));
  const last = byDate[0] ?? null;

  const journal = journalIn ?? (last?.Journal ? String(last.Journal).trim() : undefined);
  if (!journal) ctx.fail("invalid_input", "This customer has no earlier sales invoice: give journal (the sales journal code, e.g. 70)");
  const paymentCondition = paymentConditionIn ?? (last?.PaymentCondition ? String(last.PaymentCondition).trim() : undefined) ?? (account.PaymentConditionSales ? String(account.PaymentConditionSales).trim() : undefined);
  const currency = last?.Currency ?? account.SalesCurrency ?? undefined;

  // Mogelijk dubbel: een niet-verwerkte factuur aan dezelfde klant op dezelfde datum
  const sameDate = previous.items.filter((h) => exactDate(h.InvoiceDate) === args.invoice_date && h.Status !== 50);
  if (sameDate.length > 0 && !args.allow_same_date && !args.dry_run) {
    ctx.fail("possible_duplicate", `There is already an unprocessed invoice for this customer on ${args.invoice_date} (number ${sameDate.map((h) => h.InvoiceNumber ?? "none").join(", ")}). Check it in Exact; set allow_same_date only if the user wants a second one.`);
  }

  let lastLines: Row[] = [];
  if (last) {
    const full = await readInvoice(ctx, String(last.InvoiceID).toLowerCase());
    lastLines = full?.lines ?? [];
  }

  // --- artikelen en btw-codes
  const codes = [...new Set(args.lines.map((l) => l.item_code.trim()))];
  const items = new Map<string, Row>();
  for (const code of codes) {
    const r = await collect(ctx, "logistics/Items", ["ID", "Code", "Description", "IsSalesItem", "SalesVatCode"], `Code eq '${code}'`, { maxRows: 5, maxPages: 1 });
    const found = r.items.filter((it) => String(it.Code ?? "").trim() === code);
    if (found.length !== 1) ctx.fail("not_found", `Item ${code}: ${found.length === 0 ? "not found" : "more than one item"} in Exact`);
    if (found[0]!.IsSalesItem === false) ctx.fail("invalid_input", `Item ${code} is not a sales item in Exact`);
    items.set(code, found[0]!);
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
      unitPriceSent = type === "I" ? incl : net;
    } else {
      const unit = dec(l.unit_price!);
      net = round2(unit.times(quantity));
      vatAmount = round2(net.times(pct));
      unitPriceSent = type === "I" ? round2(unit.times(pct.plus(1))) : unit;
    }
    const lineDescription = text(ctx, l.description, `lines[${i}].description`, 60) ?? String(item.Description ?? code);
    return {
      code, item, quantity, vatCode: String(vat!.Code), vatCodeTrim: vatCode!, vatType: type, pct, net, vatAmount, unitPriceSent,
      description: lineDescription,
      gl_from_last_invoice: fromLast?.GLAccountDescription ?? null,
    };
  });

  const totalNet = sum(planned.map((p) => p.net));
  const totalVat = sum(planned.map((p) => p.vatAmount));
  const preview = {
    customer: { id: accountId, code: account.Code, name: account.Name ?? null },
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
      vat_amount: money(p.vatAmount),
      amount_incl_vat: money(p.net.plus(p.vatAmount)),
      revenue_account_last_time: p.gl_from_last_invoice,
    })),
    total_excl_vat: money(totalNet),
    vat_amount: money(totalVat),
    total_incl_vat: money(totalNet.plus(totalVat)),
    same_date_unprocessed_invoices: sameDate.map((h) => h.InvoiceNumber ?? null),
  };

  if (args.dry_run) {
    return { division: await divisionInfo(ctx), dry_run: true, created: false, preview, notes: ["Nothing was created. Show this preview to the user and call again without dry_run after a yes."] };
  }

  // --- aanmaken
  const body: Row = {
    Type: 8020,
    Journal: journal,
    OrderedBy: accountId,
    InvoiceTo: accountId,
    InvoiceDate: `${args.invoice_date}T00:00:00`,
    SalesInvoiceLines: planned.map((p) => ({
      Item: String(p.item.ID).toLowerCase(),
      Description: p.description,
      Quantity: p.quantity,
      UnitPrice: Number(p.unitPriceSent.toFixed(2)),
      VATCode: p.vatCode,
    })),
  };
  if (paymentCondition) body.PaymentCondition = paymentCondition;
  if (currency) body.Currency = currency;
  if (description) body.Description = description;
  if (yourRef) body.YourRef = yourRef;

  const res = await ctx.request({ method: "POST", path: `/${divisionOf(ctx)}/salesinvoice/SalesInvoices`, body });
  const createdId = String(res.data?.d?.InvoiceID ?? "").toLowerCase();
  if (!/^[0-9a-f-]{36}$/.test(createdId)) ctx.fail("source_error", "Exact did not return the id of the new invoice; check Sales invoices in Exact before trying again");

  // --- teruglezen en vergelijken
  let back: Awaited<ReturnType<typeof readInvoice>> = null;
  try {
    back = await readInvoice(ctx, createdId);
  } catch {
    back = null;
  }
  if (!back) {
    return { division: await divisionInfo(ctx), created: true, verified: null, invoice_id: createdId, preview, notes: ["The invoice was created but could not be read back; check it in Exact before creating it again."] };
  }
  const lines = back.lines.map(lineOut);
  const header = headerOut(back.header);
  const mismatches: string[] = [];
  if (lines.length !== planned.length) mismatches.push(`line count ${lines.length}, expected ${planned.length}`);
  planned.forEach((p, i) => {
    const l = lines[i];
    if (!l) return;
    if (l.amount_excl_vat !== money(p.net)) mismatches.push(`line ${i + 1} excl. VAT ${l.amount_excl_vat}, expected ${money(p.net)}`);
    if (l.vat_amount !== money(p.vatAmount)) mismatches.push(`line ${i + 1} VAT ${l.vat_amount}, expected ${money(p.vatAmount)}`);
  });
  if (header.total_incl_vat !== preview.total_incl_vat) mismatches.push(`total incl. VAT ${header.total_incl_vat}, expected ${preview.total_incl_vat}`);
  if (header.invoice_date !== args.invoice_date) mismatches.push(`invoice date ${header.invoice_date}, expected ${args.invoice_date}`);

  if (mismatches.length > 0) {
    let deleted = false;
    if (back.header.Status !== 50) {
      try {
        await ctx.request({ method: "DELETE", path: `/${divisionOf(ctx)}/salesinvoice/SalesInvoices(guid'${createdId}')` });
        deleted = true;
      } catch {
        deleted = false;
      }
    }
    ctx.fail("verification_failed", `Exact calculated the invoice differently (${mismatches.join("; ")}). ${deleted ? "The new invoice was deleted again." : `The new invoice (${createdId}) could not be deleted; remove it in Exact.`}`);
  }

  return {
    division: await divisionInfo(ctx),
    created: true,
    verified: true,
    invoice: header,
    lines,
    preview,
    notes: [
      "The invoice is entered in Exact but not processed or sent. Check it in Exact (Sales > Invoices) and process or send it there; choose the layout at that moment.",
      "Processed invoices cannot be changed anymore.",
    ],
  };
}
