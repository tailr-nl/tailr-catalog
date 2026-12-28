// Test van de DataForSEO-connector tegen een nagebootste DataForSEO API v3 (vorm uit de openbare documentatie).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fails, makeCtx } from "./mock.mts";

const dir = new URL("../connectors/dataforseo/", import.meta.url);
const load = async (name: string) => (await import(new URL(`tools/${name}.ts`, dir).href)).default;
const account = await load("get_account");
const volume = await load("get_search_volume");
const top = await load("get_top_results");
const suggestions = await load("get_keyword_suggestions");
const competitor = await load("get_competitor_keywords");
const requestTop = await load("request_top_results");
const requestVolume = await load("request_search_volume");
const collectTop = await load("collect_top_results");
const collectVolume = await load("collect_search_volume");

const VOLUME = "/keywords_data/google_ads/search_volume/live";
const SERP = "/serp/google/organic/live/regular";
const SUGGEST = "/dataforseo_labs/google/keyword_suggestions/live";
const GAP = "/dataforseo_labs/google/domain_intersection/live";
const NL = { location_code: 2528, language_code: "nl" };

const answer = (result: any, over: any = {}) => ({
  version: "0.1", status_code: 20000, status_message: "Ok.", cost: 0.09, tasks_count: 1, tasks_error: 0,
  tasks: [{ id: "11081554-0696-0216-0000-aaaa", status_code: 20000, status_message: "Ok.", cost: 0.09, result_count: 1, result, ...over }],
});
const run = async (fn: any, args: any, path: string, data: any, vars = {}) => {
  const { ctx, requests } = makeCtx({ vars, routes: { [`POST ${path}`]: data } });
  return { out: await fn(args, ctx), requests };
};

// Zoekvolume: alle gevraagde woorden komen terug, een woord zonder cijfer is null en geen 0.
{
  const { out, requests } = await run(volume, { keywords: ["Stoel ", "stoel", "houten  stoel", "onbekend", "nul"], ...NL }, VOLUME, answer([
    { keyword: "stoel", spell: null, search_volume: 12100, competition: "HIGH", competition_index: 100, cpc: 0.4, low_top_of_page_bid: 0.1, high_top_of_page_bid: 0.6,
      monthly_searches: [{ year: 2027, month: 1, search_volume: 14800 }, { year: 2026, month: 11, search_volume: 12100 }] },
    { keyword: "houten stoel", spell: "hout stoel", search_volume: null, monthly_searches: null },
    { keyword: "nul", search_volume: 0, monthly_searches: [] },
  ]));
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0].body, [{ keywords: ["stoel", "houten stoel", "onbekend", "nul"], ...NL, date_from: "2025-12-01" }]);
  assert.equal(out.status, "ok");
  assert.equal(out.cost_usd, 0.09);
  assert.equal(out.environment, "live");
  assert.equal(out.fetched_at, "2026-12-14T12:00:00.000Z");
  assert.deepEqual(out.items.map((i: any) => i.volume), [12100, null, null, 0]);
  assert.deepEqual(out.items[0].months, { from: "2026-11", volumes: [12100, null, 14800] });
  assert.equal(out.items[1].data_is_for, "hout stoel");
  assert.equal(out.items[2].months, null);
}
{
  const { requests } = await run(volume, { keywords: ["a"], history_months: 47, ...NL }, VOLUME, answer([]));
  assert.equal(requests[0].body[0].date_from, "2023-01-01");
}

// Een mislukte of lege taak: geen uitzondering, wel de kosten. Onbekende kosten blijven null.
{
  const { out } = await run(volume, { keywords: ["a"], ...NL }, VOLUME, answer(null, { status_code: 50000, status_message: "Internal Error.", cost: 0 }));
  assert.equal(out.status, "failed");
  assert.deepEqual(out.error, { code: 50000, message: "Internal Error." });
  assert.equal(out.cost_usd, 0);
  assert.deepEqual(out.items, []);
}
{
  const { out } = await run(top, { keyword: "a", ...NL }, SERP, { status_code: 40200, status_message: "Payment Required.", tasks: [] });
  assert.equal(out.status, "failed");
  assert.equal(out.error.code, 40200);
  assert.equal(out.cost_usd, null);
}
for (const [code, status] of [[40102, "no_results"], [40106, "partial"]] as const) {
  const { out } = await run(top, { keyword: "a", ...NL }, SERP, answer(null, { status_code: code, cost: 0.002 }));
  assert.equal(out.status, status);
  assert.equal(out.cost_usd, 0.002);
  assert.equal(out.count, 0);
}

// HTTP 402: een duidelijke melding en geen tweede poging. Andere HTTP-fouten blijven van Tailr Core.
for (const [status, re] of [[402, /402 Payment Required/], [500, /^error$/]] as const) {
  const { ctx, requests } = makeCtx({ routes: { [`POST ${SERP}`]: { __status: status } } });
  await assert.rejects(top({ keyword: "a", ...NL }, ctx), (e: any) => re.test(e.message));
  assert.equal(requests.length, 1);
}

// De top 10: alleen gewone resultaten, met de positie van Google. De controle op vervuilde resultaten staat aan.
{
  const items = [
    { type: "paid", rank_group: 1, rank_absolute: 1, domain: "ad.example" },
    ...Array.from({ length: 11 }, (_, i) => ({ type: "organic", rank_group: i + 1, rank_absolute: i + 2, domain: `www.site${i + 1}.example`, url: `https://www.site${i + 1}.example/x`, title: `T${i + 1}` })),
  ];
  const { out, requests } = await run(top, { keyword: "stoel", location_code: 2056, language_code: "nl" }, SERP, answer([{ datetime: "2026-12-14 12:00:01 +00:00", items }], { cost: 0.002 }), { ENVIRONMENT: "sandbox" });
  assert.deepEqual(requests[0].body, [{ keyword: "stoel", location_code: 2056, language_code: "nl", depth: 10, device: "desktop", resolve_poisoned_results: true }]);
  assert.equal(out.checked, true);
  assert.equal(out.restored, null);
  assert.equal(out.environment, "sandbox");
  assert.equal(out.count, 10);
  assert.deepEqual(out.items[0], { position: 1, domain: "www.site1.example", url: "https://www.site1.example/x", title: "T1" });
}

// Omleidingen van Google (google.com/goto): domain null en unresolved_redirect, url blijft staan. resolve_goto_urls gaat niet mee.
{
  const goto = "https://google.com/goto?url=CAESABC&gsessionid=XYZ";
  const items = [
    { type: "organic", rank_group: 1, domain: "google.com", url: goto, title: "Krabpaal" },
    { type: "organic", rank_group: 2, domain: "www.google.com", url: "https://www.google.com/goto/?url=CAESDEF", title: "Tweede" },
    { type: "organic", rank_group: 3, domain: "www.site.example", url: "https://www.site.example/goto", title: "Echt" },
    { type: "organic", rank_group: 4, domain: "support.google.com", url: "https://support.google.com/goto", title: "Google zelf" },
    { type: "organic", rank_group: 5, domain: "google.com", url: "https://google.com/search?q=goto", title: "Geen omleiding" },
  ];
  const { out, requests } = await run(top, { keyword: "krabpaal", ...NL, depth: 20 }, SERP, answer([{ items }], { cost: 0.004 }));
  assert.equal(requests[0].body[0].depth, 20);
  assert.equal("resolve_goto_urls" in requests[0].body[0], false);
  assert.deepEqual(out.items[0], { position: 1, domain: null, url: goto, title: "Krabpaal", unresolved_redirect: true });
  assert.equal(out.items[1].domain, null);
  assert.equal(out.items[1].unresolved_redirect, true);
  assert.deepEqual(out.items.slice(2).map((i: any) => [i.domain, "unresolved_redirect" in i]), [["www.site.example", false], ["support.google.com", false], ["google.com", false]]);
}

// Herstelde resultaten: from_web per item en het aantal in restored, bij Live en Standard. Rare checks tellen niet; zonder checks is het onbekend (null).
{
  const item = (n: number, checks?: unknown, url = "https://site.example/") => ({ type: "organic", rank_group: n, domain: "site.example", url, title: "T", ...(checks === undefined ? {} : { checks }) });
  const odd = [undefined, null, [], "from_web", { from_web: true }, ["is_image"], [null, 1]].map((c, i) => item(i + 1, c));
  const restored = [item(1, ["from_web"]), item(2), item(3, ["is_image", "from_web"], "https://google.com/goto?url=X"), { type: "paid", checks: ["from_web"] }];
  for (const [items, n] of [[odd, 0], [restored, 2], [[item(1), item(2)], null], [[], null]] as const) {
    const live = (await run(top, { keyword: "a", ...NL }, SERP, answer([{ items }]))).out;
    const { ctx } = makeCtx({ routes: { "GET /serp/google/organic/task_get/regular/12281554-0696-0066-0000-000000000001": answer([{ items }], { data: { keyword: "a", ...NL, depth: 10 } }) } });
    const later = await collectTop({ task_id: "12281554-0696-0066-0000-000000000001" }, ctx);
    for (const out of [live, later]) {
      assert.equal(out.restored, n);
      assert.equal(out.items.filter((i: any) => i.from_web === true).length, n ?? 0);
      assert.equal(out.items.filter((i: any) => "from_web" in i).length, n ?? 0);
    }
  }
}

// Suggesties en zoekwoorden van een concurrent.
{
  const { out, requests } = await run(suggestions, { keyword: "stoel", limit: 2, ...NL }, SUGGEST, answer([{ total_count: 900, items: [
    { keyword: "stoel hout", keyword_info: { search_volume: 880, last_updated_time: "2026-12-01 00:00:00 +00:00", monthly_searches: [{ year: 2026, month: 11, search_volume: 880 }] }, keyword_properties: { keyword_difficulty: 12 } },
    { keyword: "stoel x", keyword_info: null },
  ] }]));
  assert.equal(requests[0].body[0].limit, 2);
  assert.equal(out.total, 900);
  assert.deepEqual(out.items.map((i: any) => [i.keyword, i.volume, i.difficulty]), [["stoel hout", 880, 12], ["stoel x", null, null]]);
}
{
  const { out, requests } = await run(competitor, { competitor: "www.Ander.example", own_domain: "eigen.example", ...NL }, GAP, answer([{ total_count: 1, items: [
    { keyword_data: { keyword: "kruk", keyword_info: { search_volume: 590 } }, first_domain_serp_element: { rank_group: 4, rank_absolute: 6, url: "https://ander.example/p" } },
  ] }]));
  assert.equal(requests[0].body[0].target1, "ander.example");
  assert.equal(requests[0].body[0].target2, "eigen.example");
  assert.equal(requests[0].body[0].intersections, false);
  assert.deepEqual(out.items[0], { keyword: "kruk", volume: 590, position: 4, url: "https://ander.example/p", updated_at: null });
}

// Saldo en prijzen, zonder de login van het account.
{
  const tier = (cost_type: string, cost: number) => ({ cost_type, cost });
  const { ctx } = makeCtx({ routes: { "GET /appendix/user_data": answer([{ login: "iemand@example.com", money: { balance: 0.6 }, price: {
    keywords_data: { google_ads: { search_volume: { live: { priority_normal: [tier("per_request", 0.09)] } } } },
    serp: { live: { regular: { priority_normal: [tier("per_result", 0.002)] } } },
    dataforseo_labs: { keyword_suggestions: { live: { priority_normal: [tier("per_request", 0.012), tier("per_result", 0.00012)] } } },
  } }]) } });
  const out = await account({}, ctx);
  assert.equal(out.balance_usd, 0.6);
  assert.deepEqual(out.prices.get_search_volume, { per_request_usd: 0.09, per_result_usd: 0 });
  assert.deepEqual(out.prices.get_keyword_suggestions, { per_request_usd: 0.012, per_result_usd: 0.00012 });
  assert.equal(out.prices.get_competitor_keywords, null);
  assert.equal(out.prices.request_top_results, null);
  assert.equal(out.prices.request_search_volume, null);
  assert.ok(!JSON.stringify(out).includes("iemand"));
}

// Standard: de prijzen van het plaatsen, bij normale prioriteit.
{
  const at = (cost: number, high = cost) => ({ priority_normal: [{ cost_type: "per_request", cost }], priority_high: [{ cost_type: "per_request", cost: high }] });
  const { ctx } = makeCtx({ routes: { "GET /appendix/user_data": answer([{ money: { balance: 1 }, price: {
    serp: { task_post: at(0.0006, 0.0012) },
    keywords_data: { google_ads: { search_volume: { task_post: at(0.06) } } },
  } }]) } });
  const out = await account({}, ctx);
  assert.deepEqual(out.prices.request_top_results, { per_request_usd: 0.0006, per_result_usd: 0 });
  assert.deepEqual(out.prices.request_search_volume, { per_request_usd: 0.06, per_result_usd: 0 });
}

// Standard: plaatsen.
const SERP_POST = "/serp/google/organic/task_post";
const VOLUME_POST = "/keywords_data/google_ads/search_volume/task_post";
const uuid = (n: number) => `12281554-0696-0066-0000-${String(n).padStart(12, "0")}`;
const made = (keyword: string | undefined, n: number, over: any = {}) => ({ id: uuid(n), status_code: 20100, status_message: "Task Created.", cost: 0.0006, data: keyword === undefined ? {} : { keyword }, result: null, ...over });
const posted = (tasks: any[], over: any = {}) => ({ status_code: 20000, status_message: "Ok.", tasks, ...over });

// Aangemaakt: 100 woorden zijn één HTTP-verzoek; de items volgen de invoer, ook als de bron ze anders teruggeeft.
{
  const words = Array.from({ length: 100 }, (_, i) => `Woord ${i}`);
  const tasks = words.map((w, i) => made(w.toLowerCase(), i)).reverse();
  const { out, requests } = await run(requestTop, { keywords: words, ...NL }, SERP_POST, posted(tasks, { cost: 0.06 }));
  assert.equal(requests.length, 1);
  assert.equal(requests[0].body.length, 100);
  assert.deepEqual(requests[0].body[0], { keyword: "woord 0", ...NL, depth: 10, device: "desktop", priority: 1, resolve_poisoned_results: true, resolve_goto_urls: true });
  assert.equal(out.checked, true);
  assert.deepEqual(out.items.map((i: any) => [i.keyword, i.task_id]), words.map((w, i) => [w.toLowerCase(), uuid(i)]));
  assert.deepEqual(out.items[0], { keyword: "woord 0", status: "created", task_id: uuid(0), cost_usd: 0.0006 });
  assert.equal(out.cost_usd, 0.06);
  assert.equal(out.environment, "live");
  assert.equal(out.source, "DataForSEO");
}
{
  const { out, requests } = await run(requestTop, { keywords: ["a", "a"], ...NL, depth: 20, device: "mobile", priority: "high" }, SERP_POST, posted([made("a", 1), made("a", 2)]));
  assert.equal(requests[0].body[0].priority, 2);
  assert.ok(requests[0].body.every((t: any) => t.resolve_poisoned_results === true));
  assert.equal("resolve_goto_urls" in requests[0].body[0], false);
  assert.deepEqual(out.items.map((i: any) => i.task_id), [uuid(1), uuid(2)]);
  assert.equal(out.cost_usd, 0.0012);
}

// Deels mislukt, en een woord zonder taak in het antwoord.
{
  const { out } = await run(requestTop, { keywords: ["a", "b", "c"], ...NL }, SERP_POST, posted([made("a", 1), made("b", 2, { status_code: 40501, status_message: "Invalid Field.", cost: 0 })]));
  assert.deepEqual(out.items.map((i: any) => i.status), ["created", "failed", "failed"]);
  assert.deepEqual(out.items[1], { keyword: "b", status: "failed", task_id: null, cost_usd: 0, error: { code: 40501, message: "Invalid Field." } });
  assert.equal(out.items[2].task_id, null);
  assert.equal(out.items[2].cost_usd, null);
  assert.equal(out.cost_usd, null);
}

// Het hele verzoek mislukt: elk item failed met die fout.
{
  const down = { status_code: 40200, status_message: "Payment Required.", cost: 0, tasks: null };
  const { out } = await run(requestTop, { keywords: ["a", "b"], ...NL }, SERP_POST, down);
  assert.deepEqual(out.items.map((i: any) => [i.keyword, i.status, i.task_id, i.error.code]), [["a", "failed", null, 40200], ["b", "failed", null, 40200]]);
  assert.equal(out.cost_usd, 0);
  const vol = (await run(requestVolume, { keywords: ["a", "b"], ...NL }, VOLUME_POST, down)).out;
  assert.equal(vol.items.length, 1);
  assert.equal(vol.items[0].error.code, 40200);
}

// Zoekvolume: alle woorden in één taak.
{
  const { out, requests } = await run(requestVolume, { keywords: ["Stoel", "stoel", "kruk"], history_months: 24, ...NL }, VOLUME_POST, posted([made(undefined, 7, { cost: 0.06 })], { cost: 0.06 }));
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0].body, [{ keywords: ["stoel", "kruk"], ...NL, date_from: "2024-12-01" }]);
  assert.deepEqual(out.items, [{ status: "created", task_id: uuid(7), cost_usd: 0.06 }]);
  assert.equal(out.cost_usd, 0.06);
}

// HTTP 402 en andere HTTP-fouten bij het plaatsen: een melding, geen tweede poging.
for (const [fn, path, args] of [[requestTop, SERP_POST, { keywords: ["a"], ...NL }], [requestVolume, VOLUME_POST, { keywords: ["a"], ...NL }]] as const) {
  for (const [status, re] of [[402, /402 Payment Required/], [500, /^error$/]] as const) {
    const { ctx, requests } = makeCtx({ routes: { [`POST ${path}`]: { __status: status } } });
    await assert.rejects(fn(args, ctx), (e: any) => re.test(e.message));
    assert.equal(requests.length, 1);
  }
}

// Standard: ophalen.
const SERP_GET = "/serp/google/organic/task_get/regular";
const VOLUME_GET = "/keywords_data/google_ads/search_volume/task_get";
const collect = async (fn: any, path: string, data: any) => {
  const { ctx, requests } = makeCtx({ routes: { [`GET ${path}/${uuid(1)}`]: data } });
  return { out: await fn({ task_id: uuid(1) }, ctx), requests };
};

// Klaar: dezelfde vorm als de Live-functie, kosten 0.
{
  const items = [{ type: "paid", rank_group: 1 }, ...Array.from({ length: 11 }, (_, i) => ({ type: "organic", rank_group: i + 1, domain: "site.example", url: "https://site.example/", title: "T" }))];
  const result = [{ keyword: "stoel", datetime: "2026-12-28 10:00:00 +00:00", items }];
  const { out, requests } = await collect(collectTop, SERP_GET, answer(result, { cost: 0, data: { keyword: "stoel", ...NL, device: "desktop", depth: 10 } }));
  assert.equal(requests.length, 1);
  const live = (await run(top, { keyword: "stoel", ...NL }, SERP, answer(result))).out;
  // Zelfde vorm, op checked na: dat weet alleen wie de taak plaatste.
  const { checked, ...rest } = live;
  assert.equal(checked, true);
  assert.deepEqual(Object.keys(out), Object.keys(rest));
  assert.deepEqual(out, { ...rest, task_id: uuid(1), cost_usd: 0 });
  assert.equal(out.count, 10);
}
{
  const data = { keywords: ["stoel", "onbekend"], ...NL };
  const result = [{ keyword: "stoel", search_volume: 100, monthly_searches: [] }];
  const { out } = await collect(collectVolume, VOLUME_GET, answer(result, { cost: 0, data }));
  const live = (await run(volume, { keywords: data.keywords, ...NL }, VOLUME, answer(result))).out;
  assert.deepEqual(Object.keys(out), Object.keys(live));
  assert.deepEqual(out, { ...live, task_id: uuid(1), cost_usd: 0 });
  assert.deepEqual(out.items.map((i: any) => i.volume), [100, null]);
}

// Nog niet klaar, verlopen, onbekend, deels en zonder resultaat.
for (const [code, status] of [[40601, "pending"], [40602, "pending"], [40403, "failed"], [40401, "failed"], [40102, "no_results"], [40106, "partial"]] as const) {
  for (const [fn, path] of [[collectTop, SERP_GET], [collectVolume, VOLUME_GET]] as const) {
    const { out } = await collect(fn, path, answer(null, { status_code: code, status_message: "X.", cost: 0 }));
    assert.equal(out.status, status, String(code));
    assert.equal(out.cost_usd, 0);
    assert.equal(out.count, 0);
    assert.deepEqual(out.items, []);
    assert.deepEqual(out.error, status === "failed" ? { code, message: "X." } : undefined);
  }
}

// Een id dat geen DataForSEO-id is, komt nooit in een adres.
for (const task_id of [undefined, "", 5, "abc", "../../../appendix/user_data", `${uuid(1)}/x`, `${uuid(1)}?a=1`, `${uuid(1)}\n`, ` ${uuid(1)}`]) {
  for (const fn of [collectTop, collectVolume]) {
    const { ctx, requests } = makeCtx({ routes: {} });
    await fails(fn({ task_id }, ctx), "invalid_input");
    assert.equal(requests.length, 0);
  }
}

// Ongeldige invoer stopt voordat er iets betaald wordt.
for (const [fn, args] of [
  [volume, { keywords: [], ...NL }],
  [volume, { keywords: Array(1001).fill("a"), ...NL }],
  [volume, { keywords: ["x".repeat(81)], ...NL }],
  [volume, { keywords: [5], ...NL }],
  [volume, { keywords: ["a"], ...NL, history_months: 48 }],
  [top, { keyword: "site:example.com stoel", ...NL }],
  ...['"site:example.com"', "(intitle:stoel)", "-site:example.com", "stoel|inurl:x", "SITE:x", "site：x", "definition:stoel"].map((keyword) => [top, { keyword, ...NL }]),
  [top, { keyword: "a", location_code: 2528 }],
  [top, { keyword: "a", language_code: "nl" }],
  [top, { keyword: "a", ...NL, depth: 200 }],
  [top, { keyword: "a", ...NL, device: "tv" }],
  [suggestions, { keyword: "a", ...NL, limit: 0 }],
  [competitor, { competitor: "https://ander.example/", own_domain: "eigen.example", ...NL }],
  [competitor, { competitor: "www.eigen.example", own_domain: "eigen.example", ...NL }],
  [requestTop, { keywords: [], ...NL }],
  [requestTop, { keywords: Array(101).fill("a"), ...NL }],
  [requestTop, { keywords: ["a", "site:example.com"], ...NL }],
  [requestTop, { keywords: ["a"], ...NL, priority: "urgent" }],
  [requestTop, { keywords: ["a"], ...NL, depth: 200 }],
  [requestVolume, { keywords: Array(1001).fill("a"), ...NL }],
  [requestVolume, { keywords: ["a"], ...NL, history_months: 48 }],
] as [any, any][]) {
  const { ctx, requests } = makeCtx({ routes: {} });
  await fails(fn(args, ctx), "invalid_input");
  assert.equal(requests.length, 0);
}

// Een dubbele punt, koppelteken of aanhalingsteken zonder zoekoperator mag gewoon, ook als een woord op een operator eindigt.
for (const keyword of ["kast 2:1 schaal", "android: app", "website: maken", "krabpaal info : prijs", '"krab-paal" xl', "vidéo: chat"])
  await run(top, { keyword, ...NL }, SERP, answer([{ items: [] }]));

// Alles wat geld kost is nooit leesniveau, wordt nooit herhaald en doet één verzoek. Ophalen is gratis en komt nooit uit een cache.
{
  const m = JSON.parse(readFileSync(new URL("connector.json", dir), "utf8"));
  assert.equal(m.limits.retries, 0);
  assert.equal(m.limits.cacheTtlSeconds, 0);
  for (const s of m.scripts.filter((s: any) => s.name !== "get_account")) {
    const free = s.name.startsWith("collect_");
    assert.deepEqual([s.level, s.confirmationRequired, s.limits.maxCalls], free ? ["read", undefined, 1] : ["write", "ai", 1], s.name);
  }
}
console.log("dataforseo: ok");
