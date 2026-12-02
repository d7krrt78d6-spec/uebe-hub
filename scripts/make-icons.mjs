// Generates the app icons (staff lines + three valve buttons) without external tools.
import { deflateSync, crc32 } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";

const OUT = new URL("../public/icons/", import.meta.url);
mkdirSync(OUT, { recursive: true });

const BG = [0x1f, 0x3a, 0x5f];
const FG = [0xf6, 0xf5, 0xf2];
const ACCENT = [0xe0, 0xa8, 0x3c];

// Shapes in a 100x100 design space. `pad` shrinks the artwork for maskable icons.
function sample(x, y, pad, rounded) {
  // background (rounded square, or full-bleed for maskable)
  if (rounded) {
    const r = 22, cx = Math.min(Math.max(x, r), 100 - r), cy = Math.min(Math.max(y, r), 100 - r);
    if ((x - cx) ** 2 + (y - cy) ** 2 > r * r) return null;
  }
  const s = 1 - pad * 2;
  const u = (x - pad * 100) / s, v = (y - pad * 100) / s; // artwork space
  // five staff lines
  for (let i = 0; i < 5; i++) {
    const ly = 56 + i * 7;
    if (Math.abs(v - ly) < 1.1 && u > 12 && u < 88) return FG;
  }
  // three valves: stem + button
  for (let i = 0; i < 3; i++) {
    const vx = 30 + i * 20;
    if (Math.abs(u - vx) < 2 && v > 26 && v < 56) return FG;
    if ((u - vx) ** 2 + (v - 24) ** 2 < 7 ** 2) return ACCENT;
  }
  return BG;
}

function render(size, { pad = 0, rounded = true } = {}) {
  const SS = 3, px = Buffer.alloc(size * size * 4);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      const c = sample(((i + (sx + .5) / SS) / size) * 100, ((j + (sy + .5) / SS) / size) * 100, pad, rounded);
      if (c) { r += c[0]; g += c[1]; b += c[2]; a++; }
    }
    const o = (j * size + i) * 4, n = SS * SS;
    px[o] = a ? r / a : 0; px[o + 1] = a ? g / a : 0; px[o + 2] = a ? b / a : 0; px[o + 3] = (a / n) * 255;
  }
  return png(size, px);
}

function png(size, rgba) {
  const chunk = (type, data) => {
    const t = Buffer.from(type), len = Buffer.alloc(4), crc = Buffer.alloc(4);
    len.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(Buffer.concat([t, data])) >>> 0);
    return Buffer.concat([len, t, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) { raw[y * (size * 4 + 1)] = 0; rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4); }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

const write = (name, buf) => writeFileSync(new URL(name, OUT), buf);
write("pwa-192.png", render(192));
write("pwa-512.png", render(512));
write("pwa-maskable-512.png", render(512, { pad: 0.12, rounded: false }));
// iOS applies its own rounding, so use a full-bleed square.
write("apple-touch-icon.png", render(180, { pad: 0.04, rounded: false }));

write("favicon.svg", `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<rect width="100" height="100" rx="22" fill="#1f3a5f"/>
<g stroke="#f6f5f2" stroke-width="2.2">${[0, 1, 2, 3, 4].map((i) => `<line x1="12" x2="88" y1="${56 + i * 7}" y2="${56 + i * 7}"/>`).join("")}</g>
<g fill="#f6f5f2">${[0, 1, 2].map((i) => `<rect x="${28 + i * 20}" y="26" width="4" height="30"/>`).join("")}</g>
<g fill="#e0a83c">${[0, 1, 2].map((i) => `<circle cx="${30 + i * 20}" cy="24" r="7"/>`).join("")}</g>
</svg>`);
console.log("icons written");
