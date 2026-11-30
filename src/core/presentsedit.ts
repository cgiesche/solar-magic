// What the page of Nintendo Presents' picture (ui/presentspicpage.ts) does with the picture (presentspicture.ts),
// without the DOM: what the emulated game says of the screen, kept while the ROM bytes it read are as they were (the
// colours the game writes itself); the picture as the game draws it, with a picture not written yet in its place (a
// stroke being painted, a colour being dragged, a picture about to be imported); the cells of the tilemap on the
// screen; the brush put on the tilemap and taken from it; a change of the picture written; the graphics files a
// picture replaced leaves, with what else uses them; and a picture written from an image (picturereduce.ts).

import type { LevelEmulator } from './levelemu.ts';
import type { Rom } from './rom.ts';
import type { SnesState } from './snes.ts';
import type { LeftOut } from './bootsnapshot.ts';
import { PPU } from './ppu.ts';
import { holds, type RomReads } from './romdeps.ts';
import { presentsPicture, writePicture, resetPicture, logoFile, gameColours, putPicture, bg1Chars, pictureDataMask, fitsPictureSlot, pictureTile,
  PICTURE_COLS, PICTURE_ROWS, PICTURE_FIRST_TILE, PICTURE_TILES, PICTURE_SLOTS, SLOT_TILES, type PresentsPicture } from './presentspicture.ts';
import { reducedFiles, WORD, type Reduced } from './picturereduce.ts';
import { GFX_NONE, VANILLA_GFX, SUBMAPS, LEVEL_GFX_ENTRIES, freeGfx } from './patches.ts';
import { importGfxFile, removeGfx } from './gfxfiles.ts';
import { gfxUserName, setGfxNames } from './gfxnames.ts';
import { gfxUsage } from './levelusage.ts';
import { submapSlots } from './submapgfx.ts';
import { listPackages } from './pkgreg.ts';

const W = 256, H = 224;

// ---- what the emulated game says, kept ----
// The palette's colours the game writes itself while the screen shows (gameColours): run from power-on once, and
// again when a ROM byte the game read for it changed. (The picture's own bytes are left out, of the boot inside the
// run too: the game reads them on the way, what is asked here is the same with another picture. The slots' numbers
// lie in the ROM page of the patch's code, which is read whole: a slot's change asks again – and the first tile
// painted of a slot without a file, which the slot's word says –, another stroke or a colour does not.)
const PICTURE_DATA: LeftOut = { what: 'Nintendo Presents picture', mask: pictureDataMask, boot: true };
const kept = new WeakMap<LevelEmulator, { gen: number; reads: RomReads; result: number[] }>();
export function keptGameColours(emu: LevelEmulator): number[] {
  const had = kept.get(emu);
  if (had && holds(emu.rom, had)) return had.result;
  const r = emu.record('behaviour', () => gameColours(emu), { base: null, leavesOut: PICTURE_DATA });
  kept.set(emu, { gen: r.gen, reads: r.reads, result: r.result });
  return r.result;
}

// Whether the ROM's changes since generation `gen` are the picture's own bytes only (`before`: pictureDataMask then):
// a stroke, a colour, a slot's file number – written, undone or done again. Then the machine that showed the screen
// shows it with the ROM's picture put (pictureView), and what the game does on the screen but for the picture is as
// it was: nothing is to be emulated again. False too where the changes are no longer known.
export function pictureOnlyChange(emu: LevelEmulator, gen: number, before: Uint8Array): boolean {
  const rom = emu.rom, changes = rom.changesSince(gen);
  if (!changes) return false;
  const now = pictureDataMask(rom);
  return changes.every(([start, end]) => { for (let a = start; a < end; a++) if (!before[a] && !now[a]) return false; return true; });
}

// ---- the picture drawn ----
export interface PictureView {
  frame: Uint32Array; // 256 × 224, as the game draws it
  vram: Uint8Array; // the machine's, with the picture put
  cgram: Uint8Array;
  charBase: number; // BG1's graphics in VRAM (bytes): a tilemap entry's tile 000
  // The screen pixel of the tilemap's first entry's top left, by BG1's scroll as the game set it: the screen's line y
  // shows a BG's line `scroll + y + 1` (ppu.ts), so with the patch's scroll of -1 it is (0, 0).
  origin: { x: number; y: number };
}

// Nintendo Presents as the game draws it from the machine `state`; with `pic`, that picture in place of the ROM's (as
// putPicture puts it; `files`: a slot's file as bytes instead of the ROM's). The state is not changed; the emulator's
// machine is left after the frames drawn.
export function pictureView(emu: LevelEmulator, state: SnesState, pic?: PresentsPicture | null, files?: (Uint8Array | null)[]): PictureView {
  const s = emu.snes, ppu = new PPU(s), hook = s.hook;
  s.rom = emu.rom.data; // (the ROM as it is now: the frames run its code)
  s.loadState(state);
  if (pic) putPicture(s, emu.rom, pic, files);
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
  return { frame: ppu.frame.slice(), vram: s.vram.slice(), cgram: s.cgram.slice(), charBase: bg1Chars(s.ppuRegs),
    origin: { x: -ppu.hofs[0] & 0xff, y: (-ppu.vofs[0] - 1) & 0xff } };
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

// ---- the tile to erase with ----
// A tile without a pixel, which "Erase" paints: the first of the slots' tiles that is empty in `vram` (a machine's on
// this screen; `charBase`: BG1's graphics there). Without one: the first slot's first.
export function blankPictureTile(vram: Uint8Array, charBase: number): number {
  for (let t = PICTURE_FIRST_TILE; t < PICTURE_TILES; t++) {
    let blank = true;
    for (let k = 0; k < 32 && blank; k++) blank = vram[(charBase + t * 32 + k) & 0xffff] === 0;
    if (blank) return t;
  }
  return PICTURE_FIRST_TILE;
}

// ---- a change written ----
// The ROM's picture changed and written (for one ROM edit). Throws what writePicture throws.
export function changePicture(rom: Rom, change: (pic: PresentsPicture) => void): PresentsPicture {
  const pic = presentsPicture(rom);
  change(pic);
  writePicture(rom, pic);
  return pic;
}

// ---- the graphics files a picture leaves ----
// What else the editor knows to use graphics file `num`, in words: the levels and the submaps with it in a graphics
// slot, the package that brought it. (Not all there is: code that loads a file by its number – a patch's, a
// sprite's – is not looked into. So a file without a user here is removed only where the page said so, in a ROM
// edit that undo takes back – pictureFilesLeft.)
export function pictureFileUsers(rom: Rom, num: number): string[] {
  const hex = (n: number, d: number) => n.toString(16).toUpperCase().padStart(d, '0');
  const levels = gfxUsage(rom, Array.from({ length: LEVEL_GFX_ENTRIES }, (_, n) => n)).get(num) ?? [];
  const out = levels.map((u) => `level ${hex(u.level, 3)} (${u.slots.join(', ')})`);
  for (let map = 0; map < SUBMAPS; map++) {
    const slots = submapSlots(rom, map).filter((x) => x.file === num).map((x) => x.name);
    if (slots.length) out.push(`submap ${map} (${slots.join(', ')})`);
  }
  for (const p of listPackages(rom)) if (p.gfx.includes(num)) out.push(`the package “${p.name}”`);
  return out;
}

// The graphics files the ROM's picture has in its slots that another picture would leave behind – one that keeps the
// files `keep` –, each once: `free`, those nothing else is known to use (pictureFileUsers; the game's own files are
// never among them), and `used`, the others with their users.
export interface PictureFilesLeft { free: number[]; used: { file: number; users: string[] }[] }
export function pictureFilesLeft(rom: Rom, keep: number[] = []): PictureFilesLeft {
  const left: PictureFilesLeft = { free: [], used: [] };
  for (const file of pictureFiles(rom)) {
    if (keep.includes(file)) continue;
    const users = pictureFileUsers(rom, file);
    if (file < VANILLA_GFX) users.unshift('the game');
    if (users.length) left.used.push({ file, users }); else left.free.push(file);
  }
  return left;
}
// The files removed from the ROM (with the names the user gave them), their places and numbers free.
export function removePictureFiles(rom: Rom, files: number[]): void {
  const named = files.filter((n) => gfxUserName(rom, n) !== null);
  if (named.length) setGfxNames(rom, new Map(named.map((n) => [n, null])));
  for (const n of files) removeGfx(rom, n);
}

// The picture made the game's logo again (presentspicture.ts resetPicture), for one ROM edit; with `remove`, the
// graphics files the picture had that nothing else is known to use are removed in it (`removed`; pictureFilesLeft –
// the logo's own file is kept where it still has the logo's tiles).
export function resetToLogo(rom: Rom, o: { timing?: boolean; remove?: boolean } = {}): { pic: PresentsPicture; file: number; made: boolean; removed: number[] } {
  const had = logoFile(rom), removed = o.remove ? pictureFilesLeft(rom, had === null ? [] : [had]).free : [];
  removePictureFiles(rom, removed);
  return { ...resetPicture(rom, o), removed };
}

// ---- a picture from an image ----
// The graphics files of the ROM's picture: its slots' files, each once, in the slots' order.
export function pictureFiles(rom: Rom): number[] {
  return [...new Set(presentsPicture(rom).slots.filter((n) => n !== GFX_NONE && fitsPictureSlot(rom, n)))];
}

// The file numbers the `count` graphics files of an image take: free ExGFX numbers, in the order new files get them –
// those of `freed` among them (the files of the picture before that are removed for it: their numbers are free then).
// Throws where there are not enough of them.
export function importFileNumbers(rom: Rom, count: number, freed: number[] = []): number[] {
  const nums: number[] = [], taken = new Set<number>(), gone = new Set(freed);
  while (nums.length < count) {
    const n = freeGfx(rom, taken, 'exgfx', gone);
    if (n < 0) throw new Error('No ExGFX number is free for the picture\'s graphics files');
    nums.push(n);
    taken.add(n);
  }
  return nums;
}

// A reduced image (picturereduce.ts) written as the picture, for one ROM edit: its tiles as graphics files
// (importFileNumbers) in the first slots – the others without a file –, its palette and its tilemap. The picture there
// is replaced and keeps its timing. Its graphics files stay in the ROM – but with `remove` those nothing else is known
// to use (pictureFilesLeft) are removed (`removed`), their numbers free for the image's files. Throws what
// writePicture throws.
export function importPicture(rom: Rom, r: Reduced, opts: { remove: boolean }): { pic: PresentsPicture; files: number[]; removed: number[] } {
  const bytes = reducedFiles(r);
  if (bytes.length > PICTURE_SLOTS) throw new Error(`The image needs ${bytes.length} graphics files: the picture has ${PICTURE_SLOTS} slots`);
  const pic = presentsPicture(rom), removed = opts.remove ? pictureFilesLeft(rom).free : [], files = importFileNumbers(rom, bytes.length, removed);
  removePictureFiles(rom, removed);
  files.forEach((n, k) => importGfxFile(rom, n, bytes[k]));
  pic.slots = Array.from({ length: PICTURE_SLOTS }, (_, k) => files[k] ?? GFX_NONE);
  pic.palette.set(r.palette);
  for (let i = 0; i < pic.tilemap.length; i++) {
    const e = r.tilemap[i], t = e & WORD.tile;
    pic.tilemap[i] = pictureTile(Math.floor(t / SLOT_TILES), t % SLOT_TILES) | (e & ~WORD.tile);
  }
  writePicture(rom, pic);
  return { pic, files, removed };
}
