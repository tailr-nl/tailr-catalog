import { divisionInfo, divisionOf, money, salesInvoicesToProcessUrl, salesInvoiceUrl, type Row } from "./lib/exact";
import { headerOut, lineOut, readInvoice } from "./lib/sales";
import { planCredit, remarkFor, type CreditArgs } from "./lib/credit";

/**
 * Een creditnota klaarzetten in Exact bij een verwerkte verkoopfactuur, zonder haar te verwerken of
 * te versturen.
 *
 * - Hetzelfde voorstel als preview_sales_credit_note (lib/credit), daarna één POST op SalesInvoices
 *   met Type 8021 (Sales credit note, volgens de API-documentatie van Exact) en de regels van de
 *   factuur met een negatief aantal. Exact geeft hem status 20 (open). Verwerken gebeurt pas bij
 *   printen of versturen; dat doet deze functie nooit (definitief verwerken: process_sales_credit_note).
 * - Leest de creditnota terug en vergelijkt met het voorstel. Verwijdert nooit iets.
 */
export default async function createSalesCreditNoteDraft(args: CreditArgs, ctx: any) {
  const plan = await planCredit(args, ctx);
  const { planned, invoice, customerId, description, yourRef, possibleDuplicates } = plan;
  if (possibleDuplicates.length > 0 && !args.allow_possible_duplicate) {
    const list = possibleDuplicates.map((d) => `${d.invoice_number ?? "no number"} (${d.date_in_exact}, ${d.total_incl_vat}, same ${d.matched_on.join(" and ")})`).join("; ");
    ctx.fail("conflict", `possible_duplicate: there is already an unprocessed credit note that may be the same: ${list}. Show it to the user; set allow_possible_duplicate only if the user wants another credit note anyway.`);
  }

  // --- aanmaken
  const body: Row = {
    Type: 8021,
    Journal: invoice.Journal,
    OrderedBy: String(invoice.OrderedBy ?? invoice.InvoiceTo).toLowerCase(),
    InvoiceTo: customerId,
    InvoiceDate: `${args.credit_date}T00:00:00`,
    Description: description,
    Remarks: remarkFor(Number(args.invoice_number)),
    SalesInvoiceLines: planned.map((p) => {
      const line: Row = {
        Item: String(p.line.Item).toLowerCase(),
        Description: p.description,
        Quantity: p.quantity.neg().toNumber(),
        UnitPrice: p.unitPrice,
        VATCode: p.vatCode,
      };
      if (p.line.GLAccount) line.GLAccount = String(p.line.GLAccount).toLowerCase();
      // Hele regel: ook de btw van de factuurregel meesturen. Was die op de factuur afwijkend gezet
      // (een webshop rekent btw over de prijs incl. btw), dan rekent Exact hem anders opnieuw uit.
      if (p.wholeLine) line.VATAmountFC = Number(money(p.vat));
      return line;
    }),
  };
  if (invoice.PaymentCondition) body.PaymentCondition = String(invoice.PaymentCondition).trim();
  if (invoice.Currency) body.Currency = invoice.Currency;
  if (yourRef) body.YourRef = yourRef;

  const res = await ctx.request({ method: "POST", path: `/${divisionOf(ctx)}/salesinvoice/SalesInvoices`, body });
  const createdId = String(res.data?.d?.InvoiceID ?? "").toLowerCase();
  if (!/^[0-9a-f-]{36}$/.test(createdId)) ctx.fail("source_error", "Exact did not return the id of the new credit note; check Sales invoices in Exact before trying again");

  // --- teruglezen en vergelijken
  let back: Awaited<ReturnType<typeof readInvoice>> = null;
  try {
    back = await readInvoice(ctx, createdId);
  } catch {
    back = null;
  }
  if (!back) {
    return { division: await divisionInfo(ctx), created: true, verified: null, invoice_id: createdId, exact_url: salesInvoiceUrl(ctx, createdId), invoices_to_process_url: salesInvoicesToProcessUrl(ctx), preview: plan.preview, notes: ["The credit note was created but could not be read back; check it in Exact (exact_url) before creating it again."] };
  }
  // Exact zet de datum pas bij het verwerken (zie create_sales_invoice_draft): één poging met PUT.
  let dateFix: "not_needed" | "fixed" | "failed" = "not_needed";
  if (headerOut(back.header).invoice_date !== args.credit_date) {
    try {
      await ctx.request({ method: "PUT", path: `/${divisionOf(ctx)}/salesinvoice/SalesInvoices(guid'${createdId}')`, body: { InvoiceDate: `${args.credit_date}T00:00:00` } });
      const again = await readInvoice(ctx, createdId);
      if (again) back = again;
      dateFix = headerOut(back.header).invoice_date === args.credit_date ? "fixed" : "failed";
    } catch {
      dateFix = "failed";
    }
  }
  const lines = back.lines.map(lineOut);
  const header = headerOut(back.header);
  const mismatches: string[] = [];
  if (header.type !== 8021) mismatches.push(`type ${header.type}, expected 8021 (credit note)`);
  if (lines.length !== planned.length) mismatches.push(`line count ${lines.length}, expected ${planned.length}`);
  planned.forEach((p, i) => {
    const l = lines[i];
    if (!l) return;
    if (l.amount_excl_vat !== money(p.net)) mismatches.push(`line ${i + 1} excl. VAT ${l.amount_excl_vat}, expected ${money(p.net)}`);
    if (l.vat_amount !== money(p.vat)) mismatches.push(`line ${i + 1} VAT ${l.vat_amount}, expected ${money(p.vat)}`);
  });
  if (header.total_incl_vat !== plan.preview.total_incl_vat) mismatches.push(`total incl. VAT ${header.total_incl_vat}, expected ${plan.preview.total_incl_vat}`);
  if (header.invoice_date !== args.credit_date) mismatches.push(`date ${header.invoice_date}, expected ${args.credit_date}`);

  return {
    division: await divisionInfo(ctx),
    created: true,
    verified: mismatches.length === 0,
    mismatches,
    invoice_date_fix: dateFix,
    credit_note: { ...header, exact_url: salesInvoiceUrl(ctx, createdId) },
    credits_invoice: plan.preview.credits_invoice,
    invoices_to_process_url: salesInvoicesToProcessUrl(ctx),
    lines,
    preview: plan.preview,
    notes: [
      ...(dateFix === "failed" ? [`Exact did not take over the date ${args.credit_date}: Exact sets the date when the credit note is processed, and until then uses the entry date. Do not use process_sales_credit_note for this credit note: it keeps the date the draft has now. Tell the user to enter ${args.credit_date} when processing it in Exact, and to check the due date.`] : []),
      ...(mismatches.length ? ["Exact calculated this credit note differently from the preview (see mismatches). It is NOT deleted: tell the user to check it in Exact and correct or delete it there."] : []),
      "The credit note is entered in Exact but not processed or sent. Give the user credit_note.exact_url and invoices_to_process_url; they can process and send it there. If the user wants it processed from here (final, without sending), show the draft and call process_sales_credit_note only after an explicit yes; not while there are mismatches. The links work for a person signed in to Exact; you cannot open them.",
      "Matching the credit note against the invoice (afletteren) happens in Exact, not through this function.",
    ],
  };
}
