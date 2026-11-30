// Nintendo Presents, the game's own (presents.ts): the clean game's logo taken over as a picture – learned by
// emulating it: what its OBJ show becomes a graphics file, a tilemap and a palette that show the same screen, pixel
// for pixel, and the time is the frames the game counts; a logo elsewhere, off the tiles' grid, is taken over as
// well (the clean game's addresses here only to make one); and the screen played for its time.
import { Rom, snesToPc } from '../src/core/rom.ts';
import { Snes } from '../src/core/snes.ts';
import { PPU } from '../src/core/ppu.ts';
import { LevelEmulator } from '../src/core/levelemu.ts';
import { GM, RAM } from '../src/core/ram.ts';
import { decodeTile, snesColorToRGBA } from '../src/core/gfx.ts';
import { reachScreens, gameScreens } from '../src/core/pregame.ts';
import { gamePictureOf, PresentsPlay } from '../src/core/presents.ts';
import { PIC, PICTURE_COLS, PICTURE_ROWS, PICTURE_FIRST_TILE, SLOT_TILES, type GamePicture } from '../src/core/presentspicture.ts';
import { changePicture } from '../src/core/presentsedit.ts';
import { editorImage, cleanImage } from './fixture.ts';

let bad = 0;
const check = (ok: boolean, what: string) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) bad++; };
const base = await editorImage(), clean = new Rom(cleanImage()).data;
const same = (a: ArrayLike<number>, b: ArrayLike<number>) => a.length === b.length && Array.from(a).every((x, i) => x === b[i]);
const W = 256, H = 224;

// the game's screen: its frame in the middle of Nintendo Presents
function screenOf(game: Uint8Array): Uint32Array {
  const s = new Snes(game), ppu = new PPU(s);
  s.ppu = ppu;
  s.powerOn();
  let shown = 0;
  for (let f = 0; f < 900 && shown < 32; f++) { s.runFrame(); if (s.wram[RAM.gameMode] === GM.presents) shown++; }
  return ppu.frame.slice();
}
// a picture's screen, drawn from its file, tilemap and palette; the pixels that are not `frame`'s
function wrong(g: GamePicture, frame: Uint32Array): number {
  const px = new Uint8Array(64);
  let n = 0;
  for (let c = 0; c < PICTURE_COLS * PICTURE_ROWS; c++) {
    const e = g.tilemap[c], pal = (e & PIC.palette) >> PIC.paletteShift, x0 = (c % PICTURE_COLS) * 8, y0 = Math.floor(c / PICTURE_COLS) * 8;
    decodeTile(g.file, ((e & PIC.tile) - PICTURE_FIRST_TILE) * 32, 4, px);
    for (let k = 0; k < 64; k++) if (frame[(y0 + (k >> 3)) * W + x0 + (k & 7)] !== snesColorToRGBA(g.palette[px[k] ? pal * 16 + px[k] : 0])) n++;
  }
  return n;
}
const logoCells = (g: GamePicture) => [...g.tilemap].flatMap((e, i) => ((e & PIC.tile) !== PICTURE_FIRST_TILE ? [i] : []));

{
  const t0 = Date.now(), g = gamePictureOf(clean), ms = Date.now() - t0, frame = screenOf(clean), cells = logoCells(g);
  check(frame.length === W * H && new Set(frame).size > 1 && wrong(g, frame) === 0, `the clean game's logo taken over: the picture's screen is the game's, pixel for pixel (${ms} ms)`);
  check(g.time === 0x40, `the time: the ${g.time} frames the game counts`);
  check(cells.length > 8 && cells.every((i) => Math.floor(i / PICTURE_COLS) >= 14 && Math.floor(i / PICTURE_COLS) <= 15 && i % PICTURE_COLS >= 12 && i % PICTURE_COLS <= 19),
    `the logo's ${cells.length} tiles lie where the game's four OBJ of 16×16 do: columns 12–19, rows 14–15`);
  check(cells.every((i) => (g.tilemap[i] & PIC.tile) - PICTURE_FIRST_TILE === 1 + (Math.floor(i / PICTURE_COLS) - 14) * 16 + (i % PICTURE_COLS) - 12) && g.file.subarray(0, 32).every((v) => v === 0),
    'in the file they lie as on the screen, beside the empty first tile: the file shows the logo');
  check(g.palette[0] === 0 && cells.every((i) => (g.tilemap[i] & PIC.palette) === (g.tilemap[cells[0]] & PIC.palette)) && g.palette.some((c, i) => i > 0 && c === 0x7fff),
    'the palette is the sprite palettes as the screen has them, the back area colour black');
  const again = gamePictureOf(clean);
  check(same(again.file, g.file) && same(again.tilemap, g.tilemap) && same(again.palette, g.palette) && again.time === g.time, 'learned again: the same');
}

// a logo elsewhere: its first OBJ further left, all of them 3 pixels lower (off the tiles' grid) – taken over as it shows
{
  const rom = new Rom(clean.slice());
  rom.writeAt(snesToPc(0x009389), Uint8Array.from([0x23]));
  rom.writeAt(snesToPc(0x0093a5), Uint8Array.from([0x73]));
  const g = gamePictureOf(rom.data), frame = screenOf(rom.data), cells = logoCells(g), tiles = cells.map((i) => (g.tilemap[i] & PIC.tile) - PICTURE_FIRST_TILE);
  check(wrong(g, frame) === 0 && !same(frame, screenOf(clean)) && cells.some((i) => Math.floor(i / PICTURE_COLS) === 16), `a logo moved off the grid: the picture's screen is that game's, pixel for pixel (${cells.length} tiles, down to row 16)`);
  check(new Set(tiles).size === tiles.length && tiles.every((t) => t >= 1 && t < SLOT_TILES), 'wider than the file\'s sheet: its tiles one after the other, each its own');
}

// the screen played: every frame from power-on, as many in the game mode as the game shows it
{
  const rom = new Rom(base.slice()), emu = new LevelEmulator(rom), pr = reachScreens(emu).find((s) => s.id === 'presents')!;
  const play = new PresentsPlay(emu, pr), at = rom.data.slice();
  let lit = 0;
  // (the brightest pixel of every frame once the game has left the screen's game mode: the fade to black)
  const brightest = (f: Uint32Array) => f.reduce((m, c) => Math.max(m, c & 0xff), 0);
  const fade: number[] = [];
  while (play.frame()) { if (play.ppu.frame.some((c) => (c & 0xffffff) === 0xffffff)) lit++; if (play.fading) fade.push(brightest(play.ppu.frame)); }
  check(play.ended && play.shown > 0x40 && play.frames > play.shown && lit >= 0x40 && !play.frame(), `played: ${play.frames} frames, ${play.shown} on the screen, the logo white in ${lit}`);
  // (#574) the play goes on after the game mode until the screen is black: the game's fade, a step every two frames
  const falls = (f: number[]) => f.every((v, i) => !i || v <= f[i - 1]);
  // (#583: the display at brightness 0 is black – every pixel 0 –, each frame before it has light left)
  const DARK = 0;
  check(play.fading === fade.length && fade.length >= 28 && fade[0] > 200 && fade[fade.length - 1] <= DARK && fade.slice(0, -1).every((v) => v > DARK) && falls(fade) && new Set(fade).size >= 15
    && play.frames >= play.shown + play.fading,
    `it goes on after the screen's game mode until the screen is black: ${play.fading} frames of the game's fade, ${new Set(fade).size} steps of brightness, the last frame the display at brightness 0`);
  check(same(rom.data, at), 'the play left the ROM as it was');
  // the time is the play's: shorter by what was taken off
  changePicture(rom, (p) => { p.time = 0x18; });
  const pr2 = gameScreens(emu).find((s) => s.id === 'presents')!, after = new PresentsPlay(emu, pr2);
  while (after.frame());
  check(play.shown - after.shown === 0x40 - 0x18, `the time written: the play is ${play.shown - after.shown} frames shorter`);
  // with a fade out of the picture's: its frames are the game mode's, its last steps the next one's – played to black too
  changePicture(rom, (p) => { p.fadeOut = 20; });
  const pr3 = gameScreens(emu).find((s) => s.id === 'presents')!, faded = new PresentsPlay(emu, pr3), fade2: number[] = [];
  let last = 0;
  while (faded.frame()) { last = brightest(faded.ppu.frame); if (faded.fading) fade2.push(last); }
  check(faded.shown - after.shown === 19 && faded.fading > 0 && faded.fading < play.fading && last <= DARK && fade2.slice(0, -1).every((v) => v > DARK) && falls(fade2),
    `a fade out of 20 frames: ${faded.shown - after.shown} frames more in the screen's game mode (the game leaves it in the fade's last), then ${faded.fading} until it is black`);
}

if (bad) { console.error(`${bad} failed`); process.exit(1); }
console.log('all ok');
