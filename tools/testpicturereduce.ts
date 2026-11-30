// An image reduced to a screen of tiles, palettes and a tilemap (picturereduce.ts): an image that fits comes back
// pixel for pixel; one with too many colours comes back within the limits; the same tiles are stored once, flipped
// ones too; a reserved colour is not used; transparent pixels show the back area colour; an image smaller than the
// screen is put in its middle, a larger one fitted into the screen, filling it or cut to its middle, as asked; the
// same image gives the same result; dithered, an image that does not fit is nearer to itself seen from afar,
// within the same limits.
import { smoothFit, reducePicture, reducedFiles, reducedImage, placeImage, fewColours, REDUCE_W as W, REDUCE_H as H, REDUCE_COLS as COLS, REDUCE_ROWS as ROWS, FILE_BYTES, FILE_TILES, WORD, type Reduced } from '../src/core/picturereduce.ts';
import { decodeTile, rgbToSnes } from '../src/core/gfx.ts';

let bad = 0;
const check = (ok: boolean, what: string) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) bad++; };
const same = (a: ArrayLike<number>, b: ArrayLike<number>) => a.length === b.length && Array.from(a).every((x, i) => x === b[i]);
const CELLS = COLS * ROWS, RESERVED = [0x64];

// an image from a colour (15 bit; -1: transparent) per pixel; `low`: bits below the 15 (the rounding drops them)
function image(of: (x: number, y: number) => number, low = 0): Uint8Array {
  const out = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = of(x, y), i = (y * W + x) * 4;
    if (c < 0) continue;
    out[i] = ((c & 31) << 3) | low; out[i + 1] = (((c >> 5) & 31) << 3) | low; out[i + 2] = (((c >> 10) & 31) << 3) | low; out[i + 3] = 255;
  }
  return out;
}
// the image's colours rounded to 15 bits, transparent pixels as `back`
const rounded = (rgba: Uint8Array, back: number) => Uint16Array.from({ length: W * H }, (_, i) => (rgba[i * 4 + 3] < 128 ? back : rgbToSnes(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2])));
const differing = (a: ArrayLike<number>, b: ArrayLike<number>) => Array.from(a).reduce((n: number, x, i) => n + (x !== b[i] ? 1 : 0), 0);
// a number from a seed (the same every run)
const rnd = (seed: number) => () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 8;

// what every result keeps to: the palettes' transparent colours and the reserved ones unused, the tilemap's tiles
// stored, every stored tile used and another than every other with every flip, the files the tiles; and the screen it
// shows, drawn here from the files as a PPU would
function within(r: Reduced, what: string): Uint16Array {
  const tiles = r.tiles.length / 64, files = reducedFiles(r);
  check(r.palette.length === 128 && r.tilemap.length === CELLS && tiles >= 1 && tiles <= CELLS && r.counts.tiles === tiles, `${what}: ${tiles} tiles of at most ${CELLS}`);
  check(files.length === Math.ceil(tiles / FILE_TILES) && files.length <= 7 && files.every((f) => f.length === FILE_BYTES) && r.counts.files === files.length, `${what}: ${files.length} graphics files of 128 tiles, at most 7`);
  const used = new Set<number>(), usedTiles = new Set<number>(), out = new Uint16Array(W * H), pix = new Uint8Array(64);
  for (let t = 0; t < CELLS; t++) {
    const e = r.tilemap[t], n = e & WORD.tile, pal = (e >> WORD.paletteShift) & 7;
    usedTiles.add(n);
    decodeTile(files[Math.floor(n / FILE_TILES)], (n % FILE_TILES) * 32, 4, pix);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const v = pix[(e & WORD.flipY ? 7 - y : y) * 8 + (e & WORD.flipX ? 7 - x : x)];
      if (v) used.add(pal * 16 + v);
      out[((Math.floor(t / COLS)) * 8 + y) * W + (t % COLS) * 8 + x] = r.palette[v ? pal * 16 + v : 0];
    }
  }
  check([...usedTiles].every((n) => n < tiles) && usedTiles.size === tiles && r.tilemap.every((e) => !(e & 0x2000)), `${what}: the tilemap's tiles are the stored ones, each used`);
  check(RESERVED.every((c) => !used.has(c) && r.palette[c] === 0), `${what}: the reserved colour $64 is not used`);
  check(same(out, reducedImage(r)), `${what}: the screen from the files is the screen from the tiles`);
  const keys = new Set<string>();
  let twice = 0;
  for (let n = 0; n < tiles; n++) {
    const t = r.tiles.subarray(n * 64, n * 64 + 64), mine = new Set<string>();
    for (const f of [0, 1, 2, 3]) mine.add(Array.from({ length: 64 }, (_, i) => t[((f & 2 ? 7 - (i >> 3) : i >> 3) << 3) | (f & 1 ? 7 - (i & 7) : i & 7)]).join(','));
    for (const k of mine) { if (keys.has(k)) twice++; keys.add(k); }
  }
  check(twice === 0, `${what}: no tile is stored twice, flipped or not (${twice})`);
  check(r.counts.used === new Set(out).size && r.counts.used <= 1 + 8 * 15 - RESERVED.length, `${what}: ${r.counts.used} colours shown`);
  return out;
}

{
  // an image that fits: 8 palettes of 15 colours (the one with the reserved colour: 14), every tile of one palette,
  // with all its colours and the back area colour; every tile another
  const colour = (p: number, i: number) => ((p * 4 + 1) | ((i * 2 + 1) << 5) | (((p * 7 + i * 3) & 31) << 10)), BACK = 0x7fff;
  const next = rnd(7);
  const picks = Array.from({ length: CELLS * 64 }, () => next());
  const sizes = [15, 15, 14, 15, 15, 15, 15, 15];
  const rgba = image((x, y) => {
    const t = (y >> 3) * COLS + (x >> 3), p = t % 8, i = (y & 7) * 8 + (x & 7);
    if (i < sizes[p]) return colour(p, i); // (each tile has every colour of its palette)
    const k = picks[t * 64 + i] % (sizes[p] + 4);
    return k >= sizes[p] ? BACK : colour(p, k);
  }, 5);
  const src = rounded(rgba, BACK), r = reducePicture(rgba, { reserved: RESERVED });
  const out = within(r, 'an image that fits');
  check(r.exact && differing(out, src) === 0, `an image that fits comes back pixel for pixel (${differing(out, src)} pixels differ)`);
  check(r.palette[0] === BACK, 'the back area colour is its most frequent colour');
  check(r.counts.colours === 120 && r.counts.fileColours === 120 && r.counts.used === 120 && r.counts.palettes === 8 && r.counts.coloursChanged === 0 && r.counts.pixelsChanged === 0 && r.counts.tilesChanged === 0,
    `its counts: ${r.counts.colours} colours, ${r.counts.palettes} palettes, nothing changed`);
  check(r.counts.tiles === CELLS && r.counts.files === 7, `every tile another: ${r.counts.tiles} tiles in ${r.counts.files} files`);
  const again = reducePicture(rgba, { reserved: RESERVED });
  check(same(again.palette, r.palette) && same(again.tiles, r.tiles) && same(again.tilemap, r.tilemap), 'the same image gives the same result');
  // without a reserved colour the 14 need not be: a palette of 15 more
  const rgba15 = image((x, y) => { const t = (y >> 3) * COLS + (x >> 3), p = t % 8, i = (y & 7) * 8 + (x & 7); return i < 15 ? colour(p, i) : BACK; });
  const r15 = reducePicture(rgba15), r15r = reducePicture(rgba15, { reserved: RESERVED });
  check(r15.exact && r15.counts.used === 121, 'nothing reserved: 8 palettes of 15 colours fit');
  check(!r15r.exact && r15r.counts.used <= 120 && r15r.counts.pixelsChanged > 0 && r15r.counts.pixelsChanged <= CELLS / 8 * 4, `with the reserved colour one palette holds 14: ${r15r.counts.pixelsChanged} pixels of ${r15r.counts.tilesChanged} tiles changed`);
  within(r15r, '8 palettes of 15 with a colour reserved');
  // a back area colour given
  const rb = reducePicture(rgba, { reserved: RESERVED, back: 0x0000 });
  check(rb.palette[0] === 0 && !rb.exact, 'a back area colour given is colour 0 (the image\'s own then needs a palette entry: it no longer fits)');
}

{
  // the same tiles once, flipped ones too
  const shape = (x: number, y: number) => (x + y * 2 < 9 ? 0x001f : x > 5 ? 0x03e0 : 0x7c00); // (no mirror image of itself)
  const rgba = image((x, y) => {
    const cx = x >> 3, cy = y >> 3, fx = cx & 1, fy = cy & 1;
    if (cy >= 20) return 0x0000; // empty tiles
    if (cy >= 16) return 0x7fff; // tiles of one colour: their own mirror images
    return shape(fx ? 7 - (x & 7) : x & 7, fy ? 7 - (y & 7) : y & 7);
  });
  const r = reducePicture(rgba, { reserved: RESERVED }), out = within(r, 'flipped tiles');
  check(r.exact && differing(out, rounded(rgba, 0)) === 0, 'an image of one tile with every flip comes back pixel for pixel');
  check(r.counts.tiles === 3, `it stores the tile once, with the one of one colour and the empty one: ${r.counts.tiles} tiles`);
  const flips = new Set(Array.from(r.tilemap.subarray(0, 16 * COLS), (e) => e & (WORD.flipX | WORD.flipY)));
  check(flips.size === 4 && new Set(Array.from(r.tilemap.subarray(0, 16 * COLS), (e) => e & WORD.tile)).size === 1, 'the tilemap has it with the four flips');
  check(r.tilemap.subarray(16 * COLS).every((e) => !(e & (WORD.flipX | WORD.flipY))), 'a tile that is its own mirror image is not flipped');
  // the same shape in other colours of another palette: the same tile
  const rgba2 = image((x, y) => {
    const many = (y >> 3) >= 14, c = shape(x & 7, y & 7);
    if (!many) return c;
    return c === 0x001f ? 0x0010 : c === 0x03e0 ? 0x0200 : 0x4000;
  });
  const r2 = reducePicture(rgba2, { reserved: RESERVED });
  check(r2.exact && r2.counts.used === 6, 'two halves in other colours');
  console.log(`     (${r2.counts.tiles} tiles, ${r2.counts.palettes} palettes for them)`);
}

{
  // an image with too many colours: within the limits, and near the image
  const rgba = image((x, y) => {
    const r = Math.round(x / 255 * 31), g = Math.round(y / 223 * 31), b = Math.round((Math.sin(x / 23) * Math.cos(y / 17) + 1) * 15.5);
    return r | (g << 5) | (b << 10);
  }, 3);
  const src = rounded(rgba, 0), t0 = performance.now(), r = reducePicture(rgba, { reserved: RESERVED }), ms = performance.now() - t0;
  const out = within(r, 'an image of too many colours');
  check(r.counts.colours > 2000 && !r.exact && r.counts.used <= 120, `${r.counts.colours} colours come back as ${r.counts.used}`);
  check(r.counts.pixelsChanged === differing(out, src) && r.counts.pixelsChanged > 0 && r.counts.tilesChanged > 0 && r.counts.tilesChanged <= CELLS && r.counts.coloursChanged > 0 && r.counts.coloursChanged <= r.counts.colours,
    `it says what changed: ${r.counts.pixelsChanged} pixels, ${r.counts.tilesChanged} tiles, ${r.counts.coloursChanged} colours`);
  let err = 0, worst = 0;
  for (let i = 0; i < src.length; i++) for (const sh of [0, 5, 10]) { const d = Math.abs(((src[i] >> sh) & 31) - ((out[i] >> sh) & 31)); err += d; if (d > worst) worst = d; }
  const mean = err / (src.length * 3);
  check(mean < 1.5 && worst <= 12, `near the image: a channel is ${mean.toFixed(2)} of 31 off in the mean, ${worst} at most`);
  check(r.counts.palettes === 8, 'it uses the 8 palettes');
  check(ms < 5000, `in ${Math.round(ms)} ms`);
  const again = reducePicture(rgba, { reserved: RESERVED });
  check(same(again.palette, r.palette) && same(again.tiles, r.tiles) && same(again.tilemap, r.tilemap), 'the same image gives the same result');

  // an image that fits but for a part: the rest stays as it is
  const part = image((x, y) => {
    if (x >= 64 && x < 128 && y >= 64 && y < 128) return (x & 31) | ((y & 31) << 5) | (((x + y) & 31) << 10);
    return [0x0000, 0x001f, 0x03e0, 0x7c00][((x >> 4) + (y >> 4)) & 3];
  });
  const rp = reducePicture(part, { reserved: RESERVED }), op = within(rp, 'an image that fits but for a part'), sp = rounded(part, 0);
  let outside = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!(x >= 64 && x < 128 && y >= 64 && y < 128) && op[y * W + x] !== sp[y * W + x]) outside++;
  check(!rp.exact && outside === 0 && rp.counts.tilesChanged <= 64, `only the part that does not fit is changed: ${rp.counts.tilesChanged} tiles (${outside} pixels beside it)`);
}

{
  // transparent pixels: the back area colour
  const rgba = image((x, y) => ((x - 128) ** 2 + (y - 112) ** 2 < 60 * 60 ? ((x >> 3) & 1 ? 0x001f : 0x7fff) : -1));
  rgba[3] = 100; rgba[0] = 255; // (less than half there: transparent)
  const r = reducePicture(rgba, { reserved: RESERVED }), out = within(r, 'an image with transparent pixels');
  check(r.counts.transparent > 10000 && r.exact, `${r.counts.transparent} transparent pixels`);
  const back = r.palette[0];
  check((back === 0x001f || back === 0x7fff) && out[0] === back && out[W * H - 1] === back && differing(out, rounded(rgba, back)) === 0, 'they show the back area colour: the most frequent of the image\'s colours');
  const rb = reducePicture(rgba, { reserved: RESERVED, back: 0x1234 }), ob = reducedImage(rb);
  check(rb.palette[0] === 0x1234 && ob[0] === 0x1234 && rb.exact && differing(ob, rounded(rgba, 0x1234)) === 0, 'or the one given');
  // nothing but transparent pixels
  const none = reducePicture(new Uint8Array(W * H * 4), { reserved: RESERVED });
  check(none.counts.tiles === 1 && none.counts.used === 1 && none.palette[0] === 0 && none.exact, 'an image of nothing: one empty tile on black');
}

{
  // other sizes
  const small = new Uint8Array(100 * 60 * 4).fill(255);
  const p = placeImage(small, 100, 60);
  check(p.x === 72 && p.y === 80 && p.rgba.length === W * H * 4, `a smaller image is put in the middle, on the tiles' grid: at ${p.x}, ${p.y}`);
  let inside = 0, outside = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const a = p.rgba[(y * W + x) * 4 + 3]; if (x >= 72 && x < 172 && y >= 80 && y < 140) inside += a === 255 ? 1 : 0; else outside += a; }
  check(inside === 6000 && outside === 0, 'with transparent pixels around it');
  const full = new Uint8Array(W * H * 4).fill(9);
  check(same(placeImage(full, W, H).rgba, full), 'one of the screen\'s size as it is');
  let threw = '';
  threw = '';
  try { reducePicture(new Uint8Array(16)); } catch (e) { threw = String(e instanceof Error ? e.message : e); }
  check(threw !== '', `the reduction takes a screen: ${threw}`);
}

{
  // an image larger than the screen (#576), and a smaller one shown larger
  // an image of w×h from a colour (r, g, b, a) per pixel
  const img = (w: number, h: number, of: (x: number, y: number) => number[]) => {
    const out = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.set(of(x, y), (y * w + x) * 4);
    return out;
  };
  const at = (p: { rgba: Uint8Array }, x: number, y: number) => Array.from(p.rgba.subarray((y * W + x) * 4, (y * W + x) * 4 + 4));
  const eq = (a: number[], b: number[]) => a.every((v, i) => v === b[i]);
  // the rectangle of pixels that are there (alpha), and whether nothing is beside it
  const box = (p: { rgba: Uint8Array; x: number; y: number; w: number; h: number }) => {
    let wrong = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const inside = x >= p.x && x < p.x + p.w && y >= p.y && y < p.y + p.h; if ((p.rgba[(y * W + x) * 4 + 3] === 255) !== inside) wrong++; }
    return wrong === 0;
  };
  const cell = (x: number, y: number) => [(x * 37 + y * 11) & 255, (x * 5 + y * 91) & 255, (x * 17 + y * 3) & 255, 255];

  // pixel art drawn twice as large: fitted, it is the art again, pixel for pixel – however it is scaled
  const art = img(W, H, cell), twice = img(W * 2, H * 2, (x, y) => cell(x >> 1, y >> 1));
  for (const sharp of [false, true]) {
    const p = placeImage(twice, W * 2, H * 2, { sharp });
    check(same(p.rgba, art) && p.x === 0 && p.y === 0 && p.w === W && p.h === H && p.scale === 0.5 && p.cutW === 0 && p.cutH === 0, `an image of twice the screen is fitted to it, ${sharp ? 'sharply' : 'by the mean'}: its pixels of 2×2 are the screen's pixels again`);
  }
  check(same(placeImage(twice, W * 2, H * 2, { size: 'fill' }).rgba, art), 'filling the screen is the same for an image of the screen\'s proportions');
  const third = img(W * 3, H * 3, (x, y) => cell(Math.floor(x / 3), Math.floor(y / 3)));
  check(same(placeImage(third, W * 3, H * 3).rgba, art) && same(placeImage(third, W * 3, H * 3, { sharp: true }).rgba, art), 'three times the screen as well');
  // the mean of the pixels a pixel covers; sharply, one of them
  const mix = img(W * 2, H * 2, (x, y) => [(x & 1) * 100, (y & 1) * 200, 40, 255]);
  const pm = placeImage(mix, W * 2, H * 2), ps = placeImage(mix, W * 2, H * 2, { sharp: true });
  check(eq(at(pm, 9, 9), [50, 100, 40, 255]) && eq(at(ps, 9, 9), [100, 200, 40, 255]), `scaled by the mean a pixel is the mean of the four it covers (${at(pm, 9, 9)}), sharply the one at its middle (${at(ps, 9, 9)})`);
  check(new Set(Array.from({ length: W * H }, (_, i) => ps.rgba[i * 4] | (ps.rgba[i * 4 + 1] << 8))).size === 1 && pm.resampled && ps.resampled, 'sharply scaled it has only colours the image has');

  // the proportions are kept: a wide image has the back area colour above and below, a tall one beside it
  const wide = placeImage(img(1024, 512, cell), 1024, 512);
  check(wide.w === 256 && wide.h === 128 && wide.x === 0 && wide.y === 48 && box(wide) && wide.scale === 0.25, `a wide image (1024×512) fitted: ${wide.w}×${wide.h} at ${wide.x}, ${wide.y}, transparent above and below`);
  const tall = placeImage(img(300, 900, cell), 300, 900);
  check(tall.h === 224 && tall.w === 75 && tall.x === 90 && tall.y === 0 && box(tall) && tall.cutW === 0 && tall.cutH === 0, `a tall one (300×900): ${tall.w}×${tall.h} at ${tall.x}, ${tall.y}, in the middle`);
  const photo = placeImage(img(1024, 768, cell), 1024, 768);
  check(photo.w === 256 && photo.h === 192 && photo.y === 16 && box(photo), `one of 4:3 (1024×768): ${photo.w}×${photo.h}`);
  const little = placeImage(img(257, 224, cell), 257, 224);
  check(little.w === 256 && little.h === 223 && box(little), `one a pixel too wide (257×224) is fitted too: ${little.w}×${little.h}`);
  // filling the screen: the screen is full, the image's sides cut by the same on both
  const marked = img(1024, 512, (x) => [x < 512 ? 200 : 0, x < 512 ? 0 : 200, 0, 255]);
  const fill = placeImage(marked, 1024, 512, { size: 'fill' });
  check(fill.w === W && fill.h === H && fill.x === 0 && fill.y === 0 && box(fill) && fill.cutW === 439 && fill.cutH === 0, `the wide one filling the screen: ${fill.cutW} of its 1024 columns cut`);
  check(eq(at(fill, 127, 100), [200, 0, 0, 255]) && eq(at(fill, 128, 100), [0, 200, 0, 255]), 'its middle is the screen\'s middle');
  const fillTall = placeImage(img(300, 900, cell), 300, 900, { size: 'fill' });
  check(box(fillTall) && fillTall.w === W && fillTall.h === H && fillTall.cutW === 0 && fillTall.cutH === 638, `the tall one: ${fillTall.cutH} of its 900 rows cut`);
  // as it is: the middle of a larger image, its own pixels
  const big = img(300, 240, cell), cut = placeImage(big, 300, 240, { size: 1 });
  let off = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!eq(at(cut, x, y), cell(x + 22, y + 8))) off++;
  check(off === 0 && cut.cutW === 44 && cut.cutH === 16 && !cut.resampled && cut.scale === 1, `as it is, a larger image's middle is shown (300×240: ${cut.cutW} columns and ${cut.cutH} rows cut)`);
  const strip = placeImage(img(400, 100, cell), 400, 100, { size: 1 });
  check(strip.w === 256 && strip.h === 100 && strip.x === 0 && strip.y === 56 && box(strip) && eq(at(strip, 0, 56), cell(72, 0)), 'one larger one way only is cut that way and in the middle the other, on the tiles\' grid');
  // a smaller image shown larger: every pixel a square, in the middle on the tiles' grid
  const tiny = img(100, 60, cell), x2 = placeImage(tiny, 100, 60, { size: 2 });
  off = 0;
  for (let y = 0; y < 120; y++) for (let x = 0; x < 200; x++) if (!eq(at(x2, 24 + x, 48 + y), cell(x >> 1, y >> 1))) off++;
  check(off === 0 && x2.x === 24 && x2.y === 48 && x2.w === 200 && x2.h === 120 && box(x2) && !x2.resampled, `a smaller image twice as large: every pixel 2×2, at ${x2.x}, ${x2.y}`);
  const x3 = placeImage(tiny, 100, 60, { size: 3 });
  check(x3.w === 256 && x3.h === 180 && x3.cutW === 14 && eq(at(x3, 0, x3.y), cell(7, 0)) && eq(at(x3, 1, x3.y), cell(7, 0)) && eq(at(x3, 2, x3.y), cell(8, 0)), `three times as large it is wider than the screen: its middle (${x3.cutW} columns cut)`);
  const up = placeImage(tiny, 100, 60, { size: 'fit' });
  check(up.w === 256 && up.h === 154 && box(up) && up.resampled, `fitted, a smaller image is scaled up: ${up.w}×${up.h}`);
  const half = placeImage(img(128, 112, cell), 128, 112, { size: 'fit' });
  check(!half.resampled && half.scale === 2 && eq(at(half, 3, 3), cell(1, 1)), 'by a whole number where that fits: its pixels kept');
  // transparent pixels stay out of the mean
  const holes = img(W * 2, H * 2, (x, y) => (x & 1 ? [255, 0, 0, 0] : [10, 20, 30, 255]));
  const ph = placeImage(holes, W * 2, H * 2);
  check(eq(at(ph, 5, 5).slice(0, 3), [10, 20, 30]) && at(ph, 5, 5)[3] === 128, 'a transparent pixel\'s colour is in no mean');
  // the same again; few colours or many
  const again = placeImage(img(1000, 700, cell), 1000, 700), again2 = placeImage(img(1000, 700, cell), 1000, 700);
  check(same(again.rgba, again2.rgba), 'the same image is scaled the same');
  check(fewColours(marked) && !fewColours(img(64, 64, cell)) && fewColours(img(16, 16, cell)), 'an image of few colours is told from one of many');
  // a placed image is a screen: reduced like any
  const r = reducePicture(photo.rgba, { reserved: RESERVED, back: 0 });
  within(r, 'a fitted image of 4:3');
  check(reducedImage(r).subarray(0, 16 * W).every((c) => c === 0), 'the back area colour above it');
}

{
  // dithering (#575): within the same limits, the same every time, nearer to the image seen from afar, and not at
  // all for an image that fits
  // how far the screen is from the image where 4×4 pixels are seen as one: the mean difference of a channel (of 31)
  const afar = (rgba: Uint8Array, out: Uint16Array): number => {
    let e = 0, n = 0;
    for (let by = 0; by < H; by += 4) for (let bx = 0; bx < W; bx += 4) for (let k = 0; k < 3; k++) {
      let a = 0, b = 0;
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { const i = (by + y) * W + bx + x; a += rgba[i * 4 + k] * 31 / 255; b += (out[i] >> (k * 5)) & 31; }
      e += Math.abs(a - b) / 16; n++;
    }
    return e / n;
  };
  const full = (of: (x: number, y: number) => number[]) => { const out = new Uint8Array(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) out.set([...of(x, y).map((v) => Math.max(0, Math.min(255, Math.round(v)))), 255], (y * W + x) * 4); return out; };
  // a smooth gradient as a photograph has them (a sky), with all of a file's 24 bits; and one of every hue
  const sky = full((x, y) => [30 + x * 0.25 + y * 0.35, 50 + x * 0.1 + y * 0.6, 120 + y * 0.5 - x * 0.15 + 20 * Math.sin(x / 40)]);
  const hues = full((x, y) => [x, y * 255 / 223, (Math.sin(x / 23) * Math.cos(y / 17) + 1) * 127.5]);
  for (const [name, rgba] of [['a sky', sky], ['every hue', hues]] as [string, Uint8Array][]) {
    const none = reducePicture(rgba, { reserved: RESERVED, back: 0 }), plain = within(none, `${name}, not dithered`);
    check(!none.exact && none.dither === 'none', `${name} does not fit (${none.counts.colours} colours)`);
    const e0 = afar(rgba, plain);
    for (const dither of ['ordered', 'diffusion'] as const) {
      const t0 = performance.now(), r = reducePicture(rgba, { reserved: RESERVED, back: 0, dither }), ms = performance.now() - t0;
      const out = within(r, `${name}, ${dither}`), e = afar(rgba, out);
      // (#586) the palettes are made for the dithering – other ones than without –, the same for both ditherings
      const other = reducePicture(rgba, { reserved: RESERVED, back: 0, dither: dither === 'ordered' ? 'diffusion' : 'ordered' });
      check(r.dither === dither && same(r.palette, other.palette) && Array.from(r.tilemap).every((w, t) => ((w >> WORD.paletteShift) & 7) === ((other.tilemap[t] >> WORD.paletteShift) & 7)) && !same(r.palette, none.palette), `${name}, ${dither}: the palettes and each tile's palette are made for dithering – the same for both ditherings, not the undithered image's`);
      check(e < e0, `${name}, ${dither}: nearer to the image seen from afar – a channel ${e.toFixed(3)} of 31 off instead of ${e0.toFixed(3)}`);
      check(r.counts.tiles >= none.counts.tiles && r.counts.tiles <= CELLS, `${name}, ${dither}: ${r.counts.tiles} tiles instead of ${none.counts.tiles}, in ${r.counts.files} files`);
      const again = reducePicture(rgba, { reserved: RESERVED, back: 0, dither });
      check(same(again.palette, r.palette) && same(again.tiles, r.tiles) && same(again.tilemap, r.tilemap), `${name}, ${dither}: the same result twice (${Math.round(ms)} ms)`);
      // (with the palettes of the undithered image it was 0.69 of it ordered and 0.67 diffused)
      if (name === 'a sky') check(e < e0 * (dither === 'ordered' ? 0.68 : 0.62), `a sky, ${dither}: by a third and more (${(e / e0).toFixed(2)} of it)`);
    }
  }
  // an image that fits with colours of 15 bits only – pixel art – is not touched, whatever is asked: there is nothing
  // to spread. Its channels as the screen shows 5 bits (0, 8 … 247, 255), or the 5 bits with nothing below (0, 8 … 248)
  const x8 = (v: number) => (v << 3) | (v >> 2);
  const artOf = (to: (v: number) => number) => full((x, y) => { const k = ((x >> 3) + (y >> 3) * 3) % 8, i = (x + y * 5) % 12; return [to(k * 4 + 1), to(i * 2 + 3), to((k * 11 + i * 17) % 32)]; });
  for (const [name, art] of [['as the screen shows them', artOf(x8)], ['as multiples of 8', artOf((v) => v << 3)]] as [string, Uint8Array][]) {
    const f0 = reducePicture(art, { reserved: RESERVED });
    check(f0.fits && f0.exact && f0.counts.between === 0, `pixel art, its colours of 15 bits ${name}, fits and has no colour between`);
    for (const dither of ['ordered', 'diffusion'] as const) {
      const f = reducePicture(art, { reserved: RESERVED, dither });
      check(f.fits && f.exact && f.dither === 'none' && same(f.tiles, f0.tiles) && same(f.tilemap, f0.tilemap) && same(f.palette, f0.palette) && differing(reducedImage(f), rounded(art, 0)) === 0, `it is not dithered (${dither} asked): every pixel its colour`);
    }
  }
  // (#585) an image that fits with colours between those of 15 bits: pixel for pixel unless dithering is asked for –
  // then dithered in the palettes it fits in, which spreads what the rounding drops. A dark gradient: 9 greys of 15
  // bits, 65 in the file
  const dusk = full((x) => [x / 4, x / 4, x / 4]);
  const d0 = reducePicture(dusk, { reserved: RESERVED, back: 0 }), dPlain = within(d0, 'a dark gradient that fits');
  check(d0.fits && d0.exact && d0.dither === 'none' && d0.counts.between > 50000 && differing(dPlain, rounded(dusk, 0)) === 0, `a dark gradient fits (${d0.counts.fileColours} colours in the file, ${d0.counts.colours} of 15 bits) and comes back pixel for pixel where no dithering is asked`);
  // (told from pixel art by the file's several colours for each of 15 bits: what the dialog dithers to begin with)
  check(smoothFit(d0), 'it is a smooth image that fits');
  const de0 = afar(dusk, dPlain);
  for (const dither of ['ordered', 'diffusion'] as const) {
    const r = reducePicture(dusk, { reserved: RESERVED, back: 0, dither }), out = within(r, `the dark gradient, ${dither}`), e = afar(dusk, out);
    check(r.fits && !r.exact && r.dither === dither && same(r.palette, d0.palette) && r.counts.used === d0.counts.used, `the dark gradient, ${dither}: dithered in the palettes it fits in, with no colour more`);
    check(e < de0 * 0.5, `the dark gradient, ${dither}: its steps of 15 bits go – a channel ${e.toFixed(3)} of 31 off seen from afar instead of ${de0.toFixed(3)}`);
    let far = 0;
    for (let i = 0; i < W * H; i++) if (Math.abs((out[i] & 31) - (dPlain[i] & 31)) > 1) far++;
    check(far === 0, `the dark gradient, ${dither}: every pixel its own grey or the one beside it (${far} are not)`);
    const again = reducePicture(dusk, { reserved: RESERVED, back: 0, dither });
    check(same(again.tiles, r.tiles) && same(again.tilemap, r.tilemap), `the dark gradient, ${dither}: the same result twice`);
  }
  // colours with low bits of every kind that fit: not touched by default, and counted as between
  const fitting = full((x, y) => { const k = ((x >> 3) + (y >> 3) * 3) % 8, i = (x + y * 5) % 12; return [k * 30 + 7, i * 20 + 3, (k * 11 + i * 17) % 256]; });
  const f0 = reducePicture(fitting, { reserved: RESERVED });
  check(f0.fits && f0.exact && f0.dither === 'none' && f0.counts.between > 0 && differing(reducedImage(f0), rounded(fitting, 0)) === 0, 'an image that fits is taken pixel for pixel where no dithering is asked, whatever its low bits');
  check(!smoothFit(f0) && !smoothFit(reducePicture(artOf(x8), { reserved: RESERVED })) && !smoothFit(reducePicture(sky, { reserved: RESERVED })), 'pixel art, whatever its low bits, is no smooth image that fits – nor is an image that does not fit');
  // an image of multiples of 8 that does not fit is dithered by its 5 bits (248 is the brightest, not a little less):
  // the same result as the same image written as the screen shows the 5 bits
  const manyOf = (to: (v: number) => number) => full((x, y) => [to(x >> 3), to(Math.floor(y * 31 / 223)), to(((x + y) >> 2) & 31)]);
  for (const dither of ['ordered', 'diffusion'] as const) {
    const c8 = reducePicture(manyOf((v) => v << 3), { reserved: RESERVED, back: 0, dither }), cs = reducePicture(manyOf(x8), { reserved: RESERVED, back: 0, dither });
    within(c8, `multiples of 8 that do not fit, ${dither}`);
    check(!c8.fits && c8.dither === dither && c8.counts.between === 0 && same(c8.palette, cs.palette) && same(c8.tiles, cs.tiles) && same(c8.tilemap, cs.tilemap), `multiples of 8 that do not fit, ${dither}: dithered as the same colours written as the screen shows them`);
  }
  // transparent pixels stay the back area colour, also beside pixels that lose
  const holed = hues.slice();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if ((x + y) % 7 === 0 || x < 20) holed[(y * W + x) * 4 + 3] = 0;
  for (const dither of ['ordered', 'diffusion'] as const) {
    const r = reducePicture(holed, { reserved: RESERVED, back: 0x1234, dither }), out = within(r, `transparent pixels, ${dither}`);
    let wrong = 0;
    for (let i = 0; i < W * H; i++) if (holed[i * 4 + 3] === 0 && out[i] !== 0x1234) wrong++;
    check(wrong === 0 && r.dither === dither, `${dither}: a transparent pixel is the back area colour (${wrong} are not)`);
  }
  // a pixel is never a colour far from its nearest (more than 12 of 31 in a channel from what it is undithered)
  const flat = full((x, y) => ((x >> 5) + (y >> 5)) % 2 ? [x, y, 200 - x / 2] : [96, 96, 96]);
  for (const dither of ['ordered', 'diffusion'] as const) {
    const r = reducePicture(flat, { reserved: RESERVED, back: 0, dither }), out = reducedImage(r), plain = reducedImage(reducePicture(flat, { reserved: RESERVED, back: 0 }));
    let far = 0;
    for (let i = 0; i < W * H; i++) { const a = plain[i], b = out[i]; let d = 0; for (const sh of [0, 5, 10]) d = Math.max(d, Math.abs(((a >> sh) & 31) - ((b >> sh) & 31))); if (d > 12) far++; }
    check(far === 0, `${dither}: no pixel is a colour far from the nearest one (${far})`);
  }
}

if (bad) { console.error(`${bad} failed`); process.exit(1); }
console.log('all ok');
