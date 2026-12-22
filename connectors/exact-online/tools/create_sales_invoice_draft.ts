import { divisionInfo, divisionOf, money, salesInvoicesToProcessUrl, salesInvoiceUrl, type Row } from "./lib/exact";
import { headerOut, lineOut, readInvoice } from "./lib/sales";
import { sameGuid } from "./lib/shop";
import { planInvoice, type InvoiceArgs } from "./lib/plan";

/**
 * Een verkoopfactuur klaarzetten in Exact, zonder haar te verwerken of te versturen.
 *
 * - Hetzelfde voorstel als preview_sales_invoice (lib/plan), daarna één POST op SalesInvoices met de
 *   regels erin. Exact geeft een nieuwe factuur status 20 (open, nog niet verwerkt). Verwerken gebeurt
 *   pas bij printen of versturen (PrintedSalesInvoices); dat doet deze functie nooit
 *   (definitief verwerken: process_sales_invoice).
 * - Leest de factuur terug en vergelijkt met het voorstel. Verwijdert nooit iets: wijkt Exact af, dan
 *   meldt de functie dat (verified: false) en kijkt de gebruiker de factuur na in Exact.
 */
export default async function createSalesInvoiceDraft(args: InvoiceArgs, ctx: any) {
  const plan = await planInvoice(args, ctx);
  const { planned, accountId, journal, paymentCondition, currency, description, yourRef, possibleDuplicates } = plan;
  if (possibleDuplicates.length > 0 && !(args.allow_possible_duplicate || args.allow_same_date)) {
    const list = possibleDuplicates.map((d) => `${d.invoice_number ?? "no number"} (${d.invoice_date_in_exact}, ${d.total_incl_vat}, same ${d.matched_on.join(" and ")})`).join("; ");
    ctx.fail("conflict", `possible_duplicate: this customer already has an unprocessed invoice that may be the same: ${list}. Exact shows the entry date until an invoice is processed. Show these to the user; set allow_possible_duplicate only if the user wants another invoice anyway.`);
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
      ...(p.glAccountId ? { GLAccount: p.glAccountId } : {}),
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
    return { division: await divisionInfo(ctx), created: true, verified: null, invoice_id: createdId, exact_url: salesInvoiceUrl(ctx, createdId), invoices_to_process_url: salesInvoicesToProcessUrl(ctx), preview: plan.preview, notes: ["The invoice was created but could not be read back; check it in Exact (exact_url) before creating it again."] };
  }
  // Volgens de API-documentatie is InvoiceDate bij het invoeren gelijk aan de invoerdatum en zet je
  // hem bij het printen (verwerken). De POST neemt hem dus niet over. Eén PUT met alleen InvoiceDate
  // als poging; werkt die niet, dan zet de gebruiker de datum bij het verwerken in Exact.
  let dateFix: "not_needed" | "fixed" | "failed" = "not_needed";
  if (headerOut(back.header).invoice_date !== args.invoice_date) {
    try {
      await ctx.request({ method: "PUT", path: `/${divisionOf(ctx)}/salesinvoice/SalesInvoices(guid'${createdId}')`, body: { InvoiceDate: `${args.invoice_date}T00:00:00` } });
      const again = await readInvoice(ctx, createdId);
      if (again) back = again;
      dateFix = headerOut(back.header).invoice_date === args.invoice_date ? "fixed" : "failed";
    } catch {
      dateFix = "failed";
    }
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
    if (p.glAccountId && !sameGuid(back!.lines[i]!.GLAccount, p.glAccountId)) mismatches.push(`line ${i + 1} revenue account ${l.gl_account_description ?? "unknown"}, expected ${p.revenueAccount!.code} ${p.revenueAccount!.description ?? ""}`.trim());
  });
  if (header.total_incl_vat !== plan.preview.total_incl_vat) mismatches.push(`total incl. VAT ${header.total_incl_vat}, expected ${plan.preview.total_incl_vat}`);
  if (header.invoice_date !== args.invoice_date) mismatches.push(`invoice date ${header.invoice_date}, expected ${args.invoice_date}`);

  return {
    division: await divisionInfo(ctx),
    created: true,
    verified: mismatches.length === 0,
    mismatches,
    invoice_date_fix: dateFix,
    invoice: { ...header, exact_url: salesInvoiceUrl(ctx, createdId) },
    invoices_to_process_url: salesInvoicesToProcessUrl(ctx),
    lines,
    preview: plan.preview,
    notes: [
      ...(dateFix === "failed" ? [`Exact did not take over the invoice date ${args.invoice_date}: Exact sets the invoice date when the invoice is processed (printed or sent), and until then uses the entry date. Do not use process_sales_invoice for this invoice: it keeps the date the draft has now. Tell the user to process it in Exact with ${args.invoice_date} as the invoice date, and to check the due date, which Exact calculated from the entry date.`] : []),
      ...(mismatches.length ? ["Exact calculated this invoice differently from the preview (see mismatches). It is NOT deleted: tell the user to check it in Exact and correct or delete it there."] : []),
      "The invoice is entered in Exact but not processed or sent. Give the user invoice.exact_url (this invoice) and invoices_to_process_url (all entered, unprocessed invoices, where they print or send them); they can process or send it there and choose the layout at that moment. If the user wants it processed from here (final, without sending), show the draft and call process_sales_invoice only after an explicit yes; not while there are mismatches. The links work for a person signed in to Exact; you cannot open them.",
      "Processed invoices cannot be changed anymore.",
    ],
  };
}
