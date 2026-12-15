import { PHOTOS_PATH } from "./lib/photos";

type Row = Record<string, any>;

/**
 * Zet de alt-tekst van foto's van één product (meta `_wp_attachment_image_alt` van die bijlagen), en verder niets.
 *
 * Eerst GET /products/<id> om te zien welke bijlagen bij het product horen (hoofdfoto en galerij). Een ander id
 * geeft een fout en er wordt niets geschreven. Dan één POST naar de route wc/v3/kph/productfotos van de plug-in
 * van de shop, die dezelfde controle nog eens doet en alleen de alt-tekst schrijft. Bewust niet via
 * PUT/POST /products/<id> met images: dat vervangt de hele lijst foto's. WordPress' eigen /wp/v2/media is met een
 * WooCommerce-sleutel niet bereikbaar.
 *
 * Het antwoord zijn de foto's van het product zoals ze daarna in de winkel staan, opnieuw gelezen via WooCommerce.
 */

const MAX_IMAGES = 50;
const MAX_ALT = 300;
const CONTROL = /[\u0000-\u001f\u007f]/;

function wholeId(ctx: any, value: unknown, name: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 2_000_000_000) ctx.fail("invalid_input", `${name} must be a whole number from 1 to 2000000000`);
  return value as number;
}

async function readImages(ctx: any, id: number): Promise<Row[]> {
  try {
    const product = (await ctx.request({ method: "GET", path: `/products/${id}`, query: { _fields: "id,images" } })).data ?? {};
    return Array.isArray(product.images) ? product.images : [];
  } catch (e: any) {
    if (e?.status === 404 || e?.data?.code === "woocommerce_rest_product_invalid_id") ctx.fail("not_found", `No product with id ${id}`);
    throw e;
  }
}

const shape = (images: Row[]) =>
  images.map((img) => ({
    id: Number.isInteger(img?.id) ? img.id : null,
    src: typeof img?.src === "string" ? img.src : null,
    alt: typeof img?.alt === "string" ? img.alt : "",
  }));

export default async function updateProductImageAlt(args: Row, ctx: any) {
  const id = wholeId(ctx, args.id, "id");

  if (!Array.isArray(args.images) || !args.images.length) ctx.fail("invalid_input", "images must be a non-empty list of { id, alt }");
  if (args.images.length > MAX_IMAGES) ctx.fail("invalid_input", `images has ${args.images.length} items; at most ${MAX_IMAGES}`);
  const changes: { id: number; alt: string }[] = [];
  const seen = new Set<number>();
  (args.images as unknown[]).forEach((item, i) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) ctx.fail("invalid_input", `images[${i}] must be { id, alt }`);
    const r = item as Row;
    const imageId = wholeId(ctx, r.id, `images[${i}].id`);
    if (seen.has(imageId)) ctx.fail("invalid_input", `images[${i}].id ${imageId} is given twice`);
    seen.add(imageId);
    if (typeof r.alt !== "string") ctx.fail("invalid_input", `images[${i}].alt must be text ("" clears it)`);
    const alt = (r.alt as string).trim();
    if (CONTROL.test(alt)) ctx.fail("invalid_input", `images[${i}].alt must be a single line without control characters`);
    if (alt.length > MAX_ALT) ctx.fail("invalid_input", `images[${i}].alt is ${alt.length} characters; at most ${MAX_ALT}`);
    changes.push({ id: imageId, alt });
  });

  // Alleen bijlagen van dit product; anders niets schrijven.
  const own = new Set(
    (await readImages(ctx, id)).map((img) => img?.id).filter((x: unknown): x is number => Number.isInteger(x) && (x as number) > 0),
  );
  const foreign = changes.filter((c) => !own.has(c.id)).map((c) => c.id);
  if (foreign.length) {
    ctx.fail(
      "invalid_input",
      `Image ${foreign.join(", ")} does not belong to product ${id} (its images: ${[...own].join(", ") || "none"}); nothing was written`,
    );
  }

  try {
    await ctx.request({ method: "POST", path: PHOTOS_PATH, body: { product_id: id, fotos: changes } });
  } catch (e: any) {
    if (e?.status === 404) ctx.fail("not_found", "The shop does not have the plugin route wc/v3/kph/productfotos (see README); nothing was written");
    if (e?.status === 400) ctx.fail("invalid_input", `The shop refused the change: ${String(e?.message ?? "check the image ids and texts").slice(0, 300)}`);
    throw e;
  }

  return { id, images: shape(await readImages(ctx, id)), updated: changes.map((c) => c.id) };
}
