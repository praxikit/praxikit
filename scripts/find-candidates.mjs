// Finds kits worth reading and opens one review issue per candidate (label "candidate").
//   node scripts/find-candidates.mjs [--count 20] [--min-stars 100] [--dry-run] [--out-dir dir]
// Needs the GitHub CLI signed in (in Actions: GH_TOKEN and GH_REPO). Searches are public and free. Each pick is read with the
// same read-only scanner a listing uses; nothing from any repository is ever run. It never lists anything by itself.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { QUERIES, classify, skipReason, score, pickBatch, buildCard, keyOf, readMarker, kitContents, chooseKind } from "./candidates.mjs";
import { scanUrl } from "./check-submission.mjs";
import { extractConfigs } from "./readme-config.mjs";

const arg = (n, d) => { const i = process.argv.indexOf(n); return i > -1 ? process.argv[i + 1] : d; };
const flag = (n) => process.argv.includes(n);
const count = Math.max(1, Math.min(40, Number(arg("--count", "20")) || 20));
const minStars = Math.max(0, Number(arg("--min-stars", "100")) || 100);
const dry = flag("--dry-run");
const outDir = arg("--out-dir", "");

const gh = (args, input) => execFileSync("gh", args, { encoding: "utf8", input, maxBuffer: 64 * 1024 * 1024, stdio: ["pipe", "pipe", "pipe"] });
const ghJson = (args) => JSON.parse(gh(args));

// repositories already in the catalogue or already given a card (open or closed, so a skipped one is never offered again)
const seen = new Set(JSON.parse(readFileSync("site/listings.json", "utf8")).map((l) => keyOf(l.url)));
try {
  const issues = ghJson(["issue", "list", "--label", "candidate", "--state", "all", "--limit", "1000", "--json", "body"]);
  for (const i of issues) { const m = readMarker(i.body); if (m) seen.add(keyOf(m.url)); }
} catch (e) { console.error("could not list existing candidate issues:", String(e.stderr ?? e.message).split("\n")[0]); process.exit(1); }

const found = new Map();
for (const { kind, q } of QUERIES) {
  let items = [];
  try { items = ghJson(["api", "search/repositories", "-X", "GET", "-f", `q=${q} stars:>=${minStars} archived:false fork:false`, "-f", "sort=stars", "-f", "order=desc", "-f", "per_page=60"]).items ?? []; }
  catch (e) { console.error(`search failed for ${q}:`, String(e.stderr ?? e.message).split("\n")[0]); continue; }
  for (const repo of items) {
    const k = keyOf(repo.html_url);
    if (found.has(k) || skipReason(repo, { minStars, seen })) continue;
    const kindOf = classify(repo, kind);
    if (kindOf) found.set(k, { repo, kind: kindOf, score: score(repo) });
  }
}
// Only repositories that hold kit files get a card: look at the file tree (one small API call each, nothing downloaded) for the best-ranked
// ones, newest first by rank, and drop the rest. The kind comes from the files when the topics and the files disagree.
const ranked = [...found.values()].sort((a, b) => b.score - a.score).slice(0, Math.max(60, count * 5));
const withKit = [];
let notKits = 0, unreadable = 0;
for (const c of ranked) {
  let paths = [], truncated = false;
  try {
    const t = ghJson(["api", `repos/${c.repo.full_name}/git/trees/${encodeURIComponent(c.repo.default_branch || "HEAD")}?recursive=1`]);
    truncated = !!t.truncated; paths = (Array.isArray(t.tree) ? t.tree : []).map((x) => String(x.path ?? ""));
  } catch { unreadable++; continue; }
  const contents = kitContents(paths), kind = chooseKind(c.kind, contents);
  if (!kind) { notKits++; if (truncated) unreadable++; continue; }
  withKit.push({ ...c, kind, evidence: contents.evidence, count: contents.count, total: contents.total });
}
console.log(`${found.size} eligible, ${ranked.length} looked at, ${notKits} without kit files, ${unreadable} unreadable`);
const picked = pickBatch(withKit, count);
console.log(`${picked.length} picked`);

let made = 0;
for (const c of picked) {
  const scan = scanUrl(c.repo.html_url);
  // MCP servers: the README's config blocks, read at the commit that was scanned (so the link says exactly what was read)
  let readme = null;
  if (c.kind === "mcp" && scan && !scan.refusal && /^[0-9a-f]{40}$/.test(scan.sha ?? "")) {
    try {
      const r = ghJson(["api", `repos/${c.repo.full_name}/readme?ref=${scan.sha}`]);
      if (r && typeof r.content === "string" && typeof r.path === "string" && Number(r.size) < 400000) readme = { ...extractConfigs(Buffer.from(r.content, "base64").toString("utf8")), path: r.path };
    } catch { /* no README, or it could not be read: the card says nothing about configs */ }
  }
  const card = buildCard({ repo: c.repo, kind: c.kind, scan, evidence: c.evidence, count: c.count, total: c.total, readme });
  if (dry) { console.log(`\n=== ${card.title}\n${card.body}`); if (outDir) { mkdirSync(outDir, { recursive: true }); writeFileSync(join(outDir, `${c.repo.full_name.replace("/", "__")}.md`), `# ${card.title}\n\n${card.body}\n`); } continue; }
  try {
    gh(["issue", "create", "--title", card.title, "--body-file", "-", "--label", "candidate"], card.body);
    made++;
  } catch (e) { console.error(`could not open a card for ${c.repo.full_name}:`, String(e.stderr ?? e.message).split("\n")[0]); }
}
console.log(dry ? "dry run: nothing was opened" : `${made} cards opened`);
