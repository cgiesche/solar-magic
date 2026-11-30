// Who uses a graphics file (core/gfxusers.ts, #584): the levels' and the submaps' graphics slots, the packages and
// Nintendo Presents' picture, said from one place – the graphics workspace's "unused" and its file chooser, what a
// picture leaves behind (presentsedit.ts) and what may be removed.
// - a level's slots: the defaults of a level with data of its own, only a given file of another level number
// - a file only a submap has, only the picture has (the logo's file in every ROM), only a package brought: used
// - the words and the line said of a file's users
// - the files nothing is known to use; one removed (with its name), a used one and the game's refused
// - the picture's own question – who else uses a file – is the same list without the picture
import { Rom } from '../src/core/rom.ts';
import { gfxUsers, usersOf, hasUsers, userWords, usersLine, unusedGfx, ownGfxFile, removeUnusedGfx, NO_KNOWN_USER } from '../src/core/gfxusers.ts';
import { pictureFileUsers, pictureFilesLeft, changePicture } from '../src/core/presentsedit.ts';
import { presentsPicture } from '../src/core/presentspicture.ts';
import { importGfxFile, hasGfx } from '../src/core/gfxfiles.ts';
import { assignSlot } from '../src/core/gfxslots.ts';
import { assignSubmapSlot } from '../src/core/submapgfx.ts';
import { setGfxName, gfxUserName } from '../src/core/gfxnames.ts';
import { savePackage, removePackageRecord, emptyParts } from '../src/core/pkgreg.ts';
import { usedLevels, savedHeader } from '../src/core/levelusage.ts';
import { VANILLA_GFX, GFX_NONE, SUBMAPS } from '../src/core/patches.ts';
import { editorImage } from './fixture.ts';

let bad = 0;
const check = (ok: boolean, what: string) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) bad++; };
const rom = new Rom((await editorImage()).slice());
const file = (num: number, seed = num) => importGfxFile(rom, num, Uint8Array.from({ length: 0x1000 }, (_, i) => (i * 7 + seed) & 0xff));
const users = (num: number) => usersOf(gfxUsers(rom), num);

// ---- the ROM as opened ----
const logo = presentsPicture(rom).slots[0];
{
  const u = users(logo);
  check(u.picture.join() === '0' && !u.levels.length && !u.submaps.length && !u.packages.length && hasUsers(u) && !hasUsers(u, { picture: true }),
    `the logo's file ${logo.toString(16)} is used: by Nintendo Presents' picture, and by nothing else`);
  check(userWords(u).join() === 'Nintendo Presents\' picture (slot 1)' && usersLine(u) === 'Nintendo Presents', `in words: ${userWords(u).join()} – in a line: ${usersLine(u)}`);
  check(unusedGfx(rom).length === 0, `no file of the ROM as opened is without a known user (${unusedGfx(rom).map((n) => n.toString(16))})`);
  const own = new Set(usedLevels(rom)), g0 = users(0x00);
  check(g0.levels.length > 10 && g0.levels.every((x) => own.has(x.level)), `the game's GFX00 (a default of the sprite sets): ${g0.levels.length} levels, all with data of their own`);
  const all = gfxUsers(rom), ofMaps = [...all].filter(([, x]) => x.submaps.length), everywhere = ofMaps.find(([, x]) => x.submaps.length === SUBMAPS);
  check(ofMaps.length > 4 && ofMaps.every(([f]) => f < VANILLA_GFX) && !!everywhere && usersLine(everywhere[1]).includes('every submap'),
    `the submaps' defaults: ${ofMaps.length} of the game's files, ${everywhere?.[0].toString(16)} in every submap`);
}

// ---- levels ----
file(0x80); file(0x81); file(0x82); file(0x83); file(0x84);
{
  assignSlot(rom, 0x105, 'FG1', 0x80);
  assignSlot(rom, 0x105, 'BG1', 0x80);
  const u = users(0x80);
  check(u.levels.length === 1 && u.levels[0].level === 0x105 && u.levels[0].slots.join() === 'FG1,BG1', `a file in two slots of level 105: ${JSON.stringify(u.levels)}`);
  check(userWords(u).join() === 'level 105 (FG1, BG1)' && usersLine(u) === '1 level: 105', `${userWords(u).join()} – ${usersLine(u)}`);
  // a level number without data of its own: its defaults are not its own, a file given to one of its slots is
  const free = Array.from({ length: 0x200 }, (_, n) => n).find((n) => !usedLevels(rom).includes(n))!;
  const before = gfxUsers(rom);
  check([...before.values()].every((x) => x.levels.every((l) => l.level !== free)), `level ${free.toString(16)} has no data of its own: no file's user by its defaults`);
  assignSlot(rom, free, 'FG3', 0x81);
  check(users(0x81).levels.length === 1 && users(0x81).levels[0].level === free && users(0x81).levels[0].slots.join() === 'FG3', 'a file given to a slot of it: used by that level');
  // the open level's header as edited says its defaults
  const hd = savedHeader(rom, 0x105), other = gfxUsers(rom, (n) => (n === 0x105 ? { ...hd, tileset: (hd.tileset + 1) % 15 } : savedHeader(rom, n)));
  const slotsOf = (m: ReturnType<typeof gfxUsers>) => [...m].map(([f, x]) => `${f}:${x.levels.find((l) => l.level === 0x105)?.slots.join('+') ?? ''}`).join();
  check(slotsOf(other) !== slotsOf(gfxUsers(rom)), 'the open level\'s header as edited: its defaults by that tileset');
}

// ---- a submap, a package, the picture ----
{
  assignSubmapSlot(rom, 2, 'FG2', 0x82);
  const u = users(0x82);
  check(!u.levels.length && u.submaps.length === 1 && u.submaps[0].map === 2 && u.submaps[0].slots.join() === 'FG2' && hasUsers(u), 'a file only a submap has in a slot is used');
  check(userWords(u).join() === 'submap 2 (FG2)' && usersLine(u) === 'Vanilla Dome', `${userWords(u).join()} – ${usersLine(u)}`);
  savePackage(rom, { ...emptyParts(), id: 'p1', name: 'Tiles', fileName: 'tiles.zip', added: '', gfx: [0x83] });
  check(users(0x83).packages.join() === 'Tiles' && userWords(users(0x83)).join() === 'the package “Tiles”' && usersLine(users(0x83)) === 'package “Tiles”', 'a file a package brought is used by the package');
  changePicture(rom, (p) => { p.slots[3] = 0x80; p.slots[5] = 0x80; });
  const both = users(0x80);
  check(both.picture.join() === '3,5' && userWords(both).join() === 'level 105 (FG1, BG1),Nintendo Presents\' picture (slots 4, 6)' && usersLine(both) === '1 level: 105 · Nintendo Presents',
    `a file of a level and of the picture: ${userWords(both).join('; ')} – ${usersLine(both)}`);
  // the picture's own question: who else
  check(pictureFileUsers(rom, 0x80).join() === 'level 105 (FG1, BG1)' && pictureFileUsers(rom, logo).length === 0, 'who else uses a file of the picture: the same users without the picture');
  const left = pictureFilesLeft(rom);
  check(left.free.join() === String(logo) && left.used.length === 1 && left.used[0].file === 0x80, 'what another picture would leave: the logo\'s file free, the level\'s file used');
  changePicture(rom, (p) => { p.slots[3] = GFX_NONE; p.slots[5] = GFX_NONE; });
}

// ---- nothing known to use it: marked, removable ----
{
  check(unusedGfx(rom).join() === String(0x84) && usersLine(users(0x84)) === NO_KNOWN_USER && !hasUsers(users(0x84)), `the files nothing is known to use: ${unusedGfx(rom).map((n) => n.toString(16))}`);
  setGfxName(rom, 0x84, 'Mistake');
  const gen = rom.gen;
  removeUnusedGfx(rom, 0x84);
  check(!hasGfx(rom, 0x84) && gfxUserName(rom, 0x84) === null && rom.gen > gen && !unusedGfx(rom).length, 'removed: the file and its name gone, its number free');
  check(!ownGfxFile(rom, 0x84) && ownGfxFile(rom, 0x80) && !ownGfxFile(rom, 0x00), 'what can be removed at all: a file in the ROM that is not the game\'s');
  const refused = (num: number): string => { const d = rom.data.slice(); try { removeUnusedGfx(rom, num); return ''; } catch (e) { return rom.data.every((b, i) => b === d[i]) ? String(e instanceof Error ? e.message : e) : 'changed the ROM'; } };
  check(/level 105/.test(refused(0x80)), `a file a level uses is refused: ${refused(0x80)}`);
  check(/submap 2/.test(refused(0x82)) && /Tiles/.test(refused(0x83)) && /Nintendo Presents/.test(refused(logo)), `a submap's, a package's and the picture's too: ${refused(0x82)}; ${refused(0x83)}; ${refused(logo)}`);
  check(/the game's own/.test(refused(0x00)) && /the game's own/.test(refused(VANILLA_GFX - 1)) && /no graphics file/.test(refused(0x84)), `the game's own and a number without a file: ${refused(0x00)}; ${refused(0x84)}`);
  // without its users a file is free to go
  removePackageRecord(rom, 'p1');
  assignSubmapSlot(rom, 2, 'FG2', 0xff);
  check(unusedGfx(rom).join() === [0x82, 0x83].join(), 'the package removed from the registry, the submap\'s slot the default again: both files without a known user');
  removeUnusedGfx(rom, 0x82);
  check(!hasGfx(rom, 0x82) && hasGfx(rom, 0x83), 'and removed one by one');
}

if (bad) { console.log(`${bad} failed`); process.exit(1); }
console.log('all passed');
