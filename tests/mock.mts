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
