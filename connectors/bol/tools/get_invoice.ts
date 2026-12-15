import { dayOf, get, invoiceIdOf, num, ubl, type Row } from "./lib/bol";

/**
 * Eén factuur van bol, uit het UBL-formaat (JSON) compact gemaakt: nummer, datum, periode,
 * totalen en per factuurregel de soort (bijv. TURNOVER, COMMISSION), de omschrijving, het
 * bedrag zonder btw, het btw-percentage en het btw-bedrag. De adressen van bol en de winkel
 * laat de functie weg.
 */
export default async function getInvoice(args: Row, ctx: any) {
  const id = invoiceIdOf(ctx, args.invoice_id);
  const d = await get(ctx, `/retailer/invoices/${id}`, undefined);
  const lines: Row[] = (Array.isArray(d.InvoiceLine) ? d.InvoiceLine : []).map((l: Row) => {
    const tax: Row = Array.isArray(l.TaxTotal) ? l.TaxTotal[0] ?? {} : l.TaxTotal ?? {};
    const category: Row = Array.isArray(l.Item?.ClassifiedTaxCategory) ? l.Item.ClassifiedTaxCategory[0] ?? {} : {};
    return {
      id: ubl(l.ID),
      type: ubl(l.Item?.Name),
      description: ubl(l.Item?.Description),
      quantity: num(ubl(l.InvoicedQuantity)),
      amount_excl_vat: num(ubl(l.LineExtensionAmount)),
      vat_percent: num(ubl(category.Percent)),
      vat_amount: num(ubl(tax.TaxAmount)),
    };
  });
  const t: Row = d.LegalMonetaryTotal ?? {};
  const taxTotal: Row = Array.isArray(d.TaxTotal) ? d.TaxTotal[0] ?? {} : d.TaxTotal ?? {};
  const period: Row = Array.isArray(d.InvoicePeriod) ? d.InvoicePeriod[0] ?? {} : d.InvoicePeriod ?? {};
  return {
    invoice_id: ubl(d.ID) ?? id,
    issue_date: dayOf(ubl(d.IssueDate)),
    type_code: ubl(d.InvoiceTypeCode),
    currency: ubl(d.DocumentCurrencyCode),
    period: d.period ?? (period.StartDate ? `${dayOf(ubl(period.StartDate))}/${dayOf(ubl(period.EndDate))}` : null),
    retailer: ubl(d.AccountingCustomerParty?.Party?.PartyName?.[0]?.Name),
    totals: {
      line_total: num(ubl(t.LineExtensionAmount)),
      amount_excl_vat: num(ubl(t.TaxExclusiveAmount)),
      amount_incl_vat: num(ubl(t.TaxInclusiveAmount)),
      payable_amount: num(ubl(t.PayableAmount)),
      vat_amount: num(ubl(taxTotal.TaxAmount)),
    },
    line_count: lines.length,
    lines,
  };
}
