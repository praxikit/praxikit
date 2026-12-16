#!/usr/bin/env node
// Progress of a listing change: where a run is, what the page shows, and that nothing from GitHub can become markup.
// Fake GitHub, no network. Run from the repo root: node --no-warnings api/test-progress.mjs
import { stageOf, changeRuns, inFlight } from "./src/lib/publish.mjs";
import { updatesPage, listingsPage, progressPanel, withRefresh } from "./src/lib/html.mjs";

const failures = [];
const must = (c, m) => { if (!c) failures.push(m); };
const NOW = Date.parse("2026-12-16T12:00:00Z");
const iso = (min) => new Date(NOW - min * 60_000).toISOString();
const run = (o) => ({ id: 1, path: ".github/workflows/update-listing.yml", display_title: "update https://github.com/microsoft/playwright-mcp", status: "completed", conclusion: "success", created_at: iso(5), updated_at: iso(4), ...o });
const deploy = (o) => ({ id: 2, path: ".github/workflows/deploy.yml", display_title: "deploy", status: "completed", conclusion: "success", created_at: iso(3), updated_at: iso(2), ...o });

// stages
must(stageOf(run({ status: "queued", conclusion: null }), [], NOW).state === "waiting", "a queued run is waiting");
must(stageOf(run({ status: "in_progress", conclusion: null }), [], NOW).state === "working", "a running job is working");
must(stageOf(run({ conclusion: "failure" }), [deploy()], NOW).state === "failed" && /nothing was changed/i.test(stageOf(run({ conclusion: "failure" }), [], NOW).text), "a failed run says nothing was changed");
must(stageOf(run({ conclusion: "cancelled" }), [], NOW).state === "failed", "a cancelled run is not done");
must(stageOf(run({ updated_at: iso(1) }), [], NOW).state === "deploying" && stageOf(run({ updated_at: iso(1) }), [], NOW).step === 2, "just finished with no deploy yet: waiting for the redeploy");
must(stageOf(run({ updated_at: iso(30) }), [], NOW).state === "done", "finished long ago with no deploy: done (the site redeploys only when needed)");
must(stageOf(run(), [deploy({ status: "in_progress", conclusion: null })], NOW).state === "deploying", "a deploy in progress means redeploying");
must(stageOf(run(), [deploy()], NOW).state === "done" && stageOf(run(), [deploy()], NOW).step === 3, "a finished deploy after the change means done");
must(stageOf(run(), [deploy({ conclusion: "failure" })], NOW).state === "failed", "a failed redeploy is reported");
must(stageOf(run({ updated_at: iso(1) }), [deploy({ created_at: iso(60), updated_at: iso(59) })], NOW).state === "deploying", "an older deploy does not count as this change's redeploy");

// reading GitHub
const env = { REPO: "praxikit/praxikit", GITHUB_DISPATCH_TOKEN: "tok" };
const feed = (runs) => { globalThis.fetch = async () => new Response(JSON.stringify({ workflow_runs: runs }), { status: 200 }); };
feed([run({ id: 11 }), deploy(), run({ id: 12, path: ".github/workflows/edit-listing.yml", display_title: "edit https://github.com/a/b", created_at: iso(20), updated_at: iso(19) }),
  run({ id: 13, path: ".github/workflows/approve-submission.yml", display_title: "approve #7", created_at: iso(40), updated_at: iso(39) }),
  run({ id: 14, display_title: "update-listing", created_at: iso(6) }), // an older run with no run name is not shown
  run({ id: 15, display_title: "update https://evil.example/x/y" }), run({ id: 16, display_title: "update https://github.com/a/b\n<script>" }),
  run({ id: 17, created_at: iso(60 * 8), updated_at: iso(60 * 8 - 1) })]);
const seen = await changeRuns(env, NOW);
must(seen.length === 3 && seen.map((r) => r.verb).join() === "Update,Edit,Approve", `three recent changes in order, others ignored (got ${seen.map((r) => r.verb)})`);
must(seen[0].target === "https://github.com/microsoft/playwright-mcp" && seen[2].target === "#7", "targets are the repository link or the submission number");
must(seen.every((r) => r.url.startsWith("https://github.com/praxikit/praxikit/actions/runs/")), "details links go to the run on GitHub");
must((await changeRuns({ REPO: "a/b" }, NOW)).length === 0, "no token, no progress list");
globalThis.fetch = async () => { throw new Error("offline"); };
must((await changeRuns(env, NOW)).length === 0, "GitHub unreachable gives an empty list, not an error");
globalThis.fetch = async () => new Response("no", { status: 403 });
must((await changeRuns(env, NOW)).length === 0, "a refusal gives an empty list");
must(inFlight({ state: "waiting" }) && inFlight({ state: "deploying" }) && !inFlight({ state: "done" }) && !inFlight({ state: "failed" }), "in flight means waiting, working or deploying");

// the page
const hostile = [{ verb: "Update", target: "https://github.com/a/<img src=x onerror=1>", url: "https://github.com/praxikit/praxikit/actions/runs/9", state: "working", step: 1, text: "Scanning <b>x</b>" }];
const panel = progressPanel(hostile);
must(!panel.includes("<img") && !panel.includes("<b>") && panel.includes("&lt;"), "the progress list escapes everything it shows");
must(progressPanel([]) === "" && progressPanel(undefined) === "", "nothing in flight shows no panel");
must((progressPanel(seen).match(/<i class="done">/g) ?? []).length >= 3 && /class="steps" aria-hidden="true"/.test(progressPanel(seen)), "each change shows four steps, decorative to screen readers (the words carry the meaning)");
const rows = [{ name: "Playwright MCP", kind: "mcp", url: "https://github.com/microsoft/playwright-mcp", commit: "a".repeat(40), latest: "b".repeat(40) }];
const base = { session: { sub: "ratul", role: "admin" }, rows, quiet: 0, error: "", flash: "", canPublish: true };
const idle = updatesPage({ ...base, runs: [] }), working = updatesPage({ ...base, runs: [{ ...hostile[0], target: "https://github.com/microsoft/playwright-mcp", state: "working" }] });
must(/Update to/.test(idle) && /<button type="submit"/.test(idle), "an idle update row has its Update button");
must(!/Update to/.test(working) && /Update in progress/.test(working) && /Recent changes/.test(working), "while an update runs its row shows progress instead of the button, so it cannot be sent twice");
must(/Recent changes/.test(listingsPage({ session: base.session, listings: [], error: "", flash: "", canPublish: true, runs: seen })), "the live listings page shows progress too");
must(/<meta http-equiv="refresh" content="8;url=\/admin\/updates">/.test(withRefresh("<html><head></head></html>", "/admin/updates")), "the refresh drops the one-time message from the address");

if (failures.length) { console.error(failures.map((f) => "FAIL " + f).join("\n")); process.exit(1); }
console.log("ok: a listing change shows where it is (waiting, working, redeploying, done or failed), from the runs on GitHub, escaped, and an update in flight cannot be sent twice");
