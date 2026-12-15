import { fetchBrands } from "./lib/brands";

type Row = Record<string, any>;

/**
 * De productmerken van de winkel (WooCommerce 9.6+, Producten > Merken), op naam.
 * Optioneel `search`: alleen merken waarvan naam of slug die tekst bevat (zoals WooCommerce zoekt).
 * Antwoord: { brands: [{ id, name, slug, count }], complete }; count = aantal producten met dit merk.
 */
export default async function listBrands(args: Row, ctx: any) {
  let search: string | undefined;
  if (args.search !== undefined && args.search !== null) {
    if (typeof args.search !== "string") ctx.fail("invalid_input", "search must be text");
    search = args.search.trim() || undefined;
    if (search && search.length > 100) ctx.fail("invalid_input", "search is too long: at most 100 characters");
  }
  const { rows, complete } = await fetchBrands(ctx, search, 5);
  return {
    brands: rows.map((b) => ({
      id: Number(b?.id),
      name: typeof b?.name === "string" ? b.name : "",
      slug: typeof b?.slug === "string" ? b.slug : "",
      count: Number.isInteger(b?.count) ? b.count : 0,
    })),
    complete,
  };
}
