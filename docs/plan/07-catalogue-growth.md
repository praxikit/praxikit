# Growing the catalogue (decided 2026-12-16)

**Why:** 31 kits (18 of them MCP configs) is too thin to market. Aim for about 150 read kits before Phase 8, across every kind, led by what is most used and most searched. Thousands is a different project: every kit is scanned and then read by a person, and that does not scale to thousands without breaking the promise.

## README config blocks (added 2026-12-16)
MCP candidate cards now show the config blocks from the README, one per agent, collapsed and marked as not run or tested. A maintainer comments `/configs 1,2` after the listing exists; the set-install-for workflow puts those blocks on the listing as `installFor`, only if the listing is still pinned to the commit the README was read at. Plain `/approve` adds none. Offered only when one agent is named above the block (Cursor, Codex, Gemini CLI, Claude Code; Claude Desktop is not Claude Code), the block looks like an MCP entry, fits 1,500 characters and 40 lines, and holds nothing secret-like. On nine real READMEs it offered a block for four; the rest had no config block, named no single agent, or were too long, and the card says how many were left out.

## Tiers
1. **Read** (today): scanned, then read by a person. The only tier on the site for now.
2. **Scanned, not yet read** (later, needs an owner decision and a wording change on About): shown only behind a toggle, never with the read mark. Built after about 100 read kits, fed by the same finder.

## How candidates are found (built)
- `find-candidates.yml` runs weekly (Monday) or by hand: GitHub topic searches per kind, filtered (licence, not archived, not a fork, pushed within a year, 100+ stars, any size up to 2 GB of history; only the first 3000 files are read, and the report says so), ranked (stars and forks on a log scale, recent work a little), then balanced by kind (MCP 40%, skills 25%, plugins 20%, agents, hooks, templates 5% each; a gap is filled by the best that remain).
- Each pick is read with the same read-only scanner a listing uses and becomes one issue labelled `candidate`: a card short enough for a phone, with stars, licence, recency, the four "what it can touch" lines and the lines to look at. Nothing is run or installed.
- Already listed, or already carded (open or closed), is never offered again.
- Popularity ranks what is read first. It never replaces the scan or the read, and star counts can be bought, so a huge number is a reason to look, not to trust.

## How fast risers are spotted (built 2026-12-19)
- After the cards are opened, `scripts/candidate-growth.mjs` records today's exact star count for every open candidate in one tracking issue ("Candidate star snapshots", label `candidate-growth`, last 8 weekly snapshots).
- Growth is today's stars minus the snapshot about a week back (at least 3 days old; shorter baselines are scaled to a week). A card has no baseline until it has been seen twice, so a repository is measurable from the first run after its card opens.
- The top 5 by weekly gain (at least +25 stars and +2%) get the label `rising` and one comment ("+N stars in D days"). It is a hint to read that card sooner. It is not a review and nothing is approved or listed by it.
- The same numbers are public, so the reel pipeline can later use them to line up kits worth onboarding before a "growing fastest" reel.
- Dry run (read-only): `node scripts/candidate-growth.mjs --dry-run`.

## How a maintainer decides (built)
Comment one line on the card, from the GitHub app or the web:
- `/approve` lists it as shown. `/approve kind=skill tags=a,b why=One sentence` changes the type, tags or note.
- `/skip` closes it and it is not offered again. `/later` keeps it open.
`candidate-decision.yml` checks the commenter has write access to the repository, re-validates the card data, and starts the existing `add-listing` workflow (scan again, list only if the checks allow, redeploy). Runs from main only.

## Not built yet
Kind targets tuned from real search demand; the "scanned, not yet read" tier; summaries drafted for each card; a weekly count of cards waiting.
