// Draait de tests van de connectors tegen nagebootste API's, zonder account of netwerk.
// Gebruik: node tests/run.mjs [connector ...]   (zonder naam: alle tests in deze map)
//
// De code-functies importeren hun hulpbestanden zonder extensie ("./lib/x"), zoals de zandbak
// van Tailr Core dat doet. Node vraagt een extensie; deze resolve-hook probeert dan ".ts".
import { registerHooks } from "node:module";
import { readdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

registerHooks({
  resolve(specifier, context, next) {
    // De helpers die Tailr Core in de zandbak levert
    if (specifier === "@tailr/connector") return next(new URL("./connector-module.mts", import.meta.url).href, context);
    try {
      return next(specifier, context);
    } catch (e) {
      if ((specifier.startsWith("./") || specifier.startsWith("../")) && !/\.[a-z]+$/.test(specifier)) {
        return next(specifier + ".ts", context);
      }
      throw e;
    }
  },
});

const here = dirname(fileURLToPath(import.meta.url));
const wanted = process.argv.slice(2);
const files = readdirSync(here)
  .filter((f) => f.endsWith(".test.mts"))
  .filter((f) => !wanted.length || wanted.includes(f.replace(/\.test\.mts$/, "")));
if (!files.length) {
  console.error("No tests found");
  process.exit(1);
}
for (const f of files) {
  await import(pathToFileURL(join(here, f)).href);
  console.log(`ok  ${f}`);
}
