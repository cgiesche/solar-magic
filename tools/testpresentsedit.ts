// What the page of Nintendo Presents' picture does, without the DOM (presentsedit.ts): what the emulated game says of
// the screen is kept and does not depend on the picture's own bytes; a picture to begin with shows what the screen
// showed; a picture put into the machine in place of the ROM's is drawn as the game draws it once written; the
// tilemap's cells on the screen; the brush; a change written.
import { Rom } from '../src/core/rom.ts';
import { LevelEmulator } from '../src/core/levelemu.ts';
import { loadAsar } from '../src/core/asar.ts';
import { importGfxFile } from '../src/core/gfxfiles.ts';
import { snesColorToRGBA } from '../src/core/gfx.ts';
import { gameScreens } from '../src/core/pregame.ts';
import { presentsPicture, writePicture, removePicture, pictureTile, emptyPicture, PIC, PICTURE_COLS, PICTURE_ROWS, PICTURE_COLOURS, PICTURE_FIRST_TILE,
  PICTURE_SLOTS, SLOT_BYTES, SLOT_TILES, pictureDataMask, type PresentsPicture } from '../src/core/presentspicture.ts';
import { keptPictureFit, keptGameWrites, pictureView, pictureCellAt, pictureCellBox, stampPicture, pickPicture, blankPictureTile, newPicture, changePicture, pictureOnlyChange,
  importPicture, importFileNumbers, pictureFiles } from '../src/core/presentsedit.ts';
import { reducePicture, reducedImage, reducedFiles } from '../src/core/picturereduce.ts';
import { gfxBytes, hasGfx } from '../src/core/gfxfiles.ts';
import { picturePatch } from '../src/core/presentspicture.ts';
import { palFileBytes, palFileColours, gradient } from '../src/core/palfile.ts';
import { editorImage } from './fixture.ts';

let bad = 0;
const check = (ok: boolean, what: string) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) bad++; };
const base = await editorImage();
await loadAsar();
const same = (a: ArrayLike<number>, b: ArrayLike<number>) => a.length === b.length && Array.from(a).every((x, i) => x === b[i]);
const differing = (a: Uint32Array, b: Uint32Array) => a.reduce((n, x, i) => n + (x !== b[i] ? 1 : 0), 0);
const presents = (emu: LevelEmulator) => gameScreens(emu).find((s) => s.id === 'presents')!;
const CELLS = PICTURE_COLS * PICTURE_ROWS;

// a graphics file of its own pattern
function file(rom: Rom | null, num: number, seed: number): Uint8Array {
  const d = new Uint8Array(SLOT_BYTES);
  for (let i = 0; i < d.length; i++) d[i] = (i * (seed + 3) * 13 + (i >> 5) * 7 + seed) & 0xff;
  if (rom) importGfxFile(rom, num, d);
  return d;
}
// a picture using slots `used`, every entry another
function picture(used: number[], files: number[], seed: number, logo: boolean): PresentsPicture {
  const pic = emptyPicture();
  used.forEach((k, j) => { pic.slots[k] = files[j]; });
  for (let i = 0; i < PICTURE_COLOURS; i++) pic.palette[i] = (i * 0x0421 * (seed + 1) + 0x1234) & 0x7fff;
  for (let i = 0; i < CELLS; i++) {
    pic.tilemap[i] = pictureTile(used[(i + seed) % used.length], (i * 5 + seed) % SLOT_TILES) | (((i + seed) % 8) << PIC.paletteShift) | (i % 7 === 0 ? PIC.flipX : 0) | (i % 11 === 0 ? PIC.flipY : 0) | (i % 13 === 0 ? PIC.priority : 0);
  }
  pic.logo = logo;
  return pic;
}

{
  // the clean game: what it says of the screen, kept
  const rom = new Rom(base.slice()), emu = new LevelEmulator(rom);
  const fit = keptPictureFit(emu), writes = keptGameWrites(emu);
  check(fit.ok, 'the clean game: a picture can be made');
  check(same(writes.colours, [0x64]), `the game writes one colour of the palette itself while the screen shows: ${writes.colours.map((c) => c.toString(16)).join(', ')}`);
  check(writes.tiles.length > 0 && writes.tiles.every((t) => t < PICTURE_FIRST_TILE), `and tiles of the logo's file, none of a slot's: ${writes.tiles.map((t) => t.toString(16)).join(', ')}`);
  check(keptPictureFit(emu) === fit && keptGameWrites(emu) === writes, 'asked again: the kept results');

  // a picture to begin with: the screen as it was
  const pr = presents(emu), before = pictureView(emu, pr.state);
  check(!before.shows && before.origin.x === 0, 'the clean game shows no picture');
  const blank = blankPictureTile(pr.state.vram as Uint8Array, writes.tiles);
  check(blank < PICTURE_FIRST_TILE && !writes.tiles.includes(blank), `an empty tile of the logo's file that the game does not write: ${blank.toString(16)}`);
  const first = newPicture(emu, pr.state);
  check(first.tilemap.every((e) => e === blank) && first.slots.every((n) => n === emptyPicture().slots[0]) && first.logo && first.palette.some((c) => c !== 0), 'a picture to begin with: no files, every tile the empty one, colours to see tiles in, the logo over it');
  check(first.fadeIn === 0 && first.fadeOut === 0 && first.time === writes.time && writes.time === 0x40, `no fades, and the time the game counts: ${first.time} frames`);
  writePicture(emu, first);
  check(same(presentsPicture(rom)!.tilemap, first.tilemap) && same(presentsPicture(rom)!.palette, first.palette), 'written and read back');
  const pr1 = presents(emu), after = pictureView(emu, pr1.state);
  check(after.shows && differing(before.frame, after.frame) === 0, `with it the screen shows what it showed (${differing(before.frame, after.frame)} pixels differ)`);
  check(after.origin.x === 0 && after.origin.y === 1, `the tilemap's first entry is at the screen's (${after.origin.x}, ${after.origin.y}) in the editor's emulator (#570: a console's line 0)`);
  const fit1 = keptPictureFit(emu);
  check(fit1.ok && same(keptGameWrites(emu).colours, [0x64]) && same(keptGameWrites(emu).tiles, writes.tiles), 'with a picture: one can be written, the game writes what it wrote');

  // the cells
  check(pictureCellAt(after, 0, 0) === null, 'the screen\'s top line is no cell of the picture here (#570)');
  const c0 = pictureCellAt(after, 0, 1), c1 = pictureCellAt(after, 255, 223), c2 = pictureCellAt(after, 17, 9);
  check(!!c0 && c0.x === 0 && c0.y === 0 && !!c1 && c1.x === 31 && c1.y === 27 && !!c2 && c2.x === 2 && c2.y === 1, 'a screen pixel\'s cell');
  check(pictureCellAt(after, 256, 5) === null && pictureCellAt(after, -1, 5) === null && pictureCellAt(after, 5, 224) === null, 'none off the screen');
  const b0 = pictureCellBox(after, { x: 2, y: 1, w: 3, h: 2 }), b1 = pictureCellBox(after, { x: 30, y: 27, w: 4, h: 4 });
  check(!!b0 && same([b0.x, b0.y, b0.w, b0.h], [16, 9, 24, 16]), 'cells\' rectangle on the screen');
  check(!!b1 && same([b1.x, b1.y, b1.w, b1.h], [240, 217, 16, 7]), 'as much of it as the screen shows');

  // a change written: the picture's bytes are not what the kept results read
  file(rom, 0x80, 1);
  const gw = keptGameWrites(emu), gen = rom.gen, mask = pictureDataMask(rom);
  check(pictureOnlyChange(emu, gen, mask), 'nothing changed: nothing but the picture');
  changePicture(emu, (p) => { p.tilemap[5] = pictureTile(2, 9) | PIC.flipX; p.palette[0x21] = 0x1234; });
  check(pictureOnlyChange(emu, gen, mask), 'a stroke and a colour written change the picture\'s bytes only');
  // (what the machine that showed the screen shows with the ROM's picture put is what the game shows now)
  check(differing(pictureView(emu, pr1.state, presentsPicture(rom)).frame, pictureView(emu, presents(emu).state).frame) === 0, 'and the machine from before shows the game\'s picture with them put');
  check(rom.gen > gen && keptGameWrites(emu) === gw && keptPictureFit(emu).ok, 'a stroke and a colour written: what the game writes itself is not asked again for them');
  // the back area colour shows as it is (the screen's colour math adds the fixed colour to it, which the patch leaves black)
  changePicture(emu, (p) => { p.palette[0] = 0x3ce4; });
  const back0 = pictureView(emu, presents(emu).state), put0 = pictureView(emu, pr1.state, presentsPicture(rom));
  check(back0.frame[200 * 256 + 200] === snesColorToRGBA(0x3ce4) && put0.frame[200 * 256 + 200] === snesColorToRGBA(0x3ce4), `the back area colour is the palette's colour 0, in the game and put (${(back0.frame[200 * 256 + 200] >>> 0).toString(16)}, ${(snesColorToRGBA(0x3ce4) >>> 0).toString(16)})`);
  const changed = changePicture(emu, (p) => { p.slots[2] = 0x80; p.logo = false; });
  const back = presentsPicture(rom)!;
  check(back.slots[2] === 0x80 && !back.logo && back.tilemap[5] === (pictureTile(2, 9) | PIC.flipX) && back.palette[0x21] === 0x1234 && same(changed.tilemap, back.tilemap), 'a change of the picture is written');
  check(pictureOnlyChange(emu, gen, mask), 'a slot\'s file and the logo left out too');
  { const g = rom.gen, m = pictureDataMask(rom); file(rom, 0x81, 2); check(!pictureOnlyChange(emu, g, m), 'a graphics file imported is not the picture\'s bytes'); }
  {
    // the timing changes when and how bright the game shows the screen: the game is run again
    const g = rom.gen, m = pictureDataMask(rom);
    changePicture(emu, (p) => { p.fadeIn = 20; p.time = 300; });
    const lit = presents(emu);
    check(!pictureOnlyChange(emu, g, m) && ((lit.state.ppuRegs as Uint8Array)[0x00] & 0x8f) === 0x0f, 'a fade and a time written are not the picture\'s bytes only; the screen reached anew is the lit one');
    changePicture(emu, (p) => { p.fadeIn = 0; p.time = 0x40; });
  }
  check(same(keptGameWrites(emu).colours, gw.colours) && same(keptGameWrites(emu).tiles, gw.tiles), 'with a file in a slot and without the logo the game writes what it wrote');
  let threw = '';
  try { changePicture(emu, (p) => { p.slots[0] = 0x00; }); } catch (e) { threw = String(e instanceof Error ? e.message : e); }
  check(/Slot 1/.test(threw) && presentsPicture(rom)!.slots[0] !== 0, `a file a slot can't take is refused: ${threw}`);

  // without a picture nothing is changed
  removePicture(rom);
  threw = '';
  try { changePicture(emu, () => {}); } catch (e) { threw = String(e instanceof Error ? e.message : e); }
  check(threw !== '' && presentsPicture(rom) === null, `no picture, no change: ${threw}`);
  check(!pictureOnlyChange(emu, gen, mask), 'the picture removed is more than its bytes changed');
}

{
  // a picture put into the machine is drawn as the game draws it once written
  const romA = new Rom(base.slice()), emuA = new LevelEmulator(romA);
  file(romA, 0x80, 1); file(romA, 0x81, 2);
  const a = picture([0, 3], [0x80, 0x81], 0, true);
  writePicture(emuA, a);
  const stateA = presents(emuA).state, viewA = pictureView(emuA, stateA);
  // (the other picture: other slots, another file – one not in A's ROM –, other colours and entries, without the logo)
  const romB = new Rom(base.slice()), emuB = new LevelEmulator(romB);
  file(romB, 0x80, 1); file(romB, 0x81, 2);
  const f82 = file(romB, 0x82, 5);
  const b = picture([1, 6, 4], [0x81, 0x82, 0x80], 3, false);
  writePicture(emuB, b);
  const viewB = pictureView(emuB, presents(emuB).state);
  check(differing(viewA.frame, viewB.frame) > 256 * 100, 'two pictures: two screens');
  const files: (Uint8Array | null)[] = new Array(PICTURE_SLOTS).fill(null);
  files[6] = f82;
  const put = pictureView(emuA, stateA, b, files);
  check(put.shows && differing(put.frame, viewB.frame) === 0, `the other picture in the machine of the first: the screen the game shows with it written (${differing(put.frame, viewB.frame)} pixels differ)`);
  // (a slot without a file keeps what the machine had there: only the slots with one are the game's)
  const slotBytes = (v: { vram: Uint8Array; charBase: number }, k: number) => Array.from({ length: SLOT_BYTES }, (_, i) => v.vram[(v.charBase + pictureTile(k, 0) * 32 + i) & 0xffff]);
  check(put.charBase === viewB.charBase && [1, 6, 4].every((k) => same(slotBytes(put, k), slotBytes(viewB, k))), 'the slots\' files in VRAM as the game has them');
  const again = pictureView(emuA, stateA);
  check(differing(again.frame, viewA.frame) === 0, 'the state is not changed by it');
  // only the tilemap: a stroke
  const stroke = { ...a, tilemap: a.tilemap.slice() };
  check(stampPicture(stroke.tilemap, { w: 2, h: 2, tiles: [pictureTile(3, 1), pictureTile(3, 2) | PIC.flipY, pictureTile(0, 3), pictureTile(0, 4)] }, 10, 10), 'a brush stamped changes entries');
  const romS = new Rom(base.slice()), emuS = new LevelEmulator(romS);
  file(romS, 0x80, 1); file(romS, 0x81, 2);
  writePicture(emuS, stroke);
  const d = differing(pictureView(emuA, stateA, stroke).frame, pictureView(emuS, presents(emuS).state).frame);
  check(d === 0, `a stroke drawn before it is written is the game's picture of it (${d} pixels differ)`);
  // a machine without a picture takes none
  const clean = new LevelEmulator(new Rom(base.slice())), none = pictureView(clean, presents(clean).state, b);
  check(!none.shows, 'a machine that shows no picture is not given one');
}

{
  // the brush
  const map = new Uint16Array(CELLS).fill(7);
  const b = { w: 3, h: 2, tiles: [1, 2, 3, 4, 5, 6] };
  check(stampPicture(map, b, 4, 2) && same([map[2 * 32 + 4], map[2 * 32 + 6], map[3 * 32 + 4], map[3 * 32 + 6]], [1, 3, 4, 6]) && map.filter((e) => e !== 7).length === 6, 'the brush put on the tilemap');
  check(!stampPicture(map, b, 4, 2), 'put again: nothing changed');
  check(stampPicture(map, b, 30, 27) && map[27 * 32 + 30] === 1 && map[27 * 32 + 31] === 2 && map.filter((e) => e !== 7).length === 8, 'at the edge: what of it is on the tilemap');
  const p = pickPicture(map, { x: 4, y: 2, w: 3, h: 2 }), q = pickPicture(map, { x: 30, y: 27, w: 5, h: 5 });
  check(p.w === 3 && p.h === 2 && same(p.tiles, b.tiles), 'cells taken as the brush');
  check(q.w === 2 && q.h === 1 && same(q.tiles, [1, 2]), 'at the edge: the cells there are');
}

{
  // a .pal file and a gradient (the palette editor's, the picture's palette's)
  const colours = Array.from({ length: 256 }, (_, i) => (i * 0x0421 + 7) & 0x7fff), bytes = palFileBytes((i) => colours[i]);
  check(bytes.length === 768 && same(palFileColours(bytes)!, colours), 'a palette as a .pal file and back');
  check(palFileColours(new Uint8Array(100)) === null, 'a file too short is none');
  const g = gradient(0x0000, 0x7fff, 3);
  check(g.length === 3 && g[1] === (16 | (16 << 5) | (16 << 10)) && g[0] < g[1] && g[1] < g[2], 'the colours between two');
}

{
  // a picture from an image (picturereduce.ts): written to the clean game, the game shows the image
  const rom = new Rom(base.slice()), emu = new LevelEmulator(rom), pr = presents(emu);
  const rgba = new Uint8Array(256 * 224 * 4);
  for (let y = 0; y < 224; y++) for (let x = 0; x < 256; x++) {
    const i = (y * 256 + x) * 4;
    rgba[i] = x; rgba[i + 1] = y; rgba[i + 2] = (x * 3 + y * 5) & 0xff; rgba[i + 3] = 255;
  }
  const reserved = keptGameWrites(emu).colours;
  const r = reducePicture(rgba, { reserved }), image = reducedImage(r);
  check(!r.exact && r.counts.files >= 2, `an image of ${r.counts.colours} colours reduced: ${r.counts.used} colours, ${r.counts.tiles} tiles in ${r.counts.files} files`);
  const nums = importFileNumbers(emu, r.counts.files, false);
  check(nums.every((n) => !hasGfx(rom, n)) && new Set(nums).size === nums.length, `its files take free ExGFX numbers: ${nums.map((n) => n.toString(16)).join(', ')}`);
  const done = importPicture(emu, pr.state, r, { logo: false, over: false });
  const pic = presentsPicture(rom)!;
  check(!!picturePatch(rom) && same(done.files, nums) && same(pic.slots.slice(0, nums.length), nums) && pic.slots.slice(nums.length).every((n) => n === emptyPicture().slots[0]) && !pic.logo,
    'written to the clean game: the patch installed, the files in the first slots, the others empty');
  check(reducedFiles(r).every((f, k) => same(gfxBytes(rom, nums[k])!.data, f)), 'the graphics files are the image\'s tiles');
  check(same(pic.palette, r.palette) && pic.time === 0x40 && pic.fadeIn === 0 && pic.fadeOut === 0, 'the palette is the image\'s; the time is the game\'s');
  // (the editor's PPU shows the picture one line lower than a console, #570: the screen's line y is the image's y - 1)
  const view = pictureView(emu, presents(emu).state);
  let off = 0;
  for (let y = view.origin.y; y < 224; y++) for (let x = 0; x < 256; x++) if (view.frame[y * 256 + x] !== snesColorToRGBA(image[(y - view.origin.y) * 256 + x])) off++;
  check(view.shows && off === 0, `the game's screen is the reduced image, pixel for pixel (${off} pixels differ)`);
  // another image over it: the timing is kept; the files written over, or new ones beside them
  changePicture(emu, (p) => { p.fadeIn = 20; p.time = 300; p.fadeOut = 30; });
  const rgba2 = new Uint8Array(256 * 224 * 4);
  for (let i = 0; i < 256 * 224; i++) { const on = ((i % 256) >> 4) & 1; rgba2[i * 4] = on ? 255 : 0; rgba2[i * 4 + 1] = 64; rgba2[i * 4 + 2] = on ? 0 : 200; rgba2[i * 4 + 3] = 255; }
  const r2 = reducePicture(rgba2, { reserved });
  check(r2.exact && r2.counts.files === 1, 'an image of two colours fits, in one file');
  check(same(pictureFiles(emu), nums), 'the picture\'s files');
  const romN = new Rom(rom.data.slice()), emuN = new LevelEmulator(romN);
  const beside = importPicture(emuN, presents(emuN).state, r2, { logo: true, over: false });
  check(beside.files.length === 1 && !nums.includes(beside.files[0]) && nums.every((n, k) => same(gfxBytes(romN, n)!.data, reducedFiles(r)[k])), `replaced with new files: ${beside.files[0].toString(16)} – the files of the picture before stay as they were`);
  const over = importPicture(emu, presents(emu).state, r2, { logo: true, over: true });
  const pic2 = presentsPicture(rom)!;
  check(over.files.length === 1 && over.files[0] === nums[0] && same(gfxBytes(rom, nums[0])!.data, reducedFiles(r2)[0]) && hasGfx(rom, nums[1]), 'replaced over its files: the first one written over, the others left');
  check(pic2.fadeIn === 20 && pic2.time === 300 && pic2.fadeOut === 30 && pic2.logo && pic2.slots[0] === nums[0] && pic2.slots.slice(1).every((n) => n === emptyPicture().slots[0]), 'the picture replaced keeps its timing; the slots it does not need are empty');
  const view2 = pictureView(emu, presents(emu).state), image2 = reducedImage(r2);
  // (the logo is over it: the pixels of the two colours are the image's wherever the screen has one of them)
  let off2 = 0, logo = 0;
  for (let y = view2.origin.y; y < 224; y++) for (let x = 0; x < 256; x++) { const v = view2.frame[y * 256 + x]; if (v !== snesColorToRGBA(image2[(y - view2.origin.y) * 256 + x])) { off2++; if (v !== snesColorToRGBA(r2.palette[0]) && v !== snesColorToRGBA(r2.palette[1])) logo++; } }
  check(off2 > 0 && off2 === logo && off2 < 64 * 64, `the game shows it with the logo over it (${off2} pixels are the logo's)`);
}

if (bad) { console.error(`${bad} failed`); process.exit(1); }
console.log('all ok');
