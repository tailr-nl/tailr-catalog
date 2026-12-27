import { collect, divisionInfo, GUID, salesInvoicesToProcessUrl, salesInvoiceUrl, type Row } from "./lib/exact";
import { findAccount, headerOut, INVOICE_FIELDS, lineOut, readInvoice, weeksOfMonth } from "./lib/sales";

/**
 * Eén verkoopfactuur met al haar regels: op factuurnummer of id (een concept), of de laatste factuur van een klant.
 * Optioneel de ISO-weken van een maand (maandag in die maand), om weekregels door te tellen.
 */
export default async function getSalesInvoice(
  args: { invoice_number?: number; invoice_id?: string; account_code?: string; account_id?: string; weeks_for_month?: string },
  ctx: any,
) {
  let header: Row | null = null;
  let picked = "";
  if (args.invoice_number !== undefined && args.invoice_number !== null) {
    const n = Number(args.invoice_number);
    if (!Number.isInteger(n) || n < 1 || n > 2147483647) ctx.fail("invalid_input", "invoice_number must be a positive whole number");
    const r = await collect(ctx, "salesinvoice/SalesInvoices", INVOICE_FIELDS, `InvoiceNumber eq ${n}`, { maxRows: 5, maxPages: 1 });
    if (r.items.length === 0) ctx.fail("not_found", "No sales invoice with that number");
    if (r.items.length > 1) ctx.fail("invalid_input", "More than one sales invoice has that number");
    header = r.items[0]!;
    picked = "invoice_number";
  } else if (args.invoice_id !== undefined && args.invoice_id !== null && args.invoice_id !== "") {
    const id = String(args.invoice_id).trim().toLowerCase();
    if (!GUID.test(id)) ctx.fail("invalid_input", "invoice_id must be the id (GUID) of a sales invoice or credit note");
    header = { InvoiceID: id };
    picked = "invoice_id";
  } else {
    const account = await findAccount(ctx, args);
    // Laatste factuur van de klant: hoogste factuurdatum, daarna hoogste nummer. Concepten zonder nummer tellen mee.
    const r = await collect(ctx, "salesinvoice/SalesInvoices", INVOICE_FIELDS, `InvoiceTo eq guid'${String(account.ID).toLowerCase()}' and Type eq 8020`, { maxRows: 2000, maxPages: 40 });
    if (r.items.length === 0) ctx.fail("not_found", `No sales invoices for customer ${account.Code}`);
    const sorted = [...r.items].sort((a, b) => {
      const da = String(a.InvoiceDate ?? ""), db = String(b.InvoiceDate ?? "");
      const ta = Number(/\d+/.exec(da)?.[0] ?? 0), tb = Number(/\d+/.exec(db)?.[0] ?? 0);
      return tb - ta || (b.InvoiceNumber ?? 0) - (a.InvoiceNumber ?? 0);
    });
    header = sorted[0]!;
    picked = "last_invoice_of_customer";
  }

  const full = await readInvoice(ctx, String(header!.InvoiceID).toLowerCase());
  if (!full) ctx.fail("not_found", picked === "invoice_id" ? "No sales invoice with that id" : "The invoice could not be read back");

  let weeks = null;
  if (args.weeks_for_month !== undefined && args.weeks_for_month !== null && args.weeks_for_month !== "") {
    weeks = weeksOfMonth(String(args.weeks_for_month));
    if (!weeks) ctx.fail("invalid_input", "weeks_for_month must be YYYY-MM");
  }

  const h = full!.header;
  // De relatiecode: die herkent de gebruiker, en process_sales_invoice en process_sales_credit_note vragen hem
  let customerCode: string | null = null;
  try {
    customerCode = (await findAccount(ctx, { account_id: String(h.InvoiceTo) })).Code ?? null;
  } catch {
    customerCode = null;
  }
  return {
    division: await divisionInfo(ctx),
    picked_by: picked,
    invoice: {
      ...headerOut(h),
      customer: { id: h.InvoiceTo ?? null, code: customerCode, name: h.InvoiceToName ?? null },
      ordered_by: { id: h.OrderedBy ?? null, name: h.OrderedByName ?? null },
      description: h.Description ?? null,
      remarks: h.Remarks ?? null,
      exact_url: salesInvoiceUrl(ctx, String(h.InvoiceID ?? "")),
    },
    invoices_to_process_url: salesInvoicesToProcessUrl(ctx),
    lines: full!.lines.map(lineOut),
    lines_complete: full!.complete,
    weeks_for_month: weeks ? { month: args.weeks_for_month, rule: "ISO weeks whose Monday falls in this month", weeks } : null,
    notes: [
      "Amounts are in the invoice currency. total_incl_vat = total_excl_vat + vat_amount, as Exact calculated them.",
      "status_label open_not_processed: entered but not yet processed (printed/sent) in Exact; processed invoices cannot be changed.",
      "exact_url opens this invoice in Exact and invoices_to_process_url the list of entered, unprocessed invoices (Sales > Invoices > Print), for a person signed in to Exact in their browser. Give these links to the user; you cannot open them.",
    ],
  };
}
