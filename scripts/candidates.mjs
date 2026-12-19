// Finding kits worth reading: search, filter, rank, balance across kinds, and write a short review card.
// Pure functions only (no network), so the rules can be tested. scripts/find-candidates.mjs does the searching and the issues.
// Nothing here lists anything. A candidate becomes a listing only when a maintainer replies /approve on its issue.

import { installForProblems } from "../site/install-for.mjs";

export const KINDS = ["plugin", "skill", "mcp", "template", "adapter", "agent", "hook"];

/** GitHub topic searches, one list per kind. Each is a public, free search; the ranking below decides what is worth reading. */
export const QUERIES = [
  { kind: "mcp", q: "topic:mcp-server" },
  { kind: "mcp", q: "topic:model-context-protocol" },
  { kind: "skill", q: "topic:agent-skills" },
  { kind: "skill", q: "topic:claude-skills" },
  { kind: "skill", q: "topic:claude-code-skills" },
  { kind: "plugin", q: "topic:claude-code-plugin" },
  { kind: "plugin", q: "topic:claude-code-plugins" },
  { kind: "agent", q: "topic:claude-code-agents" },
  { kind: "agent", q: "topic:subagents" },
  { kind: "hook", q: "topic:claude-code-hooks" },
  { kind: "template", q: "topic:cursor-rules" },
  { kind: "template", q: "topic:claude-code-templates" },
];

/** What share of each batch each kind should get, before the best of what is left fills any gap. Adjust as demand shows. */
export const QUOTA = { mcp: 0.4, skill: 0.25, plugin: 0.2, agent: 0.05, hook: 0.05, template: 0.05, adapter: 0 };

const DAY = 24 * 3600 * 1000;
const daysSince = (iso, now) => (Number.isFinite(Date.parse(iso)) ? Math.floor((now - Date.parse(iso)) / DAY) : Infinity);

/** One line of third-party text made safe to put in an issue: no links, mentions, issue references, markup or odd characters. */
export const plainText = (s, n = 200) => String(s ?? "")
  .replace(/https?:\/\/\S+/gi, " ").replace(/\bwww\.\S+/gi, " ")
  .replace(/[^A-Za-z0-9 .,;:'()+&\/-]+/g, " ").replace(/@/g, " ").replace(/#(?=\d)/g, " ")
  .replace(/\s+/g, " ").trim().slice(0, n);

const GITHUB_REPO = /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
export const keyOf = (url) => String(url ?? "").toLowerCase().replace(/\/+$/, "").replace(/^https:\/\/github\.com\//, "");

/** The kind a repository most likely is: its own topics first, then the search that found it. */
export function classify(repo, foundBy = "") {
  const t = new Set((repo.topics ?? []).map((x) => String(x).toLowerCase()));
  const has = (...names) => names.some((n) => t.has(n));
  if (has("mcp-server", "mcp-servers", "model-context-protocol", "mcp")) return "mcp";
  if (has("claude-code-plugin", "claude-code-plugins", "claude-plugin")) return "plugin";
  if (has("agent-skills", "claude-skills", "claude-code-skills", "skills")) return "skill";
  if (has("claude-code-agents", "subagents", "sub-agents")) return "agent";
  if (has("claude-code-hooks", "hooks")) return "hook";
  if (has("cursor-rules", "claude-code-templates", "templates")) return "template";
  return KINDS.includes(foundBy) ? foundBy : "";
}

// ---------- what is inside ----------
/** File patterns that make a repository a kit of some kind. Matched against paths from the repository's file tree (no files are downloaded). */
const MARKERS = [
  ["plugin", "a plugin manifest", /(^|\/)\.claude-plugin\/(plugin|marketplace)\.json$/],
  ["skill", "SKILL.md", /(^|\/)SKILL\.md$/i],
  ["mcp", "an MCP config", /(^|\/)(\.mcp\.json|mcp\.json|server\.json|smithery\.yaml)$/],
  ["agent", "agent files", /(^|\/)(\.claude\/)?agents\/(?!README)[^/]+\.md$/],
  ["hook", "hook config", /(^|\/)(hooks\/hooks\.json|\.claude\/hooks\/[^/]+)$/],
  ["template", "rules or command files", /(^|\/)(\.cursorrules|\.cursor\/rules\/[^/]+\.mdc|\.claude\/commands\/[^/]+\.md)$/],
];
const ORDER = ["plugin", "skill", "mcp", "agent", "hook", "template"];

/** What kit files a repository holds, from its file paths: { kinds: Map(kind -> count), evidence: [short plain labels] }. Empty kinds means it does not look like a kit. */
export function kitContents(paths) {
  const kinds = new Map(), evidence = [];
  for (const [kind, label, re] of MARKERS) {
    const n = paths.filter((p) => typeof p === "string" && re.test(p)).length;
    if (n) { kinds.set(kind, n); evidence.push(n > 1 ? `${label} (${n})` : label); }
  }
  return { kinds, evidence, count: [...kinds.values()].reduce((a, b) => a + b, 0), total: paths.length };
}

/** The topic guess when the files back it up, otherwise the strongest kind the files show. "" when there are no kit files. */
export function chooseKind(topicKind, contents) {
  if (!contents.kinds.size) return "";
  if (topicKind && contents.kinds.has(topicKind)) return topicKind;
  return ORDER.find((k) => contents.kinds.has(k)) ?? "";
}

/** Why a repository is not offered, or "" when it is. `seen` is a Set of lowercase owner/repo keys already listed or already carded. */
export function skipReason(repo, { now = Date.now(), minStars = 100, seen = new Set(), maxAgeDays = 365, maxKb = 2000000 } = {}) {
  if (!repo || typeof repo.html_url !== "string" || !GITHUB_REPO.test(repo.html_url)) return "not a GitHub repository link";
  if (seen.has(keyOf(repo.html_url))) return "already listed or already carded";
  if (repo.private || repo.disabled) return "private or disabled";
  if (repo.archived) return "archived";
  if ((repo.size ?? 0) > maxKb) return "absurdly large (over 2 GB of history)";
  if (repo.fork) return "a fork";
  const lic = repo.license?.spdx_id;
  if (!lic || lic === "NOASSERTION") return "no licence";
  if ((repo.stargazers_count ?? 0) < minStars) return "too few stars";
  if (daysSince(repo.pushed_at, now) > maxAgeDays) return "no push in a year";
  return "";
}

/** Higher is read sooner. Stars and forks count on a log scale so one giant does not bury everything; recent work counts a little. */
export function score(repo, now = Date.now()) {
  const stars = Math.max(0, repo.stargazers_count ?? 0), forks = Math.max(0, repo.forks_count ?? 0), age = daysSince(repo.pushed_at, now);
  return +(Math.log10(stars + 1) * 10 + Math.log10(forks + 1) * 3 + (age <= 30 ? 4 : age <= 90 ? 2 : 0)).toFixed(3);
}

/** Takes up to n candidates ({repo, kind, score}) so each kind gets about its share, and any gap is filled by the best that remain. */
export function pickBatch(cands, n, quota = QUOTA) {
  const byKind = new Map();
  for (const c of [...cands].sort((a, b) => b.score - a.score || (a.repo.html_url < b.repo.html_url ? -1 : 1))) {
    if (!byKind.has(c.kind)) byKind.set(c.kind, []);
    byKind.get(c.kind).push(c);
  }
  const out = [];
  for (const [kind, share] of Object.entries(quota)) {
    const want = Math.floor(n * share), list = byKind.get(kind) ?? [];
    out.push(...list.splice(0, want));
  }
  const rest = [...byKind.values()].flat().sort((a, b) => b.score - a.score || (a.repo.html_url < b.repo.html_url ? -1 : 1));
  while (out.length < n && rest.length) out.push(rest.shift());
  return out.slice(0, n).sort((a, b) => b.score - a.score);
}

// ---------- the card ----------
const TOUCH = [["autorun", "Starts by itself (hooks, install scripts)"], ["network", "Talks to the network from code"], ["exec", "Starts other programs"], ["instructions", "Tells the agent to run commands"]];
const WORD = { pass: "Not found", flag: "Found, look closer", fail: "Failed" };
const KIND_NAME = { mcp: "MCP server", skill: "skill", plugin: "plugin", agent: "agents", hook: "hook", template: "template", adapter: "adapter" };
const stars = (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n));

/** The marker the decision workflow reads back. Only these fields, each re-checked there before anything is used. */
export function markerOf(c) { return `<!-- praxikit-candidate ${JSON.stringify({ url: c.url, name: c.name, kind: c.kind, why: c.why, tags: c.tags, sha: c.sha, ...(c.configs?.length ? { configs: c.configs } : {}) })} -->`; }

const AGENT_NAME = { "claude-code": "Claude Code", cursor: "Cursor", codex: "Codex", "gemini-cli": "Gemini CLI" };

/** The blocks to keep on the card: only when the scan read a full commit, and each one valid as an install block for this repository at that commit. */
export function configsOf(url, scan, readme) {
  const commit = scan && !scan.refusal && /^[0-9a-f]{40}$/.test(scan.sha ?? "") ? scan.sha : "";
  if (!commit || !readme?.blocks?.length || !/^[A-Za-z0-9_.\/-]{1,100}$/.test(readme.path ?? "") || readme.path.includes("..")) return [];
  return readme.blocks.map((b) => ({ agent: b.agent, format: b.format, where: b.where, body: b.body, commit, path: readme.path }))
    .filter((c) => !installForProblems({ [c.agent]: { format: c.format, where: c.where, body: c.body, source: `${url}/blob/${commit}/${c.path}`, status: "unverified" } }, { url, commit }).length);
}

/** `c` = { repo, kind, scan }. `scan` is scanUrl's result (or null / { refusal }). Short, one screen on a phone. */
export function buildCard({ repo, kind, scan, evidence = [], count = 0, total = 0, readme = null }, now = Date.now()) {
  const name = plainText(repo.name, 60) || plainText(repo.full_name, 60);
  const tags = (repo.topics ?? []).map((t) => String(t).toLowerCase().replace(/[^a-z0-9-]/g, "")).filter(Boolean).slice(0, 6);
  const why = plainText(repo.description, 200) || `${name} by ${plainText(repo.owner?.login, 40)}`;
  const sha = scan && !scan.refusal && /^[0-9a-f]{7,40}$/i.test(scan.sha ?? "") ? scan.sha.slice(0, 12).toLowerCase() : "";
  const found = scan && !scan.refusal ? scan.found : null;
  const age = daysSince(repo.pushed_at, now);
  const L = [];
  L.push(`**${name}** by ${plainText(repo.owner?.login, 40)}`);
  L.push(`${KIND_NAME[kind] ?? kind} · ${stars(repo.stargazers_count ?? 0)} stars · ${plainText(repo.license?.spdx_id, 20)} · last push ${Number.isFinite(age) ? (age === 0 ? "today" : age === 1 ? "yesterday" : `${age} days ago`) : "unknown"}`);
  L.push("", `It says: ${why}`);
  if (evidence.length) L.push(`Kit files found: ${evidence.slice(0, 4).map((e) => plainText(e, 40)).join(", ")}${count && total ? `, ${count} of ${total} files in the repository` : ""}`);
  L.push("", repo.html_url, "");
  if (found) {
    const by = Object.fromEntries(found.checks.map((c) => [c.id, c]));
    L.push(`**Read-only checks** on commit ${sha}. Nothing was run or installed.`);
    for (const [id, label] of TOUCH) { const c = by[id]; L.push(`- ${label}: ${c ? WORD[c.status] ?? c.status : "not checked"}`); }
    const detail = scan.detail ?? found.checks.map((c) => ({ id: c.id, status: c.status, notes: c.note ? [c.note] : [] }));
    const lines = detail.filter((c) => c.status !== "pass" && TOUCH.some(([id]) => id === c.id)).flatMap((c) => c.notes.slice(0, 2)).slice(0, 6);
    if (lines.length) { L.push("", "**Look at**"); for (const n of lines) L.push(`- ${plainText(n, 140)}`); }
    const others = found.checks.filter((c) => !TOUCH.some(([id]) => id === c.id) && c.status !== "pass").map((c) => c.id);
    if (others.length) L.push("", `Also flagged: ${others.map((x) => plainText(x, 30)).join(", ")}`);
  } else {
    const text = String(scan?.refusal?.text ?? ""), reason = plainText(/\(([^()]{5,200})\)/.exec(text.replace(/^[\s\S]*?### Automated checks\s*/, ""))?.[1] ?? "", 200);
    L.push(`**Checks did not run.** ${reason || "The repository could not be read."} Read it by hand before approving.`);
  }
  // README config blocks for one agent each, copied as written; none is added unless the maintainer picks it
  const configs = configsOf(repo.html_url, scan, readme);
  if (kind === "mcp" && readme) {
    if (configs.length) {
      L.push("", `**Config blocks in the README** (copied as written, not run, not tested)`);
      configs.forEach((c, n) => L.push("", `${n + 1}. ${AGENT_NAME[c.agent]}, goes in \`${c.where}\``, "<details><summary>Show it</summary>", "", "````" + c.format, c.body, "````", "", "</details>"));
      if (readme.skipped) L.push("", `${readme.skipped} more config block${readme.skipped === 1 ? "" : "s"} left out: no single agent named above it, too long, or something secret-like in it.`);
    } else L.push("", readme.skipped ? `The README has ${readme.skipped} MCP config block${readme.skipped === 1 ? "" : "s"}, none offered: no single agent named above it, too long, or something secret-like in it.` : "No MCP config block found in the README.");
  }
  L.push("", "---", "Reply with one line:",
    "- `/approve` lists it as shown above",
    ...(configs.length ? ["- `/configs 1,2` once it is listed: puts those numbered config blocks on the listing, marked unverified"] : []),
    "- `/approve kind=skill tags=planning,notes why=One sentence of your own` changes the type, tags or note",
    "- `/skip` not for the catalogue, and not offered again",
    "- `/later` keep it open", "",
    "Approving sends it through the same scan and publish as any listing. The result is posted here.", "",
    markerOf({ url: repo.html_url, name, kind, why, tags, sha, configs }));
  return { title: `Candidate: ${repo.full_name} (${KIND_NAME[kind] ?? kind})`.slice(0, 120), body: L.join("\n") };
}

// ---------- reading back ----------
/** The candidate an issue describes, or null. Every field is re-validated: the issue body is only trusted as far as this accepts it. */
export function readMarker(body) {
  const m = /<!-- praxikit-candidate (\{.*?\}) -->/.exec(String(body ?? ""));
  if (!m) return null;
  let j; try { j = JSON.parse(m[1]); } catch { return null; }
  if (!j || typeof j.url !== "string" || !GITHUB_REPO.test(j.url) || !KINDS.includes(j.kind)) return null;
  const tags = Array.isArray(j.tags) ? j.tags.map((t) => String(t).toLowerCase().replace(/[^a-z0-9-]/g, "")).filter(Boolean).slice(0, 6) : [];
  // config blocks: each re-checked as an install block of this repository; if any one is off, none is trusted (the numbers on the card would no longer line up)
  let configs = Array.isArray(j.configs) ? j.configs.slice(0, 4) : [];
  const fine = configs.every((c) => c && typeof c === "object" && typeof c.commit === "string" && typeof c.path === "string" && !c.path.includes("..") &&
    !installForProblems({ [c.agent]: { format: c.format, where: c.where, body: c.body, source: `${j.url}/blob/${c.commit}/${c.path}`, status: "unverified" } }, { url: j.url, commit: c.commit }).length);
  if (!fine) configs = [];
  return { url: j.url, name: plainText(j.name, 80), kind: j.kind, why: plainText(j.why, 200), tags, sha: /^[0-9a-f]{7,40}$/.test(j.sha ?? "") ? j.sha : "", configs: configs.map((c) => ({ agent: c.agent, format: c.format, where: c.where, body: c.body, commit: c.commit, path: c.path })) };
}

/** A maintainer's first line: /approve [kind=..] [tags=a,b] [why=rest of the line], /skip, /later or /configs 1,2. Anything else is not a command. */
export function parseCommand(comment) {
  const line = String(comment ?? "").split(/\r?\n/)[0].trim();
  const m = /^\/(approve|skip|later|configs)\b\s*(.*)$/i.exec(line);
  if (!m) return null;
  const action = m[1].toLowerCase();
  // /configs 1,2: after it is listed, put those numbered config blocks from the card on the listing
  if (action === "configs") {
    const picks = [...new Set(m[2].split(/[,\s]+/).filter(Boolean).map(Number))];
    if (!picks.length || !picks.every((n) => Number.isInteger(n) && n >= 1 && n <= 4)) return { action, error: "name the block numbers from the card, for example /configs 1,2" };
    return { action, picks };
  }
  if (action !== "approve") return { action };
  let rest = m[2], why = "";
  const wi = rest.search(/\bwhy=/i);
  if (wi > -1) { why = plainText(rest.slice(wi + 4), 200); rest = rest.slice(0, wi); }
  const kind = /\bkind=([a-z]+)\b/i.exec(rest)?.[1]?.toLowerCase();
  const tagText = /\btags=([A-Za-z0-9,-]+)/.exec(rest)?.[1];
  if (kind && !KINDS.includes(kind)) return { action, error: `kind must be one of ${KINDS.join(", ")}` };
  const tags = tagText ? tagText.split(",").map((t) => t.toLowerCase().replace(/[^a-z0-9-]/g, "")).filter(Boolean).slice(0, 6) : null;
  return { action, kind: kind ?? null, tags, why: why || null };
}

// ---------- growth snapshots ----------
// Weekly star counts of every open candidate, kept in one tracking issue so growth can be ranked without any stargazer timeline.
const SNAP = /<!-- praxikit-candidate-stars (\{.*\}) -->/;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const dayNum = (d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000;

/** The snapshots an issue body holds: { "2026-12-19": { "owner/repo": stars } }. Every date and key is re-validated; anything else is dropped. */
export function readSnapshots(body) {
  const m = SNAP.exec(String(body ?? ""));
  if (!m) return {};
  let j; try { j = JSON.parse(m[1]); } catch { return {}; }
  const out = {};
  if (!j || typeof j !== "object" || Array.isArray(j)) return out;
  for (const [d, map] of Object.entries(j)) {
    if (!ISO_DAY.test(d) || !map || typeof map !== "object" || Array.isArray(map)) continue;
    const clean = {};
    for (const [k, v] of Object.entries(map)) if (/^[a-z0-9_.-]+\/[a-z0-9_.-]+$/.test(k) && Number.isInteger(v) && v >= 0) clean[k] = v;
    out[d] = clean;
  }
  return out;
}

/** The snapshots plus today's counts, keeping only the newest `keep` days. Returns a new object. */
export function addSnapshot(snaps, date, counts, keep = 8) {
  if (!ISO_DAY.test(date)) throw new Error("date must be YYYY-MM-DD");
  const all = { ...snaps, [date]: { ...counts } };
  return Object.fromEntries(Object.keys(all).sort().slice(-keep).map((d) => [d, all[d]]));
}

export const snapshotBody = (snaps) => `Weekly star counts of open candidate cards. Written by scripts/candidate-growth.mjs; the finder uses it to flag fast-rising repositories. Do not edit.\n\n<!-- praxikit-candidate-stars ${JSON.stringify(snaps)} -->\n`;

/**
 * Growth of one repository: today's count against the snapshot whose age is closest to `windowDays` (at least `minDays` old).
 * Returns null when there is no usable baseline yet. gainPerWeek scales the gain to seven days so snapshots of different ages compare.
 */
export function growthOf(snaps, key, today, { windowDays = 7, minDays = 3 } = {}) {
  const now = snaps[today]?.[key];
  if (!Number.isInteger(now)) return null;
  let best = null;
  for (const d of Object.keys(snaps)) {
    const age = dayNum(today) - dayNum(d), base = snaps[d]?.[key];
    if (age < minDays || age > windowDays + 4 || !Number.isInteger(base)) continue;
    if (!best || Math.abs(age - windowDays) < Math.abs(best.days - windowDays)) best = { from: d, base, days: age };
  }
  if (!best) return null;
  const gain = now - best.base;
  return { key, from: best.from, days: best.days, base: best.base, now, gain, gainPerWeek: Math.round(gain * 7 / best.days), pct: best.base > 0 ? gain / best.base : 0 };
}

/** The fast risers: real gain (not noise on a tiny repository), best per-week gain first, at most `top`. */
export function rankRising(rows, { top = 5, minGain = 25, minPct = 0.02 } = {}) {
  return rows.filter((r) => r && r.gain >= minGain && r.pct >= minPct).sort((a, b) => b.gainPerWeek - a.gainPerWeek || (a.key < b.key ? -1 : 1)).slice(0, top);
}
