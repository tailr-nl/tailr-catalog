// Elke connector geeft de inrichtstappen en veldteksten in het Engels en het Nederlands, met dezelfde invulvelden en waarden.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";

const root = new URL("../connectors/", import.meta.url);
const files = readdirSync(root).flatMap((name) => {
  if (name.endsWith(".json")) return name === "index.json" ? [] : [name];
  return existsSync(new URL(`${name}/connector.json`, root)) ? [`${name}/connector.json`] : [];
});
const fields = (text: string) => [...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]).sort();

for (const file of files) {
  const connector = JSON.parse(readFileSync(new URL(file, root), "utf8"));
  const text = (value: any, at: string) => {
    if (value === undefined) return;
    assert.deepEqual(Object.keys(Object(value)).sort(), ["en", "nl"], `${file}: ${at} needs en and nl`);
    assert.ok(value.en.trim() && value.nl.trim(), `${file}: ${at}`);
    assert.deepEqual(fields(value.en), fields(value.nl), `${file}: ${at}`);
  };
  const step = (s: any, at: string) => {
    for (const key of ["title", "instruction", "note"]) text(s[key], `${at}.${key}`);
    if (s.copy) {
      assert.deepEqual(Object.keys(s.copy).sort(), ["en", "nl"], `${file}: ${at}.copy`);
      assert.deepEqual(Object.values(s.copy.en), Object.values(s.copy.nl), `${file}: ${at}.copy`);
    }
    if (s.shortcut) step(s.shortcut, `${at}.shortcut`);
  };
  for (const v of connector.vars) for (const key of ["label", "description", "patternHint"]) text(v[key], `${v.name}.${key}`);
  for (const r of connector.requires ?? []) for (const key of ["title", "description"]) text(r[key], `requires ${r.alias}.${key}`);
  (connector.setup?.prerequisites ?? []).forEach((p: any, i: number) => text(p, `prerequisites[${i}]`));
  text(connector.setup?.loginNote, "loginNote");
  for (const s of connector.setup?.steps ?? []) step(s, s.id);
  // Een oudere Tailr Core kent deze teksten per taal niet
  const [major, minor, patch] = (connector.minCore ?? "0.0.0").split(".").map(Number);
  assert.ok(major * 1e6 + minor * 1e3 + patch >= 4013, `${file}: minCore`);
}
