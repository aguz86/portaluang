// Generate local PNG payment badges into public/assets/payment/.
// Node.js standard library only (fs, path, url, zlib): no new dependencies.
// Runs automatically via the npm "prebuild" script so the badges always exist
// in the deployed build even though binary PNGs are not committed to Git.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'public', 'assets', 'payment');

// [file name, label, background RGB]
const BADGES = [
  ['alfamart', 'ALFAMART', [211, 32, 39]],
  ['atome', 'ATOME', [0, 0, 0]],
  ['bca', 'BCA', [0, 82, 155]],
  ['bni', 'BNI', [0, 107, 106]],
  ['bri', 'BRI', [0, 94, 184]],
  ['bsi', 'BSI', [0, 169, 157]],
  ['card', 'KARTU', [51, 65, 85]],
  ['cimb', 'CIMB', [192, 0, 0]],
  ['dana', 'DANA', [16, 142, 233]],
  ['danamon', 'DANAMON', [0, 90, 60]],
  ['ewallet', 'E-WALLET', [124, 58, 237]],
  ['gopay', 'GOPAY', [0, 170, 210]],
  ['indodana', 'INDODANA', [0, 150, 136]],
  ['indomaret', 'INDOMARET', [0, 103, 172]],
  ['jenius', 'JENIUS', [0, 160, 220]],
  ['kredivo', 'KREDIVO', [0, 169, 224]],
  ['linkaja', 'LINKAJA', [237, 28, 36]],
  ['mandiri', 'MANDIRI', [0, 55, 130]],
  ['maybank', 'MAYBANK', [255, 199, 44]],
  ['ovo', 'OVO', [79, 38, 131]],
  ['permata', 'PERMATA', [0, 120, 90]],
  ['qris', 'QRIS', [227, 27, 78]],
  ['retail', 'RETAIL', [234, 88, 12]],
  ['shopeepay', 'SHOPEEPAY', [238, 77, 45]],
  ['va', 'VA', [71, 85, 105]],
  ['bnc', 'BNC', [0, 150, 136]],
  ['artha', 'ARTHA', [120, 53, 15]],
  ['sampoerna', 'SAMPOERNA', [153, 27, 27]],
  ['atmb', 'ATM BERSAMA', [30, 64, 175]],
];

// Stroke (vector) font: each glyph is polylines on a 4x6 grid, drawn with
// round caps at supersampled resolution so labels stay smooth, not pixelated.
const FONT = {
  A: [[[0,6],[2,0],[4,6]], [[0.75,4],[3.25,4]]],
  B: [[[0,0],[0,6]], [[0,0],[2.5,0],[3.7,1.4],[2.5,3],[0,3]], [[2.5,3],[3.9,4.4],[2.5,6],[0,6]]],
  C: [[[3.8,1.3],[2.8,0.2],[1.2,0.2],[0.2,1.5],[0.2,4.5],[1.2,5.8],[2.8,5.8],[3.8,4.7]]],
  D: [[[0,0],[0,6]], [[0,0],[2.1,0],[3.8,1.8],[3.8,4.2],[2.1,6],[0,6]]],
  E: [[[4,0],[0,0],[0,6],[4,6]], [[0,3],[3,3]]],
  F: [[[4,0],[0,0],[0,6]], [[0,3],[3,3]]],
  G: [[[3.8,1.3],[2.8,0.2],[1.2,0.2],[0.2,1.5],[0.2,4.5],[1.2,5.8],[2.8,5.8],[3.9,4.9],[3.9,3.6],[2.3,3.6]]],
  H: [[[0,0],[0,6]], [[4,0],[4,6]], [[0,3],[4,3]]],
  I: [[[2,0],[2,6]], [[0.7,0],[3.3,0]], [[0.7,6],[3.3,6]]],
  J: [[[4,0],[4,4.6],[3,6],[1.1,6],[0.1,5]]],
  K: [[[0,0],[0,6]], [[4,0],[0.4,3.3]], [[1.3,2.6],[4,6]]],
  L: [[[0,0],[0,6],[4,6]]],
  M: [[[0,6],[0,0],[2,2.7],[4,0],[4,6]]],
  N: [[[0,6],[0,0],[4,6],[4,0]]],
  O: [[[1.2,0.1],[2.8,0.1],[3.9,1.4],[3.9,4.6],[2.8,5.9],[1.2,5.9],[0.1,4.6],[0.1,1.4],[1.2,0.1]]],
  P: [[[0,6],[0,0],[2.7,0],[4,1.5],[2.7,3],[0,3]]],
  Q: [[[1.2,0.1],[2.8,0.1],[3.9,1.4],[3.9,4.6],[2.8,5.9],[1.2,5.9],[0.1,4.6],[0.1,1.4],[1.2,0.1]], [[2.5,4.1],[4.2,6.2]]],
  R: [[[0,6],[0,0],[2.7,0],[4,1.5],[2.7,3],[0,3]], [[2.1,3],[4,6]]],
  S: [[[3.8,1.3],[2.8,0.1],[1.2,0.1],[0.2,1.2],[0.7,2.6],[3.3,3.4],[3.8,4.8],[2.8,5.9],[1.2,5.9],[0.2,4.7]]],
  T: [[[0,0],[4,0]], [[2,0],[2,6]]],
  U: [[[0,0],[0,4.6],[1.1,6],[2.9,6],[4,4.6],[4,0]]],
  V: [[[0,0],[2,6],[4,0]]],
  W: [[[0,0],[0.9,6],[2,2.9],[3.1,6],[4,0]]],
  X: [[[0,0],[4,6]], [[4,0],[0,6]]],
  Y: [[[0,0],[2,2.9],[4,0]], [[2,2.9],[2,6]]],
  Z: [[[0,0],[4,0],[0,6],[4,6]]],
  '-': [[[0.4,3],[3.6,3]]],
  ' ': [],
};

const W = 240;
const H = 96;
const SS = 4; // supersampling for smooth edges
const RADIUS = 26;

function renderBadge(label, [r, g, b]) {
  const sw = W * SS;
  const sh = H * SS;
  const hi = new Uint8ClampedArray(sw * sh * 4);
  const rad = RADIUS * SS;
  // Rounded-rectangle background, transparent outside.
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const cx = Math.min(Math.max(x, rad), sw - 1 - rad);
      const cy = Math.min(Math.max(y, rad), sh - 1 - rad);
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy > rad * rad) continue;
      const i = (y * sw + x) * 4;
      // Modern fintech gradient: lighter top-left, deeper bottom-right,
      // with a soft top highlight so badges read clean at small sizes.
      const mix = (x / sw) * 0.45 + (y / sh) * 0.55;
      const lift = 1.22 - mix * 0.42;
      const shine = y < sh * 0.42 ? (1 - y / (sh * 0.42)) * 26 : 0;
      hi[i] = Math.min(255, r * lift + shine);
      hi[i + 1] = Math.min(255, g * lift + shine);
      hi[i + 2] = Math.min(255, b * lift + shine);
      hi[i + 3] = 255;
    }
  }
  // Bold white label, scaled to fit. Maybank yellow needs dark text.
  const dark = r > 200 && g > 170 && b < 120;
  const ink = dark ? [17, 24, 39] : [255, 255, 255];
  const advance = 5.3;
  const units = label.length * advance - (advance - 4);
  const scale = Math.min((42 * SS) / 6, (204 * SS) / units);
  const textW = units * scale;
  const textH = 6 * scale;
  const x0 = (sw - textW) / 2;
  const y0 = (sh - textH) / 2;
  const half = 0.52 * scale; // stroke half-width (bold)
  const segments = [];
  for (let ci = 0; ci < label.length; ci++) {
    for (const line of FONT[label[ci]] || []) {
      for (let pi = 0; pi + 1 < line.length; pi++) {
        segments.push([
          x0 + (ci * advance + line[pi][0]) * scale,
          y0 + line[pi][1] * scale,
          x0 + (ci * advance + line[pi + 1][0]) * scale,
          y0 + line[pi + 1][1] * scale,
        ]);
      }
    }
  }
  const bx0 = Math.max(0, Math.floor(x0 - half - 1));
  const bx1 = Math.min(sw - 1, Math.ceil(x0 + textW + half + 1));
  const by0 = Math.max(0, Math.floor(y0 - half - 1));
  const by1 = Math.min(sh - 1, Math.ceil(y0 + textH + half + 1));
  for (let y = by0; y <= by1; y++) {
    for (let x = bx0; x <= bx1; x++) {
      let hit = false;
      for (const [ax, ay, bx, by] of segments) {
        if (x < Math.min(ax, bx) - half || x > Math.max(ax, bx) + half ||
            y < Math.min(ay, by) - half || y > Math.max(ay, by) + half) continue;
        const dx = bx - ax;
        const dy = by - ay;
        const len2 = dx * dx + dy * dy || 1;
        let t = ((x - ax) * dx + (y - ay) * dy) / len2;
        t = Math.min(1, Math.max(0, t));
        const ex = ax + t * dx - x;
        const ey = ay + t * dy - y;
        if (ex * ex + ey * ey <= half * half) { hit = true; break; }
      }
      if (!hit) continue;
      const i = (y * sw + x) * 4;
      hi[i] = ink[0];
      hi[i + 1] = ink[1];
      hi[i + 2] = ink[2];
      hi[i + 3] = 255;
    }
  }
  // Downsample with alpha-weighted averaging.
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let sr = 0, sg = 0, sb = 0, sa = 0;
      for (let dy = 0; dy < SS; dy++) {
        for (let dx = 0; dx < SS; dx++) {
          const i = ((y * SS + dy) * sw + x * SS + dx) * 4;
          const a = hi[i + 3] / 255;
          sr += hi[i] * a;
          sg += hi[i + 1] * a;
          sb += hi[i + 2] * a;
          sa += a;
        }
      }
      const o = (y * W + x) * 4;
      if (sa > 0) {
        out[o] = sr / sa;
        out[o + 1] = sg / sa;
        out[o + 2] = sb / sa;
        out[o + 3] = (sa / (SS * SS)) * 255;
      }
    }
  }
  return out;
}

// Minimal PNG encoder (RGBA, filter 0 per scanline).
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePng(rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  const raw = Buffer.alloc(H * (1 + W * 4));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 4)] = 0; // filter: none
    Buffer.from(rgba.buffer, y * W * 4, W * 4).copy(raw, y * (1 + W * 4) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync(outDir, { recursive: true });
for (const [name, label, color] of BADGES) {
  writeFileSync(join(outDir, `${name}.png`), encodePng(renderBadge(label, color)));
}
console.log(`Generated ${BADGES.length} payment badge PNGs in public/assets/payment/`);
