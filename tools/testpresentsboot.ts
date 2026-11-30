// The boot and Nintendo Presents' picture (#581; levelemu.ts boot, presentspicture.ts): the boot runs through the
// screen and reads the picture, of which nothing is left in the machine on the title screen – so none of the picture's
// reads are the boot's.
// - the machine on the title screen is the same with any picture: other colours, another tilemap, other files in one,
//   three, six slots; with each of the seven slots loaded it comes a frame later, the game's state the same
// - a stroke, a colour, a file chosen for a slot, a pixel drawn in a slot's file, a whole other picture: the boot
//   snapshot holds, and every result kept on top of it, whatever it shows
// - the timing and the sound are not the boot's either: the machine on the title screen is the same with any of them
//   but for its clock (the frames the screen took), the snapshot holds and every result kept on top of it; so the
//   overworld's emulator's own way to the title screen
// - a file of a slot that the title screen's level has in a slot too is read by the title screen's load: a pixel
//   drawn in it makes the snapshot stale, as with any file the title screen shows
import { Rom } from '../src/core/rom.ts';
import { LevelEmulator, titleScreenLevel } from '../src/core/levelemu.ts';
import { holds, record } from '../src/core/romdeps.ts';
import { OverworldEmulator } from '../src/core/overworld.ts';
import type { Shows } from '../src/core/bootsnapshot.ts';
import type { SnesState } from '../src/core/snes.ts';
import { emptyPicture, presentsPicture, writePicture, pictureTile, picturePlaces, PIC, PICTURE_COLS, PICTURE_ROWS, PICTURE_COLOURS, PICTURE_SLOTS, SLOT_BYTES, SLOT_TILES,
  SOUND_PORTS, MAX_TIME, MAX_FADE, type PresentsPicture } from '../src/core/presentspicture.ts';
import { changePicture } from '../src/core/presentsedit.ts';
import { importGfxFile, gfxBytes } from '../src/core/gfxfiles.ts';
import { assignSlot } from '../src/core/gfxslots.ts';
import { editorImage } from './fixture.ts';

let bad = 0;
const check = (ok: boolean, what: string) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) bad++; };
const base = await editorImage();
const CELLS = PICTURE_COLS * PICTURE_ROWS;
const CLOCK_PARTS = ['frame', 'lineAt', 'cpu.cycles']; // a machine's clock

// the parts of two machines that differ
function differing(a: SnesState, b: SnesState): string[] {
  const same = (x: unknown, y: unknown): boolean => {
    if (ArrayBuffer.isView(x) && ArrayBuffer.isView(y)) {
      const p = x as unknown as ArrayLike<number>, q = y as unknown as ArrayLike<number>;
      if (p.length !== q.length) return false;
      for (let i = 0; i < p.length; i++) if (p[i] !== q[i]) return false;
      return true;
    }
    return JSON.stringify(x) === JSON.stringify(y);
  };
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !same(a[k], b[k]));
}
// a graphics file of its own pattern, imported
function file(rom: Rom, num: number, seed: number): void {
  const d = new Uint8Array(SLOT_BYTES);
  for (let i = 0; i < d.length; i++) d[i] = (i * (seed + 3) * 13 + (i >> 5) * 7 + seed) & 0xff;
  importGfxFile(rom, num, d);
}
// a picture of files in its first n slots (imported), every colour and entry its own
function picture(rom: Rom, n: number, seed: number): PresentsPicture {
  const pic = emptyPicture(presentsPicture(rom).time);
  for (let k = 0; k < n; k++) { file(rom, 0x90 + k, seed + k); pic.slots[k] = 0x90 + k; }
  for (let i = 0; i < PICTURE_COLOURS; i++) pic.palette[i] = (i * 0x0421 * (seed + 1) + 0x1234) & 0x7fff;
  for (let i = 0; i < CELLS; i++) pic.tilemap[i] = pictureTile((i + seed) % n, (i * 5 + seed) % SLOT_TILES) | (((i + seed) % 8) << PIC.paletteShift) | (i % 7 === 0 ? PIC.flipX : 0) | (i % 13 === 0 ? PIC.priority : 0);
  return pic;
}

// ---- the machine on the title screen with any picture ----
const first = new LevelEmulator(new Rom(base.slice())).bootState();
{
  for (const n of [1, 3, 6]) {
    const rom = new Rom(base.slice());
    writePicture(rom, picture(rom, n, n));
    const d = differing(first, new LevelEmulator(rom).bootState());
    check(d.length === 0, `a picture of other files in ${n} slot${n === 1 ? '' : 's'}, other colours and entries: the machine on the title screen is the one with the game's logo${d.length ? ` – differing: ${d.join(', ')}` : ''}`);
  }
  // each of the seven slots loaded: the screen comes a frame later (presentspicture.ts) – the machine's clock is a
  // frame on, at the same place in its frame; everything else is the same
  const rom = new Rom(base.slice());
  writePicture(rom, picture(rom, PICTURE_SLOTS, 2));
  const st = new LevelEmulator(rom).bootState(), d = differing(first, st), CLOCK = ['frame', 'lineAt', 'cpu.cycles'];
  const inFrame = (s: SnesState) => (s.lineAt as number) - (s['cpu.cycles'] as number);
  check(d.every((k) => CLOCK.includes(k)) && (st.frame as number) === (first.frame as number) + 1 && inFrame(st) === inFrame(first),
    `files in all ${PICTURE_SLOTS} slots: a frame later (${first.frame} → ${st.frame}), at the same place in the frame, the machine else the same${d.length ? ` – differing: ${d.join(', ')}` : ''}`);
}

// ---- the machine on the title screen with any timing and sound ----
// the screen's attributes changed: the machine's clock is other frames on (the screen's), at the same place in its
// frame; everything else is the same
const ATTRIBUTES: [string, (p: PresentsPicture) => void][] = [
  ['a longer time', (p) => { p.time += 30; }],
  ['the shortest time', (p) => { p.time = 1; }],
  ['the longest time and fades', (p) => { p.time = MAX_TIME; p.fadeIn = p.fadeOut = MAX_FADE; }],
  ['a fade in', (p) => { p.fadeIn = 20; }],
  ['a fade out', (p) => { p.fadeOut = 7; }],
  ['no sound effect', (p) => { p.sound = 'none'; }],
  ...SOUND_PORTS.map((port, k): [string, (p: PresentsPicture) => void] => [`a sound effect of port ${port}`, (p) => { p.sound = { port, num: 5 + k }; }]),
  ['no song', (p) => { p.song = 'none'; }],
  ['a song and a sound effect', (p) => { p.song = 3; p.sound = { port: '1DFC', num: 0x29 }; }],
];
{
  const CLOCK = CLOCK_PARTS, inFrame = (s: SnesState) => (s.lineAt as number) - (s['cpu.cycles'] as number);
  for (const [name, change] of ATTRIBUTES) {
    const rom = new Rom(base.slice());
    changePicture(rom, change);
    const st = new LevelEmulator(rom).bootState(), d = differing(first, st);
    check(d.every((k) => CLOCK.includes(k)) && inFrame(st) === inFrame(first),
      `${name}: the machine on the title screen is the same but for its clock (frame ${first.frame} → ${st.frame}, at the same place in the frame)${d.some((k) => !CLOCK.includes(k)) ? ` – differing: ${d.join(', ')}` : ''}`);
  }
}

// ---- a change of the picture keeps the boot snapshot and what is kept on top of it ----
const SHOWS: Shows[] = ['behaviour', 'picture', 'full picture', 'title screen'];
const EDITS: [string, (rom: Rom) => void][] = [
  ['a stroke', (rom) => { changePicture(rom, (p) => { p.tilemap[40] = pictureTile(0, 3) | PIC.flipX; }); }],
  ['a colour', (rom) => { changePicture(rom, (p) => { p.palette[5] ^= 0x1f; }); }],
  ['a pixel drawn in a slot\'s file', (rom) => { const n = presentsPicture(rom).slots[0], d = gfxBytes(rom, n)!.data; d[40] ^= 0xff; importGfxFile(rom, n, d); }],
  ['a file chosen for another slot', (rom) => { changePicture(rom, (p) => { p.slots[2] = p.slots[0]; p.tilemap[41] = pictureTile(2, 5); }); }],
  ['a whole other picture, of new files in six slots', (rom) => { writePicture(rom, picture(rom, 6, 4)); }],
  ...ATTRIBUTES.map(([name, change]): [string, (rom: Rom) => void] => [name, (rom) => { changePicture(rom, change); }]),
];
for (const [name, edit] of EDITS) {
  const rom = new Rom(base.slice()), emu = new LevelEmulator(rom), snap = emu.bootSnapshot();
  const results = SHOWS.map((shows) => emu.record(shows, () => emu.load(0x105)));
  const data = rom.data.slice();
  edit(rom);
  const changed = rom.data.some((b, i) => b !== data[i]);
  const kept = SHOWS.filter((_, k) => holds(rom, results[k]));
  check(changed && snap.holds(rom.data) && emu.bootSnapshot() === snap, `${name}: the boot snapshot holds, nothing is booted again`);
  check(kept.length === SHOWS.length, `${name}: a level's load kept as ${SHOWS.join(', ')} still holds (${kept.length} of ${SHOWS.length})`);
  const anew = differing(snap.state, new LevelEmulator(new Rom(rom.data.slice())).bootState());
  check(anew.every((k) => CLOCK_PARTS.includes(k)), `${name}: booted anew on that ROM, the machine is the kept one${anew.length ? ' but for its clock' : ''}`);
}
// the overworld's emulator runs to the title screen itself: the same there
for (const [name, edit] of EDITS) {
  const rom = new Rom(base.slice()), ow = new OverworldEmulator(rom);
  const r = record(rom, () => ow.load(0, 0), { cpu: ow.snes }), title = ow.titleState;
  edit(rom);
  check(holds(rom, r), `${name}: the overworld loaded still holds`);
  ow.load(0, 0);
  check(ow.titleState === title, `${name}: the overworld's emulator does not run to the title screen again`);
}

// ---- what the boot does depend on ----
{
  // a slot's file that the title screen's level shows too: the title screen's load reads it
  const rom = new Rom(base.slice()), title = titleScreenLevel(rom);
  check(title !== null, `the title screen's level: ${title?.toString(16)}`);
  const n = presentsPicture(rom).slots[0];
  assignSlot(rom, title!, 'FG3', n);
  const emu = new LevelEmulator(rom), snap = emu.bootSnapshot();
  const full = emu.record('full picture', () => emu.load(0x105)), beh = emu.record('behaviour', () => emu.load(0x105));
  const d = gfxBytes(rom, n)!.data;
  d[40] ^= 0xff;
  importGfxFile(rom, n, d);
  check(!snap.holds(rom.data), 'a pixel drawn in a slot\'s file that the title screen\'s level has in a slot: the snapshot is stale (the title screen\'s load read the file)');
  check(!holds(rom, full) && holds(rom, beh), 'and a full picture on top of it is dropped, behaviour kept – as with any graphics file the title screen shows');
  check(differing(snap.state, emu.bootState()).includes('vram'), 'booted again, the title screen\'s graphics are others');
}
{
  // where the picture's bytes lie: the palette and the tilemap in pages of their own, the patch's code before the data
  const rom = new Rom(base.slice()), at = picturePlaces(rom)!;
  check(at.own[0] % 256 === 0 && (at.own[1] - at.own[0]) % 256 === 0 && at.slots[1] - at.slots[0] === PICTURE_SLOTS * 2 && at.code[0] < at.code[1] && at.code[1] === at.slots[0],
    `the picture's places: the slots' words at ${at.slots[0].toString(16)}, palette and tilemap in ${(at.own[1] - at.own[0]) / 256} pages of their own, the patch's code ${at.code[1] - at.code[0]} bytes before the data`);
}

if (bad) { console.log(`${bad} failed`); process.exit(1); }
console.log('all passed');
