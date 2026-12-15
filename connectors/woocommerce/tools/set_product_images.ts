type Row = Record<string, any>;

/**
 * De foto's van één product zetten: de volledige lijst in de nieuwe volgorde. De eerste is de hoofdfoto,
 * de rest de galerij. Een item is { id } (een foto die al bij dit product hoort) of { src, alt? } (een
 * nieuwe foto die de winkel zelf ophaalt van een openbare https-URL). Daarmee kan de werkplek een foto
 * toevoegen, de volgorde en de hoofdfoto wijzigen en een foto van het product halen.
 *
 * Eerst GET /products/<id> om te zien welke foto's bij het product horen; een id dat er niet bij hoort
 * geeft een fout en er wordt niets geschreven. Dan één POST /products/<id> met `images`: WooCommerce
 * (set_product_images in de REST-controller) zet de eerste als hoofdfoto en de rest als galerij, haalt
 * een `src` op en maakt er een bijlage van. Bewust POST en niet PUT: PUT /products/{id} is het verzoek
 * van update_product, en een verzoek volgt het recht van de functie die het declareert (#380 in Tailr
 * Core). Een foto die uit de lijst verdwijnt, gaat alleen van het product af; de bijlage blijft in de
 * mediabibliotheek.
 *
 * Een `src` moet https zijn met een hostnaam op internet: geen IP-adres in een privé- of gereserveerd
 * bereik, geen localhost of interne naam, geen inlog of poort in de URL. De winkel haalt het bestand op,
 * niet Tailr Core, en WordPress weigert zelf ook interne adressen (wp_safe_remote_get); dit is de
 * controle vooraf, zonder DNS (de zandbak kan niet opzoeken). Weet een hostnaam naar een intern adres te
 * wijzen, dan is dat aan de winkel.
 *
 * Na het schrijven leest de functie het product opnieuw. Staan de foto's dan niet zoals gevraagd, dan
 * ctx.fail("source_error", ...).
 */

const MAX_IMAGES = 30;
const MAX_NEW = 10;
const MAX_ALT = 300;
const MAX_SRC = 2000;
const CONTROL = /[\u0000-\u001f\u007f]/;

const isObj = (v: unknown): v is Row => !!v && typeof v === "object" && !Array.isArray(v);

function wholeId(ctx: any, value: unknown, name: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 2_000_000_000) ctx.fail("invalid_input", `${name} must be a whole number from 1 to 2000000000`);
  return value as number;
}

// IPv4-reeksen die geen openbaar internet zijn (zoals safe-fetch in Tailr Core).
const V4_BLOCKED: [number[], number][] = [
  [[0, 0, 0, 0], 8],
  [[10, 0, 0, 0], 8],
  [[100, 64, 0, 0], 10],
  [[127, 0, 0, 0], 8],
  [[169, 254, 0, 0], 16],
  [[172, 16, 0, 0], 12],
  [[192, 0, 0, 0], 24],
  [[192, 0, 2, 0], 24],
  [[192, 88, 99, 0], 24],
  [[192, 168, 0, 0], 16],
  [[198, 18, 0, 0], 15],
  [[198, 51, 100, 0], 24],
  [[203, 0, 113, 0], 24],
  [[224, 0, 0, 0], 4],
  [[240, 0, 0, 0], 4],
];

function v4Blocked(bytes: number[]): boolean {
  const n = ((bytes[0] << 24) >>> 0) + (bytes[1] << 16) + (bytes[2] << 8) + bytes[3];
  return V4_BLOCKED.some(([p, bits]) => {
    const base = ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3];
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    return ((n & mask) >>> 0) === ((base & mask) >>> 0);
  });
}

// Namen die alleen binnen een netwerk betekenis hebben.
const INTERNAL_SUFFIX = /(^|\.)(localhost|local|localdomain|internal|intranet|lan|home|corp|private|home\.arpa)$/;

/** Geeft de reden waarom een src niet mag, of null als hij mag. */
export function srcProblem(src: string): string | null {
  if (src.length > MAX_SRC) return `is longer than ${MAX_SRC} characters`;
  if (CONTROL.test(src) || /\s/.test(src)) return "contains spaces or control characters";
  const m = /^https:\/\/([^/?#]*)([/?#].*)?$/i.exec(src);
  if (!m) return "must be an https:// address";
  const authority = m[1];
  if (authority.includes("@")) return "must not contain a user name or password";
  if (authority.startsWith("[")) return "must use a host name, not an IP address";
  if (authority.includes(":")) return "must not contain a port";
  const host = authority.toLowerCase().replace(/\.$/, "");
  if (!host) return "has no host name";
  if (/^(0x[0-9a-f]*|[0-9]+)(\.(0x[0-9a-f]*|[0-9]+))*$/.test(host)) {
    const parts = host.split(".");
    const dotted = parts.length === 4 && parts.every((p) => /^(0|[1-9][0-9]{0,2})$/.test(p) && Number(p) <= 255);
    if (!dotted) return "must use a host name, not a numeric address";
    if (v4Blocked(parts.map(Number))) return "points to a private or reserved IP address";
    return null;
  }
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) return "must have a public host name such as shop.example.com (punycode for other scripts)";
  if (host.split(".").some((l) => !l || l.length > 63 || l.startsWith("-") || l.endsWith("-"))) return "has an invalid host name";
  if (INTERNAL_SUFFIX.test(host)) return "points to an internal host name";
  return null;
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

const imageId = (img: Row): number | null => (Number.isInteger(img?.id) && img.id > 0 ? img.id : null);

const shape = (images: Row[]) =>
  images.map((img, position) => ({
    id: imageId(img),
    src: typeof img?.src === "string" ? img.src : null,
    alt: typeof img?.alt === "string" ? img.alt : "",
    position,
  }));

type Item = { id: number } | { src: string; alt?: string };

export default async function setProductImages(args: Row, ctx: any) {
  const id = wholeId(ctx, args.id, "id");
  if (!Array.isArray(args.images)) ctx.fail("invalid_input", "images must be the full list of the product's images in order: [{ id }] for an image it already has, [{ src, alt? }] for a new one ([] removes all images)");
  const list = args.images as unknown[];
  if (list.length > MAX_IMAGES) ctx.fail("invalid_input", `images has ${list.length} items; at most ${MAX_IMAGES}`);

  const items: Item[] = [];
  const seenIds = new Set<number>();
  const seenSrc = new Set<string>();
  list.forEach((raw, i) => {
    if (!isObj(raw)) ctx.fail("invalid_input", `images[${i}] must be { id } or { src, alt? }`);
    const r = raw as Row;
    const extra = Object.keys(r).filter((k) => !["id", "src", "alt"].includes(k));
    if (extra.length) ctx.fail("invalid_input", `images[${i}] has unknown field ${extra.map((k) => JSON.stringify(k)).join(", ")}; use { id } or { src, alt? }`);
    if (r.id !== undefined) {
      if (r.src !== undefined || r.alt !== undefined) ctx.fail("invalid_input", `images[${i}] must be either { id } (an existing image) or { src, alt? } (a new one), not both; change alt text with update_product_image_alt`);
      const imgId = wholeId(ctx, r.id, `images[${i}].id`);
      if (seenIds.has(imgId)) ctx.fail("invalid_input", `images[${i}].id ${imgId} is given twice`);
      seenIds.add(imgId);
      items.push({ id: imgId });
      return;
    }
    if (typeof r.src !== "string") ctx.fail("invalid_input", `images[${i}] needs id (an existing image) or src (an https address of a new image)`);
    const src = (r.src as string).trim();
    const problem = srcProblem(src);
    if (problem) ctx.fail("invalid_input", `images[${i}].src ${problem}`);
    if (seenSrc.has(src)) ctx.fail("invalid_input", `images[${i}].src is given twice`);
    seenSrc.add(src);
    const item: { src: string; alt?: string } = { src };
    if (r.alt !== undefined) {
      if (typeof r.alt !== "string") ctx.fail("invalid_input", `images[${i}].alt must be text`);
      const alt = (r.alt as string).trim();
      if (CONTROL.test(alt)) ctx.fail("invalid_input", `images[${i}].alt must be a single line without control characters`);
      if (alt.length > MAX_ALT) ctx.fail("invalid_input", `images[${i}].alt is ${alt.length} characters; at most ${MAX_ALT}`);
      if (alt) item.alt = alt;
    }
    items.push(item);
  });
  const newCount = items.filter((x) => "src" in x).length;
  if (newCount > MAX_NEW) ctx.fail("invalid_input", `images has ${newCount} new images (src); at most ${MAX_NEW} per call`);

  // Alleen foto's van dit product; anders niets schrijven.
  const before = await readImages(ctx, id);
  const own = before.map(imageId).filter((x): x is number => x !== null);
  const ownSet = new Set(own);
  const foreign = items.filter((x): x is { id: number } => "id" in x && !ownSet.has(x.id)).map((x) => x.id);
  if (foreign.length) {
    ctx.fail(
      "invalid_input",
      `Image ${foreign.join(", ")} does not belong to product ${id} (its images: ${own.join(", ") || "none"}); add a new image with { src }; nothing was written`,
    );
  }

  try {
    await ctx.request({ method: "POST", path: `/products/${id}`, body: { images: items } });
  } catch (e: any) {
    if (e?.status === 404 || e?.data?.code === "woocommerce_rest_product_invalid_id") ctx.fail("not_found", `No product with id ${id}`);
    if (e?.status === 400) {
      const msg = String(e?.data?.message ?? e?.message ?? "check the images").slice(0, 300);
      ctx.fail("invalid_input", `The shop refused the images (${e?.data?.code ?? "400"}): ${msg}. The product's images were not changed, but an image the shop already fetched may be left in the media library`);
    }
    throw e;
  }

  const after = await readImages(ctx, id);
  const afterIds = after.map(imageId);
  // De bestaande foto's moeten in de gevraagde volgorde staan, en er moeten evenveel foto's zijn.
  const expected = items.map((x, i) => ("id" in x ? { i, id: x.id } : null)).filter((x): x is { i: number; id: number } => x !== null);
  const misplaced = expected.filter((x) => afterIds[x.i] !== x.id).map((x) => x.id);
  if (after.length !== items.length || misplaced.length) {
    ctx.fail(
      "source_error",
      `The shop did not apply the images as asked (asked ${items.length}, now ${after.length}${misplaced.length ? `; not in place: ${misplaced.join(", ")}` : ""}). Check the product with get_product`,
    );
  }

  const added = items.map((x, i) => ("src" in x ? afterIds[i] : null)).filter((x): x is number => x !== null);
  const kept = new Set(afterIds.filter((x): x is number => x !== null));
  const removed = own.filter((x) => !kept.has(x));
  return { id, images: shape(after), added, removed };
}
