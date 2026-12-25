// Usage without a client ID: rows stored under the old Dutch key are added to the English one.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { register } from "../plugins/ai-clients/index.ts";

let steps: string[] = [];
const any: any = new Proxy(() => undefined, { get: (_, key) => (key === "migrate" ? (list: string[]) => (steps = list) : key === "get" ? () => undefined : any), apply: () => undefined });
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
