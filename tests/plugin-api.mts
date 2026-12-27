// A small plugin API for the plugin tests: a real (in-memory) database, settings, routes, functions and To confirm.
import { DatabaseSync } from "node:sqlite";

export type Handler = (c: any) => any;

/** Loads a plugin. `state` keeps the settings and the database, so a test can load it again after an update. */
export function load(register: (api: any) => void, state: { db: DatabaseSync; settings: Map<string, any>; migrated?: number } = { db: new DatabaseSync(":memory:"), settings: new Map() }, options: { available?: (userId: string) => string[]; users?: any[] } = {}) {
  const { db, settings } = state;
  const routes: Record<string, Handler> = {}, tools: Record<string, any> = {}, guards: Record<string, any> = {}, slots: Record<string, any> = {};
  const items = new Map<string, any>(), logs: string[] = [];
  let definition: any, decide: any, listener: any = {};
  const log = (...args: unknown[]) => void logs.push(args.map(String).join(" "));
  const router = (prefix: string) => Object.fromEntries(["get", "post", "put", "delete"].map((method) => [method, (path: string, fn: Handler) => (routes[`${method.toUpperCase()} ${prefix}${path}`] = fn)]));
  const fieldDefault = (key: string) => definition?.fields.find((f: any) => f.name === key)?.default;
  const get = (key: string) => (settings.has(key) ? structuredClone(settings.get(key)) : fieldDefault(key));
  const api: any = {
    publicUrl: "https://core.example.com",
    db: {
      all: (sql: string, ...p: any[]) => db.prepare(sql).all(...p),
      get: (sql: string, ...p: any[]) => db.prepare(sql).get(...p),
      run: (sql: string, ...p: any[]) => void db.prepare(sql).run(...p),
      tx: (fn: () => unknown) => fn(),
    },
    migrate: (list: string[]) => { for (const sql of list.slice(state.migrated ?? 0)) db.exec(sql); state.migrated = list.length; },
    settings: { get, set: (k: string, v: any) => void settings.set(k, structuredClone(v)), remove: (k: string) => void settings.delete(k), define: (d: any) => (definition = d), values: () => Object.fromEntries(definition.fields.map((f: any) => [f.name, get(f.name)])) },
    log: { info: log, warn: log, error: log },
    texts() {}, nav() {}, help: { instructions() {}, register() {} },
    frame: { libraries: [{ id: "chartjs", title: "Chart.js" }] },
    markdown: { render: (x: string) => x },
    users: { list: () => options.users ?? [], get: () => undefined, tools: async () => [], mailEnabled: () => false },
    tools: { register: (def: any) => (tools[def.name] = def), available: async (id: string) => (options.available?.(id) ?? []).map((qualifiedName) => ({ qualifiedName, level: "read" })), error: (code: string, message: string) => Object.assign(new Error(message), { code }) },
    guard: (name: string, fn: any) => (guards[name] = fn),
    on: (name: string, fn: any) => (listener[name] = fn),
    slots: { register: (name: string, fn: any) => (slots[name] = fn) },
    routes: (fn: any) => fn(router("")),
    adminRoutes: (fn: any) => fn(router("admin:")),
    pending: {
      add: (input: any) => {
        // The limits of Tailr Core
        for (const value of Object.values(input.details ?? {})) if (Array.isArray(value) && (value.length > 50 || value.some((x) => x.length > 300))) throw new Error("details too long");
        const id = `pp_${items.size + 1}`;
        items.set(id, { ...structuredClone(input), id, status: "pending" });
        return id;
      },
      get: (id: string) => items.get(id),
      open: (_kind: string, key: string) => [...items.values()].find((i) => i.key === key && i.status === "pending")?.id,
      cancel: (id: string) => Boolean(Object.assign(items.get(id), { status: "cancelled" })),
      onDecide: (_kind: string, fn: any) => (decide = fn),
    },
  };
  register(api);
  return {
    state, db, settings, routes, tools, guards, slots, items, logs, listener,
    /** Calls a route: the answer as { status, body } */
    call: async (route: string, principal: any, params: Record<string, string> = {}, body: unknown = {}) =>
      routes[route]({ get: () => principal, req: { param: (n: string) => params[n], query: (n: string) => params[n], json: async () => body }, json: (b: any, status = 200) => ({ status, body: b }) }),
    /** As Tailr Core does when an administrator decides: an error leaves the item failed */
    decide: async (id: string, decision: "confirm" | "reject") => { await decide(items.get(id), decision, { id: "admin", name: "Ann" }); items.get(id).status = "done"; },
    /** As the settings page: stores the values, then onChange with the fields that changed */
    save: (values: Record<string, any>) => {
      const changed = Object.keys(values).filter((k) => JSON.stringify(settings.get(k) ?? null) !== JSON.stringify(values[k] ?? null));
      for (const k of changed) settings.set(k, values[k]);
      if (changed.length) definition.onChange?.(api.settings.values(), changed, { principal: { name: "Ann" } });
    },
  };
}
