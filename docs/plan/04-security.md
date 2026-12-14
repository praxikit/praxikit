# Security notes — praxikit

The living security document is [`../security.md`](../security.md): what protects what, the secrets table with rotation, backups and recovery, and the review log. This file only holds what the plan needs to track.

## Open items (2026-12-14)
- The Cloudflare deploy token is broad (Workers, routes, DNS, D1). Scope it down or rotate it yearly. One token was exposed in a pasted screen on 2026-11-15 and revoked.
- Two-factor for the GitHub org and for Cloudflare: confirm it is on.
- Dashboard hardening listed in `security.md` (WAF rate limit on `/api/*` and `/auth/*`, Bot Fight Mode): confirm done.
- Four Dependabot pull requests are over four weeks old (checkout, setup-node, upload-artifact, download-artifact). Actions are pinned by commit, so an update is a deliberate bump: take them or close them.
- Third-party kits are listed at a reviewed commit but installs follow the author's latest version. The site says so and the drift job flags changes; this stays an accepted limit.
- Approval rights are an org owner or a `maintainers` team member. Keep that team small; there is no second approver.
