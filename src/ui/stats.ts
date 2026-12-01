// Anonymous usage statistics (#592): the self-hosted Umami (stats.traumwald.net) counts the start page's visits and
// whether a visitor goes on to open a ROM or a project. Nothing else is sent: no URL but the path, no file names or
// contents, nothing counted automatically (Umami's auto-track is off). Umami sets no cookie; its visitor hash is
// renewed regularly. Only on the web hosts below (not the desktop app, not a local dev server), not with Global Privacy
// Control (Do Not Track is ignored: nearly every browser sends it, and what is counted is anonymous anyway), not after
// the opt-out on the privacy page (privacy.html). Umami's tracker is loaded only when something is counted, and a
// failure (blocked, server down) is ignored.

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
  try { if (out) localStorage.setItem(STATS_OPT_OUT_KEY, '1'); else localStorage.removeItem(STATS_OPT_OUT_KEY); } catch { /* no storage */ }
}

// whether this visit may be counted at all (the website: counting on this host)
function website(): string | null {
  const id = SITES[location.hostname];
  if (!id || statsOptedOut()) return null;
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  if (nav.globalPrivacyControl) return null;
  return id;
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
export type StatsEvent =
  | { name: 'Open ROM' | 'Open project' | 'Open refused'; via: OpenedVia }
  | { name: 'Resume project' };

export function countEvent(e: StatsEvent): void {
  const { name, ...data } = e;
  send(name, data as Record<string, string>);
}
