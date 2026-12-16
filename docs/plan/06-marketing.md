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
