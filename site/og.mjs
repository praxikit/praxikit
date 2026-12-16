// Share images: one 1200 x 630 card per kit and listing, drawn here with no dependencies, in the same blocks as the logo.
// Text is a 5 x 7 block font (capitals, digits and a little punctuation): every letter is rounded squares, so it matches the mark and needs no font file.
import { deflateSync } from "node:zlib";

const FONT = {
  A: ".###.|#...#|#...#|#####|#...#|#...#|#...#", B: "####.|#...#|#...#|####.|#...#|#...#|####.", C: ".###.|#...#|#....|#....|#....|#...#|.###.",
  D: "####.|#...#|#...#|#...#|#...#|#...#|####.", E: "#####|#....|#....|####.|#....|#....|#####", F: "#####|#....|#....|####.|#....|#....|#....",
  G: ".###.|#...#|#....|#.###|#...#|#...#|.###.", H: "#...#|#...#|#...#|#####|#...#|#...#|#...#", I: ".###.|..#..|..#..|..#..|..#..|..#..|.###.",
  J: "..###|...#.|...#.|...#.|...#.|#..#.|.##..", K: "#...#|#..#.|#.#..|##...|#.#..|#..#.|#...#", L: "#....|#....|#....|#....|#....|#....|#####",
  M: "#...#|##.##|#.#.#|#.#.#|#...#|#...#|#...#", N: "#...#|##..#|#.#.#|#..##|#...#|#...#|#...#", O: ".###.|#...#|#...#|#...#|#...#|#...#|.###.",
  P: "####.|#...#|#...#|####.|#....|#....|#....", Q: ".###.|#...#|#...#|#...#|#.#.#|#..#.|.##.#", R: "####.|#...#|#...#|####.|#.#..|#..#.|#...#",
  S: ".####|#....|#....|.###.|....#|....#|####.", T: "#####|..#..|..#..|..#..|..#..|..#..|..#..", U: "#...#|#...#|#...#|#...#|#...#|#...#|.###.",
  V: "#...#|#...#|#...#|#...#|#...#|.#.#.|..#..", W: "#...#|#...#|#...#|#.#.#|#.#.#|##.##|#...#", X: "#...#|#...#|.#.#.|..#..|.#.#.|#...#|#...#",
  Y: "#...#|#...#|.#.#.|..#..|..#..|..#..|..#..", Z: "#####|....#|...#.|..#..|.#...|#....|#####",
  0: ".###.|#...#|#..##|#.#.#|##..#|#...#|.###.", 1: "..#..|.##..|..#..|..#..|..#..|..#..|.###.", 2: ".###.|#...#|....#|...#.|..#..|.#...|#####",
  3: "####.|....#|....#|.###.|....#|....#|####.", 4: "...#.|..##.|.#.#.|#..#.|#####|...#.|...#.", 5: "#####|#....|####.|....#|....#|#...#|.###.",
  6: ".###.|#....|#....|####.|#...#|#...#|.###.", 7: "#####|....#|...#.|..#..|.#...|.#...|.#...", 8: ".###.|#...#|#...#|.###.|#...#|#...#|.###.",
  9: ".###.|#...#|#...#|.####|....#|....#|.###.",
  "-": ".....|.....|.....|#####|.....|.....|.....", ".": ".....|.....|.....|.....|.....|.##..|.##..", ",": ".....|.....|.....|.....|.##..|..#..|.#...",
  ":": ".....|.##..|.##..|.....|.##..|.##..|.....", "/": "....#|....#|...#.|..#..|.#...|#....|#....", "+": ".....|..#..|..#..|#####|..#..|..#..|.....",
  "(": "...#.|..#..|.#...|.#...|.#...|..#..|...#.", ")": ".#...|..#..|...#.|...#.|...#.|..#..|.#...", "'": "..#..|..#..|.#...|.....|.....|.....|.....",
  "!": "..#..|..#..|..#..|..#..|..#..|.....|..#..", "?": ".###.|#...#|....#|...#.|..#..|.....|..#..", _: ".....|.....|.....|.....|.....|.....|#####",
  "&": ".##..|#..#.|.##..|#.#.#|#..#.|#..#.|.##.#", "#": ".#.#.|#####|.#.#.|.#.#.|.#.#.|#####|.#.#.", "@": ".###.|#...#|#.###|#.#.#|#.###|#....|.###.",
  " ": ".....|.....|.....|.....|.....|.....|.....",
};
const GLYPH = Object.fromEntries(Object.entries(FONT).map(([k, v]) => [k, v.split("|")]));

/** Capitals only, characters the font has; anything else becomes a space and runs of spaces collapse. */
export const plainCaps = (s) => String(s ?? "").replace(/[·•|—–]/g, " - ").toUpperCase().replace(/[^A-Z0-9\-.,:\/+()'!?_&#@ ]+/g, " ").replace(/\s+/g, " ").trim();

/** Wraps to lines of at most `cols` characters, at spaces (a word longer than a line is cut). At most `max` lines; the last ends in "..." when text was dropped. */
export function wrap(text, cols, max) {
  const words = plainCaps(text).split(" ").filter(Boolean), lines = [];
  let cur = "";
  for (let w of words) {
    while (w.length > cols) { if (cur) { lines.push(cur); cur = ""; } lines.push(w.slice(0, cols)); w = w.slice(cols); }
    if (!cur) cur = w; else if (cur.length + 1 + w.length <= cols) cur += " " + w; else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  if (max <= 0) return [];
  if (lines.length > max) { const keep = lines.slice(0, max); const last = keep[max - 1]; keep[max - 1] = (last.length > cols - 3 ? last.slice(0, cols - 3).trimEnd() : last) + "..."; return keep; }
  return lines;
}

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };

const W = 1200, H = 630;
/** The card. card: { kicker, title, blurb, foot }; mark: { blocks, spark } from the logo. Returns PNG bytes. */
export function ogCard({ kicker = "", title = "", blurb = "", foot = "" }, mark) {
  const px = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { // the same soft glow as the home card, offset to the mark's corner
    const g = Math.max(0, 1 - Math.hypot((x - 150) / 700, (y - 120) / 420)), o = (y * W + x) * 3;
    px[o] = Math.round(15 + 30 * g * g); px[o + 1] = Math.round(13 + 20 * g * g); px[o + 2] = Math.round(32 + 62 * g * g);
  }
  // one rounded square, anti-aliased, composited over a small box of pixels
  const square = (x0, y0, w, r, col) => {
    const xa = Math.max(0, Math.floor(x0) - 1), xb = Math.min(W - 1, Math.ceil(x0 + w) + 1), ya = Math.max(0, Math.floor(y0) - 1), yb = Math.min(H - 1, Math.ceil(y0 + w) + 1);
    const cx = x0 + w / 2, cy = y0 + w / 2, h = w / 2 - r;
    for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) {
      const dx = Math.max(Math.abs(x + 0.5 - cx) - h, 0), dy = Math.max(Math.abs(y + 0.5 - cy) - h, 0), a = Math.min(1, Math.max(0, r - Math.hypot(dx, dy) + 0.5));
      if (a <= 0) continue;
      const o = (y * W + x) * 3; px[o] += (col[0] - px[o]) * a; px[o + 1] += (col[1] - px[o + 1]) * a; px[o + 2] += (col[2] - px[o + 2]) * a;
    }
  };
  const text = (s, x, y, cell, col) => { // each lit dot is a rounded square of `cell` pixels with a one-pixel-wide gap per five
    let cx = x;
    for (const ch of s) {
      const g = GLYPH[ch] ?? GLYPH[" "];
      for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) if (g[r][c] === "#") square(cx + c * cell, y + r * cell, cell * 0.86, cell * 0.2, col);
      cx += 6 * cell;
    }
    return cx;
  };
  const LEFT = 72, PURPLE = [150, 128, 255], AMBER = [232, 140, 40], WHITE = [238, 236, 252], MUTED = [172, 168, 204];
  // the mark, small, top left
  const sc = 3.2;
  for (const [x, y] of mark.blocks) square(LEFT + x * sc, 56 + y * sc, 6 * sc, 1.4 * sc, [112, 86, 240]);
  square(LEFT + mark.spark[0] * sc, 56 + mark.spark[1] * sc, 6 * sc, 1.4 * sc, [224, 123, 26]);
  text("PRAXIKIT", LEFT + 22 * sc + 30, 56 + 15 * sc - 14, 4, MUTED);
  const inner = W - LEFT * 2;
  // kind, then the name as large as it will go on one or two lines, then the blurb
  let y = 214;
  const k = plainCaps(kicker);
  if (k) { text(k, LEFT, y, 5, AMBER); y += 7 * 5 + 28; }
  const name = plainCaps(title) || "KIT";
  // the largest size where the name fits on one or two lines without cutting a word, and leaves room under it for two lines of blurb
  let cell = 14, lines = [name];
  for (; cell >= 5; cell--) {
    const cols = Math.floor(inner / (6 * cell)), fit = wrap(name, cols, 2);
    const whole = name.split(" ").every((w) => w.length <= cols) && !fit[fit.length - 1].endsWith("...");
    if (whole && fit.length * (7 * cell + Math.round(cell * 1.4)) <= 160) { lines = fit; break; }
  }
  if (cell < 5) { cell = 5; lines = wrap(name, Math.floor(inner / (6 * cell)), 2); }
  for (const l of lines) { text(l, LEFT, y, cell, WHITE); y += 7 * cell + Math.round(cell * 1.4); }
  y += 14;
  const room = Math.max(0, Math.floor((H - 96 - y) / (7 * 4 + 14)));
  for (const l of wrap(blurb, Math.floor(inner / 24), Math.min(3, room))) { text(l, LEFT, y, 4, MUTED); y += 7 * 4 + 14; }
  const f = plainCaps(foot);
  text("PRAXIKIT.COM", LEFT, H - 70, 4, PURPLE);
  if (f) text(f, W - LEFT - f.length * 6 * 3, H - 66, 3, MUTED);
  const rows = []; // PNG scanlines
  for (let y2 = 0; y2 < H; y2++) { const row = Buffer.alloc(1 + W * 3); for (let i = 0; i < W * 3; i++) row[1 + i] = Math.max(0, Math.min(255, Math.round(px[y2 * W * 3 + i]))); rows.push(row); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.concat(rows), { level: 6 })), chunk("IEND", Buffer.alloc(0))]);
}
