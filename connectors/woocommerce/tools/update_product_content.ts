type Row = Record<string, any>;

/**
 * De teksten van één product aanpassen: naam, lange en korte beschrijving (HTML) en de ondertitel
 * (meta `_product_subtitle`). Alleen meegegeven velden gaan naar de shop; "" maakt een veld leeg
 * (behalve de naam), weglaten laat het staan.
 *
 * Eén verzoek. Bewust POST /products/<id>: WooCommerce werkt een product met POST net zo bij als met
 * PUT, en PUT /products/{id} is het verzoek van update_product (prijs, voorraad, status). Een verzoek
 * volgt het recht van de functie die het declareert (#380 in Tailr Core); deze functie hoeft dat recht
 * niet.
 *
 * Schrijft alleen `_product_subtitle` als meta, nooit andere meta (zoals `bol_*`). Het antwoord geeft
 * de velden zoals ze daarna in de winkel staan, met vaste sleutels.
 */

const SUBTITLE = "_product_subtitle";
const MAX: Record<string, number> = {
  name: 300,
  description: 100_000,
  short_description: 20_000,
  subtitle: 500,
};

export default async function updateProductContent(args: Row, ctx: any) {
  const id = args.id;
  if (typeof id !== "number" || !Number.isInteger(id) || id < 1 || id > 2_000_000_000) ctx.fail("invalid_input", "id must be a whole number from 1 to 2000000000");

  const fields: Row = {};
  for (const key of Object.keys(MAX)) {
    const v = args[key];
    if (v === undefined || v === null) continue;
    if (typeof v !== "string") ctx.fail("invalid_input", `${key} must be text ("" clears it; leave it out to keep it)`);
    if (v.length > MAX[key]) ctx.fail("invalid_input", `${key} is too long: at most ${MAX[key]} characters`);
    if (key === "subtitle" && /[<>]/.test(v)) ctx.fail("invalid_input", "subtitle is plain text: leave out HTML and the characters < and >");
    fields[key] = v;
  }
  if (fields.name !== undefined && !fields.name.trim()) ctx.fail("invalid_input", "name cannot be empty: a product needs a name");
  if (!Object.keys(fields).length) ctx.fail("invalid_input", "Nothing to change: give name, description, short_description and/or subtitle");

  const body: Row = {};
  if (fields.name !== undefined) body.name = fields.name;
  if (fields.description !== undefined) body.description = fields.description;
  if (fields.short_description !== undefined) body.short_description = fields.short_description;
  if (fields.subtitle !== undefined) body.meta_data = [{ key: SUBTITLE, value: fields.subtitle }];

  let product: Row;
  try {
    product = (await ctx.request({ method: "POST", path: `/products/${id}`, body })).data ?? {};
  } catch (e: any) {
    if (e?.status === 404 || e?.data?.code === "woocommerce_rest_product_invalid_id") ctx.fail("not_found", `No product with id ${id}`);
    throw e;
  }

  // De laatste waarde wint, zoals get_meta in WooCommerce.
  let subtitle: string | null = null;
  for (const m of Array.isArray(product.meta_data) ? product.meta_data : []) {
    if (m && m.key === SUBTITLE) subtitle = typeof m.value === "string" ? m.value : m.value == null ? null : String(m.value);
  }
  const text = (v: unknown) => (typeof v === "string" ? v : null);

  return {
    id: Number.isInteger(product.id) ? product.id : id,
    name: text(product.name),
    description: text(product.description),
    short_description: text(product.short_description),
    subtitle,
    date_modified: text(product.date_modified),
  };
}
