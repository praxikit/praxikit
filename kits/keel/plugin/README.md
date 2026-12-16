# keel

Keeps a software project on course when AI agents build it. The method: write the plan at the project root, argue against it before any code, split it into phases that each prove themselves, give each task to the cheapest model that can do it, and go back through the same gate when the idea changes. This plugin automates that inside Claude Code.

## Install

```
/plugin marketplace add praxikit/praxikit
/plugin install keel@praxikit
```

Then, in any project, run `/keel:init` once to choose the lead, worker and scout models, and `/keel:plan` to start a plan.

## Commands

| Command | What it does |
|---|---|
| `/keel:init` | Choose the models for the lead, worker and scout roles in this project |
| `/keel:plan` | Brief, critique gate, decisions, phases with checks and security notes, in `docs/plan/` |
| `/keel:critique` | The gate alone, on a plan, an idea or a pull request |
| `/keel:scope` | Turn an open-ended ask into a goal, a few choices and a sized brief |
| `/keel:delegate` | Write a full brief and hand a task to the right tier |
| `/keel:route` | Which model should do a task, with floors for sensitive work |
| `/keel:verify` | Run a phase's acceptance checks and record the result |
| `/keel:cost`, `/keel:report` | Tokens and estimated money, by model, project and session |
| `/keel:handoff` | Write a short note so work continues in a fresh session |
| `/keel:security`, `/keel:replan`, `/keel:settings`, `/keel:status` | Security checklist, change of plan, settings, installed version |

It also adds four agents: critic, builder, reviewer and scout.

## What it runs, reads, sends and writes

- **Runs by itself:** 7 hooks during a Claude Code session, all `node` scripts inside this plugin: a start-of-session note, a prompt reminder, a check that sub-agents are given a model, a screenshot-count reminder, a warning when an edit lands outside the current phase, a note when files changed and no check ran, and a token and cost footer when a turn ends. Nothing runs at install time and nothing is downloaded.
- **Reads:** `docs/plan/` and `.keel/` in your project, your Claude Code session transcripts under `~/.claude/projects` (token counts and tool names only), and `~/.claude/keel.json` if you made one.
- **Writes:** `.keel/` files in your project (settings, a routing log, a hand-off note), a one-line marker file in your OS temp folder so reminders show once, and `~/.claude/keel-month.json` only if you set a monthly limit. Plan files are written only when you run the plan commands.
- **Sends:** nothing. The scripts have no network or child-process code, and a test in the repository checks that.

`INSTALLED.md` in this folder lists each hook and file. To remove the plugin: `/plugin uninstall keel@praxikit`. Files made in your own projects stay where they are.

Free and MIT licensed. Source and changelog: https://github.com/praxikit/praxikit/tree/main/kits/keel
