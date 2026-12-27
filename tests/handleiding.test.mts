// Guide: who sees the names and email addresses of the administrators.
import assert from "node:assert/strict";
import { register } from "../plugins/handleiding/index.ts";
import { load } from "./plugin-api.mts";

const p = load(register, undefined, { users: [{ id: "a", name: "Ann Admin", email: "ann@example.com", isAdmin: true, disabled: false, roleIds: [] }] });
const BOB = { type: "user", id: "u1", name: "Bob", isAdmin: false, roleIds: [] };
const APP = { type: "app", id: "app1", name: "Shop", isAdmin: false, roleIds: [], via: "app-key" };
const guide = async (principal: any) => (await p.call("GET /guide", principal, { locale: "en" })).body.markdown;
const read = (principal: any) => p.tools.read.handler({ language: "en" }, { principal });

assert.match(await guide({ ...BOB, via: "session" }), /Ann Admin \(ann@example\.com\)/);
assert.match(await read({ ...BOB, via: "oauth" }), /ann@example\.com/);
for (const text of [await guide(APP), await guide({ ...BOB, via: "oauth" }), await read(APP)]) {
  assert.doesNotMatch(text, /Ann Admin|ann@example/);
  assert.match(text, /your administrator/);
}
// A contact the administrator filled in is meant for everyone
p.settings.set("contact", "the service desk");
assert.match(await guide(APP), /the service desk/);
