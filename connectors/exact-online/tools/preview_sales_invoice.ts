import { divisionInfo } from "./lib/exact";
import { planInvoice, type InvoiceArgs } from "./lib/plan";

/**
 * Het voorstel voor een nieuwe verkoopfactuur, zonder iets in Exact te schrijven: regels, btw en
 * totalen zoals create_sales_invoice_draft ze zou aanmaken, met de standaarden uit de laatste factuur.
 */
export default async function previewSalesInvoice(args: InvoiceArgs, ctx: any) {
  const plan = await planInvoice(args, ctx);
  return {
    division: await divisionInfo(ctx),
    created: false,
    preview: plan.preview,
    possible_duplicate: plan.sameDate.length > 0,
    notes: [
      "Nothing was created. Summarise this preview for the user (customer, date, lines, VAT, totals) and call create_sales_invoice_draft with the same input only after a yes.",
      ...(plan.sameDate.length ? ["There is already an unprocessed invoice for this customer on this date (same_date_unprocessed_invoices); create_sales_invoice_draft refuses unless allow_same_date."] : []),
    ],
  };
}
