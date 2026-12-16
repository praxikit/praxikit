# Directory entries (drafts)

Drafted 2026-12-16. Nothing here has been submitted. Submitting needs the owner's accounts, and each directory's rules change, so every entry says where its requirements came from.

## What fits, and what does not

| Place | Fits? | Why |
|---|---|---|
| Anthropic plugin directory (claude.ai/directory/manage) | Yes, keel and pitch-panel, one submission each | It takes individual plugins from a GitHub repository, from a paid Claude plan. Requirements read from Anthropic's submit page and pre-submission checklist on 2026-12-16. |
| awesome-claude-code (a curated list) | Yes, the site, as a resource | Its guide asks for recommendations through an issue form, not a pull request. I could not read the guide (the page I found is gone), so the fields below are a guess to check against the real form. |
| awesome-mcp-servers, mcp.so, Glama, Smithery, PulseMCP, the official MCP Registry | No | They list MCP servers. Praxikit has none: it is a catalogue and two plugins. If we ever publish an MCP server, publish to the official registry first and claim the others. |
| Product Hunt, Hacker News, Reddit and similar | Not a directory | Marketing; it belongs to Phase 8 and waits until the catalogue has about 150 read kits. |

## Before submitting to the Anthropic directory: the README blocker (fixed in keel 0.8.2 and pitch-panel 0.2.3)

The checklist says a plugin folder must hold a `README.md` of at least 40 words (code blocks do not count) that describes everything the plugin runs, sends or fetches. **Neither plugin had one in its plugin folder until those two releases** (`kits/keel/plugin/`, `kits/pitch-panel/plugin/`); the kit READMEs sit one level up, outside the folder that is submitted. The checklist treats a missing README as blocking.

The fix ships as keel 0.8.2 and pitch-panel 0.2.3 and counts once those are released (tag `keel-v0.8.2`, `pitch-panel-v0.2.3`). Submit with a tag at or after those. Still worth doing: an icon (a square PNG; the validator warns without one, and the checklist only blocks other binaries, not images).

Passes already, checked on 2026-12-16:
- Names are lowercase and not reserved. `description`, `author`, `version` and `license` are set in `plugin.json`.
- Only text files, 52 files in keel and 3 in pitch-panel, the largest under 10 KB.
- Hooks use full `${CLAUDE_PLUGIN_ROOT}/scripts/...` paths, run `node` and no package launcher, and the scripts start no child processes (a Keel test forbids it).
- `claude plugin validate` passes for both.

## Reusable text

**One line (under 140 characters):** Praxikit is a catalogue of kits for AI coding agents, each read by a person at one commit, with what it runs, reads and writes shown before you install.

**Fifty words:** Praxikit lists plugins, skills, MCP configs and agents for AI coding agents. A read-only scan checks each one without running it, a person reads the result, and the listing is pinned to that commit. Every page shows what the kit runs by itself, reads and writes, and gives copyable install steps per agent. Free and open source.

**Two sentences, for a list that wants prose:** Praxikit is a free, open-source catalogue of kits for AI coding agents. Nothing is run when a kit is checked, listings are pinned to the commit a person read, and a listing is never an endorsement.

**Links:** site https://praxikit.com/ · source https://github.com/praxikit/praxikit · policy https://praxikit.com/policy/ · submit a kit https://praxikit.com/submit/

## Anthropic directory: keel

Portal: claude.ai/directory/manage, "Submit new", then "Plugin bundle". One submission per plugin folder.

| Field | Value |
|---|---|
| Repository | `praxikit/praxikit` |
| Plugin path | `kits/keel/plugin` |
| Branch or tag | leave empty (default branch), or the release tag `keel-v0.8.1` or later |
| Name and short description (read from `plugin.json` and the README) | keel. Plan with a critique gate, build in phases with acceptance checks, route each task to the cheapest model that can do it and prove it, and re-plan when the idea changes. |
| Contact email | a brand address of yours (not decided: see the Phase 8 account list) |
| How new versions reach the directory | "Scheduled check only" is my pick: the repository gets bot commits every day (listing checks), and a push webhook would rescan on each. This is my judgment; the page does not say which is cheaper. |

Data handling, answered from `kit.json` `access` and the plugin's tests:
- **Reads or stores personal data?** It reads the local session transcripts under `~/.claude/projects` for token counts and tool names only (the footer, the context meter and `/keel:report`). Those transcripts can contain personal data; Keel does not read, copy or keep their content. It stores a one-line temp marker, `~/.claude/keel-month.json` (estimated cost per session, only if you set a monthly limit), and, when you run the matching skills, `.keel/routing-log.jsonl` and `.keel/handoff.md` in your project.
- **Sends data to services other than its connectors?** No. The hooks and scripts have no network code (a test checks the scripts). The scout and critic agents can use web search when you run them.
- **How long is data kept?** On your machine until you delete the files. Nothing is kept anywhere else.
- **Intended for people under 18?** No.

## Anthropic directory: pitch-panel

Same steps. Plugin path `kits/pitch-panel/plugin`; release tag `pitch-panel-v0.2.2` or later.

Data handling: it reads the idea you describe and any files or links you point it at, writes nothing unless you ask it to save the result to `docs/pitch-panel.md`, has no hooks or scripts, and sends nothing itself. If your agent has web search it may use it only when you allow it. Not for people under 18. Nothing is kept anywhere but your machine.

## awesome-claude-code: the site as a resource (fields to check against the real form)

- **Name:** Praxikit
- **URL:** https://github.com/praxikit/praxikit
- **Category:** the closest of its plugin, skill or catalogue categories; pick on the form
- **Description:** A free, open-source catalogue of plugins, skills, MCP configs and agents for AI coding agents. Each listing is read by a person at one commit after a read-only scan, shows what the kit runs, reads and writes, and gives copyable per-agent install steps. Also hosts two kits it built: keel (planning, model routing and cost) and pitch-panel (idea review).
- **Why it belongs:** it answers "can I trust this kit?" with the evidence, and says plainly that a listing is not an endorsement.

## Not done, and why

- Search Console verification and submitting the sitemap need your Google account.
- Each submission above needs your accounts; the portal needs a paid Claude plan and your GitHub connected on claude.ai.
- The awesome-claude-code form has not been read, so the fields above are unconfirmed.
