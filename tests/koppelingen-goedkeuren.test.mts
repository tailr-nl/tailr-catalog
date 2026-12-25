// Test van de plugin Koppelingen goedkeuren tegen een nagebootste plugin-API: wie krijgt de invullink?
import assert from "node:assert/strict";
import { register } from "../plugins/koppelingen-goedkeuren/index.ts";

const JOEP = { type: "user", id: "u_joep", name: "Joep", email: "joep@example.nl", isAdmin: true, roleIds: [], via: "session" };
const PIET = { ...JOEP, id: "u_piet", name: "Piet", email: "piet@example.nl" };
const CATALOG = [{ id: "winkel", vars: [{ name: "SHOP", secret: false }, { name: "API_KEY", secret: true }] }];
const HOUR = 3_600_000;

function setup(answer: (body: any, n: number) => { status: number; data: unknown }, settings: Record<string, unknown> = { scope: "always" }) {
  const calls: any[] = [], mails: string[] = [], logs: string[] = [], items = new Map<string, any>();
  const hooks: any = { on: {}, slots: {}, routes: {} };
  const log = (...args: unknown[]) => void logs.push(args.map(String).join(" "));
  register({
    publicUrl: "https://core.example.nl",
    migrate() {}, nav() {}, texts() {},
    db: { all: () => [], get: () => undefined, run() {} },
    settings: { get: (k: string) => settings[k], set() {}, remove() {}, define() {} },
    log: { info: log, warn: log, error: log },
    users: { list: () => [{ ...JOEP, disabled: false }, { ...PIET, disabled: false }], mailEnabled: () => true },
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
      if (method === "GET") return { status: 200, data: CATALOG };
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
    calls, mails, logs, items, hooks,
    ask: (path: string, body: unknown, principal: any = JOEP) => hooks.guard({ principal, method: "POST", path, body }),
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
