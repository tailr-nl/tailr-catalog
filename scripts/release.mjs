#!/usr/bin/env node
/**
 * Maakt een ondertekende uitgave van de catalogus en zet die klaar op de branch `release`. Zie RELEASING.md.
 *
 *   node scripts/release.mjs             tonen wat er veranderde, ondertekenen en klaarzetten (niet pushen)
 *   node scripts/release.mjs --push      de klaargezette uitgave nog eens controleren en pushen
 *
 *   --key <bestand>       ondertekenen met dit sleutelbestand in plaats van de ssh-agent
 *   --reserve             ondertekenen met de reservesleutel
 *   --revoke SHA256:…     deze sleutel intrekken (alleen met --reserve; mag vaker)
 *   --previous <commit>   de vorige uitgave zelf aanwijzen, als de sleutel daarvan niet meer in release-keys.json staat
 *   --yes                 niet vragen, meteen ondertekenen
 *
 * release.json bevat een hash per map (`tree`) en per onderdeel (`modules`), en een volgnummer dat altijd
 * optelt. De hashes gaan over wat er in de commit staat, uitgepakt zoals Tailr Core het ophaalt; niet over
 * de werkmap. hashFiles moet precies hetzelfde geven als hashFiles in Tailr Core (dir-hash.ts): de test
 * legt dat aan beide kanten vast met dezelfde bestanden en waarden.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = "tailr-nl/tailr-catalog";
const NAMESPACE = "tailr-catalog-release@tailr.nl";
const DIRS = ["connectors", "plugins", "translations"];
const BRANCH = "refs/heads/release";
const REMOTE = "refs/remotes/origin/release";

const sha256 = (data) => createHash("sha256").update(data).digest("hex");

/** De inhoud van een map als één hash, over een lijst van [pad, sha256(inhoud)]. Gelijk aan Tailr Core. */
export function hashFiles(dir) {
  const list = createHash("sha256");
  const walk = (d, prefix) => {
    for (const name of readdirSync(d).sort()) {
      if (name.startsWith(".")) continue;
      const full = join(d, name);
      const st = lstatSync(full);
      if (st.isDirectory()) walk(full, `${prefix}${name}/`);
      else if (st.isFile()) list.update(`${JSON.stringify([`${prefix}${name}`, sha256(readFileSync(full))])}\n`);
    }
  };
  walk(dir, "");
  return list.digest("hex");
}

/** Per hoofdmap één hash (dat beslist), en per onderdeel een hash om te kunnen zeggen wat er afwijkt. */
export function hashCatalog(root) {
  const tree = {};
  const modules = {};
  for (const dir of DIRS) {
    tree[dir] = hashFiles(join(root, dir));
    for (const name of readdirSync(join(root, dir)).sort()) {
      const full = join(root, dir, name);
      modules[`${dir}/${name}`] = lstatSync(full).isDirectory() ? hashFiles(full) : sha256(readFileSync(full));
    }
  }
  return { tree, modules };
}

const fail = (message) => {
  throw new Error(message);
};

/** Zonder eigen git-instellingen, zodat het uitpakken op elke computer hetzelfde gaat */
function git(args, { env = {}, input, optional = false } = {}) {
  const result = spawnSync("git", ["-c", "core.autocrlf=false", "-c", "core.symlinks=false", "-c", "core.quotePath=false", ...args], {
    cwd: ROOT, input, env: { ...process.env, ...env }, encoding: "utf8", maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status === 0) return result.stdout;
  return optional ? undefined : fail(`git ${args[0]} failed: ${(result.stderr ?? "").trim() || result.error?.message}`);
}
const commitOf = (ref) => git(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], { optional: true })?.trim();

const keys = JSON.parse(readFileSync(join(ROOT, "scripts/release-keys.json"), "utf8"));
/** De handtekening controleren met de publieke sleutels uit release-keys.json. Geeft de rol van de sleutel. */
function signedBy(release, signature, temp) {
  writeFileSync(join(temp, "check.sig"), signature);
  return ["work", "reserve"].find((role) => {
    if (!keys[role]) return false;
    writeFileSync(join(temp, "signers"), `tailr ${keys[role]}\n`);
    return spawnSync("ssh-keygen", ["-Y", "verify", "-f", join(temp, "signers"), "-I", "tailr", "-n", NAMESPACE, "-s", join(temp, "check.sig")], { input: release }).status === 0;
  });
}
const fingerprint = (publicKey) => `SHA256:${createHash("sha256").update(Buffer.from(publicKey.split(" ")[1] ?? "", "base64")).digest("base64").replace(/=+$/, "")}`;

/** De uitgave in een commit; met `check` moet de handtekening kloppen. */
function readRelease(commit, temp, check = true) {
  const text = git(["show", `${commit}:release.json`], { optional: true });
  const signature = git(["show", `${commit}:release.json.sig`], { optional: true });
  if (!text || !signature) fail(`${commit.slice(0, 7)} on the release branch has no release.json with a signature. Point to the last good release with --previous <commit>.`);
  const role = signedBy(text, signature, temp);
  if (check && !role) fail(`The signature of the release in ${commit.slice(0, 7)} does not match a key in scripts/release-keys.json. Point to the last good release with --previous <commit>.`);
  const release = JSON.parse(text);
  if (!Number.isSafeInteger(release.sequence) || release.sequence < 1) fail(`release.json in ${commit.slice(0, 7)} has no valid number.`);
  return { ...release, commit, role };
}

/** Een commit uitpakken in een tijdelijke map, via een eigen index; de werkmap blijft zoals hij is. */
function unpack(commit, temp, name) {
  const env = { GIT_INDEX_FILE: join(temp, `${name}.index`), GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  git(["read-tree", commit], { env });
  git(["checkout-index", "--all", `--prefix=${join(temp, name)}/`], { env });
  return { dir: join(temp, name), env };
}

/** Wat buiten de hashes zou vallen, hoort niet in een uitgave: verborgen bestanden, symlinks en submodules. */
function checkFiles(commit) {
  const files = git(["ls-tree", "-r", "-z", "--full-tree", commit, "--", ...DIRS]).split("\0").filter(Boolean).map((line) => ({ mode: line.slice(0, 6), path: line.slice(line.indexOf("\t") + 1) }));
  const wrong = files.filter((f) => !f.mode.startsWith("100") || f.path.split("/").some((part) => part.startsWith("."))).map((f) => f.path);
  if (wrong.length) fail(`Hidden files, symlinks and submodules cannot be part of a release:\n  ${wrong.join("\n  ")}`);
  for (const dir of DIRS) if (!files.some((f) => f.path.startsWith(`${dir}/`))) fail(`The folder ${dir}/ is missing or empty.`);
}

/** Klopt de hele uitgave in deze commit: handtekening, bestanden en hashes? */
function checkRelease(commit, temp) {
  const release = readRelease(commit, temp);
  checkFiles(commit);
  const { tree, modules } = hashCatalog(unpack(commit, temp, "check").dir);
  if (release.format !== 1 || release.source !== SOURCE || JSON.stringify([release.tree, release.modules]) !== JSON.stringify([tree, modules])) fail("The release does not match its files.");
  return release;
}

function showChanges(previous, modules, head) {
  if (!previous) return console.log(`This is the first release: ${Object.keys(modules).length} items.`);
  const before = previous.modules ?? {};
  const lines = [...new Set([...Object.keys(before), ...Object.keys(modules)])].sort().filter((name) => before[name] !== modules[name])
    .map((name) => `  ${!before[name] ? "added  " : !modules[name] ? "removed" : "changed"}  ${name}`);
  console.log(lines.length ? `Changed since release ${previous.sequence}:\n${lines.join("\n")}\n` : `Nothing changed since release ${previous.sequence}.`);
  if (!lines.length) return;
  console.log(git(["diff", "--stat=120", previous.commit, head, "--", ...DIRS]));
  console.log(`Every line: git diff ${previous.commit.slice(0, 10)} ${head.slice(0, 10)} -- ${DIRS.join(" ")}\n`);
}

function sign(text, role, keyFile, temp) {
  let args = ["-f", keyFile];
  if (!keyFile) {
    // Alleen de publieke sleutel: de ssh-agent (bijvoorbeeld die van 1Password) tekent
    writeFileSync(join(temp, "key.pub"), `${keys[role]}\n`);
    args = ["-U", "-f", join(temp, "key.pub")];
  }
  const result = spawnSync("ssh-keygen", ["-Y", "sign", ...args, "-n", NAMESPACE], { input: text, stdio: ["pipe", "pipe", "inherit"], encoding: "utf8" });
  if (result.status !== 0) fail(`Signing failed; nothing was changed. ${keyFile ? "" : "Is SSH_AUTH_SOCK set to the agent that has this key? See RELEASING.md."}`);
  return result.stdout;
}

async function prepare(options, temp) {
  const role = options.reserve ? "reserve" : "work";
  if (!keys[role]) fail(`There is no ${role} key yet: put its public key in scripts/release-keys.json. See RELEASING.md.`);
  const revoke = options.revoke ?? [];
  if (revoke.length && !options.reserve) fail("Only a release signed with the reserve key can withdraw a key: add --reserve.");
  for (const id of revoke) {
    if (!/^SHA256:[A-Za-z0-9+/]{43}$/.test(id)) fail(`Not a key fingerprint: ${id}. Show it with: ssh-keygen -lf <public key>`);
    if (id === fingerprint(keys.reserve)) fail("The reserve key cannot withdraw itself.");
  }
  if (git(["symbolic-ref", "--quiet", "HEAD"], { optional: true })?.trim() === BRANCH) fail("You are on the branch release. Switch to main first.");
  if (git(["status", "--porcelain"]).trim()) fail("The working folder has changes that are not committed.");
  git(["fetch", "--quiet", "--no-tags", "origin"]);
  const head = commitOf("HEAD");
  if (git(["merge-base", "--is-ancestor", head, "refs/remotes/origin/main"], { optional: true }) === undefined) fail("This commit is not on main at GitHub. A release only contains what is merged.");
  const behind = Number(git(["rev-list", "--count", `${head}..refs/remotes/origin/main`]));
  if (behind) console.log(`Note: this is not the newest main; it is ${behind} commit(s) behind.\n`);
  checkFiles(head);

  // De hoogste van wat hier al klaarstond en wat er op GitHub staat: het nummer telt altijd op
  const remote = commitOf(REMOTE);
  const chosen = options.previous && (commitOf(options.previous) ?? fail(`Commit not found: ${options.previous}`));
  const earlier = (chosen ? [chosen] : [...new Set([commitOf(BRANCH), remote])].filter(Boolean)).map((commit) => readRelease(commit, temp, !chosen));
  const highest = Math.max(0, ...earlier.map((r) => r.sequence));
  // Vergelijken met wat gebruikers nu hebben: de uitgave op GitHub
  const previous = earlier.find((r) => r.commit === remote) ?? earlier[0];

  const { dir, env } = unpack(head, temp, "content");
  const { tree, modules } = hashCatalog(dir);
  showChanges(previous, modules, head);
  // Eerder ingetrokken sleutels gaan mee, zolang de reservesleutel tekent
  const revoked = options.reserve ? [...new Set([...earlier.flatMap((r) => (r.role === "reserve" ? r.revokedKeys ?? [] : [])), ...revoke])] : [];
  const release = { format: 1, source: SOURCE, sequence: highest + 1, createdAt: new Date().toISOString(), tree, modules, ...(revoked.length ? { revokedKeys: revoked } : {}) };
  console.log(`Release ${release.sequence} from commit ${head.slice(0, 10)}, signed with the ${role} key ${fingerprint(keys[role])}`);
  if (revoked.length) console.log(`Withdrawn keys: ${revoked.join(", ")}`);
  if (!options.yes) {
    if (!process.stdin.isTTY) fail("Nothing was signed: run this in a terminal, or add --yes.");
    const ask = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await ask.question("Sign this release? (y/N) ");
    ask.close();
    if (!/^y(es)?$/i.test(answer.trim())) fail("Nothing was signed.");
  }

  const text = `${JSON.stringify(release, null, 2)}\n`;
  const signature = sign(text, role, options.key, temp);
  if (signedBy(text, signature, temp) !== role) fail(`The signature does not belong to the ${role} key in scripts/release-keys.json; nothing was changed.`);
  for (const [name, content] of [["release.json", text], ["release.json.sig", signature]]) {
    const blob = git(["hash-object", "-w", "--stdin"], { input: content }).trim();
    git(["update-index", "--add", "--cacheinfo", `100644,${blob},${name}`], { env });
  }
  // De uitgave op GitHub is altijd een ouder, zodat pushen nooit geforceerd hoeft
  const parents = [...new Set([remote, head].filter(Boolean))].flatMap((commit) => ["-p", commit]);
  const commit = git(["commit-tree", git(["write-tree"], { env }).trim(), ...parents, "-m", `Release ${release.sequence}`]).trim();
  checkRelease(commit, temp);
  git(["update-ref", BRANCH, commit]);
  console.log(`\nRelease ${release.sequence} is ready on the local branch release (${commit.slice(0, 10)}). Nothing was pushed.\nPublish it with: node scripts/release.mjs --push`);
}

function push(temp) {
  const commit = commitOf(BRANCH) ?? fail("There is no release ready. Run node scripts/release.mjs first.");
  const release = checkRelease(commit, temp);
  git(["push", "origin", `${commit}:${BRANCH}`]);
  console.log(`Release ${release.sequence} is published.`);
}

async function main() {
  const { values } = parseArgs({ options: { key: { type: "string" }, reserve: { type: "boolean" }, revoke: { type: "string", multiple: true }, previous: { type: "string" }, yes: { type: "boolean" }, push: { type: "boolean" } } });
  if (values.push && Object.keys(values).length > 1) fail("--push only publishes the release that is ready; use it without other options.");
  const temp = mkdtempSync(join(tmpdir(), "tailr-release-"));
  try {
    if (values.push) push(temp);
    else await prepare(values, temp);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
