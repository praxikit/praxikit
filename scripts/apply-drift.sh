#!/usr/bin/env bash
# Puts one daily drift run's results on top of the current main (used through scripts/publish-change.sh, which fetches main fresh on every attempt).
# usage: bash scripts/apply-drift.sh <folder holding drift.json, metrics.json and quiet.json from this run>
set -euo pipefail
d=${1:?folder}
cp "$d/drift.json" site/drift.json
cp "$d/metrics.json" site/metrics.json
# the quiet updates are applied as refreshes of what is listed now: an entry removed or edited since the run is not put back or overwritten
if [ "$(tr -d ' \r\n' < "$d/quiet.json")" != "[]" ]; then node scripts/listings.mjs publish --refresh --entry "$d/quiet.json" --file site/listings.json; fi
