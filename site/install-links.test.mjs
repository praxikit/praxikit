#!/usr/bin/env node
// Tests the short install pages (/i/<name>/): every kit and listing has one, it holds the install steps and the not-endorsed line for other people's kits,
// points at the full page as its canonical address, stays out of search results and the sitemap, is linked from the full page, and a name clash fails the build.
// Run from the repo root: node site/install-links.test.mjs
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const failures = [], must = (c, m) => { if (!c) failures.push(m); };
const tmp = mkdtempSync(join(tmpdir(), "ilinks-"));
let n = 0;
const build = (files) => {
  const root = join(tmp, "r" + n++), out = join(root, "out");
  for (const [rel, text] of Object.entries({ "site/config.json": JSON.stringify({ site: "https://x.example/" }), ...files })) { const p = join(root, rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text); }
  const r = spawnSync("node", [join(here, "build.mjs"), "--root", root, "--out", out], { encoding: "utf8", env: { ...process.env, PRAXIKIT_TODAY: "2026-12-16" } });
  return { ...r, out, read: (rel) => readFileSync(join(out, rel), "utf8") };
};
const kit = (name) => ({ [`kits/${name}/kit.json`]: JSON.stringify({ name, kind: "plugin", collections: ["Planning"], tags: ["t-x"], version: "1.0.0", promise: "Does the thing.", install: [`/plugin install ${name}@praxikit`], limits: ["l"] }), [`kits/${name}/CHANGELOG.md`]: "# Changelog\n\n## 1.0.0 — 2026-12-01\n- first\n" });
const SHA = "c".repeat(40);
const listing = (url, name = "Tool MCP") => ({ name, url, author: "acme", why: "Does a thing.", kind: "mcp", source: "community", added: "2026-12-16", commit: SHA, checks: "no-flags-found" });

// ---- a kit and a listing
const b = build({ ...kit("alpha"), "site/listings.json": JSON.stringify([listing("https://github.com/acme/tool-mcp")]) });
must(b.status === 0, "builds: " + String(b.stderr).slice(0, 200));
if (b.status === 0) {
  const k = b.read("i/alpha/index.html");
  must(k.includes("<h1>Install alpha</h1>") && k.includes("/plugin install alpha@praxikit") && k.includes("Or ask your agent"), "a kit's install page holds its steps and the agent prompt");
  must(k.includes('<link rel="canonical" href="https://x.example/k/alpha/">') && k.includes('name="robots" content="noindex, follow"'), "its canonical address is the full kit page, and it is not indexed");
  must(k.includes('href="../../k/alpha/"') && k.includes("https://x.example/i/alpha/"), "it links to the full page and shows its own address to share");
  const l = b.read("i/acme-tool-mcp/index.html");
  must(l.includes("<h1>Install Tool MCP</h1>") && l.includes("not by Praxikit") && l.includes("does not endorse it") && l.includes("cccccccc".slice(0, 7)), "a listing's install page says whose it is, that it is not endorsed, and the commit read");
  must(l.includes('<link rel="canonical" href="https://x.example/l/acme-tool-mcp/">') && l.includes("noindex"), "a listing's canonical address is its receipt page");
  must(!/Short install page/.test(l), "an install page does not link to itself");
  must(b.read("k/alpha/index.html").includes('href="../../i/alpha/"') && b.read("l/acme-tool-mcp/index.html").includes('href="../../i/acme-tool-mcp/"'), "the full pages link to the short ones");
  const sm = b.read("sitemap.xml");
  must(!sm.includes("/i/") && sm.includes("/k/alpha/"), "short pages are not in the sitemap; the full ones are");
}

// ---- a clash is a build error, not a rename
const clash = build({ ...kit("acme-tool"), "site/listings.json": JSON.stringify([listing("https://github.com/acme/tool")]) });
must(clash.status !== 0 && /install page address "acme-tool" is used by both/.test(String(clash.stderr)), "a kit and a listing with the same address fail the build, naming both");

// ---- the real catalogue
const real = spawnSync("node", [join(here, "build.mjs"), "--out", join(tmp, "real")], { encoding: "utf8" });
must(real.status === 0, "the real catalogue builds");
if (real.status === 0) {
  const dirs = readdirSync(join(tmp, "real", "i"));
  must(dirs.includes("keel") && dirs.includes("pitch-panel") && dirs.length >= 30, "every real kit and listing has a short page");
  must(dirs.every((d) => existsSync(join(tmp, "real", "i", d, "index.html"))), "each one is a page");
}

if (failures.length) { console.error("FAIL\n- " + failures.join("\n- ")); process.exit(1); }
console.log("ok: every kit and listing has a short install page that holds the steps, says what is not endorsed, points at the full page, stays out of the sitemap, and a clash fails the build");
