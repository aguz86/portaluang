// Generate modern Telegram bot avatar PNG (512x512) for @portaluang_bot.
// Node stdlib only. Runs in prebuild; binary PNG is not committed to Git.
// Install via BotFather by the bot owner (see docs/telegram-bot-avatar.md).
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'public', 'assets');
mkdirSync(outDir, { recursive: true });

const S = 512, SS = 2, W = S * SS;
const px = new Uint8Array(W * W * 4);
const set = (x, y, r, g, b, a = 255) => {
  if (x < 0 || y < 0 || x >= W || y >= W) return;
  const i = (y * W + x) * 4;
  const t = a / 255;
  px[i] = r * t + px[i] * (1 - t); px[i+1] = g * t + px[i+1] * (1 - t);
  px[i+2] = b * t + px[i+2] * (1 - t); px[i+3] = 255;
};
// diagonal gradient deep teal -> emerald -> mint
for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
  const t = (x + y) / (2 * W);
  set(x, y, 4 + 10 * t, 47 + 120 * t, 46 + 90 * t);
}
const circle = (cx, cy, r, col) => {
  for (let y = Math.floor(cy-r); y < cy+r; y++) for (let x = Math.floor(cx-r); x < cx+r; x++)
    if ((x-cx)**2 + (y-cy)**2 <= r*r) set(x, y, ...col);
};
const rrect = (x0, y0, x1, y1, rad, col) => {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const dx = Math.max(x0+rad-x, 0, x-(x1-rad-1)), dy = Math.max(y0+rad-y, 0, y-(y1-rad-1));
    if (dx*dx + dy*dy <= rad*rad) set(x, y, ...col);
  }
};
const u = SS; // unit scale
circle(256*u, 256*u, 205*u, [255,255,255]);            // white disc
circle(256*u, 256*u, 188*u, [236,253,245]);            // mint inner
rrect(126*u, 196*u, 386*u, 356*u, 44*u, [6,78,59]);   // wallet body
rrect(126*u, 196*u, 386*u, 244*u, 44*u, [16,185,129]); // wallet flap
rrect(286*u, 256*u, 386*u, 316*u, 30*u, [4,47,46]);   // card slot
circle(336*u, 286*u, 17*u, [250,204,21]);              // gold clasp
circle(356*u, 150*u, 52*u, [250,204,21]);              // coin
circle(356*u, 150*u, 40*u, [253,224,71]);
// coin shine
circle(340*u, 134*u, 12*u, [254,249,195]);

// downsample SSx
const out = Buffer.alloc(S * S * 4);
for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
  let r=0,g=0,b=0;
  for (let dy=0;dy<SS;dy++) for (let dx=0;dx<SS;dx++) {
    const i=((y*SS+dy)*W+(x*SS+dx))*4; r+=px[i]; g+=px[i+1]; b+=px[i+2];
  }
  const o=(y*S+x)*4, n=SS*SS;
  out[o]=r/n; out[o+1]=g/n; out[o+2]=b/n; out[o+3]=255;
}
// PNG encode
const crcTable = Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;return c>>>0;});
const crc32 = (buf) => { let c=0xFFFFFFFF; for (const byte of buf) c=crcTable[(c^byte)&0xFF]^(c>>>8); return (c^0xFFFFFFFF)>>>0; };
const chunk = (type, data) => {
  const len=Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body=Buffer.concat([Buffer.from(type),data]);
  const crc=Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len,body,crc]);
};
const ihdr=Buffer.alloc(13);
ihdr.writeUInt32BE(S,0); ihdr.writeUInt32BE(S,4); ihdr[8]=8; ihdr[9]=6;
const raw=Buffer.alloc(S*(S*4+1));
for (let y=0;y<S;y++) out.copy(raw, y*(S*4+1)+1, y*S*4, (y+1)*S*4);
const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
writeFileSync(join(outDir,'telegram-bot-avatar.png'), png);
console.log('Generated telegram-bot-avatar.png 512x512');
