type Row = Record<string, any>;

/** Merken van WooCommerce (9.6+): taxonomie product_brand, REST /products/brands. */

export type Brand = { id: number; name: string; slug: string };

export const brandOf = (b: Row): Brand => ({
  id: Number(b?.id),
  name: typeof b?.name === "string" ? b.name : "",
  slug: typeof b?.slug === "string" ? b.slug : "",
});

export function noBrands(e: any): boolean {
  return e?.status === 404 && (e?.data?.code === "rest_no_route" || e?.data?.code === undefined);
}

/** Alle merken die bij de zoekterm passen (of alle), bladzijde voor bladzijde. */
export async function fetchBrands(ctx: any, search: string | undefined, maxPages: number) {
  const out: Row[] = [];
  let complete = true;
  for (let page = 1; ; page++) {
    const query: Row = { per_page: 100, page, orderby: "name", order: "asc", hide_empty: false };
    if (search) query.search = search;
    let res: any;
    try {
      res = await ctx.request({ method: "GET", path: "/products/brands", query });
    } catch (e: any) {
      if (noBrands(e)) ctx.fail("not_found", "This shop has no product brands (WooCommerce 9.6 or later, Products > Brands)");
      throw e;
    }
    const rows = Array.isArray(res?.data) ? res.data : [];
    out.push(...rows);
    const pages = Number(res?.headers?.["x-wp-totalpages"] ?? res?.headers?.["X-WP-TotalPages"]);
    const more = Number.isFinite(pages) && pages > 0 ? page < pages : rows.length === 100;
    if (!more) break;
    if (page >= maxPages) {
      complete = false;
      break;
    }
  }
  return { rows: out, complete };
}
