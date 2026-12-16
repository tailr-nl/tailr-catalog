type Row = Record<string, any>;

const PATH = "/products/shipping_classes";

export default async function ensureCatalogShippingClass(args: Row, ctx: any) {
  const { slug, name } = args;
  if (typeof slug !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 200 ||
      typeof name !== "string" || !name.trim() || name.length > 120) {
    ctx.fail("invalid_input", "Use a catalog shipping class name and slug");
  }

  for (let page = 1; page <= 10; page++) {
    const { data } = await ctx.request({ method: "GET", path: PATH, query: { per_page: 100, page } });
    if (!Array.isArray(data)) ctx.fail("source_error", "WooCommerce did not return shipping classes");
    const bestaande = data.find((term: Row) => term.slug === slug);
    if (bestaande) return { id: bestaande.id, slug: bestaande.slug, name: bestaande.name };
    if (data.length < 100) {
      const { data: term } = await ctx.request({ method: "POST", path: PATH, body: { slug, name: name.trim() } });
      if (term?.slug !== slug || !Number.isInteger(term?.id)) {
        ctx.fail("source_error", "WooCommerce did not confirm the requested shipping class");
      }
      return { id: term.id, slug: term.slug, name: term.name };
    }
  }
  ctx.fail("source_error", "WooCommerce has more shipping classes than can be checked in one request");
}
