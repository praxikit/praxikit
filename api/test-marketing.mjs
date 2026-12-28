#!/usr/bin/env node
// The Marketing page: the write-only ingest endpoint, the cleaning of what arrives, the admin-only page and the drawing.
// Fake GitHub, real SQLite. No network. Run from the repo root: node --no-warnings api/test-marketing.mjs
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import worker from "./src/index.mjs";
import { signToken } from "./src/lib/crypto.mjs";
import { cleanSnapshot, bars, spark } from "./src/lib/marketing.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const failures = [];
const must = (c, m) => { if (!c) failures.push(m); };

const raw = new DatabaseSync(":memory:");
raw.exec(readFileSync(join(here, "schema.sql"), "utf8"));
const D1 = { prepare(sql) { const st = raw.prepare(sql); let args = []; const api = { bind(...a) { args = a; return api; }, async first() { return st.get(...args) ?? null; }, async all() { return { results: st.all(...args) }; }, async run() { const r = st.run(...args); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; } }; return api; } };
const SECRET = "s".repeat(40), TOKEN = "t".repeat(40);
const env = { BASE_URL: "https://admin.example.dev", ORG: "praxikit", TEAM: "maintainers", REPO: "praxikit/praxikit", GITHUB_CLIENT_ID: "cid", GITHUB_CLIENT_SECRET: "csecret", SESSION_SECRET: SECRET, SITE_URL: "https://site.example.dev/praxikit/", DB: D1 };
globalThis.fetch = async () => new Response("{}", { status: 404 });

const call = (path, { method = "GET", cookies = {}, headers: extra = {}, body, e = env } = {}) => {
  const headers = new Headers(extra); const c = Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join("; "); if (c) headers.set("Cookie", c);
  return worker.fetch(new Request(`https://admin.example.dev${path}`, { method, headers, body }), e);
};
const sess = (over) => signToken({ sub: "ratul", id: 111, role: "admin", via: "owner", iat: Date.now() - 60000, exp: Date.now() + 3600000, ...over }, SECRET).then((t) => ({ "__Host-praxikit-session": t }));
const ingest = (obj, { token = TOKEN, e = { ...env, MARKETING_INGEST_TOKEN: TOKEN }, text } = {}) => call("/api/marketing/ingest", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: text ?? JSON.stringify(obj), e });
const snap = (over = {}) => ({
  v: 1, takenAt: new Date(Date.now() - 3600_000).toISOString(),
  workflows: [{ name: "token-watch", state: "success", at: new Date().toISOString(), url: "https://github.com/praxikit/marketing/actions/runs/1" }, { name: "candidate-digest", state: "failure", at: new Date().toISOString(), url: "http://evil.example/x" }],
  tokens: [{ name: "DISPATCH_TOKEN", status: "ok", daysLeft: 82 }, { name: "TELEGRAM_BOT_TOKEN", status: "ok", daysLeft: null }, { name: "CANDIDATE_TOKEN", status: "soon", daysLeft: 9 }],
  approvals: { total: 3, byAction: { approve: 2, skip: 1 }, recent: [{ id: "<script>alert(1)</script>", action: "approve", by: "Ratul", at: new Date().toISOString() }] },
  candidates: { open: 8, announced: 16, skipped: 2, later: 1, approved: 3, risers: 2 },
  posts: [{ reel: "humanizer-2026-12", platform: "threads", state: "drafted" }, { reel: "humanizer-2026-12", platform: "x", state: "manual-ready" }, { reel: "r2", platform: "instagram", state: "posted", url: "https://www.instagram.com/reel/abc/" }],
  secretNote: "must not be stored", ...over,
});

// ---- the ingest endpoint
let r = await ingest(snap(), { e: env });
must(r.status === 503, "ingest answers 503 until the token is configured, got " + r.status);
r = await call("/api/marketing/ingest", { method: "POST", body: "{}", e: { ...env, MARKETING_INGEST_TOKEN: TOKEN } });
must(r.status === 401, "no Authorization header is refused");
r = await ingest(snap(), { token: "x".repeat(40) });
must(r.status === 401, "a wrong token is refused");
r = await ingest(snap(), { e: { ...env, MARKETING_INGEST_TOKEN: "short" } });
must(r.status === 503, "a too-short configured token counts as not configured");
r = await ingest(snap());
must(r.status === 200 && (await r.json()).ok === true, "a good snapshot is stored");
const stored = raw.prepare("SELECT body FROM marketing_snapshots").all();
must(stored.length === 1, "one row stored");
const body = JSON.parse(stored[0].body);
must(!("secretNote" in body), "unknown fields are dropped");
must(body.workflows[1].url === "", "a non-https link is dropped");
must(body.tokens[1].daysLeft === null, "a missing expiry stays null");
must(body.approvals.byAction.approve === 2 && body.approvals.byAction.reject === 0, "approval counts are kept and filled");
r = await ingest(snap({ v: 2 })); must(r.status === 422, "an unknown version is refused (422)");
r = await ingest(null, { text: "not json" }); must(r.status === 400, "bad JSON is refused (400)");
r = await ingest(snap({ takenAt: new Date(Date.now() + 86400000).toISOString() })); must(r.status === 422, "a time in the future is refused");
r = await ingest(null, { text: JSON.stringify(snap({ pad: "x".repeat(210_000) })) }); must(r.status === 413 || r.status === 400, "an oversized body is refused, got " + r.status);
r = await call("/api/marketing/ingest", { method: "POST", headers: { Authorization: `Bearer ${TOKEN}`, "Content-Length": "300000" }, body: "{}", e: { ...env, MARKETING_INGEST_TOKEN: TOKEN } }); must(r.status === 413, "a declared size over the limit is refused");
r = await call("/api/marketing/ingest", { e: { ...env, MARKETING_INGEST_TOKEN: TOKEN } }); must(r.status !== 200, "GET on the ingest address gives nothing away");
// the token is not an admin key
r = await call("/admin/marketing", { headers: { Authorization: `Bearer ${TOKEN}` }, e: { ...env, MARKETING_INGEST_TOKEN: TOKEN } });
must(r.status !== 200 || !(await r.text()).includes("Posting board"), "the ingest token does not open the page");

// ---- cleaning, directly
must(cleanSnapshot({ v: 1, takenAt: "nonsense" }) === null, "an unreadable time is refused");
const c = cleanSnapshot({ v: 1, takenAt: new Date().toISOString(), posts: [{ reel: "a", platform: "myspace", state: "posted" }, { reel: "a", platform: "x", state: "weird" }, { reel: "a", platform: "x", state: "posted" }], tokens: [{ name: "N", status: "nope", daysLeft: "9" }] });
must(c.posts.length === 1 && c.tokens[0].status === "unchecked" && c.tokens[0].daysLeft === null, "unknown platforms and states are dropped, unknown token status becomes unchecked");
must(cleanSnapshot({ v: 1, takenAt: new Date().toISOString(), workflows: Array.from({ length: 500 }, (_, i) => ({ name: "w" + i, state: "success" })) }).workflows.length === 40, "lists are capped");

// ---- the page
r = await call("/admin/marketing");
must(r.status === 200 && (await r.text()).toLowerCase().includes("sign in"), "signed out: the sign-in page, not the data");
const user = await sess({ role: "user" });
r = await call("/admin/marketing", { cookies: user }); const t0 = await r.text();
must(!t0.includes("Posting board") && !t0.includes("DISPATCH_TOKEN"), "a signed-in non-maintainer sees no data");
const admin = await sess({});
r = await call("/admin/marketing", { cookies: admin }); const html = await r.text();
must(r.status === 200, "an admin gets the page");
for (const want of ["Posting board", "Next token expiry", "CANDIDATE_TOKEN", "humanizer-2026-12", "manual-ready", "Kit candidates", "needs attention", "candidate-digest"]) must(html.includes(want), "the page shows: " + want);
must(!html.includes("<script>alert(1)"), "text from the snapshot is escaped");
must(html.includes("&lt;script&gt;alert(1)"), "the escaped text is still shown");
must(!/evil/.test(html), "the dropped link is not rendered");
must(html.includes('href="https://www.instagram.com/reel/abc/"'), "an https post link is rendered");
must((html.match(/<script\b/gi) ?? []).length === (html.match(/<script\b[^>]*\ssrc=/gi) ?? []).length, "no inline script on the page (every script tag loads a file)");
must(!/\sstyle="/i.test(html.replace(/<(html|body)[^>]*>/gi, "")) , "no inline style attributes (the page's security policy forbids them)");
must(r.headers.get("Cache-Control") === "no-store" && /frame-ancestors 'none'/.test(r.headers.get("Content-Security-Policy") ?? ""), "private page headers");
must(html.includes('href="/admin/marketing"'), "the tab is on the page");
r = await call("/admin", { cookies: admin }); must((await r.text()).includes('href="/admin/marketing"'), "the tab is on the main admin page");

// trend with two snapshots, and pruning
await ingest(snap({ takenAt: new Date(Date.now() - 2 * 86400000).toISOString(), candidates: { open: 5 } }));
r = await call("/admin/marketing", { cookies: admin }); const h2 = await r.text();
must(h2.includes("<polyline"), "two snapshots draw a trend line");
await ingest(snap({ takenAt: new Date(Date.now() - 100 * 86400000).toISOString() }));
await ingest(snap());
must(raw.prepare("SELECT COUNT(*) n FROM marketing_snapshots WHERE taken_at < ?").get(new Date(Date.now() - 91 * 86400000).toISOString()).n === 0, "snapshots older than 90 days are pruned");

// an empty database
raw.exec("DELETE FROM marketing_snapshots");
r = await call("/admin/marketing", { cookies: admin }); must((await r.text()).includes("No status has arrived yet"), "an empty database says so");

// drawing helpers
must(bars([{ label: "a", value: 5 }], { title: "t" }).includes("<svg") && bars([{ label: "a", value: 0 }], { title: "t" }).includes('width="0.0"'), "bars draw, a zero value is a zero-width bar");
must(spark([1], "t").includes("second daily snapshot") && spark([1, 3, 2], "t").includes("polyline"), "spark needs two points");

if (failures.length) { console.error(failures.map((f) => "FAIL " + f).join("\n")); process.exit(1); }
console.log("ok: the ingest endpoint takes only the write-only token, cleans every field, and the Marketing page is for maintainers, escaped and script-free");
