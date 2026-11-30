// Nintendo Presents' fields (presents.ts): the logo's OBJ with the ROM bytes the game reads their positions, tiles
// and properties from, the time, the colours and the graphics file – found by emulation (the clean game's addresses,
// here only to check); a field written and shown by the game; a logo the game computes has no fields. And what the page
// does with them: an OBJ moved with the OBJ sharing its byte, the properties' parts, the tile as the file's, the screen
// played for its time.
import { Rom, snesToPc } from '../src/core/rom.ts';
import { LevelEmulator } from '../src/core/levelemu.ts';
import { reachScreens, gameScreens } from '../src/core/pregame.ts';
import { learnPresents, presentsLogo, writePresentsValue, sharedFields, sharing, moveLogoObj, objProps, propsByte, fileTileOf, tileNumberOf, PresentsPlay } from '../src/core/presents.ts';
import { readGfx } from '../src/core/gfxfiles.ts';
import { editorImage } from './fixture.ts';

let bad = 0;
const check = (ok: boolean, what: string) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) bad++; };
const base = await editorImage();
const fresh = () => new Rom(base.slice());
const same = (a: ArrayLike<number>, b: ArrayLike<number>) => a.length === b.length && Array.from(a).every((x, i) => x === b[i]);
const hex = (n: number) => n.toString(16);

{
  const rom = fresh(), emu = new LevelEmulator(rom), screens = reachScreens(emu), pr = screens.find((s) => s.id === 'presents')!;
  const t0 = Date.now(), logo = learnPresents(emu, pr), ms = Date.now() - t0;
  check(logo.objs.length === 4 && logo.objs.every((o) => o.big), `the logo's four OBJ, 16x16 (${ms} ms)`);
  check(same(logo.objs.map((o) => o.x.value), [0x60, 0x70, 0x80, 0x90]) && same(logo.objs.map((o) => o.x.at), [0, 1, 2, 3].map((i) => snesToPc(0x009389) + i)), 'their X positions, read from $009389');
  check(same(logo.objs.map((o) => o.tile.value), [2, 4, 6, 8]) && same(logo.objs.map((o) => o.tile.at), [0, 1, 2, 3].map((i) => snesToPc(0x00938d) + i)), 'their tiles, read from $00938D');
  check(logo.objs.every((o) => o.y.value === 0x70 && o.y.at === snesToPc(0x0093a5)), 'their Y position, one byte at $0093A5');
  check(logo.objs.every((o) => o.props.value === 0x30 && o.props.at === snesToPc(0x0093b0)), 'their properties, one byte at $0093B0');
  check(sharedFields(logo.objs, (o) => o.y).length === 1 && sharedFields(logo.objs, (o) => o.x).length === 4 && same(sharedFields(logo.objs, (o) => o.y)[0].objs, [1, 2, 3, 4]), 'Y is one field of all four, X one of each');
  check(logo.time?.value === 0x40 && logo.time.at === snesToPc(0x0093c6), `the time: $40 frames, read from $0093C6 (${logo.time ? `${hex(logo.time.value)} at pc ${hex(logo.time.at)}` : 'none'})`);
  console.log(`  (colours: ${logo.colours.map((c) => `${hex(c.index)}=${hex(c.value)}@${c.at < 0 ? '-' : hex(c.at)}`).join(' ')})`);
  // (the ROM map's colours at $00B280 are palette 8's colours 2–7; the logo's pixels use colour 1 only – the white the
  // game's palette load gives colour 1 of every palette, an operand in its code)
  const c0 = logo.colours[0];
  check(logo.colours.length === 1 && c0.index === 0x81 && c0.value === 0x7fff && c0.at >= 0 && c0.shared >= 7 && (rom.data[c0.at] | (rom.data[c0.at + 1] << 8)) === 0x7fff,
    `the logo's one colour: CGRAM $81, the white ${c0?.shared} other entries are loaded from too`);
  check(logo.gfx?.file === 0 && logo.gfx.tile === 2, `its graphics file: GFX00, the first OBJ at its tile 2 (${logo.gfx ? `${hex(logo.gfx.file)}, tile ${hex(logo.gfx.tile)}` : 'none'})`);
  check(emu.snes.hook === null && !emu.snes.taintOn && same(rom.data, base), 'the emulator left without a hook or source tracking, the ROM as it was');

  // the page's logic
  {
    const o = logo.objs, f = readGfx(rom, logo.gfx!.file);
    check(o.every((t) => t.size === 16 && t.pix.length === 256) && o.every((t, k) => t.pix.every((p, i) => p === f.pix[(fileTileOf(logo, t) + ((i >> 4) >> 3) * 16 + ((i & 15) >> 3)) * 64 + ((i >> 4) & 7) * 8 + (i & 7)]) && fileTileOf(logo, t) === [2, 4, 6, 8][k]),
      'each OBJ\'s pixels are the file\'s, its tile the file\'s tile 2, 4, 6, 8');
    const g = logo.gfx!, asFile = Array.from({ length: f.tiles }, (_, k) => k).filter((k) => g.pix.subarray(k * 64, k * 64 + 64).every((q, i) => q === f.pix[k * 64 + i])).length;
    check(g.first === 0 && g.count === f.tiles && g.pix.length === f.pix.length && asFile > f.tiles - 8 && asFile < f.tiles,
      `the whole file has tile numbers; VRAM has ${asFile} of its ${f.tiles} tiles as the file, the others as the game wrote them`);
    check(tileNumberOf(logo, o[1], 0x20) === 0x20 && tileNumberOf(logo, o[1], f.tiles) === -1 && fileTileOf(logo, { ...o[1], props: { value: o[1].props.value | 1, at: -1 } }) === -1,
      'a tile of the file is a tile number; none past the file, none on the other page');
    check(same(sharing(o, 2, (t) => t.y), [0, 1, 2, 3]) && same(sharing(o, 2, (t) => t.x), [2]), 'tile 3 shares its Y with all, its X with none');
    const m = moveLogoObj(logo, 2, 5, -3);
    check(m.dx === 5 && m.dy === -3 && same(m.x, [2]) && same(m.y, [0, 1, 2, 3]) && m.writes.length === 2
      && m.writes.some((w) => w.field === o[2].x && w.value === 0x85) && m.writes.some((w) => w.field === o[2].y && w.value === 0x6d), 'tile 3 moved by (5, -3): its X and the one Y written, all four move in Y');
    const far = moveLogoObj(logo, 0, -500, 500), none = moveLogoObj(logo, 0, 0, 0);
    check(far.writes.find((w) => w.field === o[0].x)?.value === 0 && far.writes.find((w) => w.field === o[0].y)?.value === 224 - 16 && far.dx === -0x60 && far.dy === 208 - 0x70, 'moved past the screen: kept on it');
    check(!none.writes.length, 'not moved: nothing written');
    const off: typeof logo = { ...logo, objs: o.map((t, k) => (k ? t : { ...t, y: { value: 230, at: 5 } })) };
    // (its Y a byte of its own here)
    check(!moveLogoObj(off, 0, 0, 4).writes.length && moveLogoObj(off, 0, 0, -4).writes[0]?.value === 226, 'an OBJ below the screen is not moved further off, but back');
    const p = objProps(0x30);
    check(!p.flipX && !p.flipY && p.priority === 3 && p.palette === 0 && p.page === 0 && propsByte({ ...p, flipX: true, palette: 5 }) === 0x7a
      && Array.from({ length: 256 }, (_, v) => v).every((v) => propsByte(objProps(v)) === v), 'the properties\' parts: $30 is priority 3, palette 0; every byte back as it was');
    // played: every frame from power-on, as many in the game mode as the game shows it
    const play = new PresentsPlay(emu, pr);
    let lit = 0;
    while (play.frame()) if (play.ppu.frame.some((c) => (c & 0xffffff) === 0xffffff)) lit++;
    check(play.ended && play.shown > logo.time!.value && play.frames > play.shown && lit >= logo.time!.value && !play.frame(), `played: ${play.frames} frames, ${play.shown} on the screen, the logo white in ${lit}`);
    check(same(rom.data, base), 'the play left the ROM as it was');
  }

  // fields written: the game shows them
  writePresentsValue(rom, logo.objs[0].x, 0x20);
  writePresentsValue(rom, logo.time!, 0x18);
  writePresentsValue(rom, logo.colours[0], 0x7c1f, 2);
  const again = gameScreens(emu), pr2 = again.find((s) => s.id === 'presents')!, logo2 = presentsLogo(emu, pr2);
  check(logo2.objs[0].x.value === 0x20 && (pr2.state.oam as Uint8Array)[logo.objs[0].index * 4] === 0x20, 'X written: the first OBJ is there');
  check(logo2.time?.value === 0x18 && logo2.time.at === logo.time!.at && pr2.path!.pad.length <= pr.path!.pad.length, 'the time written: learned again as written');
  check(logo2.colours[0].value === 0x7c1f && logo2.colours[0].at === logo.colours[0].at, 'a colour written: the logo shows it');
  check(presentsLogo(emu, pr2) === logo2, 'kept: asked again, the same');
  // the time is the play's: shorter by what was taken off
  {
    const run = (p: PresentsPlay) => { while (p.frame()); return p.shown; };
    const before = run(new PresentsPlay(new LevelEmulator(fresh()), pr)), after = run(new PresentsPlay(emu, pr2));
    check(before - after === 0x40 - 0x18, `the time written: the play is ${before - after} frames shorter`);
  }
  let no = '';
  try { writePresentsValue(rom, { value: 1, at: -1 }, 2); } catch (e) { no = String(e); }
  check(!!no, 'a value the game computes is not written');
}

// a logo whose X positions the game computes (the table's read replaced: TXA : ASL ×4 → 0, $10, $20, $30): shown,
// no X fields; the other fields stay
{
  const rom = fresh(), d = rom.data, pat = [0xbd, 0x89, 0x93]; // LDA $9389,X
  let at = -1;
  for (let o = snesToPc(0x009390); o < snesToPc(0x0093c0) && at < 0; o++) if (pat.every((b, i) => d[o + i] === b)) at = o;
  rom.writeAt(at, Uint8Array.from([0x8a, 0x0a, 0x0a])); // TXA : ASL : ASL (0, 4, 8, 12)
  const emu = new LevelEmulator(rom), pr = reachScreens(emu).find((s) => s.id === 'presents');
  const logo = pr ? learnPresents(emu, pr) : null;
  const mv = logo ? moveLogoObj(logo, 1, 7, 7) : null;
  check(!!mv && mv.dx === 0 && !mv.x.length && mv.dy === 7 && mv.writes.length === 1, 'such an OBJ moved: only in Y');
  check(at >= 0 && !!logo && logo.objs.length === 4 && same(logo.objs.map((o) => o.x.value), [0, 4, 8, 12]) && logo.objs.every((o) => o.x.at < 0 && o.tile.at >= 0),
    `positions the game computes: shown, no fields (${logo?.objs.map((o) => o.x.value).join(', ')})`);
}

if (bad) { console.log(`${bad} FAILED`); process.exit(1); }
console.log('all ok');
