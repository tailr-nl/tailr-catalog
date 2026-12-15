type Row = Record<string, any>;

/**
 * Productreviews uit de winkel (GET /products/reviews), nieuwste eerst. Per review alleen id, product,
 * sterren, de tekst zonder HTML, datum, geverifieerde koper en status. Nooit naam, e-mailadres of avatar
 * van de schrijver: die laat de functie weg, ook als de winkel ze geeft.
 *
 * Het totaal komt uit de kop X-WP-Total (en X-WP-TotalPages), zodat de afnemer weet of hij alles heeft.
 */

const STATUSES = ["approved", "hold", "spam", "trash", "all"];
const MAX_PRODUCTS = 100;
const MAX_TEXT = 5000;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#039": "'" };

/** HTML naar platte tekst: tags eruit, eenvoudige entiteiten terug, witruimte samen, ingekort. */
export function plainText(html: unknown): string {
  if (typeof html !== "string") return "";
  const text = html
    .replace(/<\s*(br|\/p|\/div|\/li)\b[^>]*>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+|#039);/gi, (m, e: string) => {
      const k = e.toLowerCase();
      if (ENTITIES[k] !== undefined) return ENTITIES[k];
      if (k.startsWith("#x")) return safeChar(parseInt(k.slice(2), 16), m);
      if (k.startsWith("#")) return safeChar(parseInt(k.slice(1), 10), m);
      return m;
    })
    .replace(/[ \t\r\f\v]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return text.slice(0, MAX_TEXT);
}

function safeChar(code: number, fallback: string): string {
  if (!Number.isInteger(code) || code < 32 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return fallback;
  return String.fromCodePoint(code);
}

function wholeNumber(ctx: any, value: unknown, name: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) ctx.fail("invalid_input", `${name} must be a whole number from ${min} to ${max}`);
  return value as number;
}

function header(res: Row, name: string): number | null {
  const h = res?.headers ?? {};
  const raw = h[name] ?? h[name.toLowerCase()] ?? h[name.toUpperCase()];
  const n = Number(Array.isArray(raw) ? raw[0] : raw);
  return raw !== undefined && raw !== null && raw !== "" && Number.isInteger(n) && n >= 0 ? n : null;
}

export default async function listProductReviews(args: Row, ctx: any) {
  const query: Row = {};

  if (args.product !== undefined && args.product !== null) {
    const list = Array.isArray(args.product) ? args.product : [args.product];
    if (!list.length) ctx.fail("invalid_input", "product must be a product id or a non-empty list of ids");
    if (list.length > MAX_PRODUCTS) ctx.fail("invalid_input", `product has ${list.length} ids; at most ${MAX_PRODUCTS}`);
    const ids = [...new Set(list.map((p: unknown, i: number) => wholeNumber(ctx, p, Array.isArray(args.product) ? `product[${i}]` : "product", 1, 2_000_000_000)))];
    query.product = ids.join(",");
  }

  const status = args.status === undefined || args.status === null ? "approved" : args.status;
  if (typeof status !== "string" || !STATUSES.includes(status)) ctx.fail("invalid_input", `status must be one of ${STATUSES.join(", ")}`);
  query.status = status;

  const perPage = args.per_page === undefined || args.per_page === null ? 20 : wholeNumber(ctx, args.per_page, "per_page", 1, 100);
  const page = args.page === undefined || args.page === null ? 1 : wholeNumber(ctx, args.page, "page", 1, 10_000);
  query.per_page = perPage;
  query.page = page;
  query.orderby = "date_gmt";
  query.order = "desc";

  const res = await ctx.request({ method: "GET", path: "/products/reviews", query });
  const rows: Row[] = Array.isArray(res?.data) ? res.data : [];

  const reviews = rows.map((r) => ({
    id: Number.isInteger(r?.id) ? r.id : null,
    product_id: Number.isInteger(r?.product_id) ? r.product_id : null,
    product_name: typeof r?.product_name === "string" ? plainText(r.product_name).slice(0, 300) : null,
    rating: typeof r?.rating === "number" && Number.isFinite(r.rating) ? r.rating : null,
    review: plainText(r?.review),
    date_created: typeof r?.date_created === "string" ? r.date_created : null,
    verified: r?.verified === true,
    status: typeof r?.status === "string" ? r.status : null,
  }));

  const total = header(res, "X-WP-Total");
  const totalPages = header(res, "X-WP-TotalPages");
  const complete = totalPages !== null ? page >= totalPages : total !== null ? (page - 1) * perPage + reviews.length >= total : reviews.length < perPage;

  return { reviews, total, total_pages: totalPages, page, per_page: perPage, complete };
}
