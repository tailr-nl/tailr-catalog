// Screen texts of the plugins: English in the source, Dutch through api.texts("nl", …).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { register as aiClients } from "../plugins/ai-clients/index.ts";
import { register as dashboards } from "../plugins/dashboards/index.ts";
import { register as extraLogging } from "../plugins/extra-logging/index.ts";
import { register as handleiding } from "../plugins/handleiding/index.ts";
import { register as koppelingen } from "../plugins/koppelingen-goedkeuren/index.ts";
import { register as mededeling } from "../plugins/mededeling/index.ts";

const PLUGINS: Record<string, (api: any) => void> = { "ai-clients": aiClients, dashboards, "extra-logging": extraLogging, handleiding, "koppelingen-goedkeuren": koppelingen, mededeling };
const NL = JSON.parse(readFileSync(new URL("../translations/nl.json", import.meta.url), "utf8")).messages as Record<string, string>;
const placeholders = (text: string) => [...new Set(text.match(/\{\w+\}/g) ?? [])].sort();

/** An api that accepts every call and only records the texts. */
function textsOf(register: (api: any) => void): Record<string, Record<string, string>> {
  const texts: Record<string, Record<string, string>> = {};
  const any: any = new Proxy(() => undefined, { get: (_, key) => (key === "libraries" ? [] : key === "all" ? () => [] : key === "texts" ? (locale: string, messages: Record<string, string>) => (texts[locale] = { ...texts[locale], ...messages }) : key === "get" ? () => undefined : any), apply: () => undefined });
  register(any);
  return texts;
}

for (const id of readdirSync(new URL("../plugins/", import.meta.url), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)) {
  assert.ok(PLUGINS[id], `${id}: add this plugin to tests/plugin-texts.test.mts`);
  const texts = textsOf(PLUGINS[id]);
  assert.equal(texts.en, undefined, `${id}: the source is English, so no api.texts("en", …)`);
  for (const [en, nl] of Object.entries(texts.nl ?? {})) assert.deepEqual(placeholders(nl), placeholders(en), `${id}: placeholders in ${JSON.stringify(en)}`);
  // An error of the plugin's own API is shown on its screen, so it needs a Dutch text too: a fixed text, or failure("… {name}", { name }) with values.
  const code = readFileSync(new URL(`../plugins/${id}/index.ts`, import.meta.url), "utf8");
  for (const [, text] of code.matchAll(/(?:\berror: |\bfailure\()"((?:[^"\\]|\\.)*)"/g)) assert.ok(texts.nl?.[text] ?? NL[text], `${id}: no Dutch text for the API error ${JSON.stringify(text)}`);
  const web = new URL(`../plugins/${id}/web/`, import.meta.url);
  // failure() gives the text and its values separately; the screen has to put them together
  if (code.includes("failure(")) assert.ok(readdirSync(web).some((f) => readFileSync(new URL(f, web), "utf8").includes("errorValues")), `${id}: no screen shows errorText with errorValues`);
  for (const file of readdirSync(web).filter((f) => f.endsWith(".html"))) {
    const html = readFileSync(new URL(file, web), "utf8");
    assert.match(html, /<html lang="en">/, `${id}/${file}`);
    // { message: err.message } goes to the code of a dashboard, not to the screen
    assert.doesNotMatch(html, /(?<!\bt\(|\{ message: |errorText \?\? )\berr\.message/, `${id}/${file}: show an error with t(err.message) or errorText(err)`);
    const attributes = [...html.matchAll(/data-t="([^"]*)"[^>]*>([^<]*)</g)].map((m) => m.map((x) => x.replaceAll("&gt;", ">")));
    for (const [, key, text] of attributes) assert.equal(text, key, `${id}/${file}: data-t and the text itself differ`);
    const keys = [...attributes.map((m) => m[1]), ...[...html.matchAll(/\b(?:t|rich|bold)\("((?:[^"\\]|\\.)*)"/g)].map((m) => JSON.parse(`"${m[1]}"`))];
    for (const key of keys) assert.ok(texts.nl?.[key] ?? NL[key], `${id}/${file}: no Dutch text for ${JSON.stringify(key)}`);
  }
}
