// Test play: runs the edited level in the built-in emulator (video, sound, input) – or the game from the
// overworld (core/playsession.ts fromOverworld), or from power-on (powerOn: the pre-game in sequence, with empty save
// files or the save file of an event progress, core/savefile.ts). The sound unit is emulated too (apu.ts): the game uploads and
// plays its music and sound effects itself.

import { countEvent } from './stats.ts';
import type { App } from './app.ts';
import { h, modal, toast } from './dom.ts';
import { LevelEmulator } from '../core/levelemu.ts';
import type { PPU } from '../core/ppu.ts';
import { PlaySession } from '../core/playsession.ts';
import { progressSram } from '../core/savefile.ts';
import { hex } from '../core/names.ts';
import type { StartEntrance } from '../core/level.ts';
import { l1XY } from '../core/overworld.ts';
import type { ProgressSave } from '../core/owprogress.ts';
import { progressKey, progressWords, type EventProgress } from '../core/eventset.ts';
import { Apu, apuReady, loadApu } from '../core/apu.ts';
import { AudioOut } from './audio.ts';
import { musicPlayer } from './musicplayer.ts';
import { RAM, PAD, GM, marioX, marioY, levelLoaded } from '../core/ram.ts';
import { SlotWatch } from '../core/slotwatch.ts';
import { DeathWatch } from '../core/deaths.ts';
import { addDeath, removeDeath, levelVersion, type DeathMark } from './deathmarks.ts';
import { projectId } from '../core/projectid.ts';
import { PlayLog, type DeathEvent } from '../core/playlog.ts';
import { REWIND_EVERY, REWIND_STATES } from '../core/rewind.ts';
import { playMeter, GRAPH_FRAMES } from './playmeter.ts';
import { applyTriggers, emptyTriggerView, customOn, switchName, isCustom, isManual, isOneShot, CUSTOM, MANUAL, ONE_SHOT } from '../core/extrigger.ts';
import { shownSwitches } from './triggerpanel.ts';
import { SaveSlot } from '../core/savestate.ts';
import type { SnesState } from '../core/snes.ts';
import { iconLabel } from './icons.ts';

export const KEYMAP: Record<string, number> = {
  ArrowUp: PAD.up, ArrowDown: PAD.down, ArrowLeft: PAD.left, ArrowRight: PAD.right,
  x: PAD.b, X: PAD.b, // B: jump
  z: PAD.y, Z: PAD.y, y: PAD.y, Y: PAD.y, // Y: run / fire
  s: PAD.a, S: PAD.a, // A: spin jump
  a: PAD.x, A: PAD.x, // X
  Enter: PAD.start, Shift: PAD.select, q: PAD.l, Q: PAD.l, w: PAD.r, W: PAD.r,
};

// Gamepad API "standard" layout, by position (an SNES-style pad lines up 1:1, an Xbox pad's bottom button is B)
const PADMAP: [number, number][] = [
  [0, PAD.b], [1, PAD.a], [2, PAD.y], [3, PAD.x], // bottom = B, right = A, left = Y, top = X
  [4, PAD.l], [5, PAD.r], [6, PAD.l], [7, PAD.r], // shoulders and triggers = L / R
  [8, PAD.select], [9, PAD.start], // Select, Start
  [12, PAD.up], [13, PAD.down], [14, PAD.left], [15, PAD.right], // d-pad
];
const PAD_PAUSE = 16; // home / guide button
const PAD_SELECT = 8, PAD_L = [4, 6], PAD_R = [5, 7]; // Select+L saves the state, Select+R loads it
const PAD_COMBO = PAD.select | PAD.l | PAD.r; // Select, L, R: not passed to the game while a combo is held
const PAD_REWIND = [10, 11]; // a stick pressed: rewind while held
const REWIND_KEY = 'Backspace';
const REWIND_STEP_MS = 50; // a state kept (REWIND_EVERY frames) stepped back per this: twice the game's speed
const AUDIO_LEAD = 1800; // sample pairs to keep queued at first (~56 ms; grows after underruns)

// buttons of all connected gamepads; pause: the pause button is held on one of them; save / load: Select+L /
// Select+R held on one of them (Select, L and R are then left out of bits); rewind: a stick pressed on one of them
export function readPads(): { bits: number; pause: boolean; save: boolean; load: boolean; rewind: boolean; names: string[] } {
  let bits = 0, pause = false, save = false, load = false, rewind = false;
  const names: string[] = [];
  for (const p of navigator.getGamepads?.() ?? []) {
    if (!p || !p.connected) continue;
    names.push(p.id.replace(/\s*\(.*$/, '') || `Gamepad ${p.index + 1}`);
    const pressed = (i: number) => !!p.buttons[i]?.pressed;
    let pb = 0;
    for (const [i, bit] of PADMAP) if (pressed(i)) pb |= bit;
    if (pressed(PAD_PAUSE)) pause = true;
    if (PAD_REWIND.some(pressed)) rewind = true;
    const sel = pressed(PAD_SELECT), l = sel && PAD_L.some(pressed), r = sel && PAD_R.some(pressed);
    if (l) save = true;
    if (r) load = true;
    bits |= l || r ? pb & ~PAD_COMBO : pb;
    const ax = p.axes[0] ?? 0, ay = p.axes[1] ?? 0;
    if (ax < -0.5) bits |= PAD.left; else if (ax > 0.5) bits |= PAD.right;
    if (ay < -0.5) bits |= PAD.up; else if (ay > 0.5) bits |= PAD.down;
  }
  return { bits, pause, save, load, rewind, names };
}

let testEmu: LevelEmulator | null = null;
let soundMuted = false; // kept between test runs
// the one savestate (F5 / F8): kept between test runs, for its level on the ROM as it was then
const saveSlot = new SaveSlot<SnesState>();

// where test play starts: the open level (at: Mario's start tile instead of the main entrance, with the camera
// start, options and action of the entrance played from – PlaySession.test; show: a message box open once the level
// runs, messages.ts messageToShow; yoshi: Mario brings Yoshi along), or the overworld (a new game at the event
// progress with its save – owprogress.ts, none: a new file's –, Mario on layer 1 tile `tile` – < 0: at the start
// position; PlaySession.fromOverworld; showLevel: shows a tile of a level in the level editor, when a moment of the
// meters is shown), or power-on (the console switched on: nothing skipped; file: the save file the game finds as its
// file A – the event progress's, made by the game's own save, savefile.ts – none: empty save files, the intro plays)
type Start = { tx: number; ty: number; entrance?: StartEntrance };
type ShowMessage = { message: number; yoshi: boolean };
type ShowLevel = (level: number, at: { x: number; y: number }) => void;
type Origin = { kind: 'level'; at?: Start; show?: ShowMessage } | { kind: 'overworld'; tile: number; progress: EventProgress; save?: ProgressSave; showLevel: ShowLevel }
  | { kind: 'powerOn'; file?: { progress: EventProgress; save?: ProgressSave }; showLevel: ShowLevel };

// fromSave: from the savestate instead of the start (when there is a usable one)
export function openTestPlay(app: App, at?: Start, fromSave = false, show?: ShowMessage): void {
  begin(app, { kind: 'level', at, show }, fromSave);
}
// the game from the overworld: the events of the overworld view's event progress passed (eventset.ts) with the save
// learned for it (App.progressSave), Mario on layer 1 tile `tile` (l1Index; < 0: at the start position); the levels
// entered from there are the ROM's
// (save: while it is being learned, what gives it: the test starts then, the sound started within the key press)
export function openOverworldTestPlay(app: App, tile: number, progress: EventProgress, save: ProgressSave | Promise<ProgressSave | null | undefined>, showLevel: ShowLevel, fromSave = false): void {
  const o: Origin = { kind: 'overworld', tile, progress, showLevel };
  if (save instanceof Promise) begin(app, o, fromSave, save.then((v) => { o.save = v ?? undefined; }));
  else begin(app, { ...o, save }, fromSave);
}

// the game from power-on: Nintendo Presents, the title screen with its movement, file select, player select and – on
// an empty file – the intro, as a player sees them. file: the save file A the game finds, of the event progress with
// the save learned for it (as openOverworldTestPlay); null: empty save files
export function openPowerOnPlay(app: App, file: { progress: EventProgress; save: ProgressSave | Promise<ProgressSave | null | undefined> } | null, showLevel: ShowLevel, fromSave = false): void {
  if (!file) { begin(app, { kind: 'powerOn', showLevel }, fromSave); return; }
  const made: { progress: EventProgress; save?: ProgressSave } = { progress: file.progress };
  const o: Origin = { kind: 'powerOn', file: made, showLevel };
  if (file.save instanceof Promise) begin(app, o, fromSave, file.save.then((v) => { made.save = v ?? undefined; }));
  else { made.save = file.save; begin(app, o, fromSave); }
}

// (ready: what the start waits for besides the sound emulator)
function begin(app: App, o: Origin, fromSave: boolean, ready?: Promise<void>): void {
  countEvent({ name: 'Test play', from: o.kind === 'powerOn' ? 'power-on' : o.kind });
  // saved first: the game loads the level from the ROM again when Mario dies and enters it again
  if (app.dirty) app.saveLevel(true);
  // the game plays its own music
  musicPlayer.stop();
  // the sound emulator loads once; the audio context must start within the key press or click
  const audio = new AudioOut(AUDIO_LEAD);
  if (!apuReady() || ready) {
    const go = () => start(app, o, audio, fromSave);
    Promise.all([apuReady() ? undefined : loadApu().catch(() => {}), ready]).then(go, go);
    return;
  }
  start(app, o, audio, fromSave);
}

// the savestate's place: a level's number, a test from the overworld's by its tile and event progress
const slotOf = (app: App, o: Origin) => (o.kind === 'level' ? app.level.number : o.kind === 'overworld' ? `ow:${o.tile}:${progressKey(o.progress)}` : `power:${o.file ? progressKey(o.file.progress) : 'empty'}`);

function start(app: App, o: Origin, audio: AudioOut, fromSave: boolean): void {
  if (!testEmu || testEmu.rom !== app.rom) {
    testEmu = new LevelEmulator(app.rom);
    if (apuReady()) testEmu.snes.apu = new Apu();
    testEmu.boot();
  }
  const emu = testEmu;
  const saved = fromSave ? saveSlot.get(app.rom, slotOf(app, o), app.dirty) : null;
  let p: PlaySession, ok = true;
  if (saved) p = PlaySession.resume(emu);
  else if (o.kind === 'level') {
    const lv = app.level;
    p = PlaySession.test(emu, lv.number, {
      ov: app.buildOverrides(), show: o.show,
      at: o.at && { ...o.at, level: { secondary: lv.secondary, maxScreen: lv.header.screens - 1, rows: app.entranceRows() } },
    });
    ok = p.render?.ok === true;
  } else if (o.kind === 'powerOn') {
    let sram: Uint8Array | null = null;
    if (o.file) {
      // (made on an emulator of its own, without the sound unit: the game run to its save prompt and saved there,
      // then loaded from power-on to know the save is the one asked for)
      let why = '';
      try {
        const maker = new LevelEmulator(app.rom);
        maker.adoptBoot(app.emu.snapshot);
        ({ sram, why } = progressSram(maker, o.file.progress, o.file.save));
      } catch (e) { why = String(e instanceof Error ? e.message : e); }
      if (!sram) { ok = false; toast(`No save file of the event progress – ${why}. Started with empty save files.`, 'error'); }
    }
    p = PlaySession.powerOn(emu, sram ?? undefined);
  } else {
    try { p = PlaySession.fromOverworld(emu, o.tile, o.progress, o.save); } catch (e) { p = PlaySession.resume(emu); ok = false; toast(`The overworld did not load: ${e instanceof Error ? e.message : e}`, 'error'); }
  }
  const ppu = p.attachPPU();
  // with the PPU attached: the frame on screen is part of the state
  if (saved) p.load(saved);
  play(app, o, audio, p, ppu, ok, !!saved);
}

// where a play from power-on is, by the game mode: the pre-game's screens (CONTEXT.md), then the overworld
function pregameName(mode: number): string {
  return mode <= GM.presents ? 'Nintendo Presents' : mode <= GM.title ? 'Title screen' : mode === GM.fileSelect ? 'File select' : mode === GM.fileErase ? 'File erase'
    : mode === GM.playerSelect ? 'Player select' : mode <= GM.overworld ? 'Overworld' : 'Loading';
}

// what the title says the test starts from
function originText(app: App, o: Origin): string {
  if (o.kind === 'level') return `Level ${hex(app.level.number, 3)}${o.at ? ` from ${hex(o.at.tx, 2)}/${hex(o.at.ty, 2)}` : ''}`;
  if (o.kind === 'powerOn') return `From power-on, ${o.file ? `save file A: the map ${progressWords(o.file.progress)}` : 'empty save files'}`;
  const { x, y } = l1XY(o.tile);
  return `Overworld, ${o.tile < 0 ? 'start position' : `tile ${hex(x, 2)},${hex(y, 2)} (${o.tile >= 0x400 ? 'submaps' : 'main map'})`}, the map ${progressWords(o.progress)}`;
}

function play(app: App, o: Origin, audio: AudioOut, p: PlaySession, ppu: PPU, ok: boolean, fromSave: boolean): void {
  const lv = app.level, slot = slotOf(app, o);
  const canvas = h('canvas', { width: 256, height: 224, class: 'play-canvas', tabIndex: 0 });
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(256, 224);
  const info = h('div', { class: 'hint' });
  // the sprite slots and Mario's deaths, watched from here on
  const watch = p.watch((s) => new SlotWatch(s)), deaths = p.watch((s) => new DeathWatch(s));
  // states kept to rewind to; the log can go back as far
  p.keepRewind();
  const log = new PlayLog(GRAPH_FRAMES, REWIND_EVERY * REWIND_STATES);
  // the death markers kept in this test (taken back when it rewinds to before a death); deathsChanged: the level view
  // shows other markers
  const marks = new Map<DeathEvent, DeathMark>(), project = projectId(app.rom);
  let deathsChanged = false;
  const meter = playMeter(log, (tx, ty, level = lv.number) => {
    m.close();
    if (o.kind !== 'level') o.showLevel(level, { x: tx, y: ty });
    else app.showUse(level, { x: tx, y: ty });
  }, (id) => app.spriteLabel(id));
  let keys = 0;
  let running = true;
  let paused = false;
  let last = performance.now();
  let acc = 0;
  let padPause = false;
  let padSave = false, padLoad = false;
  let padNames: string[] = [];
  // rewinding: the key or a pad's rewind button held; rewindAt: when the last step back was; rewindEnd: no older state kept
  let keyRewind = false, rewinding = false, rewindAt = 0, rewindEnd = false;
  // a brief note in the info line (savestate saved / loaded), until `until`
  let note = '', noteUntil = 0;
  const say = (t: string) => { note = t; noteUntil = performance.now() + 2000; };
  const usable = () => saveSlot.get(app.rom, slot, app.dirty);
  const saveState = () => { saveSlot.save(app.rom, slot, p.save()); say('State saved'); showRestartSaved(); };
  const loadState = () => {
    const st = usable();
    if (!st) { say('No savestate'); showRestartSaved(); return; }
    p.load(st);
    log.cut();
    audio.resync();
    say('State loaded');
  };
  audio.setMuted(soundMuted);
  const onKey = (down: boolean) => (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return; // the trigger's frame
    const bit = KEYMAP[e.key];
    if (e.key === 'p' || e.key === 'P') { if (down) setPaused(!paused); e.preventDefault(); return; }
    if (e.key === 'm' || e.key === 'M') { if (down) { soundMuted = !soundMuted; audio.setMuted(soundMuted || rewinding); } e.preventDefault(); return; }
    if (e.key === REWIND_KEY) { keyRewind = down; e.preventDefault(); e.stopPropagation(); return; }
    if (e.key === 'F5' || e.key === 'F8') {
      e.preventDefault(); // F5 would reload the page
      e.stopPropagation();
      if (down && !e.repeat) { if (e.key === 'F5') saveState(); else loadState(); }
      return;
    }
    if (bit === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    keys = down ? keys | bit : keys & ~bit;
  };
  const kd = onKey(true), ku = onKey(false);
  window.addEventListener('keydown', kd, true);
  window.addEventListener('keyup', ku, true);
  // (a key released in another window: its keyup never comes)
  const blur = () => { keys = 0; keyRewind = false; };
  window.addEventListener('blur', blur);
  const setPaused = (p: boolean) => { paused = p; audio.resync(); };
  const frame = () => {
    let busy = 0;
    try { busy = p.frame(keys | readPads().bits); } catch (e) { info.textContent = `Emulation error: ${e}`; paused = true; }
    if (p.audio) audio.push(p.audio);
    const frames = p.frames;
    log.frame(frames, watch.usedAll(), watch.take(), busy, marioX(p.wram), marioY(p.wram), p.mode === GM.level ? levelLoaded(p.wram) : undefined);
    // kept as markers in the level he died in
    for (const d of deaths.take()) {
      marks.set(log.died(frames, d), addDeath(project, d, levelVersion(app.rom, d.level)));
      deathsChanged = true;
    }
  };
  // one step back (the frame on screen is the state's): the log and the death markers as then
  const stepBack = () => {
    const f = p.rewind();
    rewindEnd = f === null;
    if (f === null) return;
    for (const d of log.rewindTo(f) ?? []) {
      const mark = marks.get(d);
      if (mark) { removeDeath(project, d.level, mark); marks.delete(d); }
    }
  };
  // the rewind button pressed or released: the sound off while rewinding, in time again after
  const setRewinding = (on: boolean, t: number) => {
    if (on === rewinding) return;
    rewinding = on;
    rewindEnd = false;
    rewindAt = t - REWIND_STEP_MS;
    audio.setMuted(on || soundMuted);
    if (!on) { audio.resync(); acc = 0; }
  };
  const loop = (t: number) => {
    if (!running) return;
    acc += Math.min(100, t - last);
    last = t;
    const pad = readPads();
    if (pad.pause && !padPause) setPaused(!paused);
    padPause = pad.pause;
    if (pad.save && !padSave) saveState();
    padSave = pad.save;
    if (pad.load && !padLoad) loadState();
    padLoad = pad.load;
    padNames = pad.names;
    setRewinding(keyRewind || pad.rewind, t);
    let n = 0;
    if (rewinding) {
      if (t - rewindAt >= REWIND_STEP_MS) { rewindAt = t; stepBack(); }
    } else if (audio.ready && p.hasSound) {
      // paced by the audio clock: keep ~3 frames queued
      acc = 0;
      while (!paused && audio.buffered() < audio.lead && n < 4) { frame(); n++; }
    } else {
      while (acc >= 1000 / 60 && n < 4) {
        acc -= 1000 / 60;
        if (!paused) frame();
        n++;
      }
    }
    new Uint32Array(img.data.buffer).set(ppu.frame);
    ctx.putImageData(img, 0, 0);
    meter.update();
    // (from the overworld: the level being played, while one is)
    const where = o.kind === 'level' ? `Level ${hex(lv.number, 3)}` : p.mode === GM.level ? `Level ${hex(levelLoaded(p.wram), 3)}` : o.kind === 'powerOn' ? pregameName(p.mode) : 'Overworld';
    const rewind = rewinding ? (rewindEnd ? ' · Rewind: no older state kept' : ' · Rewinding') : '';
    info.textContent = `${where} · Frame ${p.frames}${paused ? ' · Pause' : ''}${rewind} · Game mode ${hex(p.mode, 2)}`
      + (note && t < noteUntil ? ` · ${note}` : '')
      + (padNames.length ? ` · Gamepad: ${padNames.join(', ')}` : ' · Gamepad: none detected (press a button)')
      + (!p.hasSound || audio.failed ? (window.isSecureContext ? ' · No sound' : ' · No sound (needs https or localhost)') : soundMuted ? ' · Sound off (M)' : '');
    schedule();
  };
  // requestAnimationFrame pauses in hidden tabs; fall back to timers there
  const schedule = () => { if (document.hidden) setTimeout(() => loop(performance.now()), 16); else requestAnimationFrame(loop); };
  schedule();
  const stop = () => {
    if (!running) return;
    running = false;
    if (deathsChanged) app.emit('change'); // the level view shows them
    p.close();
    audio.close();
    window.removeEventListener('keydown', kd, true);
    window.removeEventListener('keyup', ku, true);
    window.removeEventListener('blur', blur);
  };
  // (the open level's triggers: from the overworld other levels are played)
  const triggers = o.kind === 'level' ? triggerControls(app, p.wram, () => canvas.focus()) : '';
  // a full-window overlay (#485): the game in the middle with the transport bar under it (each button with its key) and
  // the controls, the meters as a side panel; Esc or ✕ quits
  const kbd = (k: string) => h('kbd', null, k);
  const btnRestartSaved = h('button', { title: 'Restart from the savestate (F8)', onclick: () => { m.close(); setTimeout(() => begin(app, o, true), 0); } }, 'Restart from savestate ', kbd('F8'));
  const btnSave = h('button', { title: 'Save the state (F5)', onclick: () => { saveState(); canvas.focus(); } }, 'Save state ', kbd('F5'));
  const btnRestart = h('button', { title: 'Start again', onclick: () => { m.close(); setTimeout(() => begin(app, o, false), 0); } }, iconLabel('play', 'Restart'));
  const btnPause = h('button', { title: 'Pause (P)', onclick: () => { setPaused(!paused); canvas.focus(); } }, 'Pause ', kbd('P'));
  const btnRewind = h('button', { title: `Rewind while held (Backspace), up to ${REWIND_EVERY * REWIND_STATES / 60} s`, onpointerdown: () => { keyRewind = true; }, onpointerup: () => { keyRewind = false; canvas.focus(); }, onpointerleave: () => { keyRewind = false; } }, 'Rewind ', kbd('⌫ held'));
  const btnSound = h('button', { title: 'Sound on/off (M)', onclick: () => { soundMuted = !soundMuted; audio.setMuted(soundMuted || rewinding); canvas.focus(); } }, 'Sound ', kbd('M'));
  const transport = h('div', { class: 'play-transport', role: 'toolbar', 'aria-label': 'Test play' },
    btnRestartSaved, btnSave, btnRestart, h('span', { class: 'play-sep' }), btnPause, btnRewind, btnSound, h('span', { class: 'play-sep' }), info,
    h('span', { class: 'play-sep' }), h('button', { title: 'End the test (Esc)', onclick: () => m.close() }, 'Quit test play ', kbd('Esc')));
  const legend = h('div', { class: 'hint play-help' },
    h('span', null, kbd('←→↑↓'), ' move'), h('span', null, kbd('X'), ' jump'), h('span', null, kbd('Z'), ' / ', kbd('Y'), ' run, fire'), h('span', null, kbd('S'), ' spin'),
    h('span', null, kbd('A'), ' X button'), h('span', null, kbd('Enter'), ' Start'), h('span', null, kbd('Shift'), ' Select'), h('span', null, kbd('Q'), ' / ', kbd('W'), ' L / R'));
  const more = h('details', { class: 'hint play-more' }, h('summary', null, 'Gamepad, savestates'),
    `Gamepad: d-pad/left stick, buttons by position as on the SNES pad (bottom = B, right = A, left = Y, top = X), shoulder buttons/triggers = L/R, Start/Select, Home = pause; a stick pressed rewinds; Select+L / Select+R save / load the state. One savestate slot, kept for this ${o.kind === 'level' ? 'level' : o.kind === 'powerOn' ? 'play from power-on' : 'test from the overworld'} until it or the ROM changes. ${o.kind === 'level' ? 'The level is saved before the test.' : 'The open level is saved before the test; levels entered on the overworld play as saved.'}`);
  const m = modal(`Test play · ${originText(app, o)}${fromSave ? ' – from the savestate' : ''}${ok ? '' : ' (load error)'}`, h('div', { class: 'play' },
    h('div', { class: 'play-stage' }, canvas, transport, legend, more),
    // (the meters and the level's animation triggers as the side panel, #485)
    h('div', { class: 'play-side' }, meter.el, triggers),
  ), [], stop, undefined, { className: 'modal-full' });
  // shown while there is a savestate to start from
  function showRestartSaved(): void { btnRestartSaved.hidden = !usable(); }
  showRestartSaved();
  canvas.focus();
}

// fires one of the level's ExAnimation triggers in the running game (extrigger.ts): a one-shot plays once,
// a custom trigger turns on or off, a manual one shows the frame, a game condition is set (the view's
// triggers are set at the start already)
function triggerControls(app: App, w: Uint8Array, done: () => void): HTMLElement | string {
  const used = [...shownSwitches(app).keys()];
  if (!used.length) return '';
  const sel = h('select', { title: 'An animation trigger of this level' }, used.map((t) => h('option', { value: String(t) }, t === 0x03 ? 'ON/OFF switch' : switchName(t))));
  const frame = h('input', { class: 'hex', value: '00', size: 3, maxLength: 2, spellcheck: false, title: 'The frame to show (hex 00–FE)' });
  const btn = h('button');
  const label = () => {
    const t = Number(sel.value);
    frame.style.display = isManual(t) ? '' : 'none';
    btn.textContent = isManual(t) ? 'Show frame' : isCustom(t) || t === 0x03 ? 'Switch' : isOneShot(t) ? 'Fire' : 'Set';
  };
  sel.addEventListener('change', label);
  btn.addEventListener('click', () => {
    const t = Number(sel.value), v = emptyTriggerView();
    if (isManual(t)) v.manual.set(t - MANUAL, Math.min(0xfe, parseInt(frame.value, 16) || 0));
    else if (isCustom(t)) v.custom.set(t - CUSTOM, !customOn(w, t - CUSTOM));
    else if (isOneShot(t)) v.oneShot.add(t - ONE_SHOT);
    else if (t === 0x03) w[RAM.onOff] ^= 1;
    else v.game.add(t);
    applyTriggers(w, v);
    done();
  });
  label();
  return h('div', { class: 'row' }, h('span', { class: 'hint' }, 'Animation trigger'), sel, frame, btn);
}
