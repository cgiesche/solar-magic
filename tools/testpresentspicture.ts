// Nintendo Presents' picture (presentspicture.ts): a picture written – its patch installed then, not before – and the
// game emulated from power-on: VRAM, CGRAM and the screen are the picture's, pixel by pixel, the clean game's logo
// over it or left out; the time, the sound and the title screen after it are as without; written again, removed (the
// ROM as before); what can't be written; a screen another patch draws, or the game sets up another way, gets none.
// The picture's timing: the screen's brightness over the frames is the fades set, the game mode lasts the time set
// (more than the game's byte holds too), the title screen after it is the same machine; beside a patch that fades or
// times the screen itself the picture is made without, and the time is the game's.
import { Rom, snesToPc } from '../src/core/rom.ts';
import { Snes, type SnesState } from '../src/core/snes.ts';
import { PPU } from '../src/core/ppu.ts';
import { LevelEmulator } from '../src/core/levelemu.ts';
import { GM, RAM } from '../src/core/ram.ts';
import { loadAsar } from '../src/core/asar.ts';
import { applyPatch } from '../src/core/patchapply.ts';
import { listPatches } from '../src/core/patchreg.ts';
import { importGfxFile } from '../src/core/gfxfiles.ts';
import { decodeTile } from '../src/core/gfx.ts';
import { reachScreens } from '../src/core/pregame.ts';
import { learnPresents } from '../src/core/presents.ts';
import { emptyPicture, writePicture, removePicture, presentsPicture, picturePatch, pictureFit, presentsDrawing, gameColours, shownPicture, fitsPictureSlot, pictureTile,
  pictureTiming, timingFit, gameWrites, fadeInBrightness, fadeOutBrightness, GAME_TIME, MAX_FADE, MAX_TIME, PIC, PICTURE_COLS, PICTURE_ROWS, PICTURE_SLOTS, PICTURE_COLOURS, PICTURE_FIRST_TILE, SLOT_TILES, SLOT_BYTES, type PresentsPicture } from '../src/core/presentspicture.ts';
import { editorImage } from './fixture.ts';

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
}
function run(rom: Rom): Run {
  const s = new Snes(rom.data), ppu = new PPU(s), w = s.wram, sound: string[] = [], ports: string[] = [];
  s.ppu = ppu;
  s.hook = { onWramWrite: (a, v) => { if ((a === RAM.sfxRequest || a === RAM.musicRequest) && v && w[RAM.gameMode] < GM.title) sound.push(`${a.toString(16)}=${v}`); } };
  s.powerOn();
  let first = -1, time = 0, frame: Uint32Array | null = null, state: SnesState | null = null, torn = 0, key = '', loading = false;
  const bright: number[] = [];
  let lit = -1;
  const shows = () => { const p = shownPicture(s.saveState()); return p ? `${p.tilemap.join()}|${p.palette.filter((_, i) => !GAME.includes(i)).join()}|${p.tiles.subarray(PICTURE_FIRST_TILE * 64).join()}` : ''; };
  for (let f = 0; f < 6000 && w[RAM.gameMode] !== GM.title; f++) {
    s.runFrame();
    const m = w[RAM.gameMode], inidisp = s.ppuRegs[0x00], last = lit;
    lit = inidisp;
    if (first >= 0 || m === GM.presents) { if (inidisp & 0x80) loading = true; else if (!loading) bright.push(inidisp & 0x0f); }
    if (m === GM.presents) {
      if (first < 0) first = f;
      ports.push(Array.from(s.apuIn).join('.'));
      ++time;
      // (the picture taken at the screen's 32nd frame, or the first after it that is lit as the one before – with a fade in: after it)
      if (!frame && time >= 32 && (inidisp & 0x0f) && inidisp === last) { frame = ppu.frame.slice(); state = s.saveState(); key = shows(); }
    } else if (first >= 0 && inidisp & 0x80) loading = true; // (the screen off: the title screen loads)
    else if (first >= 0 && !loading && (inidisp & 0x0f) && shows() !== key) torn++;
  }
  s.hook = null;
  return { first, time, frame: frame!, state: state!, sound: sound.join(' '), ports: ports.join(' '), torn, title: s, bright };
}

// The picture's screen as colours (15 bit), without the logo: each entry's tile from its slot's file, flipped, in its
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
// The picture's screen as the editor's emulator draws it: one line lower than the console (which shows a BG from its
// second line on, the patch's scroll of -1 making that the picture's first), the top line the picture's first again.
function emulated(want: Uint16Array): Uint16Array {
  const out = new Uint16Array(W * H);
  out.set(want.subarray(0, W * (H - 1)), W);
  out.set(want.subarray(0, W));
  return out;
}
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
  const pic = emptyPicture(), files = new Map<number, Uint8Array>(), used = [0, 3, PICTURE_SLOTS - 1];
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
const samePicture = (a: PresentsPicture | null, b: PresentsPicture) => !!a && same(a.slots, b.slots) && same(a.palette, b.palette) && same(a.tilemap, b.tilemap) && a.logo === b.logo
  && a.fadeIn === b.fadeIn && a.time === b.time && a.fadeOut === b.fadeOut;
const rats = (rom: Rom) => rom.scanRats().length;
// the ROM's blocks in free space, whatever their place
const payloads = (rom: Rom) => rom.scanRats().map((b) => rom.data.subarray(b.start + 8, b.start + 8 + b.size).join()).sort().join('|');

// the palette's colours the game writes itself every frame (its flashing yellow): not compared
const GAME = gameColours(new LevelEmulator(fresh()));
const samePalette = (a: ArrayLike<number>, b: ArrayLike<number>) => a.length === b.length && Array.from(a).every((x, i) => x === b[i] || GAME.includes(i));
const clean = run(fresh());
check(same(GAME, [0x64]), `the game writes one of the palette's colours itself while the screen shows: ${GAME.map((c) => c.toString(16)).join(', ')}`);
{
  // without a picture: nothing is read as one, nothing of the ROM changed by asking
  const rom = fresh(), emu = new LevelEmulator(rom);
  check(presentsPicture(rom) === null && picturePatch(rom) === null && shownPicture(clean.state) === null, 'the clean game: no picture in the ROM, none shown');
  const d = presentsDrawing(emu), fit = pictureFit(emu);
  check(d.setup && d.by.length === 0 && fit.ok, 'the clean game runs its setup of the screen as far as the hook, no patch draws: a picture can be made');
  check(emu.snes.hook === null && same(rom.data, base), 'asking changed nothing of the ROM, the emulator left without a hook');

  // a picture written: the patch installed, the data read back
  const { pic, files } = testPicture(rom), before = rom.data.slice(), blocks = payloads(rom);
  const t0 = Date.now();
  writePicture(emu, pic);
  const ms = Date.now() - t0, entry = picturePatch(rom), blocks1 = rats(rom);
  check(!!entry && samePicture(presentsPicture(rom), pic), `written: the patch installed, the picture read back (${ms} ms)`);
  const hook = snesToPc(0x0093ea);
  const tick = snesToPc(0x00940f);
  let changed = 0, outside = 0;
  for (let o = 0; o < 0x80000; o++) if (rom.data[o] !== before[o]) { changed++; if ((o < hook || o >= hook + 7) && (o < tick || o >= tick + 5) && !(o >= 0x7fd7 && o < 0x7fe0)) outside++; }
  check(changed > 0 && outside === 0 && same(rom.data.subarray(snesToPc(0x0093c0), snesToPc(0x0093c5)), base.subarray(snesToPc(0x0093c0), snesToPc(0x0093c5))),
    `of the game's code only the 7 bytes at $0093EA and the 5 at $00940F changed; the sound's code at $0093C0 is the game's (${changed} bytes, ${outside} elsewhere)`);
  check(pictureTiming(rom) && timingFit(emu).ok && pic.fadeIn === 0 && pic.fadeOut === 0 && pic.time === GAME_TIME, 'the patch times the screen: no fades, the clean game\'s time');

  // the game emulated: VRAM, CGRAM and the screen are the picture's
  const r = run(rom), shown = shownPicture(r.state);
  check(!!shown && same(shown.tilemap, pic.tilemap) && samePalette(shown.palette, pic.palette), 'emulated to Nintendo Presents: BG1\'s tilemap and the palette in CGRAM are the picture\'s');
  let tiles = 0;
  const px = new Uint8Array(64);
  pic.slots.forEach((n, k) => {
    if (!files.has(n)) return;
    for (let t = 0; t < SLOT_TILES; t++) { decodeTile(files.get(n)!, t * 32, 4, px); const at = pictureTile(k, t) * 64; if (px.every((p, i) => shown!.tiles[at + i] === p)) tiles++; }
  });
  check(tiles === 3 * SLOT_TILES, `the slots' files are BG1's tiles from ${PICTURE_FIRST_TILE.toString(16)} on (${tiles} of ${3 * SLOT_TILES} tiles)`);
  check(shown!.logo, 'the OBJ are on the main screen');
  // the screen: the clean game's logo where it has a pixel, the picture everywhere else
  const want = emulated(expected(pic, files)), back = clean.frame[0];
  let logoPx = 0, logoBad = 0;
  const rest = r.frame.slice(), restWant = want.slice();
  for (let i = 0; i < W * H; i++) if (clean.frame[i] !== back) { logoPx++; if (r.frame[i] !== clean.frame[i]) logoBad++; rest[i] = rest[0]; restWant[i] = restWant[0]; }
  check(logoPx > 100 && logoBad === 0, `the clean game's logo still shows, over the picture (${logoPx} pixels, ${logoBad} other)`);
  const wrong = wrongPixels(rest, restWant);
  check(wrong === 0, `every other pixel of the screen is the picture's: tile, flip and palette (${wrong} wrong)`);
  // the time, the sound, the way on
  check(r.time === clean.time && r.time > 0x40 && same(r.bright, clean.bright), `the time and the brightness of every frame are as before: ${r.time} frames (first shown in frame ${r.first}, the clean game's in ${clean.first})`);
  check(r.sound === clean.sound && r.sound !== '' && r.ports === clean.ports, `the sound is as before: asked for ${r.sound}, the driver's ports the same every frame`);
  check(r.torn === 0, 'while the screen fades out and the title screen loads, no lit frame shows another picture');
  const a = clean.title, b = r.title;
  check(same(a.vram, b.vram) && same(a.cgram, b.cgram) && same(a.ppuRegs, b.ppuRegs) && same(a.wram, b.wram) && same(a.oam, b.oam), 'the title screen after it: VRAM, CGRAM, the PPU\'s registers, RAM and OAM as without a picture');
  // the editor's own look at the screen
  const emu2 = new LevelEmulator(rom), pr = reachScreens(emu2).find((x) => x.id === 'presents');
  const logo = pr ? learnPresents(emu2, pr) : null;
  check(!!pr && samePictureShown(pr.state, pic) && logo?.objs.length === 4 && logo.time === null, 'reached as a screen of the pre-game with the picture; the logo\'s tiles are found as before, the time is no byte of the game\'s now');

  // without the logo: no OBJ, the whole screen the picture's
  const none = { ...pic, logo: false };
  writePicture(emu, none);
  const r2 = run(rom);
  check(samePicture(presentsPicture(rom), none) && shownPicture(r2.state)?.logo === false && wrongPixels(r2.frame, want) === 0, 'written without the logo: no OBJ on the main screen, every pixel the picture\'s');
  check(listPatches(rom).filter((p) => p.kind === 'presentspic').length === 1 && rats(rom) === blocks1, 'written again: the same patch, no block more in the ROM');

  // written again with another tilemap: the bytes in place, the tilemap's block replaced
  const n1 = rats(rom), other = { ...pic, tilemap: pic.tilemap.map((v) => v ^ PIC.flipX), slots: pic.slots.map((n, k) => (k === 1 ? pic.slots[0] : n)) };
  writePicture(emu, other);
  check(rats(rom) === n1 && samePicture(presentsPicture(rom), other) && pictureFit(emu).ok, 'another tilemap and a file in two slots: read back, no block more in the ROM');
  const r3 = run(rom), sh3 = shownPicture(r3.state)!;
  check(same(sh3.tilemap, other.tilemap) && same(sh3.tiles.subarray(pictureTile(1, 0) * 64, pictureTile(2, 0) * 64), sh3.tiles.subarray(pictureTile(0, 0) * 64, pictureTile(1, 0) * 64)), 'emulated: the game shows it');

  // what can't be written
  const at = rom.data.slice(), no: string[] = [];
  for (const p of [{ ...pic, slots: pic.slots.map((n, k) => (k === 2 ? 0x14 : n)) }, { ...pic, slots: pic.slots.slice(1) }, { ...pic, tilemap: pic.tilemap.subarray(1) }, { ...pic, slots: pic.slots.map((n, k) => (k === 2 ? 0x90 : n)) }]) {
    try { writePicture(emu, p); no.push(''); } catch (e) { no.push(String(e)); }
  }
  check(no.every((e) => e) && same(rom.data, at) && fitsPictureSlot(rom, 0x80) && !fitsPictureSlot(rom, 0x14) && !fitsPictureSlot(rom, 0x90),
    `one of the game's 3bpp files, a file that isn't there, slots or a tilemap of another size: not written (${no[0]})`);

  // removed: the ROM as before the first picture
  removePicture(rom);
  // (the patch registry's block is written anew with every patch applied or removed: the same bytes at another place)
  check(presentsPicture(rom) === null && picturePatch(rom) === null && same(rom.data.subarray(0, 0x80000), before.subarray(0, 0x80000)) && payloads(rom) === blocks && rom.data.length === before.length,
    'removed: no picture, the game\'s code and the blocks in free space as before the first one');
  const r4 = run(rom);
  check(same(r4.frame, clean.frame) && r4.first === clean.first, 'and the screen is the game\'s again');
}
function samePictureShown(st: SnesState, pic: PresentsPicture): boolean {
  const p = shownPicture(st);
  return !!p && same(p.tilemap, pic.tilemap) && samePalette(p.palette, pic.palette) && p.logo === pic.logo;
}

// ---- the timing ----
const LOAD = clean.time - GAME_TIME; // the frames the game stays on the screen after its count: its load of GFX32/33
const sameMachine = (a: Snes, b: Snes) => same(a.vram, b.vram) && same(a.cgram, b.cgram) && same(a.ppuRegs, b.ppuRegs) && same(a.wram, b.wram) && same(a.oam, b.oam);
// the game's own fade to black, as the clean game shows it after the screen
const gameFade = clean.bright.slice(clean.bright.findIndex((b) => b < 15));
{
  const rom = fresh(), emu = new LevelEmulator(rom), { pic } = testPicture(rom);
  check(gameWrites(emu).time === GAME_TIME && clean.bright.slice(0, clean.time).every((b) => b === 15) && gameFade.length > 15 && gameFade[gameFade.length - 1] === 0,
    `the clean game counts ${GAME_TIME} frames at full brightness, stays ${LOAD} more, and fades out in ${gameFade.length} frames`);
  writePicture(emu, pic);
  const timed = run(rom);
  for (const [fadeIn, time, fadeOut] of [[10, 64, 0], [0, 30, 20], [30, 5, 7], [3, 2, 40], [0, 700, 0], [0, 255, 0], [MAX_FADE, 1, MAX_FADE], [1, 300, 1], [MAX_FADE, MAX_TIME, MAX_FADE]]) {
    const p = { ...pic, fadeIn, time, fadeOut };
    writePicture(emu, p);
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
    check(sameMachine(clean.title, r.title) && r.sound === clean.sound && r.torn === 0 && samePictureShown(r.state, p), `${what}: the picture shows, the sound is asked for, the title screen after it is the same machine`);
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
    try { writePicture(emu, p); no.push(''); } catch (e) { no.push(String(e)); }
  }
  check(no.every((e) => e) && same(rom.data, at), `a fade of more than ${MAX_FADE} frames, a time of none or of more than ${MAX_TIME}: not written (${no[2]})`);
  removePicture(rom);
  check(same(rom.data.subarray(0, 0x80000), base.subarray(0, 0x80000)) && same(run(rom).bright, clean.bright), 'removed: the game\'s code is its own, the screen\'s brightness the game\'s');
}
// beside a patch that times or fades the screen itself (as the community's Intro Logo and fade patches do): the
// picture is made without the timing, the time is the game's
for (const [name, asm] of [
  ['A count of its own', 'lorom\norg $00940F\n  JSL T\n  NOP\nfreecode\nT:\n  DEC $1DF5 : BEQ +\n  REP #$20 : LDA #$9419 : STA $01,s : SEP #$20\n+ RTL\n'],
  ['A brightness of its own', 'lorom\norg $0093CA\n  JSL B\n  NOP\nfreecode\nB:\n  LDA #$0E : STA $0DAE\n  RTL\n'],
]) {
  const rom = fresh(), emu = new LevelEmulator(rom);
  const other = applyPatch(rom, { name, main: 'a.asm', kind: 'patch', files: new Map([['a.asm', asm]]) });
  const d = presentsDrawing(emu), fit = timingFit(emu), { pic } = testPicture(rom);
  let err = '';
  try { writePicture(emu, { ...pic, fadeIn: 20, time: 300, fadeOut: 20 }); } catch (e) { err = String(e); }
  const r = run(rom), fit2 = timingFit(emu);
  check(other.ok && d.timedBy.map((p) => p.name).join() === name && !fit.ok && fit.by.join() === name && pictureFit(emu).ok, `“${name}”, a patch's: named, the picture's patch would not time the screen (${fit.ok ? '' : fit.why})`);
  check(!err && !pictureTiming(rom) && !fit2.ok && samePictureShown(r.state, pic) && r.time === clean.time && r.bright.slice(0, r.time).every((b) => b === r.bright[0]) && r.bright[0] >= 14,
    `beside it the picture is made without the timing: it shows, the time (${r.time} frames) and the brightness are the game's and that patch's ${err}`);
  const tick = snesToPc(0x00940f);
  check(name !== 'A brightness of its own' || same(rom.data.subarray(tick, tick + 12), base.subarray(tick, tick + 12)), 'the game\'s count at $00940F is not hooked');
}

// beside a patch that rewrites the sound's code at $0093C0, as AddmusicK does: a picture is made, both work
{
  const rom = fresh(), emu = new LevelEmulator(rom);
  const snd = applyPatch(rom, { name: 'Sound at $0093C0', main: 'a.asm', kind: 'patch', files: new Map([['a.asm', 'lorom\norg $0093C0\n  JSL Snd\n  NOP\nfreecode\nSnd:\n  LDA #$01 : STA $1DFC\n  RTL\n']]) });
  const { pic } = testPicture(rom);
  let err = '';
  try { writePicture(emu, pic); } catch (e) { err = String(e); }
  const r = run(rom);
  check(snd.ok && !err && samePictureShown(r.state, pic) && r.sound === clean.sound, `beside a patch of the sound's code at $0093C0: the picture shows, the sound is asked for ${err}`);
}

// a screen another patch draws (the logo's OBJ written by a patch's code, as the community's larger logos are): no picture
{
  const rom = fresh(), emu = new LevelEmulator(rom);
  const logo = applyPatch(rom, { name: 'A logo of its own', main: 'a.asm', kind: 'patch', files: new Map([['a.asm', 'lorom\norg $0093A4\n  JSL Y\n  NOP\nfreecode\nY:\n  LDA #$50 : STA $0201,y\n  RTL\n']]) });
  const { pic } = testPicture(rom), at = rom.data.slice(), d = presentsDrawing(emu), fit = pictureFit(emu);
  let err = '';
  try { writePicture(emu, pic); } catch (e) { err = String(e); }
  check(logo.ok && d.setup && d.by.map((p) => p.name).join() === 'A logo of its own' && !fit.ok && fit.by.join() === 'A logo of its own' && !!err && same(rom.data, at) && picturePatch(rom) === null,
    `a patch draws the logo: named, no picture made, nothing written (${err})`);
}

// a game that doesn't run its setup of the screen as far as the hook: no picture
{
  const rom = fresh(), emu = new LevelEmulator(rom);
  rom.writeAt(snesToPc(0x0093e3), Uint8Array.from([0xa2, 0x10, 0xa0, 0x04, 0xa9, 0x01, 0x8d, 0x9b, 0x0d, 0xa9, 0x20, 0x80, 0x01])); // LDX #$10 : LDY #$04 : LDA #$01 : STA $0D9B : LDA #$20 : BRA $0093F1
  const { pic } = testPicture(rom), at = rom.data.slice(), fit = pictureFit(emu);
  let err = '';
  try { writePicture(emu, pic); } catch (e) { err = String(e); }
  check(run(rom).time === clean.time && !fit.ok && fit.by.length === 0 && !!err && same(rom.data, at), `the game's setup goes another way than through the hook: no picture made (${err})`);
}
// the hook's place is not the game's code: no picture
{
  const rom = fresh(), emu = new LevelEmulator(rom);
  rom.writeAt(snesToPc(0x0093ea), Uint8Array.from([0xa9, 0x01, 0x8d, 0x9b, 0x0d, 0xa9, 0x00])); // … LDA #$00: no colour math
  const fit = pictureFit(emu);
  check(!fit.ok && /\$0093EA/.test(fit.why), `the code at the hook is not the game's own: no picture made (${fit.ok ? '' : fit.why})`);
}

if (bad) { console.log(`${bad} FAILED`); process.exit(1); }
console.log('all ok');
