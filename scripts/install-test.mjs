#!/usr/bin/env node
/**
 * Installs each of our own kits the way its page tells people to, in an empty folder with its own empty Claude Code config, and checks
 * that what arrives is what the manifest promises. Nothing here touches your real config, and nothing is read from the network:
 * the marketplace is this checkout, and a raw.githubusercontent.com link is mapped to the same file in this checkout.
 *
 *   node scripts/install-test.mjs                 test every kit in kits/
 *   node scripts/install-test.mjs keel            one kit
 *   node scripts/install-test.mjs --steps-only    only read the steps (no claude needed): which are known, which are not
 *
 * Every installBy step must be one this file knows how to run. A step it does not know fails, so a new kind of step cannot ship untested.
 * Needs the `claude` command for the Claude Code steps (CI installs a pinned version; locally, whatever you have).
 */
import { readFileSync, readdirSync, existsSync, mkdtempSync, copyFileSync, rmSync, statSync } from "node:fs";
import { join, resolve, dirname, basename, isAbsolute } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { render } from "./gen-installed.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const RAW = "https://raw.githubusercontent.com/praxikit/praxikit/main/";

/** What a step is: a marketplace add, a plugin install, a single-file download, or unknown. Pure; the tests call it. */
export function classify(step) {
  const s = String(step ?? "").trim();
  let m;
  if ((m = /^\/plugin marketplace add praxikit\/praxikit$/.exec(s))) return { type: "marketplace" };
  if ((m = /^\/plugin install ([a-z0-9][a-z0-9-]*)@praxikit$/.exec(s))) return { type: "plugin", name: m[1] };
  if ((m = /^curl -o ([A-Za-z0-9._-]+) https:\/\/raw\.githubusercontent\.com\/praxikit\/praxikit\/main\/([A-Za-z0-9._\/-]+)$/.exec(s)) && !m[2].split("/").includes("..")) return { type: "download", file: m[1], from: m[2] };
  return { type: "unknown", step: s };
}

const fail = (m) => { throw new Error(m); };
const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: "utf8", timeout: 120000, shell: process.platform === "win32" && cmd === "claude", ...opts });

/** The Claude Code steps for one plugin, run against an empty config folder. Returns lines to print. */
function claudeInstall(kit, steps, clean, cfg) {
  const out = [];
  if (!run("claude", ["--version"]).stdout) fail("the claude command is not installed here (install Claude Code, or run with --steps-only)");
  const env = { ...process.env, CLAUDE_CONFIG_DIR: cfg };
  const add = run("claude", ["plugin", "marketplace", "add", ROOT], { cwd: clean, env });
  if (add.status !== 0) fail(`marketplace add failed: ${(add.stderr || add.stdout).trim().slice(0, 300)}`);
  for (const s of steps.filter((x) => x.type === "plugin")) {
    const r = run("claude", ["plugin", "install", `${s.name}@praxikit`], { cwd: clean, env });
    if (r.status !== 0) fail(`install ${s.name} failed: ${(r.stderr || r.stdout).trim().slice(0, 300)}`);
    const list = run("claude", ["plugin", "list"], { cwd: clean, env }).stdout ?? "";
    const block = list.split(/\n(?=\s*❯)/).find((b) => b.includes(`${s.name}@praxikit`)) ?? "";
    if (!/enabled/.test(block)) fail(`${s.name} was installed but is not enabled`);
    const v = /Version:\s*(\S+)/.exec(block)?.[1];
    if (v !== kit.version) fail(`${s.name}: installed version ${v} but kit.json says ${kit.version}`);
    const src = /Read from:\s*(.+)/.exec(block)?.[1]?.trim();
    if (!src || !existsSync(src)) fail(`${s.name}: the installed plugin folder is missing (${src})`);
    out.push(`${s.name} ${v} installed, enabled`);
    // the list of what it installs ships with it, and says what actually arrived: rebuilt from the installed folder, it must equal the shipped file
    const shipped = join(src, "INSTALLED.md");
    if (!existsSync(shipped)) fail(`${s.name}: the installed plugin has no INSTALLED.md`);
    if (readFileSync(shipped, "utf8").replace(/\r\n/g, "\n") !== render(kit, src)) fail(`${s.name}: INSTALLED.md does not match the files that were installed`);
    out.push("INSTALLED.md matches what arrived");
    // every hook script the plugin names exists, and the session-start one runs clean in an empty project
    const hooksFile = join(src, "hooks", "hooks.json");
    if (existsSync(hooksFile)) {
      const hooks = JSON.parse(readFileSync(hooksFile, "utf8")).hooks ?? {};
      const scripts = new Set();
      for (const groups of Object.values(hooks)) for (const g of groups) for (const h of g.hooks ?? []) for (const a of h.args ?? []) if (String(a).includes("${CLAUDE_PLUGIN_ROOT}")) scripts.add(String(a).replace("${CLAUDE_PLUGIN_ROOT}", src));
      for (const f of scripts) if (!existsSync(f)) fail(`${s.name}: a hook names ${basename(f)}, which is not in the installed plugin`);
      out.push(`${scripts.size} hook script(s) present`);
      const start = hooks.SessionStart?.[0]?.hooks?.[0];
      if (start) {
        const a = (start.args ?? []).map((x) => String(x).replace("${CLAUDE_PLUGIN_ROOT}", src));
        const r = run(start.command, a, { cwd: clean, input: JSON.stringify({ hook_event_name: "SessionStart", source: "startup", session_id: "install-test", cwd: clean }), env: { ...env, CLAUDE_PLUGIN_ROOT: src } });
        if (r.status !== 0) fail(`${s.name}: the SessionStart hook failed in a clean project (exit ${r.status}) ${String(r.stderr).slice(0, 200)}`);
        out.push("SessionStart hook runs clean in an empty project");
      }
    }
  }
  return out;
}

/** A single-file download: the file the link names exists in this checkout, and it arrives under the name the step gives. */
function download(s, clean) {
  const from = resolve(ROOT, s.from);
  if (!from.startsWith(ROOT) || !existsSync(from) || !statSync(from).isFile()) fail(`the link points at ${s.from}, which is not a file in the repository`);
  if (statSync(from).size < 20) fail(`${s.from} is nearly empty`);
  copyFileSync(from, join(clean, s.file));
  if (readFileSync(join(clean, s.file), "utf8") !== readFileSync(from, "utf8")) fail(`${s.file} did not arrive intact`);
  return `${s.file} arrives from ${s.from}`;
}

export function testKit(dir, { stepsOnly = false } = {}) {
  const kit = JSON.parse(readFileSync(join(ROOT, "kits", dir, "kit.json"), "utf8"));
  const lines = [], work = mkdtempSync(join(tmpdir(), `praxikit-install-${dir}-`));
  try {
    for (const t of kit.installBy ?? []) {
      const steps = (t.steps ?? []).map(classify), bad = steps.find((x) => x.type === "unknown");
      if (bad) fail(`${dir} / ${t.tool}: no install test knows this step: ${bad.step}`);
      if (stepsOnly) { lines.push(`${t.tool}: ${steps.length} step(s) known`); continue; }
      const dirClean = mkdtempSync(join(work, "p-")), dirCfg = mkdtempSync(join(work, "c-"));
      const got = [];
      if (steps.some((x) => x.type === "plugin")) got.push(...claudeInstall(kit, steps, dirClean, dirCfg));
      for (const s of steps.filter((x) => x.type === "download")) got.push(download(s, dirClean));
      if (!got.length) fail(`${dir} / ${t.tool}: nothing was installed or checked`);
      lines.push(`${t.tool}: ${got.join("; ")}`);
    }
    if (!(kit.installBy ?? []).length) fail(`${dir}: no installBy to test`);
  } finally { rmSync(work, { recursive: true, force: true }); }
  return lines;
}

function main() {
  const want = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const dirs = readdirSync(join(ROOT, "kits")).filter((d) => existsSync(join(ROOT, "kits", d, "kit.json")) && (!want.length || want.includes(d)));
  if (!dirs.length) { console.error("no such kit"); process.exit(2); }
  let bad = 0;
  for (const d of dirs) {
    try { for (const l of testKit(d, { stepsOnly: process.argv.includes("--steps-only") })) console.log(`ok   ${d} · ${l}`); }
    catch (e) { bad++; console.error(`FAIL ${d} · ${e.message}`); }
  }
  console.log(bad ? `${bad} kit(s) failed to install cleanly` : `ok: ${dirs.length} kit(s) install cleanly from an empty folder and an empty config`);
  process.exit(bad ? 1 : 0);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
