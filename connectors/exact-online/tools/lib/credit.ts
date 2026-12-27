import { Decimal } from "@tailr/connector";
import { collect, dayNumber, exactDate, money, salesInvoiceUrl, sum, type Row } from "./exact";
import { dec, fraction, rejectUnknown, round2, text } from "./plan";
import { INVOICE_FIELDS, readInvoice, STATUS } from "./sales";
import { CREDIT_TYPES, sameGuid } from "./shop";

/**
 * Het voorstel voor een creditnota bij een verwerkte verkoopfactuur. Alleen lezen; gedeeld door
 * preview_sales_credit_note en create_sales_credit_note_draft. De grenzen (creditRoom, checkRoom) gelden ook
 * voor process_sales_credit_note, vlak voor het verwerken.
 *
 * Volgens de API-documentatie van Exact is een creditnota een SalesInvoice met Type 8021. Er is geen
 * veld dat naar de oorspronkelijke factuur wijst. Daarom:
 * - regels komen uit de oorspronkelijke factuur (artikel, nettoprijs, btw-code, grootboek), met een
 *   negatief aantal, zoals Exact zelf een creditnota toont. Bedragen sluiten zo aan op de factuur, ook
 *   als de webshop met meer decimalen rekende;
 * - Remarks krijgt "Credit bij factuur <nummer>": zo vinden we eerdere creditnota's bij deze factuur
 *   terug en wordt nooit meer gecrediteerd dan er gefactureerd is, in aantal en in bedrag. Ook directe
 *   creditnota's (soort 8024) tellen mee, en een onvolledige lijst is een weigering;
 * - omschrijving, referentie, dagboek, betalingsconditie en valuta komen van de factuur.
 */

export interface CreditLineIn {
  line_number: number;
  quantity?: number;
}

export interface CreditArgs {
  invoice_number: number;
  credit_date: string;
  lines?: CreditLineIn[];
  whole_invoice?: boolean;
  description?: string;
  your_ref?: string;
  allow_possible_duplicate?: boolean;
}

const ARG_KEYS = new Set(["invoice_number", "credit_date", "lines", "whole_invoice", "description", "your_ref", "allow_possible_duplicate"]);
const LINE_KEYS = new Set(["line_number", "quantity"]);
const MAX_EARLIER = 20;

export function remarkFor(invoiceNumber: number): string {
  return `Credit bij factuur ${invoiceNumber}`;
}

/**
 * Hoort een creditnota bij deze factuur? Via Remarks (deze functie), het factuurnummer in de
 * omschrijving, of dezelfde referentie als de factuur (zoals een bestelnummer bij webshopfacturen;
 * zo maakte de gebruiker creditnota's met de hand). Liever te veel meetellen dan te veel crediteren.
 */
export function refersTo(h: Row, invoiceNumber: number, invoiceRef: string | null): boolean {
  const n = String(invoiceNumber);
  const re = new RegExp(`(^|\\D)${n}(\\D|$)`);
  if ([h.Remarks, h.Description].some((v) => typeof v === "string" && re.test(v))) return true;
  return invoiceRef !== null && typeof h.YourRef === "string" && h.YourRef.trim() === invoiceRef;
}

/**
 * Zoals refersTo, maar niet als Remarks precies een andere factuur noemt: klanten met een vaste
 * referentie hebben die op elke factuur, en een creditnota neemt haar over.
 */
function creditsInvoice(h: Row, invoiceNumber: number, invoiceRef: string | null): boolean {
  const own = /^Credit bij factuur (\d+)$/.exec(String(h.Remarks ?? "").trim());
  return refersTo(h, invoiceNumber, own && Number(own[1]) !== invoiceNumber ? null : invoiceRef);
}

function itemKey(l: Row): string {
  return String(l.Item ?? "").toLowerCase();
}

function quantityOk(q: unknown): q is number {
  return typeof q === "number" && Number.isFinite(q) && q > 0 && q <= 100000 && dec(q).eq(round2(dec(q)));
}

/** Wat creditregels samen crediteren, per artikel en in totaal, positief geteld. */
function tally(ctx: any, n: number, lines: Row[]) {
  const quantity = new Map<string, Decimal>();
  const net = new Map<string, Decimal>();
  let total = new Decimal(0);
  let count = 0;
  for (const l of lines) {
    const empty = l.AmountFC === null || l.AmountFC === undefined || l.AmountFC === "";
    // Een tekstregel zonder aantal en bedrag (leeg of 0) crediteert niets
    if (!Number(l.Quantity ?? 0) && !Number(l.AmountFC ?? 0)) continue;
    if (empty) ctx.fail("source_error", `A credit note for invoice ${n} has a line without an amount; handle this credit note in Exact`);
    const k = itemKey(l);
    const amount = new Decimal(String(l.AmountFC)).neg();
    const q = new Decimal(String(l.Quantity ?? 0));
    // Een positief aantal met een negatieve prijs is ook gecrediteerd; een positieve regel geeft geen ruimte terug
    const credited = q.lt(0) ? q.neg() : amount.gt(0) ? q : new Decimal(0);
    quantity.set(k, (quantity.get(k) ?? new Decimal(0)).plus(credited));
    net.set(k, (net.get(k) ?? new Decimal(0)).plus(amount));
    total = total.plus(amount);
    count++;
  }
  return { quantity, net, total, count };
}

/** De verwerkte factuur met wat er al van is gecrediteerd. `except`: het concept dat nu wordt verwerkt telt niet als eerdere. */
export async function creditRoom(ctx: any, n: number, except?: string) {
  // --- de oorspronkelijke factuur
  const found = await collect(ctx, "salesinvoice/SalesInvoices", INVOICE_FIELDS, `InvoiceNumber eq ${n}`, { maxRows: 5, maxPages: 1 });
  const invoices = found.items.filter((h) => h.Type === 8020);
  if (invoices.length === 0) ctx.fail("not_found", found.items.length ? `${n} is not a sales invoice (it is ${found.items[0]!.TypeDescription ?? "another type"})` : `No sales invoice with number ${n}`);
  if (invoices.length > 1) ctx.fail("invalid_input", `More than one sales invoice has number ${n}`);
  const invoice = invoices[0]!;
  if (invoice.Status !== 50) ctx.fail("invalid_input", `Invoice ${n} is not processed yet (${STATUS[invoice.Status] ?? "unknown"}): change or delete it in Exact instead of crediting it`);
  const invoiceId = String(invoice.InvoiceID).toLowerCase();
  const full = await readInvoice(ctx, invoiceId);
  if (!full || !full.complete) ctx.fail("source_error", `The lines of invoice ${n} could not be read completely`);
  const invLines = full!.lines;

  // Een korting op de hele factuur zit niet in de regels: dan klopt een creditnota uit de regels niet.
  const linesNet = sum(invLines.map((l) => new Decimal(String(l.AmountFC ?? 0))));
  if (invoice.AmountFCExclVat !== null && invoice.AmountFCExclVat !== undefined && money(linesNet) !== money(new Decimal(String(invoice.AmountFCExclVat)))) {
    ctx.fail("invalid_input", `Invoice ${n} has a discount or charge outside its lines (lines ${money(linesNet)}, invoice ${money(new Decimal(String(invoice.AmountFCExclVat)))} excl. VAT); handle this credit note in Exact`);
  }

  // --- eerdere creditnota's bij deze factuur
  const customerId = String(invoice.InvoiceTo).toLowerCase();
  const invoiceRef = typeof invoice.YourRef === "string" && invoice.YourRef.trim() ? invoice.YourRef.trim() : null;
  const credits = await collect(ctx, "salesinvoice/SalesInvoices", INVOICE_FIELDS, `InvoiceTo eq guid'${customerId}' and (${CREDIT_TYPES.map((t) => `Type eq ${t}`).join(" or ")})`, { maxRows: 2000, maxPages: 40 });
  // Zonder de hele lijst is niet te zien wat er al is gecrediteerd
  if (!credits.complete) ctx.fail("conflict", `The list of earlier credit notes of this customer could not be read completely (${credits.incompleteReason}), so what is left to credit on invoice ${n} is unknown; nothing was written. Handle this credit note in Exact`);
  const creditNotes = credits.items.filter((h) => CREDIT_TYPES.includes(h.Type));
  const earlier = creditNotes.filter((h) => !sameGuid(h.InvoiceID, except) && creditsInvoice(h, n, invoiceRef));
  if (earlier.length > MAX_EARLIER) ctx.fail("invalid_input", `Invoice ${n} already has more than ${MAX_EARLIER} credit notes; check them in Exact`);
  const earlierLines: Row[] = [];
  const earlierOut = [];
  for (const h of earlier) {
    const c = await readInvoice(ctx, String(h.InvoiceID).toLowerCase());
    if (!c || !c.complete) ctx.fail("source_error", `Credit note ${h.InvoiceNumber ?? h.InvoiceID} could not be read completely`);
    if (h.Currency && invoice.Currency && h.Currency !== invoice.Currency) ctx.fail("conflict", `An earlier credit note for invoice ${n} is in another currency, so what is left to credit cannot be compared; handle this credit note in Exact`);
    earlierLines.push(...c!.lines);
    earlierOut.push({
      invoice_id: String(h.InvoiceID).toLowerCase(),
      invoice_number: h.InvoiceNumber ?? null,
      date_in_exact: exactDate(h.InvoiceDate),
      total_incl_vat: h.AmountFC !== null && h.AmountFC !== undefined ? money(new Decimal(String(h.AmountFC))) : null,
      status_label: STATUS[h.Status] ?? "unknown",
      exact_url: salesInvoiceUrl(ctx, String(h.InvoiceID ?? "")),
    });
  }

  const credited = tally(ctx, n, earlierLines);

  // Wat er per artikel nog te crediteren is: gefactureerd min eerder gecrediteerd.
  const invoicedByItem = new Map<string, Decimal>();
  for (const l of invLines) {
    const k = itemKey(l);
    invoicedByItem.set(k, (invoicedByItem.get(k) ?? new Decimal(0)).plus(new Decimal(String(l.Quantity ?? 0))));
  }
  const left = new Map<string, Decimal>();
  for (const [k, q] of invoicedByItem) left.set(k, q.minus(credited.quantity.get(k) ?? new Decimal(0)));
  return { n, invoice, invoiceId, invLines, linesNet, customerId, invoiceRef, creditNotes, earlierOut, credited, left };
}

/** Samen met de eerdere creditnota's nooit meer dan de factuur, in aantal en in bedrag. */
export function checkRoom(ctx: any, room: Awaited<ReturnType<typeof creditRoom>>, lines: Row[]) {
  const { n, invLines, linesNet, credited, left } = room;
  const asked = tally(ctx, n, lines);
  const code = (k: string) => String(lines.find((l) => itemKey(l) === k)?.ItemCode ?? "").trim() || "(no item)";
  for (const [k, q] of asked.quantity) {
    const l = left.get(k) ?? new Decimal(0);
    if (q.gt(l)) ctx.fail("invalid_input", `Item ${code(k)}: ${l.toFixed()} left to credit on invoice ${n} (earlier credit notes count, also unprocessed ones), you asked ${q.toFixed()}; nothing was written`);
  }
  // Ook in bedrag: per artikel (dezelfde artikelen kunnen op de factuur een andere prijs hebben) en in
  // totaal (kortingsregels, en creditregels zonder artikel). Een deel van een regel is afgerond op de
  // cent; daarvoor hoogstens een halve cent ruimte per creditregel.
  const slack = new Decimal("0.005").times(credited.count + asked.count);
  for (const [k, net] of asked.net) {
    const invoiced = sum(invLines.filter((l) => itemKey(l) === k).map((l) => new Decimal(String(l.AmountFC ?? 0))));
    if ((credited.net.get(k) ?? new Decimal(0)).plus(net).gt(invoiced.plus(slack))) ctx.fail("invalid_input", `Item ${code(k)}: with the earlier credit notes this is a higher amount than invoice ${n} has for this item; nothing was written. Choose other lines or a lower quantity, or handle this credit note in Exact`);
  }
  if (credited.total.plus(asked.total).gt(linesNet.plus(slack))) ctx.fail("invalid_input", `With the earlier credit notes this is a higher amount than the total of invoice ${n} (discount lines count); nothing was written. Handle this credit note in Exact`);
}

export async function planCredit(args: CreditArgs, ctx: any) {
  // --- invoer controleren
  if (!args || typeof args !== "object") ctx.fail("invalid_input", "arguments must be an object");
  rejectUnknown(ctx, args as unknown as Record<string, unknown>, ARG_KEYS, "arguments", "preview_sales_credit_note");
  const n = Number(args.invoice_number);
  if (!Number.isInteger(n) || n < 1 || n > 2147483647) ctx.fail("invalid_input", "invoice_number: the number of the processed sales invoice in Exact");
  if (dayNumber(args.credit_date) === null) ctx.fail("invalid_input", "credit_date must be a valid date YYYY-MM-DD");
  const hasLines = Array.isArray(args.lines) && args.lines.length > 0;
  if (hasLines === (args.whole_invoice === true)) ctx.fail("invalid_input", "Give either lines (which lines of the invoice to credit, and how many) or whole_invoice: true");
  if (hasLines && args.lines!.length > 50) ctx.fail("invalid_input", "lines: at most 50");
  for (const [i, l] of (args.lines ?? []).entries()) {
    const at = `lines[${i}]`;
    if (!l || typeof l !== "object") ctx.fail("invalid_input", `${at} must be an object`);
    rejectUnknown(ctx, l as unknown as Record<string, unknown>, LINE_KEYS, at, "preview_sales_credit_note");
    if (!Number.isInteger(l.line_number) || l.line_number < 1 || l.line_number > 10000) ctx.fail("invalid_input", `${at}.line_number: the line number on the invoice (see get_sales_invoice)`);
    if (l.quantity !== undefined && l.quantity !== null && !quantityOk(l.quantity)) ctx.fail("invalid_input", `${at}.quantity: a positive number with at most 2 decimals (how many to credit)`);
  }
  const lineNumbers = (args.lines ?? []).map((l) => l.line_number);
  if (new Set(lineNumbers).size !== lineNumbers.length) ctx.fail("invalid_input", "lines: each line_number at most once");
  const descriptionIn = text(ctx, args.description, "description", 60);
  const yourRefIn = text(ctx, args.your_ref, "your_ref", 30);

  const room = await creditRoom(ctx, n);
  const { invoice, invoiceId, invLines, customerId, invoiceRef, creditNotes, earlierOut, left } = room;

  // --- regels kiezen
  const wanted: { line: Row; quantity: Decimal }[] = [];
  if (args.whole_invoice === true) {
    // Per artikel wat er nog over is, verdeeld over de regels in volgorde.
    const budget = new Map(left);
    for (const l of invLines) {
      const k = itemKey(l);
      const q = new Decimal(String(l.Quantity ?? 0));
      if (!l.Item || q.lte(0)) continue;
      const b = budget.get(k) ?? new Decimal(0);
      const take = q.lt(b) ? q : b;
      if (take.gt(0)) {
        wanted.push({ line: l, quantity: take });
        budget.set(k, b.minus(take));
      }
    }
    if (wanted.length === 0) ctx.fail("invalid_input", `Invoice ${n} has already been credited in full (see earlier credit notes in Exact)`);
  } else {
    for (const [i, w] of args.lines!.entries()) {
      const l = invLines.find((x) => x.LineNumber === w.line_number);
      if (!l) ctx.fail("not_found", `lines[${i}]: invoice ${n} has no line ${w.line_number}`);
      if (!l!.Item) ctx.fail("invalid_input", `lines[${i}]: line ${w.line_number} has no item; make this credit note in Exact`);
      const q = new Decimal(String(l!.Quantity ?? 0));
      if (q.lte(0)) ctx.fail("invalid_input", `lines[${i}]: line ${w.line_number} has no positive quantity to credit`);
      const take = w.quantity !== undefined && w.quantity !== null ? dec(w.quantity) : q;
      if (take.gt(q)) ctx.fail("invalid_input", `lines[${i}]: line ${w.line_number} was invoiced ${q.toString()} times; you cannot credit ${take.toString()}`);
      wanted.push({ line: l!, quantity: take });
    }
  }

  // --- bedragen: net als de factuur, met een negatief aantal
  const planned = wanted.map(({ line: l, quantity }) => {
    const invoicedQty = new Decimal(String(l.Quantity));
    const pct = fraction(l.VATPercentage);
    // De prijs na korting: Exact's Discount is relatief aan de standaardprijs van het artikel, dus we
    // sturen de nettoprijs als UnitPrice zonder korting.
    const priceRaw = l.NetPrice !== null && l.NetPrice !== undefined ? l.NetPrice : l.UnitPrice;
    const price = new Decimal(String(priceRaw ?? 0));
    let net: Decimal, vat: Decimal;
    const wholeLine = quantity.eq(invoicedQty);
    if (wholeLine) {
      // Hele regel: precies het tegenovergestelde van de factuurregel.
      net = new Decimal(String(l.AmountFC ?? 0)).neg();
      vat = new Decimal(String(l.VATAmountFC ?? 0)).neg();
    } else {
      net = round2(price.times(quantity)).neg();
      vat = round2(net.times(pct));
    }
    return {
      line: l,
      wholeLine,
      invoiceLine: l.LineNumber as number,
      code: String(l.ItemCode ?? "").trim(),
      description: String(l.Description ?? l.ItemDescription ?? "").slice(0, 60),
      quantity,
      unitPrice: Number(priceRaw ?? 0),
      vatCode: String(l.VATCode ?? "").trim(),
      pct,
      net,
      vat,
    };
  });

  const totalNet = sum(planned.map((p) => p.net));

  // Samen met eerdere creditnota's niet meer dan de factuur
  checkRoom(ctx, room, planned.map((p) => ({ Item: p.line.Item, ItemCode: p.line.ItemCode, Quantity: p.quantity.neg().toFixed(), AmountFC: p.net.toFixed() })));
  const totalVat = sum(planned.map((p) => p.vat));
  const totalIncl = money(totalNet.plus(totalVat));

  const descriptionFromInvoice = descriptionIn === undefined && typeof invoice.Description === "string" && invoice.Description.trim() !== "";
  const description = descriptionFromInvoice ? invoice.Description.trim().slice(0, 60) : descriptionIn ?? `Credit factuur ${n}`;
  const yourRef = yourRefIn ?? (typeof invoice.YourRef === "string" && invoice.YourRef.trim() ? invoice.YourRef.trim() : undefined);

  // Mogelijk dubbel: een niet-verwerkte creditnota bij deze factuur, of met hetzelfde totaal.
  const possibleDuplicates = creditNotes
    .filter((h) => h.Status !== 50)
    .map((h) => {
      const matched: string[] = [];
      if (creditsInvoice(h, n, invoiceRef)) matched.push("same_invoice");
      if (h.AmountFC !== null && h.AmountFC !== undefined && money(new Decimal(String(h.AmountFC))) === totalIncl) matched.push("total_incl_vat");
      return { h, matched };
    })
    .filter((x) => x.matched.length > 0)
    .map(({ h, matched }) => ({
      invoice_id: String(h.InvoiceID).toLowerCase(),
      invoice_number: h.InvoiceNumber ?? null,
      date_in_exact: exactDate(h.InvoiceDate),
      total_incl_vat: h.AmountFC !== null && h.AmountFC !== undefined ? money(new Decimal(String(h.AmountFC))) : null,
      status_label: STATUS[h.Status] ?? "unknown",
      matched_on: matched,
      exact_url: salesInvoiceUrl(ctx, String(h.InvoiceID ?? "")),
    }));

  const preview = {
    credits_invoice: {
      invoice_id: invoiceId,
      invoice_number: n,
      invoice_date: exactDate(invoice.InvoiceDate),
      total_incl_vat: invoice.AmountFC !== null && invoice.AmountFC !== undefined ? money(new Decimal(String(invoice.AmountFC))) : null,
      exact_url: salesInvoiceUrl(ctx, invoiceId),
    },
    customer: { id: customerId },
    credit_date: args.credit_date,
    journal: invoice.Journal ?? null,
    payment_condition: invoice.PaymentCondition ?? null,
    currency: invoice.Currency ?? null,
    // De tekst van de factuur zelf staat niet in het voorstel, alleen dat die wordt overgenomen
    description: descriptionFromInvoice ? null : description,
    description_from_invoice: descriptionFromInvoice,
    your_ref: yourRef ?? null,
    remarks: remarkFor(n),
    lines: planned.map((p, i) => ({
      line: i + 1,
      invoice_line: p.invoiceLine,
      item_code: p.code,
      description: p.description,
      quantity: p.quantity.neg().toNumber(),
      unit_price_excl_vat: p.unitPrice,
      amount_excl_vat: money(p.net),
      vat_code: p.vatCode,
      vat_percentage: p.pct.times(100).toFixed(2),
      vat_amount: money(p.vat),
      amount_incl_vat: money(p.net.plus(p.vat)),
    })),
    total_excl_vat: money(totalNet),
    vat_amount: money(totalVat),
    total_incl_vat: totalIncl,
    earlier_credit_notes: earlierOut,
    possible_duplicates: possibleDuplicates,
  };

  return { preview, planned, invoice, customerId, description, yourRef, possibleDuplicates };
}
