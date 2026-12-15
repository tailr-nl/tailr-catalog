import { EO_V1, get, intIn, type Row } from "./lib/bol";

/**
 * Economische operatoren van de winkel (Economic Operators API v1), voor de keuze bij een
 * aanbieding. Alleen id, naam, status, eigen referentie en land: adres en contactgegevens
 * (e-mail, telefoon) blijven weg.
 */
export default async function listEconomicOperators(args: Row, ctx: any) {
  const query: Row = {
    page: intIn(ctx, args.page, "page", 1, 10000, 1),
    "page-size": intIn(ctx, args.page_size, "page_size", 25, 100, 100),
  };
  if (args.name !== undefined && args.name !== null && args.name !== "") {
    const name = String(args.name).trim();
    if (!name || name.length > 100) ctx.fail("invalid_input", "name must be 1 to 100 characters");
    query.name = name;
  }
  const data = await get(ctx, "/retailer/economic-operators", query, EO_V1);
  const ops: Row[] = Array.isArray(data.operators) ? data.operators : [];
  const page: Row = data.page ?? {};
  const pages = Number(page.numberOfPages ?? 0);
  return {
    count: ops.length,
    total: page.totalCount ?? ops.length,
    operators: ops.map((o) => ({
      economic_operator_id: o.id ?? null,
      name: o.name ?? null,
      status: o.status ?? null,
      external_reference: o.externalReference ?? null,
      country: o.address?.country ?? null,
    })),
    next_page: pages > Number(query.page) ? Number(query.page) + 1 : null,
  };
}
