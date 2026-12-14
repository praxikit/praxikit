#!/usr/bin/env node
// Edge data the generator must survive or refuse clearly: a manifest missing fields, a name that is not its folder, collections that share an address,
// a 404 served at any depth, search entries that would 404, a compare link naming a prototype property. Run from the repo root: node site/edge.test.mjs
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const failures = [];
const must = (c, m) => { if (!c) failures.push(m); };
const tmp = mkdtempSync(join(tmpdir(), "praxikit-edge-"));
let n = 0;
const build = (files, config = {}) => {
  const root = join(tmp, "r" + n++), out = join(root, "out");
  for (const [rel, text] of Object.entries({ "site/config.json": JSON.stringify({ site: "https://x.example/", ...config }), ...files })) { const p = join(root, rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text); }
  const r = spawnSync("node", [join(here, "build.mjs"), "--root", root, "--out", out], { encoding: "utf8", env: { ...process.env, PRAXIKIT_TODAY: "2026-12-14" } });
  return { ...r, out, read: (rel) => readFileSync(join(out, rel), "utf8") };
};
const kit = (name, o = {}) => JSON.stringify({ name, kind: "plugin", collections: ["Planning"], tags: ["t-x"], version: "1.0.0", promise: "p", install: ["/plugin install " + name], limits: ["l"], ...o });

// a manifest missing limits, collections and install does not stop the build, and the page says so instead of crashing
{
  const bare = JSON.stringify({ name: "bare", kind: "plugin", tags: [], version: "1.0.0", promise: "p" });
  const r = build({ "kits/bare/kit.json": bare });
  must(r.status === 0, `a kit missing limits, collections and install still builds: ${r.stderr.split("\n").find((l) => /Error/.test(l)) ?? r.stderr.slice(0, 120)}`);
  if (r.status === 0) must(/Manifest is missing: [^<]*limits/.test(r.read("k/bare/index.html")), "and its page shows the manifest as incomplete");
}
// the name is the folder and a plain address
for (const [folder, name] of [["ok", "../x"], ["a", "A"], ["b", "has space"], ["c", "other"]]) {
  const r = build({ [`kits/${folder}/kit.json`]: kit(name) });
  must(r.status !== 0 && /name" must equal the folder name/.test(r.stderr), `a kit named ${JSON.stringify(name)} in folder ${folder} is refused with a clear message`);
}
// collections that would share a page address, or have none, are refused instead of overwriting each other
for (const cols of [["C++", "C#"], ["日本語"]]) {
  const r = build({ "kits/a/kit.json": kit("a", { collections: cols }) });
  must(r.status !== 0 && /empty or duplicate page address/.test(r.stderr), `collections ${JSON.stringify(cols)} are refused`);
}
// the 404 page works at any depth: its search form and data root are absolute
{
  const r = build({ "kits/a/kit.json": kit("a") });
  const html = r.read("404.html");
  must(!/(?:href|src|action)="\.\//.test(html) && !/data-root="\.\/"/.test(html), "the 404 page has no relative addresses, so its search works at /any/deep/path");
}
// pages that need the app are not offered by search when no app is configured, and are when it is
{
  const idx = (cfg) => JSON.parse(build({ "kits/a/kit.json": kit("a") }, cfg).read("search-index.json"));
  const without = idx({}), withApp = idx({ app: "https://app.example" });
  must(!without.some((e) => e.u === "/contributors" || e.u === "/requests") && withApp.some((e) => e.u === "/contributors") && withApp.some((e) => e.u === "/requests"), "search offers Contributors and Requests only when there is an app");
}
// compare: a prototype property in the address selects nothing
{
  const r = build({ "kits/a/kit.json": kit("a"), "kits/b/kit.json": kit("b") });
  const js = readFileSync(join(r.out, "compare.js"), "utf8");
  must(/byId = Object\.create\(null\)/.test(js) && !/byId = \{\}/.test(js), "compare looks kits up in an object with no prototype");
}
// a long unbroken name cannot widen the page
{
  const css = readFileSync(join(here, "css", "10-base.css"), "utf8");
  must(/h1 \{\s*overflow-wrap: anywhere;/.test(css), "h1 wraps long unbroken words");
}

rmSync(tmp, { recursive: true, force: true });
if (failures.length) { console.error(failures.map((f) => "FAIL " + f).join("\n")); process.exit(1); }
console.log("ok: the generator survives manifests with missing fields, refuses names and collections that cannot be addressed, builds a 404 that works at any depth, and offers only reachable pages in search");
