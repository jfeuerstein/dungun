// App icons, drawn procedurally and encoded as PNG by hand (zlib is in Node), so the repo holds no
// binary icon files. Run before `vite build`: writes public/icon-192.png, icon-512.png,
// icon-maskable-512.png, apple-touch-icon.png and the iOS launch screens (splash-*.png). Deterministic: same bytes on every run.
//
// The mark: the delver's bone-white mask on the dungeon dark, two teal eye slits, a gold brow band,
// and a hard ink outline, like the game's ink lines.
//   node scripts/make-icons.mjs [outDir]
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const PALETTE = {
  ink: [0x16, 0x14, 0x1c],
  bone: [0xef, 0xe6, 0xd2],
  teal: [0x7f, 0xc8, 0xb0],
  gold: [0xe3, 0xb5, 0x4a],
  plum: [0x5a, 0x54, 0x68],
};

/** The icons the manifest and index.html declare. */
export const ICONS = [
  { file: 'icon-192.png', size: 192, kind: 'any' },
  { file: 'icon-512.png', size: 512, kind: 'any' },
  { file: 'icon-maskable-512.png', size: 512, kind: 'maskable' },
  { file: 'apple-touch-icon.png', size: 180, kind: 'apple' },
];

/** Fraction of the icon (from the centre, as a radius over half the size) the maskable mark keeps inside. */
export const MASKABLE_SAFE_RADIUS = 0.8;

// ---------------------------------------------------------------------------------------------
// The mark, in unit coordinates: x right, y down. Signed distances: negative inside.

/** The mask: a wide oval whose lower half narrows to a chin. */
function maskDist(x, y) {
  const sy = y > 0 ? y / (1 + 0.35 * y) : y;
  const nx = x / (0.62 - Math.max(0, y) * 0.22);
  const ny = sy / 0.72;
  return (Math.sqrt(nx * nx + ny * ny) - 1) * 0.6;
}

function slitDist(x, y, cx) {
  // A slanted lozenge: wide in x, thin in y, tipped inward.
  const t = cx < 0 ? 0.28 : -0.28;
  const px = x - cx;
  const py = y + 0.02 - px * t;
  return Math.max(Math.abs(px) / 0.12, Math.abs(py) / 0.05) - 1;
}

/** Colour of the mark at (x, y), or null for background. */
function sample(x, y, _reg) {
  const m = maskDist(x, y);
  if (m > 0.035) return null;
  if (m > 0) return PALETTE.ink; // the outline
  if (slitDist(x, y, -0.25) < 0 || slitDist(x, y, 0.25) < 0) return PALETTE.teal;
  if (slitDist(x, y, -0.25) < 0.28 || slitDist(x, y, 0.25) < 0.28) return PALETTE.ink;
  // The brow band, inked top and bottom.
  if (y > -0.36 && y < -0.2) return y < -0.34 || y > -0.22 ? PALETTE.ink : PALETTE.gold;
  // A crack down from the brow, the delve's scar.
  const crack = Math.abs(x - 0.08 - (y + 0.2) * 0.25 + Math.sin(y * 18) * 0.02);
  if (y > -0.2 && y < 0.18 && crack < 0.014) return PALETTE.ink;
  // The shadow side of the mask: the right third is a shade of plum-tinted bone.
  if (x > 0.3) return [0xc9, 0xbf, 0xb5];
  return PALETTE.bone;
}

/**
 * Radius of a circle around the origin that holds every inked point of the mark (measured on a
 * fine grid, plus the off-register shift and a margin), so each icon can size the mark to fit.
 */
const MEASURED = (() => {
  const N = 600;
  const inked = [];
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (let j = 0; j <= N; j++) {
    for (let i = 0; i <= N; i++) {
      const x = -1.2 + (2.4 * i) / N;
      const y = -1.2 + (2.4 * j) / N;
      if (sample(x, y, 0) === null) continue;
      inked.push(x, y);
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  }
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  let r = 0;
  for (let k = 0; k < inked.length; k += 2) r = Math.max(r, Math.hypot(inked[k] - cx, inked[k + 1] - cy));
  return { cx, cy, r: r + 0.03 };
})();
/** Centre of the mark's bounding box, in unit coordinates: icons put it at their centre. */
export const MARK_CENTRE = [MEASURED.cx, MEASURED.cy];
export const MARK_RADIUS = MEASURED.r;

/**
 * Render an icon into an RGBA buffer. kind: 'any' (rounded square plate, transparent corners),
 * 'maskable' (full bleed, mark inside the safe zone), 'apple' (full bleed square, iOS rounds it).
 */
export function renderIcon(size, kind) {
  const out = new Uint8Array(size * size * 4);
  // Scale from unit mark coordinates to pixels: the mark's radius maps to this share of half the size.
  const fill = kind === 'maskable' ? (MASKABLE_SAFE_RADIUS - 0.04) : 0.98;
  const scale = (fill / MARK_RADIUS) * (size / 2);
  // One printer's pixel off-register: about a hundredth of the icon.
  const reg = Math.max(1, Math.round(size / 100)) / scale;
  const corner = kind === 'any' ? size * 0.2 : 0;
  const SS = 4;
  const half = size / 2;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const fx = px + (sx + 0.5) / SS;
          const fy = py + (sy + 0.5) / SS;
          if (corner > 0 && !insideRoundedSquare(fx, fy, size, corner)) continue;
          const col = sample((fx - half) / scale + MEASURED.cx, (fy - half) / scale + MEASURED.cy, reg) ?? PALETTE.ink;
          r += col[0];
          g += col[1];
          b += col[2];
          a += 1;
        }
      }
      const o = (py * size + px) * 4;
      if (a > 0) {
        out[o] = Math.round(r / a);
        out[o + 1] = Math.round(g / a);
        out[o + 2] = Math.round(b / a);
      }
      out[o + 3] = Math.round((a / (SS * SS)) * 255);
    }
  }
  return out;
}

function insideRoundedSquare(x, y, size, r) {
  const cx = Math.max(r, Math.min(size - r, x));
  const cy = Math.max(r, Math.min(size - r, y));
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= r * r;
}

// ---------------------------------------------------------------------------------------------
// PNG encoder: 8-bit RGBA, no interlace, filter 0 on every row.

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, body) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(body.length);
  const tb = Buffer.concat([Buffer.from(type, 'latin1'), body]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(tb));
  return Buffer.concat([len, tb, crc]);
}

/** Encode an RGBA buffer as a PNG file. */
export function encodePng(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const stride = width * 4;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * iOS launch screens (apple-touch-startup-image): without them a home-screen launch flashes white.
 * One per current iPhone screen, portrait, in device pixels, with its CSS size for the media query.
 */
export const SPLASHES = [
  { w: 1170, h: 2532, cssW: 390, cssH: 844 },
  { w: 1179, h: 2556, cssW: 393, cssH: 852 },
  { w: 1206, h: 2622, cssW: 402, cssH: 874 },
  { w: 1260, h: 2736, cssW: 420, cssH: 912 },
  { w: 1290, h: 2796, cssW: 430, cssH: 932 },
  { w: 1320, h: 2868, cssW: 440, cssH: 956 },
].map((s) => ({ ...s, file: `splash-${s.w}x${s.h}.png` }));

/** A launch screen: the dungeon dark with the mask a little above the middle, where the title sits. */
export function renderSplash(w, h) {
  const out = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    out[i * 4] = PALETTE.ink[0];
    out[i * 4 + 1] = PALETTE.ink[1];
    out[i * 4 + 2] = PALETTE.ink[2];
    out[i * 4 + 3] = 255;
  }
  const size = Math.round(w * 0.34);
  const icon = renderIcon(size, 'apple');
  const ox = Math.round((w - size) / 2);
  const oy = Math.round(h * 0.42 - size / 2);
  for (let y = 0; y < size; y++) {
    out.set(icon.subarray(y * size * 4, (y + 1) * size * 4), ((oy + y) * w + ox) * 4);
  }
  return out;
}

/** Render every icon. Returns [{ file, size, kind, png }]. */
export function makeIcons() {
  return ICONS.map((icon) => ({ ...icon, png: encodePng(icon.size, icon.size, renderIcon(icon.size, icon.kind)) }));
}

/** Render every icon and write it into `outDir`. */
export function writeIcons(outDir) {
  mkdirSync(outDir, { recursive: true });
  const made = makeIcons();
  for (const icon of made) writeFileSync(join(outDir, icon.file), icon.png);
  for (const sp of SPLASHES) writeFileSync(join(outDir, sp.file), encodePng(sp.w, sp.h, renderSplash(sp.w, sp.h)));
  return made;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outDir = resolve(process.argv[2] ?? join(ROOT, 'public'));
  const made = writeIcons(outDir);
  console.log(`[icons] ${made.map((m) => `${m.file} (${m.png.length} B)`).join(', ')} -> ${outDir}`);
}
