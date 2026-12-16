#!/usr/bin/env node
// Tests the share images and page headings: the card drawing (valid PNG, same bytes for the same input, text cut at words, nothing odd drawn), and, on the
// real catalogue, that every kit, listing and install page names its own image, that the file exists, and that titles and descriptions are unique and sized
// for a search result. Run from the repo root: node site/share.test.mjs
import { mkdtempSync, readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { ogCard, plainCaps, wrap } from "./og.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const failures = [], must = (c, m) => { if (!c) failures.push(m); };
const mark = { blocks: [[0, 0], [8, 0], [0, 8], [0, 16], [8, 16], [0, 24]], spark: [16, 8] };

// ---- text
must(plainCaps("Plugin · built by Praxikit") === "PLUGIN - BUILT BY PRAXIKIT", "separators become a dash");
must(plainCaps("héllo <script>alert(1)</script>") === "H LLO SCRIPT ALERT(1) SCRIPT" || !/[<>]/.test(plainCaps("<script>")), "anything the font cannot draw is dropped");
must(plainCaps(null) === "" && plainCaps(undefined) === "", "nothing is fine");
must(JSON.stringify(wrap("one two three four", 9, 5)) === '["ONE TWO","THREE","FOUR"]', "wrap breaks at spaces");
must(wrap("a ".repeat(100), 20, 2).length === 2 && wrap("a ".repeat(100), 20, 2)[1].endsWith("..."), "too much text ends in an ellipsis on the last line");
must(wrap("x".repeat(50), 20, 5).every((l) => l.length <= 20), "a word longer than the line is cut to fit");
must(wrap("anything", 20, 0).length === 0, "no room, no lines");

// ---- the card
const card = { kicker: "Plugin · built by Praxikit", title: "keel", blurb: "Plan with a critique gate.", foot: "v0.8.1" };
const a = ogCard(card, mark), b = ogCard(card, mark);
must(a.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) && a.readUInt32BE(16) === 1200 && a.readUInt32BE(20) === 630, "a PNG, 1200 by 630");
must(a.equals(b), "the same input draws the same bytes");
must(!a.equals(ogCard({ ...card, title: "other" }, mark)), "a different name draws a different card");
must(a.length < 120000, `a card stays small (${a.length} bytes)`);
for (const odd of [{ title: "" }, { title: "x".repeat(300), blurb: "y".repeat(2000) }, { title: "日本語", blurb: "emoji 🎉" }, { kicker: "", foot: "" }]) {
  let ok = true; try { ogCard({ ...card, ...odd }, mark); } catch { ok = false; } must(ok, `odd input does not break the card: ${JSON.stringify(odd).slice(0, 40)}`);
}

// ---- the real catalogue
const out = join(mkdtempSync(join(tmpdir(), "share-")), "out");
const r = spawnSync("node", [join(here, "build.mjs"), "--out", out], { encoding: "utf8" });
must(r.status === 0, "the catalogue builds: " + String(r.stderr).slice(0, 200));
if (r.status === 0) {
  const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : p.endsWith(".html") ? [p] : []; });
  const pages = walk(out).map((f) => ({ rel: f.slice(out.length + 1).replace(/\\/g, "/"), html: readFileSync(f, "utf8") })).filter((p) => !/^(404|app-shell)/.test(p.rel));
  const meta = (h, re) => (re.exec(h)?.[1] ?? "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  const titles = new Map(), descs = new Map();
  for (const p of pages) {
    const t = meta(p.html, /<title>(.*?)<\/title>/), d = meta(p.html, /<meta name="description" content="(.*?)">/);
    must(t.length > 0 && t.length <= 75, `${p.rel}: title is 1 to 75 characters (${t.length})`);
    must(d.length >= 25 && d.length <= 160, `${p.rel}: description is 25 to 160 characters (${d.length})`);
    titles.set(t, [...(titles.get(t) ?? []), p.rel]); descs.set(d, [...(descs.get(d) ?? []), p.rel]);
  }
  must([...titles.values()].every((v) => v.length === 1), "every title is different: " + [...titles].filter(([, v]) => v.length > 1).map(([t]) => t).slice(0, 3).join(" | "));
  must([...descs.values()].every((v) => v.length === 1), "every description is different: " + [...descs].filter(([, v]) => v.length > 1).map(([t]) => t.slice(0, 40)).slice(0, 3).join(" | "));
  const own = pages.filter((p) => /^(k|l|i)\/[^/]+\/index\.html$/.test(p.rel));
  must(own.length >= 30, "kit, listing and install pages were found");
  const imgs = new Set();
  for (const p of own) {
    const src = /og:image" content="https:\/\/praxikit\.com\/(og\/[^"]+\.png)"/.exec(p.html)?.[1];
    must(!!src && existsSync(join(out, src)), `${p.rel}: names its own share image and the file exists`);
    must(/og:image:alt" content="[^"]{20,}"/.test(p.html) && !/six teal blocks/.test(p.html), `${p.rel}: the image has its own alt text`);
    if (src) imgs.add(src);
  }
  must(imgs.size >= 30 && readdirSync(join(out, "og")).length === imgs.size, "one image per kit and listing, and no stray files");
  const home = pages.find((p) => p.rel === "index.html").html;
  must(home.includes('og:image" content="https://praxikit.com/og.png"'), "the home page keeps the main card");
}

if (failures.length) { console.error("FAIL\n- " + failures.join("\n- ")); process.exit(1); }
console.log("ok: every kit and listing has its own share image and alt text, every title and description is unique and sized for a search result, and the card drawing is deterministic and safe on odd input");
