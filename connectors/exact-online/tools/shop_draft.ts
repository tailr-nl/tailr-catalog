import { check, guid, lines, lookup, lower, matchLines, verified } from "./lib/shop";
import { dayNumber, type Row } from "./lib/exact";

export default async function draft(a: Row, ctx: any) {
  const items = lines(ctx, a);
  check(ctx, typeof a.order_date === "string" && /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(a.order_date)
    && dayNumber(a.order_date.slice(0,10)) !== null && a.order_date.slice(0,10) <= a.invoice_date, "input.order_date");
  check(ctx, (await lookup(ctx, a, "draft.existing")).length === 0, "draft.existing.count");
  const res = await ctx.request({method:"POST", path:"/" + a.division + "/salesinvoice/SalesInvoices", body:{
    Type:8020, Journal:"70", OrderedBy:a.account_id, InvoiceTo:a.account_id, Currency:"EUR",
    YourRef:a.reference, Description:"Bestelling #" + a.reference, OrderDate:a.order_date,
    InvoiceDate:a.invoice_date + "T00:00:00", SalesInvoiceLines:items
  }});
  const invoice_id = lower(res.data?.d?.InvoiceID);
  check(ctx, guid(invoice_id), "draft.response.InvoiceID");
  await verified(ctx, {...a, invoice_id}, 20, "draft");
  await matchLines(ctx, {...a, invoice_id}, "draft");
  return {invoice_id, verified:true};
}
