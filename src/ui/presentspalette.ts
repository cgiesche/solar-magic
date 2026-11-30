// The palette of Nintendo Presents' picture in the side panel of its page (presentspicpage.ts): the 8 BG palettes of
// 16 colours as swatches, the selected colour's fields, and what the Palettes tab has for a level's – a palette
// copied and pasted, a gradient over a marked range, a .pal file imported and exported – built from the same parts
// (coloredit.ts, core/palfile.ts; the swatches are the Palettes tab's). A colour is the picture's own: written into
// it, one ROM edit. Colour 0 is the back area colour; colour 0 of the other palettes never shows (transparent), and
// neither does a colour the game writes itself while the screen shows (core/presentspicture.ts gameColours).

import { h, toast } from './dom.ts';
import { menuButton } from './menu.ts';
import { downloadBytes, pickFile } from './platform.ts';
import { cssOf, colourFields } from './coloredit.ts';
import { palFileBytes, palFileColours, gradient } from '../core/palfile.ts';
import { PICTURE_COLOURS } from '../core/presentspicture.ts';

const ROWS = PICTURE_COLOURS / 16;
const hex = (n: number, d = 1) => n.toString(16).toUpperCase().padStart(d, '0');
const name = (i: number) => `${hex(i >> 4)}·${hex(i & 15)}`;

export interface PaletteHost {
  colour: (i: number) => number; // the picture's colour (15 bit)
  screen: () => Uint8Array | null; // the CGRAM of the machine showing the screen (the colours that are not the picture's)
  gameColours: () => number[]; // the colours the game writes itself while the screen shows
  live: (changes: [number, number][] | null) => void; // colours shown meanwhile, not written (null: the picture's again)
  write: (changes: [number, number][], what: string, key: string | null) => boolean; // one ROM edit
  build: () => void; // the side panel to build again
}

export class PicturePalette {
  private host: PaletteHost;
  private sel = 1;
  private selEnd = 1; // the range's other end (in the same palette), for a gradient
  private clip: number[] | null = null;

  constructor(host: PaletteHost) { this.host = host; }

  private transparent(i: number): boolean { return i > 0 && (i & 15) === 0; }
  private rowIdx(): number[] { const r = this.sel & 0xf0; return Array.from({ length: 16 }, (_, c) => r + c); }
  private write(changes: [number, number][], what: string, key: string | null = null): void {
    const ch = changes.filter(([i, v]) => i < PICTURE_COLOURS && this.host.colour(i) !== v);
    if (ch.length && this.host.write(ch, what, key)) this.host.live(ch); // (shown at once; the picture's own when its change is told)
  }

  panel(): HTMLElement[] {
    const host = this.host, game = host.gameColours(), lo = Math.min(this.sel, this.selEnd), hi = Math.max(this.sel, this.selEnd);
    const swatches: HTMLElement[] = [];
    const grid = h('div', { class: 'presents-pal' });
    for (let i = 0; i < PICTURE_COLOURS; i++) {
      const own = game.includes(i), sw = h('div', {
        class: `pt-sw${i === this.sel ? ' sel' : ''}${lo !== hi && i >= lo && i <= hi ? ' range' : ''}${this.transparent(i) ? ' locked' : ''}${own ? ' animated' : ''}`,
        style: { background: cssOf(host.colour(i)) },
        title: `Color ${name(i)}${i === 0 ? ' – the back area color' : this.transparent(i) ? ' – transparent: the back area color shows' : ''}${own ? ' – the game writes this color itself while the screen shows: the picture\'s never shows' : ''}`,
      });
      sw.addEventListener('mousedown', (e) => {
        e.preventDefault();
        if (e.shiftKey && (this.sel >> 4) === (i >> 4)) this.selEnd = i; else this.sel = this.selEnd = i;
        host.build();
      });
      swatches.push(sw);
      grid.append(sw);
    }
    const i = this.sel, c = host.colour(i);
    const big = h('div', { class: 'pt-big', style: { background: cssOf(c) } });
    const out: HTMLElement[] = [
      h('div', { class: 'panel-title' }, 'Palette'),
      h('p', { class: 'hint game-screen-about' }, `The picture's ${ROWS} palettes of 16 colors, a row each; a tile is drawn in one of them. Shift+click marks a range of a palette.`),
      grid,
      h('div', { class: 'prop game-field presents-pal-tools' },
        h('button', { title: 'Copy the selected palette (16 colors) (Ctrl+C)', onclick: () => this.copyRow() }, 'Copy palette'),
        h('button', { title: 'Paste the copied palette into the selected one (Ctrl+V)', onclick: () => this.pasteRow() }, 'Paste palette'),
        h('button', { title: 'The colors between the ends of the marked range become a gradient', onclick: () => this.gradient() }, 'Gradient'),
        menuButton({ label: 'Import/Export', items: [
          { label: 'Import (.pal) …', title: `Take the picture's ${PICTURE_COLOURS} colors from a .pal file (RGB): its palettes 0–${ROWS - 1}`, onClick: () => void this.importPal() },
          { label: 'Export (.pal)', title: `The picture's colors as .pal (RGB, 768 bytes; palettes ${ROWS}–F: the sprite palettes as the screen has them)`, onClick: () => void this.exportPal() },
        ] })),
      h('div', { class: 'presents-box' }, big),
      h('div', { class: 'prop game-field' }, h('span', { class: 'prop-title' }, `Color ${name(i)}`), h('span', { class: 'hint' }, `Palette ${hex(i >> 4)}, color ${hex(i & 15)}`)),
    ];
    if (i === 0) out.push(h('p', { class: 'hint game-screen-about' }, 'The back area color: what shows where a tile has no pixel.'));
    if (game.includes(i)) out.push(h('div', { class: 'warn-box presents-box' }, 'The game writes this color itself, every frame while the screen shows (its flashing yellow): a change here never shows.'));
    if (this.transparent(i)) {
      out.push(h('p', { class: 'hint game-screen-about' }, 'Color 0 of a palette is transparent: the back area color (palette 0\'s color 0) shows there. It has no color of its own to set.'));
      return out;
    }
    const fields = colourFields(c, {
      set: (v, merge) => this.write([[i, v]], `color ${name(i)} of the picture`, merge ? `presents-pal:${i}` : null),
      live: (v) => { big.style.background = swatches[i].style.background = cssOf(v); host.live([[i, v]]); },
      picked: () => host.build(),
    });
    for (const row of fields) row.classList.add('game-field');
    out.push(...fields, h('div', { class: 'prop game-field' }, h('label', null, 'SNES value'), h('span', { class: 'mono' }, `$${hex(c, 4)}`)));
    return out;
  }

  private copyRow(): void {
    this.clip = this.rowIdx().map((i) => this.host.colour(i));
    toast(`Palette ${hex(this.sel >> 4)} copied`);
  }
  private pasteRow(): void {
    const clip = this.clip;
    if (!clip) { toast('Copy a palette first'); return; }
    // (color 0 is transparent – the back area color in palette 0 – and stays)
    this.write(this.rowIdx().map((i, c): [number, number] => [i, clip[c]]).filter(([i]) => i & 15), `palette ${hex(this.sel >> 4)} of the picture pasted`);
  }
  private gradient(): void {
    const lo = Math.min(this.sel, this.selEnd), hi = Math.max(this.sel, this.selEnd);
    if (hi - lo < 2) { toast('First mark a range of at least 3 colors with Shift+click'); return; }
    this.write(gradient(this.host.colour(lo), this.host.colour(hi), hi - lo - 1).map((v, k): [number, number] => [lo + 1 + k, v]), 'color gradient in the picture');
  }
  private async exportPal(): Promise<void> {
    const cg = this.host.screen();
    const out = palFileBytes((i) => (i < PICTURE_COLOURS ? this.host.colour(i) : cg ? cg[i * 2] | (cg[i * 2 + 1] << 8) : 0));
    if (await downloadBytes('nintendo-presents.pal', out)) toast('nintendo-presents.pal exported');
  }
  private async importPal(): Promise<void> {
    const f = await pickFile('.pal');
    if (!f) return;
    const colours = palFileColours(new Uint8Array(await f.arrayBuffer()));
    if (!colours) { toast('.pal file must have 768 bytes (256 RGB colors)', 'error'); return; }
    // (the transparent colors are kept as they are: nothing of them shows)
    this.write(colours.slice(0, PICTURE_COLOURS).map((v, i): [number, number] => [i, v]).filter(([i]) => !this.transparent(i)), `${f.name} imported into the picture`);
    toast(`${f.name}: palettes 0–${ROWS - 1} taken as the picture's`);
  }

  // Ctrl+C / Ctrl+V: the selected palette copied and pasted; the arrows move the selection
  key(e: KeyboardEvent): boolean {
    const ctrl = e.ctrlKey || e.metaKey, k = e.key;
    if (ctrl && k.toLowerCase() === 'c') { this.copyRow(); return true; }
    if (ctrl && k.toLowerCase() === 'v') { this.pasteRow(); return true; }
    if (!ctrl && !e.altKey && (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'ArrowUp' || k === 'ArrowDown')) {
      const d = k === 'ArrowLeft' ? -1 : k === 'ArrowRight' ? 1 : k === 'ArrowUp' ? -16 : 16;
      this.sel = this.selEnd = (this.sel + d + PICTURE_COLOURS) % PICTURE_COLOURS;
      this.host.build();
      return true;
    }
    return false;
  }
}
