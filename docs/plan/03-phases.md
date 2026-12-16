# Phases — praxikit

Status: ⬜ not started · 🟨 in progress · ✅ passed (date) · ⛔ blocked (why).

## Phase 0 — monorepo restructure ✅ (2026-11-14; install smoke test still owed)
**Goal:** `praxikit/praxikit` holds Keel under `kits/keel/`, installs from the new name, history kept.
**Files:** repo root, `.claude-plugin/marketplace.json`, `kits/keel/**` (moved), `.github/workflows/check.yml`, `CLAUDE.md`, `PRAXIKIT.md`, `README.md`.
**Tasks:** (Lead, needs owner OK) rename the GitHub repo; move `.git` to the workspace root; `git mv` keel content into `kits/keel/`; point the marketplace `source` at `./kits/keel/plugin`; update CI paths and docs; one commit.
**Checks:** `claude plugin validate ./kits/keel/plugin` passes; CI green; `git log` still shows the three original commits; smoke test: `/plugin marketplace add praxikit/praxikit` then `/plugin install keel@praxikit`.
**Security:** no secrets moved; confirm `.gitignore` before the first commit at the root.

## Phase 1 — kit manifest, versioning, release ✅ (2026-11-14)
**Goal:** every kit is described by `kit.json`; a change without a version bump fails CI; releases are tagged.
**Files:** `schema/kit.schema.json`, `kits/*/kit.json`, `kits/*/CHANGELOG.md`, `scripts/check-kits.mjs`, `.github/workflows/{check,release}.yml`.
**Checks:** a bad `kit.json` fails the script; editing a kit file without bumping `version` fails CI; a tag `keel-v0.1.1` creates a release.

## Phase 2 — catalog site ✅ (2026-11-14, live at praxikit.github.io/praxikit/)
**Goal:** a static page on Pages listing Built by praxikit (by category) and Recommended.
**Files:** `site/build.mjs`, `site/templates/*`, `site/recommended.json`, `site/styles.css`, `.github/workflows/pages.yml`.
**Checks:** build output has a page per kit and one per category; every manifest string is HTML-escaped (test with `<script>` in a promise); external links carry `rel="noopener noreferrer"`; page works at 375px width and in dark mode; `versions.json` matches the manifests; the site loads at `praxikit.github.io/praxikit/`.

## Phase 3 — Keel v0.2 ✅ (2026-11-14; adapters tested on a real project and install smoke test still owed)
**Goal:** the roadmap items in `why-keel.md` v2.
**Files:** `kits/keel/plugin/**`, `kits/keel/docs/**`.
**Tasks:** drift hook (warn once per session on edits outside the phase's files); `/keel:security` skill + CI template; configurable tiers (models set in one place instead of per-agent frontmatter); record the install smoke test; bump to 0.2.0 with changelog.
**Checks:** one warning per session outside the phase list, none inside; `actionlint` passes on the security template; `claude plugin validate` passes.

## Phase 4 — platform ✅ (2026-11-15 to 2026-11-22; recorded after the fact on 2026-12-14)
Built beyond the original brief: Cloudflare Worker and D1 app, GitHub sign-in, submission and scan pipeline, approve, edit and remove workflows, drift job, accounts and collections, votes, notes, requests, contributors, praxikit.com, security pass (2026-11-17), design passes, speed work. Details in `05-progress.md` and `api/README.md`.
**Not verified live:** Keel's hooks in a fresh install of 0.7.0; the team-member sign-in with a second real account; Worker CPU headroom on large repos.

## Phase 5 — reliable and bug-free ⬜ (next; owner approved the direction 2026-12-14)
**Goal:** nothing known is broken, and what is claimed is proven live.
**Tasks:** read the Worker, scanner, listings scripts and site generator for bugs; add a post-deploy smoke test (key pages 200, `/api/me`, `/healthz`, search index); a scheduled health check that alerts on a failed scheduled run; split `api/src/index.mjs` into modules; clear the stale Dependabot PRs (four are over four weeks old); tag and release keel 0.6.2 and 0.7.0; the live checks above, written into the progress log.
**Checks:** all suites in `check.yml` green; smoke test green after a deploy; a fresh install of every kit exercised and logged.

## Phase 6 — install like a package manager ✅ (agent prompts, clean-install tests, installFor, README-extracted configs, /i/ install pages and INSTALLED.md all done)
**Goal:** every kit page gives a ready-to-copy install command or prompt per agent (Claude Code, Cursor, Codex, Gemini CLI, others), and a copy-all path for a collection.
**Tasks:** extend `installBy` (kit.json and listings) to cover each agent and kind; generate a "paste this prompt into your agent" variant; a way to list what you installed and update it; keep the not-endorsed caveat on third-party kits.
**Checks:** the copied commands are tested in a clean environment per agent; the schema validates them. Our own kits are tested by `scripts/install-test.mjs` (workflow `install-test`); third-party listings are not installed by us, only scanned and read.

## Catalogue growth 🔶 (finder and review cards built; see `07-catalogue-growth.md`)
**Goal:** about 150 read kits across every kind before marketing starts.

## Phase 7 — reach 🔶 (share images, titles and descriptions, contributor docs done; Search Console, directories and Lighthouse check to do)
**Goal:** praxikit.com is found and shared.
**Tasks:** per-kit titles, descriptions and share images; sitemap and structured data already exist, so verify them in Search Console; submit to relevant directories; contributor docs. Social marketing automation is Phase 8.
**Checks:** pages indexed; Lighthouse stays at or above its 2026-11-16 scores.

## Phase 8 — marketing pipeline ⬜ (after Phases 5 and 6)
Themed reels generated from the catalogue, comment keyword to kit link, a coverage tracker, staged autonomy. Brief and critique: `06-marketing.md`. Starts with design options for the owner to choose from.

## Later ⬜
CLI for non-plugin kits; second approver; sponsor link. Each goes through the critique gate first.
