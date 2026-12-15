type Row = Record<string, any>;

/**
 * Gedeeld door get_product en update_product_image_alt. De route `kph/productfotos` (onder wc/v3, zodat de
 * WooCommerce-sleutel geldt) komt uit een plug-in van de shop, niet uit WooCommerce: WordPress' eigen
 * /wp/v2/media is met een WooCommerce-sleutel niet bereikbaar. Zie de README voor wat de route moet geven.
 */

export const PHOTOS_PATH = "/kph/productfotos";

/** Wat de route per foto geeft, als Engelse velden. Onbekend of ongeldig = null. */
export interface PhotoInfo {
  width: number | null;
  height: number | null;
  mime_type: string | null;
  filesize: number | null;
}

const count = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null);

export function photoInfo(foto: Row): PhotoInfo {
  return {
    width: count(foto?.breedte),
    height: count(foto?.hoogte),
    mime_type: typeof foto?.mime_type === "string" && /^[a-z]+\/[a-z0-9.+-]+$/i.test(foto.mime_type) ? foto.mime_type.slice(0, 100) : null,
    filesize: count(foto?.bestandsgrootte),
  };
}

/** De foto's uit een antwoord van de route, per bijlage-id. */
export function photosById(data: Row): Map<number, Row> {
  const out = new Map<number, Row>();
  for (const f of Array.isArray(data?.fotos) ? data.fotos : []) {
    if (f && Number.isInteger(f.id)) out.set(f.id, f);
  }
  return out;
}
