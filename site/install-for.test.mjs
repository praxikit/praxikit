#!/usr/bin/env node
// Tests installFor, the reviewed copy-this block per agent: what is accepted, what is refused, that a listing refresh drops it (it was read at
// an older commit), that the CLI sets and clears it, and that the pages show it as "not run by Praxikit". Run from the repo root: node site/install-for.test.mjs
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { installForProblems } from "./install-for.mjs";
import { validateListing } from "./listings.mjs";
import { setInstallFor, refreshListing } from "../scripts/listings.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const failures = [], must = (c, m) => { if (!c) failures.push(m); };
const SHA = "a".repeat(40), OTHER = "b".repeat(40);
const URL_ = "https://github.com/acme/tool-mcp";
const block = (o = {}) => ({ format: "json", where: ".cursor/mcp.json", body: '{ "mcpServers": { "tool": { "command": "npx", "args": ["-y", "tool-mcp"] } } }', source: `${URL_}/blob/${SHA}/README.md`, status: "unverified", ...o });
const entry = (o = {}) => ({ name: "Tool MCP", url: URL_, author: "acme", why: "Does a thing.", kind: "mcp", source: "community", added: "2026-12-16", commit: SHA, checks: "no-flags-found", ...o });
const ctx = { url: URL_, commit: SHA };

// ---- accepted
must(installForProblems(undefined).length === 0, "absent is fine");
must(installForProblems({ cursor: block() }, ctx).length === 0, "a block from the listed repository at the reviewed commit");
must(installForProblems({ "claude-code": block({ format: "text", where: "~/.claude.json" }), codex: block({ format: "toml", where: "~/.codex/config.toml" }) }, ctx).length === 0, "several agents");
must(installForProblems({ cursor: block({ source: undefined }) }).length === 0, "our own kits may omit the source");

// ---- refused, each with a reason
const bad = (v, c, why) => must(installForProblems(v, c).length > 0, `refused: ${why}`);
bad([], ctx, "a list"); bad({}, ctx, "no agent"); bad({ vim: block() }, ctx, "an unknown agent"); bad({ cursor: "x" }, ctx, "a string block");
bad({ cursor: block({ format: "shell" }) }, ctx, "a shell block"); bad({ cursor: block({ status: "tested" }) }, ctx, "claiming it was tested");
bad({ cursor: block({ status: undefined }) }, ctx, "no status"); bad({ cursor: block({ where: "../../etc/passwd x" }) }, ctx, "a path with spaces");
bad({ cursor: block({ where: "a".repeat(101) }) }, ctx, "a long path"); bad({ cursor: block({ body: "" }) }, ctx, "an empty body");
bad({ cursor: block({ body: "x".repeat(1501) }) }, ctx, "a long body"); bad({ cursor: block({ body: Array(41).fill("a").join("\n") }) }, ctx, "too many lines");
bad({ cursor: block({ body: "a\u0000b" }) }, ctx, "a control character"); bad({ cursor: block({ extra: 1 }) }, ctx, "an unknown field");
bad({ cursor: block({ source: undefined }) }, ctx, "a listing with no source");
bad({ cursor: block({ source: `https://github.com/other/repo/blob/${SHA}/README.md` }) }, ctx, "a source in another repository");
bad({ cursor: block({ source: `${URL_}/blob/${OTHER}/README.md` }) }, ctx, "a source at another commit");
bad({ cursor: block({ source: `${URL_}/blob/main/README.md` }) }, ctx, "a source on a branch, not a commit");
bad({ cursor: block({ source: `https://evil.example/acme/tool-mcp/blob/${SHA}/README.md` }) }, ctx, "a source on another host");
bad({ cursor: block({ source: `${URL_}/blob/${SHA}/../x` }) }, ctx, "a source with ..");

// ---- on a listing
must(validateListing(entry({ installFor: { cursor: block() } })).length === 0, "a listing may carry installFor");
must(validateListing(entry({ installFor: { cursor: block({ source: `${URL_}/blob/${OTHER}/README.md` }) } })).length > 0, "a listing's block must be at its commit");
must(validateListing(entry({ installFor: { cursor: block({ format: "shell" }) } })).length > 0, "a listing refuses a shell block");

// ---- setting and clearing, and what a refresh does to it
const list = [entry(), entry({ name: "Other", url: "https://github.com/acme/other" })];
const set = setInstallFor(list, URL_, { cursor: block() });
must(set.after.installFor.cursor.where === ".cursor/mcp.json" && set.list[1].installFor === undefined, "set puts blocks on one listing only");
let threw = false; try { setInstallFor(list, URL_, { cursor: block({ source: `${URL_}/blob/${OTHER}/README.md` }) }); } catch { threw = true; } must(threw, "set refuses a block from another commit");
threw = false; try { setInstallFor(list, "https://github.com/no/such", { cursor: block() }); } catch { threw = true; } must(threw, "set refuses an unlisted repository");
must(setInstallFor(set.list, URL_, null).after.installFor === undefined, "clear removes the blocks");
const refreshed = refreshListing(set.list, { ...set.after, commit: OTHER, checks: "no-flags-found", read: "2026-12-17", reader: "person" });
must(refreshed[0].commit === OTHER && refreshed[0].installFor === undefined, "a refresh to a new commit drops the blocks: they were read at the old one");

// ---- the command line
const tmp = mkdtempSync(join(tmpdir(), "ifor-"));
const lf = join(tmp, "listings.json"), jf = join(tmp, "blocks.json");
writeFileSync(lf, JSON.stringify(list)); writeFileSync(jf, JSON.stringify({ cursor: block() }));
const cli = (...a) => spawnSync("node", [join(here, "..", "scripts", "listings.mjs"), "install-for", "--url", URL_, "--file", lf, ...a], { encoding: "utf8" });
must(cli("--json", jf).status === 0 && JSON.parse(readFileSync(lf, "utf8"))[0].installFor.cursor, "the command sets the blocks");
must(cli("--clear").status === 0 && JSON.parse(readFileSync(lf, "utf8"))[0].installFor === undefined, "the command clears them");
writeFileSync(jf, JSON.stringify({ cursor: block({ status: "tested" }) }));
must(cli("--json", jf).status === 4, "the command refuses a bad block and changes nothing");
must(cli().status === 2, "the command needs --json or --clear");

// ---- the pages
const root = join(tmp, "root"), out = join(tmp, "out");
const put = (rel, text) => { const p = join(root, rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text); };
put("site/config.json", JSON.stringify({ site: "https://x.example/" }));
put("site/listings.json", JSON.stringify([entry({ installFor: { cursor: block({ body: '{ "k": "<YOUR_KEY>" }' }) } })]));
put("kits/own/kit.json", JSON.stringify({ name: "own", kind: "plugin", collections: ["Planning"], tags: ["t-x"], version: "1.0.0", promise: "p", install: ["/plugin install own"], limits: ["l"], installFor: { codex: { format: "toml", where: "~/.codex/config.toml", body: "[mcp_servers.own]\ncommand = \"own\"", status: "unverified" } } }));
put("kits/own/CHANGELOG.md", "# Changelog\n\n## 1.0.0 — 2026-12-01\n- first\n");
const b = spawnSync("node", [join(here, "build.mjs"), "--root", root, "--out", out], { encoding: "utf8", env: { ...process.env, PRAXIKIT_TODAY: "2026-12-16" } });
must(b.status === 0, "the build accepts installFor: " + String(b.stderr).slice(0, 200));
if (b.status === 0) {
  const l = readFileSync(join(out, "l", "acme-tool-mcp", "index.html"), "utf8");
  must(l.includes("Reviewed config to copy") && l.includes("&lt;YOUR_KEY&gt;") && !l.includes("<YOUR_KEY>"), "the listing page shows the block, escaped");
  must(/Copied from <a [^>]*\/blob\/a{40}\/README\.md"[^>]*>the README at commit <code>aaaaaaa<\/code>/.test(l) && l.includes("Praxikit did not run it") && l.includes("not tested"), "and says where it came from and that it was not run or tested");
  const k = readFileSync(join(out, "k", "own", "index.html"), "utf8");
  must(k.includes("Reviewed config to copy") && k.includes("mcp_servers.own") && k.includes("Written by the kit author"), "an own kit shows its block too, without a source claim");
}

if (failures.length) { console.error("FAIL\n- " + failures.join("\n- ")); process.exit(1); }
console.log("ok: installFor is accepted only as a reviewed, untested block from the listed repository at the reviewed commit, a refresh drops it, and the pages say it was not run by Praxikit");
