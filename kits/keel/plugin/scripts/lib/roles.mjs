/**
 * Keel's three model roles, and how they become the settings the rest of Keel already reads.
 *   lead    plans, critiques, decides and writes the hand-off: judgement, a few long turns (opus or fable)
 *   worker  builds and reviews from a written brief: the bulk of the tokens (sonnet or opus)
 *   scout   finds and measures, read-only: the cheapest tokens (haiku or sonnet)
 *   top     where a task goes when the lead tier failed its check twice (fable, or the lead itself to stop escalation at the lead)
 * The lead of the running session is the person's own /model choice; Keel cannot change it. Everything else it can: the sub-agent
 * tiers and the router's ladder. Pure functions, no files: init.mjs reads and writes.
 */
export const ORDER = ["haiku", "sonnet", "opus", "fable"];
export const CHOICES = { lead: ["opus", "fable"], worker: ["sonnet", "opus"], scout: ["haiku", "sonnet"], top: ["opus", "fable"] };
export const PRESETS = {
  balanced: { lead: "opus", worker: "sonnet", scout: "haiku", top: "fable", about: "Opus plans and critiques, Sonnet builds, Haiku looks things up, Fable only when Opus fails twice. The default." },
  quality: { lead: "fable", worker: "opus", scout: "haiku", top: "fable", about: "Fable plans and critiques, Opus builds. Best results, highest cost; for work where being wrong is expensive." },
  frugal: { lead: "opus", worker: "sonnet", scout: "haiku", top: "opus", about: "Like balanced, but nothing escalates past Opus. Fable is never used by Keel." },
};
const rank = (m) => ORDER.indexOf(m);

/** { ok, problems[] } for a set of roles. Each model must be one the role allows, and the lead must be at least as capable as the worker, and the worker as the scout. */
export function checkRoles(r) {
  const problems = [];
  for (const role of Object.keys(CHOICES)) if (!CHOICES[role].includes(r?.[role])) problems.push(`${role} must be one of ${CHOICES[role].join(", ")} (got ${r?.[role] ?? "nothing"})`);
  if (!problems.length) {
    if (rank(r.lead) < rank(r.worker)) problems.push(`the lead (${r.lead}) must be at least as capable as the worker (${r.worker})`);
    if (rank(r.worker) < rank(r.scout)) problems.push(`the worker (${r.worker}) must be at least as capable as the scout (${r.scout})`);
    if (rank(r.top) < rank(r.lead)) problems.push(`top (${r.top}) must be at least as capable as the lead (${r.lead})`);
  }
  return { ok: problems.length === 0, problems };
}

/** The settings those roles mean: the router's ladder, the sub-agent tiers and the allowed models. Throws on an inconsistent set. */
export function rolesToConfig(r) {
  const c = checkRoles(r);
  if (!c.ok) throw new Error(c.problems.join("; "));
  const models = [...new Set([r.scout, r.worker, r.lead, r.top])].sort((a, b) => rank(a) - rank(b));
  return {
    roles: { lead: r.lead, worker: r.worker, scout: r.scout, top: r.top },
    models,
    ladder: { haiku: r.scout, sonnet: r.worker, think: r.lead, top: r.top },
    tiers: { scout: r.scout, builder: r.worker, reviewer: r.worker, critic: r.lead },
  };
}

/** Per-million-token list prices for a model name like "opus", from prices.json: { input, output } or null. */
export function priceOf(prices, model) {
  const keys = Object.keys(prices?.models ?? {}).filter((k) => k.startsWith(`claude-${model}-`)).sort().reverse();
  const p = keys.length ? prices.models[keys[0]] : null;
  return p ? { input: p.input, output: p.output, id: keys[0] } : null;
}
