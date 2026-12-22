// Generate Portal Uang logo/favicon PNGs (PWA 192/512, apple-touch 180,
// favicon 32). Node stdlib only. Runs in prebuild; binary PNGs are not
// committed to Git (same pattern as payment icons / bot avatar).
// Design: blue rounded square, white modern shield, alphabet P (navy) + U (gold) —
// identical family to public/icon.svg and src/components/BrandLogo.tsx.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'public');
mkdirSync(outDir, { recursive: true });

// Design space 512x512 (matches icon.svg). PNGs are full-bleed squares;
// the OS/browser applies its own corner mask.
const BLUE_A = [37, 99, 235];   // #2563EB
const BLUE_B = [30, 58, 138];   // #1E3A8A
const WHITE = [255, 255, 255];
const NAVY = [18, 59, 143];     // #123B8F (letter P)
const GOLD = [217, 119, 6];     // #D97706 (letter U)

// Shield outline sampled from the same path as public/icon.svg:
// M256 44 L408 100 V252 C408 350 346 420 256 468
// C166 420 104 350 104 252 V100 Z
const SHIELD = (() => {
  const pts = [[256, 44], [408, 100], [408, 252]];
  const cubic = (p0, p1, p2, p3) => {
    for (let i = 1; i <= 32; i++) {
      const t = i / 32, u = 1 - t;
      pts.push([
        u*u*u*p0[0] + 3*u*u*t*p1[0] + 3*u*t*t*p2[0] + t*t*t*p3[0],
        u*u*u*p0[1] + 3*u*u*t*p1[1] + 3*u*t*t*p2[1] + t*t*t*p3[1],
      ]);
    }
  };
  cubic([408, 252], [408, 350], [346, 420], [256, 468]);
  cubic([256, 468], [166, 420], [104, 350], [104, 252]);
  pts.push([104, 100]);
  return pts;
})();

// Scanline cache: shield x-range per integer y (fast prebuild on small RAM).
const SHIELD_ROWS = new Map();
function insideShield(x, y) {
  if (y < 44 || y > 468 || x < 104 || x > 408) return false;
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
  const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
}

function colorAt(x, y) {
  const half = 37 / 2; // letter stroke width, same as icon.svg
  // Alphabet U (gold): two stems + bottom semicircle
  const uStemL = distSegment(x, y, 288, 168, 288, 290);
  const uStemR = distSegment(x, y, 362, 168, 362, 290);
  const uArc = y >= 290 ? Math.abs(Math.hypot(x - 325, y - 290) - 37) : Infinity;
  if (Math.min(uStemL, uStemR, uArc) <= half) return GOLD;
  // Alphabet P (navy): stem + top/mid bars + right bowl semicircle
  const pStem = distSegment(x, y, 168, 168, 168, 344);
  const pTop = distSegment(x, y, 168, 168, 210, 168);
  const pMid = distSegment(x, y, 168, 268, 210, 268);
  const pBowl = x >= 210 ? Math.abs(Math.hypot(x - 210, y - 218) - 50) : Infinity;
  if (Math.min(pStem, pTop, pMid, pBowl) <= half) return NAVY;
  // White shield
  if (insideShield(x, y)) return WHITE;
  // Diagonal blue gradient
  const t = (x + y) / 1024;
  return BLUE_A.map((c, i) => c + (BLUE_B[i] - c) * t);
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

function renderPng(size) {
  const SS = size <= 64 ? 8 : 4; // supersample for smooth edges
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0;
      for (let dy = 0; dy < SS; dy++) for (let dx = 0; dx < SS; dx++) {
        const px = ((x + (dx + 0.5) / SS) / size) * 512;
        const py = ((y + (dy + 0.5) / SS) / size) * 512;
        const c = colorAt(px, py);
        r += c[0]; g += c[1]; b += c[2];
      }
      const o = y * (size * 4 + 1) + 1 + x * 4, n = SS * SS;
      raw[o] = r / n; raw[o + 1] = g / n; raw[o + 2] = b / n; raw[o + 3] = 255;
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

for (const [file, size] of [
  ['icon-512.png', 512],
  ['icon-192.png', 192],
  ['apple-touch-icon.png', 180],
  ['favicon-32.png', 32],
]) {
  writeFileSync(join(outDir, file), renderPng(size));
  console.log(`Generated ${file} ${size}x${size}`);
}
