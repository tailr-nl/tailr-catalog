type Row = Record<string, any>;

const PRODUCT_FIELDS = new Set([
  "name", "type", "status", "catalog_visibility", "sku", "slug", "description", "short_description",
  "regular_price", "sale_price", "date_on_sale_from", "date_on_sale_to", "shipping_class", "categories",
  "attributes", "global_unique_id", "reference_price",
]);
const VARIATION_FIELDS = new Set([
  "status", "sku", "description", "regular_price", "sale_price", "date_on_sale_from", "date_on_sale_to",
  "shipping_class", "attributes", "global_unique_id", "reference_price",
]);
const READ_FIELDS = new Set([
  ...PRODUCT_FIELDS, "id", "price", "date_modified_gmt", "parent_id", "variations", "stock_status",
]);
const REFERENCE = "_kph_actie_voorprijs";
const MARKER = "_kph_werkplek_catalogus";

function positiveId(value: unknown, name: string, ctx: any): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
    ctx.fail("invalid_input", `${name} must be a positive whole number`);
  }
  return value as number;
}

function route(args: Row, ctx: any): string {
  return args.product_id == null ? "/products" : `/products/${positiveId(args.product_id, "product_id", ctx)}/variations`;
}

function clean(product: Row, ctx: any): Row {
  positiveId(product?.id, "WooCommerce item id", ctx);
  const output = Object.fromEntries(Object.entries(product).filter(([field]) => READ_FIELDS.has(field)));
  const meta = Array.isArray(product.meta_data) ? product.meta_data : [];
  output.reference_price = String(meta.find((m: Row) => m.key === REFERENCE)?.value ?? "");
  return output;
}

export async function read(args: Row, ctx: any) {
  const id = positiveId(args.id, "id", ctx);
  const path = `${route(args, ctx)}/${id}`;
  return clean((await ctx.request({ method: "GET", path })).data, ctx);
}

export async function prepare(args: Row, ctx: any) {
  const { key } = args;
  if (typeof key !== "string" || !/^werkplek-[a-f0-9]{32}-[pv]\d+$/.test(key)) {
    ctx.fail("invalid_input", "Use a stable Werkplek catalog identifier");
  }
  const path = route(args, ctx);
  // WooCommerce enforces SKU uniqueness. The workspace links this draft ID before
  // sending the final SKU, so a connection failure cannot duplicate the item.
  const query = { sku: key, status: "any", per_page: 100, page: 1 };
  const matches: Row[] = [];
  for (let page = 1; page <= 20; page++) {
    const result = await ctx.request({ method: "GET", path, query: { ...query, page } });
    if (!Array.isArray(result.data)) ctx.fail("source_error", "WooCommerce did not return a list");
    matches.push(...result.data.filter((product: Row) => product.sku === key));
    if (result.data.length < query.per_page || matches.length) break;
    if (page === 20) ctx.fail("source_error", "Could not verify the list of existing WooCommerce items");
  }
  if (matches.length) {
    const product = matches[0];
    const owned = Array.isArray(product.meta_data) && product.meta_data.some((m: Row) => m.key === MARKER && m.value === key);
    if (matches.length !== 1 || !owned) ctx.fail("conflict", "This temporary SKU already belongs to another item");
    return clean(product, ctx);
  }
  const body: Row = { sku: key, status: "draft", meta_data: [{ key: MARKER, value: key }] };
  if (args.product_id == null) {
    if (typeof args.name !== "string" || !args.name.trim() || args.name.length > 300) {
      ctx.fail("invalid_input", "A product name is required");
    }
    body.name = args.name.trim();
    body.type = args.type === "variable" ? "variable" : "simple";
  }
  return clean((await ctx.request({ method: "POST", path, body })).data, ctx);
}

export async function update(args: Row, ctx: any) {
  const id = positiveId(args.id, "id", ctx);
  const path = `${route(args, ctx)}/${id}`;
  const allowed = args.product_id == null ? PRODUCT_FIELDS : VARIATION_FIELDS;
  const { fields } = args;
  if (!fields || typeof fields !== "object" || Array.isArray(fields) || !Object.keys(fields).length) {
    ctx.fail("invalid_input", "Supply the fields to update");
  }
  if (Object.keys(fields).some((field) => !allowed.has(field))) {
    ctx.fail("invalid_input", "An unsupported WooCommerce catalog field was supplied");
  }
  if (fields.status !== undefined && !["publish", "draft", "pending", "private"].includes(fields.status)) {
    ctx.fail("invalid_input", "status must be publish, draft, pending or private; remove a product with delete_product");
  }
  const { reference_price: reference, ...body } = fields;
  if (reference !== undefined) {
    if (typeof reference !== "string" || (reference !== "" && !/^\d{1,6}\.\d{2}$/.test(reference))) {
      ctx.fail("invalid_input", "reference_price must be a decimal amount or empty");
    }
    body.meta_data = [{ key: REFERENCE, value: reference }];
  }
  await ctx.request({ method: "PUT", path, body });
  return read(args, ctx);
}
