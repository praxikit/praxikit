// The finder's rules and the card. No network: repositories are fixtures.
import { kitContents, chooseKind, classify, skipReason, score, pickBatch, plainText, buildCard, readMarker, parseCommand, keyOf, QUOTA, KINDS, readSnapshots, addSnapshot, snapshotBody, growthOf, rankRising } from "./candidates.mjs";
let bad = 0;
const must = (c, m) => { if (!c) { bad++; console.error("FAIL " + m); } };
const now = Date.parse("2026-12-16");
const repo = (o = {}) => ({ html_url: "https://github.com/acme/tool", full_name: "acme/tool", name: "tool", owner: { login: "acme" }, description: "Does a thing", stargazers_count: 5000, forks_count: 300, pushed_at: "2026-12-10T00:00:00Z", license: { spdx_id: "MIT" }, archived: false, fork: false, topics: ["mcp-server"], ...o });

// eligibility
const why = (o, extra) => skipReason(repo(o), { now, ...extra });
must(why({}) === "", "a healthy licensed active repository is offered");
must(why({ license: null }) !== "" && why({ license: { spdx_id: "NOASSERTION" } }) !== "", "no licence is not offered");
must(why({ archived: true }) !== "" && why({ fork: true }) !== "" && why({ private: true }) !== "" && why({ disabled: true }) !== "", "archived, forks, private and disabled are not offered");
must(why({ stargazers_count: 99 }) !== "" && why({ stargazers_count: 99 }, { minStars: 50 }) === "", "the star floor is a setting");
must(why({ pushed_at: "2025-06-01T00:00:00Z" }) !== "" && why({ pushed_at: "" }) !== "", "a year without a push, or no date, is not offered");
must(why({}, { seen: new Set(["acme/tool"]) }) !== "" && why({ html_url: "https://github.com/ACME/Tool/" }, { seen: new Set(["acme/tool"]) }) !== "", "already listed or carded is not offered again, whatever the case");
must(why({ html_url: "https://evil.example/acme/tool" }) !== "" && why({ html_url: "https://github.com/acme/tool\nrun" }) !== "" && skipReason(null) !== "", "only plain GitHub repository links pass");

must(why({ size: 355000 }) === "" && why({ size: 3000000 }) !== "" && why({ size: 3000000 }, { maxKb: 5000000 }) === "", "a large repository is offered; only an absurd history size is not");

// kind and rank
must(classify(repo()) === "mcp" && classify(repo({ topics: ["claude-code-plugin"] })) === "plugin" && classify(repo({ topics: ["agent-skills"] })) === "skill" && classify(repo({ topics: ["cursor-rules"] })) === "template", "topics decide the kind");
must(classify(repo({ topics: [] }), "skill") === "skill" && classify(repo({ topics: [] }), "nope") === "", "the search is the fallback; an unknown kind is dropped");
must(score(repo({ stargazers_count: 60000 }), now) > score(repo({ stargazers_count: 600 }), now), "more stars rank higher");
must(score(repo({ stargazers_count: 1000, pushed_at: "2026-12-14T00:00:00Z" }), now) > score(repo({ stargazers_count: 1000, pushed_at: "2026-01-01T00:00:00Z" }), now), "recent work ranks a little higher");
must(score(repo({ stargazers_count: 2000 }), now) < score(repo({ stargazers_count: 200000 }), now) && score(repo({ stargazers_count: 200000 }), now) - score(repo({ stargazers_count: 2000 }), now) < 25, "stars count on a log scale");

// kit files decide whether a repository is a kit at all, and what kind
const kc = (...p) => kitContents(p);
must(kc("src/index.ts", "README.md", "package.json").kinds.size === 0 && chooseKind("mcp", kc("src/index.ts")) === "", "an app with no kit files is not a kit");
must(chooseKind("skill", kc("skills/a/SKILL.md", "skills/b/SKILL.md")) === "skill" && kc("skills/a/SKILL.md", "skills/b/SKILL.md").evidence[0] === "SKILL.md (2)", "SKILL.md files are counted as evidence");
must(chooseKind("mcp", kc(".claude-plugin/plugin.json", "agents/x.md")) === "plugin", "when the topic is not backed by files, the files decide (plugin before the rest)");
must(chooseKind("mcp", kc(".mcp.json", "SKILL.md")) === "mcp", "a topic that the files back up is kept");
must(kc("server.json").kinds.has("mcp") && kc(".claude/agents/reviewer.md").kinds.has("agent") && kc("hooks/hooks.json").kinds.has("hook") && kc(".cursor/rules/a.mdc").kinds.has("template") && kc(".claude/commands/review.md").kinds.has("template"), "each kind has its files");
must(kc("docs/skill.md.bak", "notSKILL.md", "agents/sub/x.md", "agents/README.md", "AGENTS.md", "CLAUDE.md").kinds.size === 0, "near misses are not kit files");
must(buildCard({ repo: repo(), kind: "mcp", scan: null, evidence: ["SKILL.md (3)", "an MCP config"], count: 4, total: 3381 }, now).body.includes("Kit files found: SKILL.md (3), an MCP config, 4 of 3381 files in the repository"), "the card says which kit files were found");

// a balanced batch
const many = [];
for (let i = 0; i < 40; i++) many.push({ repo: repo({ html_url: `https://github.com/a/m${i}` }), kind: "mcp", score: 100 - i });
for (let i = 0; i < 10; i++) many.push({ repo: repo({ html_url: `https://github.com/a/s${i}` }), kind: "skill", score: 50 - i });
for (let i = 0; i < 6; i++) many.push({ repo: repo({ html_url: `https://github.com/a/p${i}` }), kind: "plugin", score: 40 - i });
many.push({ repo: repo({ html_url: "https://github.com/a/h0" }), kind: "hook", score: 5 });
const batch = pickBatch(many, 20);
const n = (k) => batch.filter((b) => b.kind === k).length;
must(batch.length === 20, "a batch has the size asked for");
must(n("skill") >= 5 && n("plugin") >= 4 && n("hook") === 1, "other kinds get their share even when MCP scores higher");
must(new Set(batch.map((b) => b.repo.html_url)).size === 20, "no repository appears twice");
must(pickBatch(many, 5).length === 5 && pickBatch([], 5).length === 0, "small and empty batches work");
must(Object.values(QUOTA).reduce((a, b) => a + b, 0) <= 1.0001, "the quotas add up to at most one batch");

// text from a stranger becomes safe, one-line plain text
const hostile = "Great tool! @everyone see https://evil.example/x #123 `rm -rf /` <img src=x onerror=1> [click](http://a.b)\nSECOND LINE";
const p = plainText(hostile, 300);
must(!/[@`<>\[\]]|https?:|#\d|\n/.test(p) && p.length > 0, "links, mentions, issue numbers, markup and line breaks are removed");
must(plainText("a".repeat(500), 200).length === 200, "text is cut to the length asked for");

// the card
const card = buildCard({ repo: repo({ description: hostile }), kind: "mcp", scan: { sha: "ABCDEF0123456789abcdef", found: { checks: [
  { id: "autorun", status: "pass", note: "" }, { id: "network", status: "flag", note: "8 lines in code that look like network access" },
  { id: "exec", status: "pass", note: "" }, { id: "instructions", status: "pass", note: "" }, { id: "secrets", status: "flag", note: "a credential-looking string in a test file" }] } } }, now);
must(card.title === "Candidate: acme/tool (MCP server)", "the title names the repository and kind");
must(/5\.0k stars/.test(card.body) && /MIT/.test(card.body) && /last push 6 days ago/.test(card.body), "the top line has stars, licence and recency");
must(/Talks to the network from code: Found, look closer/.test(card.body) && /Starts by itself \(hooks, install scripts\): Not found/.test(card.body), "the four touch lines are there");
must(/8 lines in code/.test(card.body) && /Also flagged: secrets/.test(card.body), "flagged notes and other flags are listed");
must(card.body.split("\n").length <= 32, "the card stays short enough for one phone screen or two");
must(!/@everyone|evil\.example|<img|`rm/.test(card.body), "hostile description text never reaches the card");
const noScan = buildCard({ repo: repo(), kind: "mcp", scan: { refusal: {} } }, now);
must(/Checks did not run/.test(noScan.body), "a repository that could not be scanned says so plainly");
const big = buildCard({ repo: repo(), kind: "mcp", scan: { refusal: { text: "<!-- m -->\n### Automated checks\n\nThese checks only read public repositories at so this was not scanned (repository is about 150 MB, over the 100 MB limit) so `x`" } } }, now);
must(/150 MB/.test(big.body) && !big.body.includes("`x`"), "the reason a scan did not run is shown, cleaned");

// the marker and the commands
const m = readMarker(card.body);
must(m && m.url === "https://github.com/acme/tool" && m.kind === "mcp" && m.sha === "abcdef012345" && m.tags.includes("mcp-server"), "the card can be read back");
must(readMarker("<!-- praxikit-candidate {\"url\":\"https://evil.example/a/b\",\"kind\":\"mcp\"} -->") === null, "a marker with a non-GitHub link is refused");
must(readMarker("<!-- praxikit-candidate {\"url\":\"https://github.com/a/b\",\"kind\":\"rm -rf\"} -->") === null, "a marker with an unknown kind is refused");
must(readMarker("<!-- praxikit-candidate {not json} -->") === null && readMarker("") === null && readMarker(undefined) === null, "unreadable markers give null");
must(readMarker("<!-- praxikit-candidate " + JSON.stringify({ url: "https://github.com/a/b", kind: "skill", name: "n`x`", why: "w @all", tags: ["A b", "ok-1"], sha: "zz" }) + " -->").why === "w all", "values read back are cleaned again");

must(JSON.stringify(parseCommand("/approve")) === JSON.stringify({ action: "approve", kind: null, tags: null, why: null }), "/approve alone uses the card as shown");
const a = parseCommand("/approve kind=skill tags=planning,Notes why=Plans work in phases. `x` @all");
must(a.kind === "skill" && a.tags.join() === "planning,notes" && a.why === "Plans work in phases. x all", "/approve takes kind, tags and a note, cleaned");
must(parseCommand("/approve kind=evil").error && parseCommand("/skip").action === "skip" && parseCommand("/later now").action === "later", "bad kinds are refused; /skip and /later parse");
must(parseCommand("hello") === null && parseCommand("/approved") === null && parseCommand("thanks\n/approve") === null && parseCommand("") === null, "only a first line that is a command counts");
must(KINDS.includes("mcp") && keyOf("https://github.com/A/B/") === "a/b", "kinds and keys are as the add-listing workflow expects");

// growth snapshots
let sn = addSnapshot({}, "2026-12-12", { "a/b": 1000, "c/d": 200, "e/f": 5000 });
sn = addSnapshot(sn, "2026-12-19", { "a/b": 1150, "c/d": 205, "e/f": 5400, "g/h": 90 });
must(JSON.stringify(readSnapshots(snapshotBody(sn))) === JSON.stringify(sn), "snapshots survive the issue body round trip");
must(JSON.stringify(readSnapshots("<!-- praxikit-candidate-stars {bad} -->")) === "{}" && JSON.stringify(readSnapshots("")) === "{}" && JSON.stringify(readSnapshots(null)) === "{}", "unreadable snapshot bodies give nothing");
must(Object.keys(readSnapshots('<!-- praxikit-candidate-stars {"2026-12-19":{"A/B":5,"a/b":-1,"x/y":1.5,"ok/ok":7},"nope":{"a/b":1}} -->')["2026-12-19"]).join() === "ok/ok", "only valid keys and counts are kept, and bad dates are dropped");
let manySnaps = {}; for (let i = 1; i <= 12; i++) manySnaps = addSnapshot(manySnaps, "2026-11-" + String(i).padStart(2, "0"), { "a/b": i });
must(Object.keys(manySnaps).length === 8 && Object.keys(manySnaps)[0] === "2026-11-05", "only the newest eight snapshots are kept");
let threw = false; try { addSnapshot({}, "tomorrow", {}); } catch { threw = true; } must(threw, "a bad date is refused");
const g = growthOf(sn, "a/b", "2026-12-19");
must(g && g.gain === 150 && g.days === 7 && g.base === 1000 && g.gainPerWeek === 150 && Math.abs(g.pct - 0.15) < 1e-9, "growth is today's stars against the snapshot a week back");
must(growthOf(sn, "g/h", "2026-12-19") === null && growthOf(sn, "nope/x", "2026-12-19") === null, "a repository first seen today has no baseline yet");
must(growthOf(addSnapshot({}, "2026-12-19", { "a/b": 5 }), "a/b", "2026-12-19") === null, "the first snapshot alone gives no growth");
const s5 = addSnapshot(addSnapshot({}, "2026-12-14", { "a/b": 100 }), "2026-12-19", { "a/b": 150 });
must(growthOf(s5, "a/b", "2026-12-19").gainPerWeek === 70 && growthOf(s5, "a/b", "2026-12-19").days === 5, "a five-day baseline is scaled to a week");
must(growthOf(addSnapshot(addSnapshot({}, "2026-12-18", { "a/b": 100 }), "2026-12-19", { "a/b": 150 }), "a/b", "2026-12-19") === null, "a baseline under three days old is not used");
const rows = ["a/b", "c/d", "e/f"].map((k) => growthOf(sn, k, "2026-12-19"));
must(rankRising(rows).map((r) => r.key).join() === "e/f,a/b", "rising ranks by weekly gain and drops tiny noise (c/d gained 5)");
must(rankRising(rows, { top: 1 }).length === 1 && rankRising([null, ...rows]).length === 2 && rankRising([{ key: "x/y", gain: 100, pct: 0.001, gainPerWeek: 100 }]).length === 0, "top limit, null rows and a negligible percentage are handled");

if (bad) process.exit(1);
console.log("ok: the finder offers only licensed, active, unlisted GitHub repositories, balances kinds, writes a short card from cleaned text, and reads maintainer commands strictly");
