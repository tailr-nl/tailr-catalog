// Een nagebootste ctx zoals Tailr Core die aan een code-functie geeft.
export class Fail extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export type Handler = (req: { method: string; path: string; query?: any; body?: any }) => any;

export function makeCtx(opts: { vars?: Record<string, string>; now?: string; routes: Record<string, any>; calls?: Record<string, (args: any) => any> }) {
  const log: string[] = [];
  const requests: { method: string; path: string; query?: any; body?: any }[] = [];
  const ctx = {
    vars: opts.vars ?? {},
    now: Date.parse(opts.now ?? "2026-12-14T12:00:00Z"),
    today: (opts.now ?? "2026-12-14").slice(0, 10),
    log: (...a: unknown[]) => log.push(a.join(" ")),
    fail(code: string, message: string): never {
      throw new Fail(code, message);
    },
    async request(req: { method: string; path: string; query?: any; body?: any; headers?: any; responseType?: string }) {
      requests.push(req);
      const route = opts.routes[`${req.method} ${req.path}`];
      if (route === undefined) {
        const e: any = new Error("Not found");
        e.status = 404;
        e.code = "not_found";
        throw e;
      }
      const data = typeof route === "function" ? route(req) : route;
      if (data && data.__status) {
        const e: any = new Error(data.message ?? "error");
        e.status = data.__status;
        e.data = data.body;
        throw e;
      }
      if (data && data.__base64 !== undefined) {
        // Binair antwoord (ctx.request responseType "base64", tailr-core#495); __oldCore: zoals een core zonder die optie
        if (data.__oldCore) return { status: 200, headers: data.__headers ?? {}, data: "%PDF-\ufffd\ufffd" };
        return { status: 200, headers: data.__headers ?? {}, data: data.__base64, size: Buffer.from(data.__base64, "base64").length };
      }
      if (data && data.__headers) return { status: 200, headers: data.__headers, data: data.data };
      return { status: 200, headers: {}, data };
    },
    async call(name: string, args: any) {
      const fn = opts.calls?.[name];
      if (!fn) throw new Fail("script_error", `function ${name} not in uses`);
      return fn(args);
    },
  };
  return { ctx, log, requests };
}

export async function fails(p: Promise<unknown>, code: string, re?: RegExp) {
  try {
    await p;
  } catch (e: any) {
    if (e.code !== code) throw new Error(`expected ${code}, got ${e.code}: ${e.message}`);
    if (re && !re.test(e.message)) throw new Error(`message ${JSON.stringify(e.message)} does not match ${re}`);
    return;
  }
  throw new Error(`expected failure ${code}, but it succeeded`);
}

type Declared = { name: string; method?: string; path: string; params?: Record<string, { in: string; apiName?: string }>; transform?: { select?: Record<string, string>; exclude?: string[] } };

/**
 * De gewone functies van een connector voor ctx.call, zoals Tailr Core ze uitvoert: het verzoek met de
 * parameters uit het manifest, en daarna het veldfilter (transform). Zo test een code-functie met precies
 * de velden die ze echt krijgt.
 */
export function declaredCalls(manifest: { tools: Declared[] }, request: (req: { method: string; path: string; query?: any }) => Promise<{ data: any }>): Record<string, (args: any) => Promise<any>> {
  const at = (value: any, parts: string[]): any =>
    !parts.length || value === undefined || value === null ? value : Array.isArray(value) ? value.map((v) => at(v, parts)) : typeof value === "object" ? at(value[parts[0]!], parts.slice(1)) : undefined;
  const drop = (value: any, parts: string[]): void => {
    if (Array.isArray(value)) return value.forEach((v) => drop(v, parts));
    if (!value || typeof value !== "object") return;
    if (parts.length === 1) delete value[parts[0]!];
    else drop(value[parts[0]!], parts.slice(1));
  };
  return Object.fromEntries(manifest.tools.map((tool) => [tool.name, async (args: Record<string, unknown>) => {
    let path = tool.path;
    const query: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(args)) {
      const param = tool.params?.[name];
      if (!param) throw new Fail("invalid_input", `${tool.name}: unknown field ${name}`);
      if (param.in === "path") path = path.replace(`{${param.apiName ?? name}}`, encodeURIComponent(String(value)));
      else query[param.apiName ?? name] = value;
    }
    const data = structuredClone((await request({ method: tool.method ?? "GET", path, query })).data);
    for (const field of tool.transform?.exclude ?? []) drop(data, field.split("."));
    // Met privacy gaan alleen de velden uit sensitivity door
    const allowed = Object.keys((tool as { privacy?: { sensitivity: Record<string, string> } }).privacy?.sensitivity ?? {}).map((p) => p.split("."));
    const keep = (value: any, paths: string[][]): any => {
      if (Array.isArray(value)) return value.map((v) => keep(v, paths));
      if (paths.some((p) => !p.length) || !value || typeof value !== "object") return value;
      return Object.fromEntries(Object.entries(value).filter(([k]) => paths.some((p) => p[0] === k)).map(([k, v]) => [k, keep(v, paths.filter((p) => p[0] === k).map((p) => p.slice(1)))]));
    };
    const select = tool.transform?.select;
    if (!select) return allowed.length ? keep(data, allowed) : data;
    const pick = (row: any) => Object.fromEntries(Object.entries(select).map(([key, field]) => [key, at(row, field.split("."))]));
    return Array.isArray(data) ? data.map(pick) : pick(data);
  }]));
}
