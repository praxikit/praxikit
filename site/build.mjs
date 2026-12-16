#!/usr/bin/env node
/**
 * Builds the Praxikit catalog as static HTML. No dependencies.
 *
 *   node site/build.mjs [--root <repo dir>] [--out <dir>]
 *
 * Reads  <root>/kits/<name>/{kit.json,CHANGELOG.md,plugin/skills,plugin/agents}
 *        <root>/site/listings.json, site/drift.json
 * Writes <out>/index.html, 404.html, c/<collection>/index.html, k/<kit>/index.html, versions.json, style.css
 *
 * Every string that comes from a manifest or data file goes through esc(). Links are relative so the
 * site lives at one address, set in site/config.json.
 * Our own inline scripts carry a data-site attribute so the test can prove no other script exists.
 */
import { readFileSync, readdirSync, existsSync, mkdirSync, writeFileSync, rmSync, copyFileSync, appendFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";
import { deflateSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { AGENTS, agentPrompt, collectionPrompt } from "./install-prompt.mjs";
import { ogCard } from "./og.mjs";
import { validateListing, validMetric, healthScore, isNew, fmtStars } from "./listings.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > -1 ? process.argv[i + 1] : d; };
const ROOT = arg("--root", join(here, ".."));
const OUT = arg("--out", join(ROOT, "site", "dist"));
const REPO = "https://github.com/praxikit/praxikit";
// site/config.json: { "app": "https://..." } is the address of the admin app that takes submissions
const CONFIG = (() => { try { return JSON.parse(readFileSync(arg("--config", join(ROOT, "site", "config.json")), "utf8")); } catch { return {}; } })();
const APP = typeof CONFIG.app === "string" && /^https:\/\/[A-Za-z0-9.-]+(:\d+)?$/.test(CONFIG.app.replace(/\/+$/, "")) ? CONFIG.app.replace(/\/+$/, "") : "";
// site/config.json "site" is the public address of the site (with the app on the same address, accounts live there too)
const SITE_OK = typeof CONFIG.site === "string" && /^https:\/\/[A-Za-z0-9.-]+(:\d+)?\/?$/.test(CONFIG.site) ? CONFIG.site.replace(/\/+$/, "") + "/" : "";
const HOME_URL = SITE_OK || "https://praxikit.com/";
const hashStr = (t) => { let h = 5381; for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) >>> 0; return h.toString(36); };

const KIND_LABEL = { plugin: "Plugin", skill: "Skill", agent: "Agent", hook: "Hook", mcp: "MCP config", template: "Template", adapter: "Adapter" };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
// first sentence, capped, so long "Use when..." trigger text does not fill the page
const short = (s) => { const t = String(s ?? ""); const m = /^(.{20,200}?[.!?])(\s|$)/.exec(t); return m ? m[1] : t.length > 200 ? t.slice(0, 197) + "..." : t; };
// escape first, then turn `code` spans into <code>; the only markup this adds is our own tag
// Older stored notes lost the "(s)" plural and read "8 line s"; show them as "8 lines".
const fixPlural = (s) => String(s ?? "").replace(/(\w) s\b(?!['’])/g, "$1s");
const md = (s) => esc(s).replace(/`([^`]+)`/g, "<code>$1</code>");
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));
const kindOf = (k) => KIND_LABEL[k.kind] ?? k.kind;
const dateOf = (head) => /(\d{4}-\d{2}-\d{2})/.exec(head ?? "")?.[1] ?? "";
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

// ---------- load ----------
function frontmatter(file) {
  const t = readFileSync(file, "utf8");
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(t);
  const get = (k) => (m ? (new RegExp(`^${k}:\\s*(.+)$`, "m").exec(m[1])?.[1] ?? "").trim() : "");
  return { name: get("name"), description: get("description") };
}
function listAdds(dir) {
  const out = { skills: [], agents: [] };
  const sk = join(dir, "plugin", "skills"), ag = join(dir, "plugin", "agents");
  if (existsSync(sk)) for (const d of readdirSync(sk, { withFileTypes: true })) {
    const f = join(sk, d.name, "SKILL.md");
    if (d.isDirectory() && existsSync(f)) out.skills.push(frontmatter(f));
  }
  if (existsSync(ag)) for (const f of readdirSync(ag).filter((x) => x.endsWith(".md"))) out.agents.push(frontmatter(join(ag, f)));
  return out;
}
function listHooks(dir) {
  const f = join(dir, "plugin", "hooks", "hooks.json");
  if (!existsSync(f)) return [];
  let j; try { j = readJson(f); } catch { return []; }
  const out = [];
  for (const [event, groups] of Object.entries(j.hooks ?? {})) for (const g of groups ?? []) for (const h of g.hooks ?? []) {
    const script = (h.args ?? []).map((a) => String(a).split("/").pop()).find((a) => /\.(mjs|js|sh|py)$/.test(a)) ?? String(h.command ?? "");
    out.push({ event, matcher: g.matcher ?? "", script });
  }
  return out;
}
function parseChangelog(text) {
  const entries = [];
  for (const block of text.split(/^## /m).slice(1)) {
    const [head, ...rest] = block.split("\n");
    const bullets = rest.filter((l) => l.startsWith("- ")).map((l) => l.slice(2).trim());
    entries.push({ head: head.trim(), bullets });
  }
  return entries;
}
function loadKits() {
  const kitsDir = join(ROOT, "kits");
  if (!existsSync(kitsDir)) return [];
  return readdirSync(kitsDir, { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(join(kitsDir, d.name, "kit.json")))
    .map((d) => {
      const dir = join(kitsDir, d.name);
      const k = readJson(join(dir, "kit.json"));
      // the name becomes a folder and a web address: it must be the folder's own name, in the plain form every page and link assumes
      if (k.name !== d.name || !/^[a-z0-9][a-z0-9-]*$/.test(String(k.name))) throw new Error(`kits/${d.name}/kit.json: "name" must equal the folder name and use lowercase letters, digits and hyphens`);
      const cl = join(dir, "CHANGELOG.md");
      return { ...k, collections: k.collections ?? [], limits: k.limits ?? [], install: k.install ?? [], tags: k.tags ?? [], changelog: existsSync(cl) ? parseChangelog(readFileSync(cl, "utf8")) : [], adds: listAdds(dir), hooks: listHooks(dir) };
    }).sort((a, b) => a.name.localeCompare(b.name));
}
/** Other people's kits (listed, or marked as the owner's picks) from site/listings.json. A bad entry stops the build. */
function loadListings() {
  const f = join(ROOT, "site", "listings.json");
  if (!existsSync(f)) return [];
  const items = readJson(f);
  if (!Array.isArray(items)) throw new Error("listings.json must be a list");
  for (const l of items) {
    const problems = validateListing(l);
    if (problems.length) throw new Error(`listings: ${String(l?.name ?? "entry").slice(0, 40)}: ${problems.join("; ")}`);
  }
  return items;
}

// ---------- build-time facts: commit, trust checks ----------
function commitInfo() {
  const sha = process.env.GITHUB_SHA || (() => { try { return execFileSync("git", ["-C", ROOT, "rev-parse", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return ""; } })();
  return /^[0-9a-f]{7,40}$/.test(sha) ? sha : "";
}
const SHA = commitInfo();
const BUILT = new Date().toISOString().slice(0, 10);
const NET = /\bfetch\s*\(|node:https?|node:net|node:dgram|node:child_process|XMLHttpRequest|WebSocket/;
function scriptFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? scriptFiles(join(dir, e.name)) : /\.(mjs|js)$/.test(e.name) ? [join(dir, e.name)] : []));
}
/** Checks computed from the files at build time. A failing check is shown as failing, never hidden. */
function trustChecks(k) {
  const dir = join(ROOT, "kits", k.name);
  const out = [];
  const need = ["name", "kind", "collections", "tags", "version", "promise", "install", "limits"];
  const missing = need.filter((f) => k[f] === undefined || k[f] === "" || (Array.isArray(k[f]) && !k[f].length && f !== "tags"));
  out.push({ ok: !missing.length, text: missing.length ? `Manifest is missing: ${missing.join(", ")}` : "Manifest has every required field" });
  out.push({ ok: k.changelog.some((e) => e.head.split(/\s+/)[0] === k.version), text: `Changelog has an entry for v${k.version}` });
  if (k.kind === "plugin" || existsSync(join(dir, "plugin", ".claude-plugin", "plugin.json"))) {
    const pj = join(dir, "plugin", ".claude-plugin", "plugin.json");
    let pv = null; try { pv = readJson(pj).version; } catch { /* missing */ }
    out.push({ ok: pv === k.version, text: pv === k.version ? "Plugin manifest version matches the kit version" : `Plugin manifest version (${pv ?? "missing"}) does not match v${k.version}` });
    const files = scriptFiles(join(dir, "plugin", "scripts"));
    const bad = files.filter((f) => NET.test(readFileSync(f, "utf8")));
    out.push({ ok: !bad.length, text: files.length ? (bad.length ? `Network or process code found in ${bad.length} of ${files.length} scripts` : `${plural(files.length, "script")} scanned: no network or child-process code`) : "No scripts to scan" });
  }
  const lic = join(ROOT, "LICENSE");
  out.push({ ok: existsSync(lic) && /MIT License/.test(readFileSync(lic, "utf8")), text: "MIT licence file at the repository root" });
  const tdir = join(dir, "tests");
  const tests = existsSync(tdir) ? readdirSync(tdir).filter((f) => /\.test\.m?js$/.test(f)).length : 0;
  out.push({ ok: tests > 0, text: tests ? `${plural(tests, "test file")} in the kit; CI runs them on every push` : "No test files" });
  return out;
}

// ---------- html pieces ----------
// The mark: building blocks (kits) assembled into a P. The one block set apart in amber is the pick.
const BLOCKS = [[0, 0], [8, 0], [0, 8], [0, 16], [8, 16], [0, 24]]; // x, y of each block on a 3 by 4 grid (6 wide, 2 gap)
const SPARK = [16, 8];
const mark = (fill, spark) => BLOCKS.map(([x, y]) => `<rect x="${x}" y="${y}" width="6" height="6" rx="1.4" fill="${fill}"/>`).join("") + `<rect x="${SPARK[0]}" y="${SPARK[1]}" width="6" height="6" rx="1.4" fill="${spark}"/>`;
const LOGO = `<svg class="logo" viewBox="0 0 22 30" width="22" height="30" aria-hidden="true" focusable="false">${mark("var(--accent)", "var(--spark)")}</svg>`;
const LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -1 30 32" width="240" height="256">${mark("#4a2fd9", "#e07b1a")}</svg>`;
const ISSUE = (t) => `${REPO}/issues/new?template=${t}`;

/** Structured data for search engines. "<" is escaped so no text from a kit can end the script block. */
const jsonLd = (obj) => JSON.stringify(obj).split("<").join(String.fromCharCode(92) + "u003c");

const crcT = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcT[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };

/** The mark as a transparent PNG, square, for the favicon files search engines and phones ask for. */
function markPng(size) {
  const pad = 0.08, sc = (size * (1 - 2 * pad)) / 30, ox = size * pad - 0 * sc, oy = size * pad + 0 * sc;
  const rects = [...BLOCKS.map(([x, y]) => [x, y, [74, 47, 217]]), [SPARK[0], SPARK[1], [224, 123, 26]]].map(([x, y, col]) => ({ x: ox + (x + 4) * sc, y: oy + y * sc, w: 6 * sc, r: 1.4 * sc, col }));
  const rows = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 4);
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, al = 0;
      for (const q of rects) {
        const cx = q.x + q.w / 2, cy = q.y + q.w / 2, hx = q.w / 2 - q.r;
        const dx = Math.max(Math.abs(x + 0.5 - cx) - hx, 0), dy = Math.max(Math.abs(y + 0.5 - cy) - hx, 0);
        const a = Math.min(1, Math.max(0, q.r - Math.hypot(dx, dy) + 0.5));
        if (a > 0) { r = q.col[0]; g = q.col[1]; b = q.col[2]; al = Math.max(al, a); }
      }
      row[1 + x * 4] = r; row[2 + x * 4] = g; row[3 + x * 4] = b; row[4 + x * 4] = Math.round(al * 255);
    }
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.concat(rows), { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}
/** A one-image .ico that wraps a PNG (what /favicon.ico has to be). */
function icoOf(png, size) {
  const head = Buffer.alloc(22); head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4);
  head[6] = size; head[7] = size; head.writeUInt16LE(1, 10); head.writeUInt16LE(32, 12); head.writeUInt32LE(png.length, 14); head.writeUInt32LE(22, 18);
  return Buffer.concat([head, png]);
}

function ogPng() {
  const W = 1200, H = 630, rows = [];
  const sc = 15, ox = 600 - (22 * sc) / 2, oy = 315 - (30 * sc) / 2; // the mark, centred
  const rects = [...BLOCKS.map(([x, y]) => [x, y, [74, 47, 217]]), [SPARK[0], SPARK[1], [224, 123, 26]]].map(([x, y, col]) => ({ x: ox + x * sc, y: oy + y * sc, w: 6 * sc, r: 1.4 * sc, col }));
  const cover = (px, py, q) => { // anti-aliased rounded square
    const cx = q.x + q.w / 2, cy = q.y + q.w / 2, hx = q.w / 2 - q.r;
    const dx = Math.max(Math.abs(px - cx) - hx, 0), dy = Math.max(Math.abs(py - cy) - hx, 0);
    return Math.min(1, Math.max(0, q.r - Math.hypot(dx, dy) + 0.5));
  };
  for (let y = 0; y < H; y++) {
    const row = Buffer.alloc(1 + W * 3);
    for (let x = 0; x < W; x++) {
      const g = Math.max(0, 1 - Math.hypot((x - 600) / 620, (y - 315) / 380)); // soft glow behind the mark
      let r = 15 + 34 * g * g, gr = 13 + 22 * g * g, b = 32 + 70 * g * g;
      for (const q of rects) { const a = cover(x + 0.5, y + 0.5, q); if (a > 0) { r += (q.col[0] - r) * a; gr += (q.col[1] - gr) * a; b += (q.col[2] - b) * a; } }
      row[1 + x * 3] = Math.round(r); row[2 + x * 3] = Math.round(gr); row[3 + x * 3] = Math.round(b);
    }
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.concat(rows), { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

const THEME_BOOT = `try{var t=localStorage.getItem("praxikit-theme");if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}catch(e){}
try{var m=JSON.parse(localStorage.getItem("praxikit-me")||"null");if(m&&typeof m.login==="string"&&document.cookie.indexOf("praxikit-in=1")>-1){var h=document.documentElement;h.setAttribute("data-in","1");if(m.role==="admin")h.setAttribute("data-admin","1")}}catch(e){}`;
// No regular expressions in here: this is a template literal, where backslashes would be eaten.
const SITE_JS = `
(function () {
  var root = document.documentElement;
  // links printed by older Keel versions pointed at the home page; the checker now lives on the Updates page
  if (document.body.hasAttribute("data-home") && location.search.indexOf("kit=") > -1) { var kitName = new URLSearchParams(location.search).get("kit") || ""; location.replace(/^[a-z0-9-]{1,40}$/.test(kitName) ? "k/" + kitName + "/" : "kits/"); return; }
  function copyText(text, done) {
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = text; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      var ok = false; try { ok = document.execCommand("copy"); } catch (e) {}
      document.body.removeChild(ta); done(ok);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { done(true); }, fallback);
    else fallback();
  }
  document.querySelectorAll("[data-copy]").forEach(function (b) {
    b.addEventListener("click", function () {
      var code = b.parentElement.querySelector("code");
      copyText(code ? code.textContent : "", function (ok) {
        b.textContent = ok ? "Copied" : "Press Ctrl+C";
        b.classList.toggle("done", ok);
        setTimeout(function () { b.textContent = "Copy"; b.classList.remove("done"); }, 1600);
      });
    });
  });
  document.querySelectorAll("[data-tabs]").forEach(function (box) {
    var tabs = [].slice.call(box.querySelectorAll("[role=tab]")), panels = [].slice.call(box.querySelectorAll("[role=tabpanel]"));
    function show(i) {
      tabs.forEach(function (t, j) { t.setAttribute("aria-selected", String(i === j)); t.tabIndex = i === j ? 0 : -1; });
      panels.forEach(function (p, j) { p.hidden = i !== j; });
    }
    tabs.forEach(function (t, i) {
      t.addEventListener("click", function () { show(i); });
      t.addEventListener("keydown", function (e) {
        var n = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : -1;
        if (n < 0) return; n = (n + tabs.length) % tabs.length; show(n); tabs[n].focus(); e.preventDefault();
      });
    });
    box.querySelector("[role=tablist]").hidden = false;
    show(0);
  });
  // ---- menu button (small screens)
  var mt = document.getElementById("menu-toggle"), hdr = document.querySelector("header.top");
  if (mt && hdr) mt.addEventListener("click", function () {
    var open = hdr.hasAttribute("data-open");
    if (open) hdr.removeAttribute("data-open"); else hdr.setAttribute("data-open", "");
    mt.setAttribute("aria-expanded", String(!open));
  });

  // ---- save to collection: stays a plain link until we know you are signed in
  var savedMap = null, toastEl = null, toastTimer = 0;
  function toast(msg, href, label) {
    if (!toastEl) { toastEl = document.createElement("div"); toastEl.className = "toast"; toastEl.setAttribute("role", "status"); toastEl.setAttribute("aria-live", "polite"); document.body.appendChild(toastEl); }
    toastEl.textContent = msg;
    if (href) { var a = document.createElement("a"); a.href = href; a.textContent = label; toastEl.appendChild(a); }
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove("show"); }, 3800);
  }
  function paintSaved(btn, on) {
    var name = btn.getAttribute("data-name") || "this kit";
    btn.setAttribute("aria-pressed", on ? "true" : "false");
    btn.setAttribute("aria-label", (on ? "Remove " + name + " from" : "Save " + name + " to") + " your collection");
    btn.title = on ? "Saved. Press to remove" : "Save to your collection";
    var t = btn.querySelector("span"); if (t) t.textContent = on ? "Saved" : "Save";
  }
  function paintAll() {
    [].slice.call(document.querySelectorAll("[data-save]")).forEach(function (b) { paintSaved(b, !!savedMap[b.getAttribute("data-save")]); });
  }
  function loadSaved() {
    fetch("/api/collection", { credentials: "same-origin", headers: { Accept: "application/json" } }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (!d || !Array.isArray(d.items)) return;
      savedMap = {}; d.items.forEach(function (i) { savedMap[i] = true; });
      paintAll();
    }).catch(function () {});
  }
  document.addEventListener("click", function (e) {
    var b = e.target && e.target.closest ? e.target.closest("[data-save]") : null;
    if (!b || savedMap === null) return;
    e.preventDefault();
    if (b.getAttribute("data-busy")) return;
    b.setAttribute("data-busy", "1");
    var item = b.getAttribute("data-save"), body = new URLSearchParams();
    body.set("item", item);
    fetch("/collection/toggle", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: body.toString() })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (x) {
        if (x.ok && typeof x.j.saved === "boolean") { savedMap[item] = x.j.saved; paintAll(); toast(x.j.saved ? "Saved to your collection" : "Removed from your collection", "/collection", "View"); }
        else toast(typeof x.j.message === "string" ? x.j.message : "Could not save that. Try again.");
      })
      .catch(function () { toast("Could not reach the server. Try again."); })
      .then(function () { b.removeAttribute("data-busy"); });
  });

  // ---- account: only where the site and the app share one address; the page works the same without it
  var appOrigin = document.body.getAttribute("data-app") || "";
  var slot = document.getElementById("acct");
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; }
  function link(href, text) { var a = el("a", "", text); a.href = href; return a; }
  var signin = slot ? slot.querySelector("a.signin") : null;
  if (signin && location.pathname.indexOf("/auth") !== 0) signin.href = signin.getAttribute("href") + "&return=" + encodeURIComponent(location.pathname + location.search);
  var hinted = document.cookie.indexOf("praxikit-in=1") > -1, ME_KEY = "praxikit-me";
  function readMe() { try { var o = JSON.parse(localStorage.getItem(ME_KEY) || "null"); return o && typeof o.login === "string" ? o : null; } catch (e) { return null; } }
  function flags(me) {
    if (me) { root.setAttribute("data-in", "1"); if (me.role === "admin") root.setAttribute("data-admin", "1"); else root.removeAttribute("data-admin"); }
    else { root.removeAttribute("data-in"); root.removeAttribute("data-admin"); }
  }
  function showAccount(me) {
    var d = el("details", "menu"), sum = el("summary");
    var letter = el("span", "avatar-fallback", String(me.login).charAt(0).toUpperCase());
    if (Number.isInteger(me.id)) {
      var img = el("img"); img.src = "https://avatars.githubusercontent.com/u/" + me.id + "?s=64"; img.alt = ""; img.width = 28; img.height = 28;
      img.addEventListener("error", function () { if (img.parentNode) img.parentNode.replaceChild(letter, img); });
      sum.appendChild(img);
    } else sum.appendChild(letter);
    sum.appendChild(el("span", "", me.login)); sum.setAttribute("aria-label", "Account menu for " + me.login);
    var list = el("div", "menu-list");
    list.appendChild(link("/profile", "Profile")); list.appendChild(link("/collection", "My collection")); list.appendChild(link("/settings", "Settings"));
    if (me.role === "admin") list.appendChild(link("/admin", "Admin"));
    var f = el("form"); f.method = "post"; f.action = "/auth/logout"; var b = el("button", "", "Sign out"); b.type = "submit"; f.appendChild(b); list.appendChild(f);
    f.addEventListener("submit", function () { try { localStorage.removeItem(ME_KEY); } catch (e) {} });
    d.appendChild(sum); d.appendChild(list);
    slot.textContent = ""; slot.appendChild(d);
    document.addEventListener("click", function (e) { if (!d.contains(e.target)) d.removeAttribute("open"); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") d.removeAttribute("open"); });
  }
  if (slot && appOrigin && location.origin === appOrigin && hinted) {
    var cached = readMe();
    if (cached) { flags(cached); showAccount(cached); }
    fetch("/api/me", { credentials: "same-origin", headers: { Accept: "application/json" } }).then(function (r) { return r.ok ? r.json() : null; }).then(function (me) {
      if (!me || typeof me.login !== "string") {
        document.cookie = "praxikit-in=; Max-Age=0; Path=/; Secure; SameSite=Lax";
        try { localStorage.removeItem(ME_KEY); } catch (e) {}
        flags(null); if (cached && signin) { slot.textContent = ""; slot.appendChild(signin); }
        return;
      }
      var fresh = { login: me.login, id: me.id, role: me.role === "admin" ? "admin" : "user" };
      try { localStorage.setItem(ME_KEY, JSON.stringify(fresh)); } catch (e) {}
      flags(fresh);
      if (!cached || cached.login !== fresh.login || cached.id !== fresh.id || cached.role !== fresh.role) showAccount(fresh);
      loadSaved();
    }).catch(function () {});
  }

  // ---- keyboard: j and k move through the covers, s saves the one in focus, ? lists the keys
  var keysBox = document.getElementById("keys");
  function typing(t) { var n = t && t.tagName ? String(t.tagName).toLowerCase() : ""; return n === "input" || n === "textarea" || n === "select" || !!(t && t.isContentEditable); }
  function toggleKeys(open) {
    if (!keysBox) return;
    var on = typeof open === "boolean" ? open : keysBox.hasAttribute("hidden");
    if (on) keysBox.removeAttribute("hidden"); else keysBox.setAttribute("hidden", "");
    var opener = document.getElementById("keys-open"); if (opener) opener.setAttribute("aria-expanded", String(on));
    if (on) { var close = document.getElementById("keys-close"); if (close && close.focus) close.focus(); }
  }
  var keysOpen = document.getElementById("keys-open"), keysClose = document.getElementById("keys-close");
  if (keysOpen) keysOpen.addEventListener("click", function () { toggleKeys(true); });
  if (keysClose) keysClose.addEventListener("click", function () { toggleKeys(false); if (keysOpen && keysOpen.focus) keysOpen.focus(); });
  document.addEventListener("keydown", function (e) {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key === "/") { e.preventDefault(); toggleKeys(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Escape" && keysBox && !keysBox.hasAttribute("hidden")) { toggleKeys(false); return; }
    if (typing(e.target)) return;
    if (e.key === "?") { e.preventDefault(); toggleKeys(); return; }
    if (e.key === "j" || e.key === "k") {
      var covers = [].slice.call(document.querySelectorAll("li[data-card]:not([hidden]) a.cover, table[data-rows] a.row-link"));
      if (!covers.length) return;
      var at = covers.indexOf(document.activeElement), next = e.key === "j" ? at + 1 : (at < 0 ? covers.length - 1 : at - 1);
      if (next < 0 || next >= covers.length) return;
      e.preventDefault();
      covers[next].focus();
      try { covers[next].scrollIntoView({ block: "center", inline: "nearest" }); } catch (x) {}
      return;
    }
    if (e.key === "s" && document.activeElement && document.activeElement.closest && root.hasAttribute("data-in")) {
      var card = document.activeElement.closest("li[data-card]"), saveBtn = card ? card.querySelector("[data-save]") : null;
      if (saveBtn) { e.preventDefault(); saveBtn.click(); }
    }
  });

  // ---- community: counts on cards, and "helped me" with short notes on a kit's own page
  function apiCall(path, method, form) {
    var init = { method: method || "GET", credentials: "same-origin", headers: { Accept: "application/json" } };
    if (form) { var b = new URLSearchParams(); Object.keys(form).forEach(function (k) { b.set(k, form[k]); }); init.body = b.toString(); init.headers["Content-Type"] = "application/x-www-form-urlencoded"; }
    return fetch(path, init).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); });
  }
  function node(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; }
  var stats = [].slice.call(document.querySelectorAll("[data-stat]"));
  if (stats.length && appOrigin && location.origin === appOrigin) {
    fetch("/api/counts", { headers: { Accept: "application/json" } }).then(function (r) { return r.ok ? r.json() : null; }).then(function (c) {
      if (!c) return;
      stats.forEach(function (el) {
        var key = el.getAttribute("data-stat"), parts = [], v = c.votes && c.votes[key], s = c.saves && c.saves[key];
        if (v) parts.push(v + (v === 1 ? " person found it useful" : " people found it useful"));
        if (s) parts.push("saved by " + s);
        if (parts.length) { el.textContent = parts.join(" · "); el.hidden = false; }
      });
    }).catch(function () {});
  }
  var hb = document.getElementById("home-board"), hr = document.getElementById("home-reqs");
  if (hb && hr && appOrigin && location.origin === appOrigin) {
    fetch("/api/community", { headers: { Accept: "application/json" } }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (!d) { hb.textContent = ""; hr.textContent = ""; hb.appendChild(node("li", "muted", "Open the leaderboard to see who is on it.")); hr.appendChild(node("li", "muted", "Open the requests page to see what is wanted.")); return; }
      hb.textContent = ""; hr.textContent = "";
      (d.contributors || []).forEach(function (c, i) {
        if (typeof c.login !== "string" || !Number.isInteger(c.id)) return;
        var li = node("li"); li.appendChild(node("span", "rank", String(i + 1)));
        var img = node("img"); img.src = "https://avatars.githubusercontent.com/u/" + c.id + "?s=72"; img.alt = ""; img.width = 36; img.height = 36; li.appendChild(img);
        var a = node("a", "", "@" + c.login); a.href = "/u/" + encodeURIComponent(c.login); li.appendChild(a);
        li.appendChild(node("span", "count", c.count + (c.count === 1 ? " kit" : " kits"))); hb.appendChild(li);
      });
      if (!hb.children.length) hb.appendChild(node("li", "muted", "Nobody yet. Be the first: put a kit forward."));
      (d.requests || []).forEach(function (q) {
        if (typeof q.title !== "string") return;
        var li = node("li"); var a = node("a", "", q.title); a.href = "/requests"; li.appendChild(a);
        li.appendChild(node("span", "count", q.needs + (q.needs === 1 ? " needs this" : " need this"))); hr.appendChild(li);
      });
      if (!hr.children.length) hr.appendChild(node("li", "muted", "No requests yet. Ask for the first kit."));
    }).catch(function () { hb.textContent = ""; hr.textContent = ""; hb.appendChild(node("li", "muted", "Open the leaderboard to see who is on it.")); hr.appendChild(node("li", "muted", "Open the requests page to see what is wanted.")); });
  }
  var com = document.getElementById("community-body"), comRoot = document.getElementById("community");
  if (com && comRoot && appOrigin && location.origin === appOrigin) {
    var comItem = comRoot.getAttribute("data-item");
    var loadCom = function () {
      apiCall("/api/item?item=" + encodeURIComponent(comItem)).then(function (x) { if (x.ok) renderCom(x.j); else com.textContent = "This could not be loaded just now."; }).catch(function () { com.textContent = "This could not be loaded just now."; });
    };
    var renderCom = function (d) {
      var cr = document.querySelector("[data-credit]");
      if (cr) {
        cr.textContent = cr.getAttribute("data-credit") || "";
        if (d.credit && typeof d.credit.login === "string") {
          cr.appendChild(document.createTextNode(" · "));
          var who = node("a", "", "@" + d.credit.login); who.href = "/u/" + encodeURIComponent(d.credit.login);
          cr.appendChild(who);
        }
      }
      com.textContent = "";
      var bar = node("div", "vote-row");
      var vote = node("button", "vote-btn"); vote.type = "button";
      vote.setAttribute("aria-pressed", d.voted ? "true" : "false");
      var thumb = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      thumb.setAttribute("viewBox", "0 0 24 24"); thumb.setAttribute("class", "ic"); thumb.setAttribute("aria-hidden", "true");
      var tp = document.createElementNS("http://www.w3.org/2000/svg", "path"); tp.setAttribute("d", "M7 11v9H4v-9zM7 11l4-8c1.5 0 2.5 1 2.2 2.6L12.7 9H19a2 2 0 0 1 2 2.4l-1.2 6A2 2 0 0 1 17.8 19H7");
      thumb.appendChild(tp); vote.appendChild(thumb);
      vote.appendChild(node("span", "", d.voted ? "Helped me" : "This helped me"));
      vote.appendChild(node("span", "count", String(d.votes)));
      var msg = node("p", "com-msg muted"); msg.setAttribute("role", "status"); msg.setAttribute("aria-live", "polite");
      vote.addEventListener("click", function () {
        if (!d.signedIn) { location.href = "/auth/login?mode=user&return=" + encodeURIComponent(location.pathname); return; }
        apiCall("/api/vote", "POST", { item: comItem }).then(function (x) { if (x.ok) loadCom(); else msg.textContent = x.j.message || "Could not save that."; });
      });
      bar.appendChild(vote);
      if (d.saves) bar.appendChild(node("span", "muted", "Saved by " + d.saves + " people"));
      com.appendChild(bar);
      var list = node("ul", "notes");
      d.notes.forEach(function (n) {
        var li = node("li", "note-item");
        var head = node("div", "note-head");
        head.appendChild(node("strong", "", n.login ? "@" + n.login : "A member")); head.appendChild(node("span", "muted", n.at));
        li.appendChild(head); li.appendChild(node("p", "", n.text));
        if (d.signedIn && !n.mine) {
          var rep = node("button", "linklike", "Report"); rep.type = "button";
          rep.addEventListener("click", function () { apiCall("/api/note/report", "POST", { id: String(n.id) }).then(function () { rep.textContent = "Reported"; rep.disabled = true; }); });
          li.appendChild(rep);
        }
        list.appendChild(li);
      });
      if (d.notes.length) { com.appendChild(node("h3", "", "How it helped people")); com.appendChild(list); }
      else com.appendChild(node("p", "muted", "No notes yet. If this kit helped you, say how in a sentence."));
      if (!d.signedIn) {
        var p = node("p", "muted"); var a = node("a", "", "Sign in with GitHub"); a.href = "/auth/login?mode=user&return=" + encodeURIComponent(location.pathname);
        p.appendChild(a); p.appendChild(document.createTextNode(" to say it helped, or to add a note.")); com.appendChild(p); return;
      }
      var form = node("form", "note-form");
      var lab = node("label", "", d.mine ? "Your note" : "Tell people how it helped"); lab.setAttribute("for", "note-text");
      var ta = node("textarea"); ta.id = "note-text"; ta.maxLength = 240; ta.rows = 3; ta.value = d.mine ? d.mine.text : ""; ta.setAttribute("placeholder", "One or two sentences, in your own words. No links.");
      var row = node("div", "note-row");
      var send = node("button", "btn", d.mine ? "Update note" : "Share"); send.type = "submit";
      var hint = node("span", "muted", "10 to 240 characters. Shown with your GitHub name. A first note is read by a maintainer before it appears.");
      row.appendChild(send); form.appendChild(lab); form.appendChild(ta); form.appendChild(row); form.appendChild(hint);
      if (d.mine && d.mine.status !== "approved") form.appendChild(node("p", "note", d.mine.status === "pending" ? "Your note is waiting for a maintainer. Only you can see it until then." : "Your note is hidden for now."));
      if (d.mine) {
        var del = node("button", "linklike", "Delete my note"); del.type = "button";
        del.addEventListener("click", function () { apiCall("/api/note/delete", "POST", { item: comItem }).then(loadCom); });
        form.appendChild(del);
      }
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        send.disabled = true;
        apiCall("/api/note", "POST", { item: comItem, text: ta.value }).then(function (x) {
          send.disabled = false;
          if (x.ok) { loadCom(); toast(x.j.status === "pending" ? "Thanks. A maintainer will read your note before it appears." : "Thanks. Your note is up."); }
          else msg.textContent = x.j.message || "Could not save that.";
        }).catch(function () { send.disabled = false; msg.textContent = "Could not reach the server. Try again."; });
      });
      com.appendChild(form); com.appendChild(msg);
    };
    loadCom();
  }

  [].slice.call(document.querySelectorAll("[data-nav]")).forEach(function (a) { if (a.pathname && (location.pathname.indexOf(a.pathname) === 0 || (a.dataset.also && location.pathname.indexOf(a.dataset.also) === 0))) a.setAttribute("aria-current", "page"); });
  var tgl = document.getElementById("theme");
  if (tgl) tgl.addEventListener("click", function () {
    var cur = root.getAttribute("data-theme") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    var next = cur === "dark" ? "light" : "dark";
    root.setAttribute("data-theme", next);
    tgl.setAttribute("aria-pressed", String(next === "dark"));
    try { localStorage.setItem("praxikit-theme", next); } catch (e) {}
  });
  // the saved theme is the one source: apply it again when a page comes back from the back/forward cache or another tab changes it
  function syncTheme() {
    var t = null; try { t = localStorage.getItem("praxikit-theme"); } catch (e) {}
    if (t === "light" || t === "dark") root.setAttribute("data-theme", t); else root.removeAttribute("data-theme");
    if (tgl) tgl.setAttribute("aria-pressed", String((root.getAttribute("data-theme") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")) === "dark"));
  }
  window.addEventListener("pageshow", function (e) { if (e.persisted) syncTheme(); });
  window.addEventListener("storage", function (e) { if (e.key === "praxikit-theme") syncTheme(); });
  // ---- feeling fast: a thin bar on the way to another page, and a quiet head start on the page you are about to open
  (function () {
    var bar = document.createElement("div"); bar.className = "navbar"; bar.setAttribute("aria-hidden", "true"); document.body.appendChild(bar);
    document.addEventListener("click", function (e) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var a = e.target && e.target.closest ? e.target.closest("a[href]") : null;
      if (!a || a.target === "_blank" || a.hasAttribute("download") || a.origin !== location.origin) return;
      if (a.pathname === location.pathname && a.search === location.search) return;
      bar.className = "navbar run";
    });
    window.addEventListener("pageshow", function () { bar.className = "navbar"; });
    var conn = navigator.connection, thrifty = conn && (conn.saveData || conn.effectiveType === "2g" || conn.effectiveType === "slow-2g");
    if (thrifty || typeof fetch !== "function") return;
    var done = {}, active = 0, wait = null, last = null;
    function warm(a) {
      if (!a || a.origin !== location.origin || a.target === "_blank" || a.hasAttribute("download") || a.hash && a.pathname === location.pathname) return;
      if (a.pathname.indexOf("/api/") === 0 || a.pathname.indexOf("/auth/") === 0 || a.pathname.indexOf("/admin") === 0 || a.pathname.indexOf("/account/") === 0 || a.pathname.indexOf("/collection/") === 0) return;
      var key = a.pathname + a.search; if (done[key] || key === location.pathname + location.search || active >= 2) return;
      done[key] = 1; active++;
      fetch(a.href, { credentials: "same-origin", priority: "low" }).then(function (r) { return r.text(); }).catch(function () {}).then(function () { active--; });
    }
    function link(e) { return e.target && e.target.closest ? e.target.closest("a[href]") : null; }
    // after the pointer rests on a link for a moment: sweeping across a grid warms nothing
    document.addEventListener("mouseover", function (e) { var a = link(e); if (!a || a === last) return; last = a; clearTimeout(wait); wait = setTimeout(function () { warm(a); }, 140); });
    document.addEventListener("mouseout", function (e) { var a = link(e); if (a && a === last) { clearTimeout(wait); last = null; } });
    document.addEventListener("focusin", function (e) { var a = link(e); if (a) warm(a); });
    document.addEventListener("touchstart", function (e) { var a = link(e); if (a) warm(a); }, { passive: true });
  })();
  // ---- a form that is sending: its button shows it is working and cannot be pressed twice
  (function () {
    var sending = [];
    function free(x) { x.btn.classList.remove("is-busy"); x.btn.disabled = false; x.btn.removeAttribute("aria-busy"); x.form.removeAttribute("data-sending"); }
    document.addEventListener("submit", function (e) {
      var f = e.target; if (e.defaultPrevented || !f || !f.querySelector || f.hasAttribute("data-nobusy")) return;
      if (f.getAttribute("data-sending")) { e.preventDefault(); return; }
      var b = e.submitter || f.querySelector("button[type=submit], button:not([type])"); if (!b) return;
      f.setAttribute("data-sending", "1"); sending.push({ form: f, btn: b });
      setTimeout(function () { b.classList.add("is-busy"); b.setAttribute("aria-busy", "true"); b.disabled = true; }, 0);
    });
    window.addEventListener("pageshow", function () { while (sending.length) free(sending.pop()); });
  })();
  // ---- copy an install line from a card
  document.querySelectorAll("[data-copy-text]").forEach(function (b) {
    b.addEventListener("click", function (e) {
      e.preventDefault();
      var text = b.getAttribute("data-copy-text") || "";
      copyText(text, function (ok) { toast(ok ? "Copied: " + text : "Could not copy. Select it on the kit page instead."); });
    });
  });

  // ---- the kits list: text filter, show (all, built, picks, listed), sort, and the address remembers it
  var q = document.getElementById("q"), grid = document.getElementById("kits");
  if (q && grid) {
    var cards = [].slice.call(grid.querySelectorAll("[data-card]")), ul = cards.length ? cards[0].parentNode : null;
    cards.forEach(function (c, i) { c.setAttribute("data-i", String(i)); });
    var segs = [].slice.call(document.querySelectorAll("[data-show]")), sortSel = document.getElementById("sort"), tagSel = document.getElementById("tag");
    var count = document.getElementById("count"), none = document.getElementById("none"), show = "all";
    var params = new URLSearchParams(location.search), wanted = params.get("show");
    q.value = (params.get("q") || "").slice(0, 100);
    var filt = document.getElementById("filters"), fcount = document.getElementById("fcount");
    if (["all", "built", "pick", "listed"].indexOf(wanted) > -1 && segs.some(function (s) { return s.getAttribute("data-show") === wanted; })) show = wanted;
    if (sortSel && ["featured", "new", "az", "stars", "health"].indexOf(params.get("sort")) > -1) sortSel.value = params.get("sort");
    if (tagSel) {
      var wantTag = params.get("tag") || "", tagOptions = tagSel.options ? [].slice.call(tagSel.options).map(function (o) { return o.value; }) : [];
      if (wantTag && tagOptions.indexOf(wantTag) > -1) tagSel.value = wantTag;
    }
    var apply = function () {
      var term = q.value.trim().toLowerCase(), shown = 0, mode = sortSel ? sortSel.value : "featured", wantedTag = tagSel ? tagSel.value : "";
      var order = cards.slice();
      if (mode === "new") order.sort(function (a, b) { return b.getAttribute("data-date").localeCompare(a.getAttribute("data-date")) || a.getAttribute("data-i") - b.getAttribute("data-i"); });
      else if (mode === "stars" || mode === "health") { var key = "data-" + mode; order.sort(function (a, b) { return (Number(b.getAttribute(key)) - Number(a.getAttribute(key))) || a.getAttribute("data-i") - b.getAttribute("data-i"); }); }
      else if (mode === "az") order.sort(function (a, b) { return a.getAttribute("data-name").localeCompare(b.getAttribute("data-name")); });
      else order.sort(function (a, b) { return a.getAttribute("data-i") - b.getAttribute("data-i"); });
      if (ul) order.forEach(function (c) { ul.appendChild(c); });
      cards.forEach(function (c) {
        var okShow = show === "all" || c.getAttribute("data-src") === show;
        var okText = !term || c.getAttribute("data-text").indexOf(term) > -1;
        var okTag = !wantedTag || (" " + (c.getAttribute("data-tags") || "") + " ").indexOf(" " + wantedTag + " ") > -1;
        var on = okShow && okText && okTag; c.hidden = !on; if (on) shown++;
      });
      segs.forEach(function (s) { s.setAttribute("aria-pressed", String(s.getAttribute("data-show") === show)); });
      count.textContent = shown + (shown === 1 ? " kit" : " kits");
      var active = (show !== "all" ? 1 : 0) + (wantedTag ? 1 : 0);
      if (fcount) { fcount.textContent = String(active); fcount.hidden = !active; }
      if (filt && active && !filt.hasAttribute("open")) filt.setAttribute("open", "");
      none.hidden = shown !== 0;
      var p = new URLSearchParams();
      if (term) p.set("q", q.value.trim());
      if (show !== "all") p.set("show", show);
      if (mode !== "featured") p.set("sort", mode);
      if (wantedTag) p.set("tag", wantedTag);
      var s = p.toString();
      try { history.replaceState(null, "", location.pathname + (s ? "?" + s : "")); } catch (e) {}
    };
    q.addEventListener("input", apply);
    if (sortSel) sortSel.addEventListener("change", apply);
    if (tagSel) tagSel.addEventListener("change", apply);
    segs.forEach(function (s) { s.addEventListener("click", function () { show = s.getAttribute("data-show"); apply(); }); });
    var clear = document.getElementById("clear");
    if (clear) clear.addEventListener("click", function () { q.value = ""; show = "all"; if (sortSel) sortSel.value = "featured"; if (tagSel) tagSel.value = ""; apply(); });
    apply();
  }

  // ---- site search: a prebuilt index, matched in the browser. Results are built with textContent only.
  var siteRoot = document.body.getAttribute("data-root") || "./";
  /*search-start*/
  function searchIndex(index, query) {
    var words = String(query || "").toLowerCase().split(" ").filter(function (w) { return w.length > 0; });
    if (!words.length) return [];
    var out = [];
    index.forEach(function (e) {
      var title = String(e.t || "").toLowerCase(), tags = String(e.g || "").toLowerCase(), desc = String(e.d || "").toLowerCase(), score = 0, ok = true;
      words.forEach(function (w) {
        var s = 0;
        if (title.indexOf(w) === 0) s += 6; else if (title.indexOf(w) > -1) s += 4;
        if (tags.split(" ").indexOf(w) > -1) s += 4; else if (tags.indexOf(w) > -1) s += 2;
        if (desc.indexOf(w) > -1) s += 1;
        if (!s) ok = false;
        score += s;
      });
      if (ok) out.push({ e: e, score: score + (e.k === "pick" ? 1 : 0) });
    });
    out.sort(function (a, b) { return b.score - a.score || String(a.e.t).localeCompare(String(b.e.t)); });
    return out.map(function (x) { return x.e; });
  }
  /*search-end*/
  var KIND_NAME = { kit: "Praxikit kit", skill: "Skill or command", pick: "My pick", listed: "Listed", tag: "Tag", page: "Page" };
  var indexPromise = null;
  function loadIndex() {
    if (!indexPromise) indexPromise = fetch(siteRoot + "search-index.json").then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; });
    return indexPromise;
  }
  function hrefOf(e) {
    var u = String(e.p || e.u || "");
    if (u.indexOf("https://github.com/") === 0) return u;
    if (u.charAt(0) === "/" && u.charAt(1) !== "/" && u.indexOf("://") < 0) return u;
    if (u.indexOf("://") > -1 || u.charAt(0) === "/") return "";
    return siteRoot + u;
  }
  function renderResults(list, into, limit) {
    into.textContent = "";
    list.slice(0, limit).forEach(function (e) {
      var href = hrefOf(e); if (!href) return;
      var li = document.createElement("li"), a = document.createElement("a"), kind = document.createElement("span"), d = document.createElement("span");
      a.href = href; a.textContent = e.t; if (e.ext && !e.p) a.rel = "noopener noreferrer";
      kind.className = "r-kind"; kind.textContent = KIND_NAME[e.k] || "";
      d.className = "r-desc"; d.textContent = e.d || "";
      li.appendChild(a); li.appendChild(kind); li.appendChild(d); into.appendChild(li);
    });
  }
  var box = document.getElementById("site-q");
  if (box) {
    var sug = document.createElement("ul"); sug.className = "suggest"; sug.hidden = true; sug.setAttribute("aria-label", "Search suggestions");
    box.parentNode.appendChild(sug);
    box.addEventListener("input", function () {
      var term = box.value.trim();
      if (term.length < 2) { sug.hidden = true; return; }
      loadIndex().then(function (idx) {
        if (box.value.trim() !== term) return;
        var found = searchIndex(idx, term);
        renderResults(found, sug, 6);
        sug.hidden = !sug.childNodes.length;
      });
    });
    box.addEventListener("keydown", function (e) { if (e.key === "Escape") { sug.hidden = true; box.blur(); } });
    document.addEventListener("click", function (e) { if (!box.parentNode.contains(e.target)) sug.hidden = true; });
    if (/Mac|iPhone|iPad/.test(navigator.platform || "")) box.placeholder = "Search  (Cmd K)";
    document.addEventListener("keydown", function (e) {
      var t = e.target && e.target.tagName, meta = e.ctrlKey || e.metaKey;
      if (meta && !e.altKey && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        var top = document.querySelector("header.top"), mt = document.getElementById("menu-toggle");
        if (top) top.setAttribute("data-open", "");
        if (mt) mt.setAttribute("aria-expanded", "true");
        box.focus(); if (box.select) box.select();
        return;
      }
      if (e.key === "/" && !meta && t !== "INPUT" && t !== "TEXTAREA" && t !== "SELECT") { e.preventDefault(); box.focus(); }
    });
  }
  var results = document.getElementById("results");
  if (results) {
    var qs = new URLSearchParams(location.search), term0 = (qs.get("q") || "").slice(0, 100), field = document.getElementById("search-q"), status = document.getElementById("search-status");
    if (field) field.value = term0;
    var indexed = false;
    function run(term) {
      if (!term.trim()) { results.textContent = ""; status.textContent = "Type to search kits, picks, skills, tags and pages."; return; }
      if (!indexed) { results.textContent = ""; status.textContent = "Searching…"; for (var s = 0; s < 4; s++) { var sk = document.createElement("li"); sk.className = "skel skel-row"; sk.setAttribute("aria-hidden", "true"); results.appendChild(sk); } }
      loadIndex().then(function (idx) {
        indexed = true;
        var found = searchIndex(idx, term);
        renderResults(found, results, 50);
        status.textContent = found.length ? found.length + (found.length === 1 ? " result" : " results") + " for " + term : "Nothing matches " + term + ". Try fewer words, or browse the tags.";
      });
    }
    if (field) field.addEventListener("input", function () { run(field.value); });
    run(term0);
  }
})();
`;

const page = ({ title, depth, body, description, canonical, home = false, current = "", head = "", abs = false, ld = null, image = "", imageAlt = "" }) => {
  const cur = (id) => (id === current ? ' aria-current="page"' : "");
  const up = abs ? "/" : depth ? "../".repeat(depth) : "./";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="color-scheme" content="light dark">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Praxikit">
<meta name="twitter:card" content="summary_large_image">
<meta property="og:image" content="${esc(HOME_URL)}${esc(image || "og.png")}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(imageAlt || "The Praxikit mark: six teal blocks forming a P, with one amber block set apart.")}">
<meta name="twitter:image" content="${esc(HOME_URL)}${esc(image || "og.png")}">
${canonical ? `<meta property="og:url" content="${esc(canonical)}">\n` : ""}<meta name="theme-color" content="#f1f0fa" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#0f0d20" media="(prefers-color-scheme: dark)">
${ld ? `<script type="application/ld+json">${jsonLd(ld)}</script>\n` : ""}
${canonical ? `<link rel="canonical" href="${esc(canonical)}">\n` : ""}<link rel="alternate" type="application/atom+xml" title="Praxikit releases" href="${up}feed.xml">
${head}
<link rel="icon" href="${up}favicon.ico" sizes="48x48">
<link rel="icon" href="${up}favicon.svg" type="image/svg+xml" sizes="any">
<link rel="apple-touch-icon" href="${up}apple-touch-icon.png">
<link rel="preload" href="${up}fonts/bricolage-grotesque.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${up}style.css">
<script src="${up}boot.js?v=${hashStr(THEME_BOOT)}" data-site></script>
</head>
<body${home ? " data-home" : ""} data-root="${up}" data-app="${esc(APP)}">
<a class="skip" href="#main">Skip to content</a>
<header class="top"><div class="wrap bar">
<a class="brand" href="${up}" aria-label="Praxikit home">${LOGO}<span>Praxikit</span></a>
<form class="site-search" role="search" action="${up}search/" method="get"><label class="vh" for="site-q">Search the catalogue</label><input id="site-q" name="q" type="search" placeholder="Search  (Ctrl K)" autocomplete="off" spellcheck="false" maxlength="100"></form>
<nav aria-label="Main" id="site-nav">${APP ? `<a class="admin-tab" href="${esc(APP)}/admin" data-nav data-admin-tab>Admin</a>` : ""}<a href="${up}kits/"${cur("kits")}>Kits</a>${APP ? `<a href="${esc(APP)}/contributors" data-nav data-also="/requests">Community</a>` : ""}<a href="${up}submit/"${cur("submit")}>Submit</a>${APP ? `<a href="${esc(APP)}/collection" data-nav>My collection</a>` : ""}<a href="${up}about/"${cur("about")}>About</a>
<button id="theme" class="icon-btn" type="button" aria-label="Toggle dark mode" aria-pressed="false" title="Toggle dark mode"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M21 12.8A8.5 8.5 0 1 1 11.2 3a6.5 6.5 0 0 0 9.8 9.8z" fill="currentColor"/></svg><span class="icon-label">Light or dark</span></button></nav>
<div class="acct" id="acct">${APP ? `<a class="signin" href="${esc(APP)}/auth/login?mode=user">Sign in</a>` : ""}</div>
<button class="icon-btn menu-toggle" id="menu-toggle" type="button" aria-label="Menu" aria-expanded="false" aria-controls="site-nav"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>
</div></header>
<main id="main">
${body}
</main>
<footer class="foot"><div class="wrap foot-in"><div><strong>Praxikit</strong><p>A catalogue of kits for AI coding agents.<br>Free, open source, MIT licence.</p><p class="credit">© ${esc(TODAY.slice(0, 4))} Praxikit. Built with <svg class="heart" viewBox="0 0 24 24" width="14" height="14" role="img" aria-label="love"><path d="M12 20.5C7 17 3 13.6 3 9.4 3 6.8 5 5 7.3 5c1.7 0 3.5 1 4.7 2.9C13.2 6 15 5 16.7 5 19 5 21 6.8 21 9.4c0 4.2-4 7.6-9 11.1z" fill="currentColor"/></svg> by <a href="https://github.com/royal-programmer" rel="noopener noreferrer">royal-programmer</a> (Ratul Roy)</p></div><div class="foot-links"><a href="${esc(REPO)}" rel="noopener noreferrer">Source</a><a href="${esc(REPO)}/blob/main/CONTRIBUTING.md" rel="noopener noreferrer">Contribute</a><a href="${up}about/">About</a>${APP ? `<a href="${esc(APP)}/contributors">Contributors</a>` : ""}<a href="${up}policy/">Policy</a><a href="${up}feed.xml">Release feed</a><a href="${up}versions.json">versions.json</a><a href="${up}submit/">Submit a kit</a><a href="${up}privacy/">Privacy</a><button type="button" class="linklike" id="keys-open" aria-expanded="false" aria-controls="keys">Keyboard shortcuts</button></div></div></footer>
<div class="keys" id="keys" role="dialog" aria-labelledby="keys-h" hidden><div class="keys-in"><h2 id="keys-h">Keyboard shortcuts</h2><dl><dt><kbd>Ctrl</kbd> <kbd>K</kbd></dt><dd>Search (Cmd K on a Mac)</dd><dt><kbd>/</kbd></dt><dd>Search</dd><dt><kbd>j</kbd> <kbd>k</kbd></dt><dd>Next and previous kit (or row in a list)</dd><dt><kbd>Enter</kbd></dt><dd>Open the kit in focus</dd><dt><kbd>s</kbd></dt><dd>Save the kit in focus (when signed in)</dd><dt><kbd>Ctrl</kbd> <kbd>/</kbd></dt><dd>Show or hide this list (Cmd / on a Mac)</dd><dt><kbd>?</kbd></dt><dd>Show or hide this list</dd><dt><kbd>Esc</kbd></dt><dd>Close this list</dd></dl><p><button type="button" id="keys-close">Close</button></p></div></div>
<script src="${up}site.js?v=${hashStr(SITE_JS)}" defer data-site></script>
</body>
</html>
`;
};

const copyCmd = (c) => `<div class="cmd"><code>${esc(c)}</code><button type="button" data-copy>Copy</button></div>`;
const install = (cmds) => cmds.map(copyCmd).join("\n");
/**
 * Reviewed blocks to copy (installFor), one per agent that has one. Said plainly: copied from the author's README at the commit that was read,
 * not run or tested by Praxikit. Nothing here is a command Praxikit tells you to run.
 */
function installForBlock(map, l) {
  const rows = AGENTS.filter((a) => map?.[a.id]).map((a) => {
    const b = map[a.id], src = b.source ? ` <a href="${esc(b.source)}" rel="noopener noreferrer">the README${l ? ` at commit <code>${esc(l.commit.slice(0, 7))}</code>` : ""}</a>` : "";
    return `<div class="ifor"><p class="tool-name">${esc(a.name)} <span class="muted">· not tested</span></p><p class="muted">Put this in <code>${esc(b.where)}</code>.</p><div class="cmd prompt"><code>${esc(b.body)}</code><button type="button" data-copy>Copy</button></div>${src ? `<p class="muted">Copied from${src}. A person copied it; Praxikit did not run it. Check any command or key before you use it.</p>` : '<p class="muted">Written by the kit author. Praxikit did not run it.</p>'}</div>`;
  });
  return rows.length ? `<h3>Reviewed config to copy</h3>${rows.join("")}` : "";
}
/** "Paste this into your agent": one tab per agent. `make(agentId)` returns the prompt text, or "" to leave that agent out. */
const promptTabs = (key, make) => {
  const t = AGENTS.map((a) => ({ a, text: make(a.id) })).filter((x) => x.text);
  if (!t.length) return "";
  const id = (i) => `ptab-${slug(key)}-${i}`;
  return `<div data-tabs class="prompt-tabs"><div role="tablist" aria-label="Agent" class="tablist" hidden>${t.map((x, i) => `<button type="button" role="tab" id="${id(i)}" aria-controls="${id(i)}-p" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}">${esc(x.a.name)}</button>`).join("")}</div>\n${t.map((x, i) => `<div role="tabpanel" id="${id(i)}-p" aria-labelledby="${id(i)}"><p class="tool-name">${esc(x.a.name)}</p><div class="cmd prompt"><code>${esc(x.text)}</code><button type="button" data-copy>Copy</button></div></div>`).join("")}</div>`;
};
const badge = (k) => `<span class="kind own">Built by Praxikit</span><span class="kind">${esc(kindOf(k))}</span><span class="ver">v${esc(k.version)}</span>`;

// "same" | "newer" | "review" | "unreachable" per listing url, written daily by the listing-drift workflow; unknown values are ignored. An older file may say "changed": that means "review".
let DRIFT = {};
function loadDrift() {
  const f = join(ROOT, "site", "drift.json");
  if (!existsSync(f)) return {};
  try { return Object.fromEntries(Object.entries(readJson(f)).filter(([, v]) => ["same", "newer", "review", "changed", "unreachable"].includes(v)).map(([k, v]) => [k, v === "changed" ? "review" : v])); } catch { return {}; }
}
// Stars, licence and last push per repository, written daily by the listing-drift workflow; anything that does not validate is ignored.
let METRICS = {};
function loadMetrics() {
  const f = join(ROOT, "site", "metrics.json");
  if (!existsSync(f)) return {};
  try { return Object.fromEntries(Object.entries(readJson(f)).filter(([, v]) => validMetric(v))); } catch { return {}; }
}
const TODAY = /^\d{4}-\d{2}-\d{2}$/.test(process.env.PRAXIKIT_TODAY ?? "") ? process.env.PRAXIKIT_TODAY : new Date().toISOString().slice(0, 10);
const STAR = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z"/></svg>';
/** GitHub's licence codes in words a visitor can read. */
const licenceWord = (id) => (id === "none" ? "No licence" : id === "NOASSERTION" ? "Custom licence" : id);
const healthOf = (l) => healthScore(l, METRICS[l.url], DRIFT[l.url], TODAY);
/** Stars and the health score, small, under the author line. Nothing is shown when the facts are not there yet. */
function signals(l) {
  const m = METRICS[l.url], h = healthOf(l);
  if (!m || !h) return "";
  return `<p class="signals"><span class="stars" title="GitHub stars (not part of the health score)">${STAR}<span>${esc(fmtStars(m.stars))}</span></span><span class="score ${h.level}" title="Health score: how well it is looked after (licence, upkeep, checks, stability). It does not say how good it is."><span>Health ${h.score}</span></span></p>`;
}
// who put it forward: shown small, as context. It does not decide whether it is a pick.
const SLUG_OK = /^[a-z0-9-]{1,40}$/;
// Two spellings of one tag (sub-agents and subagents) are one tag: the one with the hyphens wins. Built once from every tag in use.
const TAGCANON = new Map();
function buildTagCanon(all) {
  const groups = new Map();
  for (const it of all) for (const t of (Array.isArray(it.tags) ? it.tags : []).map(String)) { const k = t.split("-").join(""); if (!groups.has(k)) groups.set(k, new Set()); groups.get(k).add(t); }
  for (const set of groups.values()) if (set.size > 1) { const pick = [...set].sort((a, b) => b.split("-").length - a.split("-").length || a.localeCompare(b))[0]; for (const t of set) TAGCANON.set(t, pick); }
}
const tagsOf = (item) => [...new Set((Array.isArray(item.tags) ? item.tags.map(String).filter(Boolean) : []).map((t) => TAGCANON.get(t) ?? t))];
const MAX_CHIPS = 8; // a card shows at most two rows of tags; the rest are on the tag pages and in the tooltip of "+N"
/** A Save button: a link to the app's confirmation page (so it works without scripts and signs you in first), which the site script turns into a one-press toggle once you are signed in. */
const BOOKMARK = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6.5 3.5h11a1 1 0 0 1 1 1v16.2a.4.4 0 0 1-.64.32L12 16.9l-5.86 4.12a.4.4 0 0 1-.64-.32V4.5a1 1 0 0 1 1-1z"/></svg>';
const saveLink = (key, name = "", text = false) => (APP ? `<a class="save-btn${text ? " with-text" : ""}" href="${esc(APP)}/collection/save?item=${encodeURIComponent(key)}" data-save="${esc(key)}" data-name="${esc(name)}" aria-label="Save ${esc(name)} to your collection" title="Save to your collection" rel="noopener">${BOOKMARK}${text ? "<span>Save</span>" : ""}</a>` : "");
/** "What people say": filled in by the site script from the app (counts, notes, the vote button). */
const communityBlock = (key) => (APP ? `<section class="community" id="community" data-item="${esc(key)}"><h2>What people say</h2><div id="community-body"><p class="vh">Loading…</p><div class="skel" aria-hidden="true"></div><div class="skel" aria-hidden="true"></div></div><noscript><p class="muted">Votes and notes need JavaScript.</p></noscript></section>` : "");
function tagChips(item, up, max = MAX_CHIPS) {
  const all = tagsOf(item);
  if (!all.length) return "";
  const shown = all.slice(0, max);
  return `<ul class="taglist" aria-label="Tags">${shown.map((t) => `<li>${SLUG_OK.test(t) ? `<a class="tag" href="${up}tags/${esc(t)}/">${esc(t)}</a>` : `<span class="tag">${esc(t)}</span>`}</li>`).join("")}${all.length > shown.length ? `<li><span class="tag more" title="${esc(all.slice(max).join(", "))}">+${all.length - shown.length}</span></li>` : ""}</ul>`;
}

/** Cuts text to at most n characters at a word, with an ellipsis, so a search result or a share preview never ends mid-word. */
const clip = (s, n) => { s = String(s ?? "").replace(/\s+/g, " ").trim(); if (s.length <= n) return s; const cut = s.slice(0, n - 1), sp = cut.lastIndexOf(" "); return (sp > n * 0.6 ? cut.slice(0, sp) : cut).replace(/[ ,.;:—-]+$/, "") + "…"; };
const CARD_KIND = { plugin: "Plugin", skill: "Skill", agent: "Agents", hook: "Hook", mcp: "MCP server", template: "Template", adapter: "Adapter" };
/** The share image of a kit or listing: where it is served, and the card text. The files are written once the pages are. */
const SHARES = new Map();
const share = (file, card, alt) => { SHARES.set(file, card); return { image: file, imageAlt: alt }; };
const kitShare = (k) => share(`og/k-${k.name}.png`, { kicker: `${CARD_KIND[k.kind] ?? "Kit"} - built by Praxikit`, title: k.name, blurb: k.promise, foot: `v${k.version}` }, `${k.name}, a ${(CARD_KIND[k.kind] ?? "kit").toLowerCase()} built by Praxikit: ${k.promise}`);
const listingShare = (l) => share(`og/l-${LSLUG.get(l.url)}.png`, { kicker: `${CARD_KIND[l.kind] ?? "Kit"} - listed, not endorsed`, title: l.name, blurb: l.why, foot: `Read at ${l.commit.slice(0, 7)}` }, `${l.name}, a ${(CARD_KIND[l.kind] ?? "kit").toLowerCase()} by ${l.author}, listed on Praxikit: ${l.why}`);
const SOURCE_LABEL = { community: "submitted by its author", recommended: "suggested by someone else" };
const CHECK_WORDS = { "no-flags-found": "automatic checks found nothing", "checks-flagged": "automatic checks flagged things a person reviewed", "checks-failed": "automatic checks failed, accepted by the admin", "needs-manual-review": "reviewed by hand" };

/** A listing made by someone else: links out to its repository and says what was reviewed. */
// Each listing (a pick or a listed kit) gets its own page at /l/<owner>-<repo>/, so a visitor can read the whole receipt before leaving for GitHub.
const LSLUG = new Map();
function assignListingSlugs(list) {
  const used = new Set();
  for (const l of list) {
    const base = l.url.replace("https://github.com/", "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "listing";
    let s = base, n = 2;
    while (used.has(s)) s = `${base}-${n++}`;
    used.add(s); LSLUG.set(l.url, s);
  }
}
const lpath = (l) => `l/${LSLUG.get(l.url) ?? "listing"}/`;
const SHIELD = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6z"/><path d="M9 12l2 2 4-4"/></svg>';
const COPYICON = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>';
const driftOf = (l) => {
  const st = DRIFT[l.url];
  const compare = `<a href="${esc(l.url)}/compare/${esc(l.commit)}...HEAD" rel="noopener noreferrer">See what changed</a>`;
  return st === "review" ? { state: st, badge: '<span class="kind warn">Needs re-review</span>', short: "Needs re-review", warn: true, note: ` Files that run code changed since a person read it. ${compare}.` }
    : st === "newer" ? { state: st, badge: "", short: "Newer commits since it was read", warn: false, quiet: true, note: ` The repository has newer commits since a person read it, but none touch files that run code on their own (hooks, plugin and MCP configuration, install scripts, package manifests). Installs follow the latest version, so read the changes if it matters to you. ${compare}.` }
    : st === "unreachable" ? { state: st, badge: '<span class="kind warn">Repository not reachable</span>', short: "Repository not reachable", warn: true, note: " It may have been removed or made private." }
      : { state: "same", badge: "", short: "", warn: false, note: "" };
};
const byScan = (l) => l.reader === "scan";
const receiptText = (l) => byScan(l) ? `Scanned automatically at commit ${l.commit.slice(0, 7)} on ${l.read}; a person last read ${l.readCommit.slice(0, 7)}. Installs follow the author's latest version, which can differ.` : `Read by a person at commit ${l.commit.slice(0, 7)}; ${CHECK_WORDS[l.checks] ?? l.checks}. Installs follow the author's latest version, which can differ.`;
const sourceWord = (l) => { const w = SOURCE_LABEL[l.source] ?? ""; return w ? w[0].toUpperCase() + w.slice(1) : ""; };

const REPOICON = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 5.5A2.5 2.5 0 0 1 7.5 3H19v14H7.5A2.5 2.5 0 0 0 5 19.5z"/><path d="M5 19.5A2.5 2.5 0 0 0 7.5 22H19v-5"/><path d="M9 7h6"/></svg>';
/** An icon link out to the repository, for the top corner of a card. */
const repoLink = (href, label) => `<a class="icon-act" href="${esc(href)}" rel="noopener noreferrer" aria-label="${esc(label)}" title="Open the repository on GitHub">${REPOICON}</a>`;

// ---------- covers: every kit gets a cover in its type's colour, made from its name ----------
const COVER_BASE = { plugin: "#5b3df5", skill: "#d9480f", mcp: "#00796b", template: "#c2255c", agent: "#9a6700", hook: "#3a4a8c", adapter: "#2f6f1f" };
const hnum = (t) => { let h = 7; for (let i = 0; i < String(t).length; i++) h = (h * 31 + String(t).charCodeAt(i)) >>> 0; return h; };
function hexToHsl(hex) {
  const r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
  let h = 0, sat = 0;
  if (d) { sat = d / (1 - Math.abs(2 * l - 1)); h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; if (h < 0) h += 360; }
  return [h, sat, l];
}
function hslToHex(h, sat, l) {
  const c = (1 - Math.abs(2 * l - 1)) * sat, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, bl] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return "#" + [r, g, bl].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, "0")).join("");
}
const lumOf = (hex) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(parseInt(hex.slice(1, 3), 16)) + 0.7152 * f(parseInt(hex.slice(3, 5), 16)) + 0.0722 * f(parseInt(hex.slice(5, 7), 16)); };
/** The type's colour, nudged a little by the name so eighteen MCP configs are not one block of green. White text on it stays at 4.5:1 or better. */
function coverColour(kind, name) {
  const [h, sat, l0] = hexToHsl(COVER_BASE[kind] ?? COVER_BASE.plugin), n = hnum(name);
  let col = hslToHex((h + (((n % 7) - 3) * 11) + 360) % 360, Math.min(0.95, sat * (0.85 + ((n >> 3) % 4) * 0.08)), Math.max(0.2, Math.min(0.42, l0 + (((n >> 5) % 5) - 2) * 0.025)));
  let l = l0;
  while ((1.05) / (lumOf(col) + 0.05) < 4.5 && l > 0.12) { l -= 0.02; col = hslToHex(h, sat, l); }
  return col;
}
function coverArt(name) {
  const n = hnum(name), p = n % 6;
  const W = (extra) => `fill="#fff" fill-opacity="${extra}"`;
  const parts = [
    `<g fill="none" stroke="#fff" stroke-opacity=".26" stroke-width="3"><circle cx="86" cy="52" r="20"/><circle cx="86" cy="52" r="36"/><circle cx="86" cy="52" r="52"/><circle cx="86" cy="52" r="68"/></g>`,
    `<g stroke="#fff" stroke-opacity=".24" stroke-width="5">${Array.from({ length: 12 }, (_, i) => `<path d="M${-20 + i * 16} 160L${60 + i * 16} 0"/>`).join("")}</g>`,
    `<g ${W(".24")}>${Array.from({ length: 12 }, (_, i) => ((n >> i) & 1 ? `<rect x="${12 + (i % 3) * 32}" y="${14 + Math.floor(i / 3) * 24}" width="24" height="18" rx="5"/>` : "")).join("")}</g>`,
    `<g ${W(".28")}>${Array.from({ length: 36 }, (_, i) => `<circle cx="${14 + (i % 6) * 20}" cy="${16 + Math.floor(i / 6) * 17}" r="${2 + ((n >> (i % 20)) & 3)}"/>`).join("")}</g>`,
    `<g fill="none" stroke="#fff" stroke-opacity=".28" stroke-width="3">${Array.from({ length: 6 }, (_, i) => `<path d="M0 ${24 + i * 14}Q30 ${8 + i * 14} 60 ${24 + i * 14}T120 ${24 + i * 14}"/>`).join("")}</g>`,
    `<g ${W(".22")}><path d="M0 160L60 70 120 160z"/><path d="M40 160L96 96 120 124V160z" fill-opacity=".18"/><circle cx="92" cy="40" r="16"/></g>`,
  ];
  return `<svg viewBox="0 0 120 160" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">${parts[p]}</svg>`;
}
// The page's security policy forbids inline style attributes, so each cover colour is a class (cv + the hex digits) written to style.css at the end of the build.
const COVER_COLOURS = new Set();
const BUILT_MARK = `<svg class="bm" viewBox="-4 -1 30 32" aria-hidden="true" focusable="false">${mark("#ffffff", "#ffffff")}</svg>`;
/** The cover itself: a link to the kit's page. Type, any flags, the name and the health score are its text. */
function coverLink({ href, kind, name, flags = "", health = null, builtMark = false, plain = false }) {
  const label = KIND_LABEL[kind] ?? kind;
  const inner = `${coverArt(name)}<span class="ct">${esc(label)}</span>${flags}${builtMark ? BUILT_MARK : ""}<span class="cn">${esc(name)}</span>${health != null ? `<span class="seal"><span class="vh">Health score </span>${health}</span>` : ""}`;
  const colour = coverColour(KIND_LABEL[kind] ? kind : "plugin", name);
  COVER_COLOURS.add(colour);
  const cls = `cover cv${colour.slice(1)}`;
  return plain ? `<div class="${cls}">${inner}</div>` : `<a class="${cls}" href="${esc(href)}">${inner}</a>`;
}
const starLine = (l) => { const m = METRICS[l.url]; return m ? `<span class="stars" title="GitHub stars (not part of the health score)">${STAR}<span>${esc(fmtStars(m.stars))}</span></span>` : ""; };

function extCard(l, up) {
  const d = driftOf(l), m = METRICS[l.url], h = healthOf(l);
  const groups = [slug(KIND_LABEL[l.kind] ?? l.kind), l.pick ? "picks" : "listed"].join(" ");
  const text = [l.name, l.why, l.note ?? "", l.author, l.kind, l.source, ...tagsOf(l)].join(" ").toLowerCase();
  const page = `${up}${lpath(l)}`;
  const flags = `${l.pick ? '<span class="cflag pick">My pick</span>' : ""}${isNew(l.added, TODAY) ? '<span class="cflag fresh">New</span>' : ""}`;
  return `<li class="card" data-kind="${KIND_LABEL[l.kind] ? l.kind : "plugin"}" data-card data-src="${l.pick ? "pick" : "listed"}" data-name="${esc(l.name.toLowerCase())}" data-date="${esc(l.added)}" data-stars="${m ? m.stars : 0}" data-health="${h ? h.score : 0}" data-tags="${esc(tagsOf(l).join(" "))}" data-groups="${esc(groups)}" data-text="${esc(text)}">
${coverLink({ href: page, kind: l.kind, name: l.name, flags, health: h ? h.score : null })}
<div class="cap">
<div class="cap-top"><p class="byline">by ${esc(l.author)}${starLine(l) ? ` · ${starLine(l)}` : ""}</p>${saveLink(l.url, l.name)}</div>
${d.state === "unreachable" ? `<p class="cap-warn">${d.badge}</p>` : ""}<p class="promise">${esc(l.why)}</p>
${tagChips(l, up, 2)}
<div class="cap-foot"><span class="receipt" title="${esc(receiptText(l))}">${SHIELD}<span>${byScan(l) ? "Scanned at" : "Read at"} <code>${esc(l.commit.slice(0, 7))}</code></span></span></div>
</div>
</li>`;
}

function card(k, up) {
  if (k.ext) return extCard(k, up);
  const skills = k.adds.skills.length, agents = k.adds.agents.length;
  const bits = [skills ? plural(skills, "skill") : "", agents ? plural(agents, "agent") : ""].filter(Boolean).join(", ");
  const latest = dateOf(k.changelog[0]?.head);
  const groups = [slug(kindOf(k)), ...k.collections.map(slug)].join(" ");
  const text = [k.name, k.promise, ...(k.tags ?? []), ...k.collections, kindOf(k)].join(" ").toLowerCase();
  return `<li class="card" data-kind="${KIND_LABEL[k.kind] ? k.kind : "plugin"}" data-card data-src="built" data-stars="0" data-health="0" data-name="${esc(k.name.toLowerCase())}" data-date="${esc(latest || "")}" data-tags="${esc(tagsOf(k).join(" "))}" data-groups="${esc(groups)}" data-text="${esc(text)}">
${coverLink({ href: `${up}k/${k.name}/`, kind: k.kind, name: k.name, builtMark: true })}
<div class="cap">
<div class="cap-top"><p class="byline">by Praxikit · <span class="ver">v${esc(k.version)}</span></p>${saveLink(`k/${k.name}/`, k.name)}</div>
<p class="promise">${esc(k.promise)}</p>
${tagChips(k, up, 2)}
<div class="cap-foot"><span class="receipt" title="Built and read by the owner. No second person has reviewed it yet.">${SHIELD}<span>Built here${latest ? ` · updated ${esc(latest)}` : ""}</span></span></div>
</div>
</li>`;
}

const FOUND_TITLES = { shape: "Recognisable kit contents", licence: "Licence", secrets: "Secret-like strings", autorun: "Runs automatically", network: "Network access in code", exec: "Runs other programs or code", instructions: "Commands in agent instructions", odd: "Binaries, hidden instructions, obfuscation", size: "Size" };
const FOUND_WORDS = { pass: "Pass", flag: "Look closer", fail: "Fail" };
/** The label on the back: the receipt (what was read, when, by whom) and what each check found, in one place. */
function labelSection(l, d) {
  const f = l.found, h = healthOf(l);
  const commitUrl = `${l.url}/commit/${l.commit}`;
  const row = (name, value, cls = "") => `<div class="lrow${cls}"><span>${name}</span><span>${value}</span></div>`;
  const checks = f
    ? `<h3>What the check found</h3>${f.checks.map((c) => `<div class="lrow res-${esc(c.status)}"><span>${esc(FOUND_TITLES[c.id] ?? c.id)}${c.note ? `<small>${esc(fixPlural(c.note))}</small>` : ""}</span><span>${esc(FOUND_WORDS[c.status] ?? c.status)}</span></div>`).join("")}<p class="lfoot">${esc(String(f.files))} files read at commit <code>${esc(l.commit.slice(0, 7))}</code>, ${byScan(l) ? `scanned automatically on ${esc(l.read)}. A person last read commit <code>${esc(l.readCommit.slice(0, 7))}</code>, and nobody has read what changed since: the new commits touched nothing that runs code, and the check is clean.` : `then read by a person ${l.read ? `on ${esc(l.read)}` : `before it was listed on ${esc(l.added)}`}.`} <strong>Look closer</strong> means a pattern turned up that a human has to judge, such as network calls in code. It does not mean the kit is unsafe, and <strong>Pass</strong> does not mean it is safe.</p>`
    : `<h3>What the check found</h3><p class="lfoot">An automatic check read this repository before it was listed, and a person read the result (${esc(CHECK_WORDS[l.checks] ?? l.checks)}). The detailed results were not saved for this listing yet.</p>`;
  return `<section class="checklabel" id="found"><h2>Check facts</h2>
${row(byScan(l) ? "Commit scanned" : "Commit read", `<a href="${esc(commitUrl)}" rel="noopener noreferrer"><code>${esc(l.commit.slice(0, 7))}</code></a>`, " big")}${byScan(l) ? row("Last read by a person", `<a href="${esc(`${l.url}/commit/${l.readCommit}`)}" rel="noopener noreferrer"><code>${esc(l.readCommit.slice(0, 7))}</code></a>`) : ""}${h ? row("Health score", `${h.score} / 100`, " big") : ""}
${row("Status", d.warn ? `<strong>${esc(d.short)}</strong>` : d.quiet ? esc(d.short) : "Unchanged since it was read")}${row("Listed on", esc(l.added))}${l.read ? row(byScan(l) ? "Scanned on" : "Read again on", esc(l.read)) : ""}${row("Put forward by", `<span data-credit="${esc(sourceWord(l))}">${esc(sourceWord(l))}</span>`)}
${d.warn || d.quiet ? `<p class="lfoot">${d.note.trim()}</p>` : ""}${checks}
<p class="lfoot">Installs follow the author's latest version, which can differ from the commit that was read. A daily check marks the listing if the repository moves on. <a href="../../policy/#report">Report a problem with this listing</a></p></section>`;
}

/** The health score and where every point came from, so the number can be checked. */
function healthSection(l) {
  const h = healthOf(l), m = METRICS[l.url];
  if (!h || !m) return "";
  return `<section id="health"><h2>Health score: ${h.score} of 100</h2>
<p class="muted"><strong>${esc(h.label)}.</strong> How well it is looked after, from four things anyone can check. It does not say how good the kit is, and stars are not part of it, so a careful new kit can score well.</p>
<table class="health"><thead><tr><th scope="col">Part</th><th scope="col">Points</th><th scope="col">Why</th></tr></thead><tbody>${h.parts.map((p) => `<tr><th scope="row">${esc(p.name)}</th><td>${p.got} of ${p.max}</td><td>${esc(p.text)}</td></tr>`).join("")}</tbody></table>
<p class="muted">GitHub facts as of the last daily check: ${esc(fmtStars(m.stars))} stars, last push in the week of ${esc(m.pushed)}.</p></section>`;
}

const HOWTO = {
  mcp: "This is an MCP server. Add it to your agent's MCP settings; the author's README has the exact entry and any keys it needs.",
  skill: "This is a skill. The author's README says where to put it, usually your agent's skills folder.",
  plugin: "This is a plugin. The author's README says how to install it.",
  agent: "This is a set of agents. The author's README says where to put them.",
  hook: "This is a hook. The author's README says how to enable it, and what it runs.",
};
function howtoSection(l, compact = false) {
  return `${compact ? '<div class="panel howto" id="install"><h2>Install</h2>' : '<section class="howto" id="install"><h2>How to install</h2>'}<p class="muted"><a href="../../i/${esc(LSLUG.get(l.url) ?? "listing")}/">Short install page</a>, for sharing</p><p>${esc(HOWTO[l.kind] ?? "Follow the install steps in the author's README.")} It is not in the Praxikit marketplace, so Praxikit does not install it for you.</p>${l.kind === "plugin" ? `<p class="muted">If the repository publishes a Claude Code marketplace (its README says so), this adds it; then run <code>/plugin</code> to choose the kit. If the README gives different steps, follow those.</p>${copyCmd(`/plugin marketplace add ${l.url.slice(19)}`)}` : ""}${compact ? '<details class="ask"><summary>Or ask your agent</summary>' : "<h3>Or ask your agent</h3>"}<p class="muted">Paste this into your agent. It reads the README at the commit Praxikit checked, tells you what it would do, and waits for your OK.</p>${promptTabs(l.name, (a) => agentPrompt(l, a))}${compact ? "</details>" : ""}${installForBlock(l.installFor, l)}<p><a class="btn ghost" href="${esc(l.url)}#readme" rel="noopener noreferrer">Open the README on GitHub</a></p>${compact ? "</div>" : "</section>"}`;
}

/** What the kit can touch, in four plain lines, from the saved check results. Nothing is shown for a listing without them. */
const TOUCH = [["autorun", "Starts by itself (hooks, install scripts)"], ["network", "Talks to the network from code"], ["exec", "Starts other programs"], ["instructions", "Tells the agent to run commands"]];
function touchSection(l) {
  const f = l.found; if (!f) return "";
  const rows = TOUCH.map(([id, label]) => { const c = f.checks.find((x) => x.id === id); return c ? `<li class="touch-${c.status === "pass" ? "no" : "yes"}"><span>${esc(label)}</span><strong>${c.status === "pass" ? "Not found" : "Found, look closer"}</strong></li>` : ""; }).join("");
  return rows ? `<section class="touch" aria-labelledby="touch-h"><h2 id="touch-h">What it can touch</h2><ul>${rows}</ul><p class="muted">From the automatic check, which matches patterns in the files it read. <a href="#found">All the check facts</a>. Not found is not a promise.</p></section>` : "";
}
function listingPage(l, all) {
  const d = driftOf(l), h = healthOf(l);
  const byAuthor = all.filter((x) => x.url !== l.url && x.ext && x.author === l.author).slice(0, 4);
  const taken = new Set([l.url, ...byAuthor.map((x) => x.url)]);
  const mine = tagsOf(l);
  const related = all.filter((x) => !(x.url && taken.has(x.url)))
    .map((x) => ({ x, n: tagsOf(x).filter((t) => mine.includes(t)).length + (x.kind === l.kind ? 0.5 : 0) }))
    .filter((r) => r.n >= 1)
    .sort((p, q) => q.n - p.n || String(p.x.name).localeCompare(String(q.x.name))).slice(0, 4).map((r) => r.x);
  const flags = `${l.pick ? '<span class="cflag pick">My pick</span>' : ""}${isNew(l.added, TODAY) ? '<span class="cflag fresh">New</span>' : ""}`;
  const body = `<div class="wrap sec page-head"><p class="crumb"><a href="../../">Home</a> / <a href="../../kits/">Kits</a> / ${esc(KIND_LABEL[l.kind] ?? l.kind)}</p>
<div class="two has-head">
<div class="kit-head"><div class="kit-cover">${coverLink({ kind: l.kind, name: l.name, flags, health: h ? h.score : null, plain: true })}</div><div class="kit-info">
<h1>${esc(l.name)}</h1>
<p class="meta-line">${d.badge}<span>by ${esc(l.author)}, not built by Praxikit · ${esc(KIND_LABEL[l.kind] ?? l.kind)} · <a href="../../compare/?k=${esc(lpath(l).slice(0, -1))}">Compare</a></span></p>
<p class="lead">${esc(l.why)}</p>
${signals(l)}${tagChips(l, "../../")}
<p class="asof">This report describes commit <a href="${esc(`${l.url}/commit/${l.commit}`)}" rel="noopener noreferrer"><code>${esc(l.commit.slice(0, 7))}</code></a>, ${byScan(l) ? `scanned automatically on ${esc(l.read)}. A person last read commit <a href="${esc(`${l.url}/commit/${l.readCommit}`)}" rel="noopener noreferrer"><code>${esc(l.readCommit.slice(0, 7))}</code></a>.` : `read on ${esc(l.read ?? l.added)}.`} Praxikit does not cover changes made to the repository after that commit.</p>
<p class="actions"><a class="btn" href="${esc(l.url)}" rel="noopener noreferrer">View on GitHub</a>${APP ? saveLink(l.url, l.name, true) : ""}</p>
</div></div>
<div class="main-col">
${touchSection(l)}
${labelSection(l, d)}
${l.pick ? `<section><h2>Why I picked it</h2><p class="pick-note big">${esc(l.note)}</p><p class="muted">This is one of the owner's picks: a kit made by someone else that they use themselves.</p></section>` : `<section><h2>Why it is listed</h2><p>${esc(sourceWord(l))}. It was scanned automatically and read by a person before it was listed. Listing is not an endorsement.</p></section>`}
${healthSection(l)}
<section><h2>What the review covers</h2>
<p>The automatic check reads the repository without running or installing anything and reports its licence, secret-like strings, code that runs automatically, network access, binaries and hidden instructions. A person then reads the report. It never says a kit is safe: read the code before you give it access to anything that matters. <a href="../../policy/">How listings work</a>.</p></section>
</div>
<aside class="side">${howtoSection(l, true)}</aside>
</div>

${byAuthor.length ? `<section class="sec-inner"><h2>More from ${esc(l.author)}</h2><ul class="cards">${byAuthor.map((r) => card(r, "../../")).join("")}</ul></section>` : ""}
${related.length ? `<section class="sec-inner"><h2>Similar kits you may like</h2><ul class="cards">${related.map((r) => card(r, "../../")).join("")}</ul></section>` : ""}
${communityBlock(l.url)}</div>`;
  return page({ title: `${l.name} (${(CARD_KIND[l.kind] ?? "kit").toLowerCase()}) — Praxikit`, depth: 2, body, canonical: `${HOME_URL}${lpath(l)}`, description: clip(`${l.why} By ${l.author}. Listed after a person read it at commit ${l.commit.slice(0, 7)}; not an endorsement.`, 158), ...listingShare(l),
    ld: { "@context": "https://schema.org", "@type": "SoftwareSourceCode", name: l.name, description: l.why, codeRepository: l.url, author: { "@type": "Person", name: l.author }, url: `${HOME_URL}${lpath(l)}` } });
}

function releaseFeed(kits) {
  return kits.flatMap((k) => k.changelog.map((e) => ({ k, e, date: dateOf(e.head), v: e.head.split(/\s+/)[0] })))
    .filter((r) => /^\d+\.\d+\.\d+$/.test(r.v))
    .sort((a, b) => b.date.localeCompare(a.date) || b.v.localeCompare(a.v, undefined, { numeric: true }));
}

function atomFeed(kits) {
  const items = releaseFeed(kits);
  const updated = items[0]?.date ? `${items[0].date}T00:00:00Z` : `${BUILT}T00:00:00Z`;
  const entry = ({ k, e, date, v }) => `<entry>
<id>tag:praxikit.com,${date || BUILT}:${esc(k.name)}-${esc(v)}</id>
<title>${esc(k.name)} ${esc(v)}</title>
<updated>${date || BUILT}T00:00:00Z</updated>
<link rel="alternate" href="${esc(HOME_URL)}k/${esc(k.name)}/"/>
<summary type="text">${esc(e.bullets.map((b) => b.replace(/`/g, "")).join("\n"))}</summary>
</entry>`;
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
<id>tag:praxikit.com,2026:releases</id>
<title>Praxikit releases</title>
<subtitle>New versions of Praxikit kits, from their changelogs.</subtitle>
<updated>${updated}</updated>
<link rel="self" href="${esc(HOME_URL)}feed.xml"/>
<link rel="alternate" href="${esc(HOME_URL)}"/>
${items.slice(0, 30).map(entry).join("\n")}
</feed>
`;
}

// ---------- routes: home, kits, kits by type, updates, recommended, submit ----------
const GROUPS = [
  { id: "plugins", label: "Plugins", noun: "plugins", kinds: ["plugin"], blurb: "Bundles that add skills, agents and hooks to Claude Code." },
  { id: "skills", label: "Skills", noun: "skills", kinds: ["skill"], blurb: "One task Claude can run on request." },
  { id: "mcp", label: "MCP configs", noun: "MCP configs", kinds: ["mcp"], blurb: "Ready-made connections to tools and data." },
  { id: "other", label: "Templates and more", noun: "templates, adapters, agents or hooks", kinds: ["template", "adapter", "agent", "hook"], blurb: "Templates, adapters, agents and hooks." },
];
const inGroup = (kits, g) => kits.filter((k) => g.kinds.includes(k.kind));
const listHtml = (list, up) => `<ul class="cards" id="kits-list">${list.map((k) => card(k, up)).join("")}</ul>`;

function typeNav(kits, up, current) {
  const item = (href, label, n, id) => `<a href="${href}"${id === current ? ' aria-current="page"' : ""}>${esc(label)} <span class="count">${n}</span></a>`;
  return `<nav class="typenav" aria-label="Kit types">${item(`${up}kits/`, "All", kits.length, "all")}${GROUPS.map((g) => item(`${up}kits/${g.id}/`, g.label, inGroup(kits, g).length, g.id)).join("")}</nav>`;
}

const recCard = (r, up = "./") => extCard(r, up);
const releaseList = (items, up) => items.map(({ k, e, date, v }) => `<li><div class="feed-meta"><a href="${up}k/${esc(k.name)}/">${esc(k.name)} ${esc(v)}</a>${date ? `<time datetime="${esc(date)}">${esc(date)}</time>` : ""}</div><p>${md(short(e.bullets[0] ?? ""))}</p></li>`).join("");

/** The two steps that install a kit built here, in Claude Code, with the first built kit as the example. Listed kits are installed from their author's repository. */

function homePage(kits, picks) {
  const featured = kits.slice(0, 3);
  const rows = GROUPS.map((g) => { const n = inGroup(kits, g).length; return `<li><a class="type-row" href="kits/${g.id}/"><span><strong>${esc(g.label)}</strong><span class="muted">${esc(g.blurb)}</span></span><span class="count-line">${n ? plural(n, "kit") : "None yet"}</span></a></li>`; }).join("");
  const topTags = sortedTags(collectTags(kits)).slice(0, 10);
  const built = kits.filter((k) => !k.ext).length;
  const dates = kits.map((k) => (k.ext ? k.added : dateOf(k.changelog?.[0]?.head))).filter(Boolean).sort();
  const updated = dates[dates.length - 1] ?? "";

  const builtKits = kits.filter((k) => !k.ext);
  const listed = kits.filter((k) => k.ext);
  const newest = listed.slice().sort((x, y) => String(y.added).localeCompare(String(x.added)) || x.name.localeCompare(y.name)).slice(0, 8);
  const start = builtKits.slice(0, 6);
  // three covers, one per kind: the shape of the catalogue, not three particular kits
  const KIND_STACK = [["plugins", "plugin", "plugins", "plugin"], ["mcp", "mcp", "MCP configs", "MCP config"], ["skills", "skill", "skills", "skill"]];
  const stack = KIND_STACK.map(([id, kind, many, one]) => {
    const g = GROUPS.find((x) => x.id === id), n = g ? inGroup(kits, g).length : 0;
    return n ? coverLink({ href: `kits/${id}/`, kind, name: `${n} ${n === 1 ? one : many}` }) : "";
  }).join("");
  const shelfRow = (list) => `<ul class="cards shelf">${list.map((k) => (k.url ? extCard(k, "./") : card(k, "./"))).join("")}</ul>`;
  const typeChips = GROUPS.map((g) => { const n = inGroup(kits, g).length; return `<li><a class="chip-link" href="kits/${g.id}/">${esc(g.label)} <span class="count">${n}</span></a></li>`; }).join("");
  const body = `
<section class="hero"><div class="wrap hero-in">
<div class="hero-text">
<h1>Find a kit for what you are building.</h1>
<p class="lead">Plugins, skills and MCP servers for AI coding agents. Each one was scanned, then read by a person, and its page shows what was read and what the check found.</p>
<form class="hero-search" role="search" action="search/" method="get"><label class="vh" for="hero-q">Search every kit</label><input id="hero-q" name="q" type="search" placeholder="What do you want your agent to do?" autocomplete="off" spellcheck="false" maxlength="100"><button class="btn" type="submit">Search</button></form>
${topTags.length ? `<p class="try">Try <span class="vh">searching for</span></p><ul class="chiprow try-row" aria-label="Searches to try">${topTags.slice(0, 6).map(([t]) => `<li><a class="chip-link" href="search/?q=${encodeURIComponent(t)}">${esc(t)}</a></li>`).join("")}</ul>` : ""}
<p class="actions"><a class="btn ghost" href="kits/">Browse all ${kits.length} kits</a><a class="btn ghost" href="submit/">Submit a kit</a></p>
</div>
${stack ? `<div class="stack" aria-label="Some kits">${stack}</div>` : ""}
</div></section>

${start.length ? `<section class="wrap sec"><div class="sec-head"><h2>Built by Praxikit</h2><a class="viewall" href="kits/">All kits</a></div>${shelfRow(start)}</section>` : ""}

<section class="wrap sec"><div class="sec-head"><h2>Recently listed</h2><a class="viewall" href="kits/?sort=new">All ${plural(kits.length, "kit")}</a></div>${shelfRow(newest)}
<ul class="chiprow" aria-label="Browse by type">${typeChips}</ul></section>

<section class="wrap sec"><h2>How a kit gets listed</h2>
<ol class="plain-steps">
<li>An automatic check reads the repository. It never runs or installs anything.</li>
<li>A person reads the result and decides. Nothing is listed for payment.</li>
<li>The listing records the commit that was read, and a daily check tells you if the repository changes.</li>
</ol>
<p class="muted"><a href="policy/">How listings, reports and removals work</a></p></section>

${APP ? `<section class="wrap sec" id="home-community"><div class="home-cols"><div><div class="sec-head"><h2>Top contributors</h2><a class="viewall" href="${esc(APP)}/contributors">Leaderboard</a></div><ol class="mini-board" id="home-board"><li class="skel"><span class="vh">Loading…</span></li><li class="skel" aria-hidden="true"></li><li class="skel" aria-hidden="true"></li></ol></div><div><div class="sec-head"><h2>Most wanted</h2><a class="viewall" href="${esc(APP)}/requests">All requests</a></div><ul class="mini-req" id="home-reqs"><li class="skel"><span class="vh">Loading…</span></li><li class="skel" aria-hidden="true"></li><li class="skel" aria-hidden="true"></li></ul><p class="muted">Missing a kit? <a href="${esc(APP)}/requests">Ask for it</a>.</p></div></div></section>` : ""}

<section class="wrap sec"><div class="submit-band"><div><h2>Built a kit?</h2><p class="muted">Submit it for free. An automatic check reads the repository without running it, then a person reads it before anything is listed.</p></div><a class="btn" href="submit/">Submit a kit</a></div></section>

<section class="wrap sec faq"><h2>Questions</h2>
<details><summary>What happens when I install a kit?</summary><p>Claude Code copies the kit's files and registers its skills, agents and hooks. Each kit page lists the hooks it runs and what it reads, writes and sends, and the source is in the repository it links to.</p></details>
<details><summary>How do updates reach me?</summary><p>Run <code>/plugin marketplace update praxikit</code>, then <code>/reload-plugins</code>. Kits use semantic versions and keep a changelog: each kit page shows what changed in every release. You can also follow new releases with the <a href="feed.xml">release feed</a>.</p></details>
<details><summary>What do the build checks on a kit page mean?</summary><p>They are computed from the files when the site is built: the manifest is complete, the changelog matches the version, the scripts contain no network code. They show the kit is consistent with what it says about itself, not that it is safe.</p></details>
<details><summary>What is the difference between built, picked and listed?</summary><p><strong>Built</strong> kits are made here. <strong>My picks</strong> are other people's kits the owner actually uses, with a note on how. <strong>Listed</strong> kits were submitted, scanned and read, but are not endorsed.</p></details>
</section>`;
  return page({ title: "Praxikit: kits for AI coding agents you can read first", depth: 0, body, home: true, canonical: HOME_URL, ld: { "@context": "https://schema.org", "@graph": [{ "@type": "WebSite", name: "Praxikit", url: HOME_URL, description: "A catalogue of versioned, readable kits for AI coding agents.", potentialAction: { "@type": "SearchAction", target: `${HOME_URL}search/?q={search_term_string}`, "query-input": "required name=search_term_string" } }, { "@type": "Organization", name: "Praxikit", url: HOME_URL, logo: `${HOME_URL}logo.svg`, sameAs: [REPO] }] }, description: "A catalogue of versioned, readable kits for AI coding agents: plugins, skills, MCP configs and templates, each read by a person before it is listed." });
}

function kitsPage(kits, group) {
  const list = group ? inGroup(kits, group) : kits;
  const depth = group ? 2 : 1, up = "../".repeat(depth);
  const title = group ? group.label : "All kits";
  const n = { built: list.filter((k) => !k.ext).length, pick: list.filter((k) => k.ext && k.pick).length, listed: list.filter((k) => k.ext && !k.pick).length };
  const seg = (id, label, count) => (id === "all" || count ? `<button type="button" data-show="${id}" aria-pressed="${id === "all"}">${label} <span class="count">${count ?? list.length}</span></button>` : "");
  const tagOpts = sortedTags(collectTags(list)).slice(0, 12);
  const tagSel = tagOpts.length ? `<label class="field"><span>Tag</span><select id="tag"><option value="">All tags</option>${tagOpts.map(([t, l]) => `<option value="${esc(t)}">${esc(t)} (${l.length})</option>`).join("")}</select></label>` : "";
  const search = list.length >= 3 ? `<div class="toolbar">
<label class="search"><span class="vh">Search kits</span><input id="q" type="search" aria-label="Filter these kits" placeholder="Filter these kits" autocomplete="off" spellcheck="false"></label>
<details class="filters" id="filters"><summary>Filters <span class="fcount" id="fcount" hidden></span></summary><div class="filters-body"><div class="field"><span>Show</span><div class="seg" role="group" aria-label="Show">${seg("all", "All")}${seg("built", "Built here", n.built)}${seg("pick", "My picks", n.pick)}${seg("listed", "Listed", n.listed)}</div></div>${tagSel}</div></details>
<label class="sort"><span class="vh">Sort by</span><select id="sort"><option value="featured">Featured first</option><option value="new">Newest</option><option value="stars">Most stars</option><option value="health">Healthiest</option><option value="az">A to Z</option></select></label>
</div>` : "";
  const empty = group && !list.length ? `<div class="empty"><p><strong>No ${esc(group.noun)} yet.</strong> <a href="${up}submit/">Submit one</a> or <a href="${up}kits/">see all kits</a>.</p></div>` : "";
  const body = `<div class="wrap sec page-head"><p class="crumb"><a href="${up}">Home</a> / ${group ? `<a href="${up}kits/">Kits</a> / ${esc(group.label)}` : "Kits"}</p>
<div class="sec-head"><h1>${esc(title)}</h1><p class="muted" id="count" aria-live="polite">${plural(list.length, "kit")}</p></div>
${group ? `<p class="lead">${esc(group.blurb)}</p>` : `<p class="lead">Kits built here, and kits by other people that were scanned and read before they were listed. Each one is marked as such. <a href="${up}compare/">Compare kits</a> side by side.</p>`}
${typeNav(kits, up, group ? group.id : "all")}
${search}
<div id="kits">${list.length ? listHtml(list, up) : ""}</div>
${empty}
<div id="none" hidden class="empty"><p><strong>No kit matches.</strong> <button type="button" class="linklike" id="clear">Clear filters</button></p></div>
</div>`;
  return page({ title: `${title} — Praxikit`, depth, body, current: "kits", canonical: `${HOME_URL}kits/${group ? `${group.id}/` : ""}`, description: group ? `${group.label}: ${group.blurb}` : "All Praxikit kits: plugins, skills, MCP configs and templates." });
}


function submitPage() {
  const form = APP
    ? `<form class="submit-form panel" method="get" action="${esc(APP)}/submit">
<label for="repo">Repository link</label>
<div class="row"><input id="repo" name="url" type="url" required maxlength="200" inputmode="url" autocapitalize="off" placeholder="https://github.com/owner/repo" autocomplete="off"><button class="btn" type="submit"><span class="when-out">Continue with GitHub</span><span class="when-in">Continue</span></button></div>
<p class="muted"><span class="when-out">You will sign in with GitHub (only your username is read) and confirm on the next screen. Your link is passed along so you do not paste it twice.</span><span class="when-in">You are signed in. The next screen tells you whether this is listed as yours or as your recommendation, and you confirm there.</span></p>
</form>`
    : `<p class="note">Submissions are not open yet.</p>`;
  const body = `<div class="wrap sec page-head"><p class="crumb"><a href="../">Home</a> / Submit</p><h1>Submit a kit</h1>
<p class="lead">Free. Paste the link to a public GitHub repository, yours or someone else's. We read its name, owner, licence and README from GitHub, so you do not need to describe it.</p>
${form}
<h2 class="sub">What happens next</h2>
<ol class="flow">
<li><strong>The checks run.</strong> A maintainer asks for the full read-only scan: it reads the public repository at one commit without running or installing anything, and reports licence, secret-like strings, code that runs automatically, network access, binaries and hidden instructions. It reports what it found and never says a kit is safe.</li>
<li><strong>A person reads the report and decides.</strong> The result is a starting point, not a decision. Only GitHub links can be checked automatically.</li>
<li><strong>If it is listed,</strong> the listing is pinned to the commit that person reviewed, and a daily check notes when the repository moves on, and marks it <em>Needs re-review</em> if the new commits touch files that run code. It becomes one of the owner's <em>picks</em> only if the owner uses it.</li>
</ol>
<p class="muted">Nothing is listed for payment, and listing is not a promise that a kit is safe. Read the <a href="../policy/">policy</a> for how reports and removals work.</p></div>`;
  return page({ title: "Submit a kit — Praxikit", depth: 1, body, current: "submit", canonical: `${HOME_URL}submit/`, description: "Submit a kit to Praxikit for free: paste a public GitHub repository link. An automatic read-only check runs, then a person reviews it." });
}

function collectionPage(c, kits) {
  const list = kits.filter((k) => k.collections.includes(c));
  const body = `<div class="wrap sec page-head"><p class="crumb"><a href="../../kits/">All kits</a> / Collection</p><h1>${esc(c)}</h1><p class="lead">${plural(list.length, "kit")} in this collection.</p>${list.length ? `<section class="collect-install"><h2>Install the whole collection</h2><p class="muted">Paste this into your agent. It goes through the kits one at a time and waits for your OK on each.</p>${promptTabs(`collection-${c}`, (ag) => collectionPrompt(list.map((k) => ({ name: k.name, kind: k.kind, url: `${REPO}/tree/main/kits/${k.name}`, commit: SHA })), ag))}</section>` : ""}<ul class="cards">${list.map((k) => card(k, "../../")).join("")}</ul></div>`;
  return page({ title: `${c} — Praxikit`, depth: 2, body, description: clip(`${plural(list.length, "kit")} in the ${c} collection on Praxikit${list.length ? `: ${list.slice(0, 4).map((x) => x.name).join(", ")}` : ""}. Each lists what it adds, runs, reads and writes.`, 158) });
}

function installBlock(k) {
  const tools = k.installBy?.length ? k.installBy : [{ tool: "Claude Code", steps: k.install }];
  if (tools.length === 1) return `<div>${install(tools[0].steps)}${tools[0].note ? `<p class="muted">${esc(tools[0].note)}</p>` : ""}</div>`;
  const id = (i) => `tab-${slug(k.name)}-${i}`;
  return `<div data-tabs><div role="tablist" aria-label="Install for" class="tablist" hidden>${tools.map((t, i) => `<button type="button" role="tab" id="${id(i)}" aria-controls="${id(i)}-p" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}">${esc(t.tool)}</button>`).join("")}</div>
${tools.map((t, i) => `<div role="tabpanel" id="${id(i)}-p" aria-labelledby="${id(i)}"><p class="tool-name">${esc(t.tool)}</p>${install(t.steps)}${t.note ? `<p class="muted">${esc(t.note)}</p>` : ""}</div>`).join("")}</div>`;
}

/**
 * /i/<name>/: a short, stable page that holds only the install steps, to link from a post, a README or a chat. It is not a second copy of the
 * kit page (that is the canonical address; this one is marked noindex). Our own kits are at /i/<kit>/, listings at /i/<owner>-<repo>/.
 */
const SHARE_HEAD = (canon) => `<meta name="robots" content="noindex, follow">\n<link rel="canonical" href="${esc(canon)}">`;
const shareLine = (key) => `<p class="share muted">Link to share this page: <code>${esc(HOME_URL)}i/${esc(key)}/</code></p>`;
function installPageOwn(k) {
  const canon = `${HOME_URL}k/${k.name}/`;
  const body = `<div class="wrap sec page-head"><p class="crumb"><a href="../../kits/">All kits</a> / Install</p><h1>Install ${esc(k.name)}</h1><p class="lead">${esc(k.promise)}</p>
<div class="panel install-page"><h2>Install</h2>${installBlock(k)}${installForBlock(k.installFor)}<h2 class="ck-title">Or ask your agent</h2><p class="muted">Paste this into your agent. It reads the source, says what it would do and waits for your OK.</p>${promptTabs(k.name, (a) => agentPrompt({ name: k.name, kind: k.kind, url: `${REPO}/tree/main/kits/${k.name}`, commit: SHA, own: true }, a))}</div>
<p><a class="btn ghost" href="../../k/${esc(k.name)}/">What it does, what it can touch, and the changelog</a></p>${shareLine(k.name)}</div>`;
  return page({ title: `Install ${k.name} — Praxikit`, depth: 2, body, canonical: canon, head: SHARE_HEAD(canon), description: clip(`How to install ${k.name}, built by Praxikit: ${k.promise}`, 158), ...kitShare(k) });
}
function installPageListing(l, key) {
  const canon = `${HOME_URL}${lpath(l)}`;
  const body = `<div class="wrap sec page-head"><p class="crumb"><a href="../../kits/">All kits</a> / Install</p><h1>Install ${esc(l.name)}</h1><p class="lead">${esc(l.why)}</p>
<p class="muted">This kit was made by ${esc(l.author)}, not by Praxikit. Praxikit lists it and does not endorse it. A person read it at commit <code>${esc(l.commit.slice(0, 7))}</code>; installs follow the author's latest version, which can differ.</p>
${howtoSection(l).replace(/<p class="muted"><a href="[^"]*">Short install page<\/a>, for sharing<\/p>/, "")}
<p><a class="btn ghost" href="../../${esc(lpath(l))}">What was checked, and what it can touch</a></p>${shareLine(key)}</div>`;
  return page({ title: `Install ${l.name} — Praxikit`, depth: 2, body, canonical: canon, head: SHARE_HEAD(canon), description: clip(`How to install ${l.name} by ${l.author}, listed on Praxikit: ${l.why}`, 158), ...listingShare(l) });
}

function accessBlock(k) {
  const parts = [];
  if (k.hooks?.length) parts.push(`<h3>Runs automatically</h3><ul class="access">${k.hooks.map((h) => `<li><code>${esc(h.event)}</code>${h.matcher ? ` on <code>${esc(h.matcher)}</code>` : ""} runs <code>${esc(h.script)}</code></li>`).join("")}</ul><p class="muted">Listed from the kit's <code>hooks.json</code>, so it matches what is installed.</p>`);
  if (k.kind === "plugin" || existsSync(join(ROOT, "kits", k.name, "plugin", "INSTALLED.md"))) parts.push(`<p class="muted">The same list, with what it adds and how to remove it, ships inside the plugin as <a href="${esc(REPO)}/blob/main/kits/${esc(k.name)}/plugin/INSTALLED.md" rel="noopener noreferrer"><code>INSTALLED.md</code></a>, and the install test checks it against what actually installs.</p>`);
  if (k.access) {
    parts.push(`<h3>Reads</h3><ul class="access">${k.access.reads.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`);
    parts.push(`<h3>Writes</h3><ul class="access">${k.access.writes.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`);
    parts.push(`<h3>Network</h3><p>${esc(k.access.network)}</p><p class="muted">Reads, writes and network are declared by the kit's author. Read the source before you rely on them.</p>`);
  }
  return parts.length ? `<section id="access"><h2>What it does on your machine</h2>${parts.join("")}</section>` : "";
}

function trustBlock(k) {
  const checks = trustChecks(k);
  const short7 = SHA ? SHA.slice(0, 7) : "";
  const where = SHA ? `commit <a href="${esc(REPO)}/commit/${esc(SHA)}" rel="noopener noreferrer"><code>${esc(short7)}</code></a>, <a href="${esc(REPO)}/commit/${esc(SHA)}/checks" rel="noopener noreferrer">CI results for it</a>` : "a build outside CI, so no commit is shown";
  return `<section id="trust"><h2>Build checks</h2>
<ul class="checks">${checks.map((c) => `<li class="${c.ok ? "pass" : "fail"}"><span class="mark" aria-hidden="true">${c.ok ? "✓" : "✗"}</span><span><span class="vh">${c.ok ? "Passed: " : "Failed: "}</span>${esc(c.text)}</span></li>`).join("")}</ul>
<p class="muted">Computed from the files at ${where}, built ${esc(BUILT)}. These show the kit is consistent. They are not a security audit and do not mean the kit is safe.</p></section>`;
}

function previewBlock(k) {
  if (!k.preview?.length) return "";
  return `<section><h2>What you'll see</h2><div class="previews">${k.preview.map((p) => `<figure class="preview"><figcaption><strong>${esc(p.title)}</strong>${p.note ? `<span class="muted">${esc(p.note)}</span>` : ""}</figcaption><pre><code>${esc(p.body)}</code></pre></figure>`).join("")}</div></section>`;
}

function kitPage(k) {
  const tile = (s, label) => `<li class="tile"><span class="tile-kind">${label}</span><strong>${esc(label === "skill" && k.kind === "plugin" ? `/${k.name}:${s.name}` : s.name)}</strong><p>${esc(short(s.description))}</p></li>`;
  const adds = [];
  if (k.adds.skills.length) adds.push(`<section><h2>Skills <span class="count">${k.adds.skills.length}</span></h2><ul class="tiles">${k.adds.skills.map((s) => tile(s, "skill")).join("")}</ul></section>`);
  if (k.adds.agents.length) adds.push(`<section><h2>Agents <span class="count">${k.adds.agents.length}</span></h2><ul class="tiles">${k.adds.agents.map((s) => tile(s, "agent")).join("")}</ul></section>`);
  const logItem = (e, i) => `<li class="log-item"><div class="log-head"><h3>${esc(e.head)}</h3>${i === 0 ? '<span class="kind">Latest</span>' : ""}</div><ul>${e.bullets.map((b) => `<li>${md(b)}</li>`).join("")}</ul></li>`;
  const recent = k.changelog.slice(0, 3).map(logItem).join("");
  const older = k.changelog.slice(3);
  const more = older.length ? `<details class="log-more"><summary>Show ${older.length} older release${older.length === 1 ? "" : "s"}</summary><ol class="log">${older.map((e, n) => logItem(e, n + 3)).join("")}</ol></details>` : "";
  const log = recent;
  const latest = dateOf(k.changelog[0]?.head);
  const body = `<div class="wrap sec page-head"><p class="crumb"><a href="../../kits/">All kits</a> / ${esc(kindOf(k))}</p>
<div class="two has-head">
<div class="kit-head"><div class="kit-cover">${coverLink({ kind: k.kind, name: k.name, builtMark: true, plain: true })}</div><div class="kit-info">
<h1>${esc(k.name)}</h1>
<p class="meta-line">${badge(k)}${latest ? `<span>released ${esc(latest)}</span>` : ""}<span>${k.collections.map((c) => `<a href="../../c/${slug(c)}/">${esc(c)}</a>`).join(", ")}</span></p>
<p class="lead">${esc(k.promise)}</p>
${tagChips(k, "../../")}
${APP ? `<p class="actions">${saveLink(`k/${k.name}/`, k.name, true)}</p>` : ""}
</div></div>
<div class="main-col">
${previewBlock(k)}
${adds.join("\n")}
${accessBlock(k)}
${trustBlock(k)}
<section><h2>Honest limits</h2><ul class="limits">${k.limits.map((l) => `<li>${md(l)}</li>`).join("")}</ul></section>
<section><h2>Changelog</h2>${log ? `<ol class="log">${log}</ol>${more}` : '<p class="muted">No changelog.</p>'}</section>
</div>
<aside class="side"><div class="panel"><h2>Install</h2><p class="muted"><a href="../../i/${esc(k.name)}/">Short install page</a>, for sharing</p>${installBlock(k)}${installForBlock(k.installFor)}<details class="ask"><summary>Or ask your agent</summary><p class="muted">Paste this into your agent. It reads the source, says what it would do and waits for your OK.</p>${promptTabs(k.name, (a) => agentPrompt({ name: k.name, kind: k.kind, url: `${REPO}/tree/main/kits/${k.name}`, commit: SHA, own: true }, a))}</details>
<h2 class="ck-title">Update</h2><p class="muted">Already installed? Update with:</p>${copyCmd("/plugin marketplace update praxikit")}<p class="muted">then <code>/reload-plugins</code>. What changed in each release is in the changelog above.</p>
<p class="side-links"><a href="${esc(REPO)}/tree/main/kits/${esc(k.name)}" rel="noopener noreferrer">Source on GitHub</a></p></div></aside>
</div>
${communityBlock(`k/${k.name}/`)}</div>`;
  return page({ title: `${k.name} (${(CARD_KIND[k.kind] ?? "kit").toLowerCase()}) — Praxikit`, depth: 2, body, canonical: `${HOME_URL}k/${k.name}/`, description: clip(`${k.promise} Built by Praxikit, with what it reads, writes and runs listed before you install it.`, 158), ...kitShare(k), ld: { "@context": "https://schema.org", "@type": "SoftwareApplication", name: k.name, description: k.promise, softwareVersion: k.version, applicationCategory: "DeveloperApplication", operatingSystem: "Any", isAccessibleForFree: true, url: `${HOME_URL}k/${k.name}/`, offers: { "@type": "Offer", price: "0", priceCurrency: "USD" } } });
}

// ---- compare: up to three kits of the same type, side by side. The data is public facts already on each kit's page.
const touchOf = (l) => {
  const f = l.found; if (!f) return null;
  const g = (id) => f.checks.find((c) => c.id === id)?.status ?? "";
  return { autorun: g("autorun"), network: g("network"), exec: g("exec"), instructions: g("instructions") };
};
function compareData(items) {
  return items.map((k) => {
    if (!k.url) return { id: `k/${k.name}`, name: k.name, kind: k.kind, kindLabel: KIND_LABEL[k.kind] ?? k.kind, by: "Praxikit", page: `k/${k.name}/`, built: true, version: k.version, health: null, stars: null, read: "", reader: "", tier: "same", touch: null, tags: tagsOf(k).slice(0, 6) };
    const h = healthOf(k), m = METRICS[k.url], d = DRIFT[k.url] ?? "";
    return { id: lpath(k).replace(/\/$/, ""), name: k.name, kind: k.kind, kindLabel: KIND_LABEL[k.kind] ?? k.kind, by: k.author, page: lpath(k), built: false, version: "", health: h ? h.score : null, stars: m ? m.stars : null, commit: k.commit.slice(0, 7), read: k.read ?? k.added, reader: k.reader === "scan" ? "scan" : "person", tier: d, touch: touchOf(k), tags: tagsOf(k).slice(0, 6) };
  }).sort((a, b) => a.name.localeCompare(b.name));
}
function comparePage(items) {
  const data = JSON.stringify(compareData(items)).replace(/</g, "\\u003c");
  const body = `<div class="wrap sec page-head"><p class="crumb"><a href="../">Home</a> / Compare</p>
<h1>Compare kits</h1>
<p class="lead">Pick up to three kits of the same type and read them side by side: how well each is looked after, what the check found, and when a person last read it.</p>
<div id="cmp" class="cmp"><p class="muted">Comparing needs JavaScript. You can still open each kit's page from the <a href="../kits/">kits list</a>.</p></div>
<script type="application/json" id="cmp-data">${data}</script></div>`;
  return page({ title: "Compare kits — Praxikit", depth: 1, body, current: "kits", head: `<script src="../compare.js" defer data-site></script>`, canonical: `${HOME_URL}compare/`, description: "Compare up to three kits of the same type side by side: health, what the check found, and when a person last read each one." });
}
const COMPARE_JS = `(function () {
  var box = document.getElementById("cmp"), raw = document.getElementById("cmp-data");
  if (!box || !raw) return;
  var data; try { data = JSON.parse(raw.textContent); } catch (e) { return; }
  var byId = Object.create(null); data.forEach(function (k) { byId[k.id] = k; });
  var sel = []; var kind = "";
  var q = new URLSearchParams(location.search).get("k");
  if (q) q.split(",").slice(0, 3).forEach(function (id) { var k = byId[id]; if (k && (!kind || k.kind === kind)) { kind = k.kind; if (sel.indexOf(id) < 0) sel.push(id); } });
  var kinds = {}; data.forEach(function (k) { (kinds[k.kind] = kinds[k.kind] || { label: k.kindLabel, n: 0 }).n++; });
  var usable = Object.keys(kinds).filter(function (c) { return kinds[c].n >= 2; });
  if (!kind) kind = usable[0] || "";
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  var WORD = { pass: "Not found", flag: "Found, look closer", fail: "Found, failed" };
  var ROWS = [
    ["By", function (k) { return k.by; }],
    ["Health score", function (k) { return k.health == null ? "Not scored" : k.health + " / 100"; }],
    ["GitHub stars", function (k) { return k.stars == null ? "Not shown" : String(k.stars); }],
    ["Last read", function (k) { return k.built ? "Built here, v" + k.version : (k.reader === "scan" ? "Scanned automatically " : "Read by a person ") + k.read + " at " + k.commit; }],
    ["Since then", function (k) { return k.tier === "review" ? "Changed in files that run code" : k.tier === "newer" ? "Newer commits, nothing that runs code" : k.tier === "unreachable" ? "Repository not reachable" : "Unchanged"; }],
    ["Starts by itself", function (k) { return k.touch ? (WORD[k.touch.autorun] || "Unknown") : "Not recorded"; }],
    ["Talks to the network from code", function (k) { return k.touch ? (WORD[k.touch.network] || "Unknown") : "Not recorded"; }],
    ["Starts other programs", function (k) { return k.touch ? (WORD[k.touch.exec] || "Unknown") : "Not recorded"; }],
    ["Tells the agent to run commands", function (k) { return k.touch ? (WORD[k.touch.instructions] || "Unknown") : "Not recorded"; }],
    ["Tags", function (k) { return k.tags.join(", ") || "None"; }]
  ];
  function save() { var u = new URL(location.href); if (sel.length) u.searchParams.set("k", sel.join(",")); else u.searchParams.delete("k"); try { history.replaceState(null, "", u.pathname + u.search); } catch (e) {} }
  function render() {
    box.textContent = "";
    if (!usable.length) { box.appendChild(el("p", "muted", "There are not yet two kits of the same type to compare.")); return; }
    var tabs = el("div", "cmp-kinds"); tabs.setAttribute("role", "group"); tabs.setAttribute("aria-label", "Type");
    usable.forEach(function (c) { var b = el("button", "", kinds[c].label + " (" + kinds[c].n + ")"); b.type = "button"; b.setAttribute("aria-pressed", String(c === kind)); b.addEventListener("click", function () { if (c !== kind) { kind = c; sel = []; save(); render(); } }); tabs.appendChild(b); });
    box.appendChild(tabs);
    var fs = el("fieldset", "cmp-pick"); fs.appendChild(el("legend", "", "Choose up to three " + kinds[kind].label + " kits"));
    data.filter(function (k) { return k.kind === kind; }).forEach(function (k) {
      var lab = el("label", "check"), cb = document.createElement("input"); cb.type = "checkbox"; cb.checked = sel.indexOf(k.id) > -1; cb.disabled = !cb.checked && sel.length >= 3;
      cb.addEventListener("change", function () { var i = sel.indexOf(k.id); if (cb.checked && i < 0 && sel.length < 3) sel.push(k.id); else if (!cb.checked && i > -1) sel.splice(i, 1); save(); render(); });
      lab.appendChild(cb); lab.appendChild(document.createTextNode(" " + k.name)); fs.appendChild(lab);
    });
    box.appendChild(fs);
    if (sel.length < 2) { box.appendChild(el("p", "muted", "Choose at least two to compare.")); return; }
    var wrap = el("div", "cmp-table"), t = document.createElement("table"), head = document.createElement("tr");
    head.appendChild(el("th", "", "")); head.firstChild.scope = "col";
    sel.forEach(function (id) { var k = byId[id], th = el("th"), a = el("a", "", k.name); a.href = k.page; th.scope = "col"; th.appendChild(a); head.appendChild(th); });
    var thead = document.createElement("thead"); thead.appendChild(head); t.appendChild(thead);
    var tb = document.createElement("tbody");
    ROWS.forEach(function (r) { var tr = document.createElement("tr"), th = el("th", "", r[0]); th.scope = "row"; tr.appendChild(th); sel.forEach(function (id) { tr.appendChild(el("td", "", r[1](byId[id]))); }); tb.appendChild(tr); });
    t.appendChild(tb); wrap.appendChild(t); box.appendChild(wrap);
    box.appendChild(el("p", "muted", "From the automatic check, which matches patterns in the files it read. Not found is not a promise, and Found, look closer is not a verdict."));
  }
  render();
})();
`;

function aboutPage() {
  const body = `<div class="wrap sec page-head"><p class="crumb"><a href="../">Home</a> / About</p><h1>About Praxikit</h1>
<p class="lead">A small, honest catalogue of the skills, plugins and MCP servers worth giving an AI coding agent, each one readable before you install it.</p>

<h2 class="sub">What is a kit?</h2>
<p>A kit is something you add to an AI coding agent such as Claude Code to teach it a new ability. A <strong>skill</strong> is a set of instructions it follows, a <strong>plugin</strong> bundles skills, agents and hooks, and an <strong>MCP config</strong> connects it to a tool or service such as a browser or a database. They are easy to find and hard to trust, because installing one lets it influence what your agent does on your machine.</p>

<h2 class="sub">How to use Praxikit</h2>
<ol class="plain-steps">
<li><strong>Find one.</strong> Search for what you want your agent to do, or browse by type. You do not need to know the name of a kit.</li>
<li><strong>Read the label.</strong> Every kit page shows <em>Check facts</em>: the commit a person read, the date, and what the automatic check found, such as network calls or commands that run on their own.</li>
<li><strong>Install it.</strong> Kits built by Praxikit install from the Praxikit marketplace: add it once with <code>/plugin marketplace add praxikit/praxikit</code>, then each kit's page gives its own install command. Kits by other people install from their author's repository, and the page links to it with the steps.</li>
<li><strong>Save it.</strong> Sign in with GitHub to keep a collection of kits and see when one has been updated.</li>
</ol>

<h2 class="sub">What the label tells you</h2>
<ul>
<li><strong>Read at a commit.</strong> The exact version of the code a person read before listing it. If the author changes the repository afterwards, the report describes the version that was read, not the new one.</li>
<li><strong>Check facts.</strong> What the automatic check found. <em>Look closer</em> means a pattern needs a human to judge it. It does not mean the kit is unsafe, and <em>Pass</em> does not mean it is safe.</li>
<li><strong>Health score.</strong> How well the repository is looked after: recent activity, licence, releases and stability. It says nothing about how good the kit is, and stars are not part of it.</li>
<li><strong>Built, My pick, Listed.</strong> <em>Built</em> kits are made here. <em>My picks</em> are other people's kits the owner uses. <em>Listed</em> kits were submitted, scanned and read, and are not endorsed.</li>
</ul>

<h2 class="sub">Why it exists</h2>
<p>Praxikit started as one person's own collection of the kits they actually use, with a plain list of what each one reads, writes and sends. It stays small on purpose: a catalogue you can read in one sitting beats a directory you have to search.</p>

<h2 class="sub">How it is run</h2>
<p>Praxikit is free, open source (MIT) and run by one maintainer, part-time. Nothing is listed for payment and nothing is sold. The checks never run a kit's code. Read the <a href="../policy/">policy</a> for what a listing means, how to report a problem and how removals work, and the <a href="../privacy/">privacy page</a> for what is kept if you sign in.</p>

<h2 class="sub">Get involved</h2>
<p>Built a kit? <a href="../submit/">Submit it</a>. Missing one? Ask for it on the requests page. Found a problem? Open an issue in the <a href="${esc(REPO)}/issues" rel="noopener noreferrer">repository</a>. The maintainer is <a href="https://github.com/royal-programmer" rel="noopener noreferrer">@royal-programmer</a> on GitHub.</p></div>`;
  return page({ title: "About — Praxikit", depth: 1, body, current: "about", canonical: `${HOME_URL}about/`, description: "What Praxikit is, how to find and install a kit, and how to read the label on each one: free, open source and read by a person before anything is listed." });
}

function privacyPage() {
  const body = `<div class="wrap sec page-head"><p class="crumb"><a href="../">Home</a> / Privacy</p><h1>Privacy</h1>
<p class="lead">You do not need an account to read anything here. An account is only for submitting a kit or keeping a private collection, and it works through GitHub.</p>
<h2 class="sub">This website</h2>
<p>Reading the site sets no cookies and shows no ads. Cloudflare, which serves it, counts page views with its privacy-first Web Analytics: no cookies, no fingerprinting and no personal profile, only totals such as which pages are read and from which country. Cloudflare keeps its own server logs. If you sign in, the next section applies.</p>
<h2 class="sub">If you sign in</h2>
<p>Signing in happens in a separate app. It asks GitHub for your username only (the <code>read:user</code> permission), does not keep your GitHub access token, and stores your username, your numeric GitHub id, the dates you signed in, your saved kits and group names, and your submissions. It uses one sign-in cookie that lasts a few hours. Nothing is sold or shared, and no page shows your collection to anyone else.</p>
<p>You can download your data and delete your account at any time from <em>My collection</em>. Deleting removes your collection, waiting submissions and account record; decided submissions stay in the catalogue's history without your name. Nothing in the app shows your collection to anyone else. Maintainers see your submissions and your username next to them. The person who runs the app can technically read the database, because that is how a database works; they do not look through collections.</p>
<h2 class="sub">What exactly is kept</h2>
<ul><li>Your GitHub username and numeric id, the date you first signed in and the date you last did.</li><li>The kits you saved and the group names you typed (up to 300 items; up to 40 can be added an hour).</li><li>Your submissions: the repository link, what GitHub says about it, the checks and the maintainers' decision.</li><li>If you press <em>This helped me</em> or write a note: the vote, and the note with your GitHub username. A note is public once a maintainer has shown it; you can delete yours at any time. Only totals are shown for votes and saves.</li><li>Your name on kits you put forward: when a kit you submitted is listed, your GitHub username is shown on its page and on the Contributors board, with a count of your listed kits. You can hide your name at any time in Settings.</li><li>To keep limits fair, a short log of what you did and when (for example "saved a kit"), tied to your account number, is kept for up to two days, and a note of any moderation action for thirty days. Deleting your account keeps that log for the same short time and nothing else.</li><li>Kit requests: if you ask for a kit or press <em>I need this too</em>, the request is public with your GitHub username; only a total is shown for "I need this too". You can delete your own requests.</li><li>One sign-in cookie that lasts a few hours. No advertising or analytics cookies; nothing is sold or shared.</li></ul>
<h2 class="sub">Questions</h2>
<p>Open an issue in the <a href="${esc(REPO)}/issues" rel="noopener noreferrer">repository</a>.</p></div>`;
  return page({ title: "Privacy — Praxikit", depth: 1, body, canonical: `${HOME_URL}privacy/`, description: "What Praxikit keeps about you: nothing on the website; a GitHub username and your collection if you sign in." });
}

const REASON_WORDS = { malicious: "Malicious", secret: "Exposed secret", licence: "Licence problem", misleading: "Misleading", unmaintained: "Unmaintained", "owner-request": "Owner asked", other: "Other" };
/** Rows of docs/removals.md: | date | name | repository | reason | note |. Anything that does not look like a row is skipped. */
function loadRemovals() {
  const f = join(ROOT, "docs", "removals.md");
  if (!existsSync(f)) return [];
  const rows = [];
  for (const line of readFileSync(f, "utf8").split("\n")) {
    const c = line.split("|").map((x) => x.trim());
    if (c.length < 7 || !/^\d{4}-\d{2}-\d{2}$/.test(c[1]) || !Number.isFinite(Date.parse(`${c[1]}T00:00:00Z`))) continue;
    rows.push({ date: c[1], name: c[2], url: /^https:\/\/github\.com\/[^/\s]+\/[^/\s]+$/.test(c[3]) ? c[3] : "", reason: c[4], note: c[5] });
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date));
}
function removalsPage() {
  const rows = loadRemovals();
  const body = `<div class="wrap sec page-head"><p class="crumb"><a href="../">Home</a> / <a href="../policy/">Policy</a> / Removal log</p>
<h1>Removal log</h1>
<p class="lead">Every listing taken off the catalogue, with the date and the reason. Nothing is removed quietly.</p>
${rows.length ? `<div class="table-wrap"><table class="plain-table"><thead><tr><th scope="col">Date</th><th scope="col">Kit</th><th scope="col">Reason</th><th scope="col">Note</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(r.date)}</td><td>${r.url ? `<a href="${esc(r.url)}" rel="noopener noreferrer">${esc(r.name)}</a>` : esc(r.name)}</td><td>${esc(REASON_WORDS[r.reason] ?? r.reason)}</td><td>${esc(r.note)}</td></tr>`).join("")}</tbody></table></div>` : `<div class="empty"><p><strong>Nothing has been removed yet.</strong> When a listing is taken down, it appears here with the date and the reason.</p></div>`}
<p class="muted">How reports and removals work is on the <a href="../policy/">policy page</a>.</p></div>`;
  return page({ title: "Removal log — Praxikit", depth: 1, body, canonical: `${HOME_URL}removals/`, description: "Every listing taken off the Praxikit catalogue, with the date and the reason." });
}

function policyPage() {
  const REPORT = ISSUE("report-listing.yml"), PRIVATE = `${REPO}/security/advisories/new`, LOG = "../removals/";
  const ext = (href, text) => `<a href="${esc(href)}" rel="noopener noreferrer">${text}</a>`;
  const body = `<div class="wrap sec page-head"><p class="crumb"><a href="../">Home</a> / Policy</p><h1>Listings, reports and removals</h1>
<p class="lead">Praxikit is run by one maintainer, part-time. This page says what a listing means, how to report a problem and what happens next. It describes how the site is run; it is not legal advice.</p>
<div class="prose">
<h2>What a listing means</h2>
<ul>
<li>Kits <strong>built by Praxikit</strong> are ours. We maintain them and ship fixes as new versions.</li>
<li><strong>Listed</strong> kits and <strong>picks</strong> are other people's work. We link to the public repository. We do not host, copy or run it. A <em>pick</em> is a kit the owner has used, with a note on how; a <em>listed</em> kit was scanned and read by a person, and is not necessarily used.</li>
<li>A listing means a person read the repository and the automatic result <strong>at one commit</strong>, which each listing shows. It is not an endorsement and not a safety guarantee. The automatic checks are pattern checks and cannot see everything.</li>
<li><strong>The reviewed commit is not what you install.</strong> Installs come from the author's repository and follow its latest version, so the code you get can be newer than the code that was reviewed. A daily check looks at what changed. If there are newer commits that touch only other files, the page says so quietly and the listing stays as it is. If they touch files that run code on their own (hooks, plugin and MCP configuration, install and setup scripts, package manifests), the listing is marked <strong>Needs re-review</strong>, with a link to what changed, and stays marked until a person reads the new commit. Neither says whether the kit is safe; compare before you install.</li>
<li><strong>Stars, New and Health.</strong> A listing shows its GitHub stars, a <em>New</em> tag for its first 30 days and a <strong>health score</strong> from 0 to 100. The score says how well a kit is looked after, not how good it is: licence (25), upkeep from its last push (30), the automatic checks (30) and whether it has changed since review (15). Stars are shown beside it and are not part of it. The listing page shows every point and why. The facts are read from GitHub once a day.</li>
<li>Listing is free. Nothing is listed for payment, and payment never changes a check or a decision.</li>
<li>A listing needs a licence that lets others use the work, and the submitter confirms they wrote it or have permission.</li>
<li>We can decline or remove any listing. We try to say why.</li>
</ul>
<h2 id="report">Report a problem</h2>
<ul>
<li><strong>Malicious code or an exposed secret:</strong> use the ${ext(PRIVATE, "private report")}. Please do not post details in a public issue.</li>
<li><strong>Licence or copyright, a misleading description, an abandoned kit, or an author asking for their own work to be removed:</strong> use the ${ext(REPORT, "report form")}.</li>
</ul>
<h2>What we will do</h2>
<ul>
<li>We aim to reply within <strong>3 days</strong>. There is one maintainer and no on-call rota, so this is an aim, not a service level.</li>
<li><strong>Malicious code or an exposed secret:</strong> once we have read the report and it looks real, we remove the listing first and investigate after. We aim to do that the day we read it, and within 2 days of the report.</li>
<li><strong>Everything else:</strong> we read the evidence, may ask the listing's author, then correct or remove the listing. We aim to decide within 14 days.</li>
<li><strong>A removal</strong> takes the entry off the catalogue at the next deploy, a few minutes later. It is recorded in the ${ext(LOG, "public removal log")} with the date, the name, the repository, a reason category and a short note.</li>
</ul>
<h2>Telling people who installed it</h2>
<p>We cannot message them: installs go from the author's repository to the user and do not pass through Praxikit. The removal log is the notice. If you installed something that was later removed, check the log and uninstall it.</p>
<h2>Limits we are open about</h2>
<ul>
<li>There is <strong>one maintainer</strong> and no second person with admin rights yet. One is planned. Until then, if the maintainer is away, reports wait.</li>
<li>For copyright on code hosted elsewhere, also tell the host (GitHub). We will remove our link on a credible request.</li>
<li>Last updated 2026-11-15.</li>
</ul>
</div></div>`;
  return page({ title: "Policy — Praxikit", depth: 1, body, current: "", canonical: `${HOME_URL}policy/`, description: "What a Praxikit listing means, how to report a problem, and how removals work." });
}

function notFoundPage() {
  const body = `<div class="wrap sec page-head"><h1>That page isn't here.</h1><p class="lead">It may have moved when a kit was renamed or removed.</p><form class="search-page" role="search" action="${esc(HOME_URL)}search/" method="get"><label class="vh" for="nf-q">Search the catalogue</label><input id="nf-q" name="q" type="search" placeholder="Search kits, tags and pages" autocomplete="off" maxlength="100"><button class="btn" type="submit">Search</button></form><p><a class="btn" href="${esc(HOME_URL)}">See all kits</a></p></div>`;
  return page({ title: "Not found — Praxikit", depth: 0, body, description: "Page not found." }).replace(/(href|src|action)="\.\//g, `$1="${HOME_URL}`).replace(/data-root="\.\/"/g, `data-root="${HOME_URL}"`);
}

// ---------- tags and search ----------
function collectTags(items) {
  const m = new Map();
  for (const it of items) for (const t of new Set(tagsOf(it))) if (SLUG_OK.test(t)) { if (!m.has(t)) m.set(t, []); m.get(t).push(it); }
  return m;
}
const sortedTags = (map) => [...map.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
function tagCloud(map, up) {
  if (!map.size) return "";
  const top = sortedTags(map).slice(0, 16);
  return `<p class="tagcloud"><span class="muted">Browse by tag:</span> ${top.map(([t, l]) => `<a class="tag" href="${up}tags/${esc(t)}/">${esc(t)} <span class="count">${l.length}</span></a>`).join(" ")}${map.size > top.length ? ` <a href="${up}tags/">all ${map.size} tags</a>` : ""}</p>`;
}
function tagsIndexPage(map) {
  const body = `<div class="wrap sec page-head"><p class="crumb"><a href="../">Home</a> / Tags</p><h1>Tags</h1><p class="lead">Find a kit by what it is for.</p>
${map.size ? `<ul class="tagindex">${sortedTags(map).map(([t, l]) => `<li><a class="tag" href="${esc(t)}/">${esc(t)}</a> <span class="muted">${plural(l.length, "kit")}</span></li>`).join("")}</ul>` : '<p class="muted">No tags yet.</p>'}</div>`;
  return page({ title: "Tags — Praxikit", depth: 1, body, canonical: `${HOME_URL}tags/`, description: "Browse Praxikit kits by tag." });
}
function tagPage(tag, list) {
  const body = `<div class="wrap sec page-head"><p class="crumb"><a href="../../">Home</a> / <a href="../">Tags</a> / ${esc(tag)}</p><div class="sec-head"><h1>${esc(tag)}</h1><p class="muted">${plural(list.length, "kit")}</p></div>${listHtml(list, "../../")}</div>`;
  return page({ title: `${tag} — Praxikit`, depth: 2, body, canonical: `${HOME_URL}tags/${tag}/`, description: clip(`${plural(list.length, "kit")} tagged ${tag} on Praxikit${list.length ? `: ${list.slice(0, 4).map((x) => x.name).join(", ")}${list.length > 4 ? " and more" : ""}` : ""}. Each shows what it was checked for and what it runs.`, 158) });
}
function searchPage() {
  const body = `<div class="wrap sec page-head"><p class="crumb"><a href="../">Home</a> / Search</p><h1>Search</h1>
<form role="search" action="./" method="get" class="search-page"><label class="vh" for="search-q">Search kits, picks, skills, tags and pages</label><input id="search-q" name="q" type="search" placeholder="Try planning, marketing, mcp, keel" autocomplete="off" maxlength="100"><button class="btn" type="submit">Search</button></form>
<p class="muted" id="search-status" aria-live="polite"></p>
<ol class="results" id="results"></ol>
<noscript><p class="note">Search needs JavaScript. You can still browse <a href="../kits/">all kits</a> or the <a href="../tags/">tags</a>.</p></noscript></div>`;
  return page({ title: "Search — Praxikit", depth: 1, body, current: "search", canonical: `${HOME_URL}search/`, description: "Search Praxikit kits, picks, skills, tags and pages." });
}
/** One flat list the browser searches. Internal links are relative to the site root; outside links are github.com only. */
function buildSearchIndex(kits, listings, tagMap) {
  const out = [];
  for (const k of kits) {
    out.push({ t: k.name, k: "kit", u: `k/${k.name}/`, d: k.promise, g: tagsOf(k).join(" ") });
    for (const sk of k.adds.skills) out.push({ t: k.kind === "plugin" ? `/${k.name}:${sk.name}` : sk.name, k: "skill", u: `k/${k.name}/`, d: short(sk.description), g: "" });
    for (const ag of k.adds.agents) out.push({ t: ag.name, k: "skill", u: `k/${k.name}/`, d: short(ag.description), g: "" });
  }
  for (const l of listings) out.push({ t: l.name, k: l.pick ? "pick" : "listed", u: l.url, p: lpath(l), ext: 1, d: [l.pick ? l.note : "", l.why].filter(Boolean).join(" "), g: tagsOf(l).join(" ") });
  for (const [t, l] of sortedTags(tagMap)) out.push({ t: `#${t}`, k: "tag", u: `tags/${t}/`, d: plural(l.length, "kit"), g: t });
  for (const [t, u, d] of [["Kits", "kits/", "Every kit, by type"], ["My picks", "kits/?show=pick", "Kits the owner uses, with a note on how"], ["Contributors", "/contributors", "People who put kits forward, ranked"], ["Requests", "/requests", "Ask for a kit, or build one someone needs"], ["Submit a kit", "submit/", "Submit a public GitHub repository"], ["About", "about/", "Why Praxikit exists and how it is run"], ["Policy", "policy/", "What a listing means, reports and removals"], ["Privacy", "privacy/", "What is kept about you if you sign in"], ["Tags", "tags/", "Browse by tag"], ["Release feed", "feed.xml", "Subscribe to new versions"]]) { if (!APP && (u === "/contributors" || u === "/requests")) continue; out.push({ t, k: "page", u, d, g: "" }); }
  return out;
}

// ---------- write ----------
const pages = []; // every public page, for the sitemap
const newTab = (html) => html.replace(/<a\b[^>]*>/g, (tag) => (/href="https?:\/\//.test(tag) && /rel="noopener noreferrer"/.test(tag) && !/target=/.test(tag) ? tag.replace("<a", '<a target="_blank"') : tag));
const write = (rel, text) => { const p = join(OUT, rel); mkdirSync(dirname(p), { recursive: true }); if (rel.endsWith(".html")) { pages.push(rel); text = newTab(text); } writeFileSync(p, text); };

const kits = loadKits();
const listings = loadListings();
assignListingSlugs(listings);
DRIFT = loadDrift();
METRICS = loadMetrics();
const picks = listings.filter((l) => l.pick);
// everything that appears in the kit lists: kits built here first, then other people's listings
const items = [...kits, ...listings.map((l) => ({ ...l, ext: true }))];
buildTagCanon(items);
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
// The stylesheet is five files, written to one, in this order. Three cascade layers, so that what must lose, loses: the tokens, then the base (rules for bare elements:
// headings, text, links), then "site" (the three files after it: components, layout, pages) where specificity decides as usual and file order breaks ties, then the app's own rules
// (api/src/lib/html.mjs) as the last layer. A later layer wins over an earlier one whatever the selectors, so never move a rule to a later layer to make it stronger.
// outside the layers: the page transition rule must be top level, and the progress bar has to win over everything
const NAV_CSS = [
  "/* a quick fade between pages, where the browser supports it and motion is welcome */",
  "@media (prefers-reduced-motion: no-preference) { @view-transition { navigation: auto; } ::view-transition-old(root), ::view-transition-new(root) { animation-duration: .16s; } }",
  "/* the thin bar at the top while another page loads */",
  ".navbar { position: fixed; top: 0; left: 0; width: 100%; height: 3px; background: var(--accent); transform: scaleX(0); transform-origin: left; opacity: 0; pointer-events: none; z-index: 1000; }",
  ".navbar.run { opacity: 1; animation: navbar 8s cubic-bezier(.1, .7, .2, 1) forwards; }",
  "@keyframes navbar { from { transform: scaleX(0); } to { transform: scaleX(.92); } }",
  "@media (prefers-reduced-motion: reduce) { .navbar.run { animation: none; transform: scaleX(.6); } }",
].join(String.fromCharCode(10));
const SITE_FILES = ["20-components", "30-layout", "40-pages"], read = (f) => readFileSync(join(here, "css", f + ".css"), "utf8");
const block = (name, css) => [`@layer ${name} {`, css, "}"].join(String.fromCharCode(10));
writeFileSync(join(OUT, "style.css"), ["@layer tokens, base, site, app;", block("tokens", read("00-tokens")), block("base", read("10-base")), block("site", SITE_FILES.map(read).join(String.fromCharCode(10)))].join(String.fromCharCode(10) + String.fromCharCode(10)));
mkdirSync(join(OUT, "fonts"), { recursive: true });
for (const f of readdirSync(join(here, "fonts"))) copyFileSync(join(here, "fonts", f), join(OUT, "fonts", f));
// the review status of every listing, for the admin Updates page (public facts: a repository link and one of four words)
writeFileSync(join(OUT, "drift.json"), JSON.stringify(DRIFT));
write("index.html", homePage(items, picks));
write("kits/index.html", kitsPage(items, null));
for (const g of GROUPS) write(`kits/${g.id}/index.html`, kitsPage(items, g));
write("submit/index.html", submitPage());
write("policy/index.html", policyPage());
write("removals/index.html", removalsPage());
write("privacy/index.html", privacyPage());
write("about/index.html", aboutPage());
write("compare/index.html", comparePage(items));
writeFileSync(join(OUT, "compare.js"), COMPARE_JS);
writeFileSync(join(OUT, "og.png"), ogPng());
writeFileSync(join(OUT, "favicon.svg"), LOGO_SVG.replace(' width="240" height="256"', ""));
writeFileSync(join(OUT, "favicon.ico"), icoOf(markPng(48), 48));
writeFileSync(join(OUT, "favicon-192.png"), markPng(192));
writeFileSync(join(OUT, "apple-touch-icon.png"), markPng(180));
const tagMap = collectTags(items);
write("tags/index.html", tagsIndexPage(tagMap));
for (const [t, l] of tagMap) write(`tags/${t}/index.html`, tagPage(t, l));
write("search/index.html", searchPage());
for (const l of listings) write(`${lpath(l)}index.html`, listingPage(l, items));
write("search-index.json", JSON.stringify(buildSearchIndex(kits, listings, tagMap)));
write("404.html", notFoundPage());
write("feed.xml", atomFeed(kits));
{ const seen = new Map(); for (const c of new Set(kits.flatMap((k) => k.collections))) { const s = slug(c); if (!s || (seen.has(s) && seen.get(s) !== c)) throw new Error(`collection "${c}" has an empty or duplicate page address "${s}" (collections are addressed by their ASCII letters and digits)`); seen.set(s, c); } }
for (const c of new Set(kits.flatMap((k) => k.collections))) write(`c/${slug(c)}/index.html`, collectionPage(c, kits));
for (const k of kits) write(`k/${k.name}/index.html`, kitPage(k));
// short install pages: one per kit and listing. The address must stay the same for good, so a clash is a build error, never a rename.
{
  const taken = new Map();
  const claim = (key, what) => { if (!/^[a-z0-9][a-z0-9-]*$/.test(key)) throw new Error(`install page address "${key}" (${what}) is not plain lowercase letters, digits and hyphens`); if (taken.has(key)) throw new Error(`install page address "${key}" is used by both ${taken.get(key)} and ${what}`); taken.set(key, what); };
  for (const k of kits) { claim(k.name, `the kit ${k.name}`); write(`i/${k.name}/index.html`, installPageOwn(k)); }
  for (const l of listings) { const key = LSLUG.get(l.url); claim(key, `the listing ${l.url}`); write(`i/${key}/index.html`, installPageListing(l, key)); }
}
{ mkdirSync(join(OUT, "og"), { recursive: true }); for (const [file, card] of SHARES) writeFileSync(join(OUT, file), ogCard(card, { blocks: BLOCKS, spark: SPARK })); }
write("logo.svg", LOGO_SVG);
write("versions.json", JSON.stringify(Object.fromEntries(kits.map((k) => [k.name, { version: k.version, kind: k.kind }])), null, 2) + "\n");
write("boot.js", THEME_BOOT);
write("site.js", SITE_JS);
// the frame the app puts its own pages in, so a signed-in page has the same header and footer as the rest of the site
write("app-shell.html", page({ title: "@@TITLE@@", depth: 0, abs: true, body: "<!--@@BODY@@-->", head: "<!--@@HEAD@@-->", description: "Praxikit account" }));
{
  const skip = new Set(["404.html", "app-shell.html", "search/index.html"]);
  const urls = pages.filter((p) => !skip.has(p) && !p.startsWith("i/")).map((p) => HOME_URL + p.replace(/index\.html$/, "")).sort();
  write("sitemap.xml", ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">', ...urls.map((u) => `<url><loc>${esc(u)}</loc></url>`), "</urlset>", ""].join("\n"));
  write(".well-known/security.txt", ["Contact: https://github.com/praxikit/praxikit/security/advisories/new", `Expires: ${new Date(Date.now() + 365 * 86400_000).toISOString().replace(/\.\d+Z$/, "Z")}`, "Preferred-Languages: en", `Policy: ${HOME_URL}policy/#report`, `Canonical: ${HOME_URL}.well-known/security.txt`, ""].join("\n"));
write("robots.txt", ["User-agent: *", "Allow: /", "Disallow: /admin", "Disallow: /auth/", "Disallow: /api/", "Disallow: /collection", "Disallow: /account/", "Disallow: /profile", "Disallow: /settings", "Disallow: /app-shell.html", `Sitemap: ${HOME_URL}sitemap.xml`, ""].join("\n"));
}
appendFileSync(join(OUT, "style.css"), ["", NAV_CSS, "", "/* cover colours, generated by the build (one class per colour in use) */", ...[...COVER_COLOURS].sort().map((c) => `.cv${c.slice(1)}{--c:${c}}`), ""].join(String.fromCharCode(10)));
console.log(`built ${kits.length} kit(s), ${listings.length} listing(s) (${picks.length} picks) -> ${OUT}`);
