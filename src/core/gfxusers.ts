// Who uses a graphics file – the one place that says it (#584): the graphics workspace's "unused" and "Used by", the
// file chooser of a slot, what a picture of Nintendo Presents leaves behind (presentsedit.ts) and whether a file may be
// removed all ask here.
// What the editor knows of a file's users is where a file's number is stored as data:
// - the graphics slots of every level (gfxslots.ts): of a level with data of its own every slot, the defaults of its
//   tileset and sprite set among them; of another level number only a slot given a file (its defaults are the level's
//   it has its data from);
// - the graphics slots of every submap (submapgfx.ts);
// - the files a package brought (pkgreg.ts): removed with the package;
// - the slots of Nintendo Presents' picture (presentspicture.ts).
// What it does not know: code that loads a file by its number (a patch's, a custom sprite's). So a file without a user
// here is "not known to be used", never "unused" for certain: it is removed only where the user says so, in a ROM edit
// that undo takes back (removeUnusedGfx). The game's own files (00–31) are the game's: never removed.

import type { Rom } from './rom.ts';
import type { PrimaryHeader } from './level.ts';
import { usedLevels, savedHeader, type GfxUser } from './levelusage.ts';
import { levelSlots } from './gfxslots.ts';
import { submapSlots } from './submapgfx.ts';
import { listPackages } from './pkgreg.ts';
import { presentsPicture, picturePlaces } from './presentspicture.ts';
import { gfxEntry, gfxHex, GFX_NONE, GFX_FILES, VANILLA_GFX, SUBMAPS, LEVEL_GFX_ENTRIES } from './patches.ts';
import { removeGfx } from './gfxfiles.ts';
import { gfxUserName, setGfxNames } from './gfxnames.ts';
import { MAP_NAMES } from './overworld.ts';

export type { GfxUser };
export interface GfxUsers {
  levels: GfxUser[]; // the levels with the file in a slot, and the slots
  submaps: { map: number; slots: string[] }[]; // the submaps, the same
  packages: string[]; // the packages that brought it (their names)
  picture: number[]; // the slots of Nintendo Presents' picture it is in (0: the first)
}
const NONE: GfxUsers = { levels: [], submaps: [], packages: [], picture: [] };

// Every file's known users (a file without any has no entry: usersOf). `header`: a level's header when not the saved
// one (the open level's as edited: its tileset and sprite set say its defaults).
export function gfxUsers(rom: Rom, header: (n: number) => PrimaryHeader = (n) => savedHeader(rom, n)): Map<number, GfxUsers> {
  const m = new Map<number, GfxUsers>();
  const of = (file: number): GfxUsers => {
    let u = m.get(file);
    if (!u) m.set(file, (u = { levels: [], submaps: [], packages: [], picture: [] }));
    return u;
  };
  const own = new Set(usedLevels(rom));
  for (let n = 0; n < LEVEL_GFX_ENTRIES; n++) {
    let hd;
    try { hd = header(n); } catch { continue; }
    for (const s of levelSlots(rom, n, hd)) {
      if (s.file === 0xff || (!s.custom && !own.has(n))) continue;
      const l = of(s.file).levels, u = l.find((x) => x.level === n);
      if (u) u.slots.push(s.name); else l.push({ level: n, slots: [s.name] });
    }
  }
  for (let map = 0; map < SUBMAPS; map++) {
    for (const s of submapSlots(rom, map)) {
      if (s.file === 0xff) continue;
      const l = of(s.file).submaps, u = l.find((x) => x.map === map);
      if (u) u.slots.push(s.name); else l.push({ map, slots: [s.name] });
    }
  }
  for (const p of listPackages(rom)) for (const n of p.gfx) of(n).packages.push(p.name);
  if (picturePlaces(rom)) presentsPicture(rom).slots.forEach((n, k) => { if (n !== GFX_NONE) of(n).picture.push(k); });
  return m;
}
// a file's users among `users` (none: empty lists)
export const usersOf = (users: Map<number, GfxUsers>, num: number): GfxUsers => users.get(num) ?? NONE;

// what is left out of a file's users: Nintendo Presents' picture (asked for the picture itself: who else uses a file)
export interface UsersBut { picture?: boolean }
// whether anything is known to use the file
export function hasUsers(u: GfxUsers, but: UsersBut = {}): boolean {
  return u.levels.length + u.submaps.length + u.packages.length + (but.picture ? 0 : u.picture.length) > 0;
}

const hex3 = (n: number) => n.toString(16).toUpperCase().padStart(3, '0');
const pictureWords = (slots: number[]) => `Nintendo Presents' picture (slot${slots.length > 1 ? 's' : ''} ${slots.map((k) => k + 1).join(', ')})`;
// The users in words, each with its slots: "level 105 (FG3)", "submap 2 (FG2)", "the package “…”", "Nintendo
// Presents' picture (slot 1)".
export function userWords(u: GfxUsers, but: UsersBut = {}): string[] {
  return [
    ...u.levels.map((x) => `level ${hex3(x.level)} (${x.slots.join(', ')})`),
    ...u.submaps.map((x) => `submap ${x.map} (${x.slots.join(', ')})`),
    ...u.packages.map((p) => `the package “${p}”`),
    ...(u.picture.length && !but.picture ? [pictureWords(u.picture)] : []),
  ];
}
// The users in a line, the levels counted with the first few named ("3 levels: 105 106 107 · Yoshi's Island ·
// Nintendo Presents"); none: "no known user".
export const NO_KNOWN_USER = 'no known user';
export function usersLine(u: GfxUsers): string {
  const parts: string[] = [], n = u.levels.length;
  if (n) parts.push(`${n} level${n > 1 ? 's' : ''}: ${u.levels.slice(0, 4).map((x) => hex3(x.level)).join(' ')}${n > 4 ? ' …' : ''}`);
  if (u.submaps.length) parts.push(u.submaps.length === SUBMAPS ? 'every submap' : u.submaps.map((x) => MAP_NAMES[x.map] ?? `submap ${x.map}`).join(', '));
  for (const p of u.packages) parts.push(`package “${p}”`);
  if (u.picture.length) parts.push('Nintendo Presents');
  return parts.join(' · ') || NO_KNOWN_USER;
}

// a file that can be removed at all: one in the ROM that is not the game's (the Anim graphics are not files of these
// numbers: gfxfiles.ts)
export const ownGfxFile = (rom: Rom, num: number): boolean => num >= VANILLA_GFX && num < GFX_FILES && num !== GFX_NONE && !!gfxEntry(rom, num);
// The files in the ROM, not the game's, that nothing is known to use.
export function unusedGfx(rom: Rom, users: Map<number, GfxUsers> = gfxUsers(rom)): number[] {
  const out: number[] = [];
  for (let i = VANILLA_GFX; i < GFX_FILES; i++) if (ownGfxFile(rom, i) && !hasUsers(usersOf(users, i))) out.push(i);
  return out;
}

// The files removed from the ROM (with the names the user gave them), their places and numbers free. Who uses them is
// not asked here.
export function removeGfxFiles(rom: Rom, files: number[]): void {
  const named = files.filter((n) => gfxUserName(rom, n) !== null);
  if (named.length) setGfxNames(rom, new Map(named.map((n) => [n, null])));
  for (const n of files) removeGfx(rom, n);
}
// A file nothing is known to use removed, for one ROM edit. Throws for a file with a known user (naming them), for
// the game's own and where there is none.
export function removeUnusedGfx(rom: Rom, num: number): void {
  if (num < VANILLA_GFX) throw new Error(`Graphics file ${gfxHex(num)} is the game's own`);
  if (!ownGfxFile(rom, num)) throw new Error(`There is no graphics file ${gfxHex(num)}`);
  const words = userWords(usersOf(gfxUsers(rom), num));
  if (words.length) throw new Error(`Graphics file ${gfxHex(num)} is used by ${words.join(', ')}`);
  removeGfxFiles(rom, [num]);
}
