import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const size = 1024;

function inside(x, y) {
  const m = 64;
  const r = 220;
  const x0 = m;
  const y0 = m;
  const x1 = size - m;
  const y1 = size - m;
  if (x < x0 || y < y0 || x >= x1 || y >= y1) return false;
  const cx = x < x0 + r ? x0 + r : x >= x1 - r ? x1 - r : x;
  const cy = y < y0 + r ? y0 + r : y >= y1 - r ? y1 - r : y;
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= r * r;
}

function pixel(x, y) {
  if (!inside(x, y)) return [0, 0, 0, 0];
  const bars = [
    [250, 620, 390, 860],
    [430, 460, 570, 860],
    [610, 300, 750, 860],
  ];
  for (const [l, t, r, b] of bars) {
    if (x >= l && x < r && y >= t && y < b) return [255, 255, 255, 255];
  }
  return [139, 122, 255, 255];
}

function png(w, h, sample) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = y * (w * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = sample(x, y);
      const i = row + 1 + x * 4;
      raw[i] = r;
      raw[i + 1] = g;
      raw[i + 2] = b;
      raw[i + 3] = a;
    }
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(zlib.crc32(body) >>> 0, 8 + data.length);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const master = path.join(dir, "icon-1024.png");
fs.writeFileSync(master, png(size, size, pixel));
const iconset = path.join(dir, "icon.iconset");
fs.rmSync(iconset, { recursive: true, force: true });
fs.mkdirSync(iconset);
const sizes = [16, 32, 128, 256, 512];
for (const s of sizes) {
  execFileSync("sips", ["-z", String(s), String(s), master, "--out", path.join(iconset, `icon_${s}x${s}.png`)], { stdio: "ignore" });
  execFileSync("sips", ["-z", String(s * 2), String(s * 2), master, "--out", path.join(iconset, `icon_${s}x${s}@2x.png`)], { stdio: "ignore" });
}
execFileSync("iconutil", ["-c", "icns", iconset, "-o", path.join(dir, "icon.icns")], { stdio: "inherit" });
