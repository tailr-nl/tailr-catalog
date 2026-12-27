// Usage without a client ID: rows stored under the old Dutch key are added to the English one.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { register } from "../plugins/ai-clients/index.ts";
import { load } from "./plugin-api.mts";

let steps: string[] = [];
const any: any = new Proxy(() => undefined, { get: (_, key) => (key === "migrate" ? (list: string[]) => (steps = list) : key === "get" ? () => undefined : key === "all" ? () => [] : any), apply: () => undefined });
register(any);

const db = new DatabaseSync(":memory:");
for (const sql of steps.slice(0, 2)) db.exec(sql);
const add = db.prepare("INSERT INTO tp_ai_clients_seen VALUES (?, ?, ?, ?, ?, ?, ?)");
add.run("(onbekend)", "u1", "Ann", "2026-01-01", "2026-02-01", 3, 1);
add.run("(unknown)", "u1", "Ann", "2026-03-01", "2026-04-01", 2, 0);
add.run("(onbekend)", "u2", "Bob", "2026-01-05", "2026-01-06", 1, 0);
add.run("client-1", "u1", "Ann", "2026-01-01", "2026-01-01", 5, 0);
for (const sql of steps.slice(2)) db.exec(sql);
assert.deepEqual(db.prepare("SELECT client_id || ' ' || user_id || ' ' || first_at || ' ' || last_at || ' ' || allowed || ' ' || blocked AS r FROM tp_ai_clients_seen ORDER BY 1").all().map((x: any) => x.r), [
  "(unknown) u1 2026-01-01 2026-04-01 5 1",
  "(unknown) u2 2026-01-05 2026-01-06 1 0",
  "client-1 u1 2026-01-01 2026-01-01 5 0",
]);

// Choices per client: they apply to the details the administrator saw.
const state = { db: new DatabaseSync(":memory:"), settings: new Map<string, any>() };
state.db.exec(`CREATE TABLE tc_apps (oauth_client_id TEXT, name TEXT);
  CREATE TABLE "oauthClient" (clientId TEXT PRIMARY KEY, name TEXT, uri TEXT, redirectUris TEXT, createdAt TEXT, disabled INTEGER, clientDiscoveryId TEXT, softwareId TEXT, softwareVersion TEXT, tokenEndpointAuthMethod TEXT)`);
const client = (id: string, name: string, uris: string[]) =>
  state.db.prepare('INSERT INTO "oauthClient" (clientId, name, redirectUris, tokenEndpointAuthMethod) VALUES (?, ?, ?, \'none\') ON CONFLICT(clientId) DO UPDATE SET name = excluded.name, redirectUris = excluded.redirectUris').run(id, name, JSON.stringify(uris));
const ADMIN = { type: "user", id: "admin", name: "Ann", via: "session", isAdmin: true, roleIds: [] };
const user = (clientId?: string) => ({ principal: { type: "user", id: "u1", name: "Bob", via: "oauth", clientId, roleIds: [] } });

// An installation from before 1.6.0: allowed clients keep working, whatever the default
client("old", "Claude", ["https://claude.example/a", "https://claude.example/b"]);
client("app", "Shop", ["https://shop.example/cb"]);
state.db.exec("INSERT INTO tc_apps VALUES ('app', 'Shop')");
state.settings.set("clients", { old: "allow", app: "allow", bad: "block" });
state.settings.set("defaultAi", "approve");
let p = load(register, state);
assert.equal(p.guards["auth.before"](user("old")), undefined);
assert.equal(p.guards["auth.before"](user("app")), undefined);
assert.match(p.guards["auth.before"](user("bad")).deny, /not allowed/);
assert.equal(p.items.size, 0);
// Loading again changes nothing; another order of the same addresses is the same client
client("old", "Claude", ["https://claude.example/b", "https://claude.example/a"]);
p = load(register, state);
assert.equal(p.guards["auth.before"](user("old")), undefined);
// An own app is managed by the administrator, so a change there needs no new choice
client("app", "Shop", ["https://shop.example/new"]);
assert.equal(p.guards["auth.before"](user("app")), undefined);

// Allowed while an earlier version was in use again: keeps working after the next update
client("back", "Back", ["https://back.example/cb"]);
state.settings.set("clients", { ...state.settings.get("clients"), back: "allow", gone: "allow" });
p = load(register, state);
assert.equal(p.guards["auth.before"](user("back")), undefined);
// Allowed but not known at that moment: nobody has seen its details, so it is not adopted later either
client("gone", "Gone", ["https://gone.example/cb"]);
p = load(register, state);
assert.match(p.guards["auth.before"](user("gone")).deny, /not been approved/);
p.items.clear();

// Changed after it was allowed: a new request, with the full addresses
const long = `https://claude.example/${"x".repeat(400)}`;
client("old", "Claude", ["https://claude.example/a?from=1", long]);
assert.match(p.guards["auth.before"](user("old")).deny, /not been approved/);
const [first] = [...p.items.values()];
assert.equal(first.details.Redirect[0], "https://claude.example/a?from=1");
assert.equal(first.details.Redirect.slice(1).map((x: string) => x.replace(/^… /, "")).join(""), long);
// Once per state of the client
p.guards["auth.before"](user("old"));
assert.equal(p.items.size, 1);
// It changes while the request is open: that card can no longer be confirmed, and there is a new one
client("old", "Claude 2", ["https://claude.example/c"]);
await assert.rejects(p.decide(first.id, "confirm"), /have changed/);
assert.match(p.guards["auth.before"](user("old")).deny, /not been approved/);
assert.equal(p.items.get("pp_1").status, "cancelled");
assert.equal(p.items.get("pp_2").details["Name / Naam"], "Claude 2");
await p.decide("pp_2", "confirm");
assert.equal(p.guards["auth.before"](user("old")), undefined);

// A request made before 1.6.0, without a revision: still valid when the name and hosts are the same
client("wait", "Tool", ["https://tool.example/cb"]);
p.guards["auth.before"](user("wait"));
const waiting = [...p.items.values()].at(-1);
waiting.data = { clientId: "wait" };
waiting.details.Redirect = ["tool.example"];
await p.decide(waiting.id, "confirm");
assert.equal(p.guards["auth.before"](user("wait")), undefined);

// On the screen: the choice goes with what is shown
const list = async () => Object.fromEntries((await p.call("GET admin:/clients", ADMIN)).body.clients.map((c: any) => [c.clientId, c]));
const choose = (id: string, body: any) => p.call("PUT admin:/clients/:id", ADMIN, { id }, body);
client("scr", "Screen", ["https://s.example/1"]);
const seen = (await list()).scr.revision;
client("scr", "Screen", ["https://s.example/2"]);
assert.equal((await choose("scr", { choice: "allow", revision: seen })).status, 409);
assert.equal((await choose("scr", { choice: "allow", revision: (await list()).scr.revision })).status, 200);
assert.equal(p.guards["auth.before"](user("scr")), undefined);
client("scr", "Other", ["https://s.example/2"]);
const row = (await list()).scr;
assert.deepEqual([row.changed, row.choice, row.pending, row.effective], [true, null, true, "block"]);
// Default "block" also asks again; with "allow" every new client may connect, so this one too
state.settings.set("defaultAi", "block");
assert.match(p.guards["auth.before"](user("scr")).deny, /not been approved/);
state.settings.set("defaultAi", "allow");
assert.equal(p.guards["auth.before"](user("scr")), undefined);
state.settings.set("defaultAi", "approve");

// A client Tailr Core does not know: refused without a request, and not to be allowed
const before = p.items.size;
const consent = (id: string) => p.guards["oauth.consent"]({ ...user(), client: { id }, locale: "en" });
assert.match(consent("https://unknown.example/client").deny, /does not know/);
assert.match(p.guards["auth.before"](user()).deny, /does not know/);
assert.equal(p.items.size, before);
assert.equal((await choose("https://unknown.example/client", { choice: "allow" })).status, 404);
client("new", "New", ["https://new.example/cb"]);
assert.equal(consent("new").code, "approval_required");
assert.equal(p.items.size, before + 1);
