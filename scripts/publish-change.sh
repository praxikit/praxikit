#!/usr/bin/env bash
# Makes a change to the listing files on top of the NEWEST main and pushes it; if someone else pushed first, it starts again from the new main.
#
# Why it exists: the change used to be made first and rebased afterwards, and the workflows queued behind one shared concurrency group, where
# GitHub keeps only one waiting run and silently cancels older ones. A queued removal could vanish, and a change made from a stale snapshot could
# overwrite a newer one. Here nothing waits in a queue, and every attempt re-applies the change to what main looks like at that moment.
#
# usage: bash scripts/publish-change.sh "commit message" "path path ..." -- command [args...]
#   The command runs inside the repository after main is checked out fresh. If it fails, this script fails with its exit code (a refusal is not retried).
set -euo pipefail

msg=${1:?commit message}; paths=${2:?paths to add}; shift 2
[ "${1:-}" = "--" ] && shift
[ "$#" -gt 0 ] || { echo "no command given" >&2; exit 2; }

git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"

for attempt in 1 2 3 4 5 6; do
  git fetch --quiet origin main
  git reset --quiet --hard origin/main
  "$@"
  # shellcheck disable=SC2086  # $paths is a short, fixed list of file names written in the workflow
  git add $paths
  if git diff --cached --quiet; then echo "Nothing to change on the newest main."; exit 0; fi
  git commit --quiet -m "$msg"
  if git push --quiet origin HEAD:main; then echo "Pushed on attempt $attempt."; exit 0; fi
  echo "main moved while this ran; starting again from the newest main (attempt $attempt of 6)." >&2
  sleep $((attempt * ${PUBLISH_RETRY_DELAY:-4}))
done
echo "Could not push after 6 attempts." >&2
exit 1
