#!/usr/bin/env node
/**
 * /keel:init: choose the lead, worker and scout models for this project and write them to .keel/config.json.
 *
 *   node init.mjs --list                                  the presets and the choices, with list prices
 *   node init.mjs --preset balanced|quality|frugal        show what it would write (nothing is written without --write)
 *   node init.mjs --lead opus --worker sonnet --scout haiku [--top fable]
 *   node init.mjs ... --write                             write .keel/config.json, keeping every key it does not own
 *
 * It owns: roles, models, ladder and tiers. Everything else in an existing file (budget, defaults, prices, limits) is kept as it was.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { PRESETS, CHOICES, rolesToConfig, checkRoles, priceOf } from "./lib/roles.mjs";

const readJson = (f, fb) => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return fb; } };

/** The new config text for a project: the existing file with the four owned keys replaced. */
export function merged(existing, roles) {
  const c = rolesToConfig(roles);
  return { ...(existing ?? {}), roles: c.roles, models: c.models, ladder: c.ladder, tiers: c.tiers };
}

/** A plain table of what each role gets and what it costs, for the person to read before anything is written. */
export function describe(roles, prices) {
  const money = (m) => { const p = priceOf(prices, m); return p ? `$${p.input} in / $${p.output} out per million tokens` : "no price on file"; };
  const rows = [["lead", "plans, critiques, decides"], ["worker", "builds and reviews from a brief"], ["scout", "finds and measures, read-only"], ["top", "only after the lead tier failed twice"]];
  return rows.map(([k, what]) => `${k.padEnd(7)} ${roles[k].padEnd(7)} ${what.padEnd(40)} ${money(roles[k])}`).join("\n");
}

function main() {
  const arg = (n) => { const i = process.argv.indexOf(n); return i > -1 ? process.argv[i + 1] : undefined; };
  const dir = arg("--dir") ?? process.cwd(), pluginRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
  const prices = readJson(join(pluginRoot, "prices.json"), { models: {} });
  if (process.argv.includes("--list")) {
    for (const [name, p] of Object.entries(PRESETS)) console.log(`${name}: lead ${p.lead}, worker ${p.worker}, scout ${p.scout}, top ${p.top}\n  ${p.about}`);
    console.log("\nChoices: " + Object.entries(CHOICES).map(([k, v]) => `${k} ${v.join(" | ")}`).join("; "));
    return;
  }
  const preset = arg("--preset");
  if (preset && !PRESETS[preset]) { console.error(`unknown preset ${preset}; try ${Object.keys(PRESETS).join(", ")}`); process.exit(2); }
  const base = preset ? PRESETS[preset] : {};
  const roles = { lead: arg("--lead") ?? base.lead, worker: arg("--worker") ?? base.worker, scout: arg("--scout") ?? base.scout, top: arg("--top") ?? base.top ?? "fable" };
  const chk = checkRoles(roles);
  if (!chk.ok) { console.error("not saved:\n- " + chk.problems.join("\n- ")); process.exit(2); }
  const file = join(dir, ".keel", "config.json"), next = merged(readJson(file, {}), roles);
  console.log(describe(roles, prices));
  if (process.argv.includes("--write")) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(next, null, 2) + "\n");
    console.log(`\nwritten: ${file}`);
  } else console.log("\nnot written yet (add --write)");
  console.log(`\nThis session's own model is your /model choice: Keel cannot change it. For the lead role use /model ${roles.lead}; for build phases /model ${roles.worker} is enough.`);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
