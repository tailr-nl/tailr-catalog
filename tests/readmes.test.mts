// Elke connectormap heeft README.md (Engels) en README.nl.md, met dezelfde koppen, tabellen en codeblokken, en links die kloppen.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";

const root = new URL("../connectors/", import.meta.url);
/** Nog zonder README.nl.md; bestaat het bestand wel, dan gelden alle controles. Haal de map hier weg als het er is. */
const PENDING = new Set(["myparcel"]);

const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const blocks = (text: string) => text.match(/^```[\s\S]*?^```$/gm) ?? [];
const prose = (text: string) => text.replace(/^```[\s\S]*?^```$/gm, "");
const headings = (text: string) => prose(text).match(/^#+ .+$/gm) ?? [];
const slug = (heading: string) => heading.replace(/^#+ /, "").toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").trim().replace(/\s/g, "-");
const shape = (text: string) => ({
  headings: headings(text).map((h) => h.indexOf(" ")),
  tableRows: prose(text).split("\n").filter((l) => l.startsWith("|")).length,
  listItems: prose(text).split("\n").filter((l) => /^\s*(-|\d+\.) /.test(l)).length,
  blocks: blocks(text),
});

for (const id of readdirSync(root)) {
  if (!existsSync(new URL(`${id}/connector.json`, root))) continue;
  const en = read(`${id}/README.md`);
  if (PENDING.has(id) && !existsSync(new URL(`${id}/README.nl.md`, root))) continue;
  const nl = read(`${id}/README.nl.md`);
  assert.equal(en.split("\n")[2], `[Nederlands](https://github.com/tailr-nl/tailr-catalog/blob/main/connectors/${id}/README.nl.md)`, `${id}: link to the Dutch README`);
  assert.deepEqual(shape(en), shape(nl), `${id}: README.md and README.nl.md differ in structure`);
  for (const [name, text] of [["README.md", en], ["README.nl.md", nl]]) {
    for (const [, path, anchor] of prose(text).matchAll(/\]\((?!https?:)([^)#]*)(?:#([^)]*))?\)/g)) {
      const target = new URL(path || name, new URL(`${id}/`, root));
      assert.ok(existsSync(target), `${id}/${name}: ${path} does not exist`);
      if (anchor) assert.ok(headings(readFileSync(target, "utf8")).map(slug).includes(anchor), `${id}/${name}: #${anchor} does not exist`);
    }
  }
}

// De verwijzingen in CONTRIBUTING.md naar een kop in een connector-README
for (const [, path, anchor] of readFileSync(new URL("../CONTRIBUTING.md", import.meta.url), "utf8").matchAll(/\]\((connectors\/[^)#]+)#([^)]+)\)/g))
  assert.ok(headings(read(path.replace("connectors/", ""))).map(slug).includes(anchor), `CONTRIBUTING.md: ${path}#${anchor} does not exist`);
