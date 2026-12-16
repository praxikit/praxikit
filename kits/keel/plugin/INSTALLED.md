# What keel 0.8.1 puts on your machine

This list is generated from the kit's manifest and files (`scripts/gen-installed.mjs` in the Praxikit repository). Do not edit it; change the kit and regenerate. It describes this version only.

## Installing
- Installing with `/plugin install keel@praxikit` copies this plugin into Claude Code's plugin folder and records it in Claude Code's own plugin list. It has no install script and does not touch your projects at install time.
- To remove it: `/plugin uninstall keel@praxikit`. Files it helped you create in your own projects stay where they are.

## What it adds
- Skills (14): `/keel:cost`, `/keel:critique`, `/keel:delegate`, `/keel:handoff`, `/keel:init`, `/keel:plan`, `/keel:replan`, `/keel:report`, `/keel:route`, `/keel:scope`, `/keel:security`, `/keel:settings`, `/keel:status`, `/keel:verify`
- Agents (4): `builder`, `critic`, `reviewer`, `scout`

## What runs by itself
7 hooks, which run during a Claude Code session and not at install time:
- `SessionStart` runs `session-start.mjs`
- `UserPromptSubmit` runs `prompt-hint.mjs`
- `PreToolUse` on `Agent|Task` runs `require-model.mjs`
- `PostToolUse` on `mcp__.*screenshot.*` runs `tool-thrift.mjs`
- `PostToolUse` on `Edit|Write|MultiEdit|NotebookEdit` runs `drift.mjs`
- `Stop` runs `done-check.mjs`
- `Stop` runs `footer.mjs`

## What it reads
- docs/plan/ in your project, for the drift warning and /keel:status
- .keel/config.json in your project, for your settings
- This session's transcript and its sub-agent transcripts under ~/.claude/projects, for token counts only (the context meter and the footer)
- All transcripts under ~/.claude/projects, for token counts and tool names only, when you run /keel:report or its month command
- ~/.claude/keel.json, if you create it, for your monthly limit
- .keel/routing-log.jsonl, for the router's record of which tier passed which kind of task

## What it writes
- Nothing on its own. Skills write docs/plan/ and .keel/ files only when you run them
- A one-line marker file in your OS temp folder so the drift, context and screenshot reminders show once and not on every turn
- ~/.claude/keel-month.json: this month's estimated cost per session, only when you set a monthly limit
- .keel/routing-log.jsonl when you record a task outcome, and .keel/handoff.md when you run /keel:handoff

## Network
None from the hooks or scripts (a test checks the scripts for network code). The scout and critic agents can search the web when you use them.

The skills, agents and hooks above are read from the plugin's files. What it reads, writes and does on the network is written by the kit's author and is not checked by a tool, so read the source before you rely on it. This is not a security audit.
