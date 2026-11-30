// Nintendo Presents' picture (CONTEXT.md): what the screen shows – graphics files in slots, a palette of its own and a
// tilemap of 32x28 tiles on BG1, 4bpp – drawn by an editor patch in place of the game's logo of four OBJ. To begin
// with the picture is the game's logo, taken over as tiles (presents.ts gamePictureOf): the screen looks as the game's
// until it is changed. Lunar Magic has nothing of the kind; the community's patches of this screen draw a larger logo
// of OBJ or a mode 3 image (docs/research/pre-game-screens.md, 4).
//
// The patch ("Nintendo Presents picture", pictureAsm) is one of the editor's patches installed when the clean game is
// opened (ADR 0004, editorpatches.ts). Its first hook is late in the game's setup of the screen, where the game has
// loaded its graphics and uploaded the palette and is about to set the layers shown ($0093EA: LDA #$01 : STA $0D9B :
// LDA #$20, before its JSR to the routine that writes the main and sub screen from X and Y). The patch does what the
// game did there, uploads the slots' files, the tilemap and the palette, points BG1 at them, and of the main screen
// the game is about to set adds BG1 and takes the OBJ out: the game still writes its logo's four OBJ to OAM, they are
// not drawn. It keeps clear of the sound's code at $0093C0, which AddmusicK rewrites. The game runs this code a second
// time, when a new file's intro level is set up: the patch acts in Nintendo Presents' game mode only.
//
// Where it all goes in VRAM was learned by emulation (tools/testpresentspicture.ts keeps it checked):
// - The game's NMI in this game mode writes the BG mode (mode 1, as the picture needs it) and the scroll, from the
//   layers' positions, every frame; the BG's tilemap and graphics addresses and the main screen
//   stay as set. So the patch sets BG1's addresses and layer 1's Y position, which the title screen's load sets anew.
//   The position is -1: a BG's line r with the scroll v is the frame's row r - v - 1, so the tilemap's first line is
//   the screen's first.
// - Of VRAM, the title screen's load writes anew the level's graphics ($0000–$1FFF), layer 3's tilemap ($5000–$5FFF)
//   and the sprites' graphics ($6000–$7FFF); layer 3's graphics ($4000–$4FFF) are loaded once at power-on and
//   $2000–$2FFF is left as it is. The picture takes only what is written anew: BG1's graphics are at $6000. Its first
//   128 tiles are the game's: its sprite graphics file GFX00 as loaded for the logo's OBJ, of which the game's NMI
//   writes a few tiles anew every frame (where the player's tiles go in a level) – not the picture's. The slots are
//   the 896 tiles after them, three in the rest of the sprites' graphics and four, past VRAM's end, at $0000–$1FFF.
//   896 tiles: every tile of the screen may be another.
//   A slot without a file has no tiles of its own: what VRAM holds there – on a console nothing defined at power-on,
//   after a reset a level's graphics. Where the tilemap names such a tile, the patch clears the slot's tiles (a DMA of
//   a zero byte, the scanlines of a file's upload), so that tile is an empty one; a slot the tilemap does not name
//   is left out and costs nothing (the game's logo as taken over: one file, six slots left out).
// - The tilemap is at $5C00: the fourth screen of layer 3's tilemap, which the game has on the sub screen (colour
//   math on the back area colour) showing its first.
// - The palette is CGRAM's first half, the 8 BG palettes; its colour 0 is the back area colour. The screen's colour
//   math adds the fixed colour to the back area, and the game's NMI writes the fixed colour from its back area colour
//   in RAM every frame: the patch leaves that at black, so that colour 0 shows as it is (with the colour there too it
//   showed twice as bright). One colour is not the picture's: the game's NMI writes its flashing yellow (the coins')
//   into palette 6 every frame, on this screen as in a level. Which, the game is asked (gameColours).
//
// What is stored, all in the patch's own free space: the slots' file numbers, the timing, a pointer to the game's logo
// as it was taken over (gamePicture: a block of its own, for "Reset to the game's logo", read by the editor only),
// and – at an address of a multiple of 256, 2048 bytes – the palette and the tilemap. Writing a picture writes these
// bytes in place; nothing is assembled anew or moved. (The 8 pages of 256 bytes are the picture's alone: what the
// editor keeps of the emulated game is kept by the ROM pages read – romdeps.ts –, and a stroke or a colour changes
// no page that holds anything else.)
//
// All of it is uploaded by DMA from the ROM as it is stored, nothing unpacked: the game's setup has about 180
// scanlines left in its last frame when it gets to the hook, a slot's file (or its clearing) takes 24 of them, the
// tilemap and the palette 12. So the screen comes in the frame the game's comes in – but with each of the seven slots
// loaded (slotsLoaded), which is a frame more: the screen is then black a frame longer before it shows
// (tools/testpresentspicture.ts).
//
// The picture's timing (CONTEXT.md "Timing"): a fade in, the time at full brightness (16 bit) and a fade out, each in
// frames. The game counts one byte down in its routine of the game mode that shows the screen ($00940F: DEC $1DF5 :
// BNE + : JSR load : INC $0100 : + RTS) and has no fade in; when the count ends it unpacks its graphics files GFX32
// and GFX33 (Mario's and the animated tiles': 38 frames in which the picture stands) and the next game mode fades the screen out, a step of brightness every two
// frames. The second hook, of 5 bytes at $00940F, puts the patch's count in the game's place: the frames of the fade in
// (brightness 0 to 15), of the time, then the game's load, then the frames of the fade out (brightness 15 to 1 –
// the game's next mode takes the last step and goes on as it does; a fade out of 0 frames is the game's own). The
// brightness of a frame is computed from the count (fadeInBrightness, fadeOutBrightness), not stepped. With no fades
// and the time the game counts the screen is, frame for frame, the game's.
//
// The picture's sound (CONTEXT.md "Sound"): the game asks its sound driver for a sound while it sets the screen up – a
// number written to one of the driver's four ports in RAM, which the game's NMI sends the driver when the screen
// comes: three ports of sound effects and one of the song. The clean game asks for a sound effect (its coin);
// AddmusicK rewrites that code to ask for a song (its song 1E, the same few notes), and its sound effects sound only
// with a song's samples loaded. That code is left as it is. The first hook runs after it and before that NMI, and the
// picture has the two apart: a song – the game's (the port left as the game's code wrote it), none or a number – and
// a sound effect – the game's (the three ports left), none or a port's number. So it holds with any sound driver
// that keeps the game's ports, whatever it made of the game's code; "the game's" of both is the patch doing nothing.

import type { LevelEmulator } from './levelemu.ts';
import type { Rom, RomRange } from './rom.ts';
import type { Snes, SnesState } from './snes.ts';
import { snesToPc } from './rom.ts';
import { applyPatch, type ApplyResult, type PatchSource } from './patchapply.ts';
import { listPatches, type PatchEntry } from './patchreg.ts';
import { drive } from './drive.ts';
import { editorPatch, missingPatch, gfxEntry, gfxHex, gfxNumberProblem, GFX_NONE, GFX_FILES, AS_IS_FIRST, RAW_GFX_SIZES } from './patches.ts';
import { lz2Compress, lz2Decompress } from './lz2.ts';
import { gfxBytes, importGfxFile } from './gfxfiles.ts';
import { decodeTile } from './gfx.ts';
import { GM, RAM } from './ram.ts';

export const PICTURE_PATCH_NAME = 'Nintendo Presents picture';
export const PICTURE_COLS = 32, PICTURE_ROWS = 28; // the tilemap: the screen in 8x8 tiles
export const PICTURE_SLOTS = 7; // graphics files
export const SLOT_TILES = 128, SLOT_BYTES = 0x1000; // a slot's file: 128 tiles, 4bpp
// The tile number a tilemap entry has for a slot's first tile is the slot's place in BG1's graphics: the tiles before
// the first slot's are the game's sprite graphics, not the picture's.
export const PICTURE_FIRST_TILE = 0x80;
export const PICTURE_COLOURS = 128; // the 8 BG palettes; colour 0 is the back area colour
// a tilemap entry's bits, as the PPU has them
export const PIC = { tile: 0x03ff, palette: 0x1c00, paletteShift: 10, priority: 0x2000, flipX: 0x4000, flipY: 0x8000 } as const;

// the tilemap's tile number of a slot's tile
export const pictureTile = (slot: number, tile: number): number => PICTURE_FIRST_TILE + slot * SLOT_TILES + tile;

export interface PresentsPicture {
  slots: number[]; // PICTURE_SLOTS graphics file numbers (GFX_NONE: none – its tiles are empty where the tilemap names one)
  palette: Uint16Array; // PICTURE_COLOURS colours (15 bit)
  tilemap: Uint16Array; // PICTURE_COLS × PICTURE_ROWS entries, row by row (PIC: tile, palette, priority, flips)
  // the timing, in frames:
  fadeIn: number; // the frames the screen takes from black to full brightness (0–MAX_FADE; 0: none, as the game)
  time: number; // the frames at full brightness before the game goes on (1–MAX_TIME)
  sound: PresentsSound; // the sound effect asked for as the screen comes
  song: PresentsSong; // the song asked for as the screen comes
  fadeOut: number; // the frames the screen takes to black after it (0–MAX_FADE; 0: the game's own fade)
}
// (The time's limit is a minute: the editor runs the game from power-on to its title screen for every look it takes at
// the game – bootFrames –, and the frames of this screen are run with it.)
export const MAX_FADE = 255, MAX_TIME = 3600;

// The picture's sound: the game's own (what the game's code asks for – in the clean game its coin), none, or a sound
// effect by its port and number. The ports are the sound driver's three of sound effects, named by their RAM address
// as the community names them; a number is the driver's (1–MAX_SOUND: which there are depends on the driver – the
// game's own, or AddmusicK with the music project's sound effects).
export type SoundPort = '1DF9' | '1DFA' | '1DFC';
export const SOUND_PORTS: SoundPort[] = ['1DF9', '1DFA', '1DFC'];
export const MAX_SOUND = 0xff;
export type PresentsSound = 'game' | 'none' | { port: SoundPort; num: number };
export const sameSound = (a: PresentsSound, b: PresentsSound): boolean =>
  typeof a === 'string' || typeof b === 'string' ? a === b : a.port === b.port && a.num === b.num;
// The picture's song: the game's own (what the game's code asks the song's port for – in the clean game nothing,
// with AddmusicK its song 1E), none, or a song's number (1–MAX_SOUND, the driver's).
export type PresentsSong = 'game' | 'none' | number;
// a port's place after RAM.sfxPorts (1, 2, 4), as the patch's data has it
const portOffset = (p: SoundPort): number => parseInt(p, 16) - RAM.sfxPorts;

// The game's own screen as a picture, as it was taken over when the patch was installed (presents.ts gamePictureOf:
// learned from the emulated clean game) and is kept in the ROM: the logo's tiles as a graphics file for the first
// slot, the palette, the tilemap, and the frames the game counts as its time.
export interface GamePicture { file: Uint8Array; palette: Uint16Array; tilemap: Uint16Array; time: number }

const CELLS = PICTURE_COLS * PICTURE_ROWS;

// A picture of nothing: no files, every tile the first slot's first, a black palette, no fades.
export function emptyPicture(time: number): PresentsPicture {
  return { slots: new Array<number>(PICTURE_SLOTS).fill(GFX_NONE), palette: new Uint16Array(PICTURE_COLOURS), tilemap: new Uint16Array(CELLS).fill(PICTURE_FIRST_TILE), fadeIn: 0, time, fadeOut: 0, sound: 'game', song: 'game' };
}

// a file a slot can take: 4bpp graphics of 128 tiles, stored raw (as the editor stores every 4bpp file)
export function fitsPictureSlot(rom: Rom, num: number): boolean {
  const e = num === GFX_NONE ? null : gfxEntry(rom, num);
  return !!e && e.raw && e.size === SLOT_BYTES;
}

// ---- the patch ----
const HOOK = 0x0093ea; // LDA #$01 : STA $0D9B : LDA #$20 – in the game's setup of the screen, after its palette upload
const MAGIC = [0x53, 0x4d, 0x57, 0x49]; // "SMWI"
const VERSION = 6;
// The timing's hook: the game's routine of the game mode that shows the screen, whole – DEC timer : BNE + : JSR load
// : INC game mode : + RTS. The hook takes the first two instructions; the patch goes on at the others.
const TICK = 0x00940f, TICK_LOAD = TICK + 5, TICK_NEXT = TICK + 8, TICK_RTS = TICK + 11;
export const PRESENTS_TICK = TICK; // where the game counts a frame of its time (the clean game's instruction; the patch's hook)
const FULL = 0x0f; // the screen's full brightness
const HEADER = 8; // before the routine: the magic, the version, the data's address
// the data, in the patch's free space
// the slots: each a graphics file's number, GFX_NONE (left out) or SLOT_CLEAR (no file, its tiles cleared: the
// tilemap names one – writePicture says which of the two a slot without a file is)
const D_SLOTS = 0, SLOT_CLEAR = 0xffff;
// after them the timing – the fades, the time –, the game's logo kept (a block of its own; 0: none yet), and where
// the palette is, with the tilemap after it
const D_FADE_IN = D_SLOTS + PICTURE_SLOTS * 2, D_FADE_OUT = D_FADE_IN + 1, D_TIME = D_FADE_IN + 2, D_GAME = D_TIME + 2, D_OWN = D_GAME + 3;
// and the sound: the port (0: the game's sound, nothing done; else its place after RAM.sfxPorts) and the number asked
// of it (0: none)
const D_SOUND_PORT = D_OWN + 3, D_SOUND = D_SOUND_PORT + 1;
// and the song: whether it is the picture's (0: the game's, nothing done) and its number (0: none)
const D_SONG_SET = D_SOUND + 1, D_SONG = D_SONG_SET + 1;
const OWN_PALETTE = 0, OWN_MAP = PICTURE_COLOURS * 2;
// VRAM (word addresses): BG1's graphics, the slots (those after the third past VRAM's end, at its start), the tilemap
const CHAR_BASE = 0x6000, MAP_VRAM = 0x5c00;
const slotVram = (k: number): number => (CHAR_BASE + pictureTile(k, 0) * 16) & 0x7fff;
export const PICTURE_TILES = PICTURE_FIRST_TILE + PICTURE_SLOTS * SLOT_TILES; // the tile numbers a tilemap entry has
const MAP_BYTES = PICTURE_COLS * PICTURE_ROWS * 2; // the tilemap as stored and uploaded: the screen's rows (those below it never show)
const RAW_4BPP = RAW_GFX_SIZES.indexOf(SLOT_BYTES) + 1; // the editor's flag of a file stored raw with a slot's size
const TM_BG1 = 0x01, TM_OBJ = 0x10; // the main screen's bits

const hx = (v: number, d = 4) => '$' + v.toString(16).toUpperCase().padStart(d, '0');

// The brightness of the k-th frame of a fade of n frames (k: 1–n), as the patch computes it: in from black to full,
// out from full to 1 (the game's next mode takes the step to black).
export const fadeInBrightness = (k: number, n: number): number => Math.floor((k * FULL) / n);
export const fadeOutBrightness = (k: number, n: number): number => FULL - Math.floor((k * (FULL - 1)) / n);

function pictureAsm(rom: Rom): string {
  const p = editorPatch(rom) ?? missingPatch('Editor patch (SMWE)');
  const load = rom.r16(TICK_LOAD + 1);
  return `asar 1.90
lorom
!GfxLo = ${hx(p.gfxLo, 6)}       ; the editor's tables of the graphics files, by number
!GfxHi = ${hx(p.gfxHi, 6)}
!GfxBk = ${hx(p.gfxBank, 6)}
!GfxFlags = ${hx(p.gfxFlags, 6)}    ; how a file is stored
!Layer1Y = ${hx(RAM.layer1Y, 2)}
!GameMode = ${hx(RAM.gameMode)}
!Backdrop = ${hx(RAM.backdrop)}
!Brightness = ${hx(RAM.brightness)}
!Frames = ${hx(RAM.presentsFrames)}       ; the frames counted of the fade or of the time (16 bit)
!Phase = ${hx(RAM.presentsPhase)}        ; 0: fading in, 1: the time, 2: fading out
!SfxPorts = ${hx(RAM.sfxPorts)}     ; the sound driver's ports: a sound effect's number at +1, +2 and +4

org ${hx(HOOK, 6)}   ; LDA #$01 : STA ${hx(RAM.irqNmiCommand)} : LDA #$20 (A, X/Y 8; X, Y: the main and sub screen the game sets next)
  JSL Picture
  NOP #3

org ${hx(TICK, 6)}   ; DEC ${hx(RAM.presentsTimer)} : BNE + (A, X/Y 8), before JSR ${hx(load)} : INC ${hx(RAM.gameMode)} : + RTS
  JSL Tick             ; it returns here – to the NOP: the game goes on –, to the INC or to the RTS
  NOP

freecode
  db ${MAGIC.map((m) => hx(m, 2)).join(',')},${hx(VERSION, 2)}
  dl Data
Picture:
  LDA #$01 : STA ${hx(RAM.irqNmiCommand)}   ; the game's
  LDA !GameMode : CMP #${hx(GM.presentsLoad, 2)} : BEQ +
  LDA #$20                   ; not Nintendo Presents' setup (the game sets up a new file's intro level here too): the game's alone
  RTL
+
  STZ !Frames : STZ !Frames+1 : STZ !Phase   ; the count is the patch's (the game has set its timer)
  LDA.l FadeIn : BEQ +
  STZ !Brightness            ; fading in: from black
+
  PHX : PHY
  LDA.l SongSet : BEQ +      ; 0: the game's song, as its code asked for it
  LDA.l Song : STA ${hx(RAM.musicRequest)}   ; the picture's (0: none)
+
  LDA.l SoundPort : BEQ +    ; 0: the game's sound effect, as its code asked for it
  TAX
${SOUND_PORTS.map((p) => `  STZ !SfxPorts+${portOffset(p)}`).join('\n')}
  LDA.l Sound : STA.w !SfxPorts,x   ; the picture's (0: none)
+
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
  CPX #${hx(SLOT_CLEAR)} : BEQ .clear
  LDA.l !GfxFlags,x : CMP #${hx(RAW_4BPP, 2)} : BNE .next   ; (not 4bpp stored raw: left out)
  LDA.l !GfxLo,x : STA $4302
  LDA.l !GfxHi,x : STA $4303
  LDA.l !GfxBk,x : STA $4304
  LDX #${hx(SLOT_BYTES)} : STX $4305
  LDX #$1801 : STX $4300
  LDA #$01 : STA $420B
  BRA .next
.clear                      ; no file, and the tilemap names a tile of the slot: its tiles empty (a zero byte, its address fixed)
  LDX.w #.zero : STX $4302
  LDA.b #.zero>>16 : STA $4304
  LDX #${hx(SLOT_BYTES)} : STX $4305
  LDX #$1809 : STX $4300
  LDA #$01 : STA $420B
.next
  PLY : INY : INY
  CPY #${hx(PICTURE_SLOTS * 2)} : BNE .slot

  ; the tilemap: the screen's ${PICTURE_ROWS} rows
  LDX #${hx(MAP_VRAM)} : STX $2116
  LDX.w #Tilemap : STX $4302
  LDA.b #Tilemap>>16 : STA $4304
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
  PLA : ORA #${hx(TM_BG1, 2)} : AND #${hx(~TM_OBJ & 0xff, 2)} : TAX   ; the main screen: BG1 too, no OBJ (the game's logo)
  LDA #$20                  ; the game's
  RTL
.vram
  dw ${Array.from({ length: PICTURE_SLOTS }, (_, k) => hx(slotVram(k))).join(', ')}
.zero
  db $00

; A frame of the screen, in place of the game's count (A, X/Y 8; X and Y are not kept: the game's routine has none).
; It returns into the game's routine, in the bank the game runs it in: after the hook, where the game goes on (its
; load of its graphics files GFX32/33, the next game mode), or – the return address changed – to its INC of the game
; mode or to its RTS.
Tick:
  LDA !Phase : BNE .later
  LDA.l FadeIn : BEQ .shown
  TAY
  INC !Frames
  LDA #${hx(FULL, 2)} : JSR Scale
  STA !Brightness            ; frames * 15 / the fade's
  LDA !Frames : CMP.l FadeIn : BCC .wait
  STZ !Frames : INC !Phase
.wait
  REP #$20
  LDA.w #${hx((TICK_RTS - 1) & 0xffff)} : STA $01,s      ; the game's RTS
  SEP #$20
  RTL
.shown
  INC !Phase
.later
  LDA !Phase : CMP #$02 : BEQ .out
  REP #$20
  INC !Frames
  LDA !Frames : CMP.l Time
  SEP #$20
  BCC .wait
  STZ !Frames : STZ !Frames+1
  LDA.l FadeOut : BNE .fade
  STZ !Phase
  RTL                        ; the game's: its load of GFX32/33, the next game mode
.fade
  INC !Phase
  PLA : PLA : PLA            ; (the return address; A: its bank)
  PEA.w ${hx((TICK_RTS - 1) & 0xffff)}               ; the load alone: it returns to the game's RTS
  PHA : PEA.w ${hx((load - 1) & 0xffff)}
  RTL
.out
  LDA.l FadeOut : TAY
  INC !Frames
  LDA #${hx(FULL - 1, 2)} : JSR Scale
  EOR #$FF : SEC : ADC #${hx(FULL, 2)}
  STA !Brightness            ; 15 - frames * 14 / the fade's: down to 1
  LDA !Frames : CMP.l FadeOut : BCC .wait
  STZ !Frames : STZ !Phase
  REP #$20
  LDA.w #${hx((TICK_NEXT - 1) & 0xffff)} : STA $01,s      ; the game's INC of the game mode: the next fades from 1 to black and goes on
  SEP #$20
  RTL
; A = the frames counted * A / Y
Scale:
  STA $4202
  LDA !Frames : STA $4203
  NOP #4
  REP #$20
  LDA $4216 : STA $4204
  SEP #$20
  STY $4206
  NOP #8
  LDA $4214
  RTS

Data:
Slots:
  fillword ${hx(GFX_NONE)} : fill ${PICTURE_SLOTS * 2}
FadeIn:
  db $00
FadeOut:
  db $00
Time:
  dw $0001
Game:
  dl $000000
  dl Palette
SoundPort:
  db $00
Sound:
  db $00
SongSet:
  db $00
Song:
  db $00
  fillbyte $00 : fill align 256   ; the palette and the tilemap: pages of 256 bytes of their own
Palette:
  fill ${PICTURE_COLOURS * 2}
Tilemap:
  fillword ${hx(PICTURE_FIRST_TILE)} : fill ${MAP_BYTES}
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
const data = (rom: Rom): number => findData(rom) ?? missingPatch(PICTURE_PATCH_NAME);

// The frames to give the game from power-on or reset to its title screen: the clean game's way with room to spare,
// and the frames the picture's timing keeps it on Nintendo Presents. (Asked of a ROM without the patch too: the
// clean game, booted while the patches are installed.)
// (What it reads is not recorded: the frames given are a limit, no result depends on them.)
const BOOT_FRAMES = 2000;
export function bootFrames(rom: Rom): number {
  const reads = rom.reads;
  rom.reads = null;
  try {
    const d = findData(rom);
    return BOOT_FRAMES + (d === null ? 0 : rom.r8(d + D_FADE_IN) + rom.r16(d + D_TIME) + rom.r8(d + D_FADE_OUT));
  } finally { rom.reads = reads; }
}

// the palette's SNES address; the tilemap is after it
const own = (rom: Rom, d: number): number => rom.r24(d + D_OWN);

// Where the picture is in the ROM ([start, end) ROM offsets; null: the patch is not there): its data – the slots'
// words, the palette with the tilemap after it, and the screen's attributes (the fades and the time; the sound and
// the song) – and the patch's code, from its routine at the screen's setup to the data (the routine uploads the
// slots' files: LevelEmulator.boot knows the patch's reads of them by it).
export interface PicturePlaces { slots: RomRange; own: RomRange; attributes: RomRange[]; code: RomRange }
export function picturePlaces(rom: Rom): PicturePlaces | null {
  const d = findData(rom);
  if (d === null) return null;
  const slots = snesToPc(d + D_SLOTS), o = snesToPc(own(rom, d)), at = snesToPc(d);
  return { slots: [slots, slots + PICTURE_SLOTS * 2], own: [o, o + OWN_MAP + MAP_BYTES],
    attributes: [[at + D_FADE_IN, at + D_GAME], [at + D_SOUND_PORT, at + D_SONG + 1]], code: [snesToPc(rom.r24(HOOK + 1)), at] };
}

// The picture's bytes the game reads on its way from power-on to the title screen and of which nothing is left in
// the machine there ([start, end) ROM offsets; none: the patch is not there): the slots' words, the palette and the
// tilemap, and the screen's attributes. The machine on the title screen is the same with any of them, but for its
// clock – the frames the screen took – (tools/testpresentsboot.ts): a run to the title screen that other results
// start from leaves their reads out (LevelEmulator.boot, OverworldEmulator.load).
export function pictureBootRanges(rom: Rom): RomRange[] {
  const reads = rom.reads;
  rom.reads = null;
  try {
    const at = picturePlaces(rom);
    return at ? [at.slots, at.own, ...at.attributes] : [];
  } finally { rom.reads = reads; }
}

// Where the picture's data is in the ROM (1: its bytes; of the ROM's size): the slots, the palette and the tilemap.
// What the game does on the screen but for the picture does not depend on them, and nothing of them is left in the
// machine on the title screen (tools/testpresentsboot.ts). (The attributes are not of these: when and how bright the
// game shows the screen and what it asks the sound driver for depends on them – the screen itself is run again with
// them changed; what starts from the title screen is not, pictureBootRanges.)
export function pictureDataMask(rom: Rom): Uint8Array {
  const mask = new Uint8Array(rom.data.length), at = picturePlaces(rom) ?? missingPatch(PICTURE_PATCH_NAME);
  mask.fill(1, at.slots[0], at.slots[1]);
  mask.fill(1, at.own[0], at.own[1]);
  return mask;
}

// Where the screen's attributes are in the ROM (1: their bytes; of the ROM's size): the fades and the time, the sound
// and the song. The picture drawn does not depend on them – when and how bright the game shows it and what it asks the
// sound driver for does.
export function pictureAttributeMask(rom: Rom): Uint8Array {
  const mask = new Uint8Array(rom.data.length), at = picturePlaces(rom) ?? missingPatch(PICTURE_PATCH_NAME);
  for (const [start, end] of at.attributes) mask.fill(1, start, end);
  return mask;
}

// The picture as the ROM has it.
export function presentsPicture(rom: Rom): PresentsPicture {
  const d = data(rom), pic = emptyPicture(rom.r16(d + D_TIME)), o = own(rom, d);
  pic.fadeIn = rom.r8(d + D_FADE_IN);
  pic.fadeOut = rom.r8(d + D_FADE_OUT);
  const port = SOUND_PORTS.find((p) => portOffset(p) === rom.r8(d + D_SOUND_PORT)), num = rom.r8(d + D_SOUND);
  pic.sound = !port ? 'game' : num ? { port, num } : 'none';
  pic.song = !rom.r8(d + D_SONG_SET) ? 'game' : rom.r8(d + D_SONG) || 'none';
  pic.slots = pic.slots.map((_, k) => { const n = rom.r16(d + D_SLOTS + k * 2); return n === SLOT_CLEAR ? GFX_NONE : n; });
  for (let i = 0; i < PICTURE_COLOURS; i++) pic.palette[i] = rom.r16(o + OWN_PALETTE + i * 2);
  for (let i = 0; i < CELLS; i++) pic.tilemap[i] = rom.r16(o + OWN_MAP + i * 2);
  return pic;
}

// ---- the game's logo kept ----
// (a block of its own, LZ2: the file, the tilemap's and the palette's words, the time)
const GAME_BYTES = SLOT_BYTES + CELLS * 2 + PICTURE_COLOURS * 2 + 2;
function gameBytes(g: GamePicture): Uint8Array {
  if (g.file.length !== SLOT_BYTES || g.tilemap.length !== CELLS || g.palette.length !== PICTURE_COLOURS) throw new Error('Not the game\'s Nintendo Presents as a picture');
  const out = new Uint8Array(GAME_BYTES), v = new DataView(out.buffer);
  let at = SLOT_BYTES;
  out.set(g.file);
  for (const words of [g.tilemap, g.palette]) for (const x of words) { v.setUint16(at, x, true); at += 2; }
  v.setUint16(at, g.time, true);
  return out;
}
// The game's own screen as a picture, as kept when the patch was installed.
export function gamePicture(rom: Rom): GamePicture {
  const at = rom.r24(data(rom) + D_GAME);
  if (!at) missingPatch(`${PICTURE_PATCH_NAME} (the game's logo)`);
  const r = lz2Decompress(rom.data, snesToPc(at)), d = r.data, v = new DataView(d.buffer, d.byteOffset);
  rom.noteRead(snesToPc(at), r.size);
  const words = (from: number, n: number) => Uint16Array.from({ length: n }, (_, i) => v.getUint16(from + i * 2, true));
  return { file: d.slice(0, SLOT_BYTES), tilemap: words(SLOT_BYTES, CELLS), palette: words(SLOT_BYTES + CELLS * 2, PICTURE_COLOURS), time: v.getUint16(GAME_BYTES - 2, true) };
}

// ---- what the game writes itself ----
const PRESENTS_FRAMES = 600; // from power-on, while the game is before its title screen

// The palette's colours the game writes itself while Nintendo Presents shows, every frame anew (the clean game: its
// flashing yellow) – not the picture's: what the picture has there never shows. The emulator's machine is left in the
// last state run.
export function gameColours(emu: LevelEmulator): number[] {
  emu.ensureBoot(); // (the machine has the ROM as it is now)
  const s = emu.snes, w = s.wram, colours = new Set<number>();
  drive(s, { from: null }, (d) => {
    d.watch({ onCgramWrite: (a) => { if (w[RAM.gameMode] === GM.presents && a < PICTURE_COLOURS * 2) colours.add(a >> 1); } });
    for (let f = 0; f < PRESENTS_FRAMES && w[RAM.gameMode] <= GM.presents; f++) d.frame();
  });
  return [...colours].sort((a, b) => a - b);
}

// What the game's own code asks the sound driver for as it sets the screen up – the picture's "the game's" of the
// song and of the sound effect (the clean game: no song, its coin; with AddmusicK a song and no sound effect): the
// numbers written to the driver's ports before the screen shows, but for the patch's own. The emulator's machine is
// left in the last state run.
export interface GameSound { song: number | null; sound: { port: SoundPort; num: number } | null }
export function gameSound(emu: LevelEmulator): GameSound {
  emu.ensureBoot();
  const s = emu.snes, w = s.wram, code = picturePlaces(emu.rom)?.code ?? [0, 0], asks: GameSound = { song: null, sound: null };
  drive(s, { from: null }, (d) => {
    d.watch({ onWramWrite: (a, v) => {
      if (!v || w[RAM.gameMode] !== GM.presentsLoad) return;
      const pc = s.romOffset(s.cpu.opPc);
      if (pc >= code[0] && pc < code[1]) return;
      const port = SOUND_PORTS.find((p) => RAM.sfxPorts + portOffset(p) === a);
      if (a === RAM.musicRequest) asks.song = v; else if (port) asks.sound = { port, num: v };
    } });
    for (let f = 0; f < PRESENTS_FRAMES && w[RAM.gameMode] < GM.presents; f++) d.frame();
  });
  return asks;
}

// ---- writing ----
// the tilemap as stored and as the game uploads it
function uploadedTilemap(tilemap: Uint16Array): Uint8Array {
  const bytes = new Uint8Array(MAP_BYTES);
  tilemap.forEach((v, i) => { bytes[i * 2] = v & 0xff; bytes[i * 2 + 1] = v >> 8; });
  return bytes;
}
function checkPicture(rom: Rom, pic: PresentsPicture): void {
  const frames = (v: number, min: number, max: number) => Number.isInteger(v) && v >= min && v <= max;
  if (!frames(pic.fadeIn, 0, MAX_FADE) || !frames(pic.fadeOut, 0, MAX_FADE)) throw new Error(`A fade is 0–${MAX_FADE} frames`);
  if (!frames(pic.time, 1, MAX_TIME)) throw new Error(`The time is 1–${MAX_TIME} frames`);
  const snd = pic.sound;
  if (typeof snd !== 'string' && !(SOUND_PORTS.includes(snd.port) && frames(snd.num, 1, MAX_SOUND))) throw new Error(`A sound effect is a number 01–${MAX_SOUND.toString(16).toUpperCase()} of port ${SOUND_PORTS.join(', ')}`);
  if (typeof pic.song !== 'string' && !frames(pic.song, 1, MAX_SOUND)) throw new Error(`A song is a number 01–${MAX_SOUND.toString(16).toUpperCase()}`);
  if (pic.slots.length !== PICTURE_SLOTS || pic.palette.length !== PICTURE_COLOURS || pic.tilemap.length !== CELLS) throw new Error('Not a Nintendo Presents picture');
  pic.slots.forEach((n, k) => {
    if (n !== GFX_NONE && !fitsPictureSlot(rom, n)) throw new Error(`Slot ${k + 1}: ${gfxHex(n)} is not an uncompressed 4bpp graphics file of ${SLOT_TILES} tiles`);
  });
}

// Whether the tilemap names a tile of slot `k`.
export function slotPainted(pic: Pick<PresentsPicture, 'tilemap'>, k: number): boolean {
  const first = pictureTile(k, 0);
  return pic.tilemap.some((e) => { const t = e & PIC.tile; return t >= first && t < first + SLOT_TILES; });
}
// The slots the game loads when it sets the screen up: those with a file, and those without one of which the tilemap
// names a tile – cleared, so that the tile is an empty one. (All PICTURE_SLOTS of them: the screen comes a frame later.)
export const slotsLoaded = (pic: PresentsPicture): number => pic.slots.filter((n, k) => n !== GFX_NONE || slotPainted(pic, k)).length;

// Writes the picture. Throws what is none (a slot's file that does not fit, a timing out of range) – then nothing of
// the ROM is changed.
export function writePicture(rom: Rom, pic: PresentsPicture): void {
  checkPicture(rom, pic);
  const d = data(rom), o = own(rom, d);
  rom.w8(d + D_FADE_IN, pic.fadeIn);
  rom.w8(d + D_FADE_OUT, pic.fadeOut);
  rom.w16(d + D_TIME, pic.time);
  const snd = pic.sound;
  rom.w8(d + D_SOUND_PORT, snd === 'game' ? 0 : portOffset(snd === 'none' ? SOUND_PORTS[0] : snd.port));
  rom.w8(d + D_SOUND, typeof snd === 'string' ? 0 : snd.num);
  rom.w8(d + D_SONG_SET, pic.song === 'game' ? 0 : 1);
  rom.w8(d + D_SONG, typeof pic.song === 'string' ? 0 : pic.song);
  pic.slots.forEach((n, k) => rom.w16(d + D_SLOTS + k * 2, n === GFX_NONE && slotPainted(pic, k) ? SLOT_CLEAR : n));
  const pal = new Uint8Array(PICTURE_COLOURS * 2);
  pic.palette.forEach((c, i) => { pal[i * 2] = c & 0xff; pal[i * 2 + 1] = (c >> 8) & 0x7f; });
  rom.writeAt(snesToPc(o + OWN_PALETTE), pal);
  rom.writeAt(snesToPc(o + OWN_MAP), uploadedTilemap(pic.tilemap));
}

// ---- the game's logo ----
// The graphics file the game's logo is in: one of the ROM that has its tiles as they were taken over (the picture's
// own first, then the highest number – where the logo's file was made); null: none (it was drawn over or removed).
export function logoFile(rom: Rom, game: GamePicture = gamePicture(rom), pic: PresentsPicture = presentsPicture(rom)): number | null {
  const is = (n: number) => { if (!fitsPictureSlot(rom, n)) return false; const e = gfxEntry(rom, n)!, at = snesToPc(e.addr); return game.file.every((v, i) => rom.data[at + i] === v); };
  for (const n of pic.slots) if (is(n)) return n;
  for (let n = GFX_FILES - 1; n >= 0; n--) if (is(n)) return n;
  return null;
}
// A graphics file number for the logo's tiles: the highest free ExGFX number. (The lowest are what a hack's own
// files take – Lunar Magic suggests 80 first, and the community's resources come with theirs.)
function freeLogoFile(rom: Rom): number {
  for (let n = AS_IS_FIRST - 1; n >= 0x80; n--) if (!gfxNumberProblem(n) && !gfxEntry(rom, n)) return n;
  throw new Error('No ExGFX number is free for the logo\'s graphics file');
}

// The picture made the game's logo again, for one ROM edit: its tilemap and its palette as they were taken over, the
// logo's graphics file in the first slot and no file in the others. The timing stays, unless `timing`: then no fades
// and the game's time. The logo's file is one the ROM has with the logo's tiles, else a new ExGFX file (`made`): the
// files the picture had – a logo drawn over, an image's – stay in the ROM, no longer in a slot (removed with it where
// nothing else uses them: presentsedit.ts resetToLogo).
export function resetPicture(rom: Rom, o: { timing?: boolean } = {}): { pic: PresentsPicture; file: number; made: boolean } {
  const game = gamePicture(rom), pic = presentsPicture(rom), had = logoFile(rom, game, pic), file = had ?? freeLogoFile(rom);
  if (had === null) importGfxFile(rom, file, game.file);
  pic.slots = pic.slots.map((_, k) => (k ? GFX_NONE : file));
  pic.palette.set(game.palette);
  pic.tilemap.set(game.tilemap);
  if (o.timing) { pic.fadeIn = pic.fadeOut = 0; pic.time = game.time; }
  writePicture(rom, pic);
  return { pic, file, made: had === null };
}

// Installs the patch (Asar loaded: loadAsar) with the game's own screen as its picture: `game`, the clean game's
// (presents.ts gamePictureOf), kept in the ROM and written as the picture with the game's time and no fades – the
// screen is, frame for frame, the game's. Nothing is done where the patch is there.
export function installPresentsPicture(rom: Rom, game: GamePicture): ApplyResult {
  const e = picturePatch(rom);
  if (e) return { ok: true, errors: [], warnings: [], prints: [], entry: e };
  const r = applyPatch(rom, patchSource(rom));
  if (!r.ok) return r;
  rom.w24(data(rom) + D_GAME, rom.allocWrite(lz2Compress(gameBytes(game))));
  resetPicture(rom, { timing: true });
  return r;
}

// ---- what the game shows ----
// The picture a machine on Nintendo Presents shows, by its PPU: BG1's tilemap where the game has it, the palette, and
// BG1's graphics as pixels (1024 tiles of 64, by a tilemap entry's tile number). The scroll is taken to be the
// patch's: the tilemap's first entry at the screen's top left.
export interface ShownPicture { tilemap: Uint16Array; palette: Uint16Array; tiles: Uint8Array }
// where a machine's PPU has BG1's tilemap and graphics in VRAM (bytes)
const bg1Map = (regs: Uint8Array): number => (regs[0x07] & 0xfc) << 9;
export const bg1Chars = (regs: Uint8Array): number => (regs[0x0b] & 0x0f) << 13;
export function shownPicture(st: SnesState): ShownPicture {
  const regs = st.ppuRegs as Uint8Array, vram = st.vram as Uint8Array, cgram = st.cgram as Uint8Array;
  const map = bg1Map(regs), chars = bg1Chars(regs);
  const tilemap = new Uint16Array(CELLS), palette = new Uint16Array(PICTURE_COLOURS), tiles = new Uint8Array(1024 * 64);
  for (let i = 0; i < CELLS; i++) tilemap[i] = vram[(map + i * 2) & 0xffff] | (vram[(map + i * 2 + 1) & 0xffff] << 8);
  for (let i = 0; i < PICTURE_COLOURS; i++) palette[i] = cgram[i * 2] | (cgram[i * 2 + 1] << 8);
  for (let t = 0; t < 1024; t++) decodeTile(vram, (chars + t * 32) & 0xffff, 4, tiles, t * 64); // (past VRAM's end: at its start)
  return { tilemap, palette, tiles };
}

// A picture put into a machine on Nintendo Presents, as the game would have it there had the ROM this picture: the
// tilemap, the palette (the fixed colour's source in RAM at black, as the patch leaves it) and the slots' files –
// `files`: a slot's file as bytes instead of the ROM's (a file not in the ROM yet; null or none: the ROM's). A slot
// without a file has empty tiles: what the game shows of it – it clears the slot once the tilemap names a tile of it.
// For a picture drawn before it is written (a stroke being painted, a picture about to be imported).
export function putPicture(s: Snes, rom: Rom, pic: PresentsPicture, files: (Uint8Array | null)[] = []): void {
  const regs = s.ppuRegs, vram = s.vram, map = bg1Map(regs), chars = bg1Chars(regs);
  uploadedTilemap(pic.tilemap).forEach((v, i) => { vram[(map + i) & 0xffff] = v; });
  pic.slots.forEach((n, k) => {
    const bytes = files[k] ?? (n === GFX_NONE ? null : gfxBytes(rom, n)?.data ?? null);
    const at = chars + pictureTile(k, 0) * 32;
    for (let i = 0; i < SLOT_BYTES; i++) vram[(at + i) & 0xffff] = bytes?.[i] ?? 0; // (past VRAM's end: at its start)
  });
  pic.palette.forEach((c, i) => { s.cgram[i * 2] = c & 0xff; s.cgram[i * 2 + 1] = (c >> 8) & 0x7f; });
  s.wram[RAM.backdrop] = s.wram[RAM.backdrop + 1] = 0;
}
