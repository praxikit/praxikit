# pitch-panel

Put a startup or product idea in front of a six-seat panel that argues against it, then get a verdict, an assumption ledger and one cheap real-world test.

## Install

```
/plugin marketplace add praxikit/praxikit
/plugin install pitch-panel@praxikit
/pitch-panel:grill
```

## What it does

The panel has six seats: CTO (technology), CMO (market and growth), COO (operations and legal), PM (product and demand), CFO (financials) and a devil's advocate who names the one scenario that would end the venture and that no other seat raised. You answer at most five intake questions, once. Each seat then gives a vote, a score from 1 to 5, one objection, what would change its mind, and a number. You also get an assumption ledger, a verdict (Go, Go if, Stop), three conditions, two kill triggers and one test you can run this week, with the pass bar written down before you run it.

Every number is tagged as yours, sourced from a page it opened, or an assumption. It does not predict success and it does not replace talking to people who would pay.

## What it runs, reads, sends and writes

- It adds one skill, `/pitch-panel:grill`, and nothing else. It has no hooks, no scripts and no network code, so nothing runs by itself and the plugin sends nothing anywhere.
- It reads the idea you describe, and files or links you point it at. If your agent has web search it uses it only to check a claim you ask about.
- It writes a file only if you ask: `docs/pitch-panel.md` in your project.
- The default is one pass, which is cheap. Deep mode (a separate sub-agent per seat) is used only when you ask or the stakes are high, and it costs many times more tokens.

`INSTALLED.md` in this folder lists exactly what the plugin adds to your machine and how to remove it: `/plugin uninstall pitch-panel@praxikit`.

Written from scratch for Praxikit, MIT licence. Source and changelog: https://github.com/praxikit/praxikit/tree/main/kits/pitch-panel
