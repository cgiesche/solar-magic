// The lines of the emulated frame (#570): the frame's row y is the console's scanline y + 1 (its scanline 0 is not
// shown). There a BG shows its line y + 1 + VOFS and an OBJ at Y begins in row Y; HDMA's first entry is row 0's; what a
// V-IRQ's handler of scanline V writes shows from row V on. And the screen's brightness (#583). Synthetic machines, no game.
// (SNESdev wiki "PPU registers", "Sprites", "Timing", "DMA registers"; bsnes sfc/ppu; Mesen2 SnesPpu.cpp: docs/credits.md)
import { Snes } from '../src/core/snes.ts';
import { PPU } from '../src/core/ppu.ts';

let bad = 0;
const check = (ok: boolean, what: string) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) bad++; };

const W = 256, H = 224;
const LOOP = [0x4c, 0x00, 0x80]; // JMP $8000
// a LoROM image with code at $00:8000 (the reset vector), `at8100` at $00:8100 (the IRQ vectors point there)
function machine(code: number[], at8100: number[] = []): { s: Snes; ppu: PPU } {
  const rom = new Uint8Array(0x80000);
  rom.set(code, 0);
  rom.set(at8100, 0x100);
  rom[0x7ffc] = 0x00; rom[0x7ffd] = 0x80;
  rom[0x7ffe] = 0x00; rom[0x7fff] = 0x81; rom[0x7fee] = 0x00; rom[0x7fef] = 0x81;
  const s = new Snes(rom), ppu = new PPU(s);
  s.reset();
  s.ppu = ppu;
  // mode 1, BG1's tilemap at $0800 and every graphics at $0000 (bytes); tile 1's and tile 2's first line is colour 1
  // (the tiles' other lines and tile 0 are empty); BG1's row 0 is tile 1, every other row tile 0; no OBJ on the screen
  s.ppuRegs[0x00] = 0x0f; s.ppuRegs[0x05] = 0x01; s.ppuRegs[0x07] = 0x04; s.ppuRegs[0x2c] = 0x11;
  s.vram[32] = 0xff; s.vram[64] = 0xff;
  for (let x = 0; x < 32; x++) s.vram[0x800 + x * 2] = 1;
  for (let i = 0; i < 128; i++) s.oam[i * 4 + 1] = 240;
  setColour(s, 0, BACK); setColour(s, 1, BG); setColour(s, 129, OBJ);
  return { s, ppu };
}
const BACK = 0x4000, BG = 0x001f, OBJ = 0x03e0; // 15 bit: blue, red, green
const setColour = (s: Snes, i: number, c: number) => { s.cgram[i * 2] = c & 0xff; s.cgram[i * 2 + 1] = c >> 8; };
const setVofs = (s: Snes, v: number) => { s.write(0x210e, v & 0xff); s.write(0x210e, (v >> 8) & 0x03); };
const rgba = (c: number) => { const k = (v: number) => (v << 3) | (v >> 2); return (0xff000000 | (k((c >> 10) & 31) << 16) | (k((c >> 5) & 31) << 8) | k(c & 31)) >>> 0; };
// the frame's rows that show colour c at pixel x
const rowsOf = (ppu: PPU, c: number, x: number): number[] => { const out: number[] = []; for (let y = 0; y < H; y++) if (ppu.frame[y * W + x] === rgba(c)) out.push(y); return out; };
const list = (a: number[]) => (a.length > 6 ? `${a[0]}–${a[a.length - 1]} (${a.length})` : `[${a.join(', ')}]`);
const same = (a: number[], b: number[]) => a.length === b.length && a.every((v, i) => v === b[i]);
const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i);

// 1. a BG's line and an OBJ's Y
{
  const { s, ppu } = machine(LOOP);
  for (const [v, row] of [[-1, 0], [-10, 9], [-224, 223], [0, -1], [40, 215]] as const) {
    setVofs(s, v);
    s.runFrame();
    const got = rowsOf(ppu, BG, 100);
    check(same(got, row < 0 ? [] : [row]), `VOFS ${v}: BG1's line 0 is ${row < 0 ? 'not on the screen (it is the scanline 0\'s, not shown)' : `the frame's row ${row}`} (${list(got)})`);
  }
  // an OBJ of 8×8 at (8, Y): its first line in the frame's row Y, the row of BG1's line Y + VOFS + 1
  for (const [y, row] of [[0, 0], [9, 9], [223, 223], [255, -1]] as const) {
    setVofs(s, -10);
    s.oam[0] = 8; s.oam[1] = y; s.oam[2] = 2; s.oam[3] = 0x30; // (priority 3: over BG1)
    s.runFrame();
    const got = rowsOf(ppu, OBJ, 10);
    check(same(got, row < 0 ? [] : [row]), `an OBJ at Y ${y}: its first line is ${row < 0 ? 'not on the screen (the scanline 0\'s; its second would be row 0)' : `the frame's row ${row}`} (${list(got)})`);
  }
  s.oam[1] = 9;
  s.runFrame();
  check(same(rowsOf(ppu, OBJ, 10), rowsOf(ppu, BG, 100)), 'BG1\'s line r and an OBJ at Y = r - VOFS - 1 are in the same row (VOFS -10, r 0, Y 9)');
}

// 2. HDMA: the first entry of a table is the top row's
{
  const table = [3, 0x0f, 1, 0x80, 2, 0x0f, 1, 0x80, 1, 0x0f, 0]; // INIDISP: 3 lines shown, 1 blanked, 2 shown, 1 blanked, shown from there
  const { s, ppu } = machine(LOOP, table);
  s.write(0x4300, 0x00); s.write(0x4301, 0x00); // one register, $2100
  s.write(0x4302, 0x00); s.write(0x4303, 0x81); s.write(0x4304, 0x00);
  s.write(0x420c, 0x01);
  s.ppuRegs[0x00] = 0x80; // (blanked before the frame: the table's first entry is what shows row 0)
  s.runFrame();
  const got = rowsOf(ppu, BACK, 200);
  check(same(got, [0, 1, 2, 4, 5, ...range(7, H)]), `an HDMA table of INIDISP (3 lines on, 1 off, 2 on, 1 off, on): rows 3 and 6 are blanked (shown: ${list(got.slice(0, 6))} …, ${got.length} rows)`);
}

// 3. V-IRQ: what the handler of scanline V writes shows from the frame's row V on
{
  const V = 50;
  const code = [
    0xa9, 0x0f, 0x8d, 0x00, 0x21, // LDA #$0F : STA $2100
    0xa9, V, 0x8d, 0x09, 0x42, 0x9c, 0x0a, 0x42, // LDA #V : STA $4209 : STZ $420A
    0xa9, 0x20, 0x8d, 0x00, 0x42, // LDA #$20 : STA $4200 (V-IRQ)
    0x58, 0x4c, 0x13, 0x80, // CLI : - JMP -
  ];
  const handler = [0xad, 0x11, 0x42, 0xa9, 0x80, 0x8d, 0x00, 0x21, 0x40]; // LDA $4211 : LDA #$80 : STA $2100 : RTI
  const { s, ppu } = machine(code, handler);
  s.ppuRegs[0x00] = 0x80;
  s.runFrame();
  const got = rowsOf(ppu, BACK, 200);
  check(same(got, range(0, V)), `a V-IRQ at ${V} whose handler blanks the screen at once: rows 0–${V - 1} are shown, the scanlines 1–${V} (${list(got)})`);
}

// 4. the screen's brightness (#583): a colour's channels by brightness / 15, rounded – 0 is black, 15 the colour
// (bsnes sfc/ppu-fast/ppu.cpp's light table; Mesen2 SnesPpu.cpp ApplyBrightness, by 15 as well: docs/credits.md)
{
  const { s, ppu } = machine(LOOP);
  const WHITE = 0x7fff, MIXED = 0x1e8b; // (channels 11, 20, 7)
  const px = (c: number, bright: number, blank = 0) => { setColour(s, 0, c); s.ppuRegs[0x00] = blank | bright; s.runFrame(); return ppu.frame[100 * W + 200] & 0xffffff; };
  const lit = (c: number, l: number) => { const k = (v: number) => { const d = Math.round((v * l) / 15); return (d << 3) | (d >> 2); }; return (k((c >> 10) & 31) << 16) | (k((c >> 5) & 31) << 8) | k(c & 31); };
  check(px(WHITE, 0) === 0 && px(MIXED, 0) === 0, `brightness 0 with the display on is black (white: ${px(WHITE, 0).toString(16)})`);
  check(px(WHITE, 15) === 0xffffff && px(MIXED, 15) === (rgba(MIXED) & 0xffffff), 'brightness 15 is the colour as it is');
  const steps = range(0, 16).map((l) => px(WHITE, l) & 0xff);
  check(same(steps, range(0, 16).map((l) => { const d = Math.round((31 * l) / 15); return (d << 3) | (d >> 2); })) && steps.every((v, i) => !i || v > steps[i - 1]) && steps[1] === 16 && steps[8] === 140,
    `white over the 16 steps: ${steps.join(' ')}`);
  check(range(0, 16).every((l) => px(MIXED, l) === lit(MIXED, l)), 'each channel of a mixed colour is scaled alone, rounded to the nearest of its 32 values');
  check(px(WHITE, 15, 0x80) === 0 && px(WHITE, 0, 0x80) === 0, 'the display off (forced blank) is black at any brightness');
}

if (bad) { console.log(`${bad} FAILED`); process.exit(1); }
console.log('all ok');
