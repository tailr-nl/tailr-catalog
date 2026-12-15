import { V11, boolOf, eanOf, get, intIn, type Row } from "./lib/bol";
import { shapeOffer } from "./lib/offers";

const CURSOR = /^[A-Za-z0-9_=+\/.-]{1,2000}$/;
const DATETIME = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/;

/**
 * Aanbiedingen van de winkel bij bol (Offer API v11), één pagina per aanroep: per aanbieding
 * offerId, EAN, eigen referentie, prijs, voorraad, levering en per land of hij te koop is.
 * Filter op EAN's, referentie, te koop of gewijzigd sinds. Blader met next_cursor.
 */
export default async function listOffers(args: Row, ctx: any) {
  const query: Row = { "page-size": intIn(ctx, args.page_size, "page_size", 1, 100, 50) };
  if (args.ean !== undefined && args.ean !== null && args.ean !== "") {
    const list = Array.isArray(args.ean) ? args.ean : String(args.ean).split(",");
    const eans = list.map((e: unknown) => String(e).trim()).filter(Boolean);
    if (!eans.length || eans.length > 50) ctx.fail("invalid_input", "ean takes 1 to 50 EANs");
    query.eans = eans.map((e: string) => eanOf(ctx, e));
  }
  if (args.reference !== undefined && args.reference !== null && args.reference !== "") {
    const ref = String(args.reference).trim();
    if (!ref || ref.length > 100) ctx.fail("invalid_input", "reference must be 1 to 100 characters");
    query.reference = ref;
  }
  const forSale = boolOf(ctx, args.for_sale, "for_sale");
  if (forSale !== undefined) query["for-sale"] = forSale;
  if (args.modified_since !== undefined && args.modified_since !== null && args.modified_since !== "") {
    const s = String(args.modified_since).trim();
    if (!DATETIME.test(s) || Number.isNaN(Date.parse(s.length === 10 ? s + "T00:00:00Z" : s))) {
      ctx.fail("invalid_input", "modified_since must be a date or date-time in ISO 8601, e.g. 2026-12-01T00:00:00Z");
    }
    query["last-modified-date-time"] = s.length === 10 ? `${s}T00:00:00Z` : s;
  }
  if (args.cursor !== undefined && args.cursor !== null && args.cursor !== "") {
    if (typeof args.cursor !== "string" || !CURSOR.test(args.cursor)) ctx.fail("invalid_input", "cursor must be the next_cursor from the previous answer");
    query.cursor = args.cursor;
  }
  const data = await get(ctx, "/retailer/offers", query, V11);
  const offers: Row[] = Array.isArray(data.offers) ? data.offers : [];
  return {
    count: offers.length,
    offers: offers.map(shapeOffer),
    next_cursor: data.page?.nextCursor ?? null,
  };
}
