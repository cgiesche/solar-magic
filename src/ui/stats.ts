// Anonymous usage statistics (#592, #593): the self-hosted Umami (stats.traumwald.net) counts the start page's visits,
// whether a visitor goes on to open a ROM or a project, and in the editor the events below (StatsEvent): the parts of
// the editor used, saving and exporting, test play, packages and level imports, how long the editor took to be ready
// and the errors it did not expect. Each event's data is a small fixed set of values. Nothing else is sent: no URL
// but the path, no file names or contents, nothing counted automatically (Umami's auto-track is off). Umami sets no cookie; its visitor hash is
// renewed regularly. Only on the web hosts below (not the desktop app, not a local dev server), not after the opt-out
// on the privacy page (privacy.html). Do Not Track and Global Privacy Control are not asked: nearly every browser sends
// the one, the other is about selling or sharing data – what is counted is anonymous and goes to no one. Umami's
// tracker is loaded only when something is counted, and a failure (blocked, server down) is ignored.

const HOST = 'https://stats.traumwald.net';
// the Umami website per host the editor is served from (none: nothing counted there); the dev build counts into the
// release's website, told apart by its hostname
const SITES: Record<string, string> = {
  'smw.traumwald.net': '1e1ab00a-5f0c-455e-9857-ebfacc5ff532',
  'smw-dev.traumwald.net': '1e1ab00a-5f0c-455e-9857-ebfacc5ff532',
};

// the opt-out, kept in localStorage under the key Umami's tracker honors itself (clearPrefs keeps it)
export const STATS_OPT_OUT_KEY = 'umami.disabled';

export function statsOptedOut(): boolean {
  try { return !!localStorage.getItem(STATS_OPT_OUT_KEY); } catch { return false; }
}
export function setStatsOptOut(out: boolean): void {
  // (opted out: the count of sessions kept for the statistics goes too)
  try { if (out) { localStorage.setItem(STATS_OPT_OUT_KEY, '1'); localStorage.removeItem(SESSIONS_KEY); } else localStorage.removeItem(STATS_OPT_OUT_KEY); } catch { /* no storage */ }
}

// whether this visit may be counted at all (the website: counting on this host)
function website(): string | null {
  const id = SITES[location.hostname];
  return !id || statsOptedOut() ? null : id;
}

type Payload = Record<string, unknown>;
type Umami = { track(f: (p: Payload) => Payload): Promise<unknown> };

let tracker: Promise<Umami | null> | null = null;
function umami(): Promise<Umami | null> {
  return tracker ??= new Promise((done) => {
    const id = website();
    if (!id) return done(null);
    const s = document.createElement('script');
    s.src = `${HOST}/script.js`;
    s.async = true;
    s.dataset.websiteId = id;
    s.dataset.autoTrack = 'false';
    s.onload = () => done((window as unknown as { umami?: Umami }).umami ?? null);
    s.onerror = () => done(null);
    document.head.appendChild(s);
  });
}

// the path only: no hash (the editor's places), no query (?rom= may name a file)
function send(name?: string, data?: Record<string, string>): void {
  if (!website()) return;
  void umami().then((u) => u?.track((p) => ({ ...p, url: location.pathname, ...(name ? { name, data } : {}) }))).catch(() => {});
}

let counted = false;
// the start page shown (once per load: at the start, before the editor's code or by it)
export function countStartPage(): void {
  if (counted) return;
  counted = true;
  send();
}

export type OpenedVia = 'start page' | 'menu' | 'drop';
// what was opened: the clean game (the editor's patches installed now), a ROM made with Solar Magic, a project file
export type OpenedKind = 'clean game' | 'Solar Magic ROM' | 'project';
// why a file could not be opened
// (editor patches: the clean game's could not be installed)
export type RefusedWhy = 'not a ROM' | 'other ROM' | 'older Solar Magic' | 'editor patches' | 'emulator';
export type Workspace = 'level' | 'overworld' | 'game' | 'packages' | 'palettes' | 'map16' | 'graphics' | 'animations';
export type StatsEvent =
  | { name: 'Open ROM' | 'Open project'; via: OpenedVia; rom: OpenedKind; sessions: string }
  | { name: 'Open refused'; via: OpenedVia; why: RefusedWhy }
  | { name: 'Resume project'; sessions: string }
  | { name: 'Editor ready'; time: string; cores: string }
  | { name: 'Workspace'; ws: Workspace }
  | { name: 'Save project' | 'Export ROM' | 'Export patch' | 'Level import' }
  | { name: 'Test play'; from: 'level' | 'overworld' | 'power-on' }
  | { name: 'Package installed'; parts: string }
  | { name: 'Error'; message: string; at: string; version: string };

export function countEvent(e: StatsEvent): void {
  const { name, ...data } = e;
  send(name, data as Record<string, string>);
}

// each workspace once per load (what is used at all, not how often it is switched to)
const seen = new Set<Workspace>();
export function countWorkspace(ws: Workspace): void {
  if (seen.has(ws)) return;
  seen.add(ws);
  countEvent({ name: 'Workspace', ws });
}

// A rough count of the editor's sessions in this browser (a project opened or resumed), kept only here in
// localStorage: whether people come back, without anything that tells one visitor from another. Sent as its bucket.
const SESSIONS_KEY = 'stats.sessions';
export function countSession(): string {
  if (!website()) return '1'; // (nothing counted: nothing kept either)
  let n = 1;
  try {
    n = (parseInt(localStorage.getItem(SESSIONS_KEY) ?? '0', 10) || 0) + 1;
    localStorage.setItem(SESSIONS_KEY, String(n));
  } catch { /* no storage: a first one */ }
  return sessionsBucket(n);
}
export function sessionsBucket(n: number): string {
  return n <= 1 ? '1' : n <= 5 ? '2–5' : n <= 20 ? '6–20' : '21+';
}

export function timeBucket(ms: number): string {
  const s = ms / 1000;
  return s < 1 ? '<1 s' : s < 3 ? '1–3 s' : s < 10 ? '3–10 s' : s < 30 ? '10–30 s' : '30 s+';
}
export function coresBucket(n: number | undefined): string {
  return !n ? 'unknown' : n <= 2 ? '1–2' : n <= 4 ? '3–4' : n <= 8 ? '5–8' : '9+';
}

// An unexpected error's message, without what it may name: text in quotation marks (file and package names are quoted
// so in the editor's messages; the browser's 'property' quotes stay), paths and URLs; short.
export function errorMessage(m: string): string {
  return m.replace(/“[^”]*”|"[^"]*"|‘[^’]*’/g, '“…”')
    .replace(/\b(?:https?|blob|file):\/\/\S+/g, '…')
    .replace(/(?:[A-Za-z]:)?(?:[\\/][^\\/\s:]+){2,}/g, '…')
    .replace(/\s+/g, ' ').trim().slice(0, 200);
}
// the error's place: the first frame's script (its name only) with line and column – with the version, the place in
// that release's bundle
export function errorPlace(stack: string | undefined): string {
  const m = stack?.match(/([^\/\s()@]+\.(?:js|ts|mjs)(?:\?[^:\s)]*)?):(\d+):(\d+)/);
  return m ? `${m[1].replace(/\?.*$/, '')}:${m[2]}:${m[3]}` : 'unknown';
}

// Uncaught errors and unhandled rejections are counted (at most a few per load: one failing frame repeated would
// say nothing more); the editor's own messages of failures (a refused file, a failed install) are not errors here.
const MAX_ERRORS = 5;
let errors = 0;
export function watchErrors(): void {
  const count = (e: unknown) => {
    if (errors >= MAX_ERRORS) return;
    errors++;
    const err = e instanceof Error ? e : null;
    countEvent({ name: 'Error', message: errorMessage(err ? `${err.name}: ${err.message}` : String(e)), at: errorPlace(err?.stack), version: import.meta.env.VITE_VERSION ?? 'dev' });
  };
  window.addEventListener('error', (e) => count(e.error ?? e.message));
  window.addEventListener('unhandledrejection', (e) => count(e.reason));
}
