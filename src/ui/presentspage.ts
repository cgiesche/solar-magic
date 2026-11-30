// The Game workspace's Nintendo Presents page (CONTEXT.md): the screen as the game shows it, which is a picture the
// editor's patch draws (CONTEXT.md "Picture") – to begin with the game's logo –, and beside it the picture's editor
// (presentspicpage.ts) in tabs (ADR 0015: what is worked with now): "Picture" – the time and the fades, with a button
// that plays the screen as the game shows it and sounds, the sound, the graphics slots, the picture from an image, the reset to the game's
// logo –, "Paint" and "Palette". On every tab the mouse paints the tilemap on the screen with the brush.

import type { App } from './app.ts';
import { h, toast, pickerOpen } from './dom.ts';
import { iconLabel } from './icons.ts';
import type { LevelEmulator } from '../core/levelemu.ts';
import type { ReachedScreen } from '../core/pregame.ts';
import { PictureEditor } from './presentspicpage.ts';
import { isImageFile } from './presentsimport.ts';
import { PAINT_HINT } from './brushsurface.ts';
import { PresentsPlay } from '../core/presents.ts';
import { apuReady, loadApu } from '../core/apu.ts';
import { AudioOut } from './audio.ts';
import { hidePickerPreview } from './pickerview.ts';

const W = 256, H = 224;
const FPS = 60.0988; // the game's frames per second
const AUDIO_LEAD = 1800; // sample pairs a play keeps queued at first (~56 ms; grows after underruns)
const BLACK_MS = 400; // how long a play's last frame – the black screen it ends on – stays before the picture is back
const REACH_MS = 600; // the pause in the changes of the screen's attributes after which the game is run to the screen again
type Tab = 'picture' | 'paint' | 'palette';
const TABS: { id: Tab; label: string; title: string }[] = [
  { id: 'picture', label: 'Picture', title: 'The screen\'s time and fades, the picture\'s graphics slots, a picture from an image, the game\'s logo again' },
  { id: 'paint', label: 'Paint', title: 'The picture painted with a brush of its tiles' },
  { id: 'palette', label: 'Palette', title: 'The picture\'s 8 palettes' },
];

export interface PresentsHost {
  app: App;
  status: (text: string) => void; // the status bar
  shown: () => boolean; // the page is the one shown
  reach: () => void; // the game run to the screen again, and the page shown with it (show)
}

export class PresentsPage {
  readonly canvas = h('canvas', { class: 'game-canvas', width: W, height: H }); // the picture (sized by the workspace's zoom)
  readonly root: HTMLElement; // the picture with the brush's frames
  readonly side = h('div', { class: 'panel game-pick presents-side' });
  private host: PresentsHost;
  private emu: LevelEmulator | null = null;
  private screen: ReachedScreen | null = null;
  private picture: PictureEditor; // the picture's editor: its tabs (presentspicpage.ts)
  private tab: Tab = 'picture';
  private play: { run: PresentsPlay; audio: AudioOut; raf: number; last: number; acc: number; ended: number | null } | null = null; // (ended: when the play's last frame was put on the canvas)
  private starting: AudioOut | null = null; // a play waiting for the sound emulator to load: its audio output
  // The screen's attributes changed (a time, a fade, the sound) and the page still has the machine of before: the
  // picture is the same, what the game does on the screen may not be. The timer that runs the game to the screen
  // again once the changes pause (0: none) – not with every step of a number, which is what made each one slow.
  private reachTimer = 0;
  private playButton = h('button', { onclick: () => (this.play ? this.stopPlay() : this.startPlay()) });

  constructor(host: PresentsHost) {
    this.host = host;
    this.picture = new PictureEditor({
      app: host.app, canvas: this.canvas, status: host.status,
      painting: () => !this.play,
      draw: () => { if (!this.play) this.draw(); },
      build: () => this.build(),
    });
    this.root = this.picture.surface.root;
    // the tile sheet follows the panel's width, drawn anew when it needs other screen pixels per pixel
    new ResizeObserver(() => requestAnimationFrame(() => {
      if (this.emu && this.side.isConnected && this.tab === 'paint' && this.picture.sheetStale(this.side)) this.build();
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

  // The page of the screen as reached: the picture and the side panel drawn. Throws what the emulated game threw.
  show(emu: LevelEmulator, screen: ReachedScreen): void {
    this.leave();
    this.emu = emu;
    this.screen = screen;
    this.picture.show(emu, screen.state);
    this.draw();
    this.build();
    this.host.status(PAINT_HINT);
  }
  // The ROM changed while the page is shown: whether the page showed it itself – only the picture's own bytes changed
  // (a stroke, a colour, a slot), which the machine it has shows with the picture put, or the screen's attributes with
  // them, after which the game is run to the screen again when the changes pause (reachLater). False: the game is to
  // be run to the screen again now (show).
  romChanged(): boolean {
    const kind = this.emu && this.screen ? this.picture.romChanged() : null;
    if (!kind) return false;
    if (kind === 'attributes') this.reachLater();
    if (!this.play) this.draw();
    this.build();
    return true;
  }
  // The game run to the screen again after a pause – and not under what is being done: while the screen is played (a
  // play runs the ROM as it is from power-on), a stroke is painted, a colour picked or a value entered, it waits on.
  private reachLater(): void {
    clearTimeout(this.reachTimer);
    this.reachTimer = window.setTimeout(() => {
      this.reachTimer = 0;
      if (!this.host.shown()) return;
      if (this.play || this.starting || this.picture.painting || this.picture.entering || pickerOpen(this.side)) this.reachLater(); else this.host.reach();
    }, REACH_MS);
  }
  // the page left, or shown anew: a stroke is dropped, the play ends
  leave(): void {
    clearTimeout(this.reachTimer);
    this.reachTimer = 0;
    this.picture.leave();
    this.starting?.close();
    this.starting = null;
    if (this.play) { cancelAnimationFrame(this.play.raf); this.play.audio.close(); this.play = null; this.labelPlay(); }
  }
  // the picture's size on the screen changed (the workspace's zoom): the brush's frames follow
  zoomed(): void { this.picture.surface.frames(); }
  // Esc: a stroke cancelled, the play stopped; on the palette's tab its keys; whether it was taken
  key(e: KeyboardEvent): boolean {
    if (e.key !== 'Escape') return this.tab === 'palette' && this.picture.palette.key(e);
    if (this.picture.key(e)) return true;
    if (this.play) { this.stopPlay(); return true; }
    return false;
  }
  private setTab(tab: Tab): void {
    if (tab === this.tab) return;
    this.picture.leave();
    this.tab = tab;
    this.draw();
    this.build();
    this.side.scrollTop = 0; // (another tab's content: from its top)
  }

  // the screen's picture: the emulated game's (while the picture is painted: with that)
  private draw(): void {
    const view = this.picture.view, ctx = this.canvas.getContext('2d')!;
    if (!view) return;
    const img = ctx.createImageData(W, H);
    new Uint32Array(img.data.buffer).set(view.frame);
    ctx.putImageData(img, 0, 0);
    this.picture.surface.frames();
  }

  // ---- the screen played ----
  private labelPlay(): void {
    this.playButton.replaceChildren(...(this.play ? ['Stop'] : iconLabel('play', 'Play')));
    this.playButton.title = this.play ? 'Stop (Esc): back to the picture' : 'Plays the screen as the game shows it from power-on, in its time and with its sound, until it has faded to black';
  }
  // (the audio output must begin within the click; the sound emulator loads once – without it the play is silent)
  private startPlay(): void {
    if (!this.emu || !this.screen || this.play || this.starting) return;
    const audio = this.starting = new AudioOut(AUDIO_LEAD);
    const go = () => { if (this.starting === audio) { this.starting = null; this.beginPlay(audio); } };
    if (apuReady()) go(); else loadApu().catch(() => undefined).then(go);
  }
  private beginPlay(audio: AudioOut): void {
    if (!this.emu || !this.screen || this.play || !this.host.shown()) { audio.close(); return; }
    try {
      this.play = { run: new PresentsPlay(this.emu, this.screen, true), audio, raf: 0, last: performance.now(), acc: 0, ended: null };
    } catch (e) { audio.close(); toast(String(e instanceof Error ? e.message : e), 'error'); return; }
    this.picture.leave();
    this.labelPlay();
    this.picture.surface.frames();
    this.play.raf = requestAnimationFrame((t) => this.tick(t));
  }
  private stopPlay(note = PAINT_HINT): void {
    if (!this.play) return;
    cancelAnimationFrame(this.play.raf);
    this.play.audio.close();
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
    const frame = (): boolean => {
      if (!p.run.frame()) return false;
      if (p.run.audio) p.audio.push(p.run.audio);
      return ran = true;
    };
    try {
      if (p.audio.ready && p.run.hasSound) {
        // paced by the audio clock: its lead kept queued
        p.acc = 0;
        for (let n = 0; n < 4 && p.audio.buffered() < p.audio.lead; n++) if (!frame()) break;
      } else for (; p.acc >= 1; p.acc--) if (!frame()) break;
    } catch (e) {
      this.stopPlay(`The emulated game stopped: ${e instanceof Error ? e.message : e}`);
      return;
    }
    if (ran) {
      const ctx = this.canvas.getContext('2d')!, img = ctx.createImageData(W, H);
      new Uint32Array(img.data.buffer).set(p.run.ppu.frame);
      ctx.putImageData(img, 0, 0);
      this.host.status(`Playing: frame ${p.run.frames} from power-on${p.run.shown ? `, ${p.run.shown} on the screen` : ''}${p.run.fading ? ', fading to black' : ''}${!p.run.hasSound || p.audio.failed ? (window.isSecureContext ? ' · No sound' : ' · No sound (needs https or localhost)') : ''} · Esc stops`);
    }
    // The play's last frame is the black one: it stays for a moment before the picture is back – put on the canvas
    // and replaced in the same tick it was never painted (#587).
    if (p.run.ended) {
      const r = p.run;
      p.ended ??= now;
      if (now - p.ended >= BLACK_MS) {
        this.stopPlay(r.shown ? `Played: the game was on this screen for ${r.shown} frames (${(r.shown / FPS).toFixed(1)} s) and black ${r.fading} frames after it; ${r.frames} frames from power-on`
          : 'Played: the game did not get to this screen');
        return;
      }
    }
    p.raf = requestAnimationFrame((t) => this.tick(t));
  }

  // ---- the side panel ----
  // the tabs and the one shown
  private build(): void {
    if (!this.emu || !this.picture.view || pickerOpen(this.side)) return; // (an open colour picker closes when its field is replaced: built when it is done)
    const tabs = h('div', { class: 'tabbar ow-side-tabs presents-tabs', role: 'tablist' },
      TABS.map((t) => h('button', { class: t.id === this.tab ? 'active' : '', role: 'tab', 'aria-selected': String(t.id === this.tab), title: t.title, onclick: () => this.setTab(t.id) }, t.label)));
    const p = this.picture;
    hidePickerPreview(this.side);
    this.side.replaceChildren(tabs, ...(this.tab === 'paint' ? p.paintPanel(this.side) : this.tab === 'palette' ? p.palettePanel() : p.picturePanel(this.playButton)));
  }
}
