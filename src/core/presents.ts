// Nintendo Presents (CONTEXT.md), the game's own: its logo taken over as a picture, and the screen played.
//
// The game's logo is a few OBJ on an empty screen; the editor's patch draws a picture in their place
// (presentspicture.ts). The picture a ROM begins with is that logo: the clean game is emulated from power-on to the
// screen, and what its OBJ show there – each one's place, pixels and palette, as OAM, VRAM and CGRAM have them –
// becomes tiles of a graphics file, a tilemap and a palette (gamePictureOf). Nothing here knows where the game keeps
// its logo. The time is learned with it: the frames the game counts while the screen shows.

import type { LevelEmulator } from './levelemu.ts';
import { Snes } from './snes.ts';
import { PPU } from './ppu.ts';
import { Apu, apuReady } from './apu.ts';
import { snesToPc } from './rom.ts';
import { GM, RAM } from './ram.ts';
import { decodeTile, encodeTile } from './gfx.ts';
import type { ReachedScreen } from './pregame.ts';
import { pictureTile, PRESENTS_TICK, PIC, PICTURE_COLS, PICTURE_ROWS, PICTURE_COLOURS, SLOT_TILES, SLOT_BYTES, type GamePicture } from './presentspicture.ts';

const RUN_FRAMES = 900; // from power-on until the game is past Nintendo Presents
const OBJ_SIZES = [[8, 16], [8, 32], [8, 64], [16, 32], [16, 64], [32, 64], [16, 32], [16, 32]]; // by OBSEL's bits 5–7
const W = 256, H = 224, FULL = 0x0f, BLANK = 0x80; // the screen; INIDISP with the screen on at full brightness, and its bit of the screen off
const SHEET_COLS = 16; // a graphics file's tiles in a row, as its sheet is shown

// The game's Nintendo Presents as a picture: `game` (the clean game's image) emulated from power-on. Throws where
// what the game shows is no picture of one graphics file (its OBJ are not on the tiles' grid's cells one palette
// each, or are more tiles than a file has) – the clean game's logo is.
export function gamePictureOf(game: Uint8Array): GamePicture {
  const s = new Snes(game), w = s.wram, tickAt = snesToPc(PRESENTS_TICK);
  let time = 0, pal: Int8Array | null = null, palette: Uint16Array | null = null;
  const col = new Uint8Array(W * H);
  s.hook = { onRomRead: (o) => { if (o === tickAt && w[RAM.gameMode] === GM.presents && s.romOffset(s.cpu.opPc) === o) time++; } };
  s.powerOn();
  for (let f = 0; f < RUN_FRAMES && w[RAM.gameMode] <= GM.presents; f++) {
    s.runFrame();
    if (pal || w[RAM.gameMode] !== GM.presents || s.ppuRegs[0x00] !== FULL) continue;
    // the screen at full brightness: the palette each pixel's OBJ is drawn in (-1: none) and its colour there
    pal = shownObjs(s, col);
    // the palette: the sprite palettes as the screen has them, so a tile's pixels are the OBJ's; the back area colour
    palette = Uint16Array.from({ length: PICTURE_COLOURS }, (_, i) => { const a = (i ? PICTURE_COLOURS + i : 0) * 2; return (s.cgram[a] | (s.cgram[a + 1] << 8)) & 0x7fff; });
  }
  if (!pal || !palette || !time) throw new Error('The game does not show Nintendo Presents');

  // the tilemap's cells with a pixel, each of one palette
  const cellPal = new Int8Array(PICTURE_COLS * PICTURE_ROWS).fill(-1);
  let x0 = PICTURE_COLS, y0 = PICTURE_ROWS, x1 = -1, y1 = -1, cells = 0;
  for (let i = 0; i < W * H; i++) {
    if (pal[i] < 0) continue;
    const x = (i % W) >> 3, y = Math.floor(i / W) >> 3, c = y * PICTURE_COLS + x;
    if (cellPal[c] >= 0 && cellPal[c] !== pal[i]) throw new Error('The game\'s logo has two palettes in a tile of the picture');
    if (cellPal[c] < 0) { cells++; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    cellPal[c] = pal[i];
  }
  if (cells >= SLOT_TILES) throw new Error('The game\'s logo is more tiles than a graphics file has');
  // The file: its first tile empty (the rest of the screen), then the logo's – as the logo lies on the screen where
  // it fits the file's sheet beside the empty tile, so that the file shows the logo; else one after the other.
  const asShown = x1 - x0 + 2 <= SHEET_COLS && (y1 - y0) * SHEET_COLS + x1 - x0 + 1 < SLOT_TILES;
  const file = new Uint8Array(SLOT_BYTES), tilemap = new Uint16Array(PICTURE_COLS * PICTURE_ROWS).fill(pictureTile(0, 0)), px = new Uint8Array(64);
  let next = 1;
  cellPal.forEach((p, c) => {
    if (p < 0) return;
    const x = c % PICTURE_COLS, y = Math.floor(c / PICTURE_COLS), t = asShown ? (y - y0) * SHEET_COLS + x - x0 + 1 : next++;
    for (let k = 0; k < 64; k++) { const i = (y * 8 + (k >> 3)) * W + x * 8 + (k & 7); px[k] = pal[i] < 0 ? 0 : col[i]; }
    encodeTile(px, 0, 4, file, t * 32);
    tilemap[c] = pictureTile(0, t) | (p << PIC.paletteShift);
  });
  return { file, palette, tilemap, time };
}

// What the OBJ of a machine show: for each pixel of the screen the palette (0–7) of the OBJ in front there, -1 where
// none has a pixel, and into `col` its colour in that palette (1–15).
function shownObjs(s: Snes, col: Uint8Array): Int8Array {
  const oam = s.oam, vram = s.vram, obsel = s.ppuRegs[0x01], sizes = OBJ_SIZES[obsel >> 5];
  const base = (obsel & 7) << 14, gap = ((obsel >> 3) & 3) << 13, pal = new Int8Array(W * H).fill(-1), px = new Uint8Array(64);
  // (the first OBJ is in front: drawn last)
  for (let i = 127; i >= 0; i--) {
    const hi = (oam[0x200 + (i >> 2)] >> ((i & 3) * 2)) & 3, size = sizes[hi >> 1], n = size >> 3;
    const ox = oam[i * 4] - (hi & 1 ? 256 : 0), y = oam[i * 4 + 1], tile = oam[i * 4 + 2], props = oam[i * 4 + 3];
    if (ox <= -size || !(y < H || y + size > 256)) continue;
    const oy = y + size > 256 ? y - 256 : y, flipX = !!(props & 0x40), flipY = !!(props & 0x80);
    for (let ty = 0; ty < n; ty++) for (let tx = 0; tx < n; tx++) {
      decodeTile(vram, (base + (props & 1 ? 0x2000 + gap : 0) + ((((tile + ty * 16) & 0xf0) | ((tile + tx) & 0x0f)) * 32)) & 0xffff, 4, px);
      for (let k = 0; k < 64; k++) {
        if (!px[k]) continue;
        const dx = tx * 8 + (k & 7), dy = ty * 8 + (k >> 3), sx = ox + (flipX ? size - 1 - dx : dx), sy = oy + (flipY ? size - 1 - dy : dy);
        if (sx < 0 || sx >= W || sy < 0 || sy >= H) continue;
        pal[sy * W + sx] = (props >> 1) & 7;
        col[sy * W + sx] = px[k];
      }
    }
  }
  return pal;
}

// The screen played as the game shows it: the way to it run on a machine of its own, a frame at a time, drawn – from
// the way's start (power-on) until the screen is black after it: the game has left the screen's game mode and the
// display's brightness is 0 or the display off (the fade to black is the next game mode's, in the clean game all of
// it; then the display goes off for the title screen's load). For its time: nothing is skipped. With `sound` – and the sound
// emulator loaded (apu.ts) – the machine has the sound unit: the game sends it its driver and what it asks of it, and
// each frame's samples are `audio`.
export class PresentsPlay {
  readonly ppu: PPU;
  frames = 0; // the frames run
  shown = 0; // of them in the screen's game mode
  fading = 0; // of them after it, until the screen was black (the last of them is the black one)
  ended = false; // the game has left the screen and the screen is black
  private s: Snes;
  private screen: ReachedScreen;
  get audio(): Int16Array | null { return this.s.audio; } // the latest frame's samples (stereo, APU_RATE)
  get hasSound(): boolean { return this.s.apu !== null; }
  constructor(emu: LevelEmulator, screen: ReachedScreen, sound = false) {
    const path = screen.path;
    if (!path) throw new Error('The game is not run to this screen');
    this.screen = screen;
    const s = this.s = new Snes(emu.rom.data);
    s.overlay = emu.overlay;
    if (sound && apuReady()) s.apu = new Apu();
    if (path.from) s.loadState(path.from); else s.powerOn();
    s.joy1 = 0;
    if (path.sram) s.sram.set(path.sram.subarray(0, s.sram.length));
    path.setup?.(s.wram);
    this.ppu = new PPU(s);
    s.ppu = this.ppu;
  }
  // One frame (ppu.frame: its picture); false: the play has ended – the screen is black after the game left it, or
  // the game never got there –, nothing was run.
  frame(): boolean {
    const s = this.s;
    if (this.ended) return false;
    // (a frame is drawn with the display as the frame before left it: black is the frame after the register says so)
    const inidisp = s.ppuRegs[0x00], black = !!(inidisp & BLANK) || !(inidisp & FULL);
    s.joy1 = this.screen.path!.pad[this.frames] ?? 0;
    s.runFrame();
    this.frames++;
    if (s.wram[RAM.gameMode] === this.screen.mode && !this.fading) this.shown++;
    else if (this.shown) {
      this.fading++;
      if (black) this.ended = true;
    }
    if (this.frames >= RUN_FRAMES + this.shown) this.ended = true;
    return true;
  }
}
