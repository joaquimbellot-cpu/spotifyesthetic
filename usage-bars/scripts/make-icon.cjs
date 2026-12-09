// Draws the app icon and tray icon as PNGs (no extra packages needed).
// Run: npm run icon
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

function png(w, h, rgba) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// Shapes in a 0..1 box: [x, y, w, h, radius, [r,g,b]]
function draw(size, shapes) {
  const S = 4; // supersampling
  const out = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
      const px = (x + (sx + 0.5) / S) / size, py = (y + (sy + 0.5) / S) / size;
      let col = null;
      for (const [sx0, sy0, sw, sh, rad, c] of shapes) {
        const dx = Math.max(sx0 + rad - px, 0, px - (sx0 + sw - rad));
        const dy = Math.max(sy0 + rad - py, 0, py - (sy0 + sh - rad));
        if (px >= sx0 && px <= sx0 + sw && py >= sy0 && py <= sy0 + sh && dx * dx + dy * dy <= rad * rad) col = c;
      }
      if (col) { r += col[0]; g += col[1]; b += col[2]; a += 255; }
    }
    const n = S * S, i = (y * size + x) * 4, cov = a / 255;
    if (cov) { out[i] = r / cov; out[i + 1] = g / cov; out[i + 2] = b / cov; out[i + 3] = a / n; }
  }
  return png(size, size, out);
}

const bg = [29, 29, 27], track = [52, 52, 48], blue = [121, 167, 242], orange = [217, 119, 87], light = [236, 235, 230];
const bar = (y, fill, color, x0 = 0.2, w = 0.6, h = 0.09) => [
  [x0, y, w, h, h / 2, track],
  [x0, y, w * fill, h, h / 2, color],
];
const appIcon = [[0.04, 0.04, 0.92, 0.92, 0.2, bg], ...bar(0.29, 0.35, blue), ...bar(0.455, 0.6, blue), ...bar(0.62, 0.85, orange)];
// Tray: no background, bright bars so it reads on a dark top bar.
const trayBar = (y, fill) => [[0.08, y, 0.84, 0.16, 0.08, [120, 120, 112]], [0.08, y, 0.84 * fill, 0.16, 0.08, light]];
const trayIcon = [...trayBar(0.14, 0.4), ...trayBar(0.42, 0.65), ...trayBar(0.7, 0.9)];

const root = path.join(__dirname, '..');
fs.mkdirSync(path.join(root, 'build'), { recursive: true });
fs.writeFileSync(path.join(root, 'build/icon.png'), draw(512, appIcon));
fs.writeFileSync(path.join(root, 'app/icon.png'), draw(256, appIcon));
fs.writeFileSync(path.join(root, 'app/tray.png'), draw(22, trayIcon));
fs.writeFileSync(path.join(root, 'app/tray@2x.png'), draw(44, trayIcon));
console.log('Icons written.');
