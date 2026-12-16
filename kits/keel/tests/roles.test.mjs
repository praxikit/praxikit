#!/usr/bin/env node
// Tests Keel 0.8.0: the three model roles (checked, turned into settings, written without losing other keys), /keel:init's script,
// the cost suggestions (each rule, once per session, switchable) and the footer that shows them. Run from the repo root: node kits/keel/tests/roles.test.mjs
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { checkRoles, rolesToConfig, priceOf, PRESETS } from "../plugin/scripts/lib/roles.mjs";
import { merged } from "../plugin/scripts/init.mjs";
import { suggest, shares } from "../plugin/scripts/lib/suggest.mjs";
import { route, DEFAULT_LADDER } from "../plugin/scripts/route.mjs";

const plugin = join(dirname(fileURLToPath(import.meta.url)), "..", "plugin");
const tmp = mkdtempSync(join(tmpdir(), "keel-roles-"));
const failures = [], must = (c, m) => { if (!c) failures.push(m); };
const run = (script, args, input, env = {}) => spawnSync("node", [join(plugin, "scripts", script), ...args], { input, encoding: "utf8", env: { ...process.env, ...env } });

// ---- roles: every preset is valid, and means what it says
for (const [name, p] of Object.entries(PRESETS)) must(checkRoles(p).ok, `preset ${name} is valid`);
const bal = rolesToConfig(PRESETS.balanced);
must(bal.ladder.think === "opus" && bal.ladder.sonnet === "sonnet" && bal.ladder.haiku === "haiku" && bal.ladder.top === "fable", "balanced ladder");
must(bal.tiers.critic === "opus" && bal.tiers.builder === "sonnet" && bal.tiers.reviewer === "sonnet" && bal.tiers.scout === "haiku", "balanced tiers");
must(JSON.stringify(bal.models) === JSON.stringify(["haiku", "sonnet", "opus", "fable"]), "balanced allows all four, cheapest first");
must(!rolesToConfig(PRESETS.frugal).models.includes("fable") && rolesToConfig(PRESETS.frugal).ladder.top === "opus", "frugal never reaches fable");
const q = rolesToConfig(PRESETS.quality);
must(q.ladder.think === "fable" && q.ladder.sonnet === "opus" && q.tiers.builder === "opus", "quality: fable leads, opus builds");

// ---- roles: nonsense is refused with a reason
must(!checkRoles({ lead: "sonnet", worker: "sonnet", scout: "haiku", top: "fable" }).ok, "sonnet is not a lead");
must(!checkRoles({ lead: "opus", worker: "opus", scout: "haiku", top: "sonnet" }).ok, "top may not be below the lead");
must(checkRoles({ lead: "opus", worker: "fable", scout: "haiku", top: "fable" }).problems.length > 0, "fable is not a worker");
must(!checkRoles({}).ok && !checkRoles(null).ok, "empty roles refused");
let threw = false; try { rolesToConfig({ lead: "opus", worker: "haiku", scout: "haiku", top: "fable" }); } catch { threw = true; } must(threw, "an inconsistent set throws, never half-applies");

// ---- the settings the roles write are the ones the router reads
for (const [name, p] of Object.entries(PRESETS)) {
  const c = rolesToConfig(p);
  must(route({ kind: "design", verifiable: false, ambiguity: 2, files: 1 }, { ladder: c.ladder, models: c.models }).model === p.lead, `${name}: design goes to the lead`);
  must(route({ kind: "implement", verifiable: true, ambiguity: 0, files: 3, lines: 100 }, { ladder: c.ladder, models: c.models }).model === p.worker, `${name}: a checked build goes to the worker`);
  must(route({ kind: "find", files: 1 }, { ladder: c.ladder, models: c.models }).model === p.scout, `${name}: a lookup goes to the scout`);
  must(route({ kind: "implement", verifiable: true, ambiguity: 0, files: 3, lines: 100, failures: 2 }, { ladder: c.ladder, models: c.models }).model === p.top, `${name}: two failed checks climb to top`);
}
must(route({ kind: "implement", verifiable: true, ambiguity: 0, files: 3, lines: 100 }).model === DEFAULT_LADDER.sonnet, "no init: the plugin ladder still works");

// ---- init writes only what it owns
const kept = { budget: { prompt: 1 }, defaults: { marks: "emoji" }, prices: { x: 1 }, limits: { contextWarn: 90000 }, tiers: { scout: "sonnet" } };
const m = merged(kept, PRESETS.balanced);
must(m.budget.prompt === 1 && m.defaults.marks === "emoji" && m.prices.x === 1 && m.limits.contextWarn === 90000, "init keeps budget, defaults, prices and limits");
must(m.tiers.scout === "haiku" && m.roles.lead === "opus", "init replaces the keys it owns");
const proj = join(tmp, "proj"); mkdirSync(proj);
let r = run("init.mjs", ["--dir", proj, "--preset", "balanced"], "");
must(r.status === 0 && /lead\s+opus/.test(r.stdout) && /not written yet/.test(r.stdout) && !existsSync(join(proj, ".keel", "config.json")), "init without --write shows and writes nothing");
must(/\$\d+(\.\d+)? in/.test(r.stdout), "init shows list prices");
r = run("init.mjs", ["--dir", proj, "--lead", "opus", "--worker", "sonnet", "--scout", "haiku", "--write"], "");
const written = JSON.parse(readFileSync(join(proj, ".keel", "config.json"), "utf8"));
must(r.status === 0 && written.roles.worker === "sonnet" && written.ladder.think === "opus", "init --write writes the file");
r = run("init.mjs", ["--dir", proj, "--lead", "sonnet", "--write"], "");
must(r.status === 2 && /not saved/.test(r.stderr), "init refuses a bad role and says why");
must(JSON.parse(readFileSync(join(proj, ".keel", "config.json"), "utf8")).roles.lead === "opus", "a refused init leaves the file alone");
must(run("init.mjs", ["--preset", "nope"], "").status === 2, "unknown preset refused");
must(/balanced/.test(run("init.mjs", ["--list"], "").stdout), "init --list shows presets");
must(priceOf(JSON.parse(readFileSync(join(plugin, "prices.json"), "utf8")), "opus")?.input > 0, "prices resolve for a model name");

// ---- suggestions
const S = (o) => ({ cost: o });
const rich = { cfg: { roles: {} }, routed: 3, said: [] };
must(suggest({ cfg: {}, session: {}, said: [] })?.id === "init", "not set up: points to /keel:init");
must(suggest({ cfg: { roles: {} }, session: { "claude-opus-5-5": S(0.5) }, routed: 0 }) === null, "a small session gets no tip");
must(suggest({ ...rich, session: { "claude-opus-5-5": S(4), "claude-sonnet-5-5": S(0.5) } })?.id === "lead-share", "mostly opus: suggests sonnet for builds");
must(suggest({ ...rich, session: { "claude-fable-5-2": S(2), "claude-sonnet-5-5": S(1) } })?.id === "top-share", "a third on fable: says so");
must(suggest({ ...rich, routed: 0, session: { "claude-sonnet-5-5": S(2.5) } })?.id === "unrouted", "real spend and no routing: suggests /keel:route");
must(suggest({ ...rich, session: { "claude-sonnet-5-5": S(2.5) } }) === null, "routing in use and cheap models: silent");
must(suggest({ ...rich, said: ["lead-share"], session: { "claude-opus-5-5": S(4) } }) === null, "each tip once per session");
must(suggest({ cfg: { roles: {}, defaults: { suggest: false } }, session: { "claude-opus-5-5": S(9) } }) === null, "defaults.suggest=false silences it");
must(shares({ "claude-opus-5-5": S(3), "claude-sonnet-5-5": S(1) }).by.opus === 0.75 && shares({}).total === 0, "shares add up and survive nothing");

// ---- the footer shows a tip once, and never to the model
const tdir = join(tmp, "foot"); mkdirSync(tdir);
const tr = join(tdir, "s.jsonl");
writeFileSync(tr, [{ type: "user", timestamp: "2026-12-16T10:00:00Z", message: { role: "user", content: "hi" } },
  { type: "assistant", timestamp: "2026-12-16T10:00:05Z", message: { id: "m1", model: "claude-opus-5-5", usage: { input_tokens: 1000000, output_tokens: 100000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } }].map((x) => JSON.stringify(x)).join("\n") + "\n");
const payload = JSON.stringify({ transcript_path: tr, cwd: proj, session_id: "tips-test-1" });
const f1 = JSON.parse(run("footer.mjs", [], payload, { TMPDIR: tmp, TEMP: tmp }).stdout || "{}");
must(/^Keel · /.test(f1.systemMessage ?? "") && /tip: .*opus/.test(f1.systemMessage ?? ""), "footer carries a tip when a rule applies");
const f2 = JSON.parse(run("footer.mjs", [], payload, { TMPDIR: tmp, TEMP: tmp }).stdout || "{}");
const tipOf = (x) => (/tip: (.*)/.exec(x ?? "") ?? [])[1];
must(tipOf(f1.systemMessage) && tipOf(f2.systemMessage) !== tipOf(f1.systemMessage), "the same tip does not repeat in the session; the next rule gets its turn");
mkdirSync(join(tdir, ".keel"), { recursive: true }); writeFileSync(join(tdir, ".keel", "config.json"), JSON.stringify({ defaults: { suggest: false } }));
const f3 = JSON.parse(run("footer.mjs", [], JSON.stringify({ transcript_path: tr, cwd: tdir, session_id: "tips-test-2" }), { TMPDIR: tmp, TEMP: tmp }).stdout || "{}");
must(/^Keel · /.test(f3.systemMessage ?? "") && !/tip:/.test(f3.systemMessage ?? ""), "suggest=false: the footer is the plain line");

// ---- the sub-agent guard, the cases a real session can't show
const guard = (input) => run("require-model.mjs", [], JSON.stringify(input)).status;
must(guard({ tool_name: "Agent", tool_input: { prompt: "x", subagent_type: "general-purpose" } }) === 2, "guard: no model is refused");
must(guard({ tool_name: "Agent", tool_input: { prompt: "x", model: "sonnet" } }) === 0, "guard: a named model passes");
must(guard({ tool_name: "Agent", tool_input: { prompt: "x", subagent_type: "keel:builder" } }) === 0, "guard: a Keel agent passes");
must(guard({ tool_name: "Agent", tool_input: { prompt: "x", subagent_type: "fork" } }) === 0, "guard: fork passes");

if (failures.length) { console.error("FAIL\n- " + failures.join("\n- ")); process.exit(1); }
console.log("ok: roles are checked and become the router's ladder and the agents' tiers, init writes only what it owns, cost tips are rule-based, once per session and switchable, and the sub-agent guard holds");
