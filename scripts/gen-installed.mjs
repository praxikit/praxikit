#!/usr/bin/env node
/**
 * Writes INSTALLED.md into each plugin folder: a plain list of what installing that kit puts on a machine and what it reads, writes and runs.
 * It is built only from files in the repository (kit.json's "access", the plugin's skills, agents and hooks.json), never from a date or a commit,
 * so the same files always give the same text. It ships inside the plugin, so the list sits next to what it describes after install.
 *
 *   node scripts/gen-installed.mjs            write the files
 *   node scripts/gen-installed.mjs --check    fail if a file is missing or out of date (CI)
 */
import { readFileSync, readdirSync, existsSync, writeFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (f, fb) => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return fb; } };

/** What the plugin folder holds: skill and agent names, and each hook as { event, matcher, script }. Read from the folder it is given (the repo's, or an installed copy). */
export function pluginFacts(pluginDir) {
  const skills = [], agents = [], hooks = [];
  const sk = join(pluginDir, "skills"), ag = join(pluginDir, "agents");
  if (existsSync(sk)) for (const d of readdirSync(sk, { withFileTypes: true })) if (d.isDirectory() && existsSync(join(sk, d.name, "SKILL.md"))) skills.push(d.name);
  if (existsSync(ag)) for (const f of readdirSync(ag)) if (f.endsWith(".md")) agents.push(f.slice(0, -3));
  const hj = readJson(join(pluginDir, "hooks", "hooks.json"), {});
  for (const [event, groups] of Object.entries(hj.hooks ?? {})) for (const g of groups ?? []) for (const h of g.hooks ?? []) {
    const script = (h.args ?? []).map((a) => String(a).split("/").pop()).find((a) => /\.(mjs|js|sh|py)$/.test(a)) ?? String(h.command ?? "");
    hooks.push({ event, matcher: g.matcher ?? "", script });
  }
  return { skills: skills.sort(), agents: agents.sort(), hooks };
}

/** The text of INSTALLED.md for a kit, from its kit.json and the plugin folder. */
export function render(kit, pluginDir) {
  const f = pluginFacts(pluginDir), name = kit.name, a = kit.access ?? { reads: [], writes: [], network: "Not declared." };
  const L = [];
  L.push(`# What ${name} ${kit.version} puts on your machine`, "",
    "This list is generated from the kit's manifest and files (`scripts/gen-installed.mjs` in the Praxikit repository). Do not edit it; change the kit and regenerate. It describes this version only.", "",
    "## Installing",
    `- Installing with \`/plugin install ${name}@praxikit\` copies this plugin into Claude Code's plugin folder and records it in Claude Code's own plugin list. It has no install script and does not touch your projects at install time.`,
    `- To remove it: \`/plugin uninstall ${name}@praxikit\`. Files it helped you create in your own projects stay where they are.`, "",
    "## What it adds");
  L.push(f.skills.length ? `- Skills (${f.skills.length}): ${f.skills.map((s) => `\`/${name}:${s}\``).join(", ")}` : "- Skills: none");
  L.push(f.agents.length ? `- Agents (${f.agents.length}): ${f.agents.map((s) => `\`${s}\``).join(", ")}` : "- Agents: none");
  L.push("", "## What runs by itself");
  if (f.hooks.length) { L.push(`${f.hooks.length} hook${f.hooks.length === 1 ? "" : "s"}, which run during a Claude Code session and not at install time:`); for (const h of f.hooks) L.push(`- \`${h.event}\`${h.matcher ? ` on \`${h.matcher}\`` : ""} runs \`${h.script}\``); }
  else L.push("Nothing: it has no hooks.");
  L.push("", "## What it reads", ...a.reads.map((x) => `- ${x}`), "", "## What it writes", ...a.writes.map((x) => `- ${x}`), "", "## Network", a.network, "",
    "The skills, agents and hooks above are read from the plugin's files. What it reads, writes and does on the network is written by the kit's author and is not checked by a tool, so read the source before you rely on it. This is not a security audit.", "");
  return L.join("\n");
}

/** [{ name, kit, dir, file }] for every kit that ships a plugin. */
export function pluginKits(root = ROOT) {
  return readdirSync(join(root, "kits")).flatMap((d) => {
    const kit = readJson(join(root, "kits", d, "kit.json"), null), dir = join(root, "kits", d, "plugin");
    return kit && existsSync(join(dir, ".claude-plugin", "plugin.json")) ? [{ name: d, kit, dir, file: join(dir, "INSTALLED.md") }] : [];
  });
}

function main() {
  const check = process.argv.includes("--check"); let bad = 0;
  for (const k of pluginKits()) {
    const want = render(k.kit, k.dir), have = existsSync(k.file) ? readFileSync(k.file, "utf8").replace(/\r\n/g, "\n") : null;
    if (check) { if (have !== want) { bad++; console.error(`FAIL ${k.name}: INSTALLED.md is ${have === null ? "missing" : "out of date"}; run: node scripts/gen-installed.mjs`); } else console.log(`ok   ${k.name}: INSTALLED.md is current`); }
    else { writeFileSync(k.file, want); console.log(`wrote ${k.file}`); }
  }
  process.exit(bad ? 1 : 0);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
