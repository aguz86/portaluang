// Generate Portal Uang logo/favicon PNGs (PWA 192/512, apple-touch 180,
// favicon 32). Node stdlib only. Runs in prebuild; binary PNGs are not
// committed to Git (same pattern as payment icons / bot avatar).
// Design: elegant deep-navy shield (no generic blue app box), fine gold
// inner keyline, refined white P + gold U monogram — identical family to
// public/icon.svg and src/components/BrandLogo.tsx.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'public');
mkdirSync(outDir, { recursive: true });

// Design space 512x512 (matches icon.svg). PNGs are full-bleed squares;
// the OS/browser applies its own corner mask.
const NAVY_A = [22, 58, 125];  // #163A7D shield gradient start
const NAVY_B = [7, 23, 61];    // #07173D shield gradient end
const BG = [6, 15, 38, 255];   // deep navy full-bleed for PWA/apple icons
const WHITE = [255, 255, 255, 255];
const GOLD = [227, 179, 65, 255]; // #E3B341 letter U / keyline
const CLEAR = [0, 0, 0, 0];

// Shield outlines sampled from the same paths as public/icon.svg.
function sampleShield(segments) {
  const pts = [];
  for (const seg of segments) {
    if (seg.length === 1) { pts.push(seg[0]); continue; }
    const [p0, p1, p2, p3] = seg;
    for (let i = pts.length ? 1 : 0; i <= 40; i++) {
      const t = i / 40, u = 1 - t;
      pts.push([
        u*u*u*p0[0] + 3*u*u*t*p1[0] + 3*u*t*t*p2[0] + t*t*t*p3[0],
        u*u*u*p0[1] + 3*u*u*t*p1[1] + 3*u*t*t*p2[1] + t*t*t*p3[1],
      ]);
    }
  }
  return pts;
}
const SHIELD = sampleShield([
  [[256,34],[306,60],[362,76],[418,86]],
  [[418,86]],
  [[418,86],[418,86],[418,240],[418,240]],
  [[418,240],[418,350],[350,428],[256,478]],
  [[256,478],[162,428],[94,350],[94,240]],
  [[94,240],[94,240],[94,86],[94,86]],
  [[94,86],[150,76],[206,60],[256,34]],
]);
const INNER = sampleShield([
  [[256,62],[298,84],[344,98],[390,107]],
  [[390,107],[390,107],[390,238],[390,238]],
  [[390,238],[390,332],[334,398],[256,442]],
  [[256,442],[178,398],[122,332],[122,238]],
  [[122,238],[122,238],[122,107],[122,107]],
  [[122,107],[168,98],[214,84],[256,62]],
]);

const SHIELD_ROWS = new Map();
function insideShield(x, y) {
  if (y < 34 || y > 478 || x < 94 || x > 418) return false;
  const row = Math.round(y);
  let range = SHIELD_ROWS.get(row);
  if (!range) {
    const xs = [];
    for (let i = 0, j = SHIELD.length - 1; i < SHIELD.length; j = i++) {
      const [xi, yi] = SHIELD[i], [xj, yj] = SHIELD[j];
      if ((yi > row) !== (yj > row)) xs.push(((xj - xi) * (row - yi)) / (yj - yi) + xi);
    }
    range = xs.length ? [Math.min(...xs), Math.max(...xs)] : [Infinity, -Infinity];
    SHIELD_ROWS.set(row, range);
  }
  return x >= range[0] && x <= range[1];
}

function distSegment(x, y, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (!len2) return Math.hypot(x - x1, y - y1);
  const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / len2));
  return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
}
const INNER_ROWS = new Map();
function nearInnerKeyline(x, y) {
  if (y < 60 || y > 444 || x < 120 || x > 392) return false;
  const row = Math.round(y);
  let range = INNER_ROWS.get(row);
  if (!range) {
    const xs = [];
    for (let i = 0, j = INNER.length - 1; i < INNER.length; j = i++) {
      const [xi, yi] = INNER[i], [xj, yj] = INNER[j];
      if ((yi > row) !== (yj > row)) xs.push(((xj - xi) * (row - yi)) / (yj - yi) + xi);
    }
    range = xs.length ? [Math.min(...xs), Math.max(...xs)] : [Infinity, -Infinity];
    INNER_ROWS.set(row, range);
  }
  return Math.abs(x - range[0]) <= 1.7 || Math.abs(x - range[1]) <= 1.7;
}

function colorAt(x, y, opaqueBg) {
  const half = 29 / 2; // refined letter stroke, same as icon.svg
  // Alphabet U (gold): two stems + bottom semicircle
  const uStemL = distSegment(x, y, 288, 150, 288, 316);
  const uStemR = distSegment(x, y, 344, 150, 344, 316);
  const uArc = y >= 316 ? Math.abs(Math.hypot(x - 316, y - 316) - 28) : Infinity;
  if (Math.min(uStemL, uStemR, uArc) <= half) return GOLD;
  // Alphabet P (white): stem + top/mid bars + right bowl semicircle
  const pStem = distSegment(x, y, 172, 150, 172, 342);
  const pTop = distSegment(x, y, 172, 150, 210, 150);
  const pMid = distSegment(x, y, 172, 238, 210, 238);
  const pBowl = x >= 210 ? Math.abs(Math.hypot(x - 210, y - 194) - 44) : Infinity;
  if (Math.min(pStem, pTop, pMid, pBowl) <= half) return WHITE;
  if (insideShield(x, y)) {
    // Fine gold inner keyline
    if (nearInnerKeyline(x, y)) return GOLD;
    // Deep-navy diagonal gradient with a soft top-left sheen
    const t = (x + y) / 1024;
    const sheen = Math.max(0, 1 - Math.hypot(x - 150, y - 70) / 380) * 22;
    return [
      Math.min(255, NAVY_A[0] + (NAVY_B[0] - NAVY_A[0]) * t + sheen),
      Math.min(255, NAVY_A[1] + (NAVY_B[1] - NAVY_A[1]) * t + sheen),
      Math.min(255, NAVY_A[2] + (NAVY_B[2] - NAVY_A[2]) * t + sheen),
      255,
    ];
  }
  return opaqueBg ? BG : CLEAR;
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xFFFFFFFF;
  for (const byte of buf) c = crcTable[(c ^ byte) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};

function renderPng(size, opaqueBg = true) {
  const SS = size <= 64 ? 8 : 4; // supersample for smooth edges
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let dy = 0; dy < SS; dy++) for (let dx = 0; dx < SS; dx++) {
        const px = ((x + (dx + 0.5) / SS) / size) * 512;
        const py = ((y + (dy + 0.5) / SS) / size) * 512;
        const c = colorAt(px, py, opaqueBg);
        const alpha = c[3] / 255;
        r += c[0] * alpha; g += c[1] * alpha; b += c[2] * alpha; a += c[3];
      }
      const o = y * (size * 4 + 1) + 1 + x * 4, n = SS * SS;
      const avgA = a / n;
      raw[o] = avgA ? (r / n) * 255 / avgA : 0;
      raw[o + 1] = avgA ? (g / n) * 255 / avgA : 0;
      raw[o + 2] = avgA ? (b / n) * 255 / avgA : 0;
      raw[o + 3] = avgA;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

for (const [file, size, opaqueBg = true] of [
  ['icon-512.png', 512],
  ['icon-192.png', 192],
  ['apple-touch-icon.png', 180],
  ['favicon-32.png', 32, false],
]) {
  writeFileSync(join(outDir, file), renderPng(size, opaqueBg));
  console.log(`Generated ${file} ${size}x${size}`);
}
