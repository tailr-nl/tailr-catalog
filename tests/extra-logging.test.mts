// Test van de plugin Extra logging: waar de webhook heen mag, tegen een ontvanger op deze computer.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createSocket } from "node:dgram";
import { register } from "../plugins/extra-logging/index.ts";
import { isAllowed, post } from "../plugins/extra-logging/outbound.ts";
import { load } from "./plugin-api.mts";

for (const address of ["8.8.8.8", "172.32.0.1", "2606:4700::1111", "::ffff:8.8.8.8", "64:ff9b::808:808"]) assert.equal(isAllowed("x.example.nl", address, ""), true, address);
for (const address of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "::", "fd00::1", "fe80::1%eth0", "::ffff:10.0.0.1", "::ffff:7f00:1", "64:ff9b::a00:1", "geen-adres"]) assert.equal(isAllowed("x.example.nl", address, ""), false, address);
// De lijst van de server: hostnaam, *.domein, adres of reeks
for (const allow of ["log.intern", "a.nl, LOG.intern", "*.intern", "10.0.5.12", "10.0.5.0/24"]) assert.equal(isAllowed("log.intern", "10.0.5.12", allow), true, allow);
for (const allow of ["intern", "*.log.intern", "10.0.5.13", "10.0.6.0/24", "10.0.5.0/99", "fd00::/8"]) assert.equal(isAllowed("log.intern", "10.0.5.12", allow), false, allow);

const received: { url: string; body: string; headers: any }[] = [];
const server = createServer((req, res) => {
  let body = "";
  req.on("data", (d) => (body += d)).on("end", () => {
    received.push({ url: req.url!, body, headers: req.headers });
    if (req.url === "/verhuisd") res.writeHead(307, { location: "/nieuw" }).end();
    else if (req.url === "/stil") return;
    else res.writeHead(req.url === "/fout" ? 500 : 204).end();
  });
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

async function test(webhookUrl: string) {
  const routes: any = {}, values: any = { webhookUrl, webhookSecret: "s" };
  register({
    migrate() {}, nav() {}, texts() {}, on() {}, db: {}, tools: { register() {} },
    settings: { get: (k: string) => values[k], values: () => values, set() {}, remove() {}, define() {} },
    log: { info() {}, warn() {}, error() {} },
    adminRoutes: (fn: any) => fn({ get() {}, delete() {}, post: (p: string, h: any) => (routes[p] = h) }),
  } as any);
  received.length = 0;
  return routes["/test"]({ get: () => ({ id: "u", name: "Joep" }), json: (x: any) => x });
}

const before = process.env.OUTBOUND_ALLOWED_HOSTS;
try {
  // Een intern adres: alleen als de server het toestaat
  delete process.env.OUTBOUND_ALLOWED_HOSTS;
  for (const url of [`${base}/log`, `${base.replace("127.0.0.1", "localhost")}/log`]) {
    const refused = await test(url);
    assert.deepEqual(refused.sent, []);
    assert.match(refused.stats.lastError, /OUTBOUND_ALLOWED_HOSTS/);
    assert.equal(received.length, 0);
  }
  process.env.OUTBOUND_ALLOWED_HOSTS = "127.0.0.1";
  assert.deepEqual((await test(`${base}/log`)).sent, ["webhook"]);
  assert.equal(received.length, 1);
  assert.equal(JSON.parse(received[0].body).type, "test");
  assert.equal(received[0].headers["x-tailr-signature"], `sha256=${createHmac("sha256", "s").update(received[0].body).digest("hex")}`);
  // Op naam toegestaan: verbinden via het gecontroleerde adres
  process.env.OUTBOUND_ALLOWED_HOSTS = "localhost";
  assert.deepEqual((await test(`${base.replace("127.0.0.1", "localhost")}/log`)).sent, ["webhook"]);
  process.env.OUTBOUND_ALLOWED_HOSTS = "127.0.0.1";
  // Een doorverwijzing volgen we niet
  const moved = await test(`${base}/verhuisd`);
  assert.deepEqual(moved.sent, []);
  assert.match(moved.stats.lastError, /HTTP 307/);
  assert.deepEqual(received.map((r) => r.url), ["/verhuisd"]);
  assert.match((await test(`${base}/fout`)).stats.lastError, /HTTP 500/);
  // De hele poging valt binnen de tijd, ook het opzoeken van de naam; daarna gaat er niets meer weg
  await assert.rejects(post(`${base}/stil`, {}, "x", 100), /no answer in time/);
  received.length = 0;
  const start = Date.now();
  const slow = () => new Promise<{ address: string; family: number }[]>((resolve) => setTimeout(resolve, 400, [{ address: "127.0.0.1", family: 4 }]));
  await assert.rejects(post(`${base.replace("127.0.0.1", "traag.example.nl")}/log`, {}, "x", 100, slow), /no answer in time/);
  assert.ok(Date.now() - start < 350);
  await new Promise((resolve) => setTimeout(resolve, 450));
  assert.equal(received.length, 0);
} finally {
  if (before === undefined) delete process.env.OUTBOUND_ALLOWED_HOSTS;
  else process.env.OUTBOUND_ALLOWED_HOSTS = before;
  server.closeAllConnections();
  server.close();
}

// Syslog: a large write action arrives shortened, a small one in full
{
  const socket = createSocket("udp4");
  await new Promise<void>((resolve) => socket.bind(0, "127.0.0.1", resolve));
  const next = () => new Promise<any>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("nothing arrived at syslog")), 3_000);
    socket.once("message", (m) => (clearTimeout(timer), resolve(JSON.parse(String(m).replace(/^.*? - call - /s, "")))));
  });
  const p = load(register);
  p.settings.set("syslog", `127.0.0.1:${socket.address().port}`);
  const call = (args: any) => p.listener["call.completed"]({ principal: { id: "u", name: "Ann", type: "user", via: "session" }, tool: "shop__update", level: "write", via: "mcp", status: "ok", args, at: "2026-01-01T00:00:00Z" });
  try {
    let arrived = next();
    call({ id: 7, text: "short" });
    assert.deepEqual((await arrived).args, { id: 7, text: "short" });
    arrived = next();
    call({ id: 7, text: "x".repeat(200_000) });
    const line = await arrived;
    assert.deepEqual([line.tool, line.args, line.truncated], ["shop__update", ["id", "text"], true]);
  } finally {
    socket.close();
  }
}

// Reported answers: a maximum per person and in total; what exists stays
{
  const p = load(register);
  const report = (id: string) => p.tools.feedback.handler({ tool: "a__b", comment: "x" }, { principal: { type: "user", id, name: id } });
  const count = () => (p.db.prepare("SELECT COUNT(*) AS n FROM tp_extra_logging_feedback").get() as any).n;
  const add = (n: number, at: string, user: string) => p.db.prepare("WITH RECURSIVE c(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM c WHERE i < ?) INSERT INTO tp_extra_logging_feedback (at, user_id, user_name, tool, comment) SELECT ?, ?, 'x', 'a__b', 'old' FROM c").run(n, at, user);
  add(50, "2026-01-01T00:00:00.000Z", "u1");
  for (let i = 0; i < 20; i++) assert.equal(report("u1").saved, true);
  assert.throws(() => report("u1"), (e: any) => e.code === "conflict" && /24 hours/.test(e.message));
  assert.equal(report("u2").saved, true);
  assert.equal(count(), 71);
  add(10_000, "2026-01-01T00:00:00.000Z", "u3");
  assert.throws(() => report("u4"), (e: any) => e.code === "conflict" && /full/.test(e.message));
  assert.equal(count(), 10_071);
  const admin = { id: "a", name: "Ann" };
  assert.equal((await p.call("GET admin:/status", admin)).body.feedback.full, true);
  await p.call("DELETE admin:/feedback", admin);
  assert.equal(count(), 0);
  assert.equal(report("u4").saved, true);
}
