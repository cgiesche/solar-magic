// What the page of Nintendo Presents' picture (ui/presentspicpage.ts) does with the picture (presentspicture.ts),
// without the DOM: what the emulated game says of the screen, kept while the ROM bytes it read are as they were
// (whether a picture can be made, what the game writes itself); the picture as the game draws it, with a picture not
// written yet in its place (a stroke being painted, a colour being dragged, a picture about to be imported); the
// cells of the tilemap on the screen; the brush put on the tilemap and taken from it; a picture to begin with; a
// change of the picture written; and a picture written from an image (picturereduce.ts).

import type { LevelEmulator } from './levelemu.ts';
import type { SnesState } from './snes.ts';
import type { LeftOut } from './bootsnapshot.ts';
import { PPU } from './ppu.ts';
import { holds, type RomReads } from './romdeps.ts';
import { emptyPicture, presentsPicture, writePicture, pictureFit, gameWrites, putPicture, bg1Chars, showsBg1, pictureDataMask, fitsPictureSlot, pictureTile,
  PICTURE_COLS, PICTURE_ROWS, PICTURE_COLOURS, PICTURE_FIRST_TILE, PICTURE_CHARS, PICTURE_SLOTS, SLOT_TILES, MAX_TIME, type PresentsPicture, type PictureFit } from './presentspicture.ts';
import { reducedFiles, WORD, type Reduced } from './picturereduce.ts';
import { GFX_NONE, freeGfx } from './patches.ts';
import { importGfxFile } from './gfxfiles.ts';

const W = 256, H = 224;

// ---- what the emulated game says, kept ----
// (the picture's own bytes are left out, of the boot inside the run too: the game reads them on the way, what is
// asked here is the same with another picture. The slots' numbers lie in the ROM page of the patch's code, which is
// read whole: a slot's change asks again, a stroke or a colour does not.)
const PICTURE_DATA: LeftOut = { what: 'Nintendo Presents picture', mask: pictureDataMask, boot: true };
interface Kept<T> { gen: number; reads: RomReads; result: T }
function keptBy<T>(learn: (emu: LevelEmulator) => T): (emu: LevelEmulator) => T {
  const kept = new WeakMap<LevelEmulator, Kept<T>>();
  return (emu) => {
    const had = kept.get(emu);
    if (had && holds(emu.rom, had)) return had.result;
    const r = emu.record('behaviour', () => learn(emu), { base: null, leavesOut: PICTURE_DATA });
    kept.set(emu, { gen: r.gen, reads: r.reads, result: r.result });
    return r.result;
  };
}
// Whether a picture can be made (pictureFit), and what the game writes itself while the screen shows (gameWrites):
// each run from power-on once, and again when a ROM byte the game read for it changed.
export const keptPictureFit: (emu: LevelEmulator) => PictureFit = keptBy(pictureFit);
export const keptGameWrites: (emu: LevelEmulator) => { colours: number[]; tiles: number[]; time: number } = keptBy(gameWrites);

// Whether the ROM's changes since generation `gen` are the picture's own bytes only (`before`: pictureDataMask then):
// a stroke, a colour, a slot's file number, the logo shown or not – written, undone or done again. Then the machine
// that showed the screen shows it with the ROM's picture put (pictureView), and what the game does on the screen but
// for the picture is as it was: nothing is to be emulated again. False too where the changes are no longer known.
export function pictureOnlyChange(emu: LevelEmulator, gen: number, before: Uint8Array): boolean {
  const rom = emu.rom, changes = rom.changesSince(gen);
  if (!changes || !presentsPicture(rom)) return false;
  const now = pictureDataMask(rom);
  return changes.every(([start, end]) => { for (let a = start; a < end; a++) if (!before[a] && !now[a]) return false; return true; });
}

// ---- the picture drawn ----
export interface PictureView {
  frame: Uint32Array; // 256 × 224, as the game draws it
  shows: boolean; // the machine has BG1 on its main screen, as with a picture (false: `pic` was not put)
  vram: Uint8Array; // the machine's, with the picture put
  cgram: Uint8Array;
  charBase: number; // BG1's graphics in VRAM (bytes): a tilemap entry's tile 000
  // The screen pixel of the tilemap's first entry's top left, by BG1's scroll as the game set it. The editor's PPU
  // shows a BG's line `scroll + y` at the screen's line y, where a console shows `scroll + y + 1` (#570): with the
  // patch's scroll of -1 the tilemap starts at line 1 here. When the PPU is put right, this is the one place to follow
  // it – the page's cells are these.
  origin: { x: number; y: number };
}

// Nintendo Presents as the game draws it from the machine `state`; with `pic`, that picture in place of the ROM's (as
// putPicture puts it; `files`: a slot's file as bytes instead of the ROM's). The state is not changed; the emulator's
// machine is left after the frames drawn.
export function pictureView(emu: LevelEmulator, state: SnesState, pic?: PresentsPicture | null, files?: (Uint8Array | null)[]): PictureView {
  const s = emu.snes, ppu = new PPU(s), hook = s.hook;
  s.rom = emu.rom.data; // (the ROM as it is now: the frames run its code)
  s.loadState(state);
  const shows = pic ? putPicture(s, emu.rom, pic, files) : showsBg1(s.ppuRegs);
  s.ppu = ppu;
  s.hook = null;
  s.joy1 = 0;
  try {
    // (two frames, as every screen's picture: the first is drawn before the NMI sets the scroll of a PPU new to it)
    s.runFrame();
    s.runFrame();
  } finally {
    s.ppu = null;
    s.hook = hook;
  }
  return { frame: ppu.frame.slice(), shows, vram: s.vram.slice(), cgram: s.cgram.slice(), charBase: shows ? bg1Chars(s.ppuRegs) : PICTURE_CHARS,
    origin: { x: -ppu.hofs[0] & 0xff, y: -ppu.vofs[0] & 0xff } };
}

// ---- the tilemap's cells on the screen ----
export interface Cells { x: number; y: number; w: number; h: number }
// the cell at screen pixel (px, py); null: none (off the screen, or a row below the picture's)
export function pictureCellAt(v: Pick<PictureView, 'origin'>, px: number, py: number): { x: number; y: number } | null {
  if (px < 0 || py < 0 || px >= W || py >= H) return null;
  const x = ((Math.floor(px) - v.origin.x) & 0xff) >> 3, y = ((Math.floor(py) - v.origin.y) & 0xff) >> 3;
  return x < PICTURE_COLS && y < PICTURE_ROWS ? { x, y } : null;
}
// the cells' rectangle in screen pixels, as much of it as is on the screen (null: none of it)
export function pictureCellBox(v: Pick<PictureView, 'origin'>, r: Cells): Cells | null {
  const x0 = Math.max(0, v.origin.x + r.x * 8), y0 = Math.max(0, v.origin.y + r.y * 8);
  const x1 = Math.min(W, v.origin.x + Math.min(PICTURE_COLS, r.x + r.w) * 8), y1 = Math.min(H, v.origin.y + Math.min(PICTURE_ROWS, r.y + r.h) * 8);
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

// ---- the brush ----
// tilemap entries, row by row (the app's Brush)
export interface PictureBrush { w: number; h: number; tiles: number[] }
// the brush put with its top left at cell (cx, cy), what of it is on the tilemap; whether an entry changed
export function stampPicture(tilemap: Uint16Array, b: PictureBrush, cx: number, cy: number): boolean {
  let changed = false;
  b.tiles.forEach((e, k) => {
    const x = cx + (k % b.w), y = cy + Math.floor(k / b.w);
    if (x < 0 || y < 0 || x >= PICTURE_COLS || y >= PICTURE_ROWS || tilemap[y * PICTURE_COLS + x] === e) return;
    tilemap[y * PICTURE_COLS + x] = e;
    changed = true;
  });
  return changed;
}
// the cells' entries as a brush (what of the rectangle is on the tilemap)
export function pickPicture(tilemap: Uint16Array, r: Cells): PictureBrush {
  const w = Math.min(r.w, PICTURE_COLS - r.x), h = Math.min(r.h, PICTURE_ROWS - r.y);
  return { w, h, tiles: Array.from({ length: w * h }, (_, k) => tilemap[(r.y + Math.floor(k / w)) * PICTURE_COLS + r.x + (k % w)]) };
}

// ---- a picture to begin with ----
// A tile without a pixel to fill a picture with and to erase with: the first of the tiles before the slots' (the
// logo's graphics file, which the game has loaded whatever the slots hold) that is empty in `vram` (a machine's on
// this screen) and not one the game writes itself (`taken`: gameWrites' tiles). Without one: the first slot's first.
export function blankPictureTile(vram: Uint8Array, taken: number[], charBase = PICTURE_CHARS): number {
  for (let t = 0; t < PICTURE_FIRST_TILE; t++) {
    if (taken.includes(t)) continue;
    let blank = true;
    for (let k = 0; k < 32 && blank; k++) blank = vram[(charBase + t * 32 + k) & 0xffff] === 0;
    if (blank) return t;
  }
  return PICTURE_FIRST_TILE;
}

// The picture a screen without one begins with, which shows what the screen showed: no files, every tile an empty one
// of the logo's file (blankPictureTile; `state`: the machine showing the screen), the logo over it, the back area
// colour the screen's. The other colours are the BG palettes as the game has them on its title screen (the
// emulator's boot) – colours to see a slot's tiles in until the palette is the picture's own; the game's own on this
// screen are black. No fades, and the time the game counts now.
export function newPicture(emu: LevelEmulator, state: SnesState): PresentsPicture {
  const pic = emptyPicture(), title = emu.bootState().cgram as Uint8Array, here = state.cgram as Uint8Array, game = keptGameWrites(emu);
  pic.tilemap.fill(blankPictureTile(state.vram as Uint8Array, game.tiles));
  if (game.time >= 1 && game.time <= MAX_TIME) pic.time = game.time;
  for (let i = 1; i < PICTURE_COLOURS; i++) pic.palette[i] = (title[i * 2] | (title[i * 2 + 1] << 8)) & 0x7fff;
  pic.palette[0] = (here[0] | (here[1] << 8)) & 0x7fff;
  return pic;
}

// ---- a change written ----
// The ROM's picture changed and written (for one ROM edit). Throws without a picture, and what writePicture throws.
export function changePicture(emu: LevelEmulator, change: (pic: PresentsPicture) => void): PresentsPicture {
  const pic = presentsPicture(emu.rom);
  if (!pic) throw new Error('Nintendo Presents has no picture');
  change(pic);
  writePicture(emu, pic);
  return pic;
}

// ---- a picture from an image ----
// The graphics files of the ROM's picture that an import may write over (`over`): its slots' files, each once, in the
// slots' order. (Whether anything else shows them – a level, the overworld – is not known here: the page asks.)
export function pictureFiles(emu: LevelEmulator): number[] {
  const pic = presentsPicture(emu.rom);
  return pic ? [...new Set(pic.slots.filter((n) => n !== GFX_NONE && fitsPictureSlot(emu.rom, n)))] : [];
}

// The file numbers the `count` graphics files of an image take: with `over`, the picture's present files first
// (pictureFiles: they are written over); then free ExGFX numbers. Throws where there are not enough of them.
export function importFileNumbers(emu: LevelEmulator, count: number, over: boolean): number[] {
  const nums = over ? pictureFiles(emu).slice(0, count) : [], taken = new Set(nums);
  while (nums.length < count) {
    const n = freeGfx(emu.rom, taken);
    if (n < 0) throw new Error('No ExGFX number is free for the picture\'s graphics files');
    nums.push(n);
    taken.add(n);
  }
  return nums;
}

// A reduced image (picturereduce.ts) written as the picture, for one ROM edit: its tiles as graphics files
// (importFileNumbers) in the first slots – the others without a file –, its palette and its tilemap. A picture there
// is replaced and keeps its timing; without one the picture is made as newPicture makes it (`state`: the machine
// showing the screen), which installs the patch. Graphics files of the picture replaced are not removed. Throws what
// writePicture throws.
export function importPicture(emu: LevelEmulator, state: SnesState, r: Reduced, opts: { logo: boolean; over: boolean }): { pic: PresentsPicture; files: number[] } {
  const rom = emu.rom, data = reducedFiles(r);
  if (data.length > PICTURE_SLOTS) throw new Error(`The image needs ${data.length} graphics files: the picture has ${PICTURE_SLOTS} slots`);
  const pic = presentsPicture(rom) ?? newPicture(emu, state), files = importFileNumbers(emu, data.length, opts.over);
  files.forEach((n, k) => importGfxFile(rom, n, data[k]));
  pic.slots = Array.from({ length: PICTURE_SLOTS }, (_, k) => files[k] ?? GFX_NONE);
  pic.palette.set(r.palette);
  for (let i = 0; i < pic.tilemap.length; i++) {
    const e = r.tilemap[i], t = e & WORD.tile;
    pic.tilemap[i] = pictureTile(Math.floor(t / SLOT_TILES), t % SLOT_TILES) | (e & ~WORD.tile);
  }
  pic.logo = opts.logo;
  writePicture(emu, pic);
  return { pic, files };
}
