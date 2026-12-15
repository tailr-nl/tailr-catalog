import type { Row } from "./bol";

/** Redenen waarom een aanbieding niet te koop is, per land (Offer API v11). */
export function shapeReasons(data: Row): Row {
  const countries: Row[] = Array.isArray(data.countries) ? data.countries : [];
  return {
    offer_id: data.offerId ?? null,
    countries: countries.map((c) => ({
      country: c.countryCode ?? null,
      reasons: (Array.isArray(c.reasons) ? c.reasons : []).map((r: Row) => {
        const out: Row = { category: r.category ?? null, code: r.code ?? null, description: r.description ?? null };
        if (Array.isArray(r.missingAttributes) && r.missingAttributes.length) {
          out.missing_attributes = r.missingAttributes.map((a: Row) => a?.name).filter(Boolean);
        }
        return out;
      }),
    })),
  };
}
