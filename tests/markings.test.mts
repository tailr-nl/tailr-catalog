// Een code-functie die hetzelfde verzoek doet als een gewone functie, draagt minstens dezelfde markeringen
// (alleen API, persoonsgegevens, bevestiging). Anders: het verzoek via ctx.call doen. Zie CONTRIBUTING.md.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";

const root = new URL("../connectors/", import.meta.url);
type Fn = { name: string; level: string; method?: string; path?: string; audience?: string; privacy?: unknown; confirmationRequired?: boolean | "ai"; graphql?: unknown; soap?: unknown; uses?: string[]; requests?: { method: string; path: string; from?: string }[] };

/** Kan een pad uit "requests" (* en **) het pad van een functie ({param}) zijn? */
function overlaps(pattern: string, path: string): boolean {
  const a = pattern.split("/");
  const b = path.split("?")[0]!.replace(/\/+$/, "").split("/");
  for (const [i, part] of a.entries()) {
    if (part === "**") return b.length > i;
    if (i >= b.length || !(part === "*" ? b[i]!.includes("{") : b[i]!.includes("{") || part === b[i])) return false;
  }
  return a.length === b.length;
}

const confirms = (f: Fn) => Boolean(f.confirmationRequired ?? f.level === "admin");
let checked = 0;
for (const entry of readdirSync(root)) {
  const file = new URL(`${entry}/connector.json`, root);
  if (!existsSync(file)) continue;
  const manifest = JSON.parse(readFileSync(file, "utf8")) as { tools?: Fn[]; scripts?: Fn[] };
  for (const script of manifest.scripts ?? []) for (const request of script.requests ?? []) for (const tool of manifest.tools ?? []) {
    const method = tool.graphql || tool.soap ? "POST" : tool.method ?? "GET";
    if (request.from === "origin" || method !== (request.method === "HEAD" ? "GET" : request.method) || !overlaps(request.path, tool.path ?? "/")) continue;
    checked++;
    const where = `${entry}: ${script.name} (${request.method} ${request.path}) and ${tool.name}`;
    const apiOnly = script.audience === "api";
    assert.ok(tool.audience !== "api" || apiOnly, `${where}: audience "api" is missing`);
    assert.ok(!tool.privacy || script.privacy || apiOnly, `${where}: privacy is missing`);
    assert.ok(!confirms(tool) || confirms(script), `${where}: confirmationRequired is missing`);
  }
}
assert.ok(checked > 10);
