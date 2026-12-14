/**
 * Gedeelde hulpfuncties voor de Merchant Center-connector (Merchant API v1).
 */

export type Row = Record<string, any>;

const ACCOUNT = /^[0-9]{1,20}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Het Merchant Center-account: uit de invoer of de instelling van de koppeling. */
export function accountOf(ctx: any, value: unknown): string {
  const raw = value === undefined || value === null || value === "" ? ctx.vars?.MERCHANT_ID : value;
  const s = String(raw ?? "").trim().replace(/^accounts\//, "");
  if (!s) ctx.fail("invalid_input", "No account given and no Merchant Center account set for this connection. Choose one with list_accounts.");
  if (!ACCOUNT.test(s)) ctx.fail("invalid_input", "account must be the numeric Merchant Center ID");
  return s;
}

export function intIn(ctx: any, value: unknown, name: string, min: number, max: number, dflt: number): number {
  if (value === undefined || value === null || value === "") return dflt;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) ctx.fail("invalid_input", `${name} must be a whole number from ${min} to ${max}`);
  return n;
}

export function dateOf(ctx: any, value: unknown, name: string): string {
  const s = String(value ?? "").trim();
  if (!DATE.test(s) || Number.isNaN(Date.parse(s + "T00:00:00Z")) || new Date(s + "T00:00:00Z").toISOString().slice(0, 10) !== s) {
    ctx.fail("invalid_input", `${name} must be a date YYYY-MM-DD`);
  }
  return s;
}

export function pageToken(ctx: any, value: unknown): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || value.length > 2000) ctx.fail("invalid_input", "page_token must be the next_page_token from the previous answer");
  return value as string;
}

/** int64 komt van Google als tekst; maak er een getal van (0 als het ontbreekt). */
export function num(v: unknown): number {
  const n = typeof v === "number" ? v : Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
}

/** Prijs { amountMicros, currencyCode } als { value: "12.95", currency: "EUR" }. */
export function priceOf(p: Row | undefined): Row | null {
  if (!p || p.amountMicros === undefined) return null;
  const micros = BigInt(String(p.amountMicros));
  const neg = micros < 0n;
  const abs = neg ? -micros : micros;
  const whole = abs / 1_000_000n;
  const frac = (abs % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "").padEnd(2, "0");
  return { value: `${neg ? "-" : ""}${whole}.${frac}`, currency: p.currencyCode ?? null };
}

/**
 * Status per bestemming in woorden: voor elke reportingContext (bijv. FREE_LISTINGS) de landen
 * die goedgekeurd, in behandeling of afgekeurd zijn.
 */
export function destinationsOf(status: Row | undefined): Row[] {
  const list = Array.isArray(status?.destinationStatuses) ? status!.destinationStatuses : [];
  return list.map((d: Row) => ({
    reporting_context: d.reportingContext ?? null,
    approved: d.approvedCountries ?? [],
    pending: d.pendingCountries ?? [],
    disapproved: d.disapprovedCountries ?? [],
  }));
}

/** Kort oordeel over een product: disapproved als het ergens is afgekeurd, anders pending of approved. */
export function verdictOf(status: Row | undefined): string {
  const d = destinationsOf(status);
  if (d.some((x) => x.disapproved.length)) return "disapproved";
  if (d.some((x) => x.pending.length)) return "pending";
  if (d.some((x) => x.approved.length)) return "approved";
  return "unknown";
}

export function issueOf(i: Row): Row {
  return {
    code: i.code ?? null,
    severity: i.severity ?? null,
    reporting_context: i.reportingContext ?? null,
    attribute: i.attribute ?? null,
    description: i.description ?? null,
    detail: i.detail ?? null,
    resolution: i.resolution ?? null,
    countries: i.applicableCountries ?? [],
    documentation: i.documentation ?? null,
  };
}

/** Een product compact: wat in de feed staat dat ertoe doet, plus de status. */
export function shapeProduct(p: Row): Row {
  const a: Row = p.productAttributes ?? {};
  const issues = Array.isArray(p.productStatus?.itemLevelIssues) ? p.productStatus.itemLevelIssues : [];
  return {
    id: p.base64EncodedName ?? p.name ?? null,
    name: p.name ?? null,
    offer_id: p.offerId ?? null,
    content_language: p.contentLanguage ?? null,
    feed_label: p.feedLabel ?? null,
    title: a.title ?? null,
    link: a.link ?? null,
    image_link: a.imageLink ?? null,
    price: priceOf(a.price),
    sale_price: priceOf(a.salePrice),
    availability: a.availability ?? null,
    brand: a.brand ?? null,
    gtins: a.gtins ?? [],
    mpn: a.mpn ?? null,
    status: verdictOf(p.productStatus),
    destinations: destinationsOf(p.productStatus),
    issue_count: issues.length,
    last_update: p.productStatus?.lastUpdateDate ?? null,
    expires: p.productStatus?.googleExpirationDate ?? null,
  };
}

/** Fout van Google doorgeven, met een uitleg bij de bekende gevallen. */
export function rethrow(ctx: any, e: any): never {
  const status = Number(e?.status ?? 0);
  const msg = String(e?.data?.error?.message ?? e?.message ?? "unknown error");
  if (status === 401 && /not registered/i.test(msg)) {
    ctx.fail("source_auth_failed", `The Google Cloud project is not registered with this Merchant Center account yet. An administrator runs register_gcp_project once (see the README). Google: ${msg}`);
  }
  if (status === 403) ctx.fail("source_auth_failed", `Merchant Center refused access. The service account needs access to this account (Read only, plus Performance and insights for reports). Google: ${msg}`);
  if (status === 404) ctx.fail("not_found", `Not found in Merchant Center: ${msg}`);
  if (status === 400) ctx.fail("invalid_input", `Merchant Center refused the request: ${msg}`);
  throw e;
}
