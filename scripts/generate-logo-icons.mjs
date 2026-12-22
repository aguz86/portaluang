// Generate Portal Uang logo/favicon PNGs (PWA 192/512, apple-touch 180,
// favicon 32). Node stdlib only. Runs in prebuild; binary PNGs are not
// committed to Git (same pattern as payment icons / bot avatar).
// Design: simple blue rounded square, white portal arch, one gold coin —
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
const BLUE_B = [29, 78, 216];   // #1D4ED8
const WHITE = [255, 255, 255];
const GOLD = [251, 191, 36];    // #FBBF24

function colorAt(x, y) {
  // gold coin
  const dc = Math.hypot(x - 256, y - 320);
  if (dc <= 42) return GOLD;
  // portal arch: two legs + semicircle top, stroke width 44
  const legL = x >= 176 - 22 && x <= 176 + 22 && y >= 256 && y <= 384 + 22;
  const legR = x >= 336 - 22 && x <= 336 + 22 && y >= 256 && y <= 384 + 22;
  const capL = Math.hypot(x - 176, y - 384) <= 22;
  const capR = Math.hypot(x - 336, y - 384) <= 22;
  const ring = y <= 256 && Math.abs(Math.hypot(x - 256, y - 256) - 80) <= 22;
  if (legL || legR || capL || capR || ring) return WHITE;
  // diagonal blue gradient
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

// favicon.ico asli (PNG-in-ICO 32+48): browser/crawler yang meminta
// /favicon.ico langsung mendapat file logo yang sama, bukan 404.
{
  const images = [32, 48].map((size) => ({ size, png: renderPng(size) }));
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(images.length, 4);
  let offset = 6 + images.length * 16;
  const entries = images.map(({ size, png }) => {
    const e = Buffer.alloc(16);
    e[0] = size; e[1] = size;
    e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6);
    e.writeUInt32LE(png.length, 8); e.writeUInt32LE(offset, 12);
    offset += png.length;
    return e;
  });
  writeFileSync(join(outDir, 'favicon.ico'), Buffer.concat([header, ...entries, ...images.map((i) => i.png)]));
  console.log('Generated favicon.ico 32x32+48x48');
}
