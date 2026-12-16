#!/usr/bin/env node
// Tests the README config blocks on a review card: which blocks are offered (one agent clearly named, MCP-looking, small, no secret), what the card says,
// that the card's data is re-checked when read back and again when a maintainer picks blocks, and the /configs command. No network.
// Run from the repo root: node scripts/readme-config.test.mjs
import { extractConfigs, installForFrom, agentOf, looksLikeMcp } from "./readme-config.mjs";
import { buildCard, readMarker, parseCommand, markerOf, configsOf } from "./candidates.mjs";

const failures = [], must = (c, m) => { if (!c) failures.push(m); };
const FENCE = "```";
const doc = (...parts) => parts.join("\n");
const j = (body, lang = "json") => `${FENCE}${lang}\n${body}\n${FENCE}`;
const MCP = '{ "mcpServers": { "tool": { "command": "npx", "args": ["-y", "tool-mcp"] } } }';

// ---- which agent a block is for
must(agentOf("### Cursor\nAdd this") === "cursor" && agentOf("Codex config") === "codex" && agentOf("Gemini CLI settings") === "gemini-cli", "named agents");
must(agentOf("Run `claude mcp add` to ...") === "claude-code" && agentOf("Claude Code: .mcp.json") === "claude-code", "Claude Code by name or by claude mcp");
must(agentOf("### Claude Desktop") === null, "Claude Desktop is not Claude Code");
must(agentOf("Works with Cursor and Codex") === null && agentOf("Install") === null && agentOf("") === null, "none or several: no guess");

// ---- which blocks look like MCP configs
must(looksLikeMcp(MCP, "json") && !looksLikeMcp('{ "name": "x", "version": "1" }', "json"), "json: an mcpServers entry, not just any json");
must(looksLikeMcp('[mcp_servers.t]\ncommand = "npx"', "toml") && !looksLikeMcp("[tool]\nx = 1", "toml"), "toml");
must(looksLikeMcp("mcpServers:\n  t:\n    command: npx", "yaml"), "yaml");

// ---- extraction
let r = extractConfigs(doc("# T", "### Cursor", "Add this to your config:", j(MCP), "### Claude Desktop", j(MCP), "### Codex", j('[mcp_servers.t]\ncommand = "npx"', "toml")));
must(r.blocks.length === 2 && r.blocks[0].agent === "cursor" && r.blocks[0].where === ".cursor/mcp.json" && r.blocks[1].agent === "codex" && r.blocks[1].where === "~/.codex/config.toml", "cursor and codex offered with their files");
must(r.skipped === 1, "the Claude Desktop block is counted as left out");
r = extractConfigs(doc("### Cursor", j(MCP), "### Cursor again", j(MCP.replace("tool", "other"))));
must(r.blocks.length === 1 && r.skipped === 1, "one block per agent: the first");
r = extractConfigs(doc("### Cursor", j(MCP.replace("npx", "npx-with-a-token ghp_" + "a".repeat(30)))));
must(r.blocks.length === 0 && r.skipped === 1, "a secret-like string: left out");
r = extractConfigs(doc("### Cursor", j('{ "mcpServers": { "t": { "command": "' + "x".repeat(1600) + '" } } }')));
must(r.blocks.length === 0, "too long: left out");
r = extractConfigs(doc("### Cursor", j('{ "mcpServers": {\n' + Array(45).fill('"a": 1,').join("\n") + '\n"t": { "command": "x" } } }')));
must(r.blocks.length === 0, "too many lines: left out");
r = extractConfigs(doc("### Codex", j(MCP, "json")));
must(r.blocks.length === 0, "a json block for Codex does not fit its toml file: left out");
r = extractConfigs(doc("### Cursor", j("npm install tool-mcp", "bash"), j('{ "name": "x" }')));
must(r.blocks.length === 0 && r.skipped === 0, "shell and unrelated json are ignored, not counted");
r = extractConfigs(doc("### Cursor", "~~~json", MCP, "~~~"));
must(r.blocks.length === 1, "tilde fences work");
must(extractConfigs("").blocks.length === 0 && extractConfigs(null).blocks.length === 0, "an empty README is fine");

// ---- the card
const repo = { name: "tool-mcp", full_name: "acme/tool-mcp", owner: { login: "acme" }, html_url: "https://github.com/acme/tool-mcp", description: "Does a thing", stargazers_count: 500, license: { spdx_id: "MIT" }, pushed_at: new Date().toISOString(), topics: ["mcp"] };
const SHA = "a".repeat(40);
const scan = { sha: SHA, label: "no-flags-found", found: { files: 3, checks: [{ id: "autorun", status: "pass", note: "" }] } };
const readme = { ...extractConfigs(doc("### Cursor", j(MCP))), path: "README.md" };
const card = buildCard({ repo, kind: "mcp", scan, readme });
must(card.body.includes("Config blocks in the README") && card.body.includes("1. Cursor, goes in `.cursor/mcp.json`") && card.body.includes("<details>") && card.body.includes("not run, not tested"), "the card shows the block, collapsed, and says it was not run");
must(card.body.includes("/configs 1,2"), "the card says how to add them");
must(!buildCard({ repo, kind: "skill", scan, readme }).body.includes("Config blocks"), "only MCP cards get blocks");
must(buildCard({ repo, kind: "mcp", scan, readme: { blocks: [], skipped: 2, path: "README.md" } }).body.includes("2 MCP config blocks, none offered"), "blocks left out are counted");
must(buildCard({ repo, kind: "mcp", scan, readme: { blocks: [], skipped: 0, path: "README.md" } }).body.includes("No MCP config block found"), "no blocks says so");
must(!buildCard({ repo, kind: "mcp", scan: { refusal: { text: "x" } }, readme }).body.includes("/configs"), "no scan commit, no blocks: nothing can be pinned");
must(configsOf(repo.html_url, { sha: "abc123" }, readme).length === 0, "a short commit cannot pin a block");

// ---- reading the card back
const back = readMarker(card.body);
must(back.configs.length === 1 && back.configs[0].agent === "cursor" && back.configs[0].commit === SHA && back.configs[0].path === "README.md", "the blocks survive the round trip");
const tampered = (f) => { const m = JSON.parse(/<!-- praxikit-candidate (\{.*?\}) -->/.exec(card.body)[1]); f(m.configs[0]); return readMarker(`<!-- praxikit-candidate ${JSON.stringify(m)} -->`); };
must(tampered((c) => { c.agent = "vim"; }).configs.length === 0, "a made-up agent: no blocks trusted");
must(tampered((c) => { c.path = "../x"; }).configs.length === 0, "a path with ..: no blocks trusted");
must(tampered((c) => { c.format = "shell"; }).configs.length === 0, "a shell block: no blocks trusted");
must(tampered((c) => { c.commit = "main"; }).configs.length === 0, "a branch instead of a commit: no blocks trusted");
must(tampered((c) => { c.body = ""; }).configs.length === 0, "an empty body: no blocks trusted");
must(readMarker(markerOf({ url: repo.html_url, name: "n", kind: "mcp", why: "w", tags: [], sha: "" })).configs.length === 0, "a card without blocks has none");

// ---- the command
must(JSON.stringify(parseCommand("/configs 1,2").picks) === "[1,2]" && JSON.stringify(parseCommand("/configs 3").picks) === "[3]" && JSON.stringify(parseCommand("/CONFIGS 1 1").picks) === "[1]", "/configs takes numbers");
for (const bad of ["/configs", "/configs all", "/configs 0", "/configs 5", "/configs 1,x", "/configs 1.5"]) must(parseCommand(bad).error, `/configs refuses: ${bad}`);
must(JSON.stringify(parseCommand("/approve")) === JSON.stringify({ action: "approve", kind: null, tags: null, why: null }), "/approve is unchanged");

// ---- picking blocks
const picked = installForFrom(repo.html_url, back.configs, [1]);
must(picked?.cursor?.status === "unverified" && picked.cursor.source === `${repo.html_url}/blob/${SHA}/README.md`, "a picked block becomes an unverified install block with its source");
must(installForFrom(repo.html_url, back.configs, [2]) === null && installForFrom(repo.html_url, back.configs, []) === null && installForFrom(repo.html_url, [], [1]) === null, "a number with no block picks nothing");

if (failures.length) { console.error("FAIL\n- " + failures.join("\n- ")); process.exit(1); }
console.log("ok: README config blocks are offered only for one clearly named agent, small and clean; the card keeps them collapsed and untested; they are re-checked when read back and when picked; /configs adds only what was picked");
