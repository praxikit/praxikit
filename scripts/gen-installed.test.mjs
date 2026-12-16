#!/usr/bin/env node
// Tests INSTALLED.md: what it lists comes from the plugin's files (skills, agents, hooks), the same files give the same text, it holds no date or commit,
// it does not claim that what the author wrote was checked, and every plugin kit in the repository has a current file. Run from the repo root: node scripts/gen-installed.test.mjs
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { render, pluginFacts, pluginKits } from "./gen-installed.mjs";

const failures = [], must = (c, m) => { if (!c) failures.push(m); };
const tmp = mkdtempSync(join(tmpdir(), "inst-"));
const put = (rel, text) => { const p = join(tmp, rel); mkdirSync(join(p, ".."), { recursive: true }); writeFileSync(p, text); };
put("skills/zeta/SKILL.md", "---\nname: zeta\n---\n"); put("skills/alpha/SKILL.md", "---\nname: alpha\n---\n"); put("skills/notaskill/README.md", "x");
put("agents/scout.md", "---\nname: scout\n---\n"); put("agents/notes.txt", "x");
put("hooks/hooks.json", JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: "command", command: "node", args: ["${CLAUDE_PLUGIN_ROOT}/scripts/start.mjs"] }] }], PostToolUse: [{ matcher: "Edit|Write", hooks: [{ type: "command", command: "node", args: ["${CLAUDE_PLUGIN_ROOT}/scripts/drift.mjs"] }] }] } }));
const kit = { name: "demo", version: "1.2.3", access: { reads: ["your notes"], writes: ["nothing"], network: "None." } };

const f = pluginFacts(tmp);
must(JSON.stringify(f.skills) === '["alpha","zeta"]' && JSON.stringify(f.agents) === '["scout"]' && f.hooks.length === 2, "skills (only folders with a SKILL.md), agents (only .md) and hooks are read from the files, sorted");
const t = render(kit, tmp);
must(t === render(kit, tmp), "the same files give the same text");
must(t.startsWith("# What demo 1.2.3 puts on your machine") && t.includes("`/demo:alpha`, `/demo:zeta`") && t.includes("`scout`"), "names, version and the skills' commands");
must(t.includes("`SessionStart` runs `start.mjs`") && t.includes("`PostToolUse` on `Edit|Write` runs `drift.mjs`") && t.includes("not at install time"), "each hook, with its matcher, and when it runs");
must(t.includes("- your notes") && t.includes("- nothing") && t.includes("None."), "reads, writes and network are the author's declared lines");
must(/not checked by a tool/.test(t) && !/checked against the files/.test(t), "it does not claim the declared lines were verified");
must(!/\d{4}-\d{2}-\d{2}/.test(t) && !/[0-9a-f]{40}/.test(t), "no date and no commit, so it only changes when the kit does");
must(render({ ...kit, access: undefined }, tmp).includes("Not declared."), "a kit with no access section says so");
const none = mkdtempSync(join(tmpdir(), "inst-none-"));
must(render(kit, none).includes("Nothing: it has no hooks.") && render(kit, none).includes("- Skills: none"), "an empty plugin says it has nothing");

// every plugin kit in the repository ships a current file
const kits = pluginKits();
must(kits.length >= 2, "the repository has plugin kits");
for (const k of kits) must(readFileSync(k.file, "utf8").replace(/\r\n/g, "\n") === render(k.kit, k.dir), `${k.name}: INSTALLED.md is current (run node scripts/gen-installed.mjs)`);

if (failures.length) { console.error("FAIL\n- " + failures.join("\n- ")); process.exit(1); }
console.log("ok: INSTALLED.md lists what the plugin's files hold, is the same text for the same files, claims nothing it does not check, and every plugin kit ships a current one");
