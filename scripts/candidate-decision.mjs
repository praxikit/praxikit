// Runs when someone comments on a candidate issue. Only a maintainer's /approve, /skip or /later does anything.
//   env: GH_TOKEN, GH_REPO, ISSUE_NUMBER, ISSUE_BODY, COMMENT, ACTOR
// /approve starts the add-listing workflow (the same scan and publish as any listing). The comment text is read from the
// environment, never put into a command line, and every value passed on is re-validated in candidates.mjs.
import { execFileSync } from "node:child_process";
import { readMarker, parseCommand } from "./candidates.mjs";

const env = process.env;
const gh = (args, input) => execFileSync("gh", args, { encoding: "utf8", input, stdio: ["pipe", "pipe", "pipe"] });
const say = (text) => gh(["issue", "comment", env.ISSUE_NUMBER, "--body-file", "-"], text);
const cmd = parseCommand(env.COMMENT);
if (!cmd) process.exit(0);

let perm = "none";
try { perm = JSON.parse(gh(["api", `repos/${env.GH_REPO}/collaborators/${encodeURIComponent(env.ACTOR)}/permission`])).permission; } catch { /* not a collaborator */ }
if (!["admin", "maintain", "write"].includes(perm)) { say(`Only maintainers can decide a candidate. @${String(env.ACTOR).replace(/[^A-Za-z0-9-]/g, "")} does not have that access.`); process.exit(0); }

const c = readMarker(env.ISSUE_BODY);
if (!c) { say("This card has no readable candidate data, so nothing was done. Open a new card with the finder."); process.exit(1); }
const label = (name) => gh(["issue", "edit", env.ISSUE_NUMBER, "--add-label", name]);

if (cmd.action === "later") { label("later"); say("Kept open for later."); process.exit(0); }
if (cmd.action === "skip") { label("skipped"); say("Skipped. It will not be offered again."); gh(["issue", "close", env.ISSUE_NUMBER, "--reason", "not planned"]); process.exit(0); }

if (cmd.error) { say(`Not sent: ${cmd.error}.`); process.exit(1); }
const kind = cmd.kind ?? c.kind, tags = (cmd.tags ?? c.tags).join(","), why = cmd.why ?? c.why;
if (!why) { say("Not sent: add a one-sentence note, for example `/approve why=What it does in one sentence`."); process.exit(1); }
gh(["workflow", "run", "add-listing.yml", "--ref", "main", "-f", `name=${c.name}`, "-f", `url=${c.url}`, "-f", `kind=${kind}`, "-f", "source=recommended", "-f", `tags=${tags}`, "-f", `why=${why}`]);
label("approved");
say(`Sent to the add-listing workflow as a ${kind}, with tags: ${tags || "none"}. It scans the repository again, lists it only if the checks allow, and redeploys the site. If that run fails, the reason is in the Actions tab; reopen this issue and comment /approve to try again.\n\nhttps://github.com/${env.GH_REPO}/actions/workflows/add-listing.yml`);
gh(["issue", "close", env.ISSUE_NUMBER, "--reason", "completed"]);
