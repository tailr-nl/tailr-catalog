// Welke velden en invoer een connector doorlaat: Matomo, GitHub, Google en bol.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { declaredCalls, fails, makeCtx } from "./mock.mts";

const read = (file: string) => JSON.parse(readFileSync(new URL(`../connectors/${file}`, import.meta.url), "utf8"));
const byName = (m: any): Record<string, any> => Object.fromEntries([...(m.tools ?? []), ...(m.scripts ?? [])].map((t: any) => [t.name, t]));
const code = async (path: string) => (await import(new URL(`../connectors/${path}.ts`, import.meta.url).href)).default;

// Matomo: alleen de vaste velden, ook als de bron er nieuwe bij zet; een foutmelding blijft zichtbaar
{
  const m = read("matomo.json");
  const t = byName(m).last_visits;
  const run = (data: any) => declaredCalls(m, makeCtx({ routes: { [`POST ${t.path}`]: data } }).ctx.request).last_visits!({}).then((v) => JSON.parse(JSON.stringify(v)));
  const PRIVATE = "PRIVATE";
  const [visit] = await run([{
    idSite: 1, visitDuration: 60, deviceType: "Desktop", country: "Netherlands", visitIp: PRIVATE, userId: PRIVATE, dimension11: PRIVATE, someNewField: PRIVATE,
    actionDetails: [{ type: "action", url: "https://shop.example/", pageTitle: "Home", dimension11: PRIVATE, newField: PRIVATE }, { type: "event", eventCategory: "Menu" }],
  }]);
  assert.ok(!JSON.stringify(visit).includes(PRIVATE));
  assert.deepEqual([visit.idSite, visit.visitDuration, visit.deviceType], [1, 60, "Desktop"]);
  assert.deepEqual([visit.actionType, visit.actionUrl, visit.actionEventCategory], [["action", "event"], ["https://shop.example/", null], [null, "Menu"]]);
  assert.deepEqual(await run({ result: "error", message: "Unable to authenticate" }), { result: "error", message: "Unable to authenticate" });
  // Het token gaat in de inhoud mee, dus elke functie heeft een verzoek met inhoud nodig en blijft lezen
  assert.deepEqual(m.auth, { type: "query", in: "body", name: "token_auth", value: "{{TOKEN}}" });
  for (const tool of m.tools) assert.deepEqual([tool.level, tool.method, tool.readsWithPost], ["read", "POST", true], tool.name);
  assert.deepEqual([m.errorWhen.path, m.errorWhen.equals, m.errorWhen.message], ["result", "error", "message"]);
  const { minimum, maximum } = t.params.limit.schema;
  assert.deepEqual([minimum, maximum], [1, 100]);
}

// GitHub: gebruikersnaam in plaats van naam, geen downloadadres, en committen als het account van het token
{
  const m = read("github.json");
  const base = "GET /repos/a/b";
  const calls = declaredCalls(m, makeCtx({ routes: {
    [`${base}/commits`]: [{ sha: "1", commit: { message: "Fix", author: { name: "Jan Test", date: "2026-12-01" } }, author: { login: "octocat" } }, { sha: "2", commit: { message: "x", author: { name: "Jan Test" } }, author: null }],
    [`${base}/contents/README`]: { name: "README", content: "eA==", download_url: "https://raw.example/README?token=x" },
    [`${base}/contents/src`]: [{ name: "a.ts", download_url: "https://raw.example/a.ts?token=x" }],
  } }).ctx.request);
  const commits = await calls.list_commits!({ owner: "a", repo: "b" });
  assert.equal(commits[0].author, "octocat");
  assert.ok(!JSON.stringify(commits).includes("Jan Test"));
  for (const path of ["README", "src"]) assert.ok(!JSON.stringify(await calls.get_file!({ owner: "a", repo: "b", path })).includes("raw.example"), path);
  assert.equal((await calls.get_file!({ owner: "a", repo: "b", path: "README" })).content, "eA==");
  const { params } = byName(m).put_file;
  assert.ok(!("author" in params) && !("committer" in params));
}

// Google Analytics: geen eigen dimensie die één persoon aanwijst, wel elke andere
const NAMED = ["customUser:customer_id", "customEvent:userId", "customEvent:login_email", "customUser:emailAddress", "customUser:klantnummer", "customUser:phone_number", "customUser:full_name", "customUser:user_id_hash", "customUser:crm_id", "customUser:uid", "customUser:user_uid", "customUser:USER_ID", "customUser:phone", "customUser:userPhone", "customUser:lastName"];
const GROUP = ["date", "pagePath", "transactionId", "customEvent:author", "customEvent:email_campaign", "customUser:membership_level", "customItem:color", "customEvent:page_name", "customEvent:liquid", "customEvent:product_id", "customItem:headphone", "customEvent:smartphone", "customEvent:blast_id", "customEvent:page_uid", "customEvent:login_method", "customEvent:form_name"];
for (const id of ["google-analytics", "google-analytics-signin"]) {
  const m = read(`${id}/connector.json`);
  const t = byName(m);
  const inExpression = (e: any) => [e.properties.lowerCase.properties.dimensionName, e.properties.upperCase.properties.dimensionName, e.properties.concatenate.properties.dimensionNames.items];
  const items = (name: string) => t[name].params.dimensions.schema.items;
  const batch = t.batch_run_reports.params.requests.schema.items.properties.dimensions.items;
  const spots = [
    ...[items("run_report"), batch].flatMap((i) => [i.properties.name, ...inExpression(i.properties.dimensionExpression)]),
    items("run_realtime_report").properties.name, items("run_pivot_report").properties.name,
    t.run_funnel_report.params.funnelBreakdown.schema.properties.breakdownDimension.properties.name,
    t.run_funnel_report.params.funnelNextAction.schema.properties.nextActionDimension.properties.name,
  ];
  for (const spot of spots) {
    for (const no of NAMED) assert.ok(!new RegExp(spot.pattern, "u").test(no), `${id}: ${no}`);
    for (const ok of GROUP) assert.ok(new RegExp(spot.pattern, "u").test(ok), `${id}: ${ok}`);
  }
  const app = t.run_report_with_identifiers;
  assert.deepEqual([app.audience, app.level, app.path], ["api", "read", t.run_report.path]);
  assert.deepEqual([t.run_access_report.level, t.run_access_report.audience], ["admin", "api"]);
  assert.ok(m.limits.perHour > 0 && m.limits.perDay > 0);

  const patterns = new Set([...JSON.stringify(m).matchAll(/"pattern":("\^\(\?!custom(?:[^"\\]|\\.)*")/g)].map((x) => x[1]));
  assert.equal(patterns.size, 1, "one rule for every dimension");
  const source = readFileSync(new URL(`../connectors/${id}/tools/run_report_flat.ts`, import.meta.url), "utf8");
  assert.ok(source.includes(`new RegExp(${[...patterns][0]})`), "run_report_flat uses the same rule");

  const flat = await code(`${id}/tools/run_report_flat`);
  const report = (extra: any) => {
    const calls: any[] = [];
    const { ctx } = makeCtx({ vars: { PROPERTY_ID: "123" }, routes: {}, calls: { run_report: (a: any) => (calls.push(a), { rows: [], rowCount: 0 }) } });
    return { calls, out: flat({ dateRanges: [{ startDate: "7daysAgo", endDate: "today" }], metrics: [{ name: "sessions" }], ...extra }, ctx) };
  };
  const filter = (fieldName: string) => ({ andGroup: { expressions: [{ notExpression: { filter: { fieldName, stringFilter: { value: "5" } } } }] } });
  for (const no of NAMED) for (const extra of [
    { dimensions: [{ name: no }] },
    { dimensions: [{ name: "x", dimensionExpression: { concatenate: { dimensionNames: ["date", no] } } }] },
    { dimensionFilter: filter(no) },
    { comparisons: [{ name: "a", dimensionFilter: filter(no) }] },
  ]) {
    const r = report(extra);
    await fails(r.out, "invalid_input", /points at one person/);
    assert.equal(r.calls.length, 0);
  }
  for (const ok of GROUP) {
    const r = report({ dimensions: [{ name: ok }], dimensionFilter: filter(ok) });
    await r.out;
    assert.equal(r.calls.length, 1, ok);
  }
}

// Google, inloggen met je eigen account: alleen de rechten van deze koppeling
for (const id of readdirSync(new URL("../connectors/", import.meta.url)).filter((d) => d.endsWith("-signin"))) {
  const { auth } = read(`${id}/connector.json`);
  assert.ok(!("include_granted_scopes" in auth.authorizeParams), id);
  assert.deepEqual([auth.authorizeParams.access_type, auth.scopes.length], ["offline", 1], id);
}

// bol: de naam van een afhaalpunt is een adresgegeven
{
  const t = byName(read("bol/connector.json"));
  assert.equal(t.get_order.privacy.sensitivity["shipmentDetails.pickupPointName"], "personal");
  assert.equal(t.get_order_addresses.privacy.sensitivity.pickup_point_name, "personal");
}
