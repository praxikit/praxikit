---
name: init
description: Set up Keel models for a project by choosing the lead (plans and critiques), the workers (build from a brief) and the scouts (look things up), so each task goes to the cheapest model that can do it. Use when the user says "keel init", "set up keel", "choose models", "which models should I use", or "/keel:init", and at the start of a new project.
---

# /keel:init

Three roles, three models. The lead is the expensive judgement (a few long turns), the workers are the bulk of the tokens, the scouts are the cheapest reading. Keel cannot change the model of the session you are typing in (that is `/model`); it sets the sub-agents' models and the router's ladder.

## Steps

1. **Show the presets** with `node "${CLAUDE_PLUGIN_ROOT}/scripts/init.mjs" --list`. Recommend `balanced` unless the person has said otherwise: opus leads, sonnet builds, haiku scouts, fable only when opus failed its check twice. `quality` puts fable in the lead and opus on the workers (highest cost). `frugal` is `balanced` without any escalation to fable.
2. **Ask once** (the question tool): the preset, or a custom lead (opus or fable), worker (sonnet or opus) and scout (haiku or sonnet). If they say "you choose", use `balanced`.
3. **Preview** with `node "${CLAUDE_PLUGIN_ROOT}/scripts/init.mjs" --preset <name> ` (or `--lead x --worker y --scout z`). It prints each role, its model and its list price, and writes nothing. If it refuses (a worker stronger than the lead, say), say why in one line and ask again.
4. **Write** the same command with `--write`. It sets `roles`, `models`, `ladder` and `tiers` in `.keel/config.json` and keeps every other key.
5. **Tell the person two things**: which `/model` to use for this session's role (lead for planning and critique, the worker model for build phases), and that `/keel:route` will now send each task to the cheapest model that can do it and be checked, using these roles.

## Rules

- Estimates only: the prices come from `prices.json` and are list prices; subscription users do not pay them.
- Do not write `.keel/config.json` by hand. The script checks the combination.
- Changing it later is the same command; `/keel:settings` still edits the footer, marks and budget.
