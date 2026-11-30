// Nintendo Presents' picture on its page (presentspage.ts): the screen edited as a level's background is (CONTEXT.md
// "Picture"; the model: core/presentspicture.ts, what is done with it: core/presentsedit.ts). Every ROM has the
// picture – to begin with the game's logo.
//
// - The tilemap is painted on the screen's picture with a brush of its entries as every brush editor paints (ADR
//   0011, brushsurface.ts): a click or drag picks cells up, the right button paints, Esc cancels; a stroke is one ROM
//   edit when the mouse is released. The brush's tiles are chosen from the slots' tiles as the machine has them, with
//   palette, priority and flips (l3picker.ts, with 4bpp tiles).
// - The palette: presentspalette.ts.
// - The picture from an image file, chosen or dropped on the page: presentsimport.ts.
// - The slots: a graphics file chosen for each from the files that fit, as a level's (gfxgallery.ts), with the way
//   to the file in the graphics workspace – where the logo's tiles are drawn.
// - The timing (CONTEXT.md "Timing"): the fade in, the time and the fade out in frames, with the seconds beside, and
//   the game's own again.
// - The sound (CONTEXT.md "Sound"): a song and a sound effect, each the game's own, none, or one by its number (the
//   sound effect's in one of the sound driver's ports); heard where the screen is played.
// - "Reset to the game's logo": the picture the ROM began with again, one ROM edit.
//
// The picture shown is the emulated game's: the machine that shows the screen, with the ROM's picture put (while a
// stroke is painted or a colour dragged: with that). After a change of the picture's own bytes nothing is emulated
// again; after one of the screen's attributes – a time, a fade, the sound – the picture is the same and the game is
// run to the screen again once the changes pause (presentsedit.ts pictureChange; presentspage.ts).

import type { App } from './app.ts';
import { h, toast, modal, checkbox, select, hexStep } from './dom.ts';
import { loadMusicProject, romSongs, hasAmk, type MusicProject } from '../core/music.ts';
import type { LevelEmulator } from '../core/levelemu.ts';
import type { SnesState } from '../core/snes.ts';
import { presentsPicture, logoFile, gamePicture, fitsPictureSlot, slotPainted, slotsLoaded, sameSound, SOUND_PORTS, MAX_SOUND, MAX_FADE, MAX_TIME, PIC, PICTURE_COLS, PICTURE_ROWS, PICTURE_FIRST_TILE, PICTURE_TILES, PICTURE_SLOTS,
  SLOT_TILES, SLOT_BYTES, PICTURE_PATCH_NAME, type PresentsPicture, type PresentsSound, type PresentsSong, type SoundPort, type GameSound } from '../core/presentspicture.ts';
import { keptGameColours, keptGameSound, pictureView, pictureCellAt, pictureCellBox, stampPicture, pickPicture, blankPictureTile, changePicture, pictureChange, pictureMasks, type PictureMasks,
  pictureFiles, pictureFilesLeft, resetToLogo, type PictureView, type PictureBrush, type PictureFilesLeft } from '../core/presentsedit.ts';
import { gameScreenKind } from '../core/pregame.ts';
import { GFX_NONE, GFX_FILES, freeGfx, gfxHex } from '../core/patches.ts';
import { hasGfx, readGfx, createGfx } from '../core/gfxfiles.ts';
import { cgramToRGBA } from '../core/gfx.ts';
import { layer3WordText } from '../core/layer3map.ts';
import { layer3Picker } from './l3picker.ts';
import { fillPixels } from './pickerview.ts';
import { BrushSurface, PAINT_HINT, PAINT_TITLE } from './brushsurface.ts';
import { chooseFromGallery, type GalleryChoice } from './gfxgallery.ts';
import { gfxName } from './gfx/map16tab.ts';
import { PicturePalette } from './presentspalette.ts';
import { openPictureImport, isImageFile, PICTURE_IMAGE_ACCEPT } from './presentsimport.ts';
import { pickFile } from './platform.ts';

const SHEET = 128; // the tile sheet's width in pixels
const NEW_FILE = -2; // the gallery's "New ExGFX"
const FPS = 60; // the frames of a second, for a time said in seconds
const hex = (n: number, d = 2) => n.toString(16).toUpperCase().padStart(d, '0');
const message = (e: unknown) => String(e instanceof Error ? e.message : e);

export interface PictureHost {
  app: App;
  canvas: HTMLCanvasElement; // the screen's picture, which the page draws
  status: (text: string) => void;
  painting: () => boolean; // the picture is what the mouse works on now (nothing is played)
  draw: () => void; // the screen's picture changed (PictureEditor.view): to draw
  build: () => void; // the side panel to build again
}

export class PictureEditor {
  readonly surface: BrushSurface; // the page's canvas with the brush's frames
  readonly palette: PicturePalette;
  view: PictureView | null = null; // the screen as the game draws it (with what is being painted)
  pic: PresentsPicture | null = null; // the picture as in the ROM (null: no screen shown yet)
  private host: PictureHost;
  private emu: LevelEmulator | null = null;
  private state: SnesState | null = null; // the machine that shows the screen
  private gen = 0; // the ROM's generation `state` is shown for, and where the picture's bytes were then
  private masks: PictureMasks | null = null;
  private asks: GameSound | null = null; // what the game's own code asks the sound driver for, as of the machine shown
  private colours: number[] | null = null; // the colours the game writes itself, as of the machine shown
  entering = false; // a field of the panel has a value not yet written (typed, or the wheel still turning)
  private saved: Uint16Array | null = null; // the tilemap as written last (the ROM's, once its change is told)
  private map: Uint16Array | null = null; // the tilemap with the stroke being painted
  private live: Uint16Array | null = null; // the palette with a colour being dragged
  private brush: PictureBrush = { w: 1, h: 1, tiles: [PICTURE_FIRST_TILE] };
  private brushChosen = false; // (else: an empty tile, once the machine says which)
  private frame = 0; // the picture to draw at the next animation frame (painting)
  sheetPixels = 0; // the screen pixels per pixel the tile sheet is drawn at (0: none shown)

  constructor(host: PictureHost) {
    this.host = host;
    this.surface = new BrushSurface(host.canvas, {
      cells: { w: PICTURE_COLS, h: PICTURE_ROWS },
      cellAt: (px, py) => (this.map && this.view && host.painting() ? pictureCellAt(this.view, px, py) : null),
      box: (r) => (this.view ? pictureCellBox(this.view, r) : null),
      brush: () => this.brush,
      stamp: (x, y) => stampPicture(this.map!, this.brush, x, y),
      end: () => this.save(),
      cancel: () => { if (this.saved) { this.map = this.saved.slice(); this.redraw(); } },
      pick: (r) => { if (this.map) this.setBrush(pickPicture(this.map, r)); },
      changed: () => this.redraw(),
      moved: (c) => this.cellStatus(c),
    });
    this.palette = new PicturePalette({
      colour: (i) => this.pic?.palette[i] ?? 0,
      screen: () => this.view?.cgram ?? null,
      gameColours: () => (this.emu ? this.colours ??= keptGameColours(this.emu) : []),
      live: (changes) => { this.live = changes && this.pic ? this.pic.palette.slice() : null; if (changes && this.live) for (const [i, v] of changes) this.live[i] = v; this.redraw(); },
      write: (changes, what, key) => this.edit(what, (p) => { for (const [i, v] of changes) p.palette[i] = v & 0x7fff; }, key),
      build: () => host.build(),
    });
  }

  get painting(): boolean { return this.surface.painting; }

  // The screen as reached (`state`: the machine showing it): the ROM's picture.
  show(emu: LevelEmulator, state: SnesState): void {
    this.surface.drop();
    this.emu = emu;
    this.state = state;
    this.live = null;
    this.asks = this.colours = null;
    this.load(true);
  }
  // the ROM's picture, shown by the machine that shows the screen
  private load(all: boolean): void {
    const emu = this.emu!, rom = emu.rom;
    this.pic = presentsPicture(rom);
    this.saved = this.pic.tilemap.slice();
    if (all || !this.painting) this.map = this.saved.slice();
    this.gen = rom.gen;
    this.masks = pictureMasks(rom);
    this.view = pictureView(emu, this.state!, this.shown());
    if (!this.brushChosen) this.brush = { w: 1, h: 1, tiles: [this.blank()] };
  }
  // The ROM changed: whether only the picture's own bytes did ('picture') or they and the screen's attributes
  // ('attributes') – then the page is shown with the ROM's picture put into the machine it has, nothing emulated again
  // (a stroke being painted goes on); with the attributes changed that machine is the one before the change, and the
  // screen is to be reached again when there is time. Null: it is to be reached again now.
  romChanged(): 'picture' | 'attributes' | null {
    const emu = this.emu;
    if (!emu || !this.state || !this.masks || emu.rom !== this.host.app.rom) return null;
    const kind = pictureChange(emu, this.gen, this.masks);
    if (!kind) return null;
    this.live = null;
    this.load(false);
    return kind;
  }
  // what is being painted or dragged is dropped: the picture is the ROM's again (the page left, another tab, the play)
  leave(): void {
    const emu = this.emu, open = this.painting || !!this.live || !!this.frame;
    this.surface.drop();
    if (this.frame) { cancelAnimationFrame(this.frame); this.frame = 0; }
    if (this.saved) this.map = this.saved.slice();
    this.live = null;
    if (!open || !emu || !this.state || emu.rom !== this.host.app.rom) return;
    try { this.view = pictureView(emu, this.state, this.shown()); } catch { /* shown anew by who left */ }
  }
  private setBrush(b: PictureBrush): void {
    this.brush = b;
    this.brushChosen = true;
    this.host.build();
  }
  // Esc: a stroke or pick in progress cancelled; whether there was one
  key(e: KeyboardEvent): boolean {
    return this.surface.key(e);
  }

  // the picture to show: the ROM's with the stroke being painted and the colour being dragged
  private shown(): PresentsPicture | null {
    return this.pic ? { ...this.pic, tilemap: this.map ?? this.pic.tilemap, palette: this.live ?? this.pic.palette } : null;
  }
  // the screen drawn anew from the machine with the picture as shown (once per animation frame while painting)
  private redraw(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      if (!this.emu || !this.state) return;
      try { this.view = pictureView(this.emu, this.state, this.shown()); } catch (e) { toast(message(e), 'error'); }
      this.host.draw();
    });
  }
  // the tile "Erase" paints with
  private blank(): number {
    return this.view ? blankPictureTile(this.view.vram, this.view.charBase) : PICTURE_FIRST_TILE;
  }

  // ---- edits ----
  // a change of the picture: one ROM edit (shown when the ROM's change is told)
  private edit(what: string, change: (pic: PresentsPicture) => void, key: string | null = null): boolean {
    const emu = this.emu;
    if (!emu) return false;
    try { this.host.app.romEdit(`Nintendo Presents: ${what}`, () => { changePicture(emu.rom, change); }, { key }); return true; } catch (e) {
      toast(message(e), 'error');
      this.leave();
      this.redraw();
      this.host.build();
      return false;
    }
  }
  // the stroke saved
  private save(): void {
    const map = this.map, saved = this.saved;
    if (!map || !saved || map.every((e, i) => e === saved[i])) return;
    if (this.edit('picture painted', (p) => { p.tilemap.set(map); })) this.saved = map.slice();
  }
  // The picture from an image file (presentsimport.ts): the dialog that shows what the image becomes and writes it –
  // for the file given (one dropped on the page) or one chosen. Whether the file was taken: one that is no image is not.
  importImage(given?: File): boolean {
    const emu = this.emu, state = this.state, host = this.host;
    if (!emu || !state || emu.rom !== host.app.rom || (given && !isImageFile(given))) return false;
    this.leave();
    void (async () => {
      const file = given ?? await pickFile(PICTURE_IMAGE_ACCEPT);
      if (file && this.emu === emu && this.state === state) await openPictureImport({ app: host.app, emu }, file);
    })().catch((e) => toast(message(e), 'error'));
    return true;
  }
  private importButton(): HTMLElement {
    return h('button', { title: 'An image file (PNG and what else the browser reads, of any size) becomes the picture: a larger one fitted into the screen of 256×224, filling it or cut, as chosen; its colours reduced to 8 palettes of 15, its tiles written to new ExGFX files, shown before it is written. An image dropped on this page does the same.',
      onclick: () => { this.importImage(); } }, 'Picture from an image …');
  }
  // The picture the game's logo again: one ROM edit. Where the picture has graphics files that nothing else uses
  // (presentsedit.ts pictureFilesLeft), a dialog asks first whether they are removed with it – to begin with: yes.
  private reset(): void {
    const app = this.host.app, rom = app.rom, gen = rom.gen;
    const files = (n: number[]) => `${n.length === 1 ? 'file' : 'files'} ${n.map(gfxName).join(', ')}`;
    const run = (remove: boolean): boolean => {
      if (app.rom !== rom || rom.gen !== gen) { toast('The ROM changed meanwhile: the picture was not reset.', 'error'); return true; }
      try {
        let file = -1, made = false, removed: number[] = [];
        const had = pictureFiles(rom);
        app.romEdit('Nintendo Presents: reset to the game\'s logo', () => { ({ file, made, removed } = resetToLogo(rom, { remove })); });
        const gone = removed.filter((n) => n !== file), stay = had.filter((n) => n !== file && !removed.includes(n));
        toast(`Nintendo Presents shows the game's logo again, its tiles in ${gfxName(file)}${made ? ' (a new file)' : ''}.${gone.length ? ` Removed: ${gone.map(gfxName).join(', ')}.` : ''}${stay.length ? ` ${stay.map(gfxName).join(', ')} ${stay.length === 1 ? 'stays' : 'stay'} in the ROM, no longer in a slot.` : ''} Ctrl+Z undoes it.`);
      } catch (e) { toast(message(e), 'error'); return false; }
      return true;
    };
    let left: PictureFilesLeft;
    try { const logo = logoFile(rom); left = pictureFilesLeft(rom, logo === null ? [] : [logo]); } catch (e) { toast(message(e), 'error'); return; }
    if (!left.free.length) { run(false); return; }
    let remove = true;
    const one = left.free.length === 1;
    modal('Nintendo Presents: reset to the game\'s logo', h('div', { class: 'presents-import' },
      h('div', null, `The picture becomes the game's logo again – its tilemap, its palette and the logo's tiles in the first slot; the fades and the time stay. One ROM edit, undone as one.`),
      checkbox(`Remove the picture's graphics ${files(left.free)}, which nothing else uses`,
        `On: ${one ? 'this file is' : 'these files are'} removed from the ROM in the same edit – Ctrl+Z brings ${one ? 'it' : 'them'} back with the picture. Looked through for another use: every level's and submap's graphics slots and the packages; code of your own that loads a file by its number is not seen. Off: ${one ? 'it stays' : 'they stay'} in the ROM, no longer in a slot.`, remove, (on) => { remove = on; }),
      ...(left.used.length ? [h('ul', { class: 'presents-import-facts hint' }, left.used.map((u) => h('li', null, `${gfxName(u.file)} stays in the ROM: ${u.users.slice(0, 4).join(', ')}${u.users.length > 4 ? ` and ${u.users.length - 4} more` : ''} ${u.users.length === 1 ? 'uses' : 'use'} it.`)))] : [])),
      [{ label: 'Cancel' }, { label: 'Reset to the game\'s logo', primary: true, onClick: () => run(remove) }]);
  }

  // ---- the status bar ----
  // whose tile a tilemap entry's is, in words
  private tileOf(e: number): string {
    const t = e & PIC.tile, pic = this.pic;
    if (t < PICTURE_FIRST_TILE) return `tile ${hex(t)} of the game's sprite graphics, not the picture's`;
    const k = Math.floor((t - PICTURE_FIRST_TILE) / SLOT_TILES), n = pic?.slots[k] ?? GFX_NONE;
    return `slot ${k + 1}${n === GFX_NONE ? ' (no file: an empty tile)' : ` (${gfxName(n)})`} tile ${hex((t - PICTURE_FIRST_TILE) % SLOT_TILES)}`;
  }
  private cellStatus(c: { x: number; y: number } | null): void {
    if (!this.map || !this.host.painting()) return;
    if (!c) { this.host.status(PAINT_HINT); return; }
    const e = this.map[c.y * PICTURE_COLS + c.x];
    this.host.status(`Column ${c.x}, row ${c.y}: tile ${layer3WordText(e)} – ${this.tileOf(e)} – ${PAINT_HINT}`);
  }

  // ---- the side panel ----
  // a field whose value is written on its change: until then it is being entered (`entering`; a panel built anew has
  // none such)
  private entered(inp: HTMLInputElement): HTMLInputElement {
    inp.addEventListener('input', () => { this.entering = true; });
    for (const done of ['change', 'blur']) inp.addEventListener(done, () => { this.entering = false; });
    return inp;
  }
  private about(text: string): HTMLElement { return h('p', { class: 'hint game-screen-about' }, text); }
  // The section "Time": the fade in, the time and the fade out, each a number of frames with its seconds; a change is
  // one ROM edit, after which the game is run to the screen again (once the changes pause). With them `play`, the button that plays the
  // screen, and – where the timing is not the game's – the way back to it.
  private timeFields(pic: PresentsPicture, play: HTMLElement): HTMLElement[] {
    const field = (label: string, title: string, value: number, min: number, max: number, what: (v: number) => string, set: (p: PresentsPicture, v: number) => void, none = ''): HTMLElement => {
      const inp = h('input', { type: 'number', min, max, value: String(value), class: 'game-num' });
      const said = (v: number) => (v || !none ? `≈ ${(v / FPS).toFixed(1)} s` : none), hint = h('span', { class: 'hint' }, said(value));
      // (the seconds follow the value while it is typed or stepped; the ROM edit is the change)
      inp.addEventListener('input', () => { const v = Math.round(Number(inp.value)); if (inp.value.trim() !== '' && v >= min && v <= max) hint.textContent = said(v); });
      inp.addEventListener('change', () => {
        const v = Math.round(Number(inp.value));
        if (inp.value.trim() === '' || !(v >= min && v <= max)) { inp.value = String(value); hint.textContent = said(value); } else if (v !== value) this.edit(what(v), (p) => set(p, v));
      });
      return h('div', { class: 'prop game-field', title }, h('label', null, label), this.entered(inp), hint);
    };
    const frames = (v: number) => `${v} frame${v === 1 ? '' : 's'}`;
    const game = gamePicture(this.host.app.rom).time, own = pic.fadeIn !== 0 || pic.fadeOut !== 0 || pic.time !== game;
    return [
      field('Fade in', `The frames the screen takes from black to full brightness (0–${MAX_FADE}; 0: none – the screen is there at once, as in the game)`, pic.fadeIn, 0, MAX_FADE,
        (v) => (v ? `fade in ${frames(v)}` : 'no fade in'), (p, v) => { p.fadeIn = v; }, 'none'),
      field('Frames', `The frames the screen shows at full brightness, after the fade in (1–${MAX_TIME}; 60 frames are a second; the game's: ${game})`, pic.time, 1, MAX_TIME,
        (v) => `time ${frames(v)}`, (p, v) => { p.time = v; }),
      field('Fade out', `The frames the screen takes to black (0–${MAX_FADE}; 0: the game's own fade, a step of brightness every two frames)`, pic.fadeOut, 0, MAX_FADE,
        (v) => (v ? `fade out ${frames(v)}` : 'the game\'s fade out'), (p, v) => { p.fadeOut = v; }, 'the game\'s own'),
      h('div', { class: 'prop game-field' }, h('label', null, 'Screen'), play,
        own ? h('button', { title: `No fade in, ${frames(game)}, the game's own fade out: the screen timed as the game times it`, onclick: () => { this.edit('the game\'s timing', (p) => { p.fadeIn = p.fadeOut = 0; p.time = game; }); } }, 'The game\'s timing') : null),
      this.about('After the time the game loads graphics – the picture stands for about half a second more – and then the screen fades out.'),
    ];
  }

  // The sound: the song and the sound effect asked of the sound driver as the screen comes – each the game's, none
  // or a number (hex; the sound effect's in one of the driver's ports). A change is one ROM edit, after which the game
  // is run to the screen again. What "the game's" is, the emulated game says (keptGameSound).
  private soundFields(pic: PresentsPicture): HTMLElement[] {
    const rom = this.host.app.rom, hx = (n: number) => n.toString(16).toUpperCase().padStart(2, '0');
    let proj: MusicProject | null = null, asks: GameSound = { song: null, sound: null };
    try { proj = loadMusicProject(rom); } catch { /* no names */ }
    try { if (this.emu) asks = this.asks ??= keptGameSound(this.emu); } catch { /* not said: "the game's" without what it is */ }
    const songs = romSongs(rom, proj), amk = hasAmk(rom);
    const songName = (n: number) => { const x = amk ? songs.find((o) => o.num === n)?.name : undefined; return x ? ` “${x}”` : ''; };
    const sfxName = (x: { port: SoundPort; num: number }) => { const n = proj?.sfx.find((o) => o.bank === x.port && o.num === x.num)?.name; return n ? ` “${n}”` : ''; };
    const number = (value: number, title: string, set: (v: number) => void, name: string): HTMLElement => {
      const inp = h('input', { type: 'text', value: hx(value), class: 'game-num mono', ...hexStep(1, MAX_SOUND), spellcheck: false });
      inp.addEventListener('change', () => {
        const v = /^[0-9a-f]{1,2}$/i.test(inp.value.trim()) ? parseInt(inp.value.trim(), 16) : 0;
        if (v >= 1 && v <= MAX_SOUND) { if (v !== value) set(v); } else inp.value = hx(value);
      });
      return h('div', { class: 'prop game-field', title }, h('label', null, 'Number'), this.entered(inp), name ? h('span', { class: 'hint' }, name.trim()) : null);
    };
    const out: HTMLElement[] = [];

    // the song
    const song = pic.song, setSong = (v: PresentsSong) => { if (v !== song) this.edit(v === 'game' ? 'the game\'s song' : v === 'none' ? 'no song' : `song ${hx(v)}`, (p) => { p.song = v; }); };
    const songKinds: PresentsSong[] = ['game', 'none', typeof song === 'number' ? song : asks.song ?? 1];
    out.push(h('div', { class: 'prop game-field', title: 'The song the game asks its sound driver for as the screen comes: the game\'s own (what its code asks for), none, or one by its number' }, h('label', null, 'Song'),
      select([[0, `The game's (${asks.song === null ? 'none' : `${hx(asks.song)}${songName(asks.song)}`})`], [1, 'None'], [2, 'Number']], typeof song === 'number' ? 2 : songKinds.indexOf(song), (i) => setSong(songKinds[i]))));
    if (typeof song === 'number') out.push(number(song, `The song's number (hex, 01–${hx(MAX_SOUND)})`, setSong, songName(song)));

    // the sound effect
    const snd = pic.sound, say = (x: PresentsSound) => (x === 'game' ? 'the game\'s sound effect' : x === 'none' ? 'no sound effect' : `sound effect $${x.port} ${hx(x.num)}`);
    const setSound = (x: PresentsSound) => { if (!sameSound(x, snd)) this.edit(say(x), (p) => { p.sound = x; }); };
    const kinds: PresentsSound[] = ['game', 'none', ...SOUND_PORTS.map((port) => ({ port, num: typeof snd === 'string' ? 1 : snd.num }))];
    out.push(h('div', { class: 'prop game-field', title: 'The sound effect the game asks its sound driver for as the screen comes: the game\'s own (what its code asks for), none, or one by its port and number' }, h('label', null, 'Sound effect'),
      select(kinds.map((k, i) => [i, k === 'game' ? `The game's (${asks.sound ? `$${asks.sound.port} ${hx(asks.sound.num)}` : 'none'})` : k === 'none' ? 'None' : `Port $${k.port}`]),
        typeof snd === 'string' ? kinds.indexOf(snd) : 2 + SOUND_PORTS.indexOf(snd.port), (i) => setSound(kinds[i]))));
    if (typeof snd !== 'string') out.push(number(snd.num, `The sound effect's number in port $${snd.port} (hex, 01–${hx(MAX_SOUND)})`, (v) => setSound({ port: snd.port, num: v }), sfxName(snd)));

    // (AddmusicK's sound effects are played with the samples a song loaded: found by listening to the emulated game)
    const hasSong = song === 'game' ? asks.song !== null : song !== 'none', hasSound = snd === 'game' ? asks.sound !== null : snd !== 'none';
    if (amk && hasSound && !hasSong) out.push(this.about('With AddmusicK a sound effect is played with the samples a song has loaded. Without a song on this screen it is silent: choose a song too – the game\'s, or one of your own.'));
    out.push(this.about(amk ? 'What the sound driver is asked for as the screen comes. With AddmusicK the game\'s sound is a song – its coin\'s notes – and no sound effect. “Play” above plays the screen with its sound.'
      : 'What the sound driver is asked for as the screen comes: in the game its coin, a sound effect. Which numbers there are is the sound driver\'s. “Play” above plays the screen with its sound.'));
    return out;
  }

  // the Paint tab: the brush chosen from BG1's tiles as the machine has them
  paintPanel(side: HTMLElement): HTMLElement[] {
    this.sheetPixels = 0;
    const view = this.view;
    if (!view) return [];
    const body = h('div', { class: 'presents-paint' }), w = side.clientWidth;
    layer3Picker(body, view, this.brush, (nb) => this.setBrush(nb), {
      pixels: this.sheetPixels = fillPixels(w, SHEET), shown: w / SHEET, from: 'the picture', bpp: 4, first: PICTURE_FIRST_TILE, tiles: PICTURE_TILES - PICTURE_FIRST_TILE, blank: this.blank(),
      prioTitle: 'The tilemap\'s priority bit: nothing else is drawn on this screen, so it shows no difference',
      hint: `click tiles here or on the picture (drag: block). The tiles are the ${PICTURE_SLOTS} slots', ${hex(SLOT_TILES)} each from ${hex(PICTURE_FIRST_TILE, 3)} on: the tab “Picture” has their files.`,
    });
    return [h('div', { class: 'panel-title' }, 'Paint', h('span', { class: 'hint' }, PAINT_TITLE)), body];
  }
  // whether the tile sheet is to be drawn anew for the panel's width
  sheetStale(side: HTMLElement): boolean {
    return !!this.sheetPixels && fillPixels(side.clientWidth, SHEET) !== this.sheetPixels;
  }

  palettePanel(): HTMLElement[] {
    return this.pic ? this.palette.panel() : [];
  }

  // the Picture tab: the screen's time (`play`: the button that plays it), the slots' files, the picture from an
  // image, the game's logo again
  picturePanel(play: HTMLElement): HTMLElement[] {
    const pic = this.pic, app = this.host.app;
    this.entering = false;
    if (!pic) return [];
    const kind = gameScreenKind('presents');
    const out: HTMLElement[] = [h('div', { class: 'panel-title' }, kind.name),
      this.about(`${kind.about}: a picture of 32×28 tiles with graphics files in ${PICTURE_SLOTS} slots and a palette of its own, drawn by the editor's patch “${PICTURE_PATCH_NAME}”. To begin with it is the game's logo. Paint it here, draw its tiles in the graphics workspace, or make it from an image.`),
      h('div', { class: 'panel-title' }, 'Time'), ...this.timeFields(pic, play),
      h('div', { class: 'panel-title' }, 'Sound'), ...this.soundFields(pic),
      h('div', { class: 'panel-title' }, 'Graphics slots'),
      this.about(`${PICTURE_SLOTS} slots of ${hex(SLOT_TILES)} tiles each: uncompressed 4bpp graphics files (ExGFX), as a level's slots take them. A slot's tiles are the tilemap's ${hex(SLOT_TILES)} after the slot before's; without a file they are empty tiles.`)];
    pic.slots.forEach((n, k) => {
      const first = PICTURE_FIRST_TILE + k * SLOT_TILES, range = `${hex(first, 3)}–${hex(first + SLOT_TILES - 1, 3)}`;
      const file = n === GFX_NONE ? h('span', { class: 'hint', title: slotPainted(pic, k) ? 'No file: the picture has tiles of this slot, which the game clears – they are empty tiles' : 'No file: the picture has no tile of this slot, the game leaves it out' }, slotPainted(pic, k) ? 'no file – empty tiles' : 'no file')
        : h('a', { href: '#', class: 'mt-slot-file', title: `Open ${gfxName(n)} in the graphics workspace (sheet and pixel editor)`, onclick: (e: Event) => { e.preventDefault(); app.showGfxFile(n); } }, gfxName(n));
      out.push(h('div', { class: 'prop game-field', title: `Slot ${k + 1}: the tilemap's tiles ${range}` }, h('label', null, `Slot ${k + 1}`, h('span', { class: 'hint mono' }, ` ${range}`)), file,
        h('button', { title: `Choose slot ${k + 1}'s graphics file`, onclick: () => void this.chooseSlot(k) }, 'Choose …')));
    });
    if (slotsLoaded(pic) === PICTURE_SLOTS) out.push(this.about(`With every slot loaded – a file, or tiles of a slot without one in the picture, which the game clears – the game needs a frame more to set the screen up: it is black a frame longer before it shows.`));
    out.push(h('div', { class: 'panel-title' }, 'From an image'),
      this.about('An image file replaces the picture – its tilemap, palette and slots; the fades, the time and the sound stay. Chosen here or dropped on the page; shown before it is written, with the graphics files of the present picture that are removed.'),
      h('div', { class: 'prop game-field' }, this.importButton()),
      h('div', { class: 'panel-title' }, 'The game\'s logo'),
      this.about('The picture as the ROM began with it: the game\'s logo on its black screen – the tilemap, the palette and the logo\'s tiles in the first slot. The fades, the time and the sound stay. Graphics files the picture has now that nothing else uses can be removed with it: asked first.'),
      h('div', { class: 'prop game-field' }, h('button', { title: 'The picture is the game\'s logo again: one ROM edit, undone as one. The logo\'s tiles are taken from a graphics file that still has them, else written to a new ExGFX file. Where the picture has graphics files that nothing else uses, a dialog asks whether they are removed too.', onclick: () => this.reset() }, 'Reset to the game\'s logo')));
    return out;
  }

  // a slot's file chosen from the files that fit, none, or a new empty one
  private async chooseSlot(k: number): Promise<void> {
    const app = this.host.app, rom = app.rom, pic = this.pic, view = this.view;
    if (!pic || !view) return;
    const now = pic.slots[k], rgba = cgramToRGBA(view.cgram), row = ((this.brush.tiles[0] & PIC.palette) >> PIC.paletteShift) * 16;
    // (a file's first four rows of tiles, in the brush's palette)
    const thumb = (num: number) => (c: HTMLCanvasElement) => {
      try {
        const f = readGfx(rom, num), ctx = c.getContext('2d')!, img = ctx.createImageData(128, 32), px = new Uint32Array(img.data.buffer);
        for (let t = 0; t < Math.min(f.tiles, 64); t++) for (let i = 0; i < 64; i++) {
          const v = f.pix[t * 64 + i];
          px[((t >> 4) * 8 + (i >> 3)) * 128 + (t & 15) * 8 + (i & 7)] = v ? rgba[row + v] : rgba[0];
        }
        ctx.putImageData(img, 0, 0);
      } catch { /* a broken file: no picture */ }
    };
    const choices: GalleryChoice[] = [{ code: -1, active: now === GFX_NONE, label: 'none', sub: 'Leave the slot empty' }];
    const free = freeGfx(rom, new Set());
    if (free >= 0) choices.push({ code: NEW_FILE, add: true, label: 'New ExGFX', sub: `an empty 4bpp file as ${gfxHex(free)}, used here – drawn in the graphics workspace` });
    for (let i = 0; i < GFX_FILES; i++) {
      if (!hasGfx(rom, i) || !fitsPictureSlot(rom, i)) continue;
      const slots = pic.slots.flatMap((n, j) => (n === i ? [j + 1] : []));
      choices.push({ code: i, active: i === now, label: gfxName(i), draw: thumb(i), sub: slots.length ? `in slot${slots.length > 1 ? 's' : ''} ${slots.join(', ')}` : 'not in the picture' });
    }
    const pick = await chooseFromGallery(`Slot ${k + 1} of Nintendo Presents' picture: choose graphics`, choices);
    if (pick === null || this.host.app.rom !== rom) return;
    if (pick === NEW_FILE) {
      this.edit(`slot ${k + 1} → new ${gfxName(free)}`, (p) => { createGfx(rom, free, SLOT_BYTES); p.slots[k] = free; });
      return;
    }
    const num = pick < 0 ? GFX_NONE : pick;
    if (num !== now) this.edit(`slot ${k + 1} → ${num === GFX_NONE ? 'none' : gfxName(num)}`, (p) => { p.slots[k] = num; });
  }
}
