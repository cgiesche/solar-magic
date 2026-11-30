// Nintendo Presents (CONTEXT.md): what the logo at power-on is made of, as fields – each OBJ's position, tile and
// properties, the time it is shown, its colours, and the graphics file its tiles are from. Lunar Magic edits none
// of this.
//
// Nothing here knows where the game keeps these. The way to the screen is run again (pregame.ts replayScreen) with
// every byte's source tracked (Snes.trackSources): a byte of OAM or of CGRAM the game loaded from the ROM – from a
// table or as an instruction's operand – is a field at that ROM offset; one the game computed is shown, not edited.
// - The time: a byte of RAM the game set from the ROM before the logo shows and counts while it shows; that it is the
//   time is tried – with another value there, the logo shows that many frames longer or shorter.
// - The colours: the CGRAM entries the logo's pixels use.
// - The graphics file: the one the game read on the way whose tiles are the logo's in VRAM.
// A logo a patch draws its own way (128x128 Nintendo Presents Logo, Logo Expansion, Mode 3/8bpp Nintendo Presents
// Screen) computes what it writes or draws no OBJ: its page shows the result, with the fields that are left, or none.
//
// What the page does with the fields is here too, without the DOM: an OBJ moved (moveLogoObj: the fields written, the
// OBJ that read a position from the same ROM byte moving with it), the properties as their parts (objProps), an OBJ's
// tile number as a tile of the graphics file and back (fileTileOf, tileNumberOf), and the screen played as the game
// shows it (PresentsPlay).

import type { LevelEmulator } from './levelemu.ts';
import type { Rom } from './rom.ts';
import { Snes } from './snes.ts';
import { PPU } from './ppu.ts';
import { snesToPc } from './rom.ts';
import { GM, RAM } from './ram.ts';
import { holds, type RomReads } from './romdeps.ts';
import { decodeTile } from './gfx.ts';
import { readGfx } from './gfxfiles.ts';
import { gfxEntry, GFX_FILES } from './patches.ts';
import { replayScreen, type ReachedScreen } from './pregame.ts';

// a value the game shows and the ROM offset it reads it from (-1: computed, or not found – no field)
export interface PresentsValue { value: number; at: number }
export interface LogoObj {
  index: number; // its OAM entry
  x: PresentsValue; // on the screen (0–255)
  y: PresentsValue;
  tile: PresentsValue;
  props: PresentsValue; // YXPPCCCT: flips, priority, palette, the tile's page
  big: boolean; // the larger of the two OBJ sizes (16x16 as the game sets them)
  size: number; // its width and height in pixels
  pix: Uint8Array; // its size × size pixels as VRAM has them, not flipped: the colour's number in its palette (0: none)
}
// the CGRAM entry; value: its 15-bit colour, at: its low byte; shared: the other CGRAM entries the game loads from the
// same ROM word (the game's white of every palette's colour 1: not the logo's own colour)
export interface LogoColour extends PresentsValue { index: number; shared: number }
export interface PresentsLogo {
  objs: LogoObj[]; // the OBJ on the screen
  time: PresentsValue | null; // the frames the game counts while the logo shows (null: none found)
  colours: LogoColour[]; // the colours the OBJ's pixels use
  // the graphics file the tiles are from, and the file's tile the first OBJ shows (its top left 8x8 tile). The file is
  // in VRAM in its order: `count` tiles of it from `first` have a tile number, and `pix` has the file's tiles as VRAM
  // has them on this screen (64 pixels each; the game writes a few of its own over the file's)
  gfx: { file: number; tile: number; first: number; count: number; pix: Uint8Array } | null;
}

const RUN_FRAMES = 900; // from the way's start until the game is past Nintendo Presents
const OBJ_SIZES = [[8, 16], [8, 32], [8, 64], [16, 32], [16, 64], [32, 64], [16, 32], [16, 32]]; // by OBSEL's bits 5–7
const TIME_STEP = 16; // the frames the time is changed by to try it

// the frames the game stays in the game mode that shows the logo, from the way's start (0: it never gets there)
function shownFrames(emu: LevelEmulator, screen: ReachedScreen): number {
  const w = emu.snes.wram;
  let n = 0;
  replayScreen(emu, screen, null, { frames: RUN_FRAMES, each: () => { if (w[RAM.gameMode] === screen.mode) n++; else if (n) return false; } });
  return n;
}

// What the logo is made of. The emulator's machine is left in the last state run.
export function learnPresents(emu: LevelEmulator, screen: ReachedScreen): PresentsLogo {
  const s = emu.snes, d = emu.rom.data, hook = s.hook;
  s.hook = null;
  try {
    // the way run again: the sources of OAM and CGRAM, the graphics files read
    const oamSrc = new Int32Array(s.oam.length).fill(-1), read = new Set<number>();
    replayScreen(emu, screen, { onOamWrite: (a) => { oamSrc[a] = s.writeSource; }, onRomRead: (o) => { read.add(o); } }, { sources: true });
    const oam = s.oam.slice(), cgram = s.cgram.slice(), cgSrc = s.cgTaint.slice(), vram = s.vram, obsel = s.ppuRegs[0x01];
    const field = (value: number, src: number): PresentsValue => ({ value, at: src >= 0 && d[src] === value ? src : -1 });
    const sizes = OBJ_SIZES[obsel >> 5], objs: LogoObj[] = [];
    for (let i = 0; i < 128; i++) {
      const hi = (oam[0x200 + (i >> 2)] >> ((i & 3) * 2)) & 3, size = sizes[hi >> 1];
      const x = oam[i * 4] - (hi & 1 ? 256 : 0), y = oam[i * 4 + 1];
      if (x <= -size || !(y < 224 || y + size > 256)) continue;
      objs.push({ index: i, x: field(oam[i * 4], oamSrc[i * 4]), y: field(y, oamSrc[i * 4 + 1]), tile: field(oam[i * 4 + 2], oamSrc[i * 4 + 2]),
        props: field(oam[i * 4 + 3], oamSrc[i * 4 + 3]), big: !!(hi >> 1), size, pix: new Uint8Array(size * size) });
    }
    // the 8x8 tiles each OBJ shows, as pixels: where OBSEL has the OBJ's graphics
    const base = (obsel & 7) << 14, gap = ((obsel >> 3) & 3) << 13;
    const vramTile = (page: number, t: number): Uint8Array => {
      const px = new Uint8Array(64);
      decodeTile(vram, (base + (page ? 0x2000 + gap : 0) + t * 32) & 0xffff, 4, px);
      return px;
    };
    const tilePix = (o: LogoObj): Uint8Array[] => {
      const n = o.size >> 3, out: Uint8Array[] = [];
      for (let ty = 0; ty < n; ty++) for (let tx = 0; tx < n; tx++) {
        out.push(vramTile(o.props.value & 1, ((o.tile.value + ty * 16) & 0xf0) | ((o.tile.value + tx) & 0x0f)));
      }
      return out;
    };
    const pix = objs.map(tilePix);
    objs.forEach((o, k) => pix[k].forEach((t, j) => {
      const n = o.size >> 3, x0 = (j % n) * 8, y0 = Math.floor(j / n) * 8;
      for (let i = 0; i < 64; i++) o.pix[(y0 + (i >> 3)) * o.size + x0 + (i & 7)] = t[i];
    }));
    // the colours the pixels use
    const used = new Set<number>();
    objs.forEach((o, k) => { for (const t of pix[k]) for (const p of t) if (p) used.add(128 + ((o.props.value >> 1) & 7) * 16 + p); });
    const colours: LogoColour[] = [...used].sort((a, b) => a - b).map((index) => {
      const value = cgram[index * 2] | (cgram[index * 2 + 1] << 8), lo = cgSrc[index * 2], hiSrc = cgSrc[index * 2 + 1];
      const at = lo >= 0 && hiSrc === lo + 1 && (d[lo] | (d[lo + 1] << 8)) === value ? lo : -1;
      let shared = 0;
      if (at >= 0) for (let i = 0; i < 256; i++) if (i !== index && cgSrc[i * 2] === at) shared++;
      return { index, value, at, shared };
    });
    // the graphics file: one read on the way that has the first OBJ's tiles (the others' where they are from there)
    let gfx: PresentsLogo['gfx'] = null;
    const first = pix[0];
    if (first?.some((t) => t.some((p) => p))) {
      const same = (f: Uint8Array, k: number, t: Uint8Array) => k >= 0 && (k + 1) * 64 <= f.length && t.every((p, i) => f[k * 64 + i] === p);
      const n = sizes[+objs[0].big] >> 3;
      for (let num = 0; num < GFX_FILES && !gfx; num++) {
        const e = gfxEntry(emu.rom, num);
        if (!e || !read.has(snesToPc(e.addr))) continue;
        const f = readGfx(emu.rom, num);
        for (let k = 0; k < f.tiles && !gfx; k++) {
          if (!first.every((t, j) => same(f.pix, k + Math.floor(j / n) * 16 + (j % n), t))) continue;
          // the file's tiles with a tile number, counted from the first OBJ's, as VRAM has them
          const o = objs[0], lo = Math.max(0, k - o.tile.value), hi = Math.min(f.tiles, k - o.tile.value + 256), fp = new Uint8Array(f.tiles * 64);
          for (let i = lo; i < hi; i++) fp.set(vramTile(o.props.value & 1, o.tile.value + i - k), i * 64);
          gfx = { file: num, tile: k, first: lo, count: hi - lo, pix: fp };
        }
      }
    }
    return { objs, time: logoTime(emu, screen), colours, gfx };
  } finally {
    s.hook = hook;
    s.joy1 = 0;
  }
}

// The time: a byte of RAM the game set from a ROM byte before the logo shows, and reads and writes while it shows –
// and the logo shows as many frames longer as that ROM byte is made larger.
function logoTime(emu: LevelEmulator, screen: ReachedScreen): PresentsValue | null {
  const s = emu.snes, w = s.wram, d = emu.rom.data;
  if (screen.mode !== GM.presents) return null;
  const setFrom = new Map<number, number>(), read = new Set<number>(), written = new Set<number>();
  const showing = () => w[RAM.gameMode] === screen.mode;
  let frames = 0;
  replayScreen(emu, screen, {
    onWramWrite: (a, v) => {
      if (showing()) { written.add(a); return; }
      const o = s.writeSource;
      if (o >= 0 && d[o] === v) setFrom.set(a, o); else setFrom.delete(a);
    },
    onWramRead: (a) => { if (showing()) read.add(a); },
  }, { sources: true, frames: RUN_FRAMES, each: () => { if (showing()) frames++; else if (frames) return false; } });
  const tried = new Set<number>();
  for (const [a, o] of setFrom) {
    if (!read.has(a) || !written.has(a) || tried.has(o)) continue;
    tried.add(o);
    const v = d[o], other = v > TIME_STEP ? v - TIME_STEP : v + TIME_STEP;
    let n: number;
    d[o] = other;
    try { n = shownFrames(emu, screen); } finally { d[o] = v; }
    if (n - frames === other - v) return { value: v, at: o };
  }
  return null;
}

// What the logo is made of, kept per emulator and screen while the ROM bytes the game read for it are as they were.
const kept = new WeakMap<LevelEmulator, { gen: number; reads: RomReads; screen: ReachedScreen; logo: PresentsLogo }>();
export function presentsLogo(emu: LevelEmulator, screen: ReachedScreen): PresentsLogo {
  const had = kept.get(emu);
  if (had && had.screen === screen && holds(emu.rom, had)) return had.logo;
  const r = emu.record('title screen', () => learnPresents(emu, screen));
  kept.set(emu, { gen: r.gen, reads: r.reads, screen, logo: r.result });
  return r.result;
}

// A field written: the byte the game reads it from (a colour: its two bytes).
export function writePresentsValue(rom: Rom, v: PresentsValue, value: number, bytes: 1 | 2 = 1): void {
  if (v.at < 0) throw new Error('The game does not read this from the ROM');
  if (value < 0 || value >= 1 << (bytes * 8)) throw new Error(`Not a value of ${bytes} byte${bytes > 1 ? 's' : ''}`);
  rom.writeAt(v.at, bytes === 1 ? Uint8Array.from([value]) : Uint8Array.from([value & 0xff, value >> 8]));
}

// the fields several OBJ read from one ROM byte counted once: each with the OBJ (their numbers from 1) that show it
export function sharedFields(objs: LogoObj[], of: (o: LogoObj) => PresentsValue): { field: PresentsValue; objs: number[] }[] {
  const out: { field: PresentsValue; objs: number[] }[] = [];
  objs.forEach((o, k) => {
    const f = of(o), had = f.at >= 0 ? out.find((x) => x.field.at === f.at) : undefined;
    if (had) had.objs.push(k + 1); else out.push({ field: f, objs: [k + 1] });
  });
  return out;
}

// ---- what the page does with the fields ----

// An OBJ's properties (YXPPCCCT) as their parts, and back.
export interface ObjProps { flipY: boolean; flipX: boolean; priority: number; palette: number; page: number }
export const objProps = (v: number): ObjProps => ({ flipY: !!(v & 0x80), flipX: !!(v & 0x40), priority: (v >> 4) & 3, palette: (v >> 1) & 7, page: v & 1 });
export const propsByte = (p: ObjProps): number => (p.flipY ? 0x80 : 0) | (p.flipX ? 0x40 : 0) | ((p.priority & 3) << 4) | ((p.palette & 7) << 1) | (p.page & 1);

// the OBJ (indexes into `objs`) that read `of` from the ROM byte OBJ k reads it from: k alone where the byte is its
// own, none where the game computes it
export function sharing(objs: LogoObj[], k: number, of: (o: LogoObj) => PresentsValue): number[] {
  const at = of(objs[k]).at;
  return at < 0 ? [] : objs.flatMap((o, i) => (of(o).at === at ? [i] : []));
}

// OBJ k moved by (dx, dy) pixels: the fields to write. A position several OBJ read from one ROM byte moves them all
// (`x`, `y`: the OBJ moved along each axis); one the game computes does not move. The OBJ stay on the screen
// (`w` × `h` pixels) where they were on it; `dx`, `dy`: how far they go.
export interface LogoMove { writes: { field: PresentsValue; value: number }[]; dx: number; dy: number; x: number[]; y: number[] }
export function moveLogoObj(logo: PresentsLogo, k: number, dx: number, dy: number, w = 256, h = 224): LogoMove {
  const objs = logo.objs, writes: LogoMove['writes'] = [];
  const axis = (of: (o: LogoObj) => PresentsValue, d: number, room: number): { d: number; objs: number[] } => {
    const moved = sharing(objs, k, of);
    if (!moved.length) return { d: 0, objs: [] };
    const f = of(objs[k]), max = Math.max(f.value, room - Math.max(...moved.map((i) => objs[i].size)));
    const value = Math.max(0, Math.min(max, f.value + Math.round(d)));
    if (value !== f.value) writes.push({ field: f, value });
    return { d: value - f.value, objs: moved };
  };
  const x = axis((o) => o.x, dx, w), y = axis((o) => o.y, dy, h);
  return { writes, dx: x.d, dy: y.d, x: x.objs, y: y.objs };
}

// The file's tile OBJ `o` shows (its top left 8x8 tile): its tile number counted from the first OBJ's, which the file
// was found by. -1: not a tile of the file (another page of the OBJ graphics, or a tile number outside the file).
export function fileTileOf(logo: PresentsLogo, o: LogoObj): number {
  const g = logo.gfx, o0 = logo.objs[0];
  if (!g || !o0 || (o.props.value & 1) !== (o0.props.value & 1)) return -1;
  const k = g.tile + o.tile.value - o0.tile.value;
  return k >= g.first && k < g.first + g.count ? k : -1;
}
// the tile number that makes OBJ `o` show the file's tile `k` (-1: none – the file is not on the OBJ's page)
export function tileNumberOf(logo: PresentsLogo, o: LogoObj, k: number): number {
  const g = logo.gfx, o0 = logo.objs[0];
  if (!g || !o0 || (o.props.value & 1) !== (o0.props.value & 1) || k < g.first || k >= g.first + g.count) return -1;
  return o0.tile.value + k - g.tile;
}

// The screen played as the game shows it: the way to it run on a machine of its own, a frame at a time, drawn – from
// the way's start (power-on) until the game has left the screen's game mode. For its time: nothing is skipped.
export class PresentsPlay {
  readonly ppu: PPU;
  frames = 0; // the frames run
  shown = 0; // of them in the screen's game mode
  ended = false; // the game has left the screen
  private s: Snes;
  private screen: ReachedScreen;
  constructor(emu: LevelEmulator, screen: ReachedScreen) {
    const path = screen.path;
    if (!path) throw new Error('The game is not run to this screen');
    this.screen = screen;
    const s = this.s = new Snes(emu.rom.data);
    s.overlay = emu.overlay;
    if (path.from) s.loadState(path.from); else s.powerOn();
    s.joy1 = 0;
    if (path.sram) s.sram.set(path.sram.subarray(0, s.sram.length));
    path.setup?.(s.wram);
    this.ppu = new PPU(s);
    s.ppu = this.ppu;
  }
  // One frame (ppu.frame: its picture); false: the game has left the screen, or never got there – nothing was run.
  frame(): boolean {
    const s = this.s;
    if (this.ended) return false;
    s.joy1 = this.screen.path!.pad[this.frames] ?? 0;
    s.runFrame();
    this.frames++;
    if (s.wram[RAM.gameMode] === this.screen.mode) this.shown++;
    else if (this.shown || this.frames >= RUN_FRAMES) this.ended = true;
    return true;
  }
}
