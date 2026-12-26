import { appList, has, type ListArgs } from "./lib/lists";

/** Relaties voor de AI: vaste keuze aan velden, in de vraag en in het antwoord, zonder contactgegevens. */
const FIELDS = [
  "ID", "Code", "Name", "City", "Country", "Status", "Type", "IsSupplier", "IsSales", "IsPurchase", "IsReseller", "Blocked", "Division", "SearchCode",
  "Classification1", "Classification2", "PaymentConditionSales", "PaymentConditionPurchase", "SalesCurrency", "PurchaseCurrency", "SalesVATCode", "PurchaseVATCode",
  "GLAccountSales", "GLAccountPurchase", "StartDate", "EndDate", "Created", "Modified",
];
const DEFAULT = "ID,Code,Name,City,Country,Status,IsSupplier";
// Exact kent veldnamen in elke schrijfwijze, dus hoofdletters tellen hier niet mee
const NOT_IN_FILTER = /Email|Phone|Fax|BankAccounts|AddressLine|Postcode|Remarks|VATNumber|ChamberOfCommerce|MainContact|Latitude|Longitude|Website/i;

export default async function searchAccounts(args: ListArgs, ctx: any) {
  const list = (value: unknown) => String(value).split(",").map((s) => s.trim());
  const select = has(args.select) ? list(args.select) : DEFAULT.split(",");
  if (!select.every((f) => FIELDS.includes(f))) ctx.fail("invalid_input", `select: only ${FIELDS.join(", ")}`);
  if (has(args.orderby) && !list(args.orderby).every((s) => FIELDS.includes(s.replace(/ (?:asc|desc)$/, "")))) ctx.fail("invalid_input", "orderby: a field from select, optionally followed by asc or desc");
  if (has(args.filter) && (String(args.filter).length > 1000 || NOT_IN_FILTER.test(String(args.filter)))) ctx.fail("invalid_input", "filter: at most 1000 characters, and not on email, phone, address, bank, VAT or registration details");

  const data: any = await appList(ctx, "crm/Accounts", { ...args, select: select.join(",") });
  // Exact geeft de regels als d of als d.results; alleen de gevraagde velden gaan door
  const rows: any[] | undefined = Array.isArray(data?.d) ? data.d : data?.d?.results;
  if (!Array.isArray(rows)) ctx.fail("source_error", "Exact returned no list of accounts");
  // Een volle lijst kan zijn afgekapt, ook als Exact geen volgende bladzijde noemt
  const complete = !data.d.__next && rows!.length < Math.min(Number(args.top) || 60, 60);
  return { accounts: rows!.map((row) => Object.fromEntries(select.map((f) => [f, row?.[f] ?? null]))), complete };
}
