// Test van de plugin Extra logging: waar de webhook heen mag, tegen een ontvanger op deze computer.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { register } from "../plugins/extra-logging/index.ts";
import { isAllowed, post } from "../plugins/extra-logging/outbound.ts";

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
    adminRoutes: (fn: any) => fn({ get() {}, post: (p: string, h: any) => (routes[p] = h) }),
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
