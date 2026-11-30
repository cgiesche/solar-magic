// Nintendo Presents' picture on its page (presentspage.ts): the screen behind the logo edited as a level's background
// is (CONTEXT.md "Picture"; the model: core/presentspicture.ts, what is done with it: core/presentsedit.ts).
//
// - Without a picture: "Make a picture" writes one that shows what the screen showed, which installs the editor's
//   patch (one ROM edit; the assembler is loaded first). Where another patch draws the screen, the page says which.
// - The tilemap is painted on the screen's picture with a brush of its entries as every brush editor paints (ADR
//   0011, brushsurface.ts): a click or drag picks cells up, the right button paints, Esc cancels; a stroke is one ROM
//   edit when the mouse is released. The brush's tiles are chosen from BG1's graphics as the machine has them – the
//   logo's file, then the slots' – with palette, priority and flips (l3picker.ts, with 4bpp tiles).
// - The palette: presentspalette.ts.
// - The picture from an image file, chosen or dropped on the page: presentsimport.ts.
// - The slots: a graphics file chosen for each from the files that fit, as a level's (gfxgallery.ts), with the way
//   to the file in the graphics workspace; whether the logo shows over the picture; the picture removed.
// - The timing (CONTEXT.md "Timing"), on the logo's tab where the game's time is without a picture: the fade in, the
//   time and the fade out in frames, with the seconds beside. Where the picture's patch does not time the screen
//   (another patch does), the page says so and the time stays the game's field.
//
// The picture shown is the emulated game's: the machine that shows the screen, with the ROM's picture put (while a
// stroke is painted or a colour dragged: with that). After a change of the picture's own bytes nothing is emulated
// again (presentsedit.ts pictureOnlyChange).

import type { App } from './app.ts';
import { h, toast, checkbox } from './dom.ts';
import type { LevelEmulator } from '../core/levelemu.ts';
import type { SnesState } from '../core/snes.ts';
import { asarReady, loadAsar } from '../core/asar.ts';
import { presentsPicture, writePicture, removePicture, fitsPictureSlot, pictureDataMask, pictureTiming, timingFit, MAX_FADE, MAX_TIME, PIC, PICTURE_COLS, PICTURE_ROWS, PICTURE_FIRST_TILE, PICTURE_TILES,
  SLOT_TILES, SLOT_BYTES, PICTURE_PATCH_NAME, type PresentsPicture, type PictureFit } from '../core/presentspicture.ts';
import { keptPictureFit, keptGameWrites, pictureView, pictureCellAt, pictureCellBox, stampPicture, pickPicture, blankPictureTile, newPicture, changePicture, pictureOnlyChange,
  type PictureView, type PictureBrush } from '../core/presentsedit.ts';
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
  painting: () => boolean; // the picture is what the mouse works on now (one of its tabs is open, nothing is played)
  draw: () => void; // the screen's picture changed (PictureEditor.view): to draw
  logoOver: (px: Uint32Array) => void; // the logo's tiles drawn over a picture of the screen (an image's preview)
  build: () => void; // the side panel to build again
}

export class PictureEditor {
  readonly surface: BrushSurface; // the page's canvas with the brush's frames
  readonly palette: PicturePalette;
  view: PictureView | null = null; // the screen as the game draws it (with what is being painted)
  pic: PresentsPicture | null = null; // the picture as in the ROM (null: none)
  private host: PictureHost;
  private emu: LevelEmulator | null = null;
  private state: SnesState | null = null; // the machine that shows the screen
  private gen = 0; // the ROM's generation `state` is shown for, and where the picture's bytes were then
  private mask: Uint8Array | null = null;
  private fit: PictureFit = { ok: true };
  private saved: Uint16Array | null = null; // the tilemap as written last (the ROM's, once its change is told)
  private map: Uint16Array | null = null; // the tilemap with the stroke being painted
  private live: Uint16Array | null = null; // the palette with a colour being dragged
  private brush: PictureBrush = { w: 1, h: 1, tiles: [PICTURE_FIRST_TILE] };
  private brushChosen = false; // (else: an empty tile, once the machine says which)
  private frame = 0; // the picture to draw at the next animation frame (painting)
  private busy = ''; // what is waited for (the assembler loading)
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
      gameColours: () => (this.emu ? keptGameWrites(this.emu).colours : []),
      live: (changes) => { this.live = changes && this.pic ? this.pic.palette.slice() : null; if (changes && this.live) for (const [i, v] of changes) this.live[i] = v; this.redraw(); },
      write: (changes, what, key) => this.edit(what, (p) => { for (const [i, v] of changes) p.palette[i] = v & 0x7fff; }, key),
      build: () => host.build(),
    });
  }

  get painting(): boolean { return this.surface.painting; }

  // The screen as reached (`state`: the machine showing it): the ROM's picture, what the game says of the screen.
  show(emu: LevelEmulator, state: SnesState): void {
    this.surface.drop();
    this.emu = emu;
    this.state = state;
    this.live = null;
    this.load(true);
    this.fit = this.pic ? { ok: true } : keptPictureFit(emu);
  }
  // the ROM's picture, shown by the machine that shows the screen
  private load(all: boolean): void {
    const emu = this.emu!, rom = emu.rom;
    this.pic = presentsPicture(rom);
    this.saved = this.pic ? this.pic.tilemap.slice() : null;
    if (all || !this.painting) this.map = this.saved?.slice() ?? null;
    this.gen = rom.gen;
    this.mask = pictureDataMask(rom);
    this.view = pictureView(emu, this.state!, this.shown());
    if (this.pic && !this.brushChosen) this.brush = { w: 1, h: 1, tiles: [this.blank()] };
  }
  // The ROM changed: whether only the picture's own bytes did – then the page is shown with the ROM's picture put into
  // the machine it has, nothing emulated again (a stroke being painted goes on). False: the screen is to be reached again.
  romChanged(): boolean {
    const emu = this.emu;
    if (!emu || !this.state || !this.mask || !this.pic || emu.rom !== this.host.app.rom || !pictureOnlyChange(emu, this.gen, this.mask)) return false;
    this.live = null;
    this.load(false);
    return true;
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
  // the tile "Erase" paints with and a new picture is filled with
  private blank(): number {
    return this.view && this.emu ? blankPictureTile(this.view.vram, keptGameWrites(this.emu).tiles, this.view.charBase) : PICTURE_FIRST_TILE;
  }

  // ---- edits ----
  // a change of the picture: one ROM edit (shown when the ROM's change is told)
  private edit(what: string, change: (pic: PresentsPicture) => void, key: string | null = null): boolean {
    const emu = this.emu;
    if (!emu) return false;
    try { this.host.app.romEdit(`Nintendo Presents: ${what}`, () => { changePicture(emu, change); }, { key }); return true; } catch (e) {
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
  // the first picture: the patch installed with it (the assembler loaded first)
  private make(): void {
    const emu = this.emu, state = this.state, app = this.host.app;
    if (!emu || !state || this.busy) return;
    const put = () => {
      try {
        app.romEdit('Nintendo Presents: picture made', () => writePicture(emu, newPicture(emu, state)));
        toast(`Nintendo Presents has a picture now: the editor's patch “${PICTURE_PATCH_NAME}” is installed. The screen shows what it showed until tiles are painted.`);
      } catch (e) { toast(message(e), 'error'); }
    };
    if (asarReady()) { put(); return; }
    this.busy = 'Loading the assembler …';
    this.host.build();
    const gen = app.rom.gen, done = () => { this.busy = ''; this.host.build(); };
    loadAsar().then(() => { if (this.emu === emu && app.rom === emu.rom && app.rom.gen === gen && !presentsPicture(app.rom)) put(); else toast('The ROM changed meanwhile: no picture was made.'); done(); },
      (e) => { toast(`The assembler did not load (${message(e)}): no picture was made.`, 'error'); done(); });
  }
  // The picture from an image file (presentsimport.ts): the dialog that shows what the image becomes and writes it –
  // for the file given (one dropped on the page) or one chosen. Whether the file was taken: one that is no image is not.
  importImage(given?: File): boolean {
    const emu = this.emu, state = this.state, host = this.host;
    if (!emu || !state || emu.rom !== host.app.rom || (given && !isImageFile(given))) return false;
    this.leave();
    void (async () => {
      const file = given ?? await pickFile(PICTURE_IMAGE_ACCEPT);
      if (file && this.emu === emu && this.state === state) await openPictureImport({ app: host.app, emu, state, logoOver: host.logoOver }, file);
    })().catch((e) => toast(message(e), 'error'));
    return true;
  }
  private importButton(): HTMLElement {
    return h('button', { title: 'An image file (PNG and what else the browser reads; 256×224 pixels or smaller) becomes the picture: its colours reduced to 8 palettes of 15, its tiles written to new ExGFX files, shown before it is written. An image dropped on this page does the same.',
      onclick: () => { this.importImage(); } }, 'Picture from an image …');
  }
  private remove(): void {
    const app = this.host.app;
    try { app.romEdit('Nintendo Presents: picture removed', () => removePicture(app.rom)); } catch (e) { toast(message(e), 'error'); }
  }

  // ---- the status bar ----
  // whose tile a tilemap entry's is, in words
  private tileOf(e: number): string {
    const t = e & PIC.tile, pic = this.pic;
    if (t < PICTURE_FIRST_TILE) return `tile ${hex(t)} of the logo's graphics file`;
    const k = Math.floor((t - PICTURE_FIRST_TILE) / SLOT_TILES), n = pic?.slots[k] ?? GFX_NONE;
    return `slot ${k + 1}${n === GFX_NONE ? ' (no file)' : ` (${gfxName(n)})`} tile ${hex((t - PICTURE_FIRST_TILE) % SLOT_TILES)}`;
  }
  private cellStatus(c: { x: number; y: number } | null): void {
    if (!this.map || !this.host.painting()) return;
    if (!c) { this.host.status(PAINT_HINT); return; }
    const e = this.map[c.y * PICTURE_COLS + c.x];
    this.host.status(`Column ${c.x}, row ${c.y}: tile ${layer3WordText(e)} – ${this.tileOf(e)} – ${PAINT_HINT}`);
  }

  // ---- the side panel ----
  private about(text: string): HTMLElement { return h('p', { class: 'hint game-screen-about' }, text); }
  // what the tabs of the picture show while there is none: how to make one, or why none can be made
  private none(): HTMLElement[] {
    const fit = this.fit;
    if (!fit.ok) {
      return [h('div', { class: 'panel-title' }, 'Picture'), h('div', { class: 'warn-box presents-box' }, `No picture can be made here. ${fit.why}.`),
        this.about('The picture behind the logo is drawn by a patch of the editor\'s, which hooks the game\'s own setup of this screen.')];
    }
    const make = h('button', { class: 'primary', disabled: !!this.busy, title: `Installs the editor's patch “${PICTURE_PATCH_NAME}” and writes a picture that shows what the screen shows now: one ROM edit, undone as one`, onclick: () => this.make() }, 'Make a picture');
    return [h('div', { class: 'panel-title' }, 'Picture'),
      this.about('The game\'s screen is empty but for the logo. A picture gives it a background as a level has one: graphics files in seven slots, a palette of its own and a tilemap of 32×28 tiles, painted here.'),
      this.about(`The first picture installs a patch of the editor's (“${PICTURE_PATCH_NAME}”), which draws it; “Remove the picture” takes both out again.`),
      h('div', { class: 'prop game-field' }, make, this.busy ? h('span', { class: 'hint' }, this.busy) : null),
      this.about('Or the picture is made from an image file – chosen here or dropped on the page:'),
      h('div', { class: 'prop game-field' }, this.importButton())];
  }

  // The section "Time" of the logo's tab with a picture whose patch times the screen: the fade in, the time and the
  // fade out, each a number of frames with its seconds; a change is one ROM edit, after which the game is run to the
  // screen again. null: the game times the screen (no picture, or one beside another patch's timing: `timingNote`).
  timeFields(): HTMLElement[] | null {
    const pic = this.pic, emu = this.emu;
    if (!pic || !emu || !pictureTiming(emu.rom)) return null;
    const field = (label: string, title: string, value: number, min: number, max: number, what: (v: number) => string, set: (p: PresentsPicture, v: number) => void, none = ''): HTMLElement => {
      const inp = h('input', { type: 'number', min, max, value: String(value), class: 'game-num' });
      inp.addEventListener('change', () => {
        const v = Math.round(Number(inp.value));
        if (inp.value.trim() === '' || !(v >= min && v <= max)) inp.value = String(value); else if (v !== value) this.edit(what(v), (p) => set(p, v));
      });
      return h('div', { class: 'prop game-field', title }, h('label', null, label), inp, h('span', { class: 'hint' }, value || !none ? `≈ ${(value / FPS).toFixed(1)} s` : none));
    };
    const frames = (v: number) => `${v} frame${v === 1 ? '' : 's'}`;
    return [
      field('Fade in', `The frames the screen takes from black to full brightness (0–${MAX_FADE}; 0: none – the screen is there at once, as in the game)`, pic.fadeIn, 0, MAX_FADE,
        (v) => (v ? `fade in ${frames(v)}` : 'no fade in'), (p, v) => { p.fadeIn = v; }, 'none'),
      field('Frames', `The frames the screen shows at full brightness, after the fade in (1–${MAX_TIME}; 60 frames are a second). The picture's patch counts them: the game's own byte holds 255.`, pic.time, 1, MAX_TIME,
        (v) => `time ${frames(v)}`, (p, v) => { p.time = v; }),
      field('Fade out', `The frames the screen takes to black (0–${MAX_FADE}; 0: the game's own fade, a step of brightness every two frames)`, pic.fadeOut, 0, MAX_FADE,
        (v) => (v ? `fade out ${frames(v)}` : 'the game\'s fade out'), (p, v) => { p.fadeOut = v; }, 'the game\'s own'),
      this.about('The picture\'s patch times the screen. After the time the game loads graphics – the picture stands for about half a second more – and then the screen fades out.'),
    ];
  }
  // what to say at the game's time field: how fades and a longer time are had, or why the picture has none
  timingNote(): string {
    const emu = this.emu;
    if (!emu) return '';
    if (!this.pic) return this.fit.ok ? 'A fade in, a fade out and a time of more than 255 frames come with a picture (tab “Picture”).' : '';
    const fit = timingFit(emu);
    return fit.ok ? '' : `No fades and no longer time here. ${fit.why}.`;
  }

  // the Paint tab: the brush chosen from BG1's tiles as the machine has them
  paintPanel(side: HTMLElement): HTMLElement[] {
    this.sheetPixels = 0;
    const view = this.view;
    if (!this.pic || !view) return this.none();
    const body = h('div', { class: 'presents-paint' }), w = side.clientWidth;
    layer3Picker(body, view, this.brush, (nb) => this.setBrush(nb), {
      pixels: this.sheetPixels = fillPixels(w, SHEET), shown: w / SHEET, from: 'the picture', bpp: 4, tiles: PICTURE_TILES, blank: this.blank(),
      prioTitle: 'In front of the logo\'s tiles of priority 2 and lower (tilemap priority; without it: of priority 1 and lower)',
      hint: `click tiles here or on the picture (drag: block). Tiles 000–07F are the logo's graphics file as the game has it loaded, ${hex(PICTURE_FIRST_TILE, 3)}–${hex(PICTURE_TILES - 1, 3)} the seven slots' (${hex(SLOT_TILES)} each; the tab “Picture” has their files).`,
    });
    return [h('div', { class: 'panel-title' }, 'Paint', h('span', { class: 'hint' }, PAINT_TITLE)), body];
  }
  // whether the tile sheet is to be drawn anew for the panel's width
  sheetStale(side: HTMLElement): boolean {
    return !!this.sheetPixels && fillPixels(side.clientWidth, SHEET) !== this.sheetPixels;
  }

  palettePanel(): HTMLElement[] {
    return this.pic ? this.palette.panel() : this.none();
  }

  // the Picture tab: the slots' files, the logo over the picture, the picture removed
  picturePanel(): HTMLElement[] {
    const pic = this.pic, app = this.host.app;
    if (!pic) return this.none();
    const out: HTMLElement[] = [h('div', { class: 'panel-title' }, 'Graphics slots'),
      this.about(`Seven slots of ${hex(SLOT_TILES)} tiles each: uncompressed 4bpp graphics files (ExGFX), as a level's slots take them. A slot's tiles are the tilemap's ${hex(SLOT_TILES)} after the slot before's.`)];
    pic.slots.forEach((n, k) => {
      const first = PICTURE_FIRST_TILE + k * SLOT_TILES, range = `${hex(first, 3)}–${hex(first + SLOT_TILES - 1, 3)}`;
      const file = n === GFX_NONE ? h('span', { class: 'hint' }, 'no file')
        : h('a', { href: '#', class: 'mt-slot-file', title: `Open ${gfxName(n)} in the graphics workspace (sheet and pixel editor)`, onclick: (e: Event) => { e.preventDefault(); app.showGfxFile(n); } }, gfxName(n));
      out.push(h('div', { class: 'prop game-field', title: `Slot ${k + 1}: the tilemap's tiles ${range}` }, h('label', null, `Slot ${k + 1}`, h('span', { class: 'hint mono' }, ` ${range}`)), file,
        h('button', { title: `Choose slot ${k + 1}'s graphics file`, onclick: () => void this.chooseSlot(k) }, 'Choose …')));
    });
    out.push(h('div', { class: 'panel-title' }, 'From an image'),
      this.about('An image file replaces the picture – its tilemap, palette and slots; the fades and the time stay. Chosen here or dropped on the page; shown before it is written.'),
      h('div', { class: 'prop game-field' }, this.importButton()));
    out.push(h('div', { class: 'panel-title' }, 'Logo'),
      h('div', { class: 'prop game-field' }, checkbox('The logo shows over the picture', 'Off: the picture alone – the logo\'s tiles are not drawn (the game still plays its sound and waits its time)', pic.logo,
        (on) => { this.edit(on ? 'logo over the picture' : 'picture without the logo', (p) => { p.logo = on; }); })),
      h('div', { class: 'panel-title' }, 'Picture'),
      this.about(`Drawn by the editor's patch “${PICTURE_PATCH_NAME}”. Removing the picture takes the patch out too: the screen is the game's again.`),
      h('div', { class: 'prop game-field' }, h('button', { class: 'danger', title: 'The picture and its patch taken out of the ROM: one ROM edit, undone as one. The slots\' graphics files stay.', onclick: () => this.remove() }, 'Remove the picture')));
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
