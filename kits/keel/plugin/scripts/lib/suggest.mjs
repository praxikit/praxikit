/**
 * Keel's cost suggestions: plain rules over numbers Keel already has, never a model call, so a tip costs no tokens. They are shown
 * to the person in the footer line (a system message the model does not read) and each one appears at most once per session.
 * Turn them off with "defaults": { "suggest": false } in .keel/config.json.
 *
 *   ctx: { cfg, session: { model id: { cost } }, routed: number of routing outcomes logged, said: ids already shown this session }
 * Returns the first rule that applies that has not been said yet: { id, text } or null.
 */
const family = (id) => /^claude-([a-z]+)-/.exec(String(id))?.[1] ?? String(id);

/** The share of the session's estimated spend per model family: { opus: 0.8, sonnet: 0.2 }, and the total. */
export function shares(session) {
  const by = {}; let total = 0;
  for (const [id, r] of Object.entries(session ?? {})) { const c = Number(r?.cost) || 0; by[family(id)] = (by[family(id)] ?? 0) + c; total += c; }
  for (const k of Object.keys(by)) by[k] = total > 0 ? by[k] / total : 0;
  return { by, total };
}

export const RULES = [
  { id: "init", test: (c) => !c.cfg?.roles,
    text: () => "Keel is not set up for this project yet: /keel:init picks the lead, worker and scout models, so work is sent to the cheapest model that can do it." },
  { id: "top-share", test: (c, s) => s.total >= 1 && (s.by.fable ?? 0) >= 0.3,
    text: (c, s) => `${Math.round(s.by.fable * 100)}% of this session's estimated spend is on fable. Keep it for work where being wrong is costly; opus plans and sonnet builds for a fraction of the price (/keel:route).` },
  { id: "lead-share", test: (c, s) => s.total >= 1 && ((s.by.opus ?? 0) + (s.by.fable ?? 0)) >= 0.8 && !(s.by.fable >= 0.3),
    text: (c, s) => `${Math.round(((s.by.opus ?? 0) + (s.by.fable ?? 0)) * 100)}% of this session's estimated spend is on opus. Build steps with a clear check can run on sonnet: brief them out with /keel:delegate, or switch with /model sonnet for the build phase.` },
  { id: "unrouted", test: (c, s) => s.total >= 2 && !(c.routed > 0),
    text: () => "No task has been routed in this project yet. /keel:route picks the cheapest model that can do a task and be checked, and learns from the outcomes." },
];

export function suggest(ctx) {
  if (ctx?.cfg?.defaults?.suggest === false) return null;
  const s = shares(ctx?.session), said = new Set(ctx?.said ?? []);
  for (const r of RULES) if (!said.has(r.id) && r.test(ctx, s)) return { id: r.id, text: r.text(ctx, s) };
  return null;
}
