// Alleen gekozen velden: een veld dat Mollie later toevoegt, komt niet vanzelf mee.
const FIELDS = [
  "resource", "id", "mode", "testmode", "profileId", "invoiceNumber", "status", "isEInvoice", "eInvoiceStatus",
  "vatScheme", "vatMode", "paymentTerm", "customerId", "mandateId",
  "amountDue", "subtotalAmount", "totalAmount", "totalVatAmount", "discountedSubtotalAmount",
  "createdAt", "issuedAt", "paidAt", "dueAt",
];
/** Mollie noemt de lijst "invoices"; de andere twee namen accepteren we ook. */
const LISTS = ["invoices", "sales_invoices", "sales-invoices"];

export default async function listSalesInvoices(args: any, ctx: any) {
  if (args.testmode !== undefined && typeof args.testmode !== "boolean") {
    ctx.fail("invalid_input", "testmode must be a boolean");
  }
  const query: Record<string, string | number> = {};
  if (args.from) query.from = args.from;
  if (args.limit !== undefined) query.limit = args.limit;
  if (args.testmode !== undefined) query.testmode = String(args.testmode);
  const headers = args.idempotency_key ? { "idempotency-key": args.idempotency_key } : {};
  const { data } = await ctx.request({ method: "GET", path: "/sales-invoices", query, headers });
  const name = LISTS.find((key) => Array.isArray(data?._embedded?.[key]));
  if (!name) ctx.fail("source_error", "Mollie returned an unexpected list of sales invoices");
  const invoices = data._embedded[name!].map((invoice: any) =>
    Object.fromEntries(FIELDS.filter((key) => invoice?.[key] !== undefined).map((key) => [key, invoice[key]])));
  const links = Object.fromEntries(["self", "previous", "next"].filter((key) => data._links?.[key] !== undefined).map((key) => [key, data._links[key]]));
  return { count: data.count, _embedded: { [name!]: invoices }, _links: links };
}
