// The Game workspace's Nintendo Presents page (CONTEXT.md): the screen as the game shows it, and beside it what the
// game was seen to read the logo from (core/presents.ts) – nothing here knows where the game keeps it.
//
// The logo: a tile (an OBJ) is selected by a click on it in the picture or by its number, and dragged in the picture:
// its X and Y are written when the drag ends, one ROM edit; Esc cancels. Tiles that read a position from one ROM byte
// move together – framed while one of them is under the mouse or dragged, and said at the field. The side panel has
// the selected tile's fields (ADR 0015): its position, its tile chosen from the graphics file the tiles are from (as
// VRAM has the file on this screen), its palette chosen from the sprite palettes, switches for the flips, the
// priority and the graphics page. A field the game computes is shown without a field. Below them what is the whole
// screen's: the time – with a picture whose patch times the screen its fades and its time (presentspicpage.ts) –, with
// a button that plays the screen as the game shows it, the colours and the graphics file.
//
// While a tile is dragged, the picture is the game's with the dragged tiles drawn again where they go (the game's own
// picture of it comes with the ROM edit).
//
// The side panel has tabs (ADR 0015: what is worked with now): "Logo" – all of the above – and the picture's (CONTEXT.md
// "Picture"; presentspicpage.ts): "Paint", "Palette" and "Picture". On the logo's tab the mouse on the screen moves the
// logo's tiles, on the picture's it paints the tilemap with the brush.

import type { App } from './app.ts';
import { h, toast, hexInput, checkbox, select, attachRectPick, pickerOpen } from './dom.ts';
import { iconLabel } from './icons.ts';
import type { LevelEmulator } from '../core/levelemu.ts';
import { gameScreenKind, type ReachedScreen } from '../core/pregame.ts';
import type { PictureView } from '../core/presentsedit.ts';
import { PictureEditor } from './presentspicpage.ts';
import { isImageFile } from './presentsimport.ts';
import { PAINT_HINT } from './brushsurface.ts';
import { presentsLogo, sharing, moveLogoObj, objProps, propsByte, fileTileOf, tileNumberOf, writePresentsValue, PresentsPlay,
  type PresentsLogo, type PresentsValue, type LogoObj, type LogoMove, type ObjProps } from '../core/presents.ts';
import { cgramToRGBA } from '../core/gfx.ts';
import { htmlOf } from './coloredit.ts';
import { fillPixels, previewSheet, hidePickerPreview } from './pickerview.ts';
import { AntsOverlay, type AntsMark } from './ants.ts';
import { MARK } from './marks.ts';

const W = 256, H = 224;
const FPS = 60.0988; // the game's frames per second
const SHEET_COLS = 16; // a graphics file's tiles in a row
const SHEET_BACK = 0xff282828; // where a tile has no pixel
const OBJ_PALETTES = 8, OBJ_COLOURS = 128; // the sprite palettes, and their first colour in CGRAM
const HINT = 'Click a tile of the logo to select it · Drag moves it · Esc cancels';
// the side panel's tabs: the logo's, and the picture's
type Tab = 'logo' | 'paint' | 'palette' | 'picture';
const TABS: { id: Tab; label: string; title: string }[] = [
  { id: 'logo', label: 'Logo', title: 'The logo\'s tiles, the time and the colours: on the screen the mouse moves the logo\'s tiles' },
  { id: 'paint', label: 'Paint', title: 'The picture behind the logo painted with a brush of its tiles' },
  { id: 'palette', label: 'Palette', title: 'The picture\'s 8 palettes' },
  { id: 'picture', label: 'Picture', title: 'The picture\'s graphics slots, the logo over it, the picture removed' },
];

export interface PresentsHost {
  app: App;
  status: (text: string) => void; // the status bar
  shown: () => boolean; // the page is the one shown
}

const hex = (n: number, d = 2) => n.toString(16).toUpperCase().padStart(d, '0');
const signed = (n: number) => (n < 0 ? `−${-n}` : `+${n}`);

export class PresentsPage {
  readonly canvas = h('canvas', { class: 'game-canvas presents-canvas', width: W, height: H }); // the picture (sized by the workspace's zoom)
  readonly root: HTMLElement; // the picture with its marks and the brush's frames
  readonly side = h('div', { class: 'panel game-pick presents-side' });
  private host: PresentsHost;
  private ants: AntsOverlay;
  private emu: LevelEmulator | null = null;
  private screen: ReachedScreen | null = null;
  private logo: PresentsLogo | null = null;
  private picture: PictureEditor; // the picture behind the logo, its tabs (presentspicpage.ts)
  private tab: Tab = 'logo';
  private sel = 0; // the selected tile (an index into the logo's OBJ)
  private hover = -1; // the tile under the mouse
  private drag: { k: number; x: number; y: number; move: LogoMove | null; end: () => void } | null = null;
  private play: { run: PresentsPlay; raf: number; last: number; acc: number } | null = null;
  private playButton = h('button', { onclick: () => (this.play ? this.stopPlay() : this.startPlay()) });
  private sheetPixels = 0; // the screen pixels per pixel the tile sheet is drawn at

  constructor(host: PresentsHost) {
    this.host = host;
    this.picture = new PictureEditor({
      app: host.app, canvas: this.canvas, status: host.status,
      painting: () => this.tab !== 'logo' && !this.play && !this.drag,
      draw: () => { if (!this.play) this.draw(); },
      logoOver: (px) => { if (this.logo) this.drawObjs(px, this.logo.objs.map((_, i) => i), (i) => this.at(this.logo!.objs[i])); },
      build: () => this.build(),
    });
    // (the canvas is in the marks' overlay, that in the brush's surface: the frames of both lie over it)
    this.ants = new AntsOverlay(this.canvas, () => ({ w: W, h: H }));
    this.root = this.picture.surface.root;
    this.root.prepend(this.ants.root);
    this.canvas.addEventListener('mousedown', (e) => this.down(e));
    this.canvas.addEventListener('mousemove', (e) => { if (!this.drag && this.tab === 'logo') this.setHover(this.objAt(e)); });
    this.canvas.addEventListener('mouseleave', () => { if (!this.drag && this.tab === 'logo') this.setHover(-1); });
    // a tile sheet follows the panel's width, drawn anew when it needs other screen pixels per pixel
    new ResizeObserver(() => requestAnimationFrame(() => {
      if (!this.logo || !this.side.isConnected) return;
      if (this.tab === 'paint' ? this.picture.sheetStale(this.side) : !!this.sheetPixels && fillPixels(this.side.clientWidth, SHEET_COLS * 8) !== this.sheetPixels) this.build();
    })).observe(this.side);
    this.labelPlay();
  }

  // An image file dropped on the page – `area`: what the page is shown in – becomes the picture (presentsimport.ts);
  // another file, or one dropped while another page is shown, is the editor's (a ROM).
  takeDrops(area: HTMLElement[]): void {
    const mark = area[0];
    const image = (e: DragEvent) => { const items = [...(e.dataTransfer?.items ?? [])].filter((i) => i.kind === 'file'); return items.length > 0 && items.every((i) => !i.type || i.type.startsWith('image/')); };
    for (const el of area) {
      el.addEventListener('dragover', (e) => { if (!this.host.shown() || !image(e)) return; e.preventDefault(); e.stopPropagation(); mark.classList.add('drop-target'); });
      el.addEventListener('dragleave', (e) => { if (!area.some((a) => a.contains(e.relatedTarget as Node))) mark.classList.remove('drop-target'); });
      el.addEventListener('drop', (e) => {
        mark.classList.remove('drop-target');
        const f = e.dataTransfer?.files[0];
        if (!f || !this.host.shown() || !isImageFile(f)) return;
        e.preventDefault();
        e.stopPropagation();
        this.stopPlay();
        this.picture.importImage(f);
      });
    }
  }

  // The page of the screen as reached: the logo learned, the picture and the side panel drawn. Throws what the
  // emulated game threw.
  show(emu: LevelEmulator, screen: ReachedScreen): void {
    this.leave();
    this.emu = emu;
    this.screen = screen;
    this.logo = presentsLogo(emu, screen);
    this.picture.show(emu, screen.state);
    this.sel = Math.max(0, Math.min(this.sel, this.logo.objs.length - 1));
    this.hover = -1;
    this.draw();
    this.build();
    this.host.status(this.hint());
  }
  // The ROM changed while the page is shown: whether the page showed it itself – only the picture's own bytes changed
  // (a stroke, a colour, a slot), which the machine it has shows with the picture put. False: the game is to be run to
  // the screen again (show).
  romChanged(): boolean {
    if (!this.emu || !this.screen || !this.logo || !this.picture.romChanged()) return false;
    if (!this.play) this.draw();
    this.build();
    return true;
  }
  // the page left, or shown anew: a drag or a stroke is dropped, the play ends
  leave(): void {
    this.drag?.end();
    this.picture.leave();
    if (this.play) { cancelAnimationFrame(this.play.raf); this.play = null; this.labelPlay(); }
  }
  // the picture's size on the screen changed (the workspace's zoom): the brush's frames follow
  zoomed(): void { this.picture.surface.frames(); }
  // Esc: a drag or a stroke cancelled, the play stopped; on the palette's tab its keys; whether it was taken
  key(e: KeyboardEvent): boolean {
    if (e.key !== 'Escape') return this.tab === 'palette' && !!this.picture.pic && this.picture.palette.key(e);
    if (this.drag) { this.drag.end(); this.draw(); this.host.status(this.hint()); return true; }
    if (this.picture.key(e)) return true;
    if (this.play) { this.stopPlay(); return true; }
    return false;
  }
  // the screen's picture: the emulated game's (while the picture behind the logo is painted: with that)
  private get pic(): PictureView | null { return this.picture.view; }
  // what the mouse does on the screen, for the status bar
  private hint(): string {
    if (this.tab !== 'logo') return this.picture.pic ? PAINT_HINT : 'Nintendo Presents has no picture behind the logo';
    return this.logo?.objs.length ? HINT : 'Nintendo Presents, as the game shows it';
  }
  private setTab(tab: Tab): void {
    if (tab === this.tab) return;
    this.drag?.end();
    this.picture.leave();
    this.tab = tab;
    this.hover = -1;
    this.canvas.style.cursor = tab !== 'logo' && this.picture.pic ? 'crosshair' : '';
    this.draw();
    this.build();
    this.host.status(this.hint());
  }

  // ---- the picture ----
  // where an OBJ is on the screen (one at the bottom of the OBJ plane shows from the top)
  private at(o: LogoObj): { x: number; y: number } {
    return { x: o.x.value, y: o.y.value + o.size > 256 ? o.y.value - 256 : o.y.value };
  }
  // the tile at the mouse: the one in front (the first in the game's order), -1 none
  private objAt(e: MouseEvent): number {
    const rc = this.canvas.getBoundingClientRect(), px = (e.clientX - rc.left) / rc.width * W, py = (e.clientY - rc.top) / rc.height * H;
    return this.logo?.objs.findIndex((o) => { const p = this.at(o); return px >= p.x && py >= p.y && px < p.x + o.size && py < p.y + o.size; }) ?? -1;
  }
  // the tiles that move with tile k along either axis
  private movedWith(k: number): number[] {
    const objs = this.logo!.objs;
    return [...new Set([...sharing(objs, k, (o) => o.x), ...sharing(objs, k, (o) => o.y)])];
  }
  // where tile i is drawn: moved while a drag has moved it
  private shownAt(i: number): { x: number; y: number } {
    const p = this.at(this.logo!.objs[i]), m = this.drag?.move;
    return m ? { x: p.x + (m.x.includes(i) ? m.dx : 0), y: p.y + (m.y.includes(i) ? m.dy : 0) } : p;
  }
  // the game's picture; while a tile is dragged, with the moved tiles drawn again where they go
  private draw(): void {
    const pic = this.pic, logo = this.logo, ctx = this.canvas.getContext('2d')!;
    if (!pic || !logo) return;
    const img = ctx.createImageData(W, H), px = new Uint32Array(img.data.buffer);
    px.set(pic.frame);
    const m = this.drag?.move;
    if (m && (m.dx || m.dy)) this.drawObjs(px, this.movedWith(this.drag!.k), (i) => this.shownAt(i));
    ctx.putImageData(img, 0, 0);
    this.mark();
    this.picture.surface.frames();
  }
  // the logo's tiles `of` drawn into a picture of the screen, each where `at` says, in the colours the screen has
  private drawObjs(px: Uint32Array, of: number[], at: (i: number) => { x: number; y: number }): void {
    const pic = this.pic, logo = this.logo;
    if (!pic || !logo) return;
    const rgba = cgramToRGBA(pic.cgram);
    // (the first OBJ is in front: drawn last)
    for (const i of of.slice().sort((a, b) => b - a)) {
      const o = logo.objs[i], p = at(i), pr = objProps(o.props.value), n = o.size;
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const c = o.pix[(pr.flipY ? n - 1 - y : y) * n + (pr.flipX ? n - 1 - x : x)], sx = p.x + x, sy = p.y + y;
        if (c && sx >= 0 && sx < W && sy >= 0 && sy < H) px[sy * W + sx] = rgba[OBJ_COLOURS + pr.palette * 16 + c];
      }
    }
  }
  // the frames: the selected tile, and the tiles moving with the one under the mouse or dragged (on the logo's tab)
  private mark(): void {
    const logo = this.logo, marks: AntsMark[] = [];
    if (logo && !this.play && this.tab === 'logo') {
      const box = (i: number, color: string): AntsMark => ({ ...this.shownAt(i), w: logo.objs[i].size, h: logo.objs[i].size, color, out: true });
      const k = this.drag?.k ?? this.hover;
      if (k >= 0) for (const i of this.movedWith(k)) if (i !== this.sel) marks.push(box(i, MARK.highlight));
      if (this.sel < logo.objs.length) marks.push(box(this.sel, MARK.select));
    }
    this.ants.set(marks);
  }
  // "tile 2", "tiles 1, 2", "all tiles": the tiles (indexes) named
  private names(of: number[]): string {
    const n = this.logo!.objs.length;
    return of.length === n && n > 1 ? 'all tiles' : `tile${of.length > 1 ? 's' : ''} ${of.map((i) => i + 1).join(', ')}`;
  }
  // what moves with tile k, in words ('' nothing but itself)
  private together(k: number): string {
    const objs = this.logo!.objs, out: string[] = [];
    for (const [axis, of] of [['X', (o: LogoObj) => o.x], ['Y', (o: LogoObj) => o.y]] as const) {
      const s = sharing(objs, k, of);
      if (!s.length) out.push(`the game computes its ${axis}: not moved`);
      else if (s.length > 1) out.push(`${this.names(s)} read ${axis} from one byte and move together`);
    }
    return out.join('; ');
  }
  private setHover(k: number): void {
    if (this.play || k === this.hover) return;
    this.hover = k;
    const o = this.logo?.objs[k];
    this.canvas.style.cursor = o && this.movedWith(k).length ? 'move' : '';
    if (o) { const t = this.together(k); this.host.status(`Tile ${k + 1}: X ${o.x.value}, Y ${o.y.value}${t ? ` – ${t}` : ''} · ${HINT}`); } else this.host.status(HINT);
    this.mark();
  }
  // a tile clicked: selected; dragged: moved, written when the mouse is released
  private down(e: MouseEvent): void {
    if (e.button !== 0 || this.play || this.drag || !this.logo || this.tab !== 'logo') return;
    const k = this.objAt(e);
    if (k < 0) return;
    e.preventDefault();
    if (k !== this.sel) { this.sel = k; this.build(); }
    const logo = this.logo, rc = this.canvas.getBoundingClientRect(), sx = W / rc.width, sy = H / rc.height;
    const move = (ev: MouseEvent) => {
      const d = this.drag;
      if (!d) return;
      const m = d.move = moveLogoObj(logo, k, (ev.clientX - d.x) * sx, (ev.clientY - d.y) * sy, W, H), o = logo.objs[k], t = this.together(k);
      this.draw();
      this.host.status(`Tile ${k + 1}: X ${o.x.value + m.dx} (${signed(m.dx)}), Y ${o.y.value + m.dy} (${signed(m.dy)})${t ? ` – ${t}` : ''} · Esc cancels`);
    };
    const up = (ev: MouseEvent) => {
      if (ev.button !== 0) return;
      const m = this.drag?.move;
      this.drag?.end();
      if (!m?.writes.length) { this.draw(); return; }
      // (the ROM edit shows the page anew, with the game's picture of it)
      this.edit(`tile ${k + 1} moved`, () => { for (const w of m.writes) writePresentsValue(this.host.app.rom, w.field, w.value); });
    };
    const end = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      this.drag = null;
      this.mark();
    };
    this.drag = { k, x: e.clientX, y: e.clientY, move: null, end };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    this.mark();
  }

  // ---- the screen played ----
  private labelPlay(): void {
    this.playButton.replaceChildren(...(this.play ? ['Stop'] : iconLabel('play', 'Play')));
    this.playButton.title = this.play ? 'Stop (Esc): back to the picture' : 'Plays the screen as the game shows it from power-on, in its time, until the game goes on to the title screen (without sound)';
  }
  private startPlay(): void {
    if (!this.emu || !this.screen || this.play) return;
    this.drag?.end();
    try {
      this.play = { run: new PresentsPlay(this.emu, this.screen), raf: 0, last: performance.now(), acc: 0 };
    } catch (e) { toast(String(e instanceof Error ? e.message : e), 'error'); return; }
    this.picture.leave();
    this.hover = -1;
    this.labelPlay();
    this.mark();
    this.play.raf = requestAnimationFrame((t) => this.tick(t));
  }
  private stopPlay(note = this.hint()): void {
    if (!this.play) return;
    cancelAnimationFrame(this.play.raf);
    this.play = null;
    this.labelPlay();
    this.draw();
    this.host.status(note);
  }
  private tick(now: number): void {
    const p = this.play;
    if (!p) return;
    if (!this.host.shown()) { this.stopPlay(); return; }
    p.acc = Math.min(4, p.acc + (now - p.last) * FPS / 1000);
    p.last = now;
    let ran = false;
    try {
      for (; p.acc >= 1; p.acc--) { if (!p.run.frame()) break; ran = true; }
    } catch (e) {
      this.stopPlay(`The emulated game stopped: ${e instanceof Error ? e.message : e}`);
      return;
    }
    if (ran) {
      const ctx = this.canvas.getContext('2d')!, img = ctx.createImageData(W, H);
      new Uint32Array(img.data.buffer).set(p.run.ppu.frame);
      ctx.putImageData(img, 0, 0);
      this.host.status(`Playing: frame ${p.run.frames} from power-on${p.run.shown ? `, ${p.run.shown} on the screen` : ''} · Esc stops`);
    }
    if (p.run.ended) {
      const r = p.run;
      this.stopPlay(r.shown ? `Played: the game was on this screen for ${r.shown} frames (${(r.shown / FPS).toFixed(1)} s), ${r.frames} frames from power-on to the title screen's load`
        : 'Played: the game did not get to this screen');
      return;
    }
    p.raf = requestAnimationFrame((t) => this.tick(t));
  }

  // ---- the side panel ----
  // a field written: one ROM edit (which shows the page anew)
  private edit(what: string, write: () => void): void {
    try { this.host.app.romEdit(`Nintendo Presents: ${what}`, write); } catch (e) { toast(String(e instanceof Error ? e.message : e), 'error'); this.draw(); }
  }
  private set(what: string, f: PresentsValue, v: number, bytes: 1 | 2 = 1): void {
    if (v !== f.value) this.edit(what, () => writePresentsValue(this.host.app.rom, f, v, bytes));
  }
  // the side panel: the tabs and the one shown
  private build(): void {
    if (!this.logo || !this.pic || pickerOpen(this.side)) return; // (an open colour picker closes when its field is replaced: built when it is done)
    const tabs = h('div', { class: 'tabbar ow-side-tabs presents-tabs', role: 'tablist' },
      TABS.map((t) => h('button', { class: t.id === this.tab ? 'active' : '', role: 'tab', 'aria-selected': String(t.id === this.tab), title: t.title, onclick: () => this.setTab(t.id) }, t.label)));
    const p = this.picture;
    hidePickerPreview(this.side);
    if (this.tab !== 'logo') this.sheetPixels = 0;
    const body = this.tab === 'logo' ? this.logoPanel() : this.tab === 'paint' ? p.paintPanel(this.side) : this.tab === 'palette' ? p.palettePanel() : p.picturePanel();
    this.side.replaceChildren(tabs, ...body);
    this.canvas.style.cursor = this.tab !== 'logo' && p.pic ? 'crosshair' : '';
  }
  private logoPanel(): HTMLElement[] {
    const logo = this.logo, pic = this.pic;
    if (!logo || !pic) return [];
    const kind = gameScreenKind('presents'), out: (HTMLElement | null)[] = [];
    const row = (label: string, title: string, ...body: (HTMLElement | string | null)[]) => h('div', { class: 'prop game-field', title }, h('label', null, label), ...body);
    const about = (text: string) => h('p', { class: 'hint game-screen-about' }, text);
    const computed = (text: string) => h('span', { class: 'hint', title: 'The game computes this, or a patch draws it: not read from the ROM as a byte, no field' }, text);
    const dec = (what: string, f: PresentsValue, min: number, max: number): HTMLElement => {
      if (f.at < 0) return computed(String(f.value));
      const inp = h('input', { type: 'number', min, max, value: String(f.value), class: 'game-num' });
      inp.addEventListener('change', () => { const v = Math.round(Number(inp.value)); if (inp.value.trim() === '' || !(v >= min && v <= max)) inp.value = String(f.value); else this.set(what, f, v); });
      return inp;
    };
    out.push(h('div', { class: 'panel-title' }, kind.name), about(`${kind.about}.`),
      about('The picture is the game\'s own, at the logo\'s brightest. The fields are what the game was seen to read the logo from on the way here; a field changed is a byte of the ROM.'));

    // the logo: the tiles, the selected one's fields
    out.push(h('div', { class: 'panel-title' }, 'Logo'));
    const o = logo.objs[this.sel];
    if (!o) out.push(about('The game shows no OBJ here: the logo is drawn another way (a patch\'s), and has no fields of its tiles.'));
    else {
      const k = this.sel, objs = logo.objs;
      out.push(about(`The logo is ${objs.length} OBJ ("tiles", numbered in the game's order), each ${objs.every((t) => t.size === o.size) ? `${o.size}×${o.size}` : [...new Set(objs.map((t) => `${t.size}×${t.size}`))].join(' or ')} pixels. Drag a tile in the picture to move it.`));
      out.push(h('div', { class: 'prop game-field' }, h('label', null, 'Tile'),
        h('div', { class: 'seg' }, objs.map((_, i) => h('button', { class: i === k ? 'active' : '', title: `Tile ${i + 1} of the logo`, onclick: () => { this.sel = i; this.build(); this.mark(); } }, String(i + 1))))));
      // (a field several tiles read from one byte is theirs together: named for them, and said)
      const of = (pick: (t: LogoObj) => PresentsValue) => { const s = sharing(objs, k, pick); return s.length ? s : [k]; };
      const shared = (pick: (t: LogoObj) => PresentsValue, verb: string) => {
        const s = of(pick);
        return s.length > 1 ? h('span', { class: 'hint game-field-note', title: `The game reads this from one byte of the ROM for ${this.names(s)}` }, `${this.names(s)} ${verb}`) : null;
      };
      out.push(row('X', 'The tile\'s left edge on the screen, in pixels (0–255)', dec(`X of ${this.names(of((t) => t.x))}`, o.x, 0, 255), shared((t) => t.x, 'move together')),
        row('Y', 'The tile\'s top edge on the screen, in pixels (the screen shows 0–223)', dec(`Y of ${this.names(of((t) => t.y))}`, o.y, 0, 255), shared((t) => t.y, 'move together')));
      out.push(...this.tileFields(logo, pic, o, row, computed, this.names(of((t) => t.tile)), shared((t) => t.tile, 'show one tile')));
      out.push(...this.propsFields(pic, o, row, computed, this.names(of((t) => t.props)), shared((t) => t.props, 'have one byte of properties')));
    }

    out.push(h('div', { class: 'panel-title' }, 'Time'));
    const timed = this.picture.timeFields(), note = this.picture.timingNote();
    if (timed) out.push(...timed); // (the picture's: its patch times the screen)
    else if (logo.time) {
      const t = logo.time;
      out.push(row('Frames', 'The frames the game counts while the logo shows, before it goes on to the title screen (1–255; 60 frames are a second)',
        dec('time', t, 1, 255), h('span', { class: 'hint' }, `≈ ${(t.value / FPS).toFixed(1)} s`)));
    } else out.push(about('No time found: the game does not count a byte of the ROM down while the logo shows.'));
    if (!timed && note) out.push(about(note));
    out.push(h('div', { class: 'prop game-field' }, h('label', null, 'Screen'), this.playButton));

    if (logo.colours.length) {
      out.push(h('div', { class: 'panel-title' }, 'Colours'));
      for (const c of logo.colours) {
        const own = c.at >= 0 && !c.shared;
        const sw = h('input', { type: 'color', value: htmlOf(c.value), disabled: !own, class: 'game-colour' });
        // (the 15-bit colour of the picker's 24 bits; written as a word)
        sw.addEventListener('change', () => { const n = parseInt(sw.value.slice(1), 16); this.set(`colour $${hex(c.index)}`, c, ((n >> 19) & 31) | (((n >> 11) & 31) << 5) | (((n >> 3) & 31) << 10), 2); });
        const why = c.at < 0 ? 'computed by the game'
          : c.shared ? `not the logo's own: the game loads ${c.shared} other colours from the same word of the ROM (the white of its palettes' colour 1)` : '';
        out.push(row(`Colour $${hex(c.index)}`, 'A colour the logo\'s pixels use (its entry in the sprite palettes)', sw, h('span', { class: 'hint game-field-note' }, why)));
      }
    }
    if (logo.gfx) {
      const g = logo.gfx, name = `GFX${hex(g.file)}`;
      out.push(h('div', { class: 'panel-title' }, 'Graphics'),
        row('File', 'The graphics file the game read on the way here whose tiles are the logo\'s', h('button', { onclick: () => this.host.app.showGfxFile(g.file) }, `${name} in the graphics workspace`)));
    }
    return out.filter((e): e is HTMLElement => !!e);
  }

  // The selected tile's tile: chosen from the graphics file the tiles are from, drawn as VRAM has it on this screen
  // in the tile's palette. Without a file found (or a tile that is not the file's): its number.
  private tileFields(logo: PresentsLogo, pic: PictureView, o: LogoObj, row: (label: string, title: string, ...body: (HTMLElement | string | null)[]) => HTMLElement,
    computed: (text: string) => HTMLElement, whose: string, shared: HTMLElement | null): HTMLElement[] {
    const g = logo.gfx, ft = fileTileOf(logo, o), field = o.tile, tip = 'The tile\'s number in the sprite graphics (hex): its top left 8×8 tile';
    this.sheetPixels = 0;
    if (!g || ft < 0) {
      return [row('Tile number', tip, field.at < 0 ? computed(`$${hex(field.value)}`) : hexInput(field.value, 2, (v) => this.set(`tile number of ${whose}`, field, v)), shared),
        ...(g ? [h('p', { class: 'hint game-screen-about' }, `Not a tile of GFX${hex(g.file)}, which the first tile is from: chosen by its number.`)] : [])];
    }
    const name = `GFX${hex(g.file)}`, tiles = g.pix.length >> 6, rows = Math.ceil(tiles / SHEET_COLS), n = o.size >> 3;
    const S = this.sheetPixels = fillPixels(this.side.clientWidth, SHEET_COLS * 8), shown = this.side.clientWidth / (SHEET_COLS * 8);
    const sheet = document.createElement('canvas');
    sheet.width = SHEET_COLS * 8; sheet.height = rows * 8;
    const sctx = sheet.getContext('2d')!, img = sctx.createImageData(sheet.width, sheet.height), px = new Uint32Array(img.data.buffer);
    const rgba = cgramToRGBA(pic.cgram), pal = OBJ_COLOURS + objProps(o.props.value).palette * 16;
    px.fill(SHEET_BACK);
    for (let t = g.first; t < g.first + g.count; t++) for (let i = 0; i < 64; i++) {
      const c = g.pix[t * 64 + i];
      if (c) px[((t >> 4) * 8 + (i >> 3)) * sheet.width + (t & 15) * 8 + (i & 7)] = rgba[pal + c];
    }
    sctx.putImageData(img, 0, 0);
    const can = field.at >= 0;
    const c = h('canvas', { width: sheet.width * S, height: sheet.height * S, class: 'm16-pick sheet-fill', title: can ? `Click: the tile ${whose} show${whose.startsWith('tile ') ? 's' : ''}` : 'The game computes the tile: not chosen here' });
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(sheet, 0, 0, c.width, c.height);
    const ants = new AntsOverlay(c, () => ({ w: SHEET_COLS, h: rows }));
    // (the tiles an OBJ of n×n shows from tile t: the frame, kept on the sheet)
    const showAt = (t: number) => ants.set([{ x: Math.min(t & 15, SHEET_COLS - n), y: Math.min(t >> 4, Math.max(0, rows - n)), w: n, h: Math.min(n, rows), color: MARK.select }]);
    showAt(ft);
    if (can) {
      c.style.cursor = 'pointer';
      attachRectPick(c, SHEET_COLS, rows, (q) => showAt(q.y * 16 + q.x), (q) => {
        const t = tileNumberOf(logo, o, q.y * 16 + q.x);
        if (t < 0 || t > 255) { showAt(ft); toast(`${name}'s tile ${hex(q.y * 16 + q.x)} has no tile number on this screen`, 'error'); return; }
        if (t === field.value) showAt(ft); else this.set(`tile of ${whose}`, field, t);
      });
    } else c.style.cursor = 'default';
    previewSheet(c, () => sheet, SHEET_COLS, rows, 8, shown, (q) => [`${name} tile ${hex(q.y * 16 + q.x)}`]);
    return [row('Tile', `${tip}. Chosen from ${name}, the graphics file the game read on the way here whose tiles are the logo's – drawn as the game has it in VRAM on this screen, in the tile's palette.`,
      h('span', null, `${name} tile ${hex(ft)}`), field.at < 0 ? computed('computed') : null, shared), ants.root];
  }

  // The selected tile's properties (YXPPCCCT): the palette chosen from the sprite palettes as the screen has them,
  // switches for the flips and the graphics page, the priority.
  private propsFields(pic: PictureView, o: LogoObj, row: (label: string, title: string, ...body: (HTMLElement | string | null)[]) => HTMLElement,
    computed: (text: string) => HTMLElement, whose: string, shared: HTMLElement | null): HTMLElement[] {
    const f = o.props, p = objProps(f.value), can = f.at >= 0;
    const put = (what: string, change: Partial<ObjProps>) => this.set(`${what} of ${whose}`, f, propsByte({ ...p, ...change }));
    // the sprite palettes: a row each, the colours as the game has them on this screen
    const c = h('canvas', { width: 16, height: OBJ_PALETTES, class: 'm16-pick presents-palettes', title: can ? 'Click: the sprite palette the tile is drawn in (a row each, as the game has them on this screen)' : 'The game computes the properties: not chosen here' });
    const ctx = c.getContext('2d')!, img = ctx.createImageData(16, OBJ_PALETTES);
    new Uint32Array(img.data.buffer).set(cgramToRGBA(pic.cgram).subarray(OBJ_COLOURS, OBJ_COLOURS + OBJ_PALETTES * 16));
    ctx.putImageData(img, 0, 0);
    const ants = new AntsOverlay(c, () => ({ w: 1, h: OBJ_PALETTES }));
    const showRow = (y: number) => ants.set([{ x: 0, y, w: 1, h: 1, color: MARK.select }]);
    showRow(p.palette);
    if (can) {
      c.style.cursor = 'pointer';
      attachRectPick(c, 1, OBJ_PALETTES, (q) => showRow(q.y), (q) => { if (q.y === p.palette) showRow(p.palette); else put('palette', { palette: q.y }); });
    } else c.style.cursor = 'default';
    const sw = (label: string, title: string, on: boolean, change: (on: boolean) => Partial<ObjProps>, what: string) => {
      const l = checkbox(label, title, on, (v) => put(what, change(v)));
      if (!can) l.querySelector('input')!.disabled = true;
      return l;
    };
    const prio = select([[0, '0 – lowest'], [1, '1'], [2, '2'], [3, '3 – highest']], p.priority, (v) => put('priority', { priority: v }));
    prio.disabled = !can;
    return [
      row('Palette', 'The sprite palette the tile is drawn in (0–7: colours $80–$FF, 16 each)', h('span', null, `Sprite palette ${p.palette}`), can ? null : computed('computed'), shared),
      ants.root,
      row('Flip', 'The tile mirrored', sw('X', 'Mirrored left to right', p.flipX, (v) => ({ flipX: v }), 'X flip'), sw('Y', 'Mirrored top to bottom', p.flipY, (v) => ({ flipY: v }), 'Y flip')),
      row('Priority', 'Where the tile is drawn among the layers\' tiles: the higher, the more of them it is in front of (with a picture behind the logo: over or under the picture\'s tiles)', prio),
      row('Graphics', 'Which of the two pages of sprite graphics the tile number counts in', sw('Second page', 'The tile number counts in the second page of the sprite graphics', !!p.page, (v) => ({ page: v ? 1 : 0 }), 'graphics page')),
    ];
  }
}
