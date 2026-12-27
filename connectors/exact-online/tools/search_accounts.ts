import { appList, has, type ListArgs } from "./lib/lists";

/**
 * Relaties voor de AI: vaste keuze aan velden, in de vraag en in het antwoord, zonder contactgegevens.
 * Naam, plaats en zoekcode zijn in het manifest gemarkeerd (privacy); het ID gaat altijd mee, want daar
 * hoort de schuilnaam bij.
 */
const FIELDS = [
  "ID", "Code", "Name", "City", "Country", "Status", "Type", "IsSupplier", "IsSales", "IsPurchase", "IsReseller", "Blocked", "Division", "SearchCode",
  "Classification1", "Classification2", "PaymentConditionSales", "PaymentConditionPurchase", "SalesCurrency", "PurchaseCurrency", "SalesVATCode", "PurchaseVATCode",
  "GLAccountSales", "GLAccountPurchase", "StartDate", "EndDate", "Created", "Modified",
];
/** Gelijk aan privacy.maxRecords in het manifest */
const MAX = 50;
const DEFAULT = "ID,Code,Name,City,Country,Status,IsSupplier";
// Exact kent veldnamen in elke schrijfwijze, dus hoofdletters tellen hier niet mee
const NOT_IN_FILTER = /Email|Phone|Fax|BankAccounts|AddressLine|Postcode|Remarks|VATNumber|ChamberOfCommerce|MainContact|Latitude|Longitude|Website/i;

/** Een tekst tussen aanhalingstekens is een zoekwoord, geen veld: 'smartphone' mag, het veld Phone niet. */
const fieldsOf = (filter: string) => filter.replace(/'(?:[^']|'')*'/g, "''");

export default async function searchAccounts(args: ListArgs, ctx: any) {
  const list = (value: unknown) => String(value).split(",").map((s) => s.trim());
  const select = has(args.select) ? list(args.select) : DEFAULT.split(",");
  if (!select.every((f) => FIELDS.includes(f))) ctx.fail("invalid_input", `select: only ${FIELDS.join(", ")}`);
  if (!select.includes("ID")) select.unshift("ID");
  const top = has(args.top) ? Number(args.top) : MAX;
  if (!Number.isInteger(top) || top < 1) ctx.fail("invalid_input", "top must be a positive whole number");
  const limit = Math.min(top, MAX);
  if (has(args.orderby) && !list(args.orderby).every((s) => FIELDS.includes(s.replace(/ (?:asc|desc)$/, "")))) ctx.fail("invalid_input", "orderby: a field from select, optionally followed by asc or desc");
  if (has(args.filter) && (String(args.filter).length > 1000 || NOT_IN_FILTER.test(fieldsOf(String(args.filter))))) ctx.fail("invalid_input", "filter: at most 1000 characters, and not on email, phone, address, bank, VAT or registration details");

  const data: any = await appList(ctx, "crm/Accounts", { ...args, select: select.join(","), top: limit });
  // Exact geeft de regels als d of als d.results; alleen de gevraagde velden gaan door
  const rows: any[] | undefined = Array.isArray(data?.d) ? data.d : data?.d?.results;
  if (!Array.isArray(rows)) ctx.fail("source_error", "Exact returned no list of accounts");
  // Een volle lijst kan zijn afgekapt, ook als Exact geen volgende bladzijde noemt
  const complete = !data.d.__next && rows!.length < limit;
  return { accounts: rows!.slice(0, limit).map((row) => Object.fromEntries(select.map((f) => [f, row?.[f] ?? null]))), complete };
}
