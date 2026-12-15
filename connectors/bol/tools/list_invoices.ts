import { dateOf, dayOf, get, num, type Row } from "./lib/bol";

function amountOf(a: Row | undefined): number | null {
  return num(a?.amount ?? a?.value);
}

/**
 * Facturen van bol over een periode (standaard de afgelopen vier weken, hooguit 31 dagen):
 * per factuur het nummer, soort, datum, periode en bedragen. Een negatief payable_amount
 * betekent dat bol aan de winkel betaalt.
 */
export default async function listInvoices(args: Row, ctx: any) {
  const query: Row = {};
  const hasStart = args.start_date !== undefined && args.start_date !== null && args.start_date !== "";
  const hasEnd = args.end_date !== undefined && args.end_date !== null && args.end_date !== "";
  if (hasStart !== hasEnd) ctx.fail("invalid_input", "Give start_date and end_date together, or neither (the last four weeks)");
  if (hasStart) {
    const start = dateOf(ctx, args.start_date, "start_date");
    const end = dateOf(ctx, args.end_date, "end_date");
    const days = (Date.parse(end + "T00:00:00Z") - Date.parse(start + "T00:00:00Z")) / 86_400_000;
    if (days < 0) ctx.fail("invalid_input", "end_date is before start_date");
    if (days > 31) ctx.fail("invalid_input", "bol gives invoices over at most 31 days at a time; split the period");
    query["period-start-date"] = start;
    query["period-end-date"] = end;
  }
  const data = await get(ctx, "/retailer/invoices", query);
  const items: Row[] = Array.isArray(data.invoiceListItems) ? data.invoiceListItems : [];
  const invoices = items.map((i) => {
    const t: Row = i.legalMonetaryTotal ?? {};
    return {
      invoice_id: i.invoiceId ?? null,
      type: i.invoiceType ?? null,
      issue_date: dayOf(i.issueDate),
      period: { start: dayOf(i.invoicePeriod?.startDate), end: dayOf(i.invoicePeriod?.endDate) },
      currency: t.payableAmount?.currencyID ?? t.lineExtensionAmount?.currencyID ?? null,
      amount_excl_vat: amountOf(t.taxExclusiveAmount),
      amount_incl_vat: amountOf(t.taxInclusiveAmount),
      line_total: amountOf(t.lineExtensionAmount),
      payable_amount: amountOf(t.payableAmount),
      json_available: Array.isArray(i.invoiceMediaTypes?.availableMediaTypes) ? i.invoiceMediaTypes.availableMediaTypes.some((m: string) => /json/.test(m)) : null,
      specification_json_available: Array.isArray(i.specificationMediaTypes?.availableMediaTypes)
        ? i.specificationMediaTypes.availableMediaTypes.some((m: string) => /json/.test(m))
        : null,
    };
  });
  invoices.sort((a, b) => String(b.issue_date ?? "").localeCompare(String(a.issue_date ?? "")));
  return { period: data.period ?? null, count: invoices.length, invoices };
}
