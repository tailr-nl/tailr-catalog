import { dayNumber, divisionOf, type Row } from "./exact";

/** Gedeelde hulpfuncties voor de losse lijsten: administratie, periode, aantal en de lijsten voor apps. */

export const has = (v: unknown) => v !== undefined && v !== null && v !== "";

/** Dezelfde ctx, voor de administratie die is meegegeven; zonder division die uit de instellingen. */
export function inDivision(ctx: any, division: unknown): any {
  if (!has(division)) return ctx;
  const d = String(division).trim();
  if (!/^\d{1,10}$/.test(d)) ctx.fail("invalid_input", "division must be the number of an administration");
  return { vars: { ...ctx.vars, DIVISION: d }, fail: (code: string, message: string) => ctx.fail(code, message), request: (r: unknown) => ctx.request(r) };
}

/** Voorwaarden voor een periode op een datumveld: begin inclusief, eind exclusief. */
export function periodFilter(ctx: any, field: string, start: unknown, end: unknown): string[] {
  const out: string[] = [];
  for (const [name, value, op] of [["start_date", start, "ge"], ["end_date", end, "lt"]] as const) {
    if (!has(value)) continue;
    if (dayNumber(value) === null) ctx.fail("invalid_input", `${name} must be a valid date YYYY-MM-DD`);
    out.push(`${field} ${op} datetime'${value}T00:00:00'`);
  }
  return out;
}

/** Voorwaarde op een geheel getal. */
export function numberFilter(ctx: any, field: string, name: string, value: unknown): string[] {
  if (!has(value)) return [];
  if (!Number.isInteger(value) || (value as number) < 1 || (value as number) > 2147483647) ctx.fail("invalid_input", `${name} must be a positive whole number`);
  return [`${field} eq ${value}`];
}

export function limitOf(ctx: any, value: unknown): number {
  const n = has(value) ? Number(value) : 200;
  if (!Number.isInteger(n) || n < 1 || n > 1000) ctx.fail("invalid_input", "max_items must be a whole number from 1 to 1000");
  return n;
}

export interface ListArgs { filter?: string; select?: string; top?: number; orderby?: string; division?: string }

/** Een lijst voor een app: de vraag gaat door zoals gegeven en het antwoord houdt de vorm van Exact. */
export async function appList(ctx: any, resource: string, args: ListArgs, leaveOut: string[] = []): Promise<unknown> {
  const own = inDivision(ctx, args.division);
  const query: Record<string, string | number> = {};
  for (const name of ["filter", "select", "top", "orderby"] as const) if (has(args[name])) query[`$${name}`] = args[name]!;
  const { data } = await own.request({ method: "GET", path: `/${divisionOf(own)}/${resource}`, query });
  // Exact geeft de regels als d of als d.results
  const rows = Array.isArray(data?.d) ? data.d : data?.d?.results;
  if (Array.isArray(rows)) for (const row of rows as Row[]) for (const field of leaveOut) if (row && typeof row === "object") delete row[field];
  return data;
}
