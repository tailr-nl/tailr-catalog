// scripts/release.mjs, in een tijdelijke repo met een lokale "origin" en sleutels die de test zelf maakt.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { hashCatalog, hashFiles } from "../scripts/release.mjs";

const scripts = fileURLToPath(new URL("../scripts/", import.meta.url));
const root = realpathSync(mkdtempSync(join(tmpdir(), "catalog-release-")));
const repo = join(root, "repo");
// Nooit de ssh-agent, sleutels of git-instellingen van deze computer
const env = { ...process.env, HOME: root, SSH_AUTH_SOCK: "", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.test", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.test" };
const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const run = (...args: string[]) => {
  const result = spawnSync(process.execPath, [join(repo, "scripts/release.mjs"), ...args], { cwd: repo, env, encoding: "utf8" });
  return { ok: result.status === 0, out: result.stdout + result.stderr };
};
const write = (path: string, content: string) => {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), content);
};
const commit = (message: string) => { git("add", "-A"); git("commit", "-q", "-m", message); git("push", "-q", "origin", "main"); };
const released = (ref = "release") => JSON.parse(git("show", `${ref}:release.json`));
const refused = (result: { ok: boolean; out: string }, reason: RegExp) => { assert.equal(result.ok, false, result.out); assert.match(result.out, reason); };

try {
  // Dezelfde bestanden en waarden staan in de tests van Tailr Core (release-hash.test.ts): wijzig ze samen
  const sample = join(root, "sample");
  for (const [path, content] of Object.entries({
    "connectors/index.json": "{}\n", "connectors/shop/connector.json": '{"id":"shop"}\n', "connectors/shop/tools/a.ts": "export {};\n", "connectors/shop/tools-b.ts": "",
    "plugins/Z/plugin.json": "{}", "plugins/a/node_modules/x.js": "1\r\n", "plugins/a/é.md": "é\n", "translations/nl.json": '{"a":"b"}',
  })) {
    mkdirSync(dirname(join(sample, path)), { recursive: true });
    writeFileSync(join(sample, path), content);
  }
  const expected = {
    connectors: "2f6a5fd6829b954b360c104ebd7277c19b2df57726b7c9272a0228eb09df5261",
    plugins: "0fe4ebd91ac31e95d4b6d27cfa9c741174e90360f08158d1682348be15889e19",
    translations: "e7757b68df9306ecc022af65f28f2da1c974643690b4cb8a1e25bd234a0e2bde",
  };
  assert.deepEqual(hashCatalog(sample).tree, expected);
  assert.equal(hashCatalog(sample).modules["plugins/a"], hashFiles(join(sample, "plugins/a")));

  execFileSync("git", ["init", "-q", "--bare", "-b", "main", join(root, "origin.git")], { env });
  execFileSync("git", ["init", "-q", "-b", "main", repo], { env });
  git("remote", "add", "origin", join(root, "origin.git"));
  const key: Record<string, string> = {};
  for (const name of ["work", "reserve", "other"]) {
    key[name] = join(root, name);
    execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-C", name, "-f", key[name]], { env });
  }
  const pub = (name: string) => readFileSync(`${key[name]}.pub`, "utf8").trim();
  const print = (name: string) => execFileSync("ssh-keygen", ["-lf", `${key[name]}.pub`], { env, encoding: "utf8" }).split(" ")[1];
  cpSync(join(scripts, "release.mjs"), join(repo, "scripts/release.mjs"), { recursive: true });
  cpSync(join(scripts, "release-keys.json"), join(repo, "scripts/release-keys.json"));
  write("connectors/index.json", "{}");
  write("connectors/shop/connector.json", "{}");
  write("plugins/board/plugin.json", "{}");
  write("translations/index.json", "{}");
  commit("start");

  // De sleutels staan er nog niet
  refused(run("--yes", "--key", key.work), /no work key yet/);
  write("scripts/release-keys.json", JSON.stringify({ work: pub("work"), reserve: pub("reserve") }));
  commit("keys");

  // Eerste uitgave: klaargezet, niet gepusht, en de werkmap blijft op main
  refused(run("--key", key.work), /Nothing was signed/);
  const first = run("--yes", "--key", key.work);
  assert.ok(first.ok, first.out);
  assert.equal(released().sequence, 1);
  assert.equal(released().source, "tailr-nl/tailr-catalog");
  assert.equal(git("ls-remote", "origin", "release"), "");
  assert.equal(git("symbolic-ref", "--short", "HEAD"), "main");
  assert.equal(git("status", "--porcelain"), "");
  assert.ok(!existsSync(join(repo, "release.json")));
  refused(run("--push", "--yes"), /without other options/);
  assert.ok(run("--push").ok);
  assert.equal(git("rev-parse", "origin/release"), git("rev-parse", "release"));

  // Tweede: toont wat er veranderde. Een nieuwe poging vóór het pushen telt ook op
  write("plugins/board/index.ts", "export {};");
  write("connectors/new.json", "{}");
  commit("change");
  const second = run("--yes", "--key", key.work);
  assert.match(second.out, /added\s+connectors\/new\.json/);
  assert.match(second.out, /changed\s+plugins\/board/);
  assert.doesNotMatch(second.out, /connectors\/shop/);
  assert.equal(released().sequence, 2);
  assert.ok(run("--yes", "--key", key.work).ok);
  assert.equal(released().sequence, 3);
  assert.ok(run("--push").ok, "pushen hoeft niet geforceerd");
  // Ook op een andere computer, zonder lokale branch
  git("branch", "-D", "release");
  assert.ok(run("--yes", "--key", key.work).ok);
  assert.equal(released().sequence, 4);

  // Weigeren: de lokale uitgave blijft dan wat hij was
  const before = git("rev-parse", "release");
  refused(run("--yes", "--key", key.other), /does not belong to the work key/);
  refused(run("--yes", "--key", key.reserve), /does not belong to the work key/);
  refused(run("--yes"), /Signing failed/);
  write("connectors/new.json", "[]");
  refused(run("--yes", "--key", key.work), /not committed/);
  git("checkout", "-q", "--", ".");
  write("connectors/unmerged.json", "{}");
  git("add", "-A"); git("commit", "-q", "-m", "local");
  refused(run("--yes", "--key", key.work), /not on main/);
  git("reset", "-q", "--hard", "origin/main");
  write("plugins/board/.hidden", "x");
  commit("hidden");
  refused(run("--yes", "--key", key.work), /plugins\/board\/\.hidden/);
  git("rm", "-q", "plugins/board/.hidden");
  symlinkSync("index.ts", join(repo, "plugins/board/link.ts"));
  commit("link");
  refused(run("--yes", "--key", key.work), /plugins\/board\/link\.ts/);
  git("rm", "-q", "plugins/board/link.ts");
  commit("clean");
  assert.equal(git("rev-parse", "release"), before);

  // Zonder --key tekent de ssh-agent; hier een eigen agent van de test, op een eigen socket
  const agent = { ...env, SSH_AUTH_SOCK: join(root, "agent") };
  const pid = Number(/SSH_AGENT_PID=(\d+)/.exec(execFileSync("ssh-agent", ["-s", "-a", agent.SSH_AUTH_SOCK], { env: agent, encoding: "utf8" }))![1]);
  try {
    execFileSync("ssh-add", ["-q", key.work], { env: agent, stdio: "ignore" });
    const viaAgent = spawnSync(process.execPath, [join(repo, "scripts/release.mjs"), "--yes"], { cwd: repo, env: agent, encoding: "utf8" });
    assert.equal(viaAgent.status, 0, viaAgent.stderr);
    git("update-ref", "refs/heads/release", before);
  } finally {
    process.kill(pid);
  }

  // Intrekken kan alleen met de reservesleutel, en blijft staan zolang die tekent
  refused(run("--yes", "--key", key.work, "--revoke", print("other")), /add --reserve/);
  refused(run("--yes", "--key", key.reserve, "--reserve", "--revoke", "other"), /Not a key fingerprint/);
  refused(run("--yes", "--key", key.reserve, "--reserve", "--revoke", print("reserve")), /cannot withdraw itself/);
  assert.ok(run("--yes", "--key", key.reserve, "--reserve", "--revoke", print("other")).ok);
  assert.deepEqual([released().sequence, released().revokedKeys], [5, [print("other")]]);
  assert.ok(run("--push").ok);
  assert.ok(run("--yes", "--key", key.reserve, "--reserve").ok);
  assert.deepEqual([released().sequence, released().revokedKeys], [6, [print("other")]]);
  assert.ok(run("--yes", "--key", key.work).ok);
  assert.equal(released().revokedKeys, undefined);

  // Een aangepaste uitgave wordt niet gepusht en telt niet als vorige; wel met --previous
  const good = git("rev-parse", "release");
  const tree = git("rev-parse", "origin/main^{tree}");
  const bad = git("commit-tree", tree, "-p", good, "-m", "Release 99");
  git("update-ref", "refs/heads/release", bad);
  refused(run("--push"), /no release\.json/);
  refused(run("--yes", "--key", key.work), /--previous/);
  assert.ok(run("--yes", "--key", key.work, "--previous", good).ok);
  assert.equal(released().sequence, 8);
  // Een ander bestand met dezelfde release.json
  git("checkout", "-q", "release");
  refused(run("--yes", "--key", key.work), /Switch to main/);
  write("connectors/shop/connector.json", '{"changed":true}');
  git("add", "-A"); git("commit", "-q", "-m", "changed");
  refused(run("--push"), /does not match its files/);
} finally {
  rmSync(root, { recursive: true, force: true });
}
