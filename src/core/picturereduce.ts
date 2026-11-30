// An image reduced to what a BG of the SNES shows in mode 1 (Nintendo Presents' picture, CONTEXT.md): a screen of
// 256×224 pixels as 32×28 tiles of 8×8, 4bpp – the colours of 15 bits, in 8 palettes of 15 colours and a transparent
// one, every tile using one palette – with the same tiles stored once, flipped ones too. No ROM, no DOM: RGBA pixels
// in, palettes, tiles and tilemap words out, with the counts of what was changed.
//
// What is decided here:
// - A colour is rounded to 15 bits as the editor does everywhere (the low 3 bits of a channel dropped: gfx.ts).
// - A pixel that is transparent (alpha below a half) is the back area colour: colour 0, which every palette shows
//   through its transparent colour. Every other pixel is its colour; a half-transparent pixel is not blended.
// - The back area colour is, unless given, the image's most frequent colour. Its pixels are transparent in their
//   tiles, so they cost no palette entry: a tile may have 15 colours beside it.
// - `reserved`: colours of the 128 the picture must not use (the game writes its flashing yellow into one, every
//   frame). Their palettes have a colour less; they stay 0 here.
// - An image that fits is taken as it is, pixel for pixel. Whether it fits is tried by packing the tiles' colour sets
//   into the palettes, largest first, each into the palette it adds the fewest colours to. (Packing sets is a hard
//   problem: an image made to fit only one way may not be found to fit, and is reduced like one that does not.)
// - An image that does not fit: the tiles are grouped into as many palettes as there are – the group that loses most
//   split in two, until there are 8 (as Linde, Buzo and Gray's vector quantiser grows its codebook), then each
//   tile to the palette that shows it best and each palette made anew from its tiles (Lloyd's iteration, k-means) –
//   and a palette is its tiles' colours cut to 15 by median cut (Heckbert), the result's colours moved to the mean of
//   the colours they stand for (k-means again). A palette whose tiles have no more colours than it holds keeps them
//   as they are: the image's parts that fit stay as they were.
//   Where the image is to be dithered, a tile loses in a palette only what cannot be mixed from it either (lostMixed):
//   the tiles are grouped for the dithering – a smooth area whose colours a palette can mix is at home there, and
//   the palettes are split where tiles cannot be mixed (#586). So a dithered image's palettes are other ones than
//   the undithered image's; both ditherings have the same. (The group split is the one that loses most with every
//   tile's loss squared: a few tiles that lose much count for more than many that lose a little.)
// - `dither`: how a pixel of such an image takes a colour of its tile's palette. 'none': the nearest to its colour of
//   15 bits. 'ordered': the nearest or another one near it on the colour's other side, by a threshold from Bayer's
//   matrix of 8×8 – the two mixed in a fixed pattern, as the colour lies between them. 'diffusion': the nearest to
//   the colour with what the pixels before it lost, which is passed on to the pixels after it (Floyd and Steinberg's
//   error diffusion), from left to right and top to bottom over the whole screen, across the tiles. Both go by the
//   colour as the file has it, so what the rounding to 15 bits drops is spread as well (a smooth dark gradient shows
//   no steps), and both stay within the tile's palette: the limits are the same, only the pixels are other ones.
//   A pixel is only ever a colour near the nearest one (MIX_FAR): where a tile's palette has nothing near on the
//   other side, the pixel is the nearest colour – steps stay there, rather than specks of a far colour. A
//   transparent pixel is never dithered. Every tile is dithered, those whose colours their palette has too: a colour
//   of the file lies between two of 15 bits more often than on one (ordered, a pixel whose colour is exactly its
//   palette's as the screen shows it stays; diffused, it may still take what its neighbours lost). Dithered tiles are
//   seldom the same: more tiles are stored (never more than the screen's 896, which 7 files hold).
// - An image that fits is dithered too where that is asked and there is something to spread (#585): its palettes
//   are the ones it fits in, and what is spread is only what the rounding to 15 bits drops – a smooth image of few
//   hues, a dark gradient, shows no steps then. There is nothing to spread where every pixel's colour is one of 15
//   bits as the file has it (`between` is 0): such an image is never dithered, whatever is asked – pixel art comes
//   back pixel for pixel. A colour of the file is one of 15 bits where its channels are what the screen shows for
//   them (the 5 bits with the upper 3 repeated: 0, 8, 16 … 247, 255), and in a file all of whose channels are
//   multiples of 8 (0, 8 … 248: the 5 bits with nothing below them, as many tools write them) every colour is.
//   An image without a colour between that does not fit is dithered by its 5 bits (248 is the brightest there is,
//   not a little less than it).
// - Everything is in the order of the image and of the numbers: the same image gives the same result.
//
// docs/credits.md names the algorithms' authors.

export const REDUCE_W = 256, REDUCE_H = 224; // the screen
export const REDUCE_COLS = 32, REDUCE_ROWS = 28; // in tiles
const CELLS = REDUCE_COLS * REDUCE_ROWS;
const PALETTES = 8, PALETTE_SIZE = 16, COLOURS = PALETTES * PALETTE_SIZE;
export const FILE_TILES = 128, FILE_BYTES = 0x1000; // a graphics file: 128 tiles, 4bpp
// a tilemap word's bits, as the PPU has them (the tile here: its number among the result's tiles, from 0)
export const WORD = { tile: 0x03ff, paletteShift: 10, flipX: 0x4000, flipY: 0x8000 } as const;

export interface ReduceOptions {
  reserved?: number[]; // colours (0–127) not to be used
  back?: number | null; // the back area colour (15 bit); null or none: the image's most frequent colour
  dither?: Dither; // none: 'none'. (An image whose colours are all of 15 bits and that fits is never dithered.)
}
export type Dither = 'none' | 'ordered' | 'diffusion';
export interface Reduced {
  palette: Uint16Array; // 128 colours (15 bit); colour 0 is the back area colour
  tiles: Uint8Array; // the tiles stored: 64 colour numbers (0–15) each, row by row
  tilemap: Uint16Array; // 32×28 words, row by row (WORD)
  fits: boolean; // the image fits the palettes: not dithered, every pixel is its own colour, rounded to 15 bits
  exact: boolean; // no pixel is another colour than its own, rounded to 15 bits (it fits and was not dithered)
  dither: Dither; // how it was dithered ('none' where there was nothing to dither, whatever was asked)
  counts: {
    fileColours: number; // the image's colours as the file has them (24 bit), transparent pixels aside
    colours: number; // the image's colours rounded to 15 bits, the back area colour among them
    used: number; // the colours the result shows
    coloursChanged: number; // of `colours`, those with a pixel that shows another colour now
    pixelsChanged: number;
    tilesChanged: number; // the screen's tiles (of 896) with such a pixel
    transparent: number; // the image's transparent pixels (they show the back area colour)
    between: number; // the pixels whose colour, as the file has it, is none of 15 bits: it lies between two
    palettes: number; // the palettes with a colour
    tiles: number; // the tiles stored
    files: number; // the graphics files they take
  };
}

// ---- colours ----
const ch = (c: number): [number, number, number] => [c & 31, (c >> 5) & 31, (c >> 10) & 31];
// how far two colours are apart (the channels weighed as the eye does, roughly)
function dist(a: number, b: number): number {
  const dr = (a & 31) - (b & 31), dg = ((a >> 5) & 31) - ((b >> 5) & 31), db = ((a >> 10) & 31) - ((b >> 10) & 31);
  return 3 * dr * dr + 4 * dg * dg + 2 * db * db;
}
// the colour of `pal` nearest to c (the first of several as near)
function nearest(c: number, pal: number[]): number {
  let best = pal[0], bd = Infinity;
  for (const p of pal) { const d = dist(c, p); if (d < bd) { bd = d; best = p; } }
  return best;
}

type Hist = [colour: number, count: number][]; // by colour, ascending

// Median cut (Heckbert): the colours cut to at most n. The box of colours with the greatest spread, weighed by its
// pixels, is cut in two at the median of its pixels along its longest side, until there are n boxes; a box's colour is
// the mean of its pixels'. Then the colours are moved a few times to the mean of the colours nearest to them (k-means),
// `fixed` (the back area colour, which every tile has besides) taking the colours near it. No more than n colours in:
// those colours out.
function cutColours(hist: Hist, n: number, fixed: number): number[] {
  if (hist.length <= n) return hist.map(([c]) => c);
  if (n <= 0) return [];
  const boxes: Hist[] = [hist.slice()];
  const spread = (box: Hist): { axis: number; score: number } => {
    let axis = 0, range = -1, count = 0;
    for (const [, k] of box) count += k;
    for (let a = 0; a < 3; a++) {
      let lo = 31, hi = 0;
      for (const [c] of box) { const v = (c >> (a * 5)) & 31; if (v < lo) lo = v; if (v > hi) hi = v; }
      // (green before red before blue where the sides are as long: the eye's order)
      const r = (hi - lo) * [3, 4, 2][a];
      if (r > range) { range = r; axis = a; }
    }
    return { axis, score: box.length > 1 ? range * range * count : -1 };
  };
  while (boxes.length < n) {
    let pick = -1, best = { axis: 0, score: 0 };
    boxes.forEach((b, i) => { const s = spread(b); if (s.score > best.score) { best = s; pick = i; } });
    if (pick < 0) break;
    const sh = best.axis * 5, box = boxes[pick].slice().sort((x, y) => ((x[0] >> sh) & 31) - ((y[0] >> sh) & 31) || x[0] - y[0]);
    let total = 0, run = 0, cut = 1;
    for (const [, k] of box) total += k;
    for (let i = 0; i < box.length - 1; i++) { run += box[i][1]; cut = i + 1; if (run * 2 >= total) break; }
    boxes[pick] = box.slice(0, cut);
    boxes.push(box.slice(cut));
  }
  const mean = (box: Hist): number => {
    let r = 0, g = 0, b = 0, k = 0;
    for (const [c, n2] of box) { const [cr, cg, cb] = ch(c); r += cr * n2; g += cg * n2; b += cb * n2; k += n2; }
    return Math.round(r / k) | (Math.round(g / k) << 5) | (Math.round(b / k) << 10);
  };
  let out = boxes.map(mean);
  for (let round = 0; round < 4; round++) {
    const all = [fixed, ...out], groups: Hist[] = all.map(() => []);
    for (const e of hist) {
      let best = 0, bd = Infinity;
      all.forEach((p, i) => { const d = dist(e[0], p); if (d < bd) { bd = d; best = i; } });
      groups[best].push(e);
    }
    const next = out.map((c, i) => (groups[i + 1].length ? mean(groups[i + 1]) : c));
    if (next.every((c, i) => c === out[i])) break;
    out = next;
  }
  return [...new Set(out)].filter((c) => c !== fixed);
}

// ---- the image that fits: the tiles' colour sets packed into the palettes ----
// null: not packed (a tile has more colours than a palette, or the palettes are not enough the way it was tried)
function pack(sets: number[][], caps: number[]): { palettes: number[][]; of: Map<string, number> } | null {
  const key = (s: number[]) => s.join(',');
  const unique = [...new Map(sets.map((s) => [key(s), s])).values()];
  const most = Math.max(...caps);
  if (unique.some((s) => s.length > most)) return null;
  // (a set that is part of another goes where that one goes)
  const bySize = unique.slice().sort((a, b) => b.length - a.length || (key(a) < key(b) ? -1 : 1));
  const whole: number[][] = [];
  for (const s of bySize) if (!whole.some((w) => s.every((c) => w.includes(c)))) whole.push(s);
  // the palettes in the order they are begun: the largest first
  const order = caps.map((_, i) => i).sort((a, b) => caps[b] - caps[a] || a - b);
  const bins: Set<number>[] = caps.map(() => new Set<number>());
  let begun = 0;
  for (const s of whole) {
    let best = -1, add = Infinity;
    for (let j = 0; j < begun; j++) {
      const p = order[j], grow = s.reduce((n, c) => n + (bins[p].has(c) ? 0 : 1), 0);
      if (bins[p].size + grow <= caps[p] && grow < add) { add = grow; best = p; }
    }
    if (best < 0) {
      // (the palettes are begun largest first: none after this one is larger)
      if (begun >= order.length || caps[order[begun]] < s.length) return null;
      best = order[begun++];
    }
    for (const c of s) bins[best].add(c);
  }
  const palettes = bins.map((b) => [...b]), of = new Map<string, number>();
  for (const s of unique) of.set(key(s), palettes.findIndex((p) => s.every((c) => p.includes(c))));
  return { palettes, of };
}

// ---- the image that does not fit: the tiles grouped into the palettes ----
function group(hists: Hist[], caps: number[], back: number, mix: boolean): { palettes: number[][]; of: number[] } {
  const n = hists.length, of = new Array<number>(n).fill(0), palettes: number[][] = caps.map(() => []);
  // what each colour loses in each palette, once found (-1: not yet): a tile's colours are its neighbours' too, and
  // most palettes are the same again when they are made anew
  const lostIn = caps.map(() => new Float64Array(0x8000).fill(-1));
  // the palette of group g: its tiles' colours, cut to what it holds
  const make = (g: number): void => {
    const sum = new Map<number, number>();
    hists.forEach((hist, t) => { if (of[t] === g) for (const [c, k] of hist) sum.set(c, (sum.get(c) ?? 0) + k); });
    const pal = cutColours([...sum].sort((a, b) => a[0] - b[0]), caps[g], back);
    if (pal.length !== palettes[g].length || pal.some((c, i) => c !== palettes[g][i])) lostIn[g].fill(-1);
    palettes[g] = pal;
  };
  // what tile t loses shown in palette g (`mix`: dithered – what cannot be mixed from the palette either)
  const error = (t: number, g: number): number => {
    const known = lostIn[g];
    let e = 0, pal: number[] | null = null;
    for (const [c, k] of hists[t]) {
      let l = known[c];
      if (l < 0) { pal ??= [back, ...palettes[g]]; l = known[c] = mix ? lostMixed(c, pal) : dist(c, nearest(c, pal)); }
      e += k * l;
    }
    return e;
  };
  // every tile to the palette that shows it best (the one it is in where another is no better), the palettes made anew
  const settle = (groups: number, rounds: number): void => {
    for (let r = 0; r < rounds; r++) {
      let moved = false;
      for (let t = 0; t < n; t++) {
        let best = of[t], be = error(t, best);
        for (let g = 0; g < groups && be > 0; g++) { if (g === of[t]) continue; const e = error(t, g); if (e < be) { be = e; best = g; } }
        if (best !== of[t]) { of[t] = best; moved = true; }
      }
      if (!moved) break;
      for (let g = 0; g < groups; g++) make(g);
    }
  };
  make(0);
  for (let groups = 1; groups < caps.length; groups++) {
    // the group that loses most, of those with two tiles that lose – a tile's loss counted squared: a few tiles that
    // lose much (a small bright area among many tiles that lose little) are seen more than the sum says
    const errs = hists.map((_, t) => error(t, of[t]));
    let pick = -1, worst = 0;
    for (let g = 0; g < groups; g++) {
      let sum = 0, losing = 0;
      for (let t = 0; t < n; t++) if (of[t] === g && errs[t] > 0) { sum += errs[t] * errs[t]; losing++; }
      const members = of.filter((x) => x === g).length;
      if (members > 1 && losing > 0 && sum > worst) { worst = sum; pick = g; }
    }
    if (pick < 0) break;
    // its tiles that lose more than the group's mean begin the new one (at least one tile, and one stays)
    const members = of.flatMap((g, t) => (g === pick ? [t] : [])).sort((a, b) => errs[b] - errs[a] || a - b);
    const meanErr = members.reduce((a, t) => a + errs[t], 0) / members.length;
    let move = members.filter((t) => errs[t] > meanErr).length;
    move = Math.max(1, Math.min(members.length - 1, move));
    for (let i = 0; i < move; i++) of[members[i]] = groups;
    make(pick);
    make(groups);
    settle(groups + 1, 2);
  }
  settle(caps.length, 8);
  return { palettes, of };
}

// ---- dithering ----
// Bayer's matrix of 8×8: the thresholds 0–63, every one once, spread as evenly as can be
const BAYER = ((): Uint8Array => {
  let m = [0], n = 1;
  while (n < 8) {
    const next = new Array<number>(n * n * 4);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const v = m[y * n + x] * 4;
      next[y * 2 * n + x] = v; next[y * 2 * n + x + n] = v + 2; next[(y + n) * 2 * n + x] = v + 3; next[(y + n) * 2 * n + x + n] = v + 1;
    }
    m = next; n *= 2;
  }
  return Uint8Array.from(m);
})();
// the colour of `pal` nearest to the colour of the channels r, g, b (which need not be whole numbers)
function nearestTo(r: number, g: number, b: number, pal: number[]): number {
  let best = pal[0], bd = Infinity;
  for (const p of pal) {
    const dr = r - (p & 31), dg = g - ((p >> 5) & 31), db = b - ((p >> 10) & 31), d = 3 * dr * dr + 4 * dg * dg + 2 * db * db;
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}
// Ordered dithering within a palette: the colour (r, g, b) at (x, y) as its nearest colour a or as another one, m –
// m the more often the nearer the colour is to it along the way from a to m (never more than half the time: a is the
// nearer one), by the matrix's threshold at the pixel. m is the colour whose mixture with a comes nearest to the
// colour, colours far from a counting against it; colours further from a than MIX_FAR are not mixed with it at all
// (two colours far apart make a coarse pattern, and a few pixels of a far colour are specks).
const MIX_FAR = 9 * 4 * 4; // (as dist counts: 4 of 31 in every channel)
function ordered(r: number, g: number, b: number, x: number, y: number, pal: number[]): number {
  const a = nearestTo(r, g, b, pal), ar = a & 31, ag = (a >> 5) & 31, ab = (a >> 10) & 31;
  const dr = r - ar, dg = g - ag, db = b - ab, alone = 3 * dr * dr + 4 * dg * dg + 2 * db * db;
  let m = a, best = Infinity, share = 0;
  for (const p of pal) {
    if (p === a) continue;
    const pr = (p & 31) - ar, pg = ((p >> 5) & 31) - ag, pb = ((p >> 10) & 31) - ab, far = 3 * pr * pr + 4 * pg * pg + 2 * pb * pb;
    if (far > MIX_FAR) continue;
    const part = (3 * dr * pr + 4 * dg * pg + 2 * db * pb) / far;
    if (part <= 0) continue;
    // (what the mixture lacks of the colour – its distance from the line from a to p – and how far apart the two are)
    const score = alone - part * part * far + far / 16;
    if (score < best) { best = score; m = p; share = part; }
  }
  return share * 64 > BAYER[(y & 7) * 8 + (x & 7)] + 0.5 ? m : a;
}
// What a colour loses in a palette whose colours are mixed for it, as both ditherings do: how far it is from the
// nearest mixture of its nearest colour with another one near that (MIX_FAR) – from the line between the two, where
// it lies between them. A colour that can be mixed loses nothing; one with no near colour on its other side loses
// what it loses undithered. (Mixtures of three are not counted: error diffusion makes them, the pattern does not.)
function lostMixed(c: number, pal: number[]): number {
  const a = nearest(c, pal), alone = dist(c, a);
  if (!alone) return 0;
  const ar = a & 31, ag = (a >> 5) & 31, ab = (a >> 10) & 31, dr = (c & 31) - ar, dg = ((c >> 5) & 31) - ag, db = ((c >> 10) & 31) - ab;
  let best = alone;
  for (const p of pal) {
    if (p === a) continue;
    const pr = (p & 31) - ar, pg = ((p >> 5) & 31) - ag, pb = ((p >> 10) & 31) - ab, far = 3 * pr * pr + 4 * pg * pg + 2 * pb * pb;
    if (far > MIX_FAR) continue;
    const part = (3 * dr * pr + 4 * dg * pg + 2 * db * pb) / far;
    if (part <= 0) continue;
    const left = alone - part * part * far;
    if (left < best) best = left;
  }
  return Math.max(0, best);
}
// Error diffusion: the most of what a pixel lost that is passed on, per channel (of 31). A tile's palette may have
// nothing near a colour, and what such a pixel loses would run on into the tiles beside it.
const DIFFUSE_MOST = 4;

// ---- the reduction ----
// what the screen shows for a channel of 5 bits, of 255: the 5 bits with the upper 3 repeated (gfx.ts)
const SHOWN = Uint8Array.from({ length: 32 }, (_, v) => (v << 3) | (v >> 2));
const lum = (c: number): number => { const [r, g, b] = ch(c); return 3 * r + 6 * g + b; };

// The image – `rgba`: 256×224 pixels of 4 bytes, red, green, blue, alpha – reduced. Throws for another size.
export function reducePicture(rgba: Uint8Array | Uint8ClampedArray, opts: ReduceOptions = {}): Reduced {
  const N = REDUCE_W * REDUCE_H;
  if (rgba.length !== N * 4) throw new Error(`An image of ${REDUCE_W}×${REDUCE_H} pixels is expected`);
  const reserved = new Set((opts.reserved ?? []).filter((i) => i >= 0 && i < COLOURS));
  // the palettes' places for colours (not a palette's colour 0, not a reserved one)
  const places = Array.from({ length: PALETTES }, (_, p) => Array.from({ length: PALETTE_SIZE - 1 }, (_, i) => p * PALETTE_SIZE + i + 1).filter((i) => !reserved.has(i)));
  const caps = places.map((p) => p.length);

  // the pixels' colours, -1 a transparent one
  // (low: the low 3 bits any channel has – none: the file's channels are the 5 bits with nothing below them;
  // off: the pixels with a channel that is not what the screen shows for its 5 bits)
  const src = new Int32Array(N), freq = new Map<number, number>(), file = new Set<number>();
  let transparent = 0, low = 0, off = 0;
  for (let i = 0; i < N; i++) {
    const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2];
    if (rgba[i * 4 + 3] < 128) { src[i] = -1; transparent++; continue; }
    const c = (r >> 3) | ((g >> 3) << 5) | ((b >> 3) << 10);
    src[i] = c;
    low |= r | g | b;
    if (r !== SHOWN[r >> 3] || g !== SHOWN[g >> 3] || b !== SHOWN[b >> 3]) off++;
    file.add((r << 16) | (g << 8) | b);
    freq.set(c, (freq.get(c) ?? 0) + 1);
  }
  let back = opts.back ?? -1;
  if (back < 0) {
    back = 0;
    let most = 0;
    for (const [c, k] of freq) if (k > most || (k === most && c < back)) { most = k; back = c; }
  }
  back &= 0x7fff;
  const eights = (low & 7) === 0, between = eights ? 0 : off;
  const open = new Uint8Array(N); // the transparent pixels
  if (transparent) { for (let i = 0; i < N; i++) if (src[i] < 0) { src[i] = back; open[i] = 1; } freq.set(back, (freq.get(back) ?? 0) + transparent); }

  // each tile's colours beside the back area colour
  const hists: Hist[] = [];
  for (let t = 0; t < CELLS; t++) {
    const m = new Map<number, number>(), x0 = (t % REDUCE_COLS) * 8, y0 = Math.floor(t / REDUCE_COLS) * 8;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const c = src[(y0 + y) * REDUCE_W + x0 + x]; if (c !== back) m.set(c, (m.get(c) ?? 0) + 1); }
    hists.push([...m].sort((a, b) => a[0] - b[0]));
  }
  const sets = hists.map((hist) => hist.map(([c]) => c));
  const packed = pack(sets, caps);
  let palettes: number[][], of: number[];
  if (packed) { palettes = packed.palettes; of = sets.map((s) => packed.of.get(s.join(','))!); } else ({ palettes, of } = group(hists, caps, back, (opts.dither ?? 'none') !== 'none'));
  // (a tile of the back area colour alone: the first palette's)
  hists.forEach((hist, t) => { if (!hist.length) of[t] = 0; });

  // the palette: each palette's colours from dark to light in its places
  const palette = new Uint16Array(COLOURS), index: Map<number, number>[] = [];
  palette[0] = back;
  palettes.forEach((pal, p) => {
    const m = new Map<number, number>();
    pal.slice().sort((a, b) => lum(a) - lum(b) || a - b).forEach((c, i) => { palette[places[p][i]] = c; m.set(c, places[p][i] & 15); });
    index.push(m);
  });

  // every pixel's colour in its tile's palette
  // (dithered: from the colour as the file has it, in parts of 31 as the screen shows a colour of 15 bits – what the
  // rounding to 15 bits dropped is spread too)
  // (it fits where the packing found it to, or – that not found – where the grouping left every tile its colours)
  const fitting = !!packed || hists.every((hist, t) => hist.every(([c]) => index[of[t]].has(c)));
  // (nothing to dither: it fits and every colour is one of 15 bits)
  const dither: Dither = fitting && !between ? 'none' : opts.dither ?? 'none', pals = palettes.map((pal) => [back, ...pal]);
  const show = new Int32Array(N), fine = new Float32Array(dither === 'none' ? 0 : N * 3);
  if (dither !== 'none') for (let i = 0; i < N; i++) for (let k = 0; k < 3; k++) fine[i * 3 + k] = open[i] ? 0 : between ? rgba[i * 4 + k] * 31 / 255 : rgba[i * 4 + k] >> 3;
  if (dither === 'diffusion') {
    // (what the row's pixels are to take from the pixels before them, and the next row's: red, green, blue each)
    let row = new Float64Array((REDUCE_W + 2) * 3), below = new Float64Array((REDUCE_W + 2) * 3);
    const nearOf = pals.map(() => new Map<number, number[]>());
    for (let y = 0; y < REDUCE_H; y++) {
      for (let x = 0; x < REDUCE_W; x++) {
        const i = y * REDUCE_W + x, t = (y >> 3) * REDUCE_COLS + (x >> 3), c = src[i];
        if (open[i]) { show[i] = c; continue; }
        const e = (x + 1) * 3;
        const r = Math.max(0, Math.min(31, fine[i * 3] + row[e])), g = Math.max(0, Math.min(31, fine[i * 3 + 1] + row[e + 1])), b = Math.max(0, Math.min(31, fine[i * 3 + 2] + row[e + 2]));
        // (of the colours near the pixel's own nearest one)
        const pal = pals[of[t]], a = nearestTo(fine[i * 3], fine[i * 3 + 1], fine[i * 3 + 2], pal);
        let near = nearOf[of[t]].get(a);
        if (!near) nearOf[of[t]].set(a, near = pal.filter((p) => dist(p, a) <= MIX_FAR));
        const n = nearestTo(r, g, b, near);
        show[i] = n;
        const lost = [r - (n & 31), g - ((n >> 5) & 31), b - ((n >> 10) & 31)];
        for (let k = 0; k < 3; k++) {
          const l = Math.max(-DIFFUSE_MOST, Math.min(DIFFUSE_MOST, lost[k]));
          row[e + 3 + k] += l * 7 / 16; below[e - 3 + k] += l * 3 / 16; below[e + k] += l * 5 / 16; below[e + 3 + k] += l / 16;
        }
      }
      [row, below] = [below, row];
      below.fill(0);
    }
  } else {
    for (let t = 0; t < CELLS; t++) {
      const p = of[t], pal = pals[p], x0 = (t % REDUCE_COLS) * 8, y0 = Math.floor(t / REDUCE_COLS) * 8, to = new Map<number, number>();
      for (let j = 0; j < 64; j++) {
        const x = x0 + (j & 7), y = y0 + (j >> 3), i = y * REDUCE_W + x, c = src[i];
        if (dither === 'ordered' && !open[i]) { show[i] = ordered(fine[i * 3], fine[i * 3 + 1], fine[i * 3 + 2], x, y, pal); continue; }
        let n = to.get(c);
        if (n === undefined) { n = c === back ? back : index[p].has(c) ? c : nearest(c, pal); to.set(c, n); }
        show[i] = n;
      }
    }
  }

  // the tiles and the tilemap; what changed
  const stored: number[] = [], seen = new Map<string, number>(), tilemap = new Uint16Array(CELLS);
  const changedColours = new Set<number>(), shown = new Set<number>();
  let pixelsChanged = 0, tilesChanged = 0;
  const pix = new Uint8Array(64), flipped = new Uint8Array(64);
  for (let t = 0; t < CELLS; t++) {
    const p = of[t], x0 = (t % REDUCE_COLS) * 8, y0 = Math.floor(t / REDUCE_COLS) * 8;
    let changed = false;
    for (let i = 0; i < 64; i++) {
      const at = (y0 + (i >> 3)) * REDUCE_W + x0 + (i & 7), c = src[at], n = show[at];
      if (n !== c) { changed = true; pixelsChanged++; changedColours.add(c); }
      shown.add(n);
      pix[i] = n === back ? 0 : index[p].get(n)!;
    }
    if (changed) tilesChanged++;
    const key = String.fromCharCode(...pix);
    let entry = seen.get(key);
    if (entry === undefined) {
      const num = stored.length / 64;
      for (let i = 0; i < 64; i++) stored.push(pix[i]);
      // (the tile as it shows with each flip: an entry with that flip shows this tile. The unflipped one first – a
      // tile that is its own mirror image is not flipped.)
      for (const f of [0, WORD.flipX, WORD.flipY, WORD.flipX | WORD.flipY]) {
        for (let i = 0; i < 64; i++) flipped[i] = pix[((f & WORD.flipY ? 7 - (i >> 3) : i >> 3) << 3) | (f & WORD.flipX ? 7 - (i & 7) : i & 7)];
        const k = String.fromCharCode(...flipped);
        if (!seen.has(k)) seen.set(k, num | f);
      }
      entry = num;
    }
    tilemap[t] = entry | (p << WORD.paletteShift);
  }
  const tiles = stored.length / 64;
  return {
    palette, tiles: Uint8Array.from(stored), tilemap, fits: fitting, exact: pixelsChanged === 0, dither,
    counts: { fileColours: file.size, colours: freq.size, used: shown.size, coloursChanged: changedColours.size, pixelsChanged, tilesChanged, transparent, between,
      palettes: palettes.filter((p) => p.length).length, tiles, files: Math.ceil(tiles / FILE_TILES) },
  };
}

// Whether an image that fits is a smooth one rather than pixel art: the file has colours between those of 15 bits,
// and at least two of its colours for each colour of 15 bits – a gradient the rounding cut into steps, which
// dithering brings back. (Pixel art whose colours are written with other low bits has one colour of the file for
// each: it is told from it, and left as it is unless dithering is asked for.) `r`: the image not dithered.
export function smoothFit(r: Pick<Reduced, 'fits' | 'counts'>): boolean {
  return r.fits && r.counts.between > 0 && r.counts.fileColours >= 2 * r.counts.colours;
}

// The result's tiles as graphics files: 4bpp, 128 tiles each (the last one's rest empty) – tile n of the tilemap is
// tile n % 128 of file ⌊n / 128⌋.
export function reducedFiles(r: Pick<Reduced, 'tiles'>): Uint8Array[] {
  const count = r.tiles.length / 64, out: Uint8Array[] = [];
  for (let f = 0; f * FILE_TILES < count; f++) {
    const data = new Uint8Array(FILE_BYTES);
    for (let t = f * FILE_TILES; t < Math.min(count, (f + 1) * FILE_TILES); t++) {
      const off = (t - f * FILE_TILES) * 32;
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
        const v = r.tiles[t * 64 + y * 8 + x], bit = 0x80 >> x;
        if (v & 1) data[off + y * 2] |= bit;
        if (v & 2) data[off + y * 2 + 1] |= bit;
        if (v & 4) data[off + 16 + y * 2] |= bit;
        if (v & 8) data[off + 16 + y * 2 + 1] |= bit;
      }
    }
    out.push(data);
  }
  return out;
}

// The screen the result shows: 256×224 colours (15 bit), from its tiles, tilemap and palette.
export function reducedImage(r: Pick<Reduced, 'tiles' | 'tilemap' | 'palette'>): Uint16Array {
  const out = new Uint16Array(REDUCE_W * REDUCE_H);
  for (let t = 0; t < CELLS; t++) {
    const e = r.tilemap[t], tile = (e & WORD.tile) * 64, pal = ((e >> WORD.paletteShift) & 7) * PALETTE_SIZE, x0 = (t % REDUCE_COLS) * 8, y0 = Math.floor(t / REDUCE_COLS) * 8;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const v = r.tiles[tile + ((e & WORD.flipY ? 7 - y : y) << 3) + (e & WORD.flipX ? 7 - x : x)];
      out[(y0 + y) * REDUCE_W + x0 + x] = r.palette[v ? pal + v : 0];
    }
  }
  return out;
}

// ---- an image of any size on the screen ----
// How large the image is shown: 'fit' – scaled so that all of it is on the screen, as large as that allows, with the
// back area colour beside it where its proportions are not the screen's; 'fill' – scaled so that the screen is full of
// it, what is beyond the screen cut off, the same on both sides; a number – that many screen pixels for each of the
// image's (1: as it is), its middle shown where it is larger than the screen. The proportions are always kept.
export type PlaceSize = 'fit' | 'fill' | number;
export interface PlaceOptions {
  size?: PlaceSize; // none: 'fit' for an image larger than the screen, 1 for every other
  // 'fit' and 'fill', where they scale by other than a whole number: every pixel the image's pixel at its middle
  // (nearest neighbour: only colours the image has, for pixel art) instead of the mean of the pixels it covers
  sharp?: boolean;
}
export interface Placed {
  rgba: Uint8Array; // the screen: 256×224 pixels of 4 bytes, transparent where the image is not
  x: number; y: number; w: number; h: number; // where the image is on it
  scale: number; // screen pixels for one of the image's
  cutW: number; cutH: number; // the image's columns and rows that are beyond the screen (both sides together)
  resampled: boolean; // scaled by other than a whole number: the pixels are not the image's own (or not all of them)
}

// One side of a scaling: for each of the d pixels the image's pixels it is made of, with their shares. The d pixels
// show `len` of the image's n from `from` on. Smaller: a pixel is the mean of what it covers (area averaging: each
// pixel of the image counts by the part of it that is covered). Larger: between the two pixels its middle lies
// between (linear). `sharp`: the one pixel at its middle.
function shares(n: number, from: number, len: number, d: number, sharp: boolean): { at: Int32Array; share: Float64Array; first: Int32Array } {
  const at: number[] = [], share: number[] = [], first = new Int32Array(d + 1), step = len / d;
  const clamp = (k: number) => Math.max(0, Math.min(n - 1, k));
  for (let i = 0; i < d; i++) {
    first[i] = at.length;
    if (sharp) { at.push(clamp(Math.floor(from + (i + 0.5) * step))); share.push(1); continue; }
    if (step >= 1) {
      const a = from + i * step, b = a + step;
      for (let k = Math.floor(a); k < b; k++) { const part = Math.min(b, k + 1) - Math.max(a, k); if (part > 1e-9) { at.push(clamp(k)); share.push(part / step); } }
    } else {
      const c = from + (i + 0.5) * step - 0.5, k = Math.floor(c), f = c - k;
      at.push(clamp(k), clamp(k + 1)); share.push(1 - f, f);
    }
  }
  first[d] = at.length;
  return { at: Int32Array.from(at), share: Float64Array.from(share), first };
}

// The part of the image from (sx, sy), sw×sh of its pixels, as dw×dh pixels. Colours are weighed by their alpha (a
// transparent pixel's colour is in no mean), the alpha is the mean.
function resample(rgba: Uint8Array | Uint8ClampedArray, w: number, h: number, sx: number, sy: number, sw: number, sh: number, dw: number, dh: number, sharp: boolean): Uint8Array {
  const cols = shares(w, sx, sw, dw, sharp), rows = shares(h, sy, sh, dh, sharp);
  // the rows of the image that are used, each scaled across: red, green and blue times alpha, and alpha
  let lo = h, hi = -1;
  for (const k of rows.at) { if (k < lo) lo = k; if (k > hi) hi = k; }
  const across = new Float64Array((hi - lo + 1) * dw * 4);
  for (let y = lo; y <= hi; y++) for (let i = 0; i < dw; i++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let j = cols.first[i]; j < cols.first[i + 1]; j++) {
      const o = (y * w + cols.at[j]) * 4, k = cols.share[j] * rgba[o + 3];
      r += rgba[o] * k; g += rgba[o + 1] * k; b += rgba[o + 2] * k; a += k;
    }
    const o = ((y - lo) * dw + i) * 4;
    across[o] = r; across[o + 1] = g; across[o + 2] = b; across[o + 3] = a;
  }
  const out = new Uint8Array(dw * dh * 4);
  for (let i = 0; i < dh; i++) for (let x = 0; x < dw; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let j = rows.first[i]; j < rows.first[i + 1]; j++) {
      const o = ((rows.at[j] - lo) * dw + x) * 4, k = rows.share[j];
      r += across[o] * k; g += across[o + 1] * k; b += across[o + 2] * k; a += across[o + 3] * k;
    }
    const o = (i * dw + x) * 4;
    if (a > 0) { out[o] = Math.round(r / a); out[o + 1] = Math.round(g / a); out[o + 2] = Math.round(b / a); }
    out[o + 3] = Math.min(255, Math.round(a));
  }
  return out;
}

// An image of w×h pixels on the screen, as large as `size` says (PlaceSize) – unless given, one larger than the
// screen is fitted into it and every other is as it is. Around it are transparent pixels, which show the back area
// colour. An image shown by a whole number of pixels for each of its own (1: as it is) keeps its pixels, each a
// square of that many; it is put in the middle on the tiles' grid – its left and top a multiple of 8 from the
// screen's, so that tiles it is drawn in stay tiles – and where it is larger than the screen its middle is shown.
// Scaled by another number it is in the middle to the pixel, and its pixels are made as `sharp` says. Nothing is
// refused: every image gives a screen.
export function placeImage(rgba: Uint8Array | Uint8ClampedArray, w: number, h: number, opts: PlaceOptions = {}): Placed {
  if (!(w > 0 && h > 0) || rgba.length !== w * h * 4) throw new Error('No image');
  const size = opts.size ?? (w > REDUCE_W || h > REDUCE_H ? 'fit' : 1), out = new Uint8Array(REDUCE_W * REDUCE_H * 4);
  const scale = size === 'fit' ? Math.min(REDUCE_W / w, REDUCE_H / h) : size === 'fill' ? Math.max(REDUCE_W / w, REDUCE_H / h) : Math.max(1, Math.floor(size));
  if (Number.isInteger(scale)) {
    const fw = w * scale, fh = h * scale, dw = Math.min(fw, REDUCE_W), dh = Math.min(fh, REDUCE_H);
    // (of the image at this size: what is left of and above the screen)
    const ox = (fw - dw) >> 1, oy = (fh - dh) >> 1, x = ((REDUCE_W - dw) >> 4) << 3, y = ((REDUCE_H - dh) >> 4) << 3;
    if (scale === 1) for (let row = 0; row < dh; row++) out.set(rgba.subarray(((oy + row) * w + ox) * 4, ((oy + row) * w + ox + dw) * 4), ((y + row) * REDUCE_W + x) * 4);
    else for (let row = 0; row < dh; row++) for (let col = 0; col < dw; col++) {
      const s = (Math.floor((oy + row) / scale) * w + Math.floor((ox + col) / scale)) * 4, d = ((y + row) * REDUCE_W + x + col) * 4;
      out[d] = rgba[s]; out[d + 1] = rgba[s + 1]; out[d + 2] = rgba[s + 2]; out[d + 3] = rgba[s + 3];
    }
    return { rgba: out, x, y, w: dw, h: dh, scale, cutW: w - Math.ceil((ox + dw) / scale) + Math.floor(ox / scale), cutH: h - Math.ceil((oy + dh) / scale) + Math.floor(oy / scale), resampled: false };
  }
  // the image's part that is shown (all of it, or the screen's proportions of its middle) and where
  const dw = Math.max(1, Math.min(REDUCE_W, Math.round(w * scale))), dh = Math.max(1, Math.min(REDUCE_H, Math.round(h * scale)));
  const sw = Math.min(w, REDUCE_W / scale), sh = Math.min(h, REDUCE_H / scale), x = (REDUCE_W - dw) >> 1, y = (REDUCE_H - dh) >> 1;
  const px = resample(rgba, w, h, (w - sw) / 2, (h - sh) / 2, sw, sh, dw, dh, !!opts.sharp);
  for (let row = 0; row < dh; row++) out.set(px.subarray(row * dw * 4, (row + 1) * dw * 4), ((y + row) * REDUCE_W + x) * 4);
  return { rgba: out, x, y, w: dw, h: dh, scale, cutW: Math.round(w - sw), cutH: Math.round(h - sh), resampled: true };
}

// Whether the image has no more than `most` colours (as the file has them, transparent pixels aside): pixel art
// rather than a photograph – what the dialog scales sharply and does not dither unless asked.
export function fewColours(rgba: Uint8Array | Uint8ClampedArray, most = 256): boolean {
  const seen = new Set<number>();
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue;
    seen.add((rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2]);
    if (seen.size > most) return false;
  }
  return true;
}
