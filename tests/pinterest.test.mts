// Test van de Pinterest-connector tegen een nagebootste Pinterest API v5.
import assert from "node:assert/strict";
import { fails, makeCtx } from "./mock.mts";

const tools = new URL("../connectors/pinterest/tools/", import.meta.url).href;
const listPins = (await import(tools + "list_pins.ts")).default;
const createPin = (await import(tools + "create_pin.ts")).default;
const analytics = (await import(tools + "get_pin_analytics.ts")).default;
const listBoards = (await import(tools + "list_boards.ts")).default;

const pin = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  created_at: "2026-12-01T10:00:00",
  title: "Krabpaal Eik",
  description: "Massief eiken krabpaal",
  link: "https://shop.example.com/eik",
  board_id: "100",
  media: { media_type: "image", images: { "150x150": { url: "https://i.pinimg.com/150x150/a.jpg" }, "1200x": { url: "https://i.pinimg.com/1200x/a.jpg" } } },
  creative_type: "REGULAR",
  ...extra,
});

const store: any[] = [pin("901")];
const routes: Record<string, any> = {
  "GET /pins": (r: any) => {
    assert.equal(r.query.pin_filter, "exclude_repins");
    return { items: [pin("901", { pin_metrics: { "90d": { impression: 10 } } })], bookmark: "BM1" };
  },
  "GET /boards/100/pins": () => ({ items: store, bookmark: null }),
  "POST /pins": (r: any) => {
    const p = pin("902", { title: r.body.title, link: r.body.link, description: r.body.description ?? null, alt_text: r.body.alt_text ?? null });
    store.unshift(p);
    return p;
  },
  "GET /pins/901/analytics": (r: any) => {
    assert.equal(r.query.metric_types, "IMPRESSION,SAVE,PIN_CLICK,OUTBOUND_CLICK");
    return {
      all: {
        daily_metrics: [{ date: "2026-12-01", data_status: "READY", metrics: { IMPRESSION: 5, SAVE: 1 } }],
        summary_metrics: { IMPRESSION: 120, SAVE: 7, PIN_CLICK: 9, OUTBOUND_CLICK: 4 },
        lifetime_metrics: { IMPRESSION: 900 },
      },
    };
  },
  "GET /pins/903/analytics": { __status: 404, body: { code: 50, message: "Pin not found." } },
  "GET /user_account/analytics": (r: any) => {
    assert.equal(r.query.start_date, "2026-11-14");
    assert.equal(r.query.end_date, "2026-12-13");
    return { all: { daily_metrics: [], summary_metrics: { IMPRESSION: 5000, OUTBOUND_CLICK: 80 } } };
  },
};

const { ctx, requests } = makeCtx({ vars: { DEFAULT_BOARD_ID: "100", ALLOWED_DOMAINS: "example.com" }, routes });

// list_pins: account en bord
let r: any = await listPins({ include_metrics: true }, ctx);
assert.equal(r.count, 1);
assert.equal(r.bookmark, "BM1");
assert.equal(r.pins[0].image_url, "https://i.pinimg.com/1200x/a.jpg");
assert.equal(r.pins[0].url, "https://www.pinterest.com/pin/901/");
assert.deepEqual(r.pins[0].pin_metrics, { "90d": { impression: 10 } });
assert.equal(requests.at(-1)!.query.pin_metrics, true);
r = await listPins({ board_id: "100", page_size: 10 }, ctx);
assert.equal(r.board_id, "100");
assert.equal(r.bookmark, null);
await fails(listPins({ board_id: "../x" }, ctx), "invalid_input");
await fails(listPins({ page_size: 500 }, ctx), "invalid_input");
await fails(listPins({ board_id: "555" }, ctx), "not_found");

// create_pin: invoer, domein, plaatsen, dubbel
const good = {
  image_url: "https://cdn.example.com/eik.jpg",
  title: "Krabpaal Walnoot",
  description: "Handgemaakt",
  link: "https://shop.example.com/walnoot?utm_source=pinterest",
  alt_text: "Kat op een walnoten krabpaal",
};
requests.length = 0;
r = await createPin(good, ctx);
assert.equal(r.created, true);
assert.equal(r.pin.id, "902");
const post = requests.find((q) => q.method === "POST")!;
assert.deepEqual(post.body, {
  board_id: "100",
  title: "Krabpaal Walnoot",
  link: "https://shop.example.com/walnoot?utm_source=pinterest",
  media_source: { source_type: "image_url", url: "https://cdn.example.com/eik.jpg" },
  description: "Handgemaakt",
  alt_text: "Kat op een walnoten krabpaal",
});
// Dezelfde pin nog eens: conflict, en er gaat geen POST uit
requests.length = 0;
await fails(createPin(good, ctx), "conflict", /possible_duplicate/);
assert.equal(requests.filter((q) => q.method === "POST").length, 0);
r = await createPin({ ...good, allow_duplicate: true }, ctx);
assert.equal(r.created, true);
// Afschermen vóór elk verzoek
requests.length = 0;
await fails(createPin({ ...good, image_url: "https://evil.test/x.jpg" }, ctx), "invalid_input", /example\.com/);
// De zandbak (QuickJS) heeft geen URL: de controle moet zonder werken (fout gevonden met de werkplek, 15 december 2026)
{
  const saved = globalThis.URL;
  // @ts-expect-error: zoals in de zandbak
  delete globalThis.URL;
  try {
    await fails(createPin({ ...good, image_url: "http://cdn.example.com/x.jpg" }, ctx), "invalid_input", /https/);
    await fails(createPin({ ...good, image_url: "https://user:pw@cdn.example.com/x.jpg" }, ctx), "invalid_input", /login/);
    await fails(createPin({ ...good, image_url: "https://evil.test/x.jpg" }, ctx), "invalid_input", /example\.com/);
    await fails(createPin({ ...good, image_url: "https://cdn.example.com.evil.test/x.jpg" }, ctx), "invalid_input", /example\.com/);
  } finally {
    globalThis.URL = saved;
  }
}
await fails(createPin({ ...good, link: "https://example.com.evil.test/" }, ctx), "invalid_input");
await fails(createPin({ ...good, link: "http://shop.example.com/" }, ctx), "invalid_input", /https/);
await fails(createPin({ ...good, title: "x".repeat(101) }, ctx), "invalid_input", /100/);
await fails(createPin({ ...good, description: "x".repeat(801) }, ctx), "invalid_input", /800/);
await fails(createPin({ ...good, alt_text: "x".repeat(501) }, ctx), "invalid_input", /500/);
await fails(createPin({ ...good, title: "" }, ctx), "invalid_input");
await fails(createPin({ ...good, board_id: "1/../2" }, ctx), "invalid_input");
await fails(createPin({ ...good, allow_duplicate: "ja" }, ctx), "invalid_input");
assert.equal(requests.length, 0);
const noBoard = makeCtx({ routes }).ctx;
await fails(createPin(good, noBoard), "invalid_input", /list_boards/);
// Zonder ALLOWED_DOMAINS mag elk https-adres
const open = makeCtx({ vars: { DEFAULT_BOARD_ID: "100" }, routes }).ctx;
r = await createPin({ ...good, image_url: "https://images.other.test/a.jpg", link: "https://other.test/p", title: "Ander" }, open);
assert.equal(r.created, true);

// get_pin_analytics: per pin en account
r = await analytics({ pin_ids: ["901", "903"], start_date: "2026-11-01", end_date: "2026-11-30", include_daily: true }, ctx);
assert.equal(r.scope, "pins");
assert.deepEqual(r.pins[0].totals, { IMPRESSION: 120, SAVE: 7, PIN_CLICK: 9, OUTBOUND_CLICK: 4 });
assert.deepEqual(r.pins[0].lifetime, { IMPRESSION: 900 });
assert.equal(r.pins[0].daily[0].data_status, "READY");
assert.deepEqual(r.pins[1], { pin_id: "903", error: "not_found", totals: null });
r = await analytics({}, ctx);
assert.equal(r.scope, "account");
assert.equal(r.totals.IMPRESSION, 5000);
assert.equal(r.daily, undefined);
await fails(analytics({ start_date: "2026-09-01", end_date: "2026-09-30" }, ctx), "invalid_input", /90 days/);
await fails(analytics({ start_date: "2026-12-01", end_date: "2026-12-20" }, ctx), "invalid_input", /future/);
await fails(analytics({ start_date: "2026-12-10", end_date: "2026-12-01" }, ctx), "invalid_input");
await fails(analytics({ start_date: "2026-02-30", end_date: "2026-03-01" }, ctx), "invalid_input");
await fails(analytics({ metric_types: ["ENGAGEMENT"], pin_ids: ["901"] }, ctx), "invalid_input", /not available for a pin/);
await fails(analytics({ metric_types: ["VIDEO_START"] }, ctx), "invalid_input", /account/);
await fails(analytics({ pin_ids: Array.from({ length: 26 }, (_, i) => String(i + 1)) }, ctx), "invalid_input", /25/);
await fails(analytics({ pin_ids: ["abc"] }, ctx), "invalid_input");

// Een andere fout van Pinterest gaat door zoals hij is
const broken = makeCtx({ routes: { "GET /user_account/analytics": { __status: 429, body: { code: 8, message: "Rate limited" } } } }).ctx;
await assert.rejects(analytics({}, broken), (e: any) => e.status === 429);

// Trial-toegang: Pinterest weigert POST /pins met 403; de melding zegt wat te doen (15 december 2026)
{
  const trialRoutes = { ...routes, "GET /boards/100/pins": () => ({ items: [], bookmark: null }), "POST /pins": { __status: 403, message: "Forbidden", body: { code: 3, message: "Apps with Trial access may not create Pins in production" } } };
  const trial = makeCtx({ vars: { DEFAULT_BOARD_ID: "100" }, routes: trialRoutes }).ctx;
  await fails(createPin(good, trial), "source_auth_failed", /Standard access.*Sandbox/);
  // In de sandbox geen Trial-uitleg: dan is 403 iets anders
  const sandbox = makeCtx({ vars: { DEFAULT_BOARD_ID: "100", PINTEREST_API: "api-sandbox" }, routes: trialRoutes }).ctx;
  await assert.rejects(createPin(good, sandbox), (e: any) => !/Standard access/.test(String(e.message)));
}

// list_boards: borden compact; een lege lijst terwijl het account borden heeft is null met een reden (20 december 2026)
{
  const board = { id: "100", name: "Krabpalen", description: "", privacy: "PUBLIC", pin_count: 5, follower_count: 2, created_at: "2026-01-01T00:00:00", owner: { username: "x" }, media: {} };
  const full = makeCtx({ routes: { "GET /boards": (r: any) => ({ items: [board], bookmark: r.query.bookmark ? null : "B2" }) } });
  const r1: any = await listBoards({ page_size: 50 }, full.ctx);
  assert.equal(full.requests[0].query.page_size, 50);
  assert.deepEqual(r1, { environment: "live", items: [{ id: "100", name: "Krabpalen", description: "", privacy: "PUBLIC", pin_count: 5, follower_count: 2, created_at: "2026-01-01T00:00:00" }], bookmark: "B2" });
  assert.equal(full.requests.length, 1);

  const empty = (vars: Record<string, string>, account: any) => makeCtx({ vars, routes: { "GET /boards": { items: [], bookmark: null }, "GET /user_account": account } });
  // Sandbox, account met 3 borden: items null met sandbox_omgeving, precies één extra verzoek
  const sb = empty({ PINTEREST_API: "api-sandbox" }, { account_type: "BUSINESS", board_count: 3 });
  const r2: any = await listBoards({}, sb.ctx);
  assert.deepEqual([r2.environment, r2.items, r2.board_count, r2.reden_code, r2.bron_melding], ["sandbox", null, 3, "sandbox_omgeving", null]);
  assert.match(r2.reden, /Echte account/);
  assert.deepEqual(sb.requests.map((q: any) => q.path), ["/boards", "/user_account"]);
  // Echte omgeving, toch leeg
  const r3: any = await listBoards({}, empty({}, { board_count: 3 }).ctx);
  assert.deepEqual([r3.environment, r3.items, r3.reden_code], ["live", null, "bron_gaf_geen_borden"]);
  // Echt geen borden: een lege lijst
  assert.deepEqual(await listBoards({}, empty({}, { board_count: 0 }).ctx), { environment: "live", items: [], bookmark: null });
  // Aantal onbekend, en de controle mislukt: null met de melding van Pinterest
  assert.equal((await listBoards({}, empty({}, {}).ctx) as any).reden_code, "aantal_onbekend");
  const r4: any = await listBoards({}, empty({}, { __status: 401, body: { code: 2, message: "Authentication failed." } }).ctx);
  assert.deepEqual([r4.items, r4.reden_code, r4.bron_melding], [null, "controle_mislukt", "HTTP 401: Authentication failed."]);
  // Een lege vervolgpagina is gewoon leeg, zonder extra verzoek
  const page = empty({}, { board_count: 3 });
  assert.deepEqual((await listBoards({ bookmark: "B2" }, page.ctx) as any).items, []);
  assert.equal(page.requests.length, 1);
  // Een fout bij GET /boards gaat door zoals bij de andere functies
  const forbidden = makeCtx({ routes: { "GET /boards": { __status: 403, body: { code: 3, message: "Not authorized to access the board" } } } }).ctx;
  await assert.rejects(listBoards({}, forbidden), (e: any) => e.status === 403);
  await fails(listBoards({ page_size: 300 }, forbidden), "invalid_input");
}
