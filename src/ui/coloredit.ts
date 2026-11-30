// The fields a 15-bit colour is edited with: a slider and a number for each of red, green and blue (0–31), the HTML
// colour as text and the browser's colour picker. Shared by the palette editors (gfx/palettetab.ts: a level's and a
// submap's colours; presentspalette.ts: Nintendo Presents' picture's).

import { h } from './dom.ts';
import { snesColorToRGBA } from '../core/gfx.ts';

export function rgbOf(c: number): [number, number, number] {
  return [c & 31, (c >> 5) & 31, (c >> 10) & 31];
}
export function cssOf(c: number): string {
  const v = snesColorToRGBA(c);
  return `rgb(${v & 255},${(v >> 8) & 255},${(v >> 16) & 255})`;
}
const to8 = (v: number) => (v << 3) | (v >> 2);
export function htmlOf(c: number): string {
  return '#' + rgbOf(c).map((v) => to8(v).toString(16).padStart(2, '0')).join('');
}
// an HTML colour rounded down to the 15-bit colour (null: not one)
export function parseHtml(s: string): number | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(s.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return ((n >> 19) & 31) | (((n >> 11) & 31) << 5) | (((n >> 3) & 31) << 10);
}

export interface ColourFieldsOptions {
  // the colour set; merge: one of a run of changes of this colour that are one step to undo (a slider dragged, the
  // picker's colour moved)
  set: (v: number, merge: boolean) => void;
  live: (v: number) => void; // a slider moving: the colour shown meanwhile, not set yet
  picked: () => void; // the browser's colour picker closed
}

// the rows of fields for the colour `c` (.prop rows)
export function colourFields(c: number, o: ColourFieldsOptions): HTMLElement[] {
  const vals = rgbOf(c), cur = () => vals[0] | (vals[1] << 5) | (vals[2] << 10);
  const htmlIn = h('input', { class: 'mono', value: htmlOf(c), size: 8, spellcheck: false, title: 'HTML color; rounded to the 15-bit SNES color' });
  htmlIn.addEventListener('change', () => { const v = parseHtml(htmlIn.value); if (v === null) htmlIn.value = htmlOf(c); else o.set(v, false); });
  const picker = h('input', { type: 'color', value: htmlOf(c) });
  picker.addEventListener('input', () => { const v = parseHtml(picker.value); if (v !== null) o.set(v, true); });
  picker.addEventListener('change', () => { picker.blur(); o.picked(); });
  const sliders = ['Red', 'Green', 'Blue'].map((l, k) => {
    const inp = h('input', { type: 'range', min: 0, max: 31, value: String(vals[k]), class: `pt-slider pt-${'rgb'[k]}` });
    const num = h('input', { type: 'number', min: 0, max: 31, value: String(vals[k]), class: 'pt-num' });
    inp.addEventListener('input', () => { vals[k] = Number(inp.value); num.value = inp.value; o.live(cur()); });
    inp.addEventListener('change', () => o.set(cur(), true));
    num.addEventListener('change', () => { vals[k] = Math.max(0, Math.min(31, Number(num.value) | 0)); o.set(cur(), false); });
    return h('div', { class: 'prop' }, h('label', null, l), inp, num);
  });
  return [...sliders, h('div', { class: 'prop' }, h('label', null, 'HTML color'), htmlIn, picker)];
}
