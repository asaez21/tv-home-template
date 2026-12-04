import { useEffect, useState } from 'react';
import { getJson } from '../data/http';
import { isNativeTv, TvApps } from './tvApps';

/**
 * Updates from GitHub (Settings › About). Every release tagged v<version> in the update repo gets
 * a TV Home app built by GitHub (.github/workflows/release.yml). The TV looks for a newer one now
 * and then; installing it downloads the file and Android asks "Install update?" on the TV.
 * The repo is set when the app is built (UPDATE_REPO, see vite.config.ts); empty = no updates.
 */
export const UPDATE_REPO = __UPDATE_REPO__;

export interface Update {
  version: string;
  url: string;
  size: number;
  notes: string;
}

export type UpdateState =
  | { step: 'off' } // no update repo in this build
  | { step: 'idle' | 'checking' | 'current' }
  | { step: 'available'; update: Update }
  | { step: 'downloading'; update: Update; percent: number }
  | { step: 'permission'; update: Update } // Android first wants TV Home allowed to install apps
  | { step: 'error'; message: string; update?: Update };

interface GitHubRelease {
  tag_name: string;
  body?: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: { name: string; browser_download_url: string; size: number }[];
}

/** [1, 4, 2] from "v1.4.2" or "1.4.2-dev+abc"; null if it isn't a version. */
function parts(v: string): number[] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(v);
  return m ? m.slice(1, 4).map(Number) : null;
}

export function isNewer(release: string, running: string): boolean {
  const a = parts(release);
  const b = parts(running);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

/** The newest release, if it's newer than this app and has a TV app attached. */
export async function findUpdate(): Promise<Update | null> {
  const r = await getJson<GitHubRelease>(`https://api.github.com/repos/${UPDATE_REPO}/releases/latest`);
  const apk = r.assets?.find((a) => a.name.endsWith('.apk'));
  if (r.draft || r.prerelease || !apk || !isNewer(r.tag_name, __APP_VERSION__)) return null;
  return { version: r.tag_name.replace(/^v/, ''), url: apk.browser_download_url, size: apk.size, notes: (r.body ?? '').trim() };
}

// One shared state for the whole app (About page, the dot on the Settings button).
let state: UpdateState = UPDATE_REPO ? { step: 'idle' } : { step: 'off' };
const listeners = new Set<(s: UpdateState) => void>();
function set(s: UpdateState) {
  state = s;
  listeners.forEach((f) => f(s));
}

export async function checkForUpdate(): Promise<void> {
  if (!UPDATE_REPO || state.step === 'checking' || state.step === 'downloading') return;
  set({ step: 'checking' });
  try {
    const u = await findUpdate();
    set(u ? { step: 'available', update: u } : { step: 'current' });
  } catch (e) {
    // 404: no release yet, or the repo is private (TVs can only read public ones)
    const none = String(e).includes('404');
    set({ step: 'error', message: none ? 'No release on GitHub yet.' : "Couldn't reach GitHub. Check the internet and try again." });
  }
}

export async function installUpdate(): Promise<void> {
  const update = 'update' in state ? state.update : undefined;
  if (!update) return;
  if (!isNativeTv) {
    set({ step: 'error', message: 'Updates install on the TV, not in the browser.', update });
    return;
  }
  set({ step: 'downloading', update, percent: 0 });
  const sub = await TvApps.addListener('updateProgress', (e) => {
    if (state.step === 'downloading' && e.percent >= 0) set({ step: 'downloading', update, percent: e.percent });
  });
  try {
    const r = await TvApps.installUpdate({ url: update.url, size: update.size });
    // Android's own screens take over from here; back on TV Home it can be pressed again
    set(r.needsPermission ? { step: 'permission', update } : { step: 'available', update });
  } catch {
    set({ step: 'error', message: "Couldn't download the update. Try again in a minute.", update });
  } finally {
    sub.remove().catch(() => undefined);
  }
}

export function useUpdate(): UpdateState {
  const [s, setS] = useState(state);
  useEffect(() => {
    listeners.add(setS);
    setS(state);
    return () => {
      listeners.delete(setS);
    };
  }, []);
  return s;
}

const CHECK_EVERY = 12 * 60 * 60 * 1000;

/** Looks for an update a minute after TV Home starts, then twice a day (App.tsx). */
export function useUpdateChecks(): void {
  useEffect(() => {
    if (!UPDATE_REPO || !isNativeTv) return;
    const first = window.setTimeout(checkForUpdate, 60_000);
    const again = window.setInterval(checkForUpdate, CHECK_EVERY);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(again);
    };
  }, []);
}
