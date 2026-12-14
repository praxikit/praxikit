#!/usr/bin/env node
// Tests scripts/publish-change.sh and the refresh rules that keep concurrent listing changes from overwriting each other. Needs git and bash.
// Run from the repo root: node scripts/publish-change.test.mjs
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync, mkdirSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { refreshListing } from "./listings.mjs";

const failures = [];
const must = (c, m) => { if (!c) failures.push(m); };
const root = join(fileURLToPath(import.meta.url), "..", "..");
const tmp = mkdtempSync(join(tmpdir(), "praxikit-publish-"));
const sh = (cwd, ...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "init.defaultBranch=main", ...a], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const bashOk = spawnSync("bash", ["-c", "echo ok"], { encoding: "utf8" }).stdout?.trim() === "ok";

// ---- the pure rule: a refresh changes only what a refresh owns, and never puts a removed kit back
{
  const entry = (o = {}) => ({ name: "A", url: "https://github.com/o/a", author: "o", why: "Does a thing for agents.", kind: "plugin", source: "community", added: "2026-11-01", commit: "a".repeat(40), checks: "no-flags-found", read: "2026-11-01", ...o });
  const refreshed = entry({ commit: "b".repeat(40), checks: "checks-flagged", read: "2026-12-14", reader: "scan", name: "STALE NAME", why: "stale wording that was read at scan time" });
  const now = [entry({ name: "Edited name", why: "Edited wording that landed after the scan.", tags: ["x-y"] }), entry({ name: "B", url: "https://github.com/o/b" })];
  const out = refreshListing(now, refreshed);
  must(out[0].commit === "b".repeat(40) && out[0].checks === "checks-flagged" && out[0].read === "2026-12-14", "the refresh takes the new commit, check result and date");
  must(out[0].name === "Edited name" && out[0].why.startsWith("Edited wording") && out[0].tags?.[0] === "x-y", "wording and tags edited after the scan are kept, not overwritten by the stale snapshot");
  must(out[0].reader === "scan" && out[0].readCommit === "a".repeat(40), "a quiet update remembers the last commit a person read, computed from the entry as it is now");
  must(out[1].name === "B", "other entries are untouched");
  let threw = ""; try { refreshListing([entry({ url: "https://github.com/o/other" })], refreshed); } catch (e) { threw = e.message; }
  must(threw === "no longer listed", "a kit removed since the scan is not put back");
}

// ---- the script: retry from a fresh main when someone pushed first, never overwrite, do not retry a refusal
if (!bashOk) console.log("note: bash not found, the publish-change.sh cases were skipped");
else {
  const origin = join(tmp, "origin.git"), a = join(tmp, "a"), other = join(tmp, "other");
  mkdirSync(origin); sh(origin, "init", "-q", "--bare", "-b", "main");
  sh(tmp, "clone", "-q", origin, a); writeFileSync(join(a, "listings.txt"), "start\n"); sh(a, "add", "-A"); sh(a, "commit", "-q", "-m", "init"); sh(a, "push", "-q", "origin", "HEAD:main");
  sh(tmp, "clone", "-q", origin, other);
  const run = (cwd, args, env = {}) => spawnSync("bash", [join(root, "scripts", "publish-change.sh"), ...args], { cwd, encoding: "utf8", env: { ...process.env, PUBLISH_RETRY_DELAY: "0", ...env } });

  // the command itself makes a competing push on its first run, so the first push is rejected and the second attempt starts from the new main
  const marker = join(tmp, "raced");
  const racing = join(tmp, "racing.sh");
  writeFileSync(racing, `#!/usr/bin/env bash\nset -e\nif [ ! -f "${marker.replace(/\\/g, "/")}" ]; then touch "${marker.replace(/\\/g, "/")}"; cd "${other.replace(/\\/g, "/")}"; git pull -q origin main; echo "someone else" > other.txt; git add -A; git -c user.name=t -c user.email=t@t commit -q -m other; git push -q origin HEAD:main; cd - >/dev/null; fi\necho "my change" >> listings.txt\n`);
  const r = run(a, ["listings: my change", "listings.txt", "--", "bash", racing.replace(/\\/g, "/")]);
  must(r.status === 0, `a lost race is retried and succeeds (exit ${r.status}: ${r.stderr.trim().split("\n").pop()})`);
  const check = join(tmp, "check"); sh(tmp, "clone", "-q", origin, check);
  must(existsSync(join(check, "other.txt")), "the other push is still there: nothing was overwritten");
  must(readFileSync(join(check, "listings.txt"), "utf8").replace(/\r/g, "") === "start\nmy change\n", "the change was applied once, on top of the newest main, got " + JSON.stringify(readFileSync(join(check, "listings.txt"), "utf8")));

  // a refusal from the command is not retried and pushes nothing
  const before = sh(check, "rev-parse", "HEAD").trim();
  const refused = run(a, ["x", "listings.txt", "--", "bash", "-c", "exit 4"]);
  sh(check, "pull", "-q", "origin", "main");
  must(refused.status === 4 && sh(check, "rev-parse", "HEAD").trim() === before, "a refused change exits with the command's code and pushes nothing");

  // nothing to change is a success
  const noop = run(a, ["x", "listings.txt", "--", "bash", "-c", "true"]);
  must(noop.status === 0 && /Nothing to change/.test(noop.stdout), "an unchanged result is not an error");
}

// ---- an update a person approved must carry the commit they were shown; an empty pin used to mean "whatever is newest"
{
  const list = join(tmp, "l.json"); writeFileSync(list, JSON.stringify([{ name: "A", url: "https://github.com/o/a", author: "o", why: "Does a thing for agents.", kind: "plugin", source: "community", added: "2026-11-01", commit: "a".repeat(40), checks: "no-flags-found", read: "2026-11-01" }]));
  for (const expect of [[], ["--expect", ""], ["--expect", "abc"]]) {
    const r = spawnSync(process.execPath, [join(root, "scripts", "listings.mjs"), "refresh", "--url", "https://github.com/o/a", "--file", list, "--out-dir", join(tmp, "out"), ...expect], { encoding: "utf8" });
    must(r.status === 2 && /--expect/.test(r.stderr), `refresh without a usable pin is refused before anything is fetched (${JSON.stringify(expect)})`);
  }
}

rmSync(tmp, { recursive: true, force: true });
if (failures.length) { console.error(failures.map((f) => "FAIL " + f).join("\n")); process.exit(1); }
console.log("ok: a listing change is made on the newest main and retried when someone pushes first; a refresh keeps edits made since the scan and never re-adds a removed kit");
