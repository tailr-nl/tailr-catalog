// Test van de plugin Koppelingen goedkeuren tegen een nagebootste plugin-API: wie krijgt de invullink?
import assert from "node:assert/strict";
import { register } from "../plugins/koppelingen-goedkeuren/index.ts";

const JOEP = { type: "user", id: "u_joep", name: "Joep", email: "joep@example.nl", isAdmin: true, roleIds: [], via: "session" };
const PIET = { ...JOEP, id: "u_piet", name: "Piet", email: "piet@example.nl" };
const CATALOG = [{ id: "winkel", vars: [{ name: "SHOP", secret: false }, { name: "API_KEY", secret: true }] }];
const HOUR = 3_600_000;

function setup(answer: (body: any, n: number) => { status: number; data: unknown }, settings: Record<string, unknown> = { scope: "always" }, reads: Record<string, unknown> = {}) {
  const calls: any[] = [], mails: string[] = [], logs: string[] = [], items = new Map<string, any>();
  const grants = new Map<string, number>();
  const users: any[] = [{ ...JOEP, disabled: false }, { ...PIET, disabled: false }];
  const hooks: any = { on: {}, slots: {}, routes: {} };
  const log = (...args: unknown[]) => void logs.push(args.map(String).join(" "));
  register({
    publicUrl: "https://core.example.nl",
    migrate() {}, nav() {}, texts() {},
    db: { all: () => [], get: (_: string, user: string, adapter: string) => (grants.get(`${user}|${adapter}`) ?? 0) > Date.now() ? { request_id: "x" } : undefined, run: (sql: string, ...a: any[]) => { if (/_grants/.test(sql)) grants.set(`${a[0]}|${a[1]}`, Date.parse(a[3])); } },
    settings: { get: (k: string) => settings[k], set() {}, remove() {}, define() {} },
    log: { info: log, warn: log, error: log },
    users: { list: () => users, get: (id: string) => users.find((u) => u.id === id), mailEnabled: () => true },
    sendMail: async (to: string, subject: string, text: string) => void mails.push(`${to}\n${subject}\n${text}`),
    guard: (_: string, fn: any) => (hooks.guard = fn),
    on: (event: string, fn: any) => (hooks.on[event] = fn),
    slots: { register: (slot: string, fn: any) => (hooks.slots[slot] = fn) },
    adminRoutes: (fn: any) => fn({ get: (p: string, h: any) => (hooks.routes[`GET ${p}`] = h), post: (p: string, h: any) => (hooks.routes[`POST ${p}`] = h) }),
    pending: {
      open: (_: string, key: string) => [...items.values()].find((i) => i.key === key)?.id,
      add: (input: any) => { const id = `pp_${items.size + 1}`; items.set(id, { ...input, id }); return id; },
      onDecide: (_: string, fn: any) => (hooks.decide = fn),
    },
    // Zoals de kern: ook een aanroep van de plugin zelf gaat langs de guard
    adminFetch: async (userId: string, method: string, path: string, body: any) => {
      if (method === "GET") return reads[path] ? { status: 200, data: reads[path] } : path === "/api/admin/catalog" ? { status: 200, data: CATALOG } : { status: 404, data: { error: "Not found" } };
      const denied = await hooks.guard({ principal: { ...JOEP, id: userId, via: "internal" }, method, path, body });
      if (denied) return { status: 403, data: { error: denied.deny } };
      calls.push({ userId, method, path, body });
      return answer(body, calls.length);
    },
  } as any);
  const request = (route: string, principal: any, id?: string) => {
    const c = { get: () => principal, req: { param: () => id }, header() {}, json: (body: any, status = 200) => ({ status, body }) };
    return hooks.routes[route](c);
  };
  return {
    calls, mails, logs, items, hooks, grants, users,
    ask: (path: string, body: unknown, principal: any = JOEP, method = "POST") => hooks.guard({ principal, method, path, body }),
    confirm: (id: string, approver: any = PIET) => hooks.decide(items.get(id), "confirm", approver),
    open: (principal: any, id: string) => request("POST /unfinished/:id/open", principal, id),
    status: (principal: any) => request("GET /status", principal),
    blocks: (user: any) => hooks.slots["admin.overview"](user),
  };
}
const link = (token: string, ms = HOUR / 2) => ({ status: 202, data: { created: false, setupUrl: `https://core.example.nl/complete-connection?token=${token}`, expiresAt: new Date(Date.now() + ms).toISOString() } });
const BODY = { adapterId: "winkel", slug: "winkel", name: "Winkel", expectedRevision: "r1", vars: { SHOP: "mijnwinkel", API_KEY: "zeer-geheim" } };

// Koppeling uit de beheeromgeving: de aanvrager krijgt de link, de goedkeurder uitleg.
{
  const t = setup(() => link("tok-1"));
  const denied = await t.ask("/api/admin/connections", BODY);
  assert.equal(denied.code, "approval_required");
  assert.match(denied.deny, /you finish it yourself/);
  assert.match(t.items.get("pp_1").summary.nl, /aanvrager hem zelf af .* vult daar zelf het adres/);

  const result = await t.confirm("pp_1");
  assert.equal(result.finishedBy, "Joep");
  assert.match(result.message.nl, /Joep maakt dit zelf af/);
  // Het geheim ging niet mee, de rest wel
  assert.deepEqual(t.calls[0].body.vars, { SHOP: "mijnwinkel" });
  assert.equal(t.calls[0].userId, JOEP.id);

  assert.deepEqual(await t.open(JOEP, "pp_1"), { status: 200, body: { href: "/complete-connection?token=tok-1" } });
  assert.equal((await t.open(PIET, "pp_1")).status, 404);
  assert.equal((await t.open({ ...JOEP, via: "internal" }, "pp_1")).status, 404);
  assert.equal((await t.open(JOEP, "pp_9")).status, 404);

  const [block] = t.blocks(JOEP);
  assert.equal(block.actions[0].post, "unfinished/pp_1/open");
  assert.equal(block.actions[0].admin, true);
  assert.deepEqual(t.blocks(PIET), []);
  assert.equal((await t.status(JOEP)).body.unfinished.length, 1);
  assert.equal((await t.status(PIET)).body.unfinished.length, 0);

  // Nergens anders de link of het geheim
  assert.equal(t.mails.length, 1);
  assert.match(t.mails[0], /^joep@example\.nl/);
  assert.match(t.mails[0], /Finish it yourself[\s\S]*Maak het zelf af/);
  const elsewhere = JSON.stringify([result, t.mails, t.logs, block, (await t.status(JOEP)).body]);
  assert.doesNotMatch(elsewhere, /tok-1|complete-connection|zeer-geheim/);

  // Een andere link die is afgemaakt telt niet; de eigen link wel, en dan is de knop weg
  const done = (token: string, status = 201) => t.hooks.on["admin.completed"]({ principal: JOEP, method: "POST", path: `/api/admin/setup-links/${token}`, status, at: "" });
  done("tok-2");
  done("tok-1", 422);
  assert.equal(t.blocks(JOEP).length, 1);
  done("tok-1");
  assert.deepEqual(t.blocks(JOEP), []);
  assert.equal((await t.open(JOEP, "pp_1")).status, 404);
}

// Verlopen link: de knop vraagt één nieuwe, ook bij twee keer klikken. Na een tijdelijke fout blijft de knop staan,
// en pas als het niet meer kan is hij weg.
{
  const t = setup((_, n) => (n === 1 ? link("oud", -1) : n === 2 ? link("nieuw", -1)
    : n === 3 ? { status: 503, data: { error: "Not available" } }
    : n === 4 ? { status: 409, data: { error: "This short name is already in use" } }
    : { status: 409, data: { error: "The connector changed", code: "connector_changed" } }));
  await t.ask("/api/admin/connections", BODY);
  await t.confirm("pp_1");
  const [a, b] = await Promise.all([t.open(JOEP, "pp_1"), t.open(JOEP, "pp_1")]);
  assert.equal(a.body.href, "/complete-connection?token=nieuw");
  assert.deepEqual(a, b);
  assert.equal(t.calls.length, 2);
  assert.deepEqual(t.calls[1].body, t.calls[0].body);
  for (const reason of [/Not available\. Try again later/, /already in use\. Try again later/]) {
    const later = await t.open(JOEP, "pp_1");
    assert.equal(later.status, 409);
    assert.match(later.body.error, reason);
    assert.equal(t.blocks(JOEP).length, 1);
  }
  const failed = await t.open(JOEP, "pp_1");
  assert.equal(failed.status, 409);
  assert.match(failed.body.error, /changed\. Make the request again/);
  // Het scherm vertaalt de tekst met de reden erin
  assert.equal(failed.body.errorText, "{reason}. Make the request again if you still need it.");
  assert.deepEqual(failed.body.errorValues, { reason: "The connector changed" });
  assert.deepEqual(t.blocks(JOEP), []);
}

// Zonder vastgelegde versie werkt de eerste link gewoon, maar vraagt de knop geen nieuwe. Zit de connector zelf in het
// verzoek, dan staat de versie vast en kan het wel.
{
  for (const [ms, status] of [[HOUR, 200], [-1, 409]]) {
    const t = setup(() => link("tok", ms));
    await t.ask("/api/admin/connections", { ...BODY, expectedRevision: undefined });
    await t.confirm("pp_1");
    const res = await t.open(JOEP, "pp_1");
    assert.equal(res.status, status);
    assert.equal(t.calls.length, 1);
    if (status === 409) { assert.match(res.body.error, /Make the request again/); assert.deepEqual(t.blocks(JOEP), []); }
  }
  const t = setup((_, n) => link(`tok-${n}`, -1));
  await t.ask("/api/admin/connections", { ...BODY, expectedRevision: undefined, adapterId: undefined, adapter: { id: "eigen" } });
  await t.confirm("pp_1");
  assert.equal((await t.open(JOEP, "pp_1")).body.href, "/complete-connection?token=tok-2");
}

// Zelf goedkeuren: dan is er juist nog wel iets te doen.
{
  const t = setup(() => link("tok"), { scope: "always", allowSelf: true });
  await t.ask("/api/admin/connections", BODY);
  const { message } = await t.confirm("pp_1", JOEP);
  assert.match(message.nl, /Maak dit nu zelf af/);
  assert.doesNotMatch(message.nl, /niets meer/);
}

// Na 24 uur kan de aanvrager niets meer openen.
{
  const t = setup(() => link("tok"));
  await t.ask("/api/admin/connections", BODY);
  await t.confirm("pp_1");
  const now = Date.now;
  Date.now = () => now() + 25 * HOUR;
  try { assert.equal((await t.open(JOEP, "pp_1")).status, 404); } finally { Date.now = now; }
}

// Onbekende connector: geen enkele waarde gaat mee. Een meegestuurde connector zegt zelf wat geheim is.
{
  const t = setup(() => link("tok"));
  await t.ask("/api/admin/connections", { ...BODY, adapterId: "onbekend" });
  await t.confirm("pp_1");
  assert.deepEqual(t.calls[0].body.vars, {});
  await t.ask("/api/admin/connections", { ...BODY, adapterId: undefined, adapter: { id: "eigen", vars: CATALOG[0].vars } });
  await t.confirm("pp_2");
  assert.deepEqual(t.calls[1].body.vars, { SHOP: "mijnwinkel" });
  // Zegt de connector niets over geheim, dan is de instelling geheim
  await t.ask("/api/admin/connections", { ...BODY, adapterId: undefined, adapter: { id: "eigen2", vars: [{ name: "SHOP", secret: false }, { name: "API_KEY" }] } });
  await t.confirm("pp_3");
  assert.deepEqual(t.calls[2].body.vars, { SHOP: "mijnwinkel" });
}

// Nieuwe versie die eerst nieuwe instellingen vraagt, via de AI: ook dan is de link voor de aanvrager.
// Een ander verzoek kan de vorige link hebben vervangen, dus de knop vraagt elke keer een nieuwe.
{
  const t = setup((_, n) => link(`upd-${n}`), { scope: "ai" });
  await t.ask("/api/admin/connections/con_1/update-adapter", { expectedRevision: "r2" }, { ...JOEP, via: "internal" });
  const result = await t.confirm("pp_1");
  assert.equal(result.finishedBy, "Joep");
  assert.doesNotMatch(JSON.stringify(result), /upd/);
  assert.equal((await t.open(JOEP, "pp_1")).body.href, "/complete-connection?token=upd-2");
  assert.equal((await t.open(JOEP, "pp_1")).body.href, "/complete-connection?token=upd-3");
}

// Bijwerken zonder vastgelegde versie: vernieuwen mag niet, dus de eerste link werkt tot hij verloopt.
{
  const t = setup((_, n) => link(`upd-${n}`));
  await t.ask("/api/admin/connections/con_1/update-adapter", {});
  await t.confirm("pp_1");
  for (let i = 0; i < 2; i++) assert.equal((await t.open(JOEP, "pp_1")).body.href, "/complete-connection?token=upd-1");
  const now = Date.now;
  Date.now = () => now() + HOUR;
  try {
    const res = await t.open(JOEP, "pp_1");
    assert.equal(res.status, 409);
    assert.match(res.body.error, /expired\. Make the request again/);
  } finally { Date.now = now; }
  assert.deepEqual(t.blocks(JOEP), []);
  assert.equal(t.calls.length, 1);
}

// Zonder invulpagina blijft alles zoals het was: uitvoeren en de uitkomst teruggeven, of mislukken.
{
  const t = setup((_, n) => (n === 1 ? { status: 201, data: { id: "src_1" } } : { status: 400, data: { error: "Unknown source" } }));
  await t.ask("/api/admin/sources", { name: "Bron", repo: "a/b" });
  assert.deepEqual(await t.confirm("pp_1"), { status: 201, data: { id: "src_1" } });
  assert.match(t.mails[0], /and carried out[\s\S]*en uitgevoerd/);
  assert.deepEqual(t.blocks(JOEP), []);
  await t.ask("/api/admin/sources", { name: "Bron", repo: "a/c" });
  await assert.rejects(t.confirm("pp_2"), /failed \(400\): Unknown source/);
}

// Alleen wat via de AI komt: de beheeromgeving gaat gewoon door; een koppeling via de AI blijft vooraf goedkeuren.
{
  const t = setup(() => link("tok"), { scope: "ai" });
  assert.equal(await t.ask("/api/admin/connections", BODY), undefined);
  await t.ask("/api/admin/connections", BODY, { ...JOEP, via: "internal" });
  assert.ok((await t.confirm("pp_1")).grantedUntil);
  assert.equal(t.calls.length, 0);
}

// De goedkeurder ziet de connector die Tailr Core echt gebruikt, met alles wat hij doet.
const AI = { ...JOEP, via: "internal" };
const OWN = {
  id: "eigen", name: "Eigen", version: "1.0.0", type: "rest", baseUrl: "https://api.example.nl", hosts: ["cdn.example.nl"], auth: { type: "oauth2", tokenUrl: "https://login.example.nl/token" },
  tools: Array.from({ length: 60 }, (_, i) => ({ name: `f${i}`, level: "read", path: `/f${i}` })), scripts: [{ name: "code", level: "write", requests: [{ method: "POST", path: "/orders" }] }],
  webhooks: [{ name: "berichten" }], files: { "tools/x.ts": "abc", "context.md": "Uitleg voor de AI ".repeat(100) }, iets: 1,
};
{
  const t = setup(() => link("tok"), { scope: "ai" });
  // "adapter" in een opslagverzoek negeert Tailr Core: de kaart gaat over de connector zelf
  await t.ask("/api/admin/adapters", { ...OWN, adapter: { id: "winkel", name: "Winkel" }, connect: { slug: "eigen", values: { SHOP: "geheim-adres" } } }, AI);
  const d = t.items.get("pp_1").details;
  assert.deepEqual([d.Connector, d["Connector name / Naam connector"], d["Version / Versie"], d["Address / Adres"]], ["eigen", "Eigen", "1.0.0", "https://api.example.nl"]);
  assert.deepEqual(d["Functions with code / Functies met code"], ["code (write), POST /orders"]);
  assert.deepEqual(d.Webhooks, ["berichten"]);
  assert.deepEqual(d["Unknown parts / Onbekende onderdelen"], ["iets", "adapter"]);
  assert.ok(d["Sign-in / Inloggen"].includes("https://login.example.nl/token") && d["Files (characters) / Bestanden (tekens)"].includes("tools/x.ts (3)"));
  assert.match(d["Connect / Koppelen"], /ook een koppeling/);
  assert.deepEqual([d["Short name / Korte naam"], d["Settings / Instellingen"]], ["eigen", ["SHOP"]]);
  assert.doesNotMatch(JSON.stringify(d), /geheim-adres/);
  // Binnen de grenzen van Tailr Core, en wat wegvalt wordt genoemd
  assert.equal(d["Functions / Functies"].length, 50);
  assert.match(d["Functions / Functies"][49], /and 11 more .* en nog 11/);
  for (const v of Object.values<any>(d)) assert.ok(Array.isArray(v) ? v.length <= 50 && v.every((x) => x.length <= 300) : v.length <= 1000);
}

// Ook welke andere koppelingen en functies de code gebruikt, en de SQL van een databaseconnector.
{
  const t = setup(() => link("tok"), { scope: "ai" });
  await t.ask("/api/admin/adapters", { ...OWN, requires: [{ alias: "boeken", adapter: "exact-online" }], scripts: [{ name: "code", level: "write", uses: ["boeken.create_entry", "f1"], requests: [] }, { name: "los", level: "read", uses: [] }] }, AI);
  const d = t.items.get("pp_1").details;
  assert.deepEqual(d["Code calls / Code roept aan"], ["code: boeken.create_entry, f1"]);
  assert.deepEqual(d["Needs connections / Heeft koppelingen nodig"], ["boeken: exact-online"]);
  assert.equal(d.SQL, undefined);
  await t.ask("/api/admin/adapters", { id: "db", name: "DB", type: "database", tools: [
    { name: "lang", level: "read", sql: `SELECT '${"x".repeat(5000)}'` },
    { name: "orders", level: "write", sql: `UPDATE orders\n  SET note = '${"y".repeat(300)}'\n  WHERE id = :id` },
  ] }, AI);
  const { SQL } = t.items.get("pp_2").details;
  assert.equal(SQL.length, 7);
  assert.match(SQL[4], /lang: 50\d\d characters/);
  assert.match(SQL.slice(5).join(""), /^orders: UPDATE orders ⏎ SET note = 'y{300}' ⏎ WHERE id = :id$/);
}

// Een toestemming geldt voor de connector uit de catalogus, niet voor een meegestuurde met hetzelfde id.
{
  const t = setup(() => link("tok"), { scope: "ai" }, { "/api/admin/adapters/winkel": { id: "winkel", name: "Winkel", version: "2.0.0", baseUrl: "https://winkel.example.nl" } });
  const body = { adapterId: "winkel", slug: "winkel", name: "Winkel" };
  await t.ask("/api/admin/connections", body, AI);
  assert.equal(t.items.get("pp_1").details["Address / Adres"], "https://winkel.example.nl");
  await t.confirm("pp_1");
  assert.equal(await t.ask("/api/admin/connections", body, AI), undefined);
  assert.equal(await t.ask("/api/admin/setup-guides", { adapterId: "winkel" }, AI), undefined);
  const own = { ...body, adapter: { ...OWN, id: "winkel" } };
  assert.equal((await t.ask("/api/admin/connections", own, AI)).code, "approval_required");
  assert.match(t.items.get("pp_2").details["Origin / Herkomst"], /niet uit de catalogus/);
  assert.equal(t.items.get("pp_2").details["Address / Adres"], OWN.baseUrl);
  await t.confirm("pp_2");
  assert.equal(await t.ask("/api/admin/connections", own, AI), undefined);
  assert.equal((await t.ask("/api/admin/connections", { ...own, adapter: { ...own.adapter, baseUrl: "https://anders.example.nl" } }, AI)).code, "approval_required");
}

// Een stappenplan gaat door zolang de toestemming geldt; daarna eerst opnieuw vragen.
{
  const t = setup(() => link("tok"), { scope: "ai" }, {
    "/api/admin/setup-guides/sg_1": { guideId: "sg_1", connection: { adapterId: "winkel", id: null } },
    "/api/admin/setup-guides/sg_2": { guideId: "sg_2", connection: { adapterId: "winkel", id: "con_1" } },
  });
  const next = (id: string, principal: any = AI) => t.ask(`/api/admin/setup-guides/${id}/next`, { done: true }, principal);
  assert.equal((await next("sg_1")).code, "approval_required");
  await t.confirm("pp_1");
  assert.equal(await next("sg_1"), undefined);
  t.grants.set("u_joep|winkel", Date.now() - 1);
  assert.equal((await t.ask("/api/admin/setup-guides/sg_1/resume", {}, AI)).code, "approval_required");
  assert.equal(await next("sg_2"), undefined); // de koppeling bestaat al
  assert.equal(await next("sg_1", JOEP), undefined);
}

// Bijwerken, een bron wijzigen en een zipbestand.
{
  const t = setup((body) => ({ status: 200, data: { ok: true, body } }), { scope: "ai" }, { "/api/admin/catalog/updates": { connectors: [{ id: "con_1", moduleId: "winkel", name: "Mijn winkel", from: "1.0.0", to: "2.0.0", changes: ["Nieuwe host"] }] } });
  await t.ask("/api/admin/connections/con_1/update-adapter", { expectedRevision: "r2" }, AI);
  const d = t.items.get("pp_1").details;
  assert.deepEqual([d["Connection / Koppeling"], d["Name / Naam"], d["Current version / Huidige versie"], d["New version / Nieuwe versie"], d["What changes / Wat verandert"]], ["con_1", "Mijn winkel", "1.0.0", "2.0.0", ["Nieuwe host"]]);
  await t.ask("/api/admin/sources", { name: "Bron", repo: "a/b", url: "https://git.example.nl/x.git", ref: "dev", path: "map" }, AI);
  const s = t.items.get("pp_2").details;
  assert.deepEqual([s.Repo, s["Branch or tag / Branch of tag"], s["Folder / Map"]], ["https://git.example.nl/x.git", "dev", "map"]);
  const patch = (body: unknown) => t.ask("/api/admin/sources/src_1", body, AI, "PATCH");
  assert.equal(await patch({ enabled: false, name: "Nieuw" }), undefined);
  assert.equal((await patch({ url: "https://git.example.nl/y.git" })).code, "approval_required");
  await t.confirm("pp_3");
  assert.equal(t.calls.at(-1).method, "PATCH");
  assert.match((await t.ask("/api/admin/adapters/upload", undefined, AI)).deny, /zip/);
  assert.equal(await t.ask("/api/admin/adapters/upload", undefined, JOEP), undefined);
}

// Een connector met connect: de kaart noemt ook de koppeling die erbij komt en welke bestaande koppelingen die gebruikt.
{
  const t = setup(() => link("tok-c"), { scope: "ai" }, { "/api/admin/connections": [{ id: "con_1", name: "Boekhouding", slug: "boekhouding", adapterId: "exact" }] });
  const body = { ...OWN, vars: [{ name: "SHOP", secret: false }], slug: "genegeerd", connect: { slug: "eigen-2", name: "Eigen winkel", values: { SHOP: "waarde-uit-verzoek" }, bindings: { boeken: "con_1", anders: "con_9" } } };
  const denied = await t.ask("/api/admin/adapters", body, AI);
  assert.match(denied.deny, /the user finishes the connection/);
  const item = t.items.get("pp_1"), d = item.details;
  assert.deepEqual(item.title, { nl: "Connector opslaan en koppelen: Eigen · Eigen winkel", en: "Save connector and connect: Eigen · Eigen winkel" });
  assert.match(item.summary.en, /connector and the connection are made together/);
  assert.match(item.summary.nl, /connector en de koppeling ontstaan samen/);
  assert.equal(d["Name / Naam"], "Eigen winkel");
  assert.equal(Object.keys(d)[0], "Connect / Koppelen");
  assert.equal(d["Short name / Korte naam"], "eigen-2");
  assert.deepEqual(d["Uses connection / Gebruikt koppeling"], ["boeken: Boekhouding (boekhouding)", "anders: con_9 (unknown / onbekend)"]);
  assert.doesNotMatch(JSON.stringify(item.details), /waarde-uit-verzoek/);
  // Het hele verzoek gaat ongewijzigd door, en alleen de aanvrager krijgt de knop
  assert.equal((await t.confirm("pp_1")).finishedBy, "Joep");
  assert.deepEqual(t.calls[0].body, body);
  assert.equal((await t.open(JOEP, "pp_1")).body.href, "/complete-connection?token=tok-c");
  // Zonder connect blijft het alleen opslaan
  await t.ask("/api/admin/adapters", OWN, AI);
  assert.equal(t.items.get("pp_2").title.en, "Save connector: Eigen");
  assert.equal(t.items.get("pp_2").details["Connect / Koppelen"], undefined);
  // Een gewone koppeling toont haar bindingen ook
  await t.ask("/api/admin/connections", { adapterId: "winkel", slug: "winkel", name: "Winkel", bindings: { boeken: "con_1" } }, AI);
  assert.deepEqual(t.items.get("pp_3").details["Uses connection / Gebruikt koppeling"], ["boeken: Boekhouding (boekhouding)"]);
}

// De mail over de beslissing gaat naar het adres van nu; het verzoek bewaart geen adres, en een adres in een ouder item telt niet.
{
  const t = setup(() => ({ status: 201, data: {} }), { scope: "ai" });
  const ask = async (name: string) => { await t.ask("/api/admin/sources", { name, repo: `a/${name}` }, AI); return `pp_${t.items.size}`; };
  const decide = (id: string, decision: string) => t.hooks.decide(t.items.get(id), decision, PIET, "nee");
  const first = await ask("een");
  assert.doesNotMatch(JSON.stringify(t.items.get(first)), /@example/);
  t.users[0].email = "nieuw@example.nl";
  t.items.get(first).data.requesterEmail = "joep@example.nl";
  await decide(first, "confirm");
  await decide(await ask("twee"), "reject");
  assert.deepEqual(t.mails.map((m) => m.split("\n")[0]), ["nieuw@example.nl", "nieuw@example.nl"]);
  // Geblokkeerd of verwijderd: geen mail, de beslissing gaat gewoon door
  t.users[0].disabled = true;
  assert.deepEqual(await decide(await ask("drie"), "reject"), { rejected: true });
  t.users.shift();
  assert.deepEqual(await decide(await ask("vier"), "reject"), { rejected: true });
  assert.equal(t.mails.length, 2);
}
