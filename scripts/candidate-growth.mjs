// Records today's star count of every open candidate card, ranks the fast risers, and flags them with the "rising" label.
//   node scripts/candidate-growth.mjs [--top 5] [--min-gain 25] [--date YYYY-MM-DD] [--dry-run]
// Needs the GitHub CLI signed in (in Actions: GH_TOKEN and GH_REPO). Reads public star counts only. Never lists or approves anything:
// the label is a hint for the maintainer who decides on the card. Snapshots live in one tracking issue (label "candidate-growth").
import { execFileSync } from "node:child_process";
import { readMarker, keyOf, readSnapshots, addSnapshot, snapshotBody, growthOf, rankRising } from "./candidates.mjs";

const arg = (n, d) => { const i = process.argv.indexOf(n); return i > -1 ? process.argv[i + 1] : d; };
const dry = process.argv.includes("--dry-run");
const top = Math.max(1, Math.min(20, Number(arg("--top", "5")) || 5));
const minGain = Math.max(1, Number(arg("--min-gain", "25")) || 25);
const today = arg("--date", new Date().toISOString().slice(0, 10));
if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) { console.error("--date must be YYYY-MM-DD"); process.exit(1); }

const gh = (args, input) => execFileSync("gh", args, { encoding: "utf8", input, maxBuffer: 64 * 1024 * 1024, stdio: ["pipe", "pipe", "pipe"] });
const ghJson = (args) => JSON.parse(gh(args));
const fail = (what, e) => { console.error(`${what}:`, String(e.stderr ?? e.message).split("\n")[0]); process.exit(1); };

// the open cards, and the repository each one is about
let issues;
try { issues = ghJson(["issue", "list", "--label", "candidate", "--state", "open", "--limit", "1000", "--json", "number,body,labels"]); }
catch (e) { fail("could not list candidate cards", e); }
const cards = [];
for (const i of issues) { const m = readMarker(i.body); if (m) cards.push({ number: i.number, key: keyOf(m.url), name: m.name, rising: (i.labels ?? []).some((l) => l.name === "rising") }); }

// today's exact counts (one small public call each)
const counts = {};
for (const c of cards) {
  try { const n = ghJson(["api", `repos/${c.key}`, "--jq", "{s: .stargazers_count}"]).s; if (Number.isInteger(n)) counts[c.key] = n; }
  catch { console.error(`no star count for ${c.key}`); }
}

// the tracking issue
let track = null;
try { track = ghJson(["issue", "list", "--label", "candidate-growth", "--state", "open", "--limit", "1", "--json", "number,body"])[0] ?? null; }
catch (e) { fail("could not read the snapshot issue", e); }
const snaps = addSnapshot(readSnapshots(track?.body), today, counts);

const rows = cards.map((c) => growthOf(snaps, c.key, today)).filter(Boolean);
const risers = rankRising(rows, { top, minGain });
const riserKeys = new Set(risers.map((r) => r.key));
console.log(`${cards.length} open cards, ${Object.keys(counts).length} counted, ${rows.length} with a baseline, ${risers.length} rising`);
for (const r of risers) console.log(`  rising ${r.key}: +${r.gain} in ${r.days} days (${r.base} -> ${r.now}, about ${r.gainPerWeek} a week)`);
if (!rows.length) console.log("no baseline yet: this run only records today's counts; growth shows from the next run, three or more days later");
if (dry) { console.log("dry run: nothing was written"); process.exit(0); }

// write the snapshots, then the labels (a comment only when a card newly becomes rising)
try {
  for (const l of ["candidate-growth", "rising"]) gh(["label", "create", l, "--color", l === "rising" ? "f0a45c" : "ededed", "--description", l === "rising" ? "Gaining GitHub stars fast; a hint, not a decision" : "Weekly star counts of candidates"]);
} catch { /* the labels already exist */ }
try {
  if (track) gh(["issue", "edit", String(track.number), "--body-file", "-"], snapshotBody(snaps));
  else gh(["issue", "create", "--title", "Candidate star snapshots (automated)", "--label", "candidate-growth", "--body-file", "-"], snapshotBody(snaps));
} catch (e) { fail("could not write the snapshots", e); }
for (const c of cards) {
  const r = risers.find((x) => x.key === c.key);
  try {
    if (r && !c.rising) {
      gh(["issue", "edit", String(c.number), "--add-label", "rising"]);
      gh(["issue", "comment", String(c.number), "--body-file", "-"], `Rising: +${r.gain} GitHub stars in ${r.days} days (${r.base} to ${r.now}). A hint to read this one sooner; it is not a review.`);
    } else if (!riserKeys.has(c.key) && c.rising) gh(["issue", "edit", String(c.number), "--remove-label", "rising"]);
  } catch (e) { console.error(`could not update card #${c.number}:`, String(e.stderr ?? e.message).split("\n")[0]); }
}
console.log("snapshots written");
