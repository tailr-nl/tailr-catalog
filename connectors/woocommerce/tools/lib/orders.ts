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

/** Alleen deze statussen zijn te wijzigen, net als in WooCommerce zelf. */
export const EDITABLE = ["pending", "on-hold"];
export const MAX_LINES = 50;

const AMOUNT = /^\d{1,9}([.,]\d{1,4})?$/;
const CONTROL = /[\u0000-\u001f\u007f]/;
const ADDRESS_KEYS = ["first_name", "last_name", "company", "address_1", "address_2", "postcode", "city", "state", "country"];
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

/** De bestelling voor de AI: bedragen, regels en verzending, zonder gegevens van de klant. */
export function summarize(order: Row, warnings: string[]): Row {
  const status = text(order.status, 40);
  const out: Row = {
    id: order.id,
    nummer: text(String(order.number ?? order.id), 40),
    status,
    concept: status === "pending",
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
  if (warnings.length) out.waarschuwingen = warnings;
  return out;
}
