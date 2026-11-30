// A palette as a .pal file (256 colours as RGB bytes, 768 bytes) and the colours between two: what the palette
// editors share (ui/gfx/palettetab.ts: a level's and a submap's; ui/presentspalette.ts: Nintendo Presents' picture's).

import { snesColorToRGBA } from './gfx.ts';

export const PAL_FILE_BYTES = 768;

// 256 colours (15 bit, by index) as a .pal file
export function palFileBytes(colour: (i: number) => number): Uint8Array {
  const out = new Uint8Array(PAL_FILE_BYTES);
  for (let i = 0; i < 256; i++) {
    const v = snesColorToRGBA(colour(i));
    out[i * 3] = v & 255; out[i * 3 + 1] = (v >> 8) & 255; out[i * 3 + 2] = (v >> 16) & 255;
  }
  return out;
}
// a .pal file's 256 colours, rounded down to 15 bit (null: too short to be one)
export function palFileColours(d: Uint8Array): number[] | null {
  if (d.length < PAL_FILE_BYTES) return null;
  return Array.from({ length: 256 }, (_, i) => (d[i * 3] >> 3) | ((d[i * 3 + 1] >> 3) << 5) | ((d[i * 3 + 2] >> 3) << 10));
}

// the `n` colours evenly between the colours `a` and `b` (15 bit), in order from a's side
export function gradient(a: number, b: number, n: number): number[] {
  const parts = (c: number) => [c & 31, (c >> 5) & 31, (c >> 10) & 31];
  const pa = parts(a), pb = parts(b);
  return Array.from({ length: n }, (_, k) => {
    const t = (k + 1) / (n + 1), v = pa.map((x, j) => Math.round(x + (pb[j] - x) * t));
    return v[0] | (v[1] << 5) | (v[2] << 10);
  });
}
