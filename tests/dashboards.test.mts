// My dashboards: the maximums (what exists stays), deleting old versions, and what an app may read.
import assert from "node:assert/strict";
import { register } from "../plugins/dashboards/index.ts";
import { load } from "./plugin-api.mts";

const ANN = { type: "user", id: "u1", name: "Ann", via: "session", isAdmin: true, roleIds: [] };
const APP = { ...ANN, via: "oauth", clientId: "client-1" };
let available: string[] = [];
const p = load(register, undefined, { available: () => available });
const save = (name: string, id = "u1") => p.tools.save.handler({ name, title: name, html: `<p>${name}</p>`, uses: [] }, { principal: { ...ANN, id }, via: "mcp" });
const count = (table: string) => (p.db.prepare(`SELECT COUNT(*) AS n FROM tp_dashboards_${table}`).get() as any).n;
const conflict = (text: RegExp) => (e: any) => e.code === "conflict" && text.test(e.message);

// An existing installation above both maximums: 60 dashboards, one with 130 versions (version 5 active, 130 waiting)
for (let i = 1; i <= 60; i++) p.db.prepare("INSERT INTO tp_dashboards_items VALUES (?, 'u1', ?, 'T', '', 1, ?, '2026-01-01', '2026-01-01')").run(`d${i}`, `old-${i}`, i === 1 ? 5 : 1);
const version = p.db.prepare("INSERT INTO tp_dashboards_versions VALUES (?, ?, 'T', '', '<p>old</p>', '[]', '[]', 10, 'h', ?, 'mcp', '2026-01-01', NULL)");
for (let i = 2; i <= 60; i++) version.run(`d${i}`, 1, "confirmed");
for (let v = 1; v <= 130; v++) version.run("d1", v, v === 130 ? "pending" : v % 5 ? "replaced" : "confirmed");

await assert.rejects(save("brand-new"), conflict(/50 dashboards/));
await assert.rejects(save("old-1"), conflict(/100 versions/));
assert.deepEqual([count("items"), count("versions")], [60, 189]);
// They still open, are listed, and an existing dashboard still gets a new version
assert.equal((await p.call("GET /dashboards/:id/frame", ANN, { id: "d1" })).body.version, 5);
assert.equal((await p.call("GET /dashboards", ANN)).body.length, 60);
assert.equal((await save("old-2")).version, 2);
assert.equal((await save("brand-new", "u2")).version, 1);

// Deleting old versions: only in Tailr Core; the active, the newest and a waiting version stay
assert.equal((await p.call("DELETE /dashboards/:id/versions", APP, { id: "d1" })).status, 403);
assert.equal((await p.call("DELETE /dashboards/:id/versions", { ...ANN, id: "u2" }, { id: "d1" })).status, 404);
const pruned = await p.call("DELETE /dashboards/:id/versions", ANN, { id: "d1" });
assert.deepEqual(pruned.body.versions.map((v: any) => v.version), [130, 5]);
assert.equal((await save("old-1")).version, 131);
assert.equal((await p.call("GET /dashboards/:id/frame", ANN, { id: "d1" })).body.version, 5);

// Reading through an app or AI tool: only with the function that gives the same
const status = async (route: string) => (await p.call(route, APP, { id: "d1", v: "5" })).status;
const routes = ["GET /dashboards", "GET /dashboards/:id", "GET /dashboards/:id/versions/:v", "GET /dashboards/:id/frame"];
for (const route of routes) assert.equal(await status(route), 403, route);
available = ["dashboards__list"];
assert.deepEqual([await status(routes[0]), await status(routes[1]), await status(routes[2]), await status(routes[3])], [200, 200, 403, 403]);
available = ["dashboards__list", "dashboards__get"];
for (const route of routes) assert.equal(await status(route), 200, route);
// The totals over all employees are only for the administrator's own screen
assert.equal((await p.call("GET /config", APP)).body.stats, null);
assert.equal((await p.call("GET /config", ANN)).body.stats.owners, 2);
