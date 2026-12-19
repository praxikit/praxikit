# Marketing pipeline — brief and critique (Phase 8)

Date: 2026-12-14 · Owner: Ratul Roy · Status: planned, not started. Starts after Phase 5 (reliable) and Phase 6 (per-agent install), because traffic needs something good to land on.

## Brief
**What:** a themed, mostly automated pipeline that turns the catalogue into short videos (Instagram Reels first, the same file for YouTube Shorts and TikTok) and answers comments with the exact kit link on praxikit.com.
**Who for:** everyone who uses AI tools, developers and non-developers (tone: calm, factual, plain words).
**Format:** one kit per reel, sometimes a "top 5". Every reel ends with how to find it on praxikit.com. Comment keyword gets an automatic reply and DM with the kit's link.
**Look:** one theme for every reel, defined once in `marketing/` (palette, fonts with open licences, logo blocks, caption style, templates, samples, rules). Presenter: an animated mascot built from the logo blocks, unless the owner picks another style from the options shown first. AI-generated content is labelled.
**Constraints:** free tools only, no watermarks, no secrets in the repo, official platform APIs only. Target rate once automated: up to 3 reels a day across all kinds of kit; until then, a few test reels to choose the design.
**Done looks like:**
1. `marketing/` holds the brand rules and templates; a sample reel renders from data with one command.
2. A tracker records, for every built kit and listing, whether it was covered, when, the reel, and the results; the rotation reads it.
3. A reel can be published through the official Instagram API, and comment keywords produce the right link.
4. Autonomy is staged: first about 20 reels need one-tap approval; after that monitoring only, with a weekly digest and a kill switch.
**Non-goals (for now):** automated posting to Reddit or Hacker News; realistic talking-head avatars; paid tools; paid ads.

## Critique (Keel's seven questions)
1. **Needed?** Yes for the goal. A marketplace with no visitors has no supply or demand. But only after the landing experience works (Phases 5 and 6); otherwise the first impression is wasted.
2. **Exists?** Social schedulers and comment-to-DM tools exist, mostly paid or limited, and none know the catalogue. The value here is data-driven content with the tracker. Do not rebuild a general scheduler: use the official Instagram API directly.
3. **Simplest version:** a script that reads `kit.json` and `listings.json`, fills a script template, renders a video from HTML/CSS with ffmpeg and open-source text to speech, and writes the file plus caption. Publishing and comment replies come second.
4. **Over-engineering risks:** n8n or Oracle before they are needed; realistic avatars; a custom scheduler; analytics beyond tracked short links.
5. **What breaks:**
   - Meta API access, permissions and review rules change; app setup and account type need checking at build time.
   - Unofficial automation can get the account banned.
   - A model inventing a claim about someone else's kit; a kit listed at a commit that has since changed.
   - Comment text is untrusted: an LLM replying freely can be manipulated under the brand. Replies are keyword to link, from fixed templates.
   - Free text-to-speech and video tooling quality; music licensing.
6. **Cost:** free tools only. GitHub Actions is free for a public repository; webhooks and the tracker can live on the existing Cloudflare Worker and D1. Oracle's free VM and n8n are optional, not required.
7. **Attack surface and trust:** claims come only from the manifest fields (what it does, install line, author, licence, check result); only kits that are live, not flagged, not removed and not "changed since review" are eligible; credit the author and say "listed, not endorsed" for third-party kits; AI label on every reel; a banned-word list; a kill switch; daily caps; tokens only in secrets.
8. **Counter-argument:** a 20,000-follower channel with no product depth does little. Mitigation: grow supply first (aim for 15 to 20 quality listings) and measure with tracked links (`/go/<kit>?src=ig`, no third-party analytics) before raising the frequency.

## Decisions to take with the owner
- Brand look: three design options are shown first (mascot built from the logo blocks, plus two others). Nothing is automated until one is chosen.
- Handle: `praxikithq` (decided 2026-12-14), the same name on every platform; check X, YouTube, Reddit, GitHub, TikTok.
- Platforms: Instagram first, YouTube Shorts with the same file, TikTok manually at first; Reddit and Hacker News by hand, never automated.
- Accounts: a dedicated brand email, not a work address, with two-factor and saved recovery codes.

## Phases inside Phase 8
- 8a **Brand and samples**: design options, choose one, write `marketing/`, render one sample reel from a real kit. Check: the owner approves the look.
- 8b **Tracker and rotation**: one row per kit and listing, eligibility rules, a command that picks the next kit. Check: it never picks an ineligible kit (test).
- 8c **Publish and reply**: Instagram API publishing, comment keyword replies, tracked links, kill switch, daily cap. Check: a test account end to end.
- 8d **Staged autonomy**: approval queue for the first ~20 reels, then monitoring with a weekly digest. Check: the digest matches the tracker.
- 8e **More channels**: YouTube Shorts with the same file; drafts only for Reddit and Hacker News.

## Where it lives: a private `praxikit/marketing` repository (decided 2026-12-14, planned 2026-12-16)
The brief above says `marketing/` inside this repository. That is replaced: brand files, templates, the tracker and the posting jobs go in a separate **private** repository, `praxikit/marketing`, so that drafts, schedules, results and (later) automation secrets are not public, and a marketing change never triggers the site's CI or deploy. This repository stays the single source of truth for what is in the catalogue.

### The line between the two repositories
| Stays in `praxikit/praxikit` (public) | Goes in `praxikit/marketing` (private) |
|---|---|
| `kit.json`, `listings.json`, the site, the Worker | Brand rules, palette, fonts, logo blocks, caption style, templates |
| A public read-only catalogue feed that the marketing jobs read (to add: `/catalogue.json`, built from the same data as the site, with only live, unflagged, not-changed-since-review entries) | The tracker (which kit was covered, when, which reel, results), the rotation, the render and publish scripts, drafts, the approval queue |
| The tracked-link route on the Worker (`/go/<kit>?src=ig`) and its click counts | Weekly digest, kill switch, daily caps, banned-word list |

The marketing jobs read the public feed; they never read this repository's source, and this repository never reads marketing's. Nothing in marketing is required for the site to work.

### Setup (nothing created yet)
1. Create `praxikit/marketing`, private, with a README, `.gitignore`, a branch rule on `main`, "delete head branches on merge" on, and the same free-tools-only, no-secrets rule as CLAUDE.md. Keep the commit trailer.
2. Secrets only as GitHub Actions secrets in that repository (Instagram token, and later others). Never in files, issues or logs. A token is rotated when anyone with access leaves.
3. Access: you, plus nobody else until the approval queue is working. Actions in a private repository use free minutes (2,000 a month on the free plan); a render that exceeds it moves to your own machine, not to a paid plan.
4. First files: `brand/` (look chosen from the three options), `templates/`, `tracker.json`, `scripts/next-kit.mjs`, `scripts/render.mjs`, tests for eligibility.

### Work in this repository first
- `catalogue.json` feed, generated by `site/build.mjs`, covered by the existing build test (a flagged, removed or changed-since-review kit must not appear).
- `/go/<kit>` tracked link on the Worker with a count per source and no personal data.
- Policy page line: "listed, not endorsed" wording the reels reuse.

### Your part (cannot be done for you)
- Pick the brand look from the three options (8a).
- Claim `praxikithq` on Instagram, YouTube, TikTok, X, Reddit and GitHub; use a brand email with two-factor and saved recovery codes, not the work address.
- Approve the first ~20 reels by hand (8d).

### Order and checks
1. 8a: brand options, one sample reel from a real kit, rendered by one command. Check: you approve the look.
2. Feed and tracked link here (small PR). Check: build test with an ineligible kit.
3. Create the private repository and move 8a's files in. Check: a clean clone renders the sample.
4. 8b, 8c, 8d, 8e as above, in that order. Start posting only when the catalogue has about 150 read kits.

### Risks specific to a separate repository
- Drift between the two (the feed's shape changes and marketing breaks silently): the feed carries a `schema` number, and marketing's tests fail on an unknown one.
- A private repository hides bad ideas from reviewers: keep the same PR-and-checks habit there.

## Update 2026-12-19: pilot findings, roadmap and idea queue
Status: the pilot reel (Postgres MCP Pro, ~80 s, mascot "Kito", Chatterbox voice, headless-Chrome render) exists as a local test. Nothing from it is in this repository yet. This section records the decisions and the open ideas so none are lost. It refines, and where it differs from the brief above, replaces it.

### Decisions taken
- **No on-video "made with AI" text.** The brand profile is tagged as AI content. Switch on the platform's own "AI-generated" toggle at upload (the voice is synthetic). Keep a small "Listed, not endorsed" chip on third-party kits.
- **Tone:** lead with what a kit does for you; give limits as one calm line (the "catch"). Applies to the script template.
- **Reel shape for a kit:** about 70 to 80 % on the kit (what it is, how it works, what it helps with, the one-line limit, how to customise), then how to get it from praxikit.com (copy the command, or copy the prompt), then a very short Praxikit summary (a library you can search; an account keeps your own collection; submit a missing kit with a repository link).
- **Voice:** natural pace, short phrases generated one by one with fixed seeds, light enhancement (de-ess, compressor, presence), 0.5 s lead-in, -14 LUFS. No time-stretching (it smears).
- **Cadence:** replaces "up to 3 a day": 2 to 3 kit reels and 1 top-5 a week, until quality and results justify more. Daily top-5 is skipped (rankings barely change daily; a reel costs 1 to 2 hours on a CPU laptop).
- **Posting stays manual at first**; official API publishing (8c) comes later.

### Templates (in build order)
1. **Kit spotlight** (flagship, pilot done).
2. **Weekly top 5 by star gain**, not total stars; needs a weekly star snapshot. Wording: "most starred" or "growing fastest", never "best". Only catalogue kits. Facts come only from the listing (description, stars, licence); any other claim needs owner approval.
3. **Themed top 5** (CRM, databases, marketing, optimisation ...): the same template with a tag filter.
4. **Evergreen**: "collections" and "submit a kit" (made once).

### Mascot and format ideas
- **Co-star "sceptic"** (agreed): a second small mascot asks the objection ("but is it safe?") and Kito answers, carrying the caveat with humour. At most 15 to 20 % of the words, and a clearly different voice from a second free engine (Kokoro is MIT/Apache), tested on a short sample first.
- **Gesture library**, added gradually and picked by phrase type: head tilt (question), arms crossed (limit), hop (success), shrug, hands on hips, ta-da, lean-in, thumbs-up, finger counting, double-take.
- Hook in the first second (open on the result, not the name); a visual change every 2 to 3 s; larger breathing room around highlights and no overlapping callouts.
- Hook A/B variants; burned-in captions plus a separate SRT; light sound design (whoosh and pop about 20 dB under the voice).

### Automation and the Telegram bot
- Generator: kit URL in, fact sheet from the README and listing, owner approves, reel out, through a quality gate (blind transcript at least 98 % of the script, first word within 0.15 s, pauses at most 0.7 s, -14 LUFS, safe zones, no claim outside the fact sheet).
- **Telegram bot, notify first:** sends each draft with caption, links and the facts used, with Approve and Reject buttons, and reports posts. The bot answers only the owner's chat id.
- **Then triggers** ("CRM today", "top 5 DB"): the request is queued and any machine that is on picks it up (or a hosted runner later) and sends the result back.
- Secrets: GitHub Actions secrets for hosted jobs; per-machine values entered once by `setup` into an ignored local file; the repository carries only `.env.example` (names, no values). Never commit a token, even to a private repository; a leaked bot token is revoked in BotFather.

### Portability rule (applies to everything above)
The pipeline must not depend on one computer. A new machine needs only: clone, one `setup` command, `make-reel <kit>`.
- Pinned dependencies (lockfiles; Python 3.11, `setuptools<81`, `truststore` for corporate proxies); models downloaded into a cache by `setup`; a `doctor` command reports what is missing.
- Hardware auto-detection: CUDA GPU for the voice when present, else CPU; real GPU for the Chrome render when present, else software; hardware video encoder when present. A GPU laptop should need no change.
- State lives in the repository or the cloud, not on the laptop: job queue, ledger of reels, weekly star snapshots, approved fact sheets, chosen voice takes. Throwaway items (models, venv, frames) live in an ignored cache.
- Finished videos are delivered by Telegram (and optionally kept as release assets in the private repository).
- Light jobs (stars, fact sheets, notifications, ledger) can run on GitHub Actions; heavy jobs (voice, render) run on whichever machine is available. Docker or a hosted GPU runner is optional later.
- Settings: one readable `config` file in the repository (voice, mascot and size, thresholds, templates, cadence, filters). A settings page comes later, in the Marketing tab, once the config settles.

### Analytics and a marketing dashboard
- Not a CRM yet (there are no customers); a marketing and analytics dashboard. First close the loop: a tracked link per reel (`/go/<kit>?src=reel-<kit>`, no personal data) and a privacy-friendly count of copy-prompt clicks.
- Stages: (1) a ledger file in the private marketing repository, one row per reel (kit, template, date, platform, link, views), plus Cloudflare Web Analytics and Search Console; (2) a Marketing tab in the existing Admin area for maintainers, charting the ledger, traffic and copy clicks; (3) when payments exist, the payment provider's reports, ideally a merchant-of-record provider so tax and invoicing are not ours to build.
- The dashboard's data stays out of the public site repository (private repo or an authenticated Worker). Open question: whether a full dashboard app belongs in `praxikit` (internal tooling) or `royal-programmer` (apps); decide when we get there.

### Next reel round (proposed; waiting for owner go-ahead)
- Fix the quiet "It's free," phrase (about 3 dB under its neighbours) and say "three and a half thousand stars" to match the on-screen 3.5k.
- Roomier highlight borders; move the "3.5k stars / MIT licence" callout so it does not overlap the repository screenshot.
- Remove the on-video AI label; trim and re-time to about 65 to 70 s without stretching the audio; test pace between 0.9 and 1.0.
- Six or more new gestures; then the co-star sample (second voice test), top-5 template, Telegram notify, ledger and tracked links.

### Open decisions for the owner
- "Free" wording for the account and library.
- Posting automation timing (manual first).
- Where the dashboard code lives (`praxikit` or `royal-programmer`).
- Pending owner actions elsewhere: claim `praxikithq` handles, Search Console, directory submissions, the Worker secret `GITHUB_ORG_TOKEN`.
