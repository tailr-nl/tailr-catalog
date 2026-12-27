// Announcement: who sees it, also after a role has been deleted, and dismissing.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { register } from "../plugins/mededeling/index.ts";
import { load } from "./plugin-api.mts";

function setup(stored: Record<string, any>) {
  const state = { db: new DatabaseSync(":memory:"), settings: new Map<string, any>(Object.entries(stored)) };
  state.db.exec("CREATE TABLE tc_roles (id TEXT); INSERT INTO tc_roles VALUES ('stock'), ('buying')");
  const p = load(register, state);
  const person = (...roleIds: string[]) => ({ type: "user", id: `u-${roleIds.join("-") || "none"}`, name: "x", isAdmin: false, roleIds });
  return {
    ...p,
    person,
    sees: (...roleIds: string[]) => Boolean(p.slots.banner(person(...roleIds))),
    dismiss: (...roleIds: string[]) => p.call("POST /dismiss", person(...roleIds)),
    dismissed: () => (state.db.prepare("SELECT COUNT(*) AS n FROM tp_mededeling_dismissed").get() as any).n,
  };
}
const META = { version: "v1", at: "2026-01-01T00:00:00Z", by: "Ann" };

// Settings from before 1.3.0 keep their audience, and whoever dismissed the announcement does not see it again
{
  const all = setup({ textNl: "Hoi", meta: META });
  assert.ok(all.sees() && all.sees("sales"));
  const some = setup({ textNl: "Hoi", roles: ["sales"], meta: META });
  assert.deepEqual([some.sees("sales"), some.sees("stock"), some.sees()], [true, false, false]);
  await some.dismiss("sales");
  assert.equal(load(register, some.state).slots.banner(some.person("sales")), null);
}

// The chosen role is deleted. The settings page no longer shows it, so the next save sends an empty list.
{
  const p = setup({ textNl: "Hoi", roles: ["sales"], meta: META });
  assert.equal(p.sees(), false);
  p.save({ textNl: "Hoi weer", audience: "roles", roles: [] });
  assert.deepEqual([p.sees(), p.sees("stock")], [false, false]);
  p.save({ textNl: "Nog eens" });
  assert.equal(p.sees(), false);
  // Everyone is a choice of the administrator
  p.save({ audience: "everyone" });
  assert.equal(p.sees(), true);
}

// The Announcement tab says so right away, not only after the next save
{
  const p = setup({ textNl: "Hoi", roles: ["sales"], meta: META });
  const roles = async () => (await p.call("GET admin:/status", { isAdmin: true })).body.announcement.roles;
  assert.deepEqual(await roles(), []);
  p.settings.set("roles", ["sales", "stock"]);
  assert.deepEqual(await roles(), ["stock"]);
  // The settings page leaves out the deleted role, so choosing Everyone also changes the roles. Everyone still counts.
  p.save({ audience: "everyone", roles: ["stock"] });
  assert.equal(p.sees(), true);
  assert.deepEqual(p.settings.get("roles"), []);
}

// Choosing and clearing roles
{
  const p = setup({ textNl: "Hoi" });
  p.save({ audience: "everyone", roles: ["sales"] });
  assert.deepEqual([p.sees("sales"), p.sees()], [true, false]);
  p.save({ roles: [] });
  assert.deepEqual([p.sees("sales"), p.sees()], [false, false]);
  p.save({ roles: ["stock"] });
  p.save({ audience: "everyone" });
  assert.equal(p.sees(), true);
  assert.deepEqual(p.settings.get("roles"), []);
}

// Dismissing only counts for someone who sees the announcement now
{
  const p = setup({ textNl: "Hoi", roles: ["sales"], meta: META });
  await p.dismiss("stock");
  assert.equal(p.dismissed(), 0);
  p.settings.set("until", "2020-01-01");
  await p.dismiss("sales");
  assert.equal(p.dismissed(), 0);
  p.settings.delete("until");
  await p.dismiss("sales");
  assert.equal(p.dismissed(), 1);
  assert.equal(p.sees("sales"), false);
}
