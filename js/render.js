// From two 240x240 RGBA layers to ink indices for the tag:
//   art - full-colour picture, error-diffusion dithered against the panel's real inks
//   ink - crisp layer: any painted pixel snaps to its nearest ink, no dither (text, lines, flat shapes)
// The dither pays a small penalty for changing ink from two pixels back (the same nibble of the previous
// byte), which grows the byte runs the tag's RLE needs; fit() raises it until the slide fits a slot.
import { PANEL, SIZE, SLOT_BUDGET, encodedSize } from './protocol.js';

const N = SIZE * SIZE;
const LO = [0, 1, 2].map((c) => Math.min(...PANEL.map((p) => p[c])));
const HI = [0, 1, 2].map((c) => Math.max(...PANEL.map((p) => p[c])));
// Exact ink colours used when a layer is painted with the INK palette.
export const PURE = [[0, 0, 0], [255, 255, 255], [255, 255, 0], [255, 0, 0], [0, 0, 255], [0, 255, 0]];

function nearestPure(r, g, b) {
  let best = 0, bd = Infinity;
  for (let i = 0; i < 6; i++) {
    const p = PURE[i], d = (r - p[0]) ** 2 + (g - p[1]) ** 2 + (b - p[2]) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

/** Floyd-Steinberg (serpentine) into the panel gamut. lambda > 0 trades detail for compressibility. */
export function dither(rgba, { strength = 0.9, lambda = 0, contrast = 1, saturation = 1.15 } = {}) {
  const buf = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    let r = rgba[4 * i], g = rgba[4 * i + 1], b = rgba[4 * i + 2];
    const a = rgba[4 * i + 3] / 255;
    r = r * a + 255 * (1 - a); g = g * a + 255 * (1 - a); b = b * a + 255 * (1 - a); // transparent = paper white
    const l = 0.3 * r + 0.59 * g + 0.11 * b;
    r = l + (r - l) * saturation; g = l + (g - l) * saturation; b = l + (b - l) * saturation;
    r = 128 + (r - 128) * contrast; g = 128 + (g - 128) * contrast; b = 128 + (b - 128) * contrast;
    for (let c = 0; c < 3; c++) {
      const v = Math.min(255, Math.max(0, [r, g, b][c])) / 255;
      buf[3 * i + c] = PANEL[0][c] + v * (PANEL[1][c] - PANEL[0][c]); // into what the inks can make
    }
  }
  const out = new Uint8Array(N);
  const pen = lambda * 6000;
  for (let y = 0; y < SIZE; y++) {
    const ltr = y % 2 === 0, d = ltr ? 1 : -1;
    for (let k = 0; k < SIZE; k++) {
      const x = ltr ? k : SIZE - 1 - k, i = y * SIZE + x;
      const r = Math.min(HI[0], Math.max(LO[0], buf[3 * i])), g = Math.min(HI[1], Math.max(LO[1], buf[3 * i + 1])),
        b = Math.min(HI[2], Math.max(LO[2], buf[3 * i + 2]));
      const ref = x - 2 * d;
      const prev = pen && ref >= 0 && ref < SIZE ? out[y * SIZE + ref] : -1;
      let best = 0, bd = Infinity;
      for (let j = 0; j < 6; j++) {
        const p = PANEL[j];
        let dd = (r - p[0]) ** 2 + (g - p[1]) ** 2 + (b - p[2]) ** 2;
        if (prev >= 0 && j !== prev) dd += pen;
        if (dd < bd) { bd = dd; best = j; }
      }
      out[i] = best;
      const er = (r - PANEL[best][0]) * strength, eg = (g - PANEL[best][1]) * strength, eb = (b - PANEL[best][2]) * strength;
      const push = (xx, yy, w) => {
        if (xx < 0 || xx >= SIZE || yy >= SIZE) return;
        const j = 3 * (yy * SIZE + xx);
        buf[j] += er * w; buf[j + 1] += eg * w; buf[j + 2] += eb * w;
      };
      push(x + d, y, 7 / 16); push(x - d, y + 1, 3 / 16); push(x, y + 1, 5 / 16); push(x + d, y + 1, 1 / 16);
    }
  }
  return out;
}

/** Snap every painted pixel of the ink layer onto idx (in place). */
export function stamp(idx, inkRgba) {
  for (let i = 0; i < N; i++) {
    if (inkRgba[4 * i + 3] >= 128) idx[i] = nearestPure(inkRgba[4 * i], inkRgba[4 * i + 1], inkRgba[4 * i + 2]);
  }
  return idx;
}

/** Remove 1-pixel slivers along rows (cheap, near invisible) so flat patterns compress. */
function despeckle(idx) {
  for (let y = 0; y < SIZE; y++) {
    const o = y * SIZE;
    for (let x = 1; x < SIZE - 1; x++) {
      if (idx[o + x - 1] === idx[o + x + 1] && idx[o + x] !== idx[o + x - 1]) idx[o + x] = idx[o + x - 1];
    }
  }
}

/** Dither art + stamp ink, raising the run penalty until the slide fits a slot. */
export function fit(artRgba, inkRgba, opts = {}) {
  const lambdas = [0, 0.1, 0.2, 0.35, 0.55, 0.8, 1.1, 1.5, 2, 3];
  let idx, size, lambda;
  for (lambda of lambdas) {
    idx = artRgba ? dither(artRgba, { ...opts, lambda }) : new Uint8Array(N).fill(1);
    if (inkRgba) stamp(idx, inkRgba);
    size = encodedSize(idx);
    if (size <= SLOT_BUDGET || !artRgba) break;
  }
  let passes = 0;
  while (size > SLOT_BUDGET && passes < 6) {
    despeckle(idx);
    if (inkRgba) stamp(idx, inkRgba); // keep text crisp
    size = encodedSize(idx); passes++;
  }
  return { idx, size, lambda, fits: size <= SLOT_BUDGET };
}

/** Paint ink indices as the panel would show them. */
export function previewData(idx, imageData) {
  const d = imageData.data;
  for (let i = 0; i < N; i++) {
    const p = PANEL[idx[i]];
    d[4 * i] = p[0]; d[4 * i + 1] = p[1]; d[4 * i + 2] = p[2]; d[4 * i + 3] = 255;
  }
  return imageData;
}

export const toB64 = (idx) => { let s = ''; for (let i = 0; i < idx.length; i += 2) s += String.fromCharCode((idx[i] << 4) | idx[i + 1]); return btoa(s); };
export const fromB64 = (b) => {
  const s = atob(b), idx = new Uint8Array(N);
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); idx[2 * i] = c >> 4; idx[2 * i + 1] = c & 15; }
  return idx;
};
