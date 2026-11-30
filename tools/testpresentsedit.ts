// What the page of Nintendo Presents' picture does, without the DOM (presentsedit.ts): what the emulated game says of
// the screen is kept and does not depend on the picture's own bytes; a picture put into the machine in place of the
// ROM's is drawn as the game draws it once written; the tilemap's cells on the screen; the brush; a change written; a
// picture from an image.
import { Rom } from '../src/core/rom.ts';
import { LevelEmulator } from '../src/core/levelemu.ts';
import { importGfxFile, gfxBytes, hasGfx } from '../src/core/gfxfiles.ts';
import { snesColorToRGBA } from '../src/core/gfx.ts';
import { gameScreens } from '../src/core/pregame.ts';
import { presentsPicture, writePicture, pictureTile, emptyPicture, PIC, PICTURE_COLS, PICTURE_ROWS, PICTURE_COLOURS, PICTURE_FIRST_TILE,
  PICTURE_SLOTS, SLOT_BYTES, SLOT_TILES, pictureDataMask, type PresentsPicture } from '../src/core/presentspicture.ts';
import { keptGameColours, pictureView, pictureCellAt, pictureCellBox, stampPicture, pickPicture, blankPictureTile, changePicture, pictureOnlyChange, pictureChange, pictureMasks,
  importPicture, importFileNumbers, pictureFiles, pictureFilesLeft, pictureFileUsers, resetToLogo } from '../src/core/presentsedit.ts';
import { reducePicture, reducedImage, reducedFiles } from '../src/core/picturereduce.ts';
import { GFX_NONE } from '../src/core/patches.ts';
import { assignSlot } from '../src/core/gfxslots.ts';
import { assignSubmapSlot } from '../src/core/submapgfx.ts';
import { setGfxName, gfxUserName } from '../src/core/gfxnames.ts';
import { palFileBytes, palFileColours, gradient } from '../src/core/palfile.ts';
import { editorImage } from './fixture.ts';

let bad = 0;
const check = (ok: boolean, what: string) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) bad++; };
const base = await editorImage();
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
function picture(used: number[], files: number[], seed: number): PresentsPicture {
  const pic = emptyPicture(0x40);
  used.forEach((k, j) => { pic.slots[k] = files[j]; });
  for (let i = 0; i < PICTURE_COLOURS; i++) pic.palette[i] = (i * 0x0421 * (seed + 1) + 0x1234) & 0x7fff;
  for (let i = 0; i < CELLS; i++) {
    pic.tilemap[i] = pictureTile(used[(i + seed) % used.length], (i * 5 + seed) % SLOT_TILES) | (((i + seed) % 8) << PIC.paletteShift) | (i % 7 === 0 ? PIC.flipX : 0) | (i % 11 === 0 ? PIC.flipY : 0) | (i % 13 === 0 ? PIC.priority : 0);
  }
  return pic;
}

{
  // the ROM as opened: what the game says of the screen, kept
  const rom = new Rom(base.slice()), emu = new LevelEmulator(rom);
  const colours = keptGameColours(emu);
  check(same(colours, [0x64]), `the game writes one colour of the palette itself while the screen shows: ${colours.map((c) => c.toString(16)).join(', ')}`);
  check(keptGameColours(emu) === colours, 'asked again: the kept result');

  // the screen as the game draws it: the picture the ROM has, the game's logo
  const pr1 = presents(emu), after = pictureView(emu, pr1.state), first = presentsPicture(rom);
  check(after.origin.x === 0 && after.origin.y === 0, `the tilemap's first entry is at the screen's (${after.origin.x}, ${after.origin.y})`);
  check(differing(pictureView(emu, pr1.state, first).frame, after.frame) === 0 && new Set(after.frame).size > 1, 'the ROM\'s picture put into the machine that shows it: the same screen');
  const blank = blankPictureTile(after.vram, after.charBase);
  check(blank === PICTURE_FIRST_TILE && first.tilemap[0] === blank, `the tile to erase with is an empty one of the slots' – the logo's file's first, which the rest of the screen is: ${blank.toString(16)}`);

  // the cells
  const c0 = pictureCellAt(after, 0, 0), c1 = pictureCellAt(after, 255, 223), c2 = pictureCellAt(after, 17, 9);
  check(!!c0 && c0.x === 0 && c0.y === 0 && !!c1 && c1.x === 31 && c1.y === 27 && !!c2 && c2.x === 2 && c2.y === 1, 'a screen pixel\'s cell');
  check(pictureCellAt(after, 256, 5) === null && pictureCellAt(after, -1, 5) === null && pictureCellAt(after, 5, 224) === null, 'none off the screen');
  const b0 = pictureCellBox(after, { x: 2, y: 1, w: 3, h: 2 }), b1 = pictureCellBox(after, { x: 30, y: 27, w: 4, h: 4 });
  check(!!b0 && same([b0.x, b0.y, b0.w, b0.h], [16, 8, 24, 16]), 'cells\' rectangle on the screen');
  check(!!b1 && same([b1.x, b1.y, b1.w, b1.h], [240, 216, 16, 8]), 'as much of it as the screen shows');

  // a change written: the picture's bytes are not what the kept results read
  file(rom, 0x80, 1);
  const gen = rom.gen, mask = pictureDataMask(rom);
  // (kept results are kept by the ROM pages of 256 bytes read: the palette and the tilemap have pages of their own)
  const runs: [number, number][] = [];
  mask.forEach((v, i) => { if (v && !mask[i - 1]) runs.push([i, 0]); if (v) runs[runs.length - 1][1]++; });
  check(runs.length === 2 && runs[0][1] === PICTURE_SLOTS * 2 && runs[1][0] % 256 === 0 && runs[1][1] === 2048, `the picture's own bytes: the slots' numbers, and the palette and the tilemap in 8 pages of their own (${runs.map(([o, n]) => `${n} at ${o.toString(16)}`).join(', ')})`);
  check(pictureOnlyChange(emu, gen, mask), 'nothing changed: nothing but the picture');
  changePicture(rom, (p) => { p.tilemap[5] = pictureTile(0, 9) | PIC.flipX; p.palette[0x21] = 0x1234; });
  check(pictureOnlyChange(emu, gen, mask), 'a stroke and a colour written change the picture\'s bytes only');
  // (what the machine that showed the screen shows with the ROM's picture put is what the game shows now)
  check(differing(pictureView(emu, pr1.state, presentsPicture(rom)).frame, pictureView(emu, presents(emu).state).frame) === 0, 'and the machine from before shows the game\'s picture with them put');
  check(rom.gen > gen && keptGameColours(emu) === colours, 'a stroke and a colour written: what the game writes itself is not asked again for them');
  // (a tile of a slot without a file: the game clears that slot then, which the slot's word says – the picture's bytes still)
  changePicture(rom, (p) => { p.tilemap[6] = pictureTile(4, 3); });
  check(pictureOnlyChange(emu, gen, mask) && differing(pictureView(emu, pr1.state, presentsPicture(rom)).frame, pictureView(emu, presents(emu).state).frame) === 0,
    'a tile of a slot without a file painted: the picture\'s bytes only, and the machine from before shows the game\'s picture – an empty tile');
  changePicture(rom, (p) => { p.tilemap[6] = pictureTile(0, 0); });
  // the back area colour shows as it is (the screen's colour math adds the fixed colour to it, which the patch leaves black)
  changePicture(rom, (p) => { p.palette[0] = 0x3ce4; });
  const back0 = pictureView(emu, presents(emu).state), put0 = pictureView(emu, pr1.state, presentsPicture(rom));
  check(back0.frame[200 * 256 + 200] === snesColorToRGBA(0x3ce4) && put0.frame[200 * 256 + 200] === snesColorToRGBA(0x3ce4), `the back area colour is the palette's colour 0, in the game and put (${(back0.frame[200 * 256 + 200] >>> 0).toString(16)}, ${(snesColorToRGBA(0x3ce4) >>> 0).toString(16)})`);
  const changed = changePicture(rom, (p) => { p.slots[2] = 0x80; });
  const back = presentsPicture(rom);
  check(back.slots[2] === 0x80 && back.tilemap[5] === (pictureTile(0, 9) | PIC.flipX) && back.palette[0x21] === 0x1234 && same(changed.tilemap, back.tilemap), 'a change of the picture is written');
  check(pictureOnlyChange(emu, gen, mask), 'a slot\'s file too');
  { const g = rom.gen, m = pictureDataMask(rom); file(rom, 0x81, 2); check(!pictureOnlyChange(emu, g, m), 'a graphics file imported is not the picture\'s bytes'); }
  {
    // the timing changes when and how bright the game shows the screen: the game is run again
    const g = rom.gen, m = pictureDataMask(rom);
    changePicture(rom, (p) => { p.fadeIn = 20; p.time = 300; });
    const lit = presents(emu);
    check(!pictureOnlyChange(emu, g, m) && ((lit.state.ppuRegs as Uint8Array)[0x00] & 0x8f) === 0x0f, 'a fade and a time written are not the picture\'s bytes only; the screen reached anew is the lit one');
    changePicture(rom, (p) => { p.fadeIn = 0; p.time = 0x40; });
  }
  check(same(keptGameColours(emu), colours), 'with a file in a slot the game writes what it wrote');
  let threw = '';
  try { changePicture(rom, (p) => { p.slots[0] = 0x00; }); } catch (e) { threw = String(e instanceof Error ? e.message : e); }
  check(/Slot 1/.test(threw) && presentsPicture(rom).slots[0] !== 0, `a file a slot can't take is refused: ${threw}`);
}

{
  // a picture put into the machine is drawn as the game draws it once written
  const romA = new Rom(base.slice()), emuA = new LevelEmulator(romA);
  file(romA, 0x80, 1); file(romA, 0x81, 2);
  const a = picture([0, 3], [0x80, 0x81], 0);
  writePicture(romA, a);
  const stateA = presents(emuA).state, viewA = pictureView(emuA, stateA);
  // (the other picture: other slots, another file – one not in A's ROM –, other colours and entries)
  const romB = new Rom(base.slice()), emuB = new LevelEmulator(romB);
  file(romB, 0x80, 1); file(romB, 0x81, 2);
  const f82 = file(romB, 0x82, 5);
  const b = picture([1, 6, 4], [0x81, 0x82, 0x80], 3);
  writePicture(romB, b);
  const viewB = pictureView(emuB, presents(emuB).state);
  check(differing(viewA.frame, viewB.frame) > 256 * 100, 'two pictures: two screens');
  const files: (Uint8Array | null)[] = new Array(PICTURE_SLOTS).fill(null);
  files[6] = f82;
  const put = pictureView(emuA, stateA, b, files);
  check(differing(put.frame, viewB.frame) === 0, `the other picture in the machine of the first: the screen the game shows with it written (${differing(put.frame, viewB.frame)} pixels differ)`);
  // (compared: the slots with a file – one without is empty tiles when put, and what VRAM held where the game left it out)
  const slotBytes = (v: { vram: Uint8Array; charBase: number }, k: number) => Array.from({ length: SLOT_BYTES }, (_, i) => v.vram[(v.charBase + pictureTile(k, 0) * 32 + i) & 0xffff]);
  check(put.charBase === viewB.charBase && [1, 6, 4].every((k) => same(slotBytes(put, k), slotBytes(viewB, k))), 'the slots\' files in VRAM as the game has them');
  const again = pictureView(emuA, stateA);
  check(differing(again.frame, viewA.frame) === 0, 'the state is not changed by it');
  // only the tilemap: a stroke
  const stroke = { ...a, tilemap: a.tilemap.slice() };
  check(stampPicture(stroke.tilemap, { w: 2, h: 2, tiles: [pictureTile(3, 1), pictureTile(3, 2) | PIC.flipY, pictureTile(0, 3), pictureTile(0, 4)] }, 10, 10), 'a brush stamped changes entries');
  const romS = new Rom(base.slice()), emuS = new LevelEmulator(romS);
  file(romS, 0x80, 1); file(romS, 0x81, 2);
  writePicture(romS, stroke);
  const d = differing(pictureView(emuA, stateA, stroke).frame, pictureView(emuS, presents(emuS).state).frame);
  check(d === 0, `a stroke drawn before it is written is the game's picture of it (${d} pixels differ)`);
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
  // a picture from an image (picturereduce.ts): written to the ROM as opened, the game shows the image
  const rom = new Rom(base.slice()), emu = new LevelEmulator(rom), logoFile = presentsPicture(rom).slots[0];
  const rgba = new Uint8Array(256 * 224 * 4);
  for (let y = 0; y < 224; y++) for (let x = 0; x < 256; x++) {
    const i = (y * 256 + x) * 4;
    rgba[i] = x; rgba[i + 1] = y; rgba[i + 2] = (x * 3 + y * 5) & 0xff; rgba[i + 3] = 255;
  }
  const reserved = keptGameColours(emu);
  const r = reducePicture(rgba, { reserved }), image = reducedImage(r);
  check(!r.exact && r.counts.files >= 2, `an image of ${r.counts.colours} colours reduced: ${r.counts.used} colours, ${r.counts.tiles} tiles in ${r.counts.files} files`);
  const nums = importFileNumbers(rom, r.counts.files);
  check(nums.every((n) => !hasGfx(rom, n)) && new Set(nums).size === nums.length, `its files take free ExGFX numbers: ${nums.map((n) => n.toString(16)).join(', ')}`);
  check(same(pictureFiles(rom), [logoFile]), 'the picture\'s files to begin with: the logo\'s');
  const done = importPicture(rom, r, { remove: false });
  const pic = presentsPicture(rom);
  check(same(done.files, nums) && same(pic.slots.slice(0, nums.length), nums) && pic.slots.slice(nums.length).every((n) => n === GFX_NONE) && hasGfx(rom, logoFile) && !nums.includes(logoFile),
    'written without removing: the files in the first slots, the others empty; the logo\'s file stays in the ROM');
  check(reducedFiles(r).every((f, k) => same(gfxBytes(rom, nums[k])!.data, f)), 'the graphics files are the image\'s tiles');
  check(same(pic.palette, r.palette) && pic.time === 0x40 && pic.fadeIn === 0 && pic.fadeOut === 0, 'the palette is the image\'s; the time is the game\'s');
  const view = pictureView(emu, presents(emu).state);
  let off = 0;
  for (let y = view.origin.y; y < 224; y++) for (let x = 0; x < 256; x++) if (view.frame[y * 256 + x] !== snesColorToRGBA(image[(y - view.origin.y) * 256 + x])) off++;
  check(off === 0, `the game's screen is the reduced image, pixel for pixel (${off} pixels differ)`);
  // another image over it: the timing is kept; the files written over, or new ones beside them
  changePicture(rom, (p) => { p.fadeIn = 20; p.time = 300; p.fadeOut = 30; });
  const rgba2 = new Uint8Array(256 * 224 * 4);
  for (let i = 0; i < 256 * 224; i++) { const on = ((i % 256) >> 4) & 1; rgba2[i * 4] = on ? 255 : 0; rgba2[i * 4 + 1] = 64; rgba2[i * 4 + 2] = on ? 0 : 200; rgba2[i * 4 + 3] = 255; }
  const r2 = reducePicture(rgba2, { reserved });
  check(r2.exact && r2.counts.files === 1, 'an image of two colours fits, in one file');
  check(same(pictureFiles(rom), nums), 'the picture\'s files');
  const romN = new Rom(rom.data.slice());
  const beside = importPicture(romN, r2, { remove: false });
  check(beside.files.length === 1 && !nums.includes(beside.files[0]) && beside.removed.length === 0 && nums.every((n, k) => same(gfxBytes(romN, n)!.data, reducedFiles(r)[k])), `replaced without removing: a new file ${beside.files[0].toString(16)} – the files of the picture before stay as they were`);
  // (#577) the files of the picture replaced that nothing else uses are removed with it – one a level has in a slot stays
  check(same(pictureFilesLeft(rom).free, nums) && pictureFilesLeft(rom).used.length === 0 && same(pictureFilesLeft(rom, [nums[0]]).free, nums.slice(1)) && pictureFileUsers(rom, nums[0]).length === 0,
    'the files the picture would leave: its own, which nothing else uses');
  const romU = new Rom(rom.data.slice());
  assignSlot(romU, 0x105, 'FG3', nums[1]);
  assignSubmapSlot(romU, 2, 'FG2', nums[1]);
  const leftU = pictureFilesLeft(romU);
  check(same(leftU.free, nums.filter((n) => n !== nums[1])) && leftU.used.length === 1 && leftU.used[0].file === nums[1] && leftU.used[0].users.join() === 'level 105 (FG3),submap 2 (FG2)',
    `one of them in a level's and a submap's slot: not among them – ${leftU.used[0]?.users.join(', ')}`);
  setGfxName(romU, nums[0], 'Mine');
  const usedBefore = gfxBytes(romU, nums[1])!.data.slice(), doneU = importPicture(romU, r2, { remove: true });
  check(same(doneU.removed, leftU.free) && doneU.files.length === 1 && doneU.files[0] === nums[0] && same(gfxBytes(romU, nums[0])!.data, reducedFiles(r2)[0]) && gfxUserName(romU, nums[0]) === null
    && same(gfxBytes(romU, nums[1])!.data, usedBefore) && nums.slice(2).every((n) => !hasGfx(romU, n)) && !presentsPicture(romU).slots.includes(nums[1]),
    'replaced with removing: the files nothing else uses are gone – the image\'s file under the first one\'s number, its name gone with it –, the one the level uses is left as it was');
  const blocks = rom.scanRats().length, over = importPicture(rom, r2, { remove: true });
  const pic2 = presentsPicture(rom);
  check(same(over.removed, nums) && over.files.length === 1 && over.files[0] === nums[0] && same(gfxBytes(rom, nums[0])!.data, reducedFiles(r2)[0]) && nums.slice(1).every((n) => !hasGfx(rom, n)) && rom.scanRats().length === blocks - (nums.length - 1),
    `replaced with removing, nothing else using them: ${nums.length} files removed, one written – ${nums.length - 1} blocks fewer in the ROM`);
  check(pic2.fadeIn === 20 && pic2.time === 300 && pic2.fadeOut === 30 && pic2.slots[0] === nums[0] && pic2.slots.slice(1).every((n) => n === GFX_NONE), 'the picture replaced keeps its timing; the slots it does not need are empty');
  const view2 = pictureView(emu, presents(emu).state), image2 = reducedImage(r2);
  let off2 = 0;
  for (let y = 0; y < 224; y++) for (let x = 0; x < 256; x++) if (view2.frame[y * 256 + x] !== snesColorToRGBA(image2[y * 256 + x])) off2++;
  check(off2 === 0, `the game shows it, every pixel the image's: nothing of the game's logo is over it (${off2} pixels differ)`);
  // reset to the game's logo: the image's file removed with it, or left; the logo's own file is never removed
  const romK = new Rom(rom.data.slice()), kept = resetToLogo(romK);
  check(kept.removed.length === 0 && hasGfx(romK, nums[0]) && kept.file === logoFile && !kept.made, 'reset to the game\'s logo without removing: the image\'s file stays, the logo\'s is the one the ROM still had');
  const gone = resetToLogo(rom, { remove: true }), pic3 = presentsPicture(rom);
  check(same(gone.removed, [nums[0]]) && !hasGfx(rom, nums[0]) && gone.file === logoFile && !gone.made && pic3.slots[0] === logoFile && pic3.time === 300 && same(pic3.tilemap, presentsPicture(new Rom(base.slice())).tilemap),
    'reset with removing: the image\'s file is gone, the picture the game\'s logo in its file, the timing kept');
  const again = resetToLogo(rom, { remove: true });
  check(again.removed.length === 0 && hasGfx(rom, logoFile), 'reset again: nothing to remove – the logo\'s file is the picture\'s');
  // the logo's file drawn over, then reset with removing: the file drawn is removed, the logo in a new one under its number
  importGfxFile(rom, logoFile, gfxBytes(rom, logoFile)!.data.map((v, i) => v ^ (i & 0xff)));
  const drawn = resetToLogo(rom, { remove: true });
  check(same(drawn.removed, [logoFile]) && drawn.made && drawn.file === logoFile && same(rom.data, new Rom(base.slice()).data) === false && presentsPicture(rom).slots[0] === logoFile,
    'the logo\'s file drawn over and reset with removing: the drawn file removed, the logo\'s tiles written anew under its number');
}

{
  // the screen's attributes changed (the page's fields, stepped): what kind of change it is, the picture drawn by the
  // machine of before, and which screens are run again – Nintendo Presents, not those from the title screen on
  const rom = new Rom(base.slice()), emu = new LevelEmulator(rom);
  const before = gameScreens(emu), pr = presents(emu), view = pictureView(emu, pr.state, presentsPicture(rom)).frame;
  let gen = rom.gen, masks = pictureMasks(rom);
  check(pictureChange(emu, gen, masks) === 'picture', 'nothing changed: the picture\'s bytes only');
  changePicture(rom, (p) => { p.palette[3] ^= 0x21; p.tilemap[5] ^= PIC.flipX; });
  check(pictureChange(emu, gen, masks) === 'picture', 'a colour and a cell: the picture\'s bytes only');
  const changes: [string, (p: PresentsPicture) => void][] = [['the time', (p) => { p.time += 7; }], ['a fade in', (p) => { p.fadeIn = 12; }], ['a fade out', (p) => { p.fadeOut = 9; }],
    ['a song', (p) => { p.song = 3; }], ['a sound effect', (p) => { p.sound = { port: '1DF9', num: 2 }; }]];
  for (const [what, change] of changes) {
    gen = rom.gen; masks = pictureMasks(rom);
    changePicture(rom, change);
    check(pictureChange(emu, gen, masks) === 'attributes' && !pictureOnlyChange(emu, gen, masks.data), `${what}: the screen's attributes`);
    check(differing(pictureView(emu, pr.state, presentsPicture(rom)).frame, pictureView(emu, presents(emu).state).frame) === 0, `${what}: the machine of before draws the picture as the screen reached anew does`);
    const now = gameScreens(emu);
    check(now.length === before.length && now.every((s, i) => (s.id === 'presents') !== (s === before[i])), `${what}: Nintendo Presents is run again, the screens from the title screen on are the ones kept`);
  }
  gen = rom.gen; masks = pictureMasks(rom);
  changePicture(rom, (p) => { p.time += 1; p.palette[4] ^= 1; });
  check(pictureChange(emu, gen, masks) === 'attributes', 'the time and a colour: the screen\'s attributes');
  file(rom, 0x81, 2);
  check(pictureChange(emu, gen, masks) === null, 'a graphics file imported too: not the picture\'s alone');
  check(differing(view, pictureView(emu, pr.state, presentsPicture(new Rom(base.slice()))).frame) === 0, 'the machine reached first still draws the ROM\'s first picture');
}

if (bad) { console.error(`${bad} failed`); process.exit(1); }
console.log('all ok');
