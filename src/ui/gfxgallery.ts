// The gallery a graphics file is chosen from for a slot: a dialog of cards – the slot's default or "none", ways to a
// new file, then the files that fit, each with a picture. Shared by the graphics workspace's slots (gfx/gfxtab.ts: a
// level's and a submap's) and Nintendo Presents' picture's (presentspicpage.ts).

import { h, modal } from './dom.ts';

export interface GalleryChoice {
  code: number; // what choosing it gives
  label: string;
  sub: string; // the line under the label
  active?: boolean; // what the slot has now
  add?: boolean; // a way to a new file, not a file
  draw?: (c: HTMLCanvasElement) => void; // its picture (128 × 32; none: a dash, or a plus for a way to a new file)
}

// the choice's code; null: cancelled
export function chooseFromGallery(title: string, choices: GalleryChoice[]): Promise<number | null> {
  return new Promise((done) => {
    const grid = h('div', { class: 'gt-gallery' });
    for (const ch of choices) {
      let img: HTMLElement;
      if (ch.draw) { const c = h('canvas', { width: 128, height: 32, class: 'gt-gal-img' }); ch.draw(c); img = c; } else img = h('div', { class: 'gt-gal-none' }, ch.add ? '+' : '—');
      grid.append(h('div', { class: `gt-gal-item${ch.add ? ' gt-gal-new' : ''}${ch.active ? ' active' : ''}`, onclick: () => { done(ch.code); dlg.close(); } },
        img, h('b', { class: ch.add ? '' : 'mono' }, ch.label), h('span', { class: 'hint' }, ch.sub)));
    }
    const dlg = modal(title, h('div', { class: 'gt-gallery-wrap' }, grid), [{ label: 'Cancel' }], () => done(null));
  });
}
