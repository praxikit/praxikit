// Finds the MCP config blocks a README gives for a specific agent, so a maintainer can approve them onto a listing (installFor) from the review card.
// Pure text work: nothing is run, fetched or parsed as code. A block is offered only when
//   - it is a fenced json, toml or yaml block that looks like an MCP server entry,
//   - the text just above it names one agent clearly (Cursor, Codex, Gemini CLI, Claude Code; "Claude Desktop" is not Claude Code, so it is not offered),
//   - it fits the installFor limits and holds nothing that looks like a real secret.
// Everything else is counted, not shown, so the card says how much was left out.
import { installForProblems, MAX_BODY, MAX_LINES } from "../site/install-for.mjs";

const WHERE = { "claude-code": { json: ".mcp.json" }, cursor: { json: ".cursor/mcp.json" }, codex: { toml: "~/.codex/config.toml" }, "gemini-cli": { json: "~/.gemini/settings.json" } };
const FORMAT = { json: "json", jsonc: "json", json5: "json", toml: "toml", yaml: "yaml", yml: "yaml" };
const SECRET = /(ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|xox[bpa]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY)/;
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f]/;

/** Does a block look like an MCP server entry? Cheap text tests, by format. */
export function looksLikeMcp(body, format) {
  if (format === "json") return /"(mcpServers|mcp_servers|servers|mcp)"\s*:\s*\{/.test(body) && /"(command|url|serverUrl|httpUrl)"\s*:/.test(body);
  if (format === "toml") return /^\s*\[mcp_servers\.[A-Za-z0-9_-]+\]/m.test(body) && /^\s*(command|url)\s*=/m.test(body);
  if (format === "yaml") return /^\s*(mcpServers|mcp_servers)\s*:/m.test(body) && /^\s*(command|url)\s*:/m.test(body);
  return false;
}

/** The one agent the text above a block names, or null when it names none or several. "Claude Desktop" does not count as Claude Code. */
export function agentOf(context) {
  const t = String(context ?? "").toLowerCase().replace(/claude desktop/g, " ");
  const hit = [];
  if (/\bcursor\b/.test(t)) hit.push("cursor");
  if (/\bcodex\b/.test(t)) hit.push("codex");
  if (/\bgemini\b/.test(t)) hit.push("gemini-cli");
  if (/\bclaude code\b|\bclaude mcp\b|\.mcp\.json/.test(t)) hit.push("claude-code");
  return hit.length === 1 ? hit[0] : null;
}

/**
 * Blocks from a README: { blocks: [{ agent, format, where, body, line }], skipped: n }.
 * At most one block per agent (the first), at most four in all. `skipped` counts MCP-looking blocks that were left out and why not: no clear agent, too long,
 * a secret-like string, a format that does not fit the agent's file.
 */
export function extractConfigs(readme) {
  const lines = String(readme ?? "").replace(/\r\n?/g, "\n").split("\n");
  const blocks = [], seen = new Set();
  let skipped = 0, heading = "", i = 0;
  while (i < lines.length) {
    const h = /^#{1,6}\s+(.*)$/.exec(lines[i]);
    if (h) { heading = h[1]; i++; continue; }
    const f = /^(\s*)(`{3,}|~{3,})\s*([A-Za-z0-9]*)[^`]*$/.exec(lines[i]);
    if (!f) { i++; continue; }
    const start = i, fence = f[2], lang = f[3].toLowerCase();
    let j = i + 1; const body = [];
    while (j < lines.length && !lines[j].trimStart().startsWith(fence[0].repeat(fence.length))) body.push(lines[j++]);
    i = j + 1;
    const format = FORMAT[lang] ?? (!lang && /^\s*\{/.test(body[0] ?? "") ? "json" : null);
    const text = body.join("\n").replace(/\s+$/, "");
    if (!format || !looksLikeMcp(text, format)) continue;
    // what the author wrote just above: the nearest heading and the last few non-empty lines before the fence
    const above = []; for (let k = start - 1; k >= 0 && above.length < 3; k--) { if (/^#{1,6}\s/.test(lines[k])) break; if (lines[k].trim()) above.unshift(lines[k]); }
    const agent = agentOf(`${heading}\n${above.join("\n")}`);
    const where = agent ? WHERE[agent][format] : null;
    if (!agent || !where || seen.has(agent)) { skipped++; continue; }
    if (text.length > MAX_BODY || text.split("\n").length > MAX_LINES || CONTROL.test(text) || SECRET.test(text) || /<!--|-->|`{3,}|~{3,}/.test(text)) { skipped++; continue; }
    seen.add(agent);
    blocks.push({ agent, format, where, body: text, line: start + 1 });
    if (blocks.length === 4) break;
  }
  return { blocks, skipped };
}

/**
 * The installFor object for the blocks a maintainer picked, from what the card kept: { agent, format, where, body, commit, path } each.
 * Every block is checked again against the listed repository and the commit it was read at, so a hand-edited card cannot add anything else.
 */
export function installForFrom(url, configs, picked) {
  const out = {};
  for (const n of picked ?? []) {
    const c = configs?.[n - 1];
    if (!c) continue;
    const one = { format: c.format, where: c.where, body: c.body, source: `${url}/blob/${c.commit}/${c.path}`, status: "unverified" };
    if (!installForProblems({ [c.agent]: one }, { url, commit: c.commit }).length) out[c.agent] = one;
  }
  return Object.keys(out).length ? out : null;
}
