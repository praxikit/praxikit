// The Admin tab and the signed-in-only bits are hidden by one rule and shown by another. They only work if both
// are in the same CSS layer (a later layer beats an earlier one whatever the specificity). Checked on the built style.css.
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const out = mkdtempSync(join(tmpdir(), "praxikit-nav-"));
execFileSync(process.execPath, ["site/build.mjs", "--out", out], { stdio: "ignore" });
const css = readFileSync(join(out, "style.css"), "utf8");

// which layer block a position falls in
const layerAt = (i) => { let name = null; const re = /@layer (\w+) \{/g; let m; while ((m = re.exec(css)) && m.index < i) name = m[1]; return name; };
const at = (s) => { const i = css.indexOf(s); if (i < 0) throw new Error("missing rule: " + s); return layerAt(i); };

const checks = [
  ["the Admin tab", ".top nav a.admin-tab, .when-in {", "html[data-admin] .top nav a.admin-tab {"],
  ["signed-in-only text", ".top nav a.admin-tab, .when-in {", "html[data-in] .when-in {"],
];
let bad = 0;
for (const [what, hide, show] of checks) {
  const a = at(hide), b = at(show);
  if (a !== b) { console.error(`FAIL ${what}: hidden in layer "${a}" but shown in layer "${b}", so it would never show`); bad++; }
}
if (css.indexOf("html[data-admin] .top nav a.admin-tab {") < css.indexOf(".top nav a.admin-tab, .when-in {")) { console.error("FAIL the show rule must come after the hide rule"); bad++; }
if (bad) process.exit(1);
console.log("ok: the Admin tab's show and hide rules are in the same layer");
