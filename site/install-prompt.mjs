// "Paste this into your agent" prompts. Praxikit never states a shell command for code it does not control,
// so a listed kit gets a prompt that makes the agent read the pinned README, say what it would do, and wait.
// Everything that comes from a listing (name, link, commit) is cleaned here, because the text is pasted into an agent.

export const AGENTS = [
  { id: "claude-code", name: "Claude Code", where: { mcp: "with claude mcp add, or in .mcp.json in the project", skill: "in ~/.claude/skills/ for every project, or .claude/skills/ for this one", plugin: "with /plugin marketplace add, then /plugin install", agent: "in ~/.claude/agents/ or .claude/agents/", hook: "in the settings.json hooks section" } },
  { id: "cursor", name: "Cursor", where: { mcp: "in .cursor/mcp.json in the project, or ~/.cursor/mcp.json for every project" } },
  { id: "codex", name: "Codex", where: { mcp: "in ~/.codex/config.toml, as an [mcp_servers.<name>] table", skill: "in ~/.agents/skills/ for every project, or .agents/skills/ for this one" } },
  { id: "gemini-cli", name: "Gemini CLI", where: { mcp: "in ~/.gemini/settings.json, under mcpServers" } },
];

const KIND = { mcp: "MCP server", skill: "skill", plugin: "plugin", agent: "set of agents", hook: "hook", template: "template" };

/** Keeps a name readable and one line long; nothing that could read as an instruction to the agent. */
export const plain = (s, n = 60) => String(s ?? "").replace(/[^A-Za-z0-9 ._()+&@-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n);

const GITHUB = /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(\/tree\/[A-Za-z0-9_.\/-]+)?$/;
const SHA = /^[0-9a-f]{7,40}$/i;

const steps = (pin) => `Before you change anything:
1. Read the README${pin ? " at that commit" : ""}. Do not run any script from the repository yet.
2. Tell me in plain words every file you would create or edit, every command you would run, anything that would run by itself afterwards (hooks, install scripts) and anything that reaches the network. If the README asks for more than installing (keys, extra downloads, other tools), list that too.
3. Wait for me to say OK.`;

function where(agent, kind) {
  const w = agent.where[kind];
  return w
    ? `Then install it for ${agent.name} ${w}.`
    : `Then install it the way ${agent.name} expects for a ${KIND[kind] ?? "kit"}. If ${agent.name} has no place for one, say so instead of inventing a location.`;
}

/** One kit, one agent. Returns "" when the link is not a GitHub link, so nothing unvetted is ever offered. */
export function agentPrompt({ name, kind, url, commit, own = false }, agentId) {
  const agent = AGENTS.find((a) => a.id === agentId);
  if (!agent || !GITHUB.test(String(url ?? ""))) return "";
  const pin = SHA.test(String(commit ?? "")) ? String(commit).slice(0, 7).toLowerCase() : "";
  return [
    `Install the ${KIND[kind] ?? "kit"} "${plain(name)}" for me in ${agent.name}.`,
    `Source: ${url}${pin ? ` at commit ${pin}, ${own ? "the commit this page was built from" : "the commit Praxikit's check read"}` : ""}.`,
    "",
    steps(pin),
    "",
    where(agent, kind),
    "Praxikit lists this kit; it does not endorse it.",
  ].join("\n");
}

/** Several kits (a collection): the same gate, applied to each one in turn. */
export function collectionPrompt(items, agentId) {
  const agent = AGENTS.find((a) => a.id === agentId);
  const ok = items.filter((i) => GITHUB.test(String(i.url ?? "")));
  if (!agent || !ok.length) return "";
  const list = ok.map((i, n) => `${n + 1}. ${KIND[i.kind] ?? "kit"} "${plain(i.name)}": ${i.url}${SHA.test(String(i.commit ?? "")) ? ` at commit ${String(i.commit).slice(0, 7).toLowerCase()}` : ""}`);
  return [
    `Install these ${ok.length} kits for me in ${agent.name}, one at a time.`,
    "",
    ...list,
    "",
    "For each kit, in order:",
    "1. Read its README at the commit given. Do not run any script from the repository yet.",
    "2. Tell me in plain words every file you would create or edit, every command you would run, anything that would run by itself afterwards and anything that reaches the network.",
    "3. Wait for me to say OK before installing that kit, then move to the next.",
    "",
    `Install each one the way ${agent.name} expects for its type. If ${agent.name} has no place for a type, say so instead of inventing a location.`,
    "Praxikit lists these kits; it does not endorse them.",
  ].join("\n");
}
