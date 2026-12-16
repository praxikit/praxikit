// installFor: a reviewed, per-agent block a person can copy, for a kit whose README gives one (usually an MCP config).
// It is data, never a command Praxikit runs or tells you to run: Praxikit does not control the code behind a listing, so a block is shown
// as "copied from the author's README at the commit that was read, not run by us". Kept free of everything else so the schema check,
// the listing check and the page builder all apply the same rules.
//
//   "installFor": { "cursor": { "format": "json", "where": ".cursor/mcp.json", "body": "{ ... }", "source": "https://github.com/o/r/blob/<commit>/README.md", "status": "unverified" } }

export const AGENT_IDS = ["claude-code", "cursor", "codex", "gemini-cli"];
export const FORMATS = ["json", "toml", "yaml", "text"];
export const MAX_BODY = 1500, MAX_LINES = 40;
const WHERE = /^[A-Za-z0-9_.\/~<>{}-]{1,100}$/;
const BLOB = /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/blob\/([0-9a-f]{40})\/([A-Za-z0-9_.\/-]{1,160})$/;
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f]/;

/**
 * Problems with an installFor value, as plain sentences; an empty list means it is fine.
 * ctx.url and ctx.commit: for a listing, the repository and the commit that was reviewed. The block must come from that repository's
 * files at that commit, so the page can say exactly what was read. Without them (our own kits) the source link is optional.
 */
export function installForProblems(v, ctx = {}) {
  if (v === undefined) return [];
  if (!v || typeof v !== "object" || Array.isArray(v)) return ["installFor must be an object keyed by agent"];
  const keys = Object.keys(v), e = [];
  if (!keys.length) e.push("installFor must name at least one agent");
  for (const id of keys) {
    const at = `installFor.${String(id).slice(0, 20)}`, b = v[id];
    if (!AGENT_IDS.includes(id)) { e.push(`${at}: agent must be one of ${AGENT_IDS.join(", ")}`); continue; }
    if (!b || typeof b !== "object" || Array.isArray(b)) { e.push(`${at}: must be an object`); continue; }
    for (const k of Object.keys(b)) if (!["format", "where", "body", "source", "status"].includes(k)) e.push(`${at}: unknown field ${String(k).slice(0, 20)}`);
    if (!FORMATS.includes(b.format)) e.push(`${at}.format must be one of ${FORMATS.join(", ")}`);
    if (typeof b.where !== "string" || !WHERE.test(b.where)) e.push(`${at}.where must be a file path of 1 to 100 plain characters`);
    if (typeof b.body !== "string" || !b.body.trim() || b.body.length > MAX_BODY || b.body.split("\n").length > MAX_LINES || CONTROL.test(b.body)) e.push(`${at}.body must be 1 to ${MAX_BODY} characters, at most ${MAX_LINES} lines, plain text`);
    if (b.status !== "unverified") e.push(`${at}.status must be "unverified": nothing here is run by Praxikit`);
    if (b.source !== undefined || ctx.url) {
      const m = typeof b.source === "string" && !b.source.includes("..") ? BLOB.exec(b.source) : null;
      if (!m) e.push(`${at}.source must be a github.com .../blob/<40-character commit>/<file> link`);
      else if (ctx.url) {
        const repo = /^https:\/\/github\.com\/([^/]+)\/([^/]+)$/.exec(String(ctx.url));
        if (!repo || repo[1].toLowerCase() !== m[1].toLowerCase() || repo[2].toLowerCase() !== m[2].toLowerCase()) e.push(`${at}.source must be a file in the listed repository`);
        else if (ctx.commit && m[3] !== ctx.commit) e.push(`${at}.source must be at the commit that was reviewed`);
      }
    }
  }
  return e;
}
