import { Decimal } from "@tailr/connector";

/**
 * Gedeelde hulpfuncties voor de bestelfuncties van WooCommerce (create_order, update_order).
 *
 * - Bedragen als Decimal. WooCommerce rekent regels altijd exclusief btw; een eigen prijs volgt de
 *   instelling van de shop (order.prices_include_tax) en wordt hier zo nodig omgerekend met het
 *   btw-tarief dat WooCommerce zelf op de regel zette.
 * - Wat teruggaat (summarize) bevat geen naam, adres, e-mail of telefoon van de klant.
 */

export type Row = Record<string, any>;

/** Alleen deze statussen zijn te wijzigen, net als in WooCommerce zelf; plus de conceptstatussen van de shop. */
export const EDITABLE = ["pending", "on-hold"];
export const MAX_LINES = 50;

const AMOUNT = /^\d{1,9}([.,]\d{1,4})?$/;
const CONTROL = /[\u0000-\u001f\u007f]/;
export const ADDRESS_KEYS = ["first_name", "last_name", "company", "address_1", "address_2", "postcode", "city", "state", "country"];
const HUNDRED = new Decimal(100);

export interface WantedLine {
  line_id?: number;
  product_id?: number;
  variation_id?: number;
  quantity?: number;
  price?: Decimal;
  discount?: Decimal;
}

export interface ShippingChoice {
  method_id: string;
  method_title: string;
  total: string;
}

export function posInt(ctx: any, value: unknown, name: string, max = 2_000_000_000): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > max) ctx.fail("invalid_input", `${name} must be a whole number from 1 to ${max}`);
  return value as number;
}

/** Een bedrag van de gebruiker: tekst of getal, niet negatief, hoogstens vier decimalen. */
export function money(ctx: any, value: unknown, name: string): Decimal {
  const text = typeof value === "number" && Number.isFinite(value) ? String(value) : typeof value === "string" ? value.trim() : "";
  if (!AMOUNT.test(text)) ctx.fail("invalid_input", `${name} must be an amount such as "89.00" (not negative, at most 4 decimals)`);
  return new Decimal(text.replace(",", "."));
}

export function percent(ctx: any, value: unknown, name: string): Decimal {
  const p = money(ctx, value, name);
  if (p.lte(0) || p.gt(100)) ctx.fail("invalid_input", `${name} must be more than 0 and at most 100`);
  return p;
}

/** Een bedrag uit WooCommerce; leeg of onleesbaar telt als 0. */
export function dec(value: unknown): Decimal {
  try {
    if (typeof value === "number" && Number.isFinite(value)) return new Decimal(value);
    if (typeof value === "string" && value.trim() !== "") return new Decimal(value.trim());
  } catch {
    /* geen getal */
  }
  return new Decimal(0);
}

const amount = (d: Decimal): string => d.round(4).toFixed();

export function couponCode(ctx: any, value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string" || value.length > 100 || CONTROL.test(value)) ctx.fail("invalid_input", "coupon_code must be text of at most 100 characters");
  return (value as string).trim();
}

export function parseLines(ctx: any, value: unknown, mode: "create" | "update"): WantedLine[] {
  if (value === undefined || value === null) {
    if (mode === "create") ctx.fail("invalid_input", "lines is required: at least one product with product_id and quantity");
    return [];
  }
  if (!Array.isArray(value) || value.length > MAX_LINES || (mode === "create" && value.length === 0)) ctx.fail("invalid_input", `lines must be a list of 1 to ${MAX_LINES} products`);
  return (value as unknown[]).map((raw, i) => {
    const at = `lines[${i}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) ctx.fail("invalid_input", `${at} must be an object`);
    const l = raw as Row;
    const out: WantedLine = {};
    if (l.line_id !== undefined && l.line_id !== null) {
      if (mode === "create") ctx.fail("invalid_input", `${at}.line_id is only for update_order`);
      out.line_id = posInt(ctx, l.line_id, `${at}.line_id`);
    }
    if (l.product_id !== undefined && l.product_id !== null) out.product_id = posInt(ctx, l.product_id, `${at}.product_id`);
    if (l.variation_id !== undefined && l.variation_id !== null && l.variation_id !== 0) out.variation_id = posInt(ctx, l.variation_id, `${at}.variation_id`);
    if (mode === "create" && out.product_id === undefined) ctx.fail("invalid_input", `${at}.product_id is required (see list_products)`);
    if (mode === "update" && out.line_id === undefined && out.product_id === undefined) ctx.fail("invalid_input", `${at} needs line_id or product_id to find the line in the order`);
    if (l.quantity !== undefined && l.quantity !== null) out.quantity = posInt(ctx, l.quantity, `${at}.quantity`, 100_000);
    if (mode === "create" && out.quantity === undefined) ctx.fail("invalid_input", `${at}.quantity is required`);
    if (l.price !== undefined && l.price !== null && l.price !== "") out.price = money(ctx, l.price, `${at}.price`);
    if (l.discount_percent !== undefined && l.discount_percent !== null) out.discount = percent(ctx, l.discount_percent, `${at}.discount_percent`);
    return out;
  });
}

export function parseShipping(ctx: any, value: unknown): ShippingChoice | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "object" || Array.isArray(value)) ctx.fail("invalid_input", "shipping_method must be an object with method_id, title and cost");
  const s = value as Row;
  if (typeof s.method_id !== "string" || !/^[A-Za-z0-9_:-]{1,60}$/.test(s.method_id)) ctx.fail("invalid_input", "shipping_method.method_id must be a method id such as flat_rate, free_shipping or local_pickup (see list_shipping_options)");
  let title = s.method_id as string;
  if (s.title !== undefined && s.title !== null && s.title !== "") {
    if (typeof s.title !== "string" || s.title.length > 100 || CONTROL.test(s.title)) ctx.fail("invalid_input", "shipping_method.title must be text of at most 100 characters");
    title = (s.title as string).trim();
  }
  const cost = s.cost === undefined || s.cost === null || s.cost === "" ? new Decimal(0) : money(ctx, s.cost, "shipping_method.cost");
  return { method_id: s.method_id, method_title: title, total: amount(cost) };
}

/** Adresvelden uit invoer van de gebruiker; alleen bekende velden, als korte tekst. */
export function parseAddress(ctx: any, value: unknown, name: "billing" | "shipping"): Row | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "object" || Array.isArray(value)) ctx.fail("invalid_input", `${name} must be an object`);
  const keys = name === "billing" ? [...ADDRESS_KEYS, "email", "phone"] : [...ADDRESS_KEYS, "phone"];
  const out: Row = {};
  for (const [key, raw] of Object.entries(value as Row)) {
    if (!keys.includes(key)) ctx.fail("invalid_input", `${name}.${key} is not a known field. Fields: ${keys.join(", ")}`);
    if (raw === undefined || raw === null) continue;
    if (typeof raw !== "string" || raw.length > 200 || CONTROL.test(raw)) ctx.fail("invalid_input", `${name}.${key} must be text of at most 200 characters`);
    out[key] = (raw as string).trim();
  }
  if (out.country !== undefined && out.country !== "" && !/^[A-Za-z]{2}$/.test(out.country)) ctx.fail("invalid_input", `${name}.country must be a two-letter country code such as NL`);
  if (out.country) out.country = out.country.toUpperCase();
  if (out.email !== undefined && out.email !== "" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.email)) ctx.fail("invalid_input", "billing.email is not an email address");
  return out;
}

/** Adres uit een klantrecord van WooCommerce; blijft in de zandbak en gaat alleen naar de bestelling. */
export function addressFrom(source: unknown, withEmail: boolean): Row {
  const out: Row = {};
  if (!source || typeof source !== "object") return out;
  for (const key of withEmail ? [...ADDRESS_KEYS, "email", "phone"] : [...ADDRESS_KEYS, "phone"]) {
    const v = (source as Row)[key];
    if (typeof v === "string" && v.trim() !== "") out[key] = v.trim().slice(0, 200);
  }
  return out;
}

/**
 * Het btw-tarief van een regel als breuk (0.21), zoals WooCommerce het zelf toepaste.
 * null = onbekend (een product met prijs 0 en geen belastingregel).
 */
export function lineRate(order: Row, line: Row): Decimal | null {
  const subtotal = dec(line.subtotal);
  const tax = dec(line.subtotal_tax);
  const fromRatio = (): Decimal | null => (subtotal.gt(0) ? tax.div(subtotal).times(100).round(1).div(100) : null);

  const percents = new Map<number, Decimal>();
  for (const t of Array.isArray(order.tax_lines) ? order.tax_lines : []) {
    if (t?.compound) return fromRatio();
    if ((typeof t?.rate_percent === "number" || typeof t?.rate_percent === "string") && Number.isFinite(Number(t.rate_percent))) percents.set(Number(t.rate_id), dec(t.rate_percent));
  }
  let rate = new Decimal(0);
  let found = false;
  for (const t of Array.isArray(line.taxes) ? line.taxes : []) {
    if (dec(t?.subtotal).eq(0) && dec(t?.total).eq(0)) continue;
    const p = percents.get(Number(t?.id));
    if (!p) return fromRatio();
    rate = rate.plus(p);
    found = true;
  }
  if (found) return rate.div(100);
  if (tax.eq(0)) return subtotal.gt(0) ? new Decimal(0) : null;
  return fromRatio();
}

export interface LineChange {
  id: number;
  product_id?: number;
  variation_id?: number;
  quantity: number;
  subtotal: string;
  total: string;
}

/**
 * Wat er aan één bestaande regel verandert, of null als er niets verandert.
 * - price: prijs per stuk, in de vorm van de shop (met of zonder btw).
 * - discount: korting in procenten op deze regel; resetDiscount: geen korting (bij een kortingscode,
 *   die rekent WooCommerce zelf); anders blijft de bestaande verhouding staan.
 */
export function planLine(order: Row, line: Row, want: { price?: Decimal; quantity?: number; discount?: Decimal; resetDiscount?: boolean }, warnings: string[]): LineChange | null {
  const qty0 = Number(line.quantity) || 0;
  const sub0 = dec(line.subtotal);
  const tot0 = dec(line.total);
  const qty = want.quantity ?? qty0;

  let subtotal = sub0;
  if (want.price) {
    let unit = want.price;
    if (order.prices_include_tax === true) {
      const rate = lineRate(order, line);
      if (rate === null) warnings.push(`Could not determine the tax rate for "${String(line.name ?? line.product_id)}" (its shop price is 0), so the price ${want.price.toFixed()} was used excluding tax. Check the total.`);
      else unit = want.price.div(rate.plus(1));
    }
    subtotal = unit.times(qty).round(4);
  } else if (qty !== qty0) {
    subtotal = qty0 > 0 ? sub0.div(qty0).times(qty).round(4) : sub0;
  }

  let total: Decimal;
  if (want.discount) total = subtotal.times(HUNDRED.minus(want.discount)).div(100).round(4);
  else if (want.resetDiscount || sub0.lte(0)) total = subtotal;
  else if (subtotal.eq(sub0)) total = tot0;
  else total = subtotal.times(tot0).div(sub0).round(4);

  if (qty === qty0 && subtotal.eq(sub0) && total.eq(tot0)) return null;
  const change: LineChange = { id: Number(line.id), quantity: qty, subtotal: amount(subtotal), total: amount(total) };
  // Het product meesturen: oudere WooCommerce-versies vragen het ook bij een wijziging
  if (Number(line.variation_id) > 0) change.variation_id = Number(line.variation_id);
  if (Number(line.product_id) > 0) change.product_id = Number(line.product_id);
  return change;
}

const text = (value: unknown, limit = 200): string | null => (typeof value === "string" && value !== "" ? value.slice(0, limit) : null);

// --- Instellingen van de koppeling: conceptstatussen en eigen velden -------------------------

const SLUG = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const FIELD_NAME = /^[a-z][a-z0-9_]{0,39}$/;
const MAX_FIELDS = 30;

export interface Field {
  /** De meta-sleutel in WooCommerce, bijv. _maker */
  key: string;
  /** De naam voor de AI */
  name: string;
  label?: string;
  write: boolean;
  values?: string[];
}

export interface Settings {
  /** Eigen statussen van de shop die als concept gelden, naast pending */
  drafts: string[];
  order: Field[];
  line: Field[];
}

const misconfigured = (ctx: any, message: string): never => ctx.fail("connection_misconfigured", message);

function parseFields(ctx: any, value: unknown, scope: "order" | "line"): Field[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > MAX_FIELDS) misconfigured(ctx, `EXTRA_FIELDS.${scope} must be a list of at most ${MAX_FIELDS} fields`);
  const names = new Set<string>();
  const keys = new Set<string>();
  return (value as unknown[]).map((raw, i) => {
    const at = `EXTRA_FIELDS.${scope}[${i}]`;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) misconfigured(ctx, `${at} must be an object with key and name`);
    const f = raw as Row;
    if (typeof f.key !== "string" || f.key === "" || f.key.length > 100 || CONTROL.test(f.key)) misconfigured(ctx, `${at}.key must be the meta key in WooCommerce (text of at most 100 characters)`);
    if (typeof f.name !== "string" || !FIELD_NAME.test(f.name)) misconfigured(ctx, `${at}.name must be lower case letters, digits and _ (at most 40), starting with a letter`);
    if (names.has(f.name) || keys.has(f.key)) misconfigured(ctx, `${at}: the name or key is used twice`);
    names.add(f.name);
    keys.add(f.key);
    const out: Field = { key: f.key, name: f.name, write: f.write === true };
    if (typeof f.label === "string" && f.label !== "") out.label = f.label.slice(0, 100);
    if (f.values !== undefined && f.values !== null) {
      if (!Array.isArray(f.values) || f.values.length > 100 || f.values.some((v: unknown) => typeof v !== "string" || v === "" || v.length > 200 || CONTROL.test(v))) misconfigured(ctx, `${at}.values must be a list of at most 100 texts`);
      out.values = f.values as string[];
    }
    return out;
  });
}

/** Leest DRAFT_STATUSES en EXTRA_FIELDS van de koppeling. Een fout in de instelling stopt de functie. */
export function settings(ctx: any): Settings {
  const vars: Row = ctx.vars ?? {};
  const drafts: string[] = [];
  const rawDrafts = typeof vars.DRAFT_STATUSES === "string" ? vars.DRAFT_STATUSES.trim() : "";
  for (const part of rawDrafts ? rawDrafts.split(",") : []) {
    const slug = part.trim().toLowerCase().replace(/^wc-/, "");
    if (!SLUG.test(slug)) misconfigured(ctx, "DRAFT_STATUSES must be status slugs separated by commas, such as: quote");
    if (slug !== "pending" && !drafts.includes(slug)) drafts.push(slug);
  }
  if (drafts.length > 10) misconfigured(ctx, "DRAFT_STATUSES may hold at most 10 statuses");

  const rawFields = typeof vars.EXTRA_FIELDS === "string" ? vars.EXTRA_FIELDS.trim() : "";
  if (!rawFields) return { drafts, order: [], line: [] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawFields);
  } catch {
    misconfigured(ctx, "EXTRA_FIELDS is not valid JSON");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) misconfigured(ctx, 'EXTRA_FIELDS must be an object such as {"order":[...],"line":[...]}');
  const p = parsed as Row;
  return { drafts, order: parseFields(ctx, p.order, "order"), line: parseFields(ctx, p.line, "line") };
}

export const hasFields = (cfg: Settings): boolean => cfg.order.length > 0 || cfg.line.length > 0;

/** De status van een nieuw concept: pending, of een conceptstatus uit de instelling. */
export function draftStatus(ctx: any, value: unknown, cfg: Settings): string {
  if (value === undefined || value === null || value === "") return "pending";
  const allowed = ["pending", ...cfg.drafts];
  const slug = typeof value === "string" ? value.trim().toLowerCase().replace(/^wc-/, "") : "";
  if (!allowed.includes(slug)) ctx.fail("invalid_input", `status must be one of: ${allowed.join(", ")}. A new order is always a draft; other statuses are set afterwards with update_order_status.`);
  return slug;
}

/** Eén meta-waarde voor de AI: tekst en getallen zoals ze zijn, de rest als structuur (begrensd). */
function metaValue(value: unknown): unknown {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value === "string") return value.slice(0, 500);
  if (typeof value === "number" || typeof value === "boolean") return value;
  let json = "";
  try {
    json = JSON.stringify(value) ?? "";
  } catch {
    return null;
  }
  return json.length <= 4000 ? value : `${json.slice(0, 4000)}…`;
}

/** De ingestelde velden uit meta_data van een bestelling of regel. */
export function readFields(meta: unknown, fields: Field[]): Row {
  const out: Row = {};
  const rows: Row[] = Array.isArray(meta) ? meta : [];
  for (const f of fields) {
    const row = rows.find((m) => m?.key === f.key);
    out[f.name] = metaValue(row?.value);
  }
  return out;
}

/** Waarden die de gebruiker wil zetten → meta_data voor WooCommerce. "" maakt een veld leeg. */
export function parseFieldValues(ctx: any, value: unknown, fields: Field[], at: string): { key: string; value: string }[] {
  if (value === undefined || value === null) return [];
  if (typeof value !== "object" || Array.isArray(value)) ctx.fail("invalid_input", `${at} must be an object such as { "name": "value" }`);
  const writable = fields.filter((f) => f.write);
  const out: { key: string; value: string }[] = [];
  for (const [name, raw] of Object.entries(value as Row)) {
    const field = fields.find((f) => f.name === name);
    if (!field) ctx.fail("invalid_input", `${at}.${name.slice(0, 40)} is not a field of this shop. ${writable.length ? `Fields you can set: ${writable.map((f) => f.name).join(", ")}` : "This connection has no fields that can be set"} (see get_order_line_fields).`);
    if (!field!.write) ctx.fail("invalid_input", `${at}.${name} can only be read, not set`);
    const v = typeof raw === "number" && Number.isFinite(raw) ? String(raw) : raw === null ? "" : raw;
    if (typeof v !== "string" || v.length > 200 || CONTROL.test(v)) ctx.fail("invalid_input", `${at}.${name} must be text of at most 200 characters`);
    const trimmed = (v as string).trim();
    if (trimmed !== "" && field!.values && !field!.values.includes(trimmed)) ctx.fail("invalid_input", `${at}.${name} must be one of: ${field!.values.join(", ")} (or "" to clear it)`);
    out.push({ key: field!.key, value: trimmed });
  }
  return out;
}

/** Welke eigen velden deze koppeling kent, voor de AI. */
export function describeFields(cfg: Settings): Row {
  const one = (f: Field) => ({ naam: f.name, ...(f.label ? { label: f.label } : {}), schrijfbaar: f.write, ...(f.values ? { waarden: f.values } : {}) });
  return { bestelling: cfg.order.map(one), regel: cfg.line.map(one) };
}

/** De eigen velden die een aanroep heeft gezet: op de bestelling, en per regel (regel_id). */
export interface WrittenFields {
  order?: { key: string }[];
  lines?: Map<number, { key: string }[]>;
}

/**
 * Het antwoord van get_order_lines als bestelling, zoals WooCommerce hem opbouwt. Die functie kiest elk veld van
 * een regel apart en geeft daarom per veld een lijst; plaats n hoort in alle lijsten met dezelfde prefix bij regel n.
 */
export function orderFromLines(data: Row): Row {
  const list = (v: unknown): any[] => (Array.isArray(v) ? v : []);
  const rows = (first: string, fields: Record<string, string>): Row[] =>
    list(data[first]).map((_, i) => Object.fromEntries(Object.entries(fields).map(([name, column]) => [name, list(data[column])[i]])));
  const lines = rows("line_id", { id: "line_id", product_id: "line_product_id", variation_id: "line_variation_id", name: "line_name", quantity: "line_quantity", subtotal: "line_subtotal", subtotal_tax: "line_subtotal_tax", total: "line_total", total_tax: "line_total_tax" });
  lines.forEach((line, i) => {
    const [subtotals, totals] = [list(list(data.line_tax_subtotals)[i]), list(list(data.line_tax_totals)[i])];
    line.taxes = list(list(data.line_tax_ids)[i]).map((id, n) => ({ id, subtotal: subtotals[n], total: totals[n] }));
  });
  return {
    ...data,
    line_items: lines,
    shipping_lines: rows("shipping_line_id", { id: "shipping_line_id", method_id: "shipping_method_id", method_title: "shipping_method_title", total: "shipping_line_total", total_tax: "shipping_line_total_tax" }),
    coupon_lines: list(data.coupon_codes).map((code) => ({ code })),
    tax_lines: rows("tax_rate_id", { rate_id: "tax_rate_id", rate_percent: "tax_rate_percent", compound: "tax_compound" }),
  };
}

/** Nodig om een regel terug te schrijven: zonder variatie zou de regel het hoofdproduct krijgen. */
export const LINE_IDS = ["line_id", "line_product_id", "line_variation_id"];

/**
 * Stopt vóór het schrijven als get_order_lines een gegeven niet geeft dat voor de wijziging nodig is, bijvoorbeeld
 * omdat de beheerder dat veld verbergt. Zonder deze controle zou een ontbrekend aantal of bedrag als 0 tellen.
 * Een lijst moet er zijn en even lang zijn als de lijst met regels; `at` controleert ook de waarde van die regel.
 * Bij de btw per tarief geeft WooCommerce soms een leeg bedrag: dat is 0.
 */
export function requireLineData(ctx: any, order: Row, columns: string[], at?: number): void {
  const count = Array.isArray(order.line_id) ? order.line_id.length : -1;
  const number = (v: unknown): boolean => (typeof v === "number" || (typeof v === "string" && v.trim() !== "")) && Number.isFinite(Number(v));
  for (const column of columns) {
    const list: unknown = order[column];
    const usable = Array.isArray(list) && list.length === count && (at === undefined || (column.startsWith("line_tax_") ? Array.isArray(list[at]) && list[at].every((v: unknown) => v === null || v === undefined || v === "" || number(v)) : number(list[at])));
    if (!usable) missingOrderData(ctx, column);
  }
}

export function missingOrderData(ctx: any, field: string): never {
  return ctx.fail("connection_misconfigured", `Nothing was changed: get_order_lines gives no usable ${field} for this order, and the change needs it. An administrator may have hidden this field for the AI.`);
}

/**
 * De bestelling voor de AI: bedragen, regels en verzending, zonder gegevens van de klant. Van de eigen velden van
 * de shop alleen wat deze aanroep heeft gezet (written), met de waarde die de shop daarna heeft.
 */
export function summarize(order: Row, warnings: string[], cfg?: Settings, written: WrittenFields = {}): Row {
  const only = (fields: Field[] = [], set: { key: string }[] = []): Field[] => fields.filter((f) => set.some((m) => m.key === f.key));
  const orderFields = only(cfg?.order, written.order);
  const status = text(order.status, 40);
  const out: Row = {
    id: order.id,
    nummer: text(String(order.number ?? order.id), 40),
    status,
    concept: status === "pending" || (status !== null && (cfg?.drafts ?? []).includes(status)),
    herkomst: text(order.created_via, 60),
    klant_id: Number(order.customer_id) > 0 ? Number(order.customer_id) : null,
    valuta: text(order.currency, 10),
    prijzen_inclusief_btw: order.prices_include_tax === true,
    regels: (Array.isArray(order.line_items) ? order.line_items : []).map((l: Row) => ({
      regel_id: l.id,
      product_id: l.product_id,
      variatie_id: Number(l.variation_id) > 0 ? l.variation_id : null,
      naam: text(l.name),
      aantal: l.quantity,
      subtotaal_excl_btw: text(String(l.subtotal ?? ""), 30),
      totaal_excl_btw: text(String(l.total ?? ""), 30),
      btw: text(String(l.total_tax ?? ""), 30),
      ...(written.lines?.has(Number(l.id)) ? { velden: readFields(l.meta_data, only(cfg?.line, written.lines.get(Number(l.id)))) } : {}),
    })),
    verzending: (Array.isArray(order.shipping_lines) ? order.shipping_lines : []).map((s: Row) => ({
      regel_id: s.id,
      methode: text(s.method_id, 60),
      titel: text(s.method_title, 100),
      kosten_excl_btw: text(String(s.total ?? ""), 30),
      btw: text(String(s.total_tax ?? ""), 30),
    })),
    kortingscodes: (Array.isArray(order.coupon_lines) ? order.coupon_lines : []).map((c: Row) => text(c.code, 100)),
    korting_excl_btw: text(String(order.discount_total ?? ""), 30),
    verzendkosten_excl_btw: text(String(order.shipping_total ?? ""), 30),
    btw_totaal: text(String(order.total_tax ?? ""), 30),
    totaal_incl_btw: text(String(order.total ?? ""), 30),
    betaallink: text(order.payment_url, 500),
  };
  if (orderFields.length) out.velden = readFields(order.meta_data, orderFields);
  if (warnings.length) out.waarschuwingen = warnings;
  return out;
}
