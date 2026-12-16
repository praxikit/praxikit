# Progress — praxikit

## 2026-11-14 — Phase 0 done, Phase 1 built
- Phase 0: repo renamed `praxikit/praxikit`; Keel moved to `kits/keel/`; fixed skills reading `../../method` outside the plugin (now `plugin/method`); keel 0.1.1. CI green on fa23166.
- Phase 1: `schema/kit.schema.json`, `kits/keel/kit.json`, `kits/keel/CHANGELOG.md`, `scripts/check-kits.mjs`, `check.yml` (validate + version-bump), `release.yml` (tag `<kit>-vX.Y.Z` -> release with CHANGELOG notes).
- Checks run locally (scratch copy for the negative cases):
  ```
  valid repo                      -> ok: 1 kit(s) valid
  shipped file changed, no bump   -> FAIL keel: shipped files changed ... version is still 0.1.1 (exit 1)
  docs-only change                -> ok (exit 0)
  bad kind / bad semver           -> FAIL x3 (exit 1)
  ```
- Open: install smoke test (`/plugin marketplace add praxikit/praxikit`) still to be run by the owner.

## 2026-11-14 — Phase 2 live, Phase 3 built
- Phase 2: catalog live at https://praxikit.github.io/praxikit/ (all pages 200; site test passes hostile-input check).
- Phase 3 (keel 0.2.0): drift hook, `/keel:security` + `templates/ci/security.yml`, `tiers.json` with CI check.
- Checks:
  ```
  node kits/keel/tests/drift.test.mjs -> ok (warns once per session outside Files; silent inside; garbage/no plan silent)
  node scripts/check-kits.mjs         -> ok; builder model changed to opus in a scratch copy -> FAIL (tier mismatch)
  claude plugin validate              -> Validation passed
  CI: actionlint v1.7.7 (sha256-verified) on workflows + security template -> passed after moving the release-notes script out of inline shell
  ```
- Not done: `/keel:security` run on a real repo; Cursor adapter used on a real project; install smoke test.

## 2026-11-15 — install smoke test (owner-run), partial
- Owner installed `keel@praxikit` from GitHub (settings show the marketplace as `praxikit/praxikit`), ran `/keel:plan a small CLI that converts markdown to HTML` in an empty folder.
- Result: `docs/plan/` with six files; `00-brief.md` and `01-critique.md` were filled (critique ~10 KB with sources and a list of edits the plan needs). `02-decisions.md`, `03-phases.md`, `04-security.md`, `05-progress.md` are still the templates: the run stopped at the critique gate awaiting the owner's decision. This is the path fix working: the skill read method/templates from inside the installed plugin.
- First attempts failed with `API Error: 400 Invalid effort level` and a `UserPromptSubmit` timeout: neither is Keel (Keel registers no such hook and sets no effort). Resolved by the owner.
- Not yet confirmed in a live session: the drift hook warning and the model-required hook refusal (steps 6 and 7).
- To do: remove "smoke test not recorded" from `kits/keel/kit.json` limits in the next release (0.2.1).

## 2026-11-15 — Keel 0.3.0 built (For you / Task list, cost footer, model settings)
- Added: SessionStart hook (standing response format), Stop hook (one-line token and cost footer, sub-agents included), `/keel:cost`, `/keel:settings`, `prices.json` (sourced from platform.claude.com pricing page, 2026-11-15), `defaults.json`, `.keel/config.json` overrides.
- Findings that shaped it: transcripts repeat a message once per content block (de-dupe by message id); sub-agent usage is in `<session>/subagents/*.jsonl`; Claude Code's own `cost-state` entries are too sparse to use per prompt.
- Cross-check against the app: an earlier `cost-state` snapshot of this session showed $2.80 for 11.4M cache-read / 74k out / 227k 1h cache-write tokens; the same tokens at Sonnet 5.5 list prices = $2.795.
- Checks run locally: `cost.test.mjs` ok (exact dollars for dedupe, Haiku long tier, sub-agent, unpriced model, config switches); drift and site tests ok; `claude plugin validate` passed; `check-kits` ok. The checker caught an unescaped-quote JSON error in `tiers.json` before commit.
- Not yet verified live: the Stop footer and SessionStart rules inside a fresh installed session (needs 0.3.0 installed).

## 2026-11-15 — Keel 0.3.0 seen live; 0.3.1 layout fixes
- Owner's installed 0.3.0 (screenshots): the cost footer printed after a prompt; For you and Task list appeared on their own for a multi-step request and not for a one-line request (automatic, nothing to enable).
- Found: task marks ⬜ drew as empty boxes in the owner's terminal; reply layout varied; footer wrapped to two lines. Claude Code prefixes hook output with "Stop says:", which Keel cannot remove.
- 0.3.1: fixed layout (result, ### For you, ### Task list), ASCII marks by default (emoji optional), shorter footer. Tests updated and passing.

## 2026-11-15 — Keel 0.4.0
- Added `/keel:status` (phases, current checks, open decisions, last entry, cost) and the done-check Stop hook (warns when non-doc files changed and no check-like command ran after). Both covered by `tests/status.test.mjs`, wired into CI. Not yet seen live in a fresh install.

## 2026-11-15 — Keel 0.5.0
- Added the budget guard (`budget.prompt` / `budget.session` caps, footer warns, never blocks) and cost per phase (`phase-cost.mjs`, ledger in `.keel/ledger.json`, called by `/keel:verify`). Covered by `cost.test.mjs` and `status.test.mjs`. Not yet seen live in a fresh install.

## 2026-11-15 — Catalog redesign
- Rebuilt the site: brand shown as "Praxikit", hero with copy-to-clipboard install steps and stats, wide feature card (search and filters appear from 4 kits), What's new feed from changelogs, How it works, kit pages with install panel, skill/agent tiles, limits and a changelog timeline, dark mode toggle, 404 page, skip link, reduced-motion. Site test now proves the only scripts are ours and covers both layouts. Checked in the browser at desktop and 375px, no horizontal overflow. Package and org slugs stay lowercase.

## 2026-11-15 — Catalog: up-to-date checker, what you'll see, install tabs (Keel 0.5.1)
- Home page and kit pages gained "Am I up to date?" (pick the installed version, see only the releases since, from the changelog; no backend), kit pages gained "What you'll see" (examples), "What it does on your machine" (hooks listed from hooks.json, reads/writes/network declared in kit.json) and install tabs for Claude Code, Cursor and Codex. New optional kit.json fields: `installBy`, `preview`, `access` (schema and check-kits updated). A Keel test now proves its scripts contain no network or child-process code, since the page says so. Fixed a mobile overflow on the wide kit card. Keel bumped to 0.5.1 (manifest only; plugin behaviour unchanged).

## 2026-11-15 — Catalog polish, feed, build checks, issue forms (Keel 0.6.0)
- Page rewrite: plainer look (no gradients, pills, stat row or hover lift), container grows with the window (1180 to 1960 px), two-column hero with a real output sample, "Updates" merges the version checker and latest releases, FAQ, submit section. Release feed (`feed.xml`, Atom). Kit pages show "Build checks" computed at build time (manifest, changelog, plugin version, no network code in scripts, licence, tests), failing checks shown as failing, labelled not a security audit.
- The version checker cannot read installed plugins (a web page cannot). It now accepts pasted `claude plugin list` output and `?kit=&v=` links; Keel 0.6.0's `/keel:status` prints that link with the installed version.
- Issue forms `suggest-kit.yml` and `recommend.yml` replace blank issues for submissions. Automated scanning of submitted repos is NOT built yet; the Recommended list is still empty and every entry would be read by a person. Pay-to-list was advised against.

## 2026-11-15 — Submission checker
- Added `scripts/check-submission.mjs` and the `submission-check` workflow. On an issue labelled `submission` or `recommendation` it reads (never runs or installs) the linked public github.com repository at one commit and comments: licence, secret-like strings (values never printed), hooks and install scripts, network access, process execution, binaries (by extension and magic bytes), obfuscation and hidden instructions. Labels: `no-flags-found`, `checks-flagged`, `checks-failed`, `needs-manual-review` (never "clean" or "safe"). Nothing is listed automatically; a person reads the source and the listing is pinned to the reviewed commit.
- Critic findings applied: allowlist sanitiser for anything from the repo or issue, clone hardening (no symlinks, no hooks, no submodules, size precheck, timeout), label names that do not claim safety, per-issue concurrency and timeout, CODEOWNERS on the scanner and workflows. Not done: per-author rate limiting, re-running the scan automatically when a maintainer lists a kit.
- Smoke test: ran against praxikit/praxikit itself (flagged, as expected: hooks, regex lines that look like network and process code). Workflow itself not yet run on a real issue.

## 2026-11-15 — Catalog split into routes (Keel 0.6.1)
- The one long page is now routes: Home (hero, three featured kits with View all, browse-by-type tiles, latest releases, recommended teaser, submit band, FAQ), `/kits/` (all, search from 4 kits, type navigation), `/kits/plugins|skills|mcp|other/`, `/updates/` (version checker and releases), `/recommended/`, `/submit/`. Empty types say so and point to Submit. Old `/?kit=&v=` links redirect to `/updates/`. Keel 0.6.1 prints the new link.
- Live test of the submission workflow: issue #1 (octocat/Hello-World) got one comment and `checks-failed` (no licence, no kit files), the edit re-run updated the same comment. Closed.

## 2026-11-15 — Catalogue home made kit-neutral
- Home no longer features Keel: new hero (what the catalogue is, add the marketplace, Browse and Submit buttons, browse-by-type list), Featured kits as plain cards with an explicit "View details", no latest-releases block (it belongs on Updates). Update checker also accepts `claude plugin list --json`. Facts checked in the docs: installs are recorded in `~/.claude/plugins/installed_plugins.json` (format not documented as stable), `claude plugin list --json` exists, auto-update is per marketplace (`/plugin` > Marketplaces, or `autoUpdate` in `extraKnownMarketplaces`), off by default for third-party marketplaces, and no web page can read installed plugins.

## 2026-11-15 — Approve, reject and admin-add flow
- `site/listings.json` replaces `recommended.json`; entries are `community` or `recommended`, pinned to the reviewed commit with the check result, validated by `site/listings.mjs` (the build refuses a bad entry). Community and recommended listings appear on the kit and type pages with a "not built by Praxikit" label; the Recommended page shows only recommended ones.
- Workflows: `listing-review` (owner adds label `approved` or `rejected` to an issue; only write-access users obeyed; scan job read-only, publish job validates again, commits to main, redeploys Pages and closes the issue) and `add-listing` (Actions form for the owner, direct publish after the same scan). Failed checks block approval; the admin form has an explicit allow-failed box. Guide: `docs/admin.md`.
- Not done: live end-to-end publish (needs a real entry); per-author rate limit; automatic re-scan of listed kits when they change.

## 2026-11-15 — pitch-panel 0.1.0 (our own idea-grilling skill)
- Instead of listing the licence-less third-party skill, wrote our own from scratch: `/pitch-panel:grill`, five seats (customer, money, build, reach, operations), cross-examination, verdict (Go / Go if / Stop), three conditions, one cheap test with the pass bar stated first. Named `pitch-panel` to avoid a third-party brand name. Packaged as a plugin (so updates arrive through the marketplace) with `kind: skill`, which now counts as a plugin for the manifest, marketplace and trust checks whenever it ships `plugin/.claude-plugin/plugin.json`. No scripts, hooks or network code; a test enforces that.
- The quriousprof/sharktank skill is not listed: no licence file. Could still be recommended by the owner with `allow failed` if wanted.

## 2026-11-15 — Policy, reports and removals
- Added `/policy/` (what a listing means, how to report, what happens, honest limits: one maintainer, aims not service levels), the **Report a listing** issue form, GitHub private vulnerability reporting for malicious code and leaked secrets (enabled on the repo), the owner-only **Remove listing** workflow and the public log `docs/removals.md`. Footer and submit page link to the policy. The pitch-panel run on Praxikit named a policy and a second approver as conditions; the policy is done, the second approver is not.

## 2026-11-15 — pitch-panel 0.2.0 (six seats)
- Upgraded to CTO, CMO, COO, PM, CFO and a devil's advocate (written in our own words; the role titles are generic). Adds claim tagging, 1 to 5 scores, an assumption ledger, hidden-assumption list, kill triggers, a coverage check, bottom-up market sizing, and one pass as the default (deep mode only on request, cost stated, after the five-seat trial used about 57k tokens per sub-agent). Not run live in its six-seat form yet; the test checks the file's structure, not the quality of an answer.

## 2026-11-15 — First six-seat run (on Praxikit) and what it exposed
- Ran `/pitch-panel:grill` (one pass) on Praxikit. Verdict Go if (17/25): CTO 4, CMO 2 (Pass), COO 3, PM 2, CFO 3. The devil's advocate found something no earlier review did: listings show the reviewed commit, but installs follow the author's latest version, so the reviewed commit can give false assurance.
- Fixed the same day: policy and every outside listing card now say installs follow the author's latest version (pitch-panel 0.2.1 also fixes the score total, out of 25 not 30, and the Go rule, which counted six voters when only five vote). Not built: a scheduled check that marks a listing "changed since review" when the repository's latest commit differs from the reviewed one.

## 2026-11-15 — "Changed since review" check
- Built the check the devil's advocate asked for: `listing-drift` workflow (daily + on demand) compares each listing's reviewed commit with its repository's default branch through the GitHub API (no cloning), writes `site/drift.json` only when a status changes, and the site shows "Changed since review" with a compare link, or "Repository not reachable". Transient failures keep the previous status. **Add listing** gained a `replace` option to record a re-review (it then re-runs the check).
- Limits: it says the code changed, not whether the change is bad; active repositories will show "changed" quickly; it uses `compare/<reviewed>...HEAD` links that I have not opened on github.com for a changed case.

## 2026-11-15 — Admin app, phase 1 (sign-in)
- Added `api/` (Cloudflare Worker, no dependencies): GitHub OAuth sign-in with a random state cookie, a fixed redirect URI, and the minimal scopes `read:user read:org`. The token is used once to read the user and their org role and `maintainers` team membership, then dropped. Access = active org owner or `maintainers` team member; sessions are signed (HMAC), stateless, four hours, in `__Host-` HttpOnly Secure SameSite=Lax cookies; logout is POST with an Origin check; pages have no scripts and a strict CSP; read-only queue from the existing issue forms.
- `node api/test.mjs` drives the whole flow against a fake GitHub (owner, team member, plain member, outsider, pending invite, wrong org, forged/expired/tampered sessions, CSRF on logout, escaping, token and secret never in a response). Wired into CI.
- NOT done and NOT tested live: it is not deployed. The owner must create the `maintainers` team, the GitHub OAuth App and the Cloudflare deployment (steps in `api/README.md`), then check the real GitHub org/team responses. The assumption most likely to need adjusting is the exact behaviour of `/user/memberships/orgs/{org}` and `/user/teams` for an org with third-party app restrictions.

## 2026-11-15 — Admin app deployed (not yet signed in)
- Deployed `praxikit-admin` to Cloudflare Workers; `/healthz` answers ok. `BASE_URL` and the public OAuth client id are in `api/wrangler.toml`; the client secret and session secret are set only in Cloudflare with `wrangler secret put`. The `maintainers` team exists in the org. The first deploy attempt exposed a Cloudflare token in a pasted terminal screen; it was revoked, and a short-lived replacement was used. Corporate TLS inspection needed `NODE_OPTIONS=--use-system-ca`.
- Still to do: set the two secrets, redeploy with the client id, first real sign-in, delete the placeholder worker and the API token.

## 2026-11-15 — Admin app phase 1 verified live
- First real sign-in worked: `@royal-programmer` was recognised as an owner of `praxikit` and saw the admin page (maintainer badge, "owner of praxikit", empty waiting list, shortcuts). Verified for the owner path only. The team-member path and the "signed in but no access" path are covered by `api/test.mjs` against a fake GitHub but have not been exercised with a real second account.
- Left to the owner: delete the placeholder worker `raspy-rain-a9c7`, delete the Cloudflare API token used for the deploy (it expires on its own after 7 days), consider requiring two-factor for the org.

## 2026-11-15 — Admin app phase 2 (submit form), built and tested, not deployed
- `/submit` (sign in with GitHub, read:user only), repo-link-only form, server-side lookup of owner, licence, latest commit, tree (kind guess) and README (plain-text excerpt, never rendered), author vs recommender decided by GitHub identity (owner or public org member = community), quick checks (licence, recognisable contents, repository state), submissions in D1 (schema.sql, unique pending index, bound statements), `/mine`, admin queue and detail pages. Limits: 5 per person per day (30 for maintainers), one pending per repo, refused if already listed. The full read-only code scan stays in GitHub Actions and runs at approval (phase 3): the free Worker plan has too little CPU time to scan inside the app.
- `node --no-warnings api/test-submit.mjs` (fake GitHub, real SQLite via node:sqlite) in CI. Not run against the real GitHub or D1 yet. Needs the owner to create the D1 database, apply the schema, add the binding and (advised) a read-only token. Unverified: Worker CPU-time headroom for large repo trees on the free plan.

## 2026-11-15 — Live test of phase 2 found two bugs (fixed)
- The submit form posted from the real browser was refused: with `Referrer-Policy: no-referrer` browsers send `Origin: null` on same-origin form posts, so the Origin check failed. Fixed by using `Referrer-Policy: same-origin` and also accepting a missing or null Origin when `Sec-Fetch-Site: same-origin` (a header a web page cannot set). The fake-browser tests had always sent a proper Origin, so they could not catch it; the new tests send `Origin: null`.
- The form looked unstyled: the stylesheet is cached for an hour and the new rules were not picked up. The stylesheet address now carries a hash of its content.

## 2026-11-15 — Admin app phase 3a (approve, reject, direct publish), built and tested, not deployed
- Detail page: approve (name, type, card text editable; the maintainer's confirmed values are what get listed) and reject (reason shown to the submitter on /mine). Approving is one atomic database step; the app then starts the `approve-submission` workflow with a dedicated token that can only run workflows (fine-grained, Actions read/write on the one repo). The workflow re-scans, validates and commits; a failed scan blocks and there is no allow-failed path. The app follows the run (display title `approve #N`) and shows Publishing, Listed or Blocked, with retry. Maintainer submissions publish directly, or are held. Sessions now carry `iat`; approve, reject, retry and direct publish need a sign-in under 30 minutes old (the role is only re-read at sign-in).
- `node --no-warnings api/test-approve.mjs` (fake GitHub with dispatch and run status, real SQLite) in CI. Not run against the real GitHub or D1. Needs: migration `api/migrations/0002_publish.sql` on the live database, the `GITHUB_DISPATCH_TOKEN` secret, a redeploy. Open: removal, re-review and drift lists in the app (phase 3b), and pointing the public site at the new form (phase 4).

## 2026-11-15 — Admin app phase 3b: checks before approval (built and tested, not deployed)
- Found on the first live approval: the scan ran after the decision, so a flagged repository (marketingskills: 145 network and 309 exec lines, mostly in docs, a .pyc file, a long test line) was published without the maintainer seeing the flags. Fixed: a `scan-submission` workflow ("scan #N", result in the result job's name) run from the submission page; Approve unlocks only after it; a flagged result needs a "read the report" tick; the approval is pinned to the scanned commit (the approve workflow refuses if the repository moved); a failed or unreadable scan cannot be approved; direct publishing by a maintainer requires a result with nothing to look at, and a blocked one can go "back to review".
- Scan report made quieter: code, agent-instruction files and docs are counted separately (docs mentions are noted, not flagged); credential-looking strings in test or example files are a flag, provider-shaped keys always fail, obvious placeholders are ignored. Scanning praxikit/praxikit itself gave 'Fail' on a fake test token before this, now a flag.
- Needs the owner: migration `api/migrations/0003_scan.sql` and a redeploy. Not run against the real GitHub or D1 yet. Still to do: remove, re-review and drift lists in the app, then pointing the public site at the new form.

## 2026-11-16 — "Recommended" replaced by My picks and Listed
- Decision (owner): the word Recommended claimed more than was true (two listings got it without being used). The catalogue now has Built by Praxikit, **My picks** (kits the owner uses, with a one-line note on how; a tick on the approve form, validated: a pick needs a note, a note needs a pick) and **Listed** (scanned and read, not endorsed). Who put it forward stays as small context. New `/picks/` page; `/recommended/` redirects to it; navigation, home page, policy and submit copy updated; the issue form is now "Suggest someone else's kit". The two existing listings (Playwright MCP, marketingskills) are now plain Listed until the owner says they use them.
- Needs the owner: migration `api/migrations/0004_picks.sql` and a redeploy of the app.
- CI caught that the approve workflow had 12 manually-started inputs and the pinned actionlint allows 10. Fixed by deriving two of them (a non-empty `note` marks a pick; an empty `expected_commit` means clean-only), and `scripts/listings.test.mjs` now counts inputs on every workflow so the limit shows up locally.

## 2026-11-16 — Logo, tags, search, a submit form on the site
- **Logo**: six blocks assembled into a P with one amber block set apart (the kits, and the one the owner picked). Favicon and `logo.svg` come from the same source in `site/build.mjs`.
- **Tags**: on listings and built kits (`tags`), validated the same way in the site and the app; the approve form pre-fills them from GitHub topics; cards show at most two rows; `/tags/` and `/tags/<tag>/` pages; a tag row on `/kits/`.
- **Search**: `search-index.json` (kits, skills and commands, picks, listed, tags, pages) matched in the browser; header box with suggestions, `/` shortcut, `/search/` page. Results are built with `textContent` only.
- **Submit**: the site's Submit page is a form that hands the link to the app; the app prefills it and carries it through sign-in. A muted GitHub-issue fallback stays.
- **Scanner**: the "disable the sandbox" phrase now counts only in files that instruct an agent, so a README documenting a flag is no longer flagged.
- Needs the owner: migrations `0004` (if not yet) and `0005`, then `npx wrangler deploy`. Approving from the app fails between the push and the redeploy.

## 2026-11-16 — Manage live listings in the app
- Owner decisions: collections start private; the app stays on Cloudflare D1 (no Supabase: a second database and auth system for no gain at this size); Google sign-in later only if people ask. Order: listing management, then accounts and privacy (note, delete-my-account, rate limits, users table), then My collection.
- Built: `/admin/listings` with edit and remove, new `edit-listing` workflow and `editListing()` in `scripts/listings.mjs`, tests (`api/test-listings.mjs`, added to CI).
- No migration. Redeploy the app (`npx wrangler deploy`) after pulling.

## 2026-11-16 — Accounts, privacy and My collection
- Anyone can sign in with GitHub (`read:user` only) to keep a private collection and submit. Stored: username, numeric id, first and last sign-in, saved items with an optional group, submissions. Token never stored.
- Save links on every card and kit page go to the app (a GET link only opens a confirmation page; saving is a same-origin POST). Only items in the live catalogue (read from `search-index.json`) can be saved. Limits: 300 total, 40 per hour.
- Download my data, delete my account (needs the username typed), privacy pages on the site and in the app.
- Needs the owner: migration `api/migrations/0006_accounts.sql`, then `npx wrangler deploy`.
- Not built, on purpose: public or shareable collections, Google sign-in, an admin view of other people's collections.

## 2026-11-16 — One site, one address (praxikit.com)
- The Worker now serves the website (Workers static assets, built from `site/` with `site/config.worker.json`) and the account app on one origin. Its pages sit inside the site's own frame (`app-shell.html`), so header, footer and styling are shared.
- Header: Sign in, or an account menu (Profile, My collection, Settings, Admin for maintainers, Sign out); maintainers also get an **Admin** tab first in the nav. Driven by `/api/me` from `site.js`; scripts are external, so the CSP has no `unsafe-inline`.
- New pages: `/profile`, `/settings` (data download, sign-out, account deletion). The privacy text lives on the site only. `/mine` redirects to `/profile`; `www` redirects to the main address.
- Pages mirror: with the repository variable `MIRROR_TO` set, github.io pages redirect to the new address; `versions.json` and the feed stay real. Sitemap and robots.txt are generated from the site address.
- Go-live steps: `docs/go-live.md`. Not done by me: buying/attaching the domain (done by the owner), OAuth callback change, deploy.

## 2026-11-16 — Fixes after first deploy, and the old address dropped
- Bug: app pages (`/profile`, `/admin`) kept the old strict policy, which blocked the header script, so the header showed "Sign in" after signing in. The app now allows its own scripts and `/api/me` calls; a test covers every app page.
- Bug: a maintainer who used the header's Sign in was a member, with no way to reach the admin. The "No access" page and Settings now offer **Sign in with organisation access**.
- Dropped for good (owner's decision): the GitHub Pages site and the `MIRROR_TO` redirect, the `workers.dev` address, `/recommended/`, `/mine`, `/assets/admin.css`, the app's own privacy page, the `.nojekyll` file, the second site config. One config: `site/config.json`.
- New: `deploy` workflow (replaces `pages.yml`), needs the `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets. Keel 0.6.2 prints the update link on `praxikit.com`.

- Maintainers are recognised automatically: the callback checks org ownership and team membership with a server-side `GITHUB_ORG_TOKEN` (Members: read), so no one grants organisation access. Without the token, the "Sign in with organisation access" button still works.

- Sign-in returns to the page you were on: the header button and any page that needs a sign-in pass a checked same-site path (kept in a short-lived cookie); saving a kit and submit prefill take priority; unsafe addresses fall back to the profile.

## 2026-11-16 — Design pass 1
- New stylesheet (type scale, 4px spacing, warm paper and teal palette, surfaces with soft shadows, 44px touch targets, reduced-motion respected). The header collapses to a menu button below 1040px, with search and theme inside it.
- Cards: bookmark icon button (filled when saved), one-press save with a toast, "View details" with an arrow, text clamped, tags max two rows. Kit pages get a labelled Save button.
- Endpoints for the button: GET /api/collection, POST /collection/toggle (same-origin, limits as before).

## 2026-11-16 — Design pass 2
- Submit page as a panel with numbered step cards; FAQ with open/closed markers; releases as a card list; long-text pages with a comfortable measure; tables scroll sideways on small screens.
- New About page, a generated 1200x630 share image (og.png), structured data (site and organisation on the home page, software on kit pages, with "<" escaped), canonical addresses on kit pages, theme-colour meta.
- New `site/a11y.test.mjs` (in CI): text contrast at least 4.5:1 for 30 pairs in both themes; every page has one h1, landmarks, a skip link and named controls.

## 2026-11-16 — Lighthouse fixes and clean-up
- Lighthouse on the live home page (phone): performance 99, accessibility 100, best practices 93, SEO 100. Fixed: signed-out visitors no longer make account requests (a plain hint cookie says whether to ask), the site script is deferred, and Cloudflare cookie-less Web Analytics is allowed by the policy and disclosed on the privacy page.
- Removed the old issue-form submission flow: the submission-check and listing-review workflows, the suggest and recommend issue forms, the admin queue from issues, and the site fallback links. Report-a-listing stays.

## 2026-11-16 — Bugs from first use, and a bigger pass
- Fixed: Save could not read the catalogue (a Worker cannot fetch its own public address; it now reads the site files bound to it). Fixed: the theme button was dead since search was added (two variables named root). `site/behaviour.test.mjs` runs the real site script against a fake page so this cannot recur; `site/links.test.mjs` follows 800+ internal links and anchors (it found a wrong depth on the Picks page and a missing anchor on the Policy page).
- New: a page for each pick and listed kit (`/l/<owner>-<repo>/`) with a review receipt; cards simplified (a small reviewed mark with the commit instead of a paragraph; "How I use it" kept as a short label on picks); copy-install button on built kits; kits list with Show (all, built, picks, listed), Sort (featured, newest, A to Z) and a shareable address; home with a trust section, stats, and tags as quick entry points; the 404 page has search; chips clamp to exactly two rows.

## 2026-11-17 — Votes and notes
- "This helped me" (one per person per kit) and one short note per person per kit (10 to 240 characters, plain text, no links). First notes wait for a maintainer; later ones appear at once; two reports hide a note until a maintainer decides. Limits: 60 votes an hour, 5 notes a day. Cards show "N people found it useful" and, from three, "saved by N".
- Needs the owner: migration `api/migrations/0007_community.sql`, once.
- Tests: `api/test-community.mjs` and the community cases in `site/behaviour.test.mjs`. Also fixed: tag chips on kit pages were indented by a rule meant for long text.

## 2026-11-17 — Card and filter tidy-up
- Cards: repository and save icons in the top corner; the action row and "Details" are gone (the whole card opens its page); copy-install sits at the right of the footer line; at most three tags then "+N", and the chips can no longer be cut in half (list items inside the tag row had inherited margins).
- Kits list: the wall of tag buttons is replaced by a Tag dropdown beside Sort, remembered in the address (?tag=). It scales to any number of tags.

## 2026-11-17 — Contributor profiles
- Public only by choice (Settings, or a tickbox on the submit form). `/contributors` ranks by kits live in the catalogue now (then picks, then name; ties share a rank); `/u/<name>` shows badges and kits; listing pages credit the person who put a kit forward. Badges: First listing, Five listed, Ten listed, Picked, Author. Everyone sees their own count and next milestone on their profile.
- Needs the owner: migration 0008 (`gh workflow run migrate.yml -f file=0008_profiles.sql`).

## 2026-11-17 — Podium, requests, a simpler navigation
- Fixed: `/settings/public` was not known to the router, so the form got the file server's 405. A test now posts to every app address with static files present.
- Contributors are public by default (hide in Settings); the board has a podium for the top three and a list below. Updates and Picks pages are gone (old links redirect; picks are a filter on Kits). Navigation: Kits, Contributors, Requests, Submit, GitHub.
- New: kit requests (`/requests`): ask for a kit, "I need this too", most wanted first, first request reviewed, maintainers mark solved with the listed kit that answers it.
- Needs the owner: migration 0009 (`gh workflow run migrate.yml -f file=0009_requests.sql`).

## 2026-11-17 — Leaderboard card and the home strip
- Contributors page is a leaderboard card: podium (2nd, 1st with a crown, 3rd), then everyone in a ranked list with a score box. Home page shows the top three contributors and the three most wanted requests, from a small public endpoint `/api/community` (cached a minute; hidden names excluded).

## 2026-11-17 — Security pass
- An independent read of the whole app found no critical issue and these real ones, all fixed and each covered by `api/test-hardening.mjs`: open redirect on the www address, hidden names on notes and requests, limits reset by deleting things (now an event log), moderation sidestep (strikes), sign-ins surviving account deletion, shared logins after a rename, non-atomic delete, unindexed public reads (now indexed, cached at the edge, per-visitor limiter).
- Workflows: every Action pinned to a commit, the Cloudflare token only in the step that deploys, wrangler locked with a lockfile, Dependabot, a weekly passive ZAP scan, `security.txt`, a `sync-secret` workflow.
- New: push alerts to the owner via ntfy for things waiting for review (`NTFY_TOPIC`). See `docs/security.md`.
- Needs the owner: migration 0010, and the ntfy topic (steps in api/README.md).

## 2026-11-18 to 2026-11-22 — Reviews, updates and polish (recorded 2026-12-14 from git history)
- Review tiers for listings (same, newer commits, needs re-review); the daily job moves clean quiet changes to the newest commit and Admin, Updates lists the ones a person must read (`update-listing` workflow, pinned to the commit shown).
- Navigation: Contributors and Requests under one Community entry. Home opens with search, use-case chips and one cover per kind. Listing pages show the commit and date the report covers, what it can touch, more from the author and similar kits. Compare up to three kits. Layout audit tool, a five-file stylesheet in three cascade layers, a fix for cover colours blocked by the CSP.
- Speed: progress bar between pages, prefetch after the pointer rests on a link (never account, admin or API addresses), short browser cache, skeletons while community blocks load, buttons that cannot be pressed twice.
- Keel 0.7.0 (2026-11-22): scope gate, task sizes, context meter and `/keel:handoff`, month guard, `/keel:route`, tool thrift, `/keel:report`, critic on its own tier. Its own progress log has the checks.
- Not written down at the time: this entry and the phases and decisions edits were added on 2026-12-14.

## 2026-12-14 — Audit with `gh`, docs sync, goal set
- Checked with `gh` (account `royal-programmer`): repository public, 0 stars, one view in the last two weeks; the org has one member, who is also the only `maintainers` member. Latest `check` run on main: success (2026-11-22). Daily `listing-drift` and `deploy` runs: success every day since 2026-12-08. Twelve releases, last `keel-v0.6.1` and `pitch-panel-v0.2.1`: **there is no `keel-v0.6.2` or `keel-v0.7.0` tag or release**, although both versions are in the manifests. Fix before the next release.
- Failed runs: only `approve-submission`, 11-17 to 11-21, for submissions #2 and #3. Exit code 4 is the listings script refusing a duplicate or unknown entry (correct); one run was `blocked` by the scan. Not a defect, but the app should say clearly when a retry is refused because the kit is already listed.
- Open pull requests: five Dependabot PRs (wrangler, setup-node, upload-artifact, checkout, download-artifact), four over four weeks old.
- Decisions recorded (see `02-decisions.md` 16 to 18): the goal is a real community marketplace with per-agent copy-to-install; one approver (owner or `maintainers` team member); `site/dist-app/` removed.
- Phases 5 to 7 added to `03-phases.md`. Marketing automation is waiting for the owner's plan.

## 2026-12-14 — Phase 5 started: three reviewers, first fixes (branch `phase-5-hardening`, not pushed)
- Three read-only reviewers (Worker, scripts and workflows, site generator; about 400k Sonnet tokens in total) found about 45 issues. I opened the top ones in the code and they held. The site generator had **no escaping hole**.
- **Fixed, each with a test that fails on the old code** (all 26 local suites pass; actionlint 1.7.7 clean):
  - Scanner (`scripts/check-submission.mjs`): oversize files, dotfiles and extensionless files (`.env`, `.npmrc`, `id_rsa`), `.mdc` rules, UTF-16 and binary data in text files, long-line padding, bare CR line breaks, network and program patterns for import-style modules, HTTP libraries, sockets, Deno, Bun, Go, Rust, Ruby, PHP, Python exec and string-built names, symlinks and submodules read from the committed tree, committed `node_modules`.
  - Quiet updates fail closed: only prose, images, licences and lockfiles stay quiet; a changed source file always needs a person (`INERT` in `scripts/listings.mjs`). Instruction files stay quiet on purpose (the owner's earlier decision; they are still re-scanned).
  - Listing workflows: no shared concurrency queue (GitHub cancels all but one waiting run). Every change is made on the newest main and retried (`scripts/publish-change.sh`); updates apply as a refresh (`refreshListing`) so an edit made since the scan is kept and a removed kit is not put back; a person-approved update needs its pinned commit; drift runs with `pipefail`; release only from a commit on main; migrate, deploy and sync-secret only from main.
  - Worker: stale publish run flipping a retry back to Blocked; reopen kept the old scan; Hide did not clear reports; account deletion locked the same person out for 6 hours; rewriting a hidden note skipped review.
  - Site generator: missing manifest fields no longer crash the build; kit name must be its folder and a plain address; colliding or empty collection addresses are refused; the 404 works at any depth; search no longer offers pages that 404; compare ignores prototype names; long h1 wraps.
- **Not yet done from the review:** parallel requests can overshoot the "count then insert" limits; `/submit` and `/auth/callback` are not rate-limited; note and request login snapshots after a rename; `inFlight` and `pending` list caps; schema versus migration drift on `profiles.public`; link filter gaps; the version-bump gate skips on a force-push; drift is silent about repositories that vanish; Atom feed has no author and unstable IDs for undated entries; collections page canonical; changelog headings like `## Unreleased`; duplicate update command in the kit sidebar.
- **Still owed from the live-checks list:** a fresh install of Keel 0.7.0 with each hook seen firing; the 0.6.2 and 0.7.0 tags and releases; push and CI on GitHub (nothing is pushed).

## 2026-12-16 - UI polish pass (branch `ui-polish`)
Audit with the unslop checklist (heydamir/unslop, CC BY 4.0) plus a browser sweep with agent-browser (Chrome) over every page type at 390, 768 and 1440 wide, light and dark. No page scrolls sideways at any width.
- Surfaces are now a neutral ramp instead of indigo/lavender; the violet accent stays for the primary action, links and selection.
- Weights capped at 600; display tracking eased (hero h1 -.05em to -.03em); no uppercase tracked labels outside the cover art; `em` no longer italic.
- Buttons, tabs and the hero search use the 10px control radius; pills stay for tags, counts and kind labels.
- Removed the hero colour wash and the blurred header; cards change border/surface on hover, no lift or shadow.
- Hero: "Browse all kits" is secondary to the search button (one primary).
- Check facts panel uses hairlines, not 3 to 8px black rules.
- Bugs found while exploring: stored scan notes read "8 line s" (the `(s)` plural was mangled); the scanner now writes real plurals and the page repairs old notes. The kit page had the update command twice and a changelog that made keel 15,000px tall on a phone: the three newest releases show, older ones sit in a "Show N older releases" fold.
- Not changed: cover cards and block mark (the signature), kit page structure, font stack.

## 2026-12-16 - Phase 6, first step: "paste this into your agent" (branch `phase-6-install`)
- New `site/install-prompt.mjs` and test. Every kit page (own and listed) and every collection page now has a prompt per agent (Claude Code, Cursor, Codex, Gemini CLI). The prompt names the repo and the pinned commit, tells the agent to read the README, say what it would create, run, auto-run or fetch, and wait for an OK. It states no shell command of its own, so nothing unverified is asserted for third-party code.
- Listing names, links and commits are cleaned before they go into a prompt (one line, no backticks or pipes, GitHub links only, hex commits only).
- `check-kits` now refuses a duplicate `installBy` tool and install steps that are multi-line or over 300 characters.
- Still to do in Phase 6: an `installFor` field per agent in kit.json and listings, README-extracted MCP config blocks (reviewed per listing, marked unverified), clean-environment install tests in CI, `/i/<kit>` links, and a "what I installed" file for our own kits.

## 2026-12-16 - Candidate finder and review cards (branch `catalogue-finder`)
- `scripts/candidates.mjs` (rules, ranking, card, command parser), `scripts/find-candidates.mjs` (searches and opens issues), `scripts/candidate-decision.mjs`, workflows `find-candidates.yml` (weekly) and `candidate-decision.yml` (comment commands). Plan and decisions: `07-catalogue-growth.md`.
- A real dry run (nothing opened) found 295 eligible repositories from 12 topic searches. The first run ranked 100 MB to 600 MB apps first, which the scanner refuses, so the finder now skips anything over 100 MB.
- `scanUrl` now also returns the first notes per check, so a card can show the lines to look at.
- Not run for real yet: opening cards on the live repository is the owner's call.

## 2026-12-16 - Large repositories are scanned, not refused (branch `scan-large-repos`)
The scanner refused anything GitHub reported over 100 MB, but that number is the whole history and the clone is shallow, so good kits inside big repositories were turned away. Now: the API-size gate is only a 2 GB sanity bound; the clone gets 5 minutes; a checkout over 100 MB is flagged (not failed) with how much was read; the 3000-file cap still applies and is already reported as "only the first 3000 were read". Workflow timeouts raised to match. A real 327 MB repository scanned in about 3 minutes from here, read 3000 files and flagged partial coverage. The finder no longer skips large repositories.

## 2026-12-16 - Progress of a listing change (branch `update-progress`)
Clicking Update, Save changes or Remove used to show one banner and nothing after it. The Updates and Live listings pages now show a "Recent changes" list: for each change in the last six hours, four steps (waiting, working, redeploying, done) and a line saying where it is, read from the GitHub runs of update-listing, edit-listing, remove-listing, add-listing and approve-submission plus the deploy that follows. A failed run says nothing was changed and links to the run. While a change is running the page reloads itself every 8 seconds, and an update that is running shows its status instead of a second Update button. The four listing workflows now carry a run name (`update <repository link>`) so the list can say which kit; changes started before this shipped are not listed. Also fixed: the commit chip inside the Update button was dark on purple and unreadable.

## 2026-12-16 - Kit-files check in the candidate finder (branch `candidate-kit-check`)
A repository now gets a card only if its file tree holds kit files (a plugin manifest, SKILL.md, an MCP config, agent or hook files, rules or command files), checked with one API call per ranked candidate and nothing downloaded. The kind comes from the files when the topics disagree, and the card says which files were found and how many of the repository's files they are. Run against the 24 cards already open: one holds no kit files (TrendRadar), and three were typed wrongly (wshobson/agents is a plugin, gemini-cli and career-ops show different kinds from their cards). Most of the rest are applications that ship skills of their own, so the check is a floor, not a way to tell an app from a kit: kit files were between 0.1% and 37% of the files, and no share cut the apps from the real kits cleanly, so the card shows the number and the maintainer decides.

### 2026-12-16 — Phase 6: clean-install tests for our own kits
- Built `scripts/install-test.mjs` and the `install-test` workflow. For each kit in `kits/` it runs every `installBy` step in an empty folder with its own empty Claude Code config (`CLAUDE_CONFIG_DIR`): the marketplace is this checkout, the plugin is installed with the `claude plugin` command, and it checks the plugin is enabled at the version in `kit.json`, every hook script it names is there, and the SessionStart hook runs clean in an empty project. A `curl -o` step is mapped to the same file in the checkout and must arrive intact. A step the test does not know fails, so a new kind of step cannot ship untested. The workflow runs on kit, marketplace or test changes, weekly, and by hand, with the Claude Code command pinned (2.1.334).
- Checked by breaking it: a wrong version in `pitch-panel/kit.json` fails the install test with the mismatch named. Your real config is not touched.
- Not covered: Cursor and Codex are only file downloads, so the test proves the file arrives, not that the tool then follows it; third-party kits are not installed by us.
- Checks run:
  ```
  node scripts/install-test.mjs -> ok: 2 kit(s) install cleanly
  node scripts/install-test.test.mjs -> ok
  actionlint .github/workflows/*.yml -> exit 0
  ```

### 2026-12-16 — Phase 6: installFor
- Added `installFor`: a reviewed block to copy per agent (claude-code, cursor, codex, gemini-cli), in `kit.json` and in `site/listings.json`. Each block has a format (json, toml, yaml, text; never shell), a file it goes in, a body (at most 1,500 characters and 40 lines), a source link and status `unverified`. For a listing the source must be a file in that repository at the commit that was reviewed, so the page can say exactly what was read. Rules live in `site/install-for.mjs`; the schema, `check-kits`, listing validation and the build all use them.
- The pages show the block under "Reviewed config to copy" with "Copied from the README at commit X. A person copied it; Praxikit did not run it", and "not tested". Praxikit still states no shell command for code it does not control.
- A refresh of a listing to a new commit drops its blocks, because they were read at the old one; they have to be reviewed again.
- Set or clear a listing's blocks with `node scripts/listings.mjs install-for --url U --file site/listings.json (--json blocks.json | --clear)`. There is no admin form for it yet: the next step (README-extracted MCP configs, reviewed per listing) is where a maintainer gets the extracted block to approve.
- Checks run:
  ```
  node site/install-for.test.mjs -> ok
  node scripts/check-kits.mjs -> ok: 2 kit(s) valid
  ```

### 2026-12-16 — Phase 6: README config blocks on review cards
- Built `scripts/readme-config.mjs` (reads fenced json, toml or yaml blocks that look like an MCP entry, keeps one per agent when the text above names exactly one), the card section, `/configs 1,2` in candidate-decision and the `set-install-for` workflow. The finder reads the README at the scanned commit with `gh api repos/<o>/<r>/readme?ref=<sha>`, for MCP cards only. The card's data is re-checked when read back and again when blocks are picked; the workflow checks them against the commit the listing is pinned to.
- Decision: a separate `/configs` command after the listing, not an extra add-listing input: add-listing already has the most inputs the pinned actionlint allows (10), and checking against the listing's own pinned commit is the stronger test.
- Real READMEs (read-only, 9 repositories): blocks offered for 4 (playwright-mcp, postgres-mcp, notion-mcp-server, firecrawl-mcp-server); none for the others (no config block, several agents named, or "Claude Desktop" only). Left out is shown on the card.
- Not done: the existing 24 candidate cards were opened before this and carry no blocks; they get them if the finder runs again for those repositories.
- Checks run:
  ```
  node scripts/readme-config.test.mjs -> ok
  node scripts/candidates.test.mjs, scripts/listings.test.mjs -> ok
  actionlint .github/workflows/*.yml -> exit 0
  ```

### 2026-12-16 — Phase 6: /i/ install pages
- Every kit and listing now has a short install page at `/i/<name>/` (our kits: the kit name; listings: `<owner>-<repo>`, the same slug as its `/l/` page). It holds only the install steps, the reviewed config blocks if any and the agent prompts, and for other people's kits says whose it is, that Praxikit does not endorse it, and the commit a person read. Meant for a link in a post, a README or a chat; reads well at phone width (checked in a real browser at 390 px).
- The full kit or listing page stays the canonical address; the short page says so, is marked noindex and is left out of the sitemap. The full pages link to the short ones.
- A name clash (a kit named like a listing's slug) fails the build and names both, instead of renaming anything, because these addresses are meant to stay the same for good. They are static pages, so they work without the Worker.
- Checks run:
  ```
  node site/install-links.test.mjs -> ok
  node site/test.mjs, a11y, behaviour, links (4,290 links, 158 pages), edge -> ok
  ```

### 2026-12-16 — Phase 6: INSTALLED.md for our own kits (keel 0.8.1, pitch-panel 0.2.2)
- Each plugin now ships `INSTALLED.md`: what it adds (skills, agents), what runs by itself (each hook and when), what it reads, writes and sends, and how to remove it. `scripts/gen-installed.mjs` writes it from `kit.json`'s `access` and the plugin's own files; it holds no date or commit, so it only changes when the kit does. CI runs `--check` (a stale or missing file fails) and the version-bump rule applies, which is why keel is 0.8.1 and pitch-panel 0.2.2.
- The install test installs each plugin from an empty config and rebuilds the list from the folder that was installed: it must equal the shipped file. Checked by breaking it: one added line fails both the install test and `--check`.
- Said plainly in the file: the skills, agents and hooks are read from the files; the reads, writes and network lines are the author's and not checked by a tool. The kit page links to the file.
- Phase 6 is complete. Tags and releases for keel-v0.8.1 and pitch-panel-v0.2.2 are for the owner to ask for.
- Checks run:
  ```
  node scripts/gen-installed.test.mjs, scripts/install-test.mjs, scripts/check-kits.mjs --base origin/main -> ok
  ```

### 2026-12-16 — Phase 7: share images, titles and descriptions, contributor docs
- Every kit and listing now has its own 1,200 by 630 share image (`og/k-<kit>.png`, `og/l-<owner>-<repo>.png`): the name as large as fits on one or two lines without cutting a word, the kind, a short blurb, "built by Praxikit" or "listed, not endorsed", the version or the commit read. Drawn by `site/og.mjs` with no dependencies, in a 5 by 7 block font made of the same rounded squares as the logo, so no font file is needed. 31 images, 1.6 MB together; the install pages use the same images. Each page also has its own alt text.
- Titles now say what a thing is (`keel (plugin) — Praxikit`) and descriptions are cut at a word to 158 characters; tag and collection pages name their first kits instead of "Praxikit kits tagged x". The home title is 54 characters (was 66). Before: tag descriptions 25 to 40 characters, install pages up to 307; after: all 25 to 160 and unique.
- `CONTRIBUTING.md` (ways to help, setup, adding a kit and the rules CI enforces, which tests to run for what, pull requests, licence), a pull request template, a README link and a footer link.
- Limits: the card font is capitals only, so a name with accents or non-Latin letters loses them on the image (the page itself is unaffected). Search Console, directory submissions and the Lighthouse comparison against 2026-11-16 are not done: the first two need your accounts.
- Checks run:
  ```
  node site/share.test.mjs -> ok
  node site/test.mjs, a11y, behaviour, links, edge, install-links -> ok
  ```

### 2026-12-16 — Phase 7: Lighthouse after the share images, and directory drafts
- Lighthouse 12.8.2 on the live site (phone profile). Home: performance 99, accessibility 100, best practices 100, SEO 100 (2026-11-16: 99, 100, 93, 100), so nothing is below the earlier scores and best practices is up. keel page 97/100/100/100 (LCP 2.3 s); a listing page 99/100/100/100; `/i/keel/` 99/100/100/66, where SEO 66 is the "is crawlable" audit failing on purpose, because the short install pages are noindex. A first run of the home page scored best practices and SEO as 0 because its `robots.txt` fetch failed during the run; a rerun was clean and `robots.txt` returns 200.
- Directory drafts are in `08-directories.md`. Found two blockers for the Anthropic directory: neither plugin has a README of at least 40 words inside its plugin folder. MCP directories do not fit, because Praxikit has no MCP server. Nothing was submitted.
