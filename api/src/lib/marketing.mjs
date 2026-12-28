/**
 * The Marketing page: a private status snapshot is pushed here by the marketing repository (write-only token),
 * cleaned field by field, stored, and drawn for maintainers as plain HTML with inline SVG (no scripts).
 * Nothing the sender provides is trusted: unknown fields are dropped, strings are cut, links must be https.
 */
import { esc, page, nav } from "./html.mjs";

export const KEEP_DAYS = 90;
export const MAX_BODY = 200_000;
const WORKFLOW_STATES = ["success", "failure", "running", "none"];
const TOKEN_STATUS = ["ok", "soon", "problem", "unchecked"];
const POST_STATES = ["drafted", "approved", "posted", "failed", "manual-ready"];
const PLATFORM_LIST = ["threads", "instagram", "facebook", "youtube", "linkedin", "x"];
const ACTIONS = ["approve", "changes", "reject", "skip", "later"];

const str = (x, n) => (typeof x === "string" ? x.replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, n) : "");
const num = (x) => (typeof x === "number" && Number.isFinite(x) ? Math.round(x * 100) / 100 : null);
const count = (x) => (Number.isInteger(x) && x >= 0 && x < 1e9 ? x : 0);
const iso = (x) => { const t = Date.parse(x); return Number.isFinite(t) ? new Date(t).toISOString() : ""; };
const link = (x) => (typeof x === "string" && /^https:\/\/[^\s"'<>]{1,300}$/.test(x) ? x : "");
const list = (x, max) => (Array.isArray(x) ? x.slice(0, max) : []);

/** Returns the cleaned snapshot, or null when it is not a version 1 snapshot with a valid time. */
export function cleanSnapshot(raw, now = Date.now()) {
  if (!raw || typeof raw !== "object" || raw.v !== 1) return null;
  const takenAt = iso(raw.takenAt);
  if (!takenAt || Date.parse(takenAt) > now + 10 * 60_000) return null;
  const a = raw.approvals ?? {}, c = raw.candidates ?? {};
  return {
    v: 1, takenAt,
    workflows: list(raw.workflows, 40).map((w) => ({ name: str(w?.name, 60), state: WORKFLOW_STATES.includes(w?.state) ? w.state : "none", at: iso(w?.at), url: link(w?.url) })).filter((w) => w.name),
    tokens: list(raw.tokens, 20).map((t) => ({ name: str(t?.name, 40), status: TOKEN_STATUS.includes(t?.status) ? t.status : "unchecked", daysLeft: num(t?.daysLeft) })).filter((t) => t.name),
    approvals: {
      total: count(a.total),
      byAction: Object.fromEntries(ACTIONS.map((k) => [k, count(a.byAction?.[k])])),
      recent: list(a.recent, 15).map((r) => ({ id: str(r?.id, 60), action: ACTIONS.includes(r?.action) ? r.action : "", by: str(r?.by, 40), at: iso(r?.at) })).filter((r) => r.id && r.action),
    },
    candidates: { open: count(c.open), announced: count(c.announced), skipped: count(c.skipped), later: count(c.later), approved: count(c.approved), risers: count(c.risers) },
    posts: list(raw.posts, 120).map((p) => ({ reel: str(p?.reel, 60), platform: PLATFORM_LIST.includes(p?.platform) ? p.platform : "", state: POST_STATES.includes(p?.state) ? p.state : "", url: link(p?.url), updated: iso(p?.updated) })).filter((p) => p.reel && p.platform && p.state),
  };
}

/** Constant-time check of the Bearer token against the stored secret. */
export async function ingestAllowed(request, env) {
  const want = env.MARKETING_INGEST_TOKEN;
  if (!want || String(want).length < 24 || String(want).startsWith("REPLACE")) return "off";
  const m = /^Bearer (.{1,200})$/.exec(request.headers.get("Authorization") ?? "");
  if (!m) return "no";
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(m[1])), crypto.subtle.digest("SHA-256", enc.encode(String(want)))]);
  const a = new Uint8Array(x), b = new Uint8Array(y); let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0 ? "yes" : "no";
}

// ---- drawing ------------------------------------------------------------------------------------------
const ago = (iso0, now) => { const m = Math.max(0, Math.round((now - Date.parse(iso0)) / 60000)); return !iso0 ? "never" : m < 90 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
const CHIP = { success: "ok", ok: "ok", posted: "ok", approved: "ok", "manual-ready": "warn", soon: "warn", drafted: "muted", running: "muted", unchecked: "muted", none: "muted", failure: "bad", problem: "bad", failed: "bad" };
const chip = (label, kind = label) => `<span class="mk-chip mk-${CHIP[kind] ?? "muted"}">${esc(label)}</span>`;
const a = (href, text) => (href ? `<a href="${esc(href)}" rel="noopener noreferrer">${esc(text)}</a>` : esc(text));

/** Horizontal bars: rows = [{label, value, note, kind}]; the numbers are also in the text, so the chart is never the only source. */
export function bars(rows, { max, title }) {
  const top = max || Math.max(1, ...rows.map((r) => r.value ?? 0));
  const H = 26, W = 300;
  const body = rows.map((r, i) => {
    const w = r.value == null ? 0 : Math.max(0, Math.min(1, r.value / top)) * W;
    return `<g transform="translate(0 ${i * H})"><rect class="mk-track" x="0" y="4" width="${W}" height="14" rx="4"/><rect class="mk-fill mk-${esc(r.kind ?? "ok")}" x="0" y="4" width="${w.toFixed(1)}" height="14" rx="4"/></g>`;
  }).join("");
  const labels = rows.map((r) => `<li><span>${esc(r.label)}</span><strong>${esc(r.note ?? r.value ?? "")}</strong></li>`).join("");
  return `<div class="mk-bars"><ul class="mk-labels">${labels}</ul><svg viewBox="0 0 ${W} ${rows.length * H}" height="${rows.length * H}" role="img" aria-label="${esc(title)}" preserveAspectRatio="none"><title>${esc(title)}</title>${body}</svg></div>`;
}

/** A small trend line from a list of numbers. */
export function spark(values, title) {
  const v = values.filter((x) => Number.isFinite(x));
  if (v.length < 2) return `<p class="muted">The trend appears after the second daily snapshot.</p>`;
  const W = 300, H = 60, lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1;
  const pts = v.map((y, i) => `${((i / (v.length - 1)) * W).toFixed(1)},${(H - 6 - ((y - lo) / span) * (H - 12)).toFixed(1)}`).join(" ");
  return `<svg class="mk-spark" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}: from ${v[0]} to ${v[v.length - 1]}"><title>${esc(title)}</title><polyline points="${pts}" fill="none"/></svg><p class="muted">${esc(title)}: ${v[0]} at the start, ${v[v.length - 1]} now (low ${lo}, high ${hi}).</p>`;
}

export function marketingPage({ session, snap, history = [], now = Date.now() }) {
  const tabs = `<nav class="adm-tabs" aria-label="Maintainer areas"><a href="/admin">Submissions</a><a href="/admin/notes">Notes</a><a href="/admin/requests">Requests</a><a href="/admin/updates">Updates</a><a href="/admin/listings">Live listings</a><a href="/admin/marketing" aria-current="page">Marketing</a></nav>`;
  if (!snap) return page("Marketing — Praxikit", `${nav(session)}<h1>Marketing</h1>${tabs}<p class="note">No status has arrived yet. The marketing repository sends one daily once <code>MARKETING_INGEST_TOKEN</code> is set in both places (see docs/secrets.md there). Until then there is nothing to show.</p>`);
  const age = now - Date.parse(snap.takenAt), stale = age > 36 * 3600_000;
  const failing = snap.workflows.filter((w) => w.state === "failure"), tokenBad = snap.tokens.filter((t) => t.status === "problem"), soon = snap.tokens.filter((t) => t.status === "soon");
  const nextExpiry = snap.tokens.filter((t) => t.daysLeft != null).sort((x, y) => x.daysLeft - y.daysLeft)[0];
  const attention = stale || failing.length || tokenBad.length;
  const today = `<section class="mk-today" aria-label="Today"><div class="mk-card"><h3>Pipeline</h3>${chip(attention ? "needs attention" : "all good", attention ? "failure" : "success")}<p class="muted">${failing.length ? esc(failing.map((w) => w.name).join(", ")) + " failed last run." : "Every workflow's last run passed."}</p></div>
<div class="mk-card"><h3>Next token expiry</h3><p class="mk-big">${nextExpiry ? esc(Math.round(nextExpiry.daysLeft)) + " days" : "none"}</p><p class="muted">${nextExpiry ? esc(nextExpiry.name) : "No token has an expiry date."}${soon.length ? " · renew soon" : ""}</p></div>
<div class="mk-card"><h3>Waiting for you</h3><p class="mk-big">${snap.candidates.open}</p><p class="muted">kit candidates open</p></div>
<div class="mk-card"><h3>Updated</h3><p class="mk-big">${esc(ago(snap.takenAt, now))}</p><p class="muted">${stale ? chip("older than a day and a half", "failure") : "daily snapshot"}</p></div></section>`;

  const byReel = new Map();
  for (const p of snap.posts) { if (!byReel.has(p.reel)) byReel.set(p.reel, {}); byReel.get(p.reel)[p.platform] = p; }
  const board = byReel.size ? `<table class="mk-board"><thead><tr><th>Reel</th>${PLATFORM_LIST.map((p) => `<th>${esc(p)}</th>`).join("")}</tr></thead><tbody>${[...byReel].map(([reel, cells]) => `<tr><th scope="row">${esc(reel)}</th>${PLATFORM_LIST.map((p) => { const c = cells[p]; return `<td>${c ? (c.url ? a(c.url, c.state) : chip(c.state)) : '<span class="muted">–</span>'}</td>`; }).join("")}</tr>`).join("")}</tbody></table>` : `<p class="muted">Nothing is in the ledger yet. The first reel's packages appear here as <em>drafted</em>.</p>`;

  const tokenBars = snap.tokens.length ? bars(snap.tokens.map((t) => ({ label: t.name, value: t.daysLeft == null ? 0 : Math.max(0, t.daysLeft), note: t.daysLeft == null ? (t.status === "ok" ? "no expiry" : t.status) : `${Math.round(t.daysLeft)} days`, kind: t.status === "problem" ? "bad" : t.status === "soon" ? "warn" : "ok" })), { max: 120, title: "Days until each token expires" }) : '<p class="muted">No tokens reported.</p>';
  const c = snap.candidates;
  const funnel = bars([["Announced", c.announced], ["Open now", c.open], ["Kept for later", c.later], ["Skipped", c.skipped], ["Approved", c.approved], ["Rising fast", c.risers]].map(([label, value]) => ({ label, value, kind: "ok" })), { title: "Kit candidate funnel" });
  const trend = spark(history.map((h) => h.candidates?.open), "Open candidates over time");
  const wf = snap.workflows.length ? `<ul class="mk-list">${snap.workflows.map((w) => `<li>${chip(w.state)} <strong>${esc(w.name)}</strong> <span class="muted">${esc(ago(w.at, now))}</span> ${w.url ? a(w.url, "run") : ""}</li>`).join("")}</ul>` : '<p class="muted">No workflow runs reported.</p>';
  const log = snap.approvals.recent.length ? `<ul class="mk-list">${snap.approvals.recent.map((r) => `<li>${chip(r.action, r.action === "reject" ? "failed" : r.action === "approve" ? "posted" : "drafted")} <strong>${esc(r.id)}</strong> <span class="muted">by ${esc(r.by || "someone")} · ${esc(ago(r.at, now))}</span></li>`).join("")}</ul>` : '<p class="muted">No decisions yet.</p>';

  return page("Marketing — Praxikit", `${nav(session)}
<h1>Marketing</h1>${tabs}
<p class="muted">Private status from the marketing repository, drawn from data it already keeps. Each section says when something is not collected yet.</p>
${today}
<h2>Posting board</h2>${board}
<h2>Reach and growth</h2><p class="muted">Followers and views per platform: not collected yet. They appear once a platform's analytics access is set up (build step 5).</p>
<h2>Site traffic and clicks</h2><p class="muted">Tracked-link clicks and Cloudflare Web Analytics: not collected yet (build steps 5 and 6).</p>
<h2>Kit candidates</h2><div class="mk-two"><div>${funnel}</div><div>${trend}</div></div>
<h2>Tokens</h2>${tokenBars}
<h2>Workflows</h2>${wf}
<h2>Decisions</h2><p class="muted">${snap.approvals.total} so far: ${ACTIONS.map((k) => `${snap.approvals.byAction[k]} ${k}`).join(", ")}.</p>${log}`);
}
