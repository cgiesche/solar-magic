// Nintendo Presents' picture (presentspicture.ts), whose patch every ROM the editor opens has: the game emulated from
// power-on shows, as opened, the clean game's screen – every frame pixel for pixel, its time, its sound, the title
// screen after it –, the game's logo taken over as tiles of a graphics file of the picture's own; a picture written:
// VRAM, CGRAM and the screen are the picture's, pixel by pixel, the game's OBJ not drawn; written again; what can't
// be written; reset to the game's logo. The picture's timing: the screen's brightness over the frames is the fades
// set, the game mode lasts the time set (more than the game's byte holds too), the title screen after it is the same
// machine. A patch that changes one of the patch's hooks is refused; one of the sound's code beside it works.
import { crc32 } from 'node:zlib';
import { Rom, snesToPc } from '../src/core/rom.ts';
import { Snes, type SnesState } from '../src/core/snes.ts';
import { PPU } from '../src/core/ppu.ts';
import { LevelEmulator } from '../src/core/levelemu.ts';
import { GM, RAM } from '../src/core/ram.ts';
import { loadAsar } from '../src/core/asar.ts';
import { applyPatch, uninstallPatch } from '../src/core/patchapply.ts';
import { listPatches } from '../src/core/patchreg.ts';
import { importGfxFile, gfxBytes } from '../src/core/gfxfiles.ts';
import { decodeTile } from '../src/core/gfx.ts';
import { reachScreens } from '../src/core/pregame.ts';
import { drive } from '../src/core/drive.ts';
import { gamePictureOf } from '../src/core/presents.ts';
import { sameSound, gameSound, type PresentsSound, type PresentsSong, emptyPicture, writePicture, resetPicture, presentsPicture, gamePicture, picturePatch, gameColours, shownPicture, putPicture, slotPainted, slotsLoaded, fitsPictureSlot, pictureTile,
  fadeInBrightness, fadeOutBrightness, MAX_FADE, MAX_TIME, PIC, PICTURE_COLS, PICTURE_ROWS, PICTURE_SLOTS, PICTURE_COLOURS, PICTURE_FIRST_TILE, SLOT_TILES, SLOT_BYTES, type PresentsPicture } from '../src/core/presentspicture.ts';
import { GFX_NONE } from '../src/core/patches.ts';
import { editorImage, cleanImage } from './fixture.ts';
import { testSongZip } from './testsong.ts';
import { emptyMusicProject, songsFromZip, addSongs, saveMusicProject } from '../src/core/music.ts';
import { Apu, loadApu } from '../src/core/apu.ts';

let bad = 0;
const check = (ok: boolean, what: string) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) bad++; };
const base = await editorImage();
await loadAsar();
const fresh = () => new Rom(base.slice());
const same = (a: ArrayLike<number>, b: ArrayLike<number>) => a.length === b.length && Array.from(a).every((x, i) => x === b[i]);
const W = 256, H = 224, CELLS = PICTURE_COLS * PICTURE_ROWS;

// The game from power-on to its title screen, with a picture of every frame.
interface Run {
  first: number; // the frame Nintendo Presents first shows in
  time: number; // the frames it shows
  frame: Uint32Array; state: SnesState; // in the middle of them: the screen, the machine
  sound: string; // what the game asked its sound driver for until the title screen loads
  ports: string; // the sound driver's ports, each frame Nintendo Presents shows
  torn: number; // lit frames after Nintendo Presents, before the screen goes off for the title screen's load, that show another picture
  title: Snes; // the machine on the title screen
  bright: number[]; // the screen's brightness, each frame from the first Nintendo Presents shows in until the screen goes off for the title screen's load
  frames: number[]; // every frame's picture from power-on (its pixels' checksum), until the screen goes off for the title screen's load
  objs: boolean; // OBJ on the main screen, in the middle of the screen's frames
}
// (`vram`: what VRAM holds at power-on – on a console nothing defined; the emulator's is empty)
function run(rom: Rom, vram = 0): Run {
  const s = new Snes(rom.data), ppu = new PPU(s), w = s.wram, sound: string[] = [], ports: string[] = [];
  s.ppu = ppu;
  s.hook = { onWramWrite: (a, v) => { if ((a === RAM.sfxRequest || a === RAM.musicRequest) && v && w[RAM.gameMode] < GM.title) sound.push(`${a.toString(16)}=${v}`); } };
  s.powerOn();
  if (vram) s.vram.fill(vram);
  let first = -1, time = 0, frame: Uint32Array | null = null, state: SnesState | null = null, torn = 0, key = '', loading = false;
  const bright: number[] = [], frames: number[] = [];
  let lit = -1, objs = false;
  const shows = () => { const p = shownPicture(s.saveState()); return `${p.tilemap.join()}|${p.palette.filter((_, i) => !GAME.includes(i)).join()}|${p.tiles.subarray(PICTURE_FIRST_TILE * 64).join()}`; };
  for (let f = 0; f < 6000 && w[RAM.gameMode] !== GM.title; f++) {
    s.runFrame();
    const m = w[RAM.gameMode], inidisp = s.ppuRegs[0x00], last = lit;
    lit = inidisp;
    if (!loading) frames.push(crc32(new Uint8Array(ppu.frame.buffer, ppu.frame.byteOffset, ppu.frame.byteLength)));
    if (first >= 0 || m === GM.presents) { if (inidisp & 0x80) loading = true; else if (!loading) bright.push(inidisp & 0x0f); }
    if (m === GM.presents) {
      if (first < 0) first = f;
      ports.push(Array.from(s.apuIn).join('.'));
      ++time;
      // (the picture taken at the screen's 32nd frame, or the first after it that is lit as the one before – with a fade in: after it)
      if (!frame && time >= 32 && (inidisp & 0x0f) && inidisp === last) { frame = ppu.frame.slice(); state = s.saveState(); key = shows(); objs = !!(s.ppuRegs[0x2c] & 0x10); }
    } else if (first >= 0 && inidisp & 0x80) loading = true; // (the screen off: the title screen loads)
    else if (first >= 0 && !loading && (inidisp & 0x0f) && shows() !== key) torn++;
  }
  s.hook = null;
  return { first, time, frame: frame!, state: state!, sound: sound.join(' '), ports: ports.join(' '), torn, title: s, bright, frames, objs };
}

// The picture's screen as colours (15 bit): each entry's tile from its slot's file, flipped, in its
// palette; a pixel of colour 0 is the back area colour.
function expected(pic: PresentsPicture, files: Map<number, Uint8Array>): Uint16Array {
  const out = new Uint16Array(W * H), px = new Uint8Array(64);
  for (let c = 0; c < CELLS; c++) {
    const e = pic.tilemap[c], t = (e & PIC.tile) - PICTURE_FIRST_TILE, file = files.get(pic.slots[Math.floor(t / SLOT_TILES)])!;
    decodeTile(file, (t % SLOT_TILES) * 32, 4, px);
    const pal = (e & PIC.palette) >> PIC.paletteShift, x0 = (c % PICTURE_COLS) * 8, y0 = Math.floor(c / PICTURE_COLS) * 8;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const p = px[(e & PIC.flipY ? 7 - y : y) * 8 + (e & PIC.flipX ? 7 - x : x)];
      out[(y0 + y) * W + x0 + x] = GAME.includes(pal * 16 + p) ? SKIP : pic.palette[p ? pal * 16 + p : 0];
    }
  }
  return out;
}
const SKIP = 0xffff; // a pixel of a colour the game writes: not compared
// the pixels of a frame that are not `colours`: each colour is one of the frame's, and no two are the same one
function wrongPixels(frame: Uint32Array, colours: Uint16Array): number {
  const as = new Map<number, number>(), back = new Map<number, number>();
  let n = 0;
  for (let i = 0; i < W * H; i++) {
    const c = colours[i], f = frame[i];
    if (c === SKIP) continue;
    if (!as.has(c) && !back.has(f)) { as.set(c, f); back.set(f, c); }
    if (as.get(c) !== f || back.get(f) !== c) n++;
  }
  return n;
}

// a test picture: three files in the first, a middle and the last slot, every tile of the screen another entry
function testPicture(rom: Rom): { pic: PresentsPicture; files: Map<number, Uint8Array> } {
  const pic = emptyPicture(presentsPicture(rom).time), files = new Map<number, Uint8Array>(), used = [0, 3, PICTURE_SLOTS - 1];
  used.forEach((k, j) => {
    const d = new Uint8Array(SLOT_BYTES), n = 0x80 + j;
    for (let i = 0; i < d.length; i++) d[i] = (i * (j + 3) * 13 + (i >> 5) * 7 + j) & 0xff;
    importGfxFile(rom, n, d);
    files.set(n, d);
    pic.slots[k] = n;
  });
  for (let i = 0; i < PICTURE_COLOURS; i++) pic.palette[i] = (i * 0x0421 + 0x1234) & 0x7fff;
  for (let i = 0; i < CELLS; i++) {
    pic.tilemap[i] = pictureTile(used[i % 3], (i * 5) % SLOT_TILES) | ((i % 8) << PIC.paletteShift) | (i % 7 === 0 ? PIC.flipX : 0) | (i % 11 === 0 ? PIC.flipY : 0) | (i % 13 === 0 ? PIC.priority : 0);
  }
  return { pic, files };
}
const samePicture = (a: PresentsPicture | null, b: PresentsPicture) => !!a && same(a.slots, b.slots) && same(a.palette, b.palette) && same(a.tilemap, b.tilemap)
  && a.fadeIn === b.fadeIn && a.time === b.time && a.fadeOut === b.fadeOut;
const rats = (rom: Rom) => rom.scanRats().length;
const sameMachine = (a: Snes, b: Snes) => same(a.vram, b.vram) && same(a.cgram, b.cgram) && same(a.ppuRegs, b.ppuRegs) && same(a.wram, b.wram) && same(a.oam, b.oam);
function samePictureShown(st: SnesState, pic: PresentsPicture): boolean {
  const p = shownPicture(st);
  return same(p.tilemap, pic.tilemap) && samePalette(p.palette, pic.palette);
}
const HOOK = snesToPc(0x0093ea), TICK = snesToPc(0x00940f);

// the palette's colours the game writes itself every frame (its flashing yellow): not compared
const GAME = gameColours(new LevelEmulator(fresh()));
const samePalette = (a: ArrayLike<number>, b: ArrayLike<number>) => a.length === b.length && Array.from(a).every((x, i) => x === b[i] || GAME.includes(i));
check(same(GAME, [0x64]), `the game writes one of the palette's colours itself while the screen shows: ${GAME.map((c) => c.toString(16)).join(', ')}`);

// The references: the clean game itself, and the ROM as the editor opens it with the picture's patch taken out again
// (the game's code at the hooks its own; the other editor patches there, which the title screen's machine shows).
const game = run(new Rom(cleanImage()));
const withoutRom = fresh();
uninstallPatch(withoutRom, picturePatch(withoutRom)!.id);
const without = run(withoutRom);
const opened = run(fresh());
const GAME_TIME = presentsPicture(fresh()).time;

// ---- the ROM as opened: the game's screen ----
{
  const rom = fresh(), pic = presentsPicture(rom), kept = gamePicture(rom), learned = gamePictureOf(new Rom(cleanImage()).data);
  check(!!picturePatch(rom) && listPatches(rom).filter((p) => p.kind === 'presentspic').length === 1, 'the ROM as opened has the picture\'s patch');
  let changed = 0, outside = 0;
  for (let o = 0; o < 0x80000; o++) if (rom.data[o] !== withoutRom.data[o]) { changed++; if ((o < HOOK || o >= HOOK + 7) && (o < TICK || o >= TICK + 5) && !(o >= 0x7fd7 && o < 0x7fe0)) outside++; }
  const c0 = new Rom(cleanImage()).data, snd = snesToPc(0x0093c0);
  check(changed > 0 && outside === 0 && same(rom.data.subarray(snd, snd + 5), c0.subarray(snd, snd + 5)) && same(withoutRom.data.subarray(HOOK, HOOK + 7), c0.subarray(HOOK, HOOK + 7)) && same(withoutRom.data.subarray(TICK, TICK + 12), c0.subarray(TICK, TICK + 12)),
    `of the game's code the patch has only the 7 bytes at $0093EA and the 5 at $00940F; the sound's code at $0093C0 is the game's (${changed} bytes, ${outside} elsewhere)`);
  check(same(kept.file, learned.file) && same(kept.palette, learned.palette) && same(kept.tilemap, learned.tilemap) && kept.time === learned.time,
    'the game\'s logo kept in the ROM is what the emulated clean game shows');
  const file = pic.slots[0], bytes = gfxBytes(rom, file);
  check(same(pic.tilemap, kept.tilemap) && same(pic.palette, kept.palette) && pic.slots.slice(1).every((n) => n === GFX_NONE) && fitsPictureSlot(rom, file) && !!bytes && same(bytes.data, kept.file) && file >= 0xd00,
    `the picture is the game's logo: its tilemap and palette, its tiles in a graphics file of its own in the first slot (${file.toString(16)}: clear of the numbers a hack's files take)`);
  check(pic.fadeIn === 0 && pic.fadeOut === 0 && pic.time === kept.time && pic.time === 0x40, `no fades, and the time the clean game counts (${pic.time} frames)`);
  // the logo as tiles: 16 of them in two rows of the tilemap, in the file as they lie on the screen, the rest the empty tile
  const used = [...pic.tilemap].flatMap((e, i) => ((e & PIC.tile) !== PICTURE_FIRST_TILE ? [i] : []));
  const x0 = Math.min(...used.map((i) => i % PICTURE_COLS)), y0 = Math.floor(used[0] / PICTURE_COLS);
  const px = new Uint8Array(64), lit = (t: number) => { decodeTile(kept.file, t * 32, 4, px); return px.some((p) => p); };
  const tiles = Array.from({ length: SLOT_TILES }, (_, t) => t).filter(lit);
  check(used.length > 8 && used.length === tiles.length && !lit(0) && used.every((i) => (pic.tilemap[i] & PIC.tile) === pictureTile(0, 1 + (Math.floor(i / PICTURE_COLS) - y0) * 16 + (i % PICTURE_COLS) - x0)),
    `the logo is ${used.length} tiles from column ${x0}, row ${y0}, in the file as they lie on the screen, beside its empty first tile (${tiles.map((t) => t.toString(16)).join(' ')})`);

  // The game emulated. Against the same ROM without the picture's patch: every frame from power-on.
  check(same(opened.frames, without.frames) && opened.frames.length > opened.first + opened.time && opened.first === without.first && new Set(opened.frames).size > 15,
    `emulated from power-on, every frame until the screen goes off for the title screen's load is, pixel for pixel, the frame the same ROM without the picture's patch shows (${opened.frames.length} frames, ${new Set(opened.frames).size} different pictures; the screen comes in frame ${opened.first})`);
  check(opened.time === without.time && same(opened.bright, without.bright) && opened.sound === without.sound && opened.sound !== '' && opened.ports === without.ports,
    `its time, the brightness of every frame and the sound are as without the patch: ${opened.time} frames, asked for ${opened.sound}, the driver's ports the same every frame`);
  check(sameMachine(without.title, opened.title), 'the title screen after it: VRAM, CGRAM, the PPU\'s registers, RAM and OAM as without the picture\'s patch');
  // Against the clean game itself, which the editor's other patches make faster where it loads (it gets to the screen
  // in another frame and unpacks GFX32/33 in more frames): the screen's frames while the game counts its time, and
  // after them the same pictures in the same order.
  const ours = opened.frames.slice(opened.first), theirs = game.frames.slice(game.first);
  const order = (f: number[]) => f.filter((v, i) => v !== f[i - 1]);
  check(same(ours.slice(0, GAME_TIME), theirs.slice(0, GAME_TIME)) && same(order(ours), order(theirs)) && same(opened.frame, game.frame) && opened.sound === game.sound,
    `against the clean game: the screen's frames are its own, pixel for pixel – every frame of the ${GAME_TIME} it counts, and then the same ${order(theirs).length} pictures in their order (it shows the screen ${game.time} frames, this ROM ${opened.time}: the editor's other patches load faster)`);
  check(game.objs && !opened.objs && game.frame.some((p) => p !== game.frame[0]), 'the clean game draws the logo as OBJ; the ROM as opened has no OBJ on the main screen: the logo is the picture\'s');
  check(opened.torn === 0 && samePictureShown(opened.state, pic), 'while the screen fades out and the title screen loads, no lit frame shows another picture');
  const emu = new LevelEmulator(rom), pr = reachScreens(emu).find((x) => x.id === 'presents');
  check(!!pr && samePictureShown(pr.state, pic), 'reached as a screen of the pre-game with the picture');
}

// ---- a picture written ----
{
  const rom = fresh();
  const { pic, files } = testPicture(rom), blocks1 = rats(rom), at0 = rom.data.slice(0, 0x80000);
  const t0 = Date.now();
  writePicture(rom, pic);
  const ms = Date.now() - t0;
  check(samePicture(presentsPicture(rom), pic) && rats(rom) === blocks1 && same(rom.data.subarray(0, 0x80000), at0), `written: the picture read back, no block more in the ROM, the game's 512 KB untouched (${ms} ms)`);

  // the game emulated: VRAM, CGRAM and the screen are the picture's
  const r = run(rom), shown = shownPicture(r.state);
  check(same(shown.tilemap, pic.tilemap) && samePalette(shown.palette, pic.palette), 'emulated to Nintendo Presents: BG1\'s tilemap and the palette in CGRAM are the picture\'s');
  let tiles = 0;
  const px = new Uint8Array(64);
  pic.slots.forEach((n, k) => {
    if (!files.has(n)) return;
    for (let t = 0; t < SLOT_TILES; t++) { decodeTile(files.get(n)!, t * 32, 4, px); const at = pictureTile(k, t) * 64; if (px.every((p, i) => shown.tiles[at + i] === p)) tiles++; }
  });
  check(tiles === 3 * SLOT_TILES, `the slots' files are BG1's tiles from ${PICTURE_FIRST_TILE.toString(16)} on (${tiles} of ${3 * SLOT_TILES} tiles)`);
  const want = expected(pic, files), wrong = wrongPixels(r.frame, want);
  check(!r.objs && wrong === 0, `every pixel of the screen is the picture's – tile, flip and palette –, the game's OBJ are not drawn (${wrong} wrong)`);
  // the time, the sound, the way on
  check(r.time === without.time && r.first === without.first && same(r.bright, without.bright), `the time and the brightness of every frame are as before: ${r.time} frames`);
  check(r.sound === without.sound && r.sound !== '' && r.ports === without.ports, `the sound is as before: asked for ${r.sound}, the driver's ports the same every frame`);
  check(r.torn === 0, 'while the screen fades out and the title screen loads, no lit frame shows another picture');
  check(sameMachine(without.title, r.title), 'the title screen after it: VRAM, CGRAM, the PPU\'s registers, RAM and OAM as without the picture\'s patch');

  // written again with another tilemap: the bytes in place, the tilemap's block replaced
  const other = { ...pic, tilemap: pic.tilemap.map((v) => v ^ PIC.flipX), slots: pic.slots.map((n, k) => (k === 1 ? pic.slots[0] : n)) };
  writePicture(rom, other);
  check(rats(rom) === blocks1 && samePicture(presentsPicture(rom), other) && listPatches(rom).filter((p) => p.kind === 'presentspic').length === 1, 'another tilemap and a file in two slots: read back, the same patch, no block more in the ROM');
  const r3 = run(rom), sh3 = shownPicture(r3.state);
  check(same(sh3.tilemap, other.tilemap) && same(sh3.tiles.subarray(pictureTile(1, 0) * 64, pictureTile(2, 0) * 64), sh3.tiles.subarray(pictureTile(0, 0) * 64, pictureTile(1, 0) * 64)), 'emulated: the game shows it');

  // what can't be written
  const at = rom.data.slice(), no: string[] = [];
  for (const p of [{ ...pic, slots: pic.slots.map((n, k) => (k === 2 ? 0x14 : n)) }, { ...pic, slots: pic.slots.slice(1) }, { ...pic, tilemap: pic.tilemap.subarray(1) }, { ...pic, slots: pic.slots.map((n, k) => (k === 2 ? 0x90 : n)) }]) {
    try { writePicture(rom, p); no.push(''); } catch (e) { no.push(String(e)); }
  }
  check(no.every((e) => e) && same(rom.data, at) && fitsPictureSlot(rom, 0x80) && !fitsPictureSlot(rom, 0x14) && !fitsPictureSlot(rom, 0x90),
    `one of the game's 3bpp files, a file that isn't there, slots or a tilemap of another size: not written (${no[0]})`);

  // ---- reset to the game's logo ----
  const first = presentsPicture(fresh()), logoFile = first.slots[0];
  writePicture(rom, { ...other, fadeIn: 12, time: 100, fadeOut: 9 });
  const n0 = rats(rom), res = resetPicture(rom), back = presentsPicture(rom);
  check(!res.made && res.file === logoFile && same(back.slots, first.slots) && same(back.tilemap, first.tilemap) && same(back.palette, first.palette) && rats(rom) === n0,
    'reset to the game\'s logo: the tilemap, the palette and the logo\'s file in the first slot as the ROM was opened – the file was there still, none made');
  check(back.fadeIn === 12 && back.time === 100 && back.fadeOut === 9, 'the timing stays');
  const res2 = resetPicture(rom, { timing: true }), r5 = run(rom);
  check(!res2.made && samePicture(presentsPicture(rom), first) && same(r5.frames, opened.frames) && same(r5.bright, opened.bright) && sameMachine(opened.title, r5.title),
    'reset with the timing: the picture as opened, and the game emulated shows the clean game\'s screen again, every frame');
  // the logo's file drawn over: the reset makes a new one, the file drawn stays
  const drawn = gfxBytes(rom, logoFile)!.data.map((v, i) => v ^ (i & 0xff));
  importGfxFile(rom, logoFile, drawn);
  const r6 = run(rom);
  check(!same(r6.frames, opened.frames), 'the logo\'s graphics file drawn over: the screen shows it');
  const res3 = resetPicture(rom), r7 = run(rom), now = presentsPicture(rom);
  check(res3.made && res3.file !== logoFile && now.slots[0] === res3.file && same(gfxBytes(rom, logoFile)!.data, drawn) && same(gfxBytes(rom, res3.file)!.data, gamePicture(rom).file) && same(r7.frames, opened.frames),
    `reset then: the logo's tiles in a new graphics file (${res3.file.toString(16)}), the one drawn left as it is; the screen is the clean game's again`);
  const res4 = resetPicture(rom);
  check(!res4.made && res4.file === res3.file, 'reset again: the same file, none made');
}

// ---- slots without a file (#571) ----
// VRAM is not defined at power-on (and holds a level's graphics after a reset): run with VRAM full of something, a
// tile of a slot without a file is an empty one where the tilemap names it – the game clears that slot –, and a slot
// the tilemap does not name is left out, at no cost.
{
  const rom = fresh(), pic = presentsPicture(rom), px = (p: ReturnType<typeof shownPicture>, k: number) => p.tiles.subarray(pictureTile(k, 0) * 64, pictureTile(k + 1, 0) * 64);
  const g0 = run(rom, 0xa5), s0 = shownPicture(g0.state);
  check(g0.first === opened.first && same(g0.frame, opened.frame) && px(s0, 2).some((v) => v) && slotsLoaded(pic) === 1,
    'the ROM as opened, VRAM full of something at power-on: the screen is the same in the same frame – the six slots without a file are left out, their tiles what VRAM holds');
  // a tile of the third slot, which has no file, painted in a corner
  pic.tilemap[0] = pictureTile(2, 5) | (3 << PIC.paletteShift);
  writePicture(rom, pic);
  const back = presentsPicture(rom);
  check(samePicture(back, pic) && back.slots[2] === GFX_NONE && slotPainted(pic, 2) && !slotPainted(pic, 3) && slotsLoaded(pic) === 2, 'a tile of a slot without a file painted: the picture read back, the slot still without a file');
  const g1 = run(rom, 0xa5), s1 = shownPicture(g1.state);
  let lit = 0;
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if (g1.frame[y * W + x] !== g1.frame[8 * W]) lit++;
  check(px(s1, 2).every((v) => v === 0) && lit === 0 && px(s1, 3).some((v) => v) && same(px(s1, 0), px(s0, 0)) && g1.first === opened.first && g1.time === opened.time,
    'emulated with VRAM full of something: the slot\'s tiles are empty and the painted cell shows the back area colour; a slot not named is left as it was; the screen comes in the same frame');
  check(sameMachine(without.title, run(rom).title), 'the title screen after it is the machine it was');
  // the editor's view of it: a slot without a file put into a machine is empty tiles
  const s = new Snes(rom.data);
  s.loadState(g0.state);
  putPicture(s, rom, pic);
  const put = shownPicture(s.saveState());
  check(px(put, 2).every((v) => v === 0) && px(put, 3).every((v) => v === 0) && same(px(put, 0), px(s0, 0)) && same(put.tilemap, pic.tilemap), 'put into a machine (the page\'s picture): the slots without a file are empty tiles');
  // the tile painted over again: the slot is left out again
  pic.tilemap[0] = pictureTile(0, 0);
  writePicture(rom, pic);
  check(same(rom.data, fresh().data), 'the tile painted over: the ROM is as opened, byte for byte');
  // every slot without a file named: seven slots loaded, a frame more
  for (let k = 1; k < PICTURE_SLOTS; k++) pic.tilemap[k] = pictureTile(k, 0);
  writePicture(rom, pic);
  const g2 = run(rom, 0xa5), s2 = shownPicture(g2.state);
  check(slotsLoaded(pic) === PICTURE_SLOTS && g2.first === opened.first && g2.time === opened.time + 1 && Array.from({ length: PICTURE_SLOTS - 1 }, (_, k) => k + 1).every((k) => px(s2, k).every((v) => v === 0)),
    `a tile of each of the six slots without a file: all cleared, the screen black a frame longer before it shows, as with seven files (${g2.time} frames in the game mode)`);
}

// ---- the hook's other use ----
// The game runs its code at $0093EA again when a new file's intro level is set up: the patch does nothing there. A
// new file played from the title screen into the intro level is the same machine as without the patch.
{
  const intro = (rom: Rom) => {
    const emu = new LevelEmulator(rom), s = emu.snes, at = snesToPc(0x0093ea), ran: number[] = [];
    drive(s, { from: emu.bootState() }, (d) => {
      d.watch({ onRomRead: (o) => { if (o === at && s.romOffset(s.cpu.opPc) === o) ran.push(s.wram[RAM.gameMode]); } });
      d.press((m) => m === GM.level, 4000, {});
      for (let f = 0; f < 120; f++) d.frame();
    });
    return { s, ran };
  };
  const rom = fresh(), { pic } = testPicture(rom);
  writePicture(rom, { ...pic, fadeIn: 9, fadeOut: 9 });
  const a = intro(withoutRom), b = intro(rom);
  check(a.ran.length > 0 && a.ran.every((m) => m !== GM.presentsLoad) && same(a.ran, b.ran) && b.s.wram[RAM.gameMode] === GM.level && sameMachine(a.s, b.s),
    `a new file's intro level: the game runs the hook's code there too (game mode ${a.ran.map((m) => m.toString(16)).join(', ')}), the patch leaves it alone – the same machine as without it`);
}

// ---- when the screen comes ----
// with a file in up to six slots the screen comes in the frame the game's comes in; with seven a frame later
for (const n of [6, PICTURE_SLOTS]) {
  const rom = fresh(), { pic } = testPicture(rom);
  pic.slots = pic.slots.map((_, k) => (k < n ? pic.slots[0] : GFX_NONE));
  // (no tile of a slot without a file: that slot would be cleared, which takes a file's time)
  pic.tilemap = pic.tilemap.map((e) => (((e & PIC.tile) - PICTURE_FIRST_TILE) / SLOT_TILES < n ? e : (e & ~PIC.tile) | pictureTile(0, e & 0x7f)));
  writePicture(rom, pic);
  const r = run(rom), late = n === PICTURE_SLOTS ? 1 : 0;
  check(r.first === without.first && r.time === without.time + late && r.sound === without.sound && sameMachine(without.title, r.title),
    `a file in ${n} slots: the screen ${late ? 'is black a frame longer before it shows' : 'comes in the game\'s frame'}, the title screen after it is the same machine (${r.time} frames in the game mode)`);
}

// ---- the timing ----
const LOAD = without.time - GAME_TIME; // the frames the game stays on the screen after its count: its load of GFX32/33
// the game's own fade to black, as the clean game shows it after the screen
const gameFade = without.bright.slice(without.bright.findIndex((b) => b < 15));
{
  const rom = fresh(), { pic } = testPicture(rom);
  check(without.bright.slice(0, without.time).every((b) => b === 15) && gameFade.length > 15 && gameFade[gameFade.length - 1] === 0,
    `the game counts ${GAME_TIME} frames at full brightness, stays ${LOAD} more, and fades out in ${gameFade.length} frames`);
  writePicture(rom, pic);
  const timed = run(rom);
  for (const [fadeIn, time, fadeOut] of [[10, 64, 0], [0, 30, 20], [30, 5, 7], [3, 2, 40], [0, 700, 0], [0, 255, 0], [MAX_FADE, 1, MAX_FADE], [1, 300, 1], [MAX_FADE, MAX_TIME, MAX_FADE]]) {
    const p = { ...pic, fadeIn, time, fadeOut };
    writePicture(rom, p);
    const r = run(rom), what = `fade in ${fadeIn}, time ${time}, fade out ${fadeOut}`;
    // the brightness, frame by frame: the fade in from black, full for the time and the game's load, the fade out down to 1
    // and the game's step to black – or the game's own fade. (After the load the game's next frame follows at once:
    // the fade out's first frame is the load's last.)
    const want: number[] = [];
    for (let k = 0; k < fadeIn; k++) want.push(fadeInBrightness(k, fadeIn));
    const full = time + LOAD + 1;
    for (let k = 0; k < full; k++) want.push(15);
    if (fadeOut) { for (let k = 1; k <= fadeOut; k++) want.push(fadeOutBrightness(k, fadeOut)); want.push(0); } else want.push(...gameFade);
    const lasts = fadeIn + time + LOAD + (fadeOut ? fadeOut - 1 : 0);
    check(samePicture(presentsPicture(rom), p) && same(r.bright.slice(0, want.length), want) && r.bright.slice(want.length).every((b) => b === 0),
      `${what}: the screen's brightness is the fades', frame by frame (${r.bright.length} frames, ${r.bright.findIndex((b, i) => b !== (want[i] ?? 0))} the first other)`);
    check(r.time === lasts && r.first === timed.first, `${what}: the game mode lasts ${r.time} frames – the fade in, the time, the game's ${LOAD} and the fade out`);
    check(sameMachine(without.title, r.title) && r.sound === without.sound && r.torn === 0 && samePictureShown(r.state, p), `${what}: the picture shows, the sound is asked for, the title screen after it is the same machine`);
  }
  // the editor's own way to the title screen takes the longest screen too, and its look at the screen is the lit one
  {
    const emu2 = new LevelEmulator(rom), t0 = Date.now();
    let boot = '';
    try { emu2.bootState(); } catch (e) { boot = String(e); }
    const ms = Date.now() - t0, pr = reachScreens(emu2).find((x) => x.id === 'presents');
    check(!boot && !!pr && ((pr.state.ppuRegs as Uint8Array)[0x00] & 0x8f) === 0x0f, `the longest fades and time: the editor's emulator boots through them to the title screen (${ms} ms), the screen it shows is at full brightness ${boot}`);
  }
  // what is no timing
  const at = rom.data.slice(), no: string[] = [];
  for (const p of [{ ...pic, fadeIn: MAX_FADE + 1 }, { ...pic, fadeOut: -1 }, { ...pic, time: 0 }, { ...pic, time: MAX_TIME + 1 }, { ...pic, time: 1.5 }]) {
    try { writePicture(rom, p); no.push(''); } catch (e) { no.push(String(e)); }
  }
  check(no.every((e) => e) && same(rom.data, at), `a fade of more than ${MAX_FADE} frames, a time of none or of more than ${MAX_TIME}: not written (${no[2]})`);
}

// ---- other patches ----
// one that changes a hook of the picture's patch – the community's logo and fade patches of this screen, which the
// picture replaces – is refused, as for any editor hook; nothing of the ROM is changed
for (const [name, asm] of [
  ['A screen of its own at $0093EA', 'lorom\norg $0093EA\n  JSL S\n  NOP #3\nfreecode\nS:\n  LDA #$01 : STA $0D9B : LDA #$20\n  RTL\n'],
  ['A count of its own at $00940F', 'lorom\norg $00940F\n  JSL T\n  NOP\nfreecode\nT:\n  DEC $1DF5\n  RTL\n'],
]) {
  const rom = fresh(), at = rom.data.slice();
  const r = applyPatch(rom, { name, main: 'a.asm', kind: 'patch', files: new Map([['a.asm', asm]]) });
  check(!r.ok && r.errors.some((e) => /Nintendo Presents picture/.test(e)) && same(rom.data, at), `“${name}”, a patch's: refused, nothing changed (${r.errors.join(' ')})`);
}
// beside a patch that rewrites the sound's code at $0093C0, as AddmusicK does: both work
{
  const rom = fresh();
  const snd = applyPatch(rom, { name: 'Sound at $0093C0', main: 'a.asm', kind: 'patch', files: new Map([['a.asm', 'lorom\norg $0093C0\n  JSL Snd\n  NOP\nfreecode\nSnd:\n  LDA #$01 : STA $1DFC\n  RTL\n']]) });
  const { pic } = testPicture(rom);
  writePicture(rom, pic);
  const r = run(rom);
  check(snd.ok && samePictureShown(r.state, pic) && r.sound === without.sound, `beside a patch of the sound's code at $0093C0: the picture shows, the sound is asked for ${snd.errors.join(' ')}`);
}

// the sound: the game's to begin with; none, or a sound effect of one of the driver's three ports in its place –
// what the driver is sent while the screen shows; the rest of the screen and the title screen after it the same
{
  // the numbers the driver's four ports were sent while the screen showed ('…|…|…|…': $1DF9, $1DFA, $1DFB, $1DFC)
  const sent = (r: Run) => [0, 1, 2, 3].map((p) => [...new Set(r.ports.split(' ').map((f) => Number(f.split('.')[p])).filter(Boolean))].join(',')).join('|');
  const game = sent(without);
  const rom = fresh(), at = rom.data.slice();
  check(presentsPicture(rom).sound === 'game' && /^\|\|\|\d+$/.test(game) && sent(run(rom)) === game, `to begin with the sound is the game's: the driver is sent ${game}`);
  const cases: [PresentsSound, string][] = [['none', '|||'], [{ port: '1DF9', num: 0x10 }, '16|||'], [{ port: '1DFA', num: 1 }, '|1||'], [{ port: '1DFC', num: 0x1d }, '|||29'], ['game', game]];
  for (const [sound, want] of cases) {
    const pic = presentsPicture(rom);
    pic.sound = sound;
    writePicture(rom, pic);
    const r = run(rom), what = typeof sound === 'string' ? sound : `$${sound.port} ${sound.num.toString(16)}`;
    check(sameSound(presentsPicture(rom).sound, sound) && sent(r) === want, `sound ${what}: read back, the driver is sent ${sent(r)}`);
    check(r.time === without.time && r.first === without.first && same(r.bright, without.bright) && same(r.frame, without.frame) && sameMachine(without.title, r.title),
      `sound ${what}: the screen, its time and the title screen after it are the same`);
  }
  check(same(rom.data, at), 'the game\'s sound again: the ROM as it was');
  const pic = presentsPicture(rom);
  for (const bad of [{ port: '1DFB', num: 1 }, { port: '1DFC', num: 0 }, { port: '1DFC', num: 0x100 }]) {
    let refused = false;
    try { writePicture(rom, { ...pic, sound: bad as PresentsSound }); } catch { refused = true; }
    check(refused && same(rom.data, at), `a sound $${bad.port} ${bad.num.toString(16)} is refused, nothing written`);
  }
}
// beside a patch of the sound's code: the picture's own sound is the one played, none is none
{
  const rom = fresh();
  applyPatch(rom, { name: 'Sound at $0093C0', main: 'a.asm', kind: 'patch', files: new Map([['a.asm', 'lorom\norg $0093C0\n  JSL Snd\n  NOP\nfreecode\nSnd:\n  LDA #$01 : STA $1DFC\n  RTL\n']]) });
  const pic = presentsPicture(rom);
  pic.sound = { port: '1DF9', num: 5 };
  writePicture(rom, pic);
  const r = run(rom), sfx = r.ports.split(' ').map((f) => f.split('.'));
  check(sfx.some((f) => f[0] === '5') && sfx.every((f) => f[3] === '0'), 'beside a patch of the sound\'s code at $0093C0: the picture\'s sound is sent, the game\'s is not');
}

// the song: the game's to begin with (the clean game asks for none); a number or none in its place
{
  const rom = fresh(), at = rom.data.slice(), emu = new LevelEmulator(rom);
  const asks = gameSound(emu);
  check(asks.song === null && asks.sound?.port === '1DFC' && asks.sound.num === 1, `the game's own code asks for no song and the sound effect $${asks.sound?.port} ${asks.sound?.num}`);
  const songs = (r: Run) => [...new Set(r.ports.split(' ').map((f) => f.split('.')[2]).filter((v) => v !== '0'))].join(',');
  for (const [song, want] of [[0x12, '18'], ['none', ''], ['game', '']] as [PresentsSong, string][]) {
    const pic = presentsPicture(rom);
    pic.song = song;
    writePicture(rom, pic);
    const r = run(rom);
    check(presentsPicture(rom).song === song && songs(r) === want && r.sound.includes(`${RAM.sfxRequest.toString(16)}=1`), `song ${song}: read back, the driver is sent the song “${songs(r)}” and the game's sound effect`);
  }
  check(same(rom.data, at), 'the game\'s song again: the ROM as it was');
  const g = gameSound(new LevelEmulator(rom)), pic = presentsPicture(rom);
  pic.sound = { port: '1DF9', num: 7 }; pic.song = 0x12;
  writePicture(rom, pic);
  const own = gameSound(new LevelEmulator(rom));
  check(own.song === g.song && own.sound?.port === '1DFC' && own.sound.num === 1, 'with a song and a sound effect of the picture\'s own, the game\'s own code is still seen to ask for its own');
  let refused = false;
  try { writePicture(rom, { ...pic, song: 0x100 }); } catch { refused = true; }
  check(refused, 'a song 100 is refused');
}
// With AddmusicK (a song inserted): the game's sound is a song (AddmusicK rewrites the code at $0093C0) and no sound
// effect; the picture's song takes its place, none is silence – heard with the sound unit emulated
{
  await loadApu();
  const rom = fresh(), p = emptyMusicProject();
  const [mine] = addSongs(p, songsFromZip('Square Test.zip', testSongZip()));
  const ins = await saveMusicProject(rom, p);
  const asks = gameSound(new LevelEmulator(rom));
  check(ins.ok && asks.song !== null && asks.sound === null, `with AddmusicK the game's own code asks for a song (${asks.song?.toString(16)}) and no sound effect`);
  // the loudest sample and the songs asked for, from power-on until the screen is left
  const heard = (song: PresentsSong, sound: PresentsSound) => {
    const pic = presentsPicture(rom);
    pic.song = song; pic.sound = sound;
    writePicture(rom, pic);
    const s = new Snes(rom.data), w = s.wram;
    s.apu = new Apu();
    s.powerOn();
    let peak = 0;
    for (let f = 0; f < 900 && w[RAM.gameMode] <= GM.presents; f++) {
      s.runFrame();
      if (s.audio) for (const v of s.audio) peak = Math.max(peak, Math.abs(v));
    }
    return peak;
  };
  const game = heard('game', 'game'), none = heard('none', 'game'), own = heard(mine.num, 'none'), sfx = heard('none', { port: '1DFC', num: 1 }), both = heard('game', { port: '1DFC', num: 1 });
  check(game > 500 && none === 0, `with AddmusicK: the game's song sounds (peak ${game}), no song is silence (${none})`);
  check(own > 500, `with AddmusicK: a song of the music project in its place sounds (peak ${own})`);
  check(sfx < 200 && both > game, `with AddmusicK: a sound effect without a song is as good as silent (peak ${sfx}), with the game's song it sounds (${both})`);
}

if (bad) { console.log(`${bad} FAILED`); process.exit(1); }
console.log('all ok');
