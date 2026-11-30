// The editor's own pictures against the game's frame, line for line (#579): the level view and the overworld view draw
// the layers themselves (render.ts, overworld.ts drawOwMap) and put the sprite images (spritegfx.ts, owsprites.ts:
// OAM tiles and a camera) on them. In the emulated game's frame of the same moment the layers' line and a sprite's
// lines must be the same rows as in the editor's picture: the frame's row y shows the layers' line camera + y + 1,
// and a sprite image at the map's line m is in the row m - camera - 1 (onLayers; the PPU's rows: testppulines.ts).
import { Rom } from '../src/core/rom.ts';
import { LevelEmulator } from '../src/core/levelemu.ts';
import { PPU } from '../src/core/ppu.ts';
import { loadLevel, cloneLevel, serializeLevelSprites, newUid } from '../src/core/level.ts';
import { levelOverride } from '../src/core/levelusage.ts';
import { renderLevel } from '../src/core/render.ts';
import { captureSprites, type SpriteImage } from '../src/core/spritegfx.ts';
import { OverworldEmulator, OverworldLoads, drawOwMap, gameL1, gameL2 } from '../src/core/overworld.ts';
import { owSpriteImages, readOwSprites, OW_SPRITE_SLOTS } from '../src/core/owsprites.ts';
import { RAM, GM, SPR, SPRITE_SLOTS, cameraX, cameraY, spriteX, spriteY, getS16, set16 } from '../src/core/ram.ts';
import { editorImage } from './fixture.ts';

let bad = 0;
const check = (ok: boolean, what: string) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) bad++; };
const hx = (v: number) => v.toString(16).toUpperCase();
const W = 256, H = 224, SHIFTS = [-2, -1, 0, 1, 2];
const rom = new Rom(await editorImage());

// how much of a picture (pw wide, 0: nothing there) is in the frame when its line `line` is put in the frame's row
// `row` and its column `col` at the frame's left, for each shift of lines: the pixels that are the frame's, of those
// on the screen between rows y0 and y1
function agree(frame: Uint32Array, px: Uint32Array, pw: number, col: number, line: number, y0 = 0, y1 = H): { same: number[]; of: number } {
  const ph = px.length / pw, same = SHIFTS.map(() => 0);
  let of = 0;
  for (let y = y0; y < y1; y++) for (let x = 0; x < W; x++) {
    const sx = col + x, sy = line + y;
    if (sx < 0 || sx >= pw || sy < 0 || sy >= ph || !px[sy * pw + sx]) continue;
    of++;
    SHIFTS.forEach((d, k) => { const fy = y + d; if (fy >= 0 && fy < H && frame[fy * W + x] === px[sy * pw + sx]) same[k]++; });
  }
  return { same, of };
}
// an image's pixels in the frame with its top-left at the frame's (x, row), for each shift of lines
const imageAt = (frame: Uint32Array, img: SpriteImage, x: number, row: number) => agree(frame, img.rgba, img.w, -x, -row, Math.max(0, row), Math.min(H, row + img.h));
const only = (a: { same: number[]; of: number }, shift: number, part = 0.97) =>
  a.of > 0 && a.same.every((n, k) => (SHIFTS[k] === shift ? n >= a.of * part : n < a.of * part));
const list = (a: { same: number[]; of: number }) => `${SHIFTS.map((d, k) => `${d > 0 ? '+' : ''}${d}: ${a.same[k]}`).join(', ')} of ${a.of}`;

// ---- a level: 105 as the game plays it ----
{
  // (sprites that keep their look and, once on the ground, their place, in sight where Mario starts: a message box
  // and a goal sphere in the air, a P-switch and a springboard dropped onto the ground)
  const PLACED = [[0xb9, 8, 20], [0x4a, 10, 17], [0x3e, 5, 22], [0x2f, 3, 20]];
  const n = 0x105, lv = cloneLevel(loadLevel(rom, n)), emu = new LevelEmulator(rom);
  lv.sprites = PLACED.map(([num, x, y]) => ({ uid: newUid(), num, x, y, extra: 0 }));
  const nums = PLACED.map((p) => p[0]);
  const images = captureSprites(emu, { number: n, header: lv.header, spriteHeader: lv.spriteHeader, bgPointer: 0xffd900 }, nums);
  const r = emu.load(n, { ...levelOverride(rom, lv), sprites: serializeLevelSprites(rom, lv) }), li = renderLevel(rom, r, lv.header.mode, lv.header.screens);
  const s = emu.snes, w = s.wram, ppu = new PPU(s);
  s.ppu = ppu;
  for (let g = 0; w[RAM.gameMode] !== GM.level && g < 200; g++) s.runFrame();
  // (frames of the level standing; a sprite's image is one moment of its animation: the frames in which the game
  // shows that one are those the lines are read from)
  const seen = new Map<number, { frames: number; rows: Set<number>; text: string }>();
  let layers = 0, layersOk = 0, layerText = '';
  for (let f = 0; f < 90; f++) {
    // (a frame shows what the game's frame before it left: the scroll and the OAM its NMI takes over)
    const cx = cameraX(w), cy = cameraY(w);
    const at = Array.from({ length: SPRITE_SLOTS }, (_, i) => ({ on: w[SPR.status + i] >= 8, num: w[SPR.num + i], x: spriteX(w, i), y: spriteY(w, i) }));
    const lit = (s.ppuRegs[0x00] & 0x8f) === 0x0f;
    s.runFrame();
    // layer 1 (below the status bar): the frame's row y is its line cy + y + 1
    if (lit && (s.ppuRegs[0x00] & 0x8f) === 0x0f) { // (once the level has faded in)
      const l1 = agree(ppu.frame, li.layer1, li.width, cx, cy + 1, 48, H - 2);
      layers++;
      if (only(l1, 0, 0.95)) layersOk++; // (but for the tiles the game animates)
      layerText = list(l1);
    }
    for (let i = 0; i < SPRITE_SLOTS; i++) {
      const sp = at[i], img = sp.on ? images.get(sp.num) : undefined;
      if (!img) continue;
      // the image on the map as the level view draws it – its top-left at the sprite's position + (ox, oy) – and that
      // line's row in the frame
      const mx = sp.x + img.ox, my = sp.y + img.oy;
      const a = imageAt(ppu.frame, img, mx - cx, my - cy - 1);
      const best = Math.max(...a.same);
      if (a.of < 40 || best < a.of * 0.95) continue; // (still falling to the ground, or another moment of its animation)
      const e = seen.get(sp.num) ?? { frames: 0, rows: new Set<number>(), text: '' };
      e.frames++;
      SHIFTS.forEach((d, k) => { if (a.same[k] === best) e.rows.add(d); });
      e.text = list(a);
      seen.set(sp.num, e);
    }
  }
  check(layers > 60 && layersOk === layers, `level 105, ${layers} frames: the frame's row y is layer 1's line camera + y + 1 as the editor draws it (pixels the same by lines off: ${layerText})`);
  check(nums.every((k) => seen.has(k)), `the sprites placed, each shown by the game as the editor's image has it: ${[...seen].map(([k, e]) => `${hx(k)} in ${e.frames} frames`).join(', ')}`);
  for (const [k, e] of seen) check(e.rows.size === 1 && e.rows.has(0), `sprite ${hx(k)}: its image's lines are the frame's rows where the level view puts it on layer 1 (pixels the same by lines off: ${e.text})`);
}

// ---- the overworld: the main map, each of its sprites with the camera on it ----
{
  const loads = new OverworldLoads(new OverworldEmulator(rom), 4);
  const views = owSpriteImages(loads, 0, 0), sprites = readOwSprites(rom);
  const r = loads.get(0, 0), map = drawOwMap(rom, r, 0, gameL1(r), gameL2(r));
  let shown = 0;
  views.forEach((v, k) => {
    const img = v.image;
    if (!img) return;
    // the game's frame as the image was taken: the map loaded, Mario (the camera) on the sprite, the same frames on
    loads.restore(0, 0);
    const s = loads.emu.snes, w = s.wram, ppu = new PPU(s);
    for (let o = 0; o < OW_SPRITE_SLOTS; o++) if (o !== k) w[RAM.owSpriteNum + 3 + o] = 0; // (alone, as its image was taken)
    set16(w, RAM.owPlayerX, sprites[k].x); set16(w, RAM.owPlayerY, sprites[k].y);
    s.ppu = ppu;
    for (let f = 0; f < 2; f++) s.runFrame();
    // (the frame shows the scroll the game's frame before it left)
    const cx = getS16(w, RAM.layer1X), cy = getS16(w, RAM.layer1Y);
    s.runFrame();
    s.ppu = null;
    const a = imageAt(ppu.frame, img, img.ox - cx, img.oy - cy - 1);
    if (a.of < 40 || Math.max(...a.same) < a.of * 0.95) return; // (not in sight there, or behind Mario)
    shown++;
    const m = agree(ppu.frame, map, 512, cx, cy + 1, 40, 200);
    check(m.same[2] > m.of * 0.8 && m.same.every((n2, i) => i === 2 || n2 < m.same[2] * 0.85) && only(a, 0, 0.95), // (the map but for Mario and the animated water)
      `overworld sprite slot ${k} (${hx(sprites[k].num)}): the map's lines and the image's are the frame's rows as the overworld view draws them (map: ${list(m)}; image: ${list(a)})`);
  });
  check(shown >= 3, `${shown} of the main map's sprites compared`);
}

console.log(bad ? `\n${bad} FAILED` : '\nall ok');
process.exit(bad ? 1 : 0);
