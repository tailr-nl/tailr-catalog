import { appList, type ListArgs } from "./lib/lists";

/** Verkoopfacturen voor een app, met eigen velden en filter. De AI gebruikt search_sales_invoices. */
export default (args: ListArgs, ctx: any) => appList(ctx, "salesinvoice/SalesInvoices", args);
