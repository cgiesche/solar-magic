// Nintendo Presents' picture (CONTEXT.md): the screen behind the logo – graphics files in slots, a palette of its own
// and a tilemap of 32x28 tiles on BG1, 4bpp – drawn by an editor patch. The game's screen is empty but for the logo's
// OBJ: the patch gives it a picture as a level has a background. Lunar Magic has nothing of the kind; the community's
// patches of this screen draw a larger logo of OBJ or a mode 3 image (docs/research/pre-game-screens.md, 4).
//
// The patch ("Nintendo Presents picture", PICTURE_ASM) is installed when a picture is first written, not when the ROM
// is opened (ADR 0004): one hook late in the game's setup of the screen, where the game has loaded the logo's
// graphics and uploaded the palette and is about to set the layers shown ($0093EA: LDA #$01 : STA $0D9B : LDA #$20,
// before its JSR to the routine that writes the main and sub screen from X and Y). The patch does what the game did
// there, uploads the slots' files, the tilemap and the palette, points BG1 at them and adds BG1 to the main screen
// the game is about to set (the logo's OBJ taken out of it where the picture is to show without). It keeps clear of
// the sound's code at $0093C0, which AddmusicK rewrites, and of the places the community's patches of the screen take.
//
// Where it all goes in VRAM was learned by emulation (tools/testpresentspicture.ts keeps it checked):
// - The game's NMI in this game mode writes the BG mode (mode 1, as the picture needs it) and the scroll, from the
//   layers' positions, every frame; the BG's tilemap and graphics addresses and the main screen
//   stay as set. So the patch sets BG1's addresses and layer 1's Y position, which the title screen's load sets anew.
//   The position is -1: the console's first line shown is a BG's second. (The editor's emulator shows a BG's first
//   line there (#570), so the picture one line lower than the console and, at the top, the last line of the tilemap's last
//   row. That row, which the console never shows, is written as the first row upside down: the line is the picture's
//   first, twice.)
// - Of VRAM, the title screen's load writes anew the level's graphics ($0000–$1FFF), layer 3's tilemap ($5000–$5FFF)
//   and the sprites' graphics ($6000–$7FFF); layer 3's graphics ($4000–$4FFF) are loaded once at power-on and
//   $2000–$2FFF is left as it is. The picture takes only what is written anew: BG1's graphics are at $6000, where
//   the game has the logo's file (GFX00) as the first 128 tiles – they stay, the OBJ need them – and the slots are
//   the 896 tiles after them, three in the rest of the sprites' graphics and four, past VRAM's end, at $0000–$1FFF.
//   896 tiles: every tile of the screen may be another.
// - The tilemap is at $5C00: the fourth screen of layer 3's tilemap, which the game has on the sub screen (colour
//   math on the back area colour) showing its first.
// - The palette is CGRAM's first half, the 8 BG palettes; its colour 0 is the back area colour. The screen's colour
//   math adds the fixed colour to the back area, and the game's NMI writes the fixed colour from its back area colour
//   in RAM every frame: the patch leaves that at black, so that colour 0 shows as it is (with the colour there too it
//   showed twice as bright). One colour is not the picture's: the game's NMI writes its flashing yellow (the coins')
//   into palette 6 every frame, on this screen as in a level. Which, the game is asked (gameColours).
// - Of the logo's file the game's NMI writes a few tiles anew every frame (where the player's tiles go in a level).
//
// What is stored: in the patch's own free space the slots' file numbers, whether the logo shows, the palette and a
// pointer to the tilemap, which is LZ2-compressed (the game's own decompression unpacks it) in a block of its own.
// Writing a picture again writes these bytes; nothing is assembled anew.

import type { LevelEmulator } from './levelemu.ts';
import type { Rom } from './rom.ts';
import type { Snes, SnesState } from './snes.ts';
import { snesToPc } from './rom.ts';
import { applyPatch, uninstallPatch, type PatchSource } from './patchapply.ts';
import { listPatches, overlaps, EDITOR_PATCH_KINDS, type PatchEntry } from './patchreg.ts';
import { asarReady } from './asar.ts';
import { drive } from './drive.ts';
import { editorPatch, missingPatch, gfxEntry, gfxHex, GFX_NONE, RAW_GFX_SIZES } from './patches.ts';
import { lz2Compress, lz2Decompress } from './lz2.ts';
import { gfxBytes } from './gfxfiles.ts';
import { decodeTile } from './gfx.ts';
import { GM, RAM } from './ram.ts';

export const PICTURE_PATCH_NAME = 'Nintendo Presents picture';
export const PICTURE_COLS = 32, PICTURE_ROWS = 28; // the tilemap: the screen in 8x8 tiles
export const PICTURE_SLOTS = 7; // graphics files
export const SLOT_TILES = 128, SLOT_BYTES = 0x1000; // a slot's file: 128 tiles, 4bpp
// The tile number a tilemap entry has for a slot's first tile is the slot's place in BG1's graphics: the tiles before
// the first slot's are the logo's graphics file as the game has it loaded for the OBJ.
export const PICTURE_FIRST_TILE = 0x80;
export const PICTURE_COLOURS = 128; // the 8 BG palettes; colour 0 is the back area colour
// a tilemap entry's bits, as the PPU has them
export const PIC = { tile: 0x03ff, palette: 0x1c00, paletteShift: 10, priority: 0x2000, flipX: 0x4000, flipY: 0x8000 } as const;

// the tilemap's tile number of a slot's tile
export const pictureTile = (slot: number, tile: number): number => PICTURE_FIRST_TILE + slot * SLOT_TILES + tile;

export interface PresentsPicture {
  slots: number[]; // PICTURE_SLOTS graphics file numbers (GFX_NONE: none – its tiles are what VRAM has there)
  palette: Uint16Array; // PICTURE_COLOURS colours (15 bit)
  tilemap: Uint16Array; // PICTURE_COLS × PICTURE_ROWS entries, row by row (PIC: tile, palette, priority, flips)
  logo: boolean; // the logo's OBJ show over the picture
}

const CELLS = PICTURE_COLS * PICTURE_ROWS;

// A picture of nothing: no files, every tile the first slot's first, a black palette, the logo over it.
export function emptyPicture(): PresentsPicture {
  return { slots: new Array<number>(PICTURE_SLOTS).fill(GFX_NONE), palette: new Uint16Array(PICTURE_COLOURS), tilemap: new Uint16Array(CELLS).fill(PICTURE_FIRST_TILE), logo: true };
}

// a file a slot can take: 4bpp graphics of 128 tiles, stored raw (as the editor stores every 4bpp file)
export function fitsPictureSlot(rom: Rom, num: number): boolean {
  const e = num === GFX_NONE ? null : gfxEntry(rom, num);
  return !!e && e.raw && e.size === SLOT_BYTES;
}

// ---- the patch ----
const HOOK = 0x0093ea; // LDA #$01 : STA $0D9B : LDA #$20 – in the game's setup of the screen, after its palette upload
const hookCode = (): number[] => [0xa9, 0x01, 0x8d, RAM.irqNmiCommand & 0xff, RAM.irqNmiCommand >> 8, 0xa9, 0x20];
const MAGIC = [0x53, 0x4d, 0x57, 0x49]; // "SMWI"
const VERSION = 1;
const HEADER = 8; // before the routine: the magic, the version, the data's address
// the data, in the patch's free space
const D_FLAGS = 0, D_SLOTS = 1, D_MAP = D_SLOTS + PICTURE_SLOTS * 2, D_PALETTE = D_MAP + 3;
const FLAG_LOGO = 0x01;
// VRAM (word addresses): BG1's graphics, the slots (those after the third past VRAM's end, at its start), the tilemap
const CHAR_BASE = 0x6000, MAP_VRAM = 0x5c00;
const slotVram = (k: number): number => (CHAR_BASE + pictureTile(k, 0) * 16) & 0x7fff;
export const PICTURE_CHARS = CHAR_BASE * 2; // BG1's graphics in VRAM (bytes): a tilemap entry's tile 000
export const PICTURE_TILES = PICTURE_FIRST_TILE + PICTURE_SLOTS * SLOT_TILES; // the tile numbers a tilemap entry has
const MAP_ROWS = 32, MAP_BYTES = PICTURE_COLS * MAP_ROWS * 2; // the tilemap as uploaded: BG1's whole, the rows below the screen too
const GAME_DECOMP = 0x80ba3b; // the game's decompression of a graphics file, from where it has the file's address in $8A
const RAW_4BPP = RAW_GFX_SIZES.indexOf(SLOT_BYTES) + 1; // the editor's flag of a file stored raw with a slot's size
const TM_BG1 = 0x01, TM_OBJ = 0x10; // the main screen's bits

const hx = (v: number, d = 4) => '$' + v.toString(16).toUpperCase().padStart(d, '0');

function pictureAsm(rom: Rom): string {
  const p = editorPatch(rom) ?? missingPatch('Editor patch (SMWE)');
  return `asar 1.90
lorom
!GfxLo = ${hx(p.gfxLo, 6)}       ; the editor's tables of the graphics files, by number
!GfxHi = ${hx(p.gfxHi, 6)}
!GfxBk = ${hx(p.gfxBank, 6)}
!GfxFlags = ${hx(p.gfxFlags, 6)}    ; how a file is stored
!Layer1Y = ${hx(RAM.layer1Y, 2)}
!Backdrop = ${hx(RAM.backdrop)}

org ${hx(HOOK, 6)}   ; LDA #$01 : STA ${hx(RAM.irqNmiCommand)} : LDA #$20 (A, X/Y 8; X, Y: the main and sub screen the game sets next)
  JSL Picture
  NOP #3

freecode
  db ${MAGIC.map((m) => hx(m, 2)).join(',')},${hx(VERSION, 2)}
  dl Data
Picture:
  LDA #$01 : STA ${hx(RAM.irqNmiCommand)}   ; the game's
  PHX : PHY
  LDA #$80 : STA $2115
  REP #$10
  LDY #$0000
.slot                       ; Y = slot * 2
  PHY
  TYX
  REP #$20
  LDA.l .vram,x : STA $2116
  LDA.l Slots,x : TAX
  SEP #$20
  CPX #${hx(GFX_NONE)} : BEQ .next
  LDA.l !GfxFlags,x : CMP #${hx(RAW_4BPP, 2)} : BNE .next   ; (not 4bpp stored raw: left out)
  LDA.l !GfxLo,x : STA $4302
  LDA.l !GfxHi,x : STA $4303
  LDA.l !GfxBk,x : STA $4304
.raw
  LDA.l !GfxLo,x : STA $4302
  LDA.l !GfxHi,x : STA $4303
  LDA.l !GfxBk,x : STA $4304
.dma
  LDX #${hx(SLOT_BYTES)} : STX $4305
  LDX #$1801 : STX $4300
  LDA #$01 : STA $420B
.next
  PLY : INY : INY
  CPY #${hx(PICTURE_SLOTS * 2)} : BNE .slot

  ; the tilemap: unpacked by the game's decompression, as it unpacks a graphics file
  LDA.l Map : STA $8A
  LDA.l Map+1 : STA $8B
  LDA.l Map+2 : STA $8C
  PHB : PHP
  SEP #$10
  PHK : PEA.w .unpacked-1    ; (for its RTL)
  PHB : PHY                  ; (its PLY : PLB)
  LDA #$00 : PHA : PLB
  JML ${hx(GAME_DECOMP, 6)}
.unpacked
  PLP : PLB
  LDX #${hx(MAP_VRAM)} : STX $2116
  LDX $00 : STX $4302
  LDA $02 : STA $4304
  LDX #${hx(MAP_BYTES)} : STX $4305
  LDX #$1801 : STX $4300
  LDA #$01 : STA $420B

  ; the palette: the 8 BG palettes. Colour 0 is the back area colour: the fixed colour, which the screen's colour
  ; math adds to it and the game's NMI writes from RAM every frame, is left at black
  STZ $2121
  LDX.w #Palette : STX $4302
  LDA.b #Palette>>16 : STA $4304
  LDX #${hx(PICTURE_COLOURS * 2)} : STX $4305
  LDX #$2200 : STX $4300
  LDA #$01 : STA $420B
  STZ !Backdrop : STZ !Backdrop+1

  ; BG1: its tilemap (32x32), its graphics, and its first line at the screen's top
  LDA #${hx(MAP_VRAM >> 8, 2)} : STA $2107
  LDA #${hx(CHAR_BASE >> 12, 2)} : STA $210B
  LDX #$FFFF : STX !Layer1Y

  SEP #$30
  PLY
  PLA : ORA #${hx(TM_BG1, 2)} : TAX   ; BG1 on the main screen too
  LDA.l Flags : AND #${hx(FLAG_LOGO, 2)} : BNE +
  TXA : AND #${hx(~TM_OBJ & 0xff, 2)} : TAX   ; without the logo: no OBJ
+ LDA #$20                  ; the game's
  RTL
.vram
  dw ${Array.from({ length: PICTURE_SLOTS }, (_, k) => hx(slotVram(k))).join(', ')}

Data:
Flags:
  db ${hx(FLAG_LOGO, 2)}
Slots:
  fillword ${hx(GFX_NONE)} : fill ${PICTURE_SLOTS * 2}
Map:
  dl $000000
Palette:
  fillbyte $00 : fill ${PICTURE_COLOURS * 2}
`;
}
const patchSource = (rom: Rom): PatchSource => ({ name: PICTURE_PATCH_NAME, main: 'presentspicture.asm', files: new Map([['presentspicture.asm', pictureAsm(rom)]]), kind: 'presentspic' });

export function picturePatch(rom: Rom): PatchEntry | null {
  return listPatches(rom).find((p) => p.kind === 'presentspic') ?? null;
}

// the data's SNES address, through the hook (null: the patch is not there)
function findData(rom: Rom): number | null {
  if (rom.r8(HOOK) !== 0x22) return null;
  const base = rom.r24(HOOK + 1) - HEADER;
  if (!MAGIC.every((m, i) => rom.r8(base + i) === m) || rom.r8(base + 4) !== VERSION) return null;
  return rom.r24(base + 5);
}

// Where the picture's data is in the ROM (1: its bytes; of the ROM's size): the slots, the palette, whether the logo
// shows, and the tilemap. What the game does on the screen but for the picture does not depend on them.
export function pictureDataMask(rom: Rom): Uint8Array {
  const mask = new Uint8Array(rom.data.length), d = findData(rom);
  if (d === null) return mask;
  mask.fill(1, snesToPc(d), snesToPc(d) + D_PALETTE + PICTURE_COLOURS * 2);
  const map = rom.r24(d + D_MAP), at = map ? snesToPc(map) - 8 : -1, size = at >= 0 ? rom.isRatsAt(at) : -1;
  if (size > 0) mask.fill(1, at, at + 8 + size);
  return mask;
}

// The picture as the ROM has it (null: none – the screen is the game's).
export function presentsPicture(rom: Rom): PresentsPicture | null {
  const d = findData(rom);
  if (d === null) return null;
  const pic = emptyPicture(), map = rom.r24(d + D_MAP);
  pic.logo = !!(rom.r8(d + D_FLAGS) & FLAG_LOGO);
  pic.slots = pic.slots.map((_, k) => rom.r16(d + D_SLOTS + k * 2));
  for (let i = 0; i < PICTURE_COLOURS; i++) pic.palette[i] = rom.r16(d + D_PALETTE + i * 2);
  if (map) {
    const at = snesToPc(map), r = lz2Decompress(rom.data, at);
    rom.noteRead(at, r.size);
    for (let i = 0; i < CELLS; i++) pic.tilemap[i] = r.data[i * 2] | (r.data[i * 2 + 1] << 8);
  }
  return pic;
}

// ---- what draws the screen ----
const PRESENTS_FRAMES = 600; // from power-on, while the game is before its title screen

// What the emulated game does from power-on until it leaves Nintendo Presents: whether it runs its own setup of the
// screen as far as the patch's hook, and the patches that draw – registered ones, not the editor's own, whose code
// writes VRAM, CGRAM or OAM, or the game's copies of OAM and the palette in RAM (a larger logo, a palette of its own,
// an image; game mode code of UberASM that draws here). The emulator's machine is left in the last state run.
export function presentsDrawing(emu: LevelEmulator): { setup: boolean; by: PatchEntry[] } {
  emu.ensureBoot(); // (the machine has the ROM as it is now)
  const rom = emu.rom, s = emu.snes, w = s.wram, hookAt = snesToPc(HOOK);
  const others = listPatches(rom).filter((p) => !EDITOR_PATCH_KINDS.has(p.kind));
  const ranges = others.map((p) => [...p.segs, ...p.own.map((o): [number, number] => [o, rom.isRatsAt(o) + 8])]);
  const by = new Set<PatchEntry>(), seen = new Set<number>();
  let setup = false;
  const drawn = () => {
    const pc = s.cpu.opPc;
    if (seen.has(pc)) return;
    seen.add(pc);
    const o = s.romOffset(pc);
    ranges.forEach((r, i) => { if (r.some((x) => overlaps(x, [o, 1]))) by.add(others[i]); });
  };
  drive(s, { from: null }, (d) => {
    d.watch({
      onRomRead: (o) => { if (o === hookAt && s.romOffset(s.cpu.opPc) === o) setup = true; },
      onVramWrite: drawn, onCgramWrite: drawn, onOamWrite: drawn,
      onWramWrite: (a) => { if ((a >= RAM.oam && a < RAM.oamEnd) || (a >= RAM.palettes && a < RAM.palettesEnd)) drawn(); },
    });
    for (let f = 0; f < PRESENTS_FRAMES && w[RAM.gameMode] <= GM.presents; f++) d.frame();
  });
  return { setup, by: [...by] };
}

// What the game writes itself while Nintendo Presents shows, every frame anew: of the palette its colours (the clean
// game: its flashing yellow) – not the picture's, what the picture has there never shows – and of BG1's graphics the
// tiles (by a tilemap entry's tile number; the clean game: a few of the logo's file, where the player's tiles go in a
// level) – not tiles to draw a picture with. The emulator's machine is left in the last state run.
export function gameWrites(emu: LevelEmulator): { colours: number[]; tiles: number[] } {
  emu.ensureBoot();
  const s = emu.snes, w = s.wram, colours = new Set<number>(), tiles = new Set<number>();
  drive(s, { from: null }, (d) => {
    d.watch({
      onCgramWrite: (a) => { if (w[RAM.gameMode] === GM.presents && a < PICTURE_COLOURS * 2) colours.add(a >> 1); },
      onVramWrite: (a) => { if (w[RAM.gameMode] === GM.presents) { const t = ((a - PICTURE_CHARS) & 0xffff) >> 5; if (t < PICTURE_TILES) tiles.add(t); } },
    });
    for (let f = 0; f < PRESENTS_FRAMES && w[RAM.gameMode] <= GM.presents; f++) d.frame();
  });
  const sorted = (of: Set<number>) => [...of].sort((a, b) => a - b);
  return { colours: sorted(colours), tiles: sorted(tiles) };
}
export const gameColours = (emu: LevelEmulator): number[] => gameWrites(emu).colours;

// Whether a picture can be made, or why not: `by` names the patches that draw the screen.
export type PictureFit = { ok: true } | { ok: false; why: string; by: string[] };
export function pictureFit(emu: LevelEmulator): PictureFit {
  const rom = emu.rom;
  if (findData(rom) !== null) return { ok: true };
  const { setup, by } = presentsDrawing(emu), names = by.map((p) => p.name);
  if (by.length) return { ok: false, why: `Nintendo Presents is drawn by ${names.map((n) => `“${n}”`).join(', ')}: the picture's patch does not go with ${by.length > 1 ? 'them' : 'it'}`, by: names };
  if (!setup) return { ok: false, why: 'The game does not run its own setup of Nintendo Presents, which the picture\'s patch hooks (a patch replaces or skips it)', by: names };
  const at = snesToPc(HOOK);
  if (!hookCode().every((v, i) => rom.data[at + i] === v)) return { ok: false, why: `The game's code at ${hx(HOOK, 6)}, which the picture's patch hooks, is not its own`, by: names };
  return { ok: true };
}

// ---- writing ----
// The tilemap as the game uploads it: BG1's whole, 32 rows. The rows below the screen are the first slot's first
// tile, the last one the first row upside down (see above).
function uploadedTilemap(tilemap: Uint16Array): Uint8Array {
  const map = new Uint16Array(PICTURE_COLS * MAP_ROWS).fill(PICTURE_FIRST_TILE), bytes = new Uint8Array(MAP_BYTES);
  map.set(tilemap);
  for (let x = 0; x < PICTURE_COLS; x++) map[(MAP_ROWS - 1) * PICTURE_COLS + x] = tilemap[x] ^ PIC.flipY;
  map.forEach((v, i) => { bytes[i * 2] = v & 0xff; bytes[i * 2 + 1] = v >> 8; });
  return bytes;
}
function checkPicture(rom: Rom, pic: PresentsPicture): void {
  if (pic.slots.length !== PICTURE_SLOTS || pic.palette.length !== PICTURE_COLOURS || pic.tilemap.length !== CELLS) throw new Error('Not a Nintendo Presents picture');
  pic.slots.forEach((n, k) => {
    if (n !== GFX_NONE && !fitsPictureSlot(rom, n)) throw new Error(`Slot ${k + 1}: ${gfxHex(n)} is not an uncompressed 4bpp graphics file of ${SLOT_TILES} tiles`);
  });
}

// Writes the picture; the first one installs the patch (Asar loaded: loadAsar). Throws where a picture can't be made
// (pictureFit) or the patch can't be applied – then nothing of the ROM is changed.
export function writePicture(emu: LevelEmulator, pic: PresentsPicture): void {
  const rom = emu.rom;
  checkPicture(rom, pic);
  let d = findData(rom);
  if (d === null) {
    const fit = pictureFit(emu);
    if (!fit.ok) throw new Error(fit.why);
    if (!asarReady()) throw new Error('The assembler is not loaded');
    const r = applyPatch(rom, patchSource(rom));
    if (!r.ok) throw new Error(`The Nintendo Presents picture's patch could not be installed: ${r.errors.join(' ')}`);
    d = findData(rom)!;
  }
  const old = rom.r24(d + D_MAP);
  if (old) rom.freeAt(old);
  rom.w24(d + D_MAP, rom.allocWrite(lz2Compress(uploadedTilemap(pic.tilemap))));
  rom.w8(d + D_FLAGS, pic.logo ? FLAG_LOGO : 0);
  pic.slots.forEach((n, k) => rom.w16(d + D_SLOTS + k * 2, n));
  const pal = new Uint8Array(PICTURE_COLOURS * 2);
  pic.palette.forEach((c, i) => { pal[i * 2] = c & 0xff; pal[i * 2 + 1] = (c >> 8) & 0x7f; });
  rom.writeAt(snesToPc(d + D_PALETTE), pal);
}

// The picture and its patch removed: the screen is the game's again, the ROM as before the first picture.
export function removePicture(rom: Rom): void {
  const p = picturePatch(rom), d = findData(rom);
  if (d !== null) { const map = rom.r24(d + D_MAP); if (map) rom.freeAt(map); }
  if (p) uninstallPatch(rom, p.id);
}

// ---- what the game shows ----
// The picture a machine shows, by its PPU: BG1's tilemap where the game has it, the palette, BG1's graphics as pixels
// (1024 tiles of 64, by a tilemap entry's tile number), whether OBJ are on the main screen. null: BG1 is not on the
// main screen – no picture. The scroll is taken to be the patch's: the tilemap's first entry at the screen's top left.
export interface ShownPicture { tilemap: Uint16Array; palette: Uint16Array; tiles: Uint8Array; logo: boolean }
// where a machine's PPU has BG1's tilemap and graphics in VRAM (bytes)
const bg1Map = (regs: Uint8Array): number => (regs[0x07] & 0xfc) << 9;
export const bg1Chars = (regs: Uint8Array): number => (regs[0x0b] & 0x0f) << 13;
export const showsBg1 = (regs: Uint8Array): boolean => !!(regs[0x2c] & TM_BG1); // BG1 on the main screen: as with a picture
export function shownPicture(st: SnesState): ShownPicture | null {
  const regs = st.ppuRegs as Uint8Array, vram = st.vram as Uint8Array, cgram = st.cgram as Uint8Array;
  if (!showsBg1(regs)) return null;
  const map = bg1Map(regs), chars = bg1Chars(regs);
  const tilemap = new Uint16Array(CELLS), palette = new Uint16Array(PICTURE_COLOURS), tiles = new Uint8Array(1024 * 64);
  for (let i = 0; i < CELLS; i++) tilemap[i] = vram[(map + i * 2) & 0xffff] | (vram[(map + i * 2 + 1) & 0xffff] << 8);
  for (let i = 0; i < PICTURE_COLOURS; i++) palette[i] = cgram[i * 2] | (cgram[i * 2 + 1] << 8);
  for (let t = 0; t < 1024; t++) decodeTile(vram, (chars + t * 32) & 0xffff, 4, tiles, t * 64); // (past VRAM's end: at its start)
  return { tilemap, palette, tiles, logo: !!(regs[0x2c] & TM_OBJ) };
}

// A picture put into a machine that shows one (shownPicture), as the game would have it there had the ROM this
// picture: the tilemap, the palette (the fixed colour's source in RAM at black, as the patch leaves it), the
// slots' files – `files`: a slot's file as bytes instead of the ROM's (a file not in the ROM yet; null or none: the
// ROM's) – and the logo's OBJ on the main screen or off it. For a picture drawn before it is written (a stroke
// being painted, a picture about to be imported); false: the machine shows no picture, nothing was put.
export function putPicture(s: Snes, rom: Rom, pic: PresentsPicture, files: (Uint8Array | null)[] = []): boolean {
  const regs = s.ppuRegs, vram = s.vram;
  if (!showsBg1(regs)) return false;
  const map = bg1Map(regs), chars = bg1Chars(regs);
  uploadedTilemap(pic.tilemap).forEach((v, i) => { vram[(map + i) & 0xffff] = v; });
  pic.slots.forEach((n, k) => {
    const data = files[k] ?? (n === GFX_NONE ? null : gfxBytes(rom, n)?.data ?? null);
    if (!data) return;
    const at = chars + pictureTile(k, 0) * 32;
    for (let i = 0; i < SLOT_BYTES; i++) vram[(at + i) & 0xffff] = data[i] ?? 0; // (past VRAM's end: at its start)
  });
  pic.palette.forEach((c, i) => { s.cgram[i * 2] = c & 0xff; s.cgram[i * 2 + 1] = (c >> 8) & 0x7f; });
  s.wram[RAM.backdrop] = s.wram[RAM.backdrop + 1] = 0;
  regs[0x2c] = pic.logo ? regs[0x2c] | TM_OBJ : regs[0x2c] & ~TM_OBJ;
  return true;
}
