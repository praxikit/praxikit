# Contributing to Praxikit

Praxikit is a catalogue of kits for AI coding agents (plugins, skills, MCP configs, agents, hooks, templates), run by one maintainer, part-time. It is free and open source (MIT). Every change goes through a pull request and a green check.

## Ways to help, smallest first

| You want to | Do this |
|---|---|
| Suggest or submit a kit | Paste its public GitHub link at **https://praxikit.com/submit/**. A read-only scan runs, then a person reads the result and decides. Nothing is run or installed. |
| Ask for a kit that does not exist | Post it on the site's **Requests** page, or build it and submit it. |
| Report a listing that is wrong, unsafe or abandoned | Use the "Report a listing" issue form. Malicious code or an exposed secret: use the [private security advisory](https://github.com/praxikit/praxikit/security/advisories/new) instead of a public issue. |
| Fix a bug or improve the site | Open a pull request (see below). |
| Add a kit to this repository | Build it under `kits/<name>/` (see below). |

What a listing means, how reports and removals work: **https://praxikit.com/policy/**. A listing is a person's reading of one commit. It is not an endorsement and not a safety guarantee.

## Setup

You need Node 26 (the version is in `.nvmrc`; 24 also works). There are no dependencies to install.

```
node site/build.mjs --out /tmp/praxikit-site      # build the site (a folder you choose)
node scripts/check-kits.mjs                        # validate every kit
```

## Adding or changing a kit in this repository

A kit lives in `kits/<name>/` and is described by `kit.json` (the schema is `schema/kit.schema.json`; `scripts/check-kits.mjs` is the exact rule set).

- `name` is the folder name: lowercase letters, digits and hyphens.
- `version` is SemVer, must match `plugin/.claude-plugin/plugin.json` for a plugin, and needs a heading in `CHANGELOG.md`.
- **Bump the version on every change to a shipped file.** CI compares against `main` and fails if a kit's files changed and its version did not. Installed copies only update when the version moves.
- Plugins ship an `INSTALLED.md` (what it adds, what runs by itself, what it reads and writes). It is generated: run `node scripts/gen-installed.mjs` after changing skills, agents, hooks or the `access` section of `kit.json`. CI fails a stale one.
- Say what the kit does on a machine in `access` (reads, writes, network) and keep it true. Hooks are listed from `hooks.json` automatically.
- Install steps in `installBy` must be steps the install test knows: `/plugin marketplace add praxikit/praxikit`, `/plugin install <name>@praxikit`, or `curl -o <file> https://raw.githubusercontent.com/praxikit/praxikit/main/<path>` for a file in this repository. Anything else fails on purpose, so a new kind of step cannot ship untested.
- Free tools only, and no secrets in the repository.

Run the install test for your kit. It installs it into an empty folder with an empty Claude Code config (it needs the `claude` command) and checks what arrives:

```
node scripts/install-test.mjs <name>
```

## Before you open a pull request

CI runs every suite; run the ones for what you touched.

| Changed | Run |
|---|---|
| A kit | `node scripts/check-kits.mjs --base origin/main`, `node scripts/gen-installed.mjs --check`, `node scripts/install-test.mjs <name>`, and the kit's own tests in `kits/<name>/tests/` |
| The site (`site/`) | `node site/test.mjs`, `node site/links.test.mjs`, `node site/a11y.test.mjs`, `node site/edge.test.mjs`, `node site/share.test.mjs` |
| Listings, the scanner or the finder (`scripts/`) | `node scripts/listings.test.mjs`, `node scripts/check-submission.test.mjs`, `node scripts/candidates.test.mjs` |
| The admin app (`api/`) | the matching `node --no-warnings api/test-*.mjs` |
| A workflow | `actionlint` (CI pins and checks the version) |

Changes to the scanner, the listing scripts, the workflows and `api/` need the owner's review (`.github/CODEOWNERS`).

## Pull requests

- Branch from `main`, one change per pull request, and target `main`. Do not stack pull requests on each other.
- Say what changed and how you checked it. If you could not run something, say that.
- CI must be green. The maintainer squash-merges, and the branch is deleted.
- Be kind. Disagree with the work, not the person. Reports about a person's conduct go to the maintainer privately.

## Licence

By contributing you agree your work is released under the repository's MIT licence. A kit you submit must carry a licence that lets others use it, and you must have written it or have permission to list it.
