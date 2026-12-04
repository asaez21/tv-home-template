import type { CSSProperties } from 'react';
import type { IconName } from '../components/Icon';
import type { InstalledApp } from '../native/tvApps';

export interface AppTile {
  id: string;
  name: string;
  word: string;
  tile: CSSProperties;
  wordStyle: CSSProperties;
  icon?: IconName;
  /** Package names this app has on Fire TV / Android TV (first installed one wins). */
  packages?: string[];
  /** A streaming service, used for the "Recommended for you" row. */
  streaming?: boolean;
}

/** An app ready to draw: the mock tile, plus the real installed app when there is one. */
export interface ResolvedApp extends AppTile {
  pkg?: string;
  banner?: string; // the app's real logo (TV banner)
  appIcon?: string;
}

const inter = (weight: number, size: number): CSSProperties => ({ fontFamily: 'Inter, sans-serif', fontWeight: weight, fontSize: size, lineHeight: 1 });

// In the browser these text tiles stand in for logos; on the TV the real
// logos come from the installed apps themselves.
export const APPS: AppTile[] = [
  { id: 'live', name: 'Live TV', word: 'Live TV', icon: 'liveTv', tile: { background: 'var(--chip)' }, wordStyle: { ...inter(600, 22), color: 'var(--ink)' } },
  { id: 'netflix', name: 'Netflix', word: 'NETFLIX', streaming: true, packages: ['com.netflix.ninja', 'com.netflix.mediaclient'], tile: { background: '#141414' }, wordStyle: { ...inter(800, 32), letterSpacing: '0.04em', color: '#E50914' } },
  { id: 'youtube', name: 'YouTube', word: 'YouTube', streaming: true, packages: ['com.amazon.firetv.youtube', 'com.google.android.youtube.tv'], tile: { background: '#F1F1F1', boxShadow: 'inset 0 0 0 1px rgba(0,0,0,0.08)' }, wordStyle: { ...inter(700, 32), letterSpacing: '-0.02em', color: '#CC0000' } },
  { id: 'prime', name: 'Prime Video', word: 'prime video', streaming: true, packages: ['com.amazon.firebat', 'com.amazon.amazonvideo.livingroom', 'com.amazon.avod.thirdpartyclient'], tile: { background: '#0F79AF' }, wordStyle: { ...inter(600, 28), color: '#FFFFFF' } },
  { id: 'disney', name: 'Disney+', word: 'Disney+', streaming: true, packages: ['com.disney.disneyplus'], tile: { background: '#0E1B4D' }, wordStyle: { ...inter(600, 32), color: '#FFFFFF' } },
  { id: 'max', name: 'Max', word: 'max', streaming: true, packages: ['com.wbd.stream', 'com.hbo.hbonow'], tile: { background: '#002BE7' }, wordStyle: { ...inter(700, 38), color: '#FFFFFF' } },
  { id: 'hulu', name: 'Hulu', word: 'hulu', streaming: true, packages: ['com.hulu.plus', 'com.hulu.livingroomplus'], tile: { background: '#1CE783' }, wordStyle: { ...inter(700, 38), color: '#0B0C0F' } },
  { id: 'appletv', name: 'Apple TV', word: 'Apple TV', streaming: true, packages: ['com.apple.atve.amazon.appletv', 'com.apple.atve.androidtv.appletv'], tile: { background: '#000000' }, wordStyle: { ...inter(600, 30), color: '#FFFFFF' } },
  { id: 'spotify', name: 'Spotify', word: 'Spotify', packages: ['com.spotify.tv.android'], tile: { background: '#121212' }, wordStyle: { ...inter(700, 30), color: '#1DB954' } },
  { id: 'plex', name: 'Plex', word: 'plex', packages: ['com.plexapp.android'], tile: { background: '#282A2D' }, wordStyle: { ...inter(700, 36), color: '#E5A00D' } },
  { id: 'hdmi1', name: 'HDMI 1', word: 'HDMI 1', icon: 'hdmi', tile: { background: 'var(--chip)' }, wordStyle: { ...inter(600, 22), color: 'var(--ink)' } }
];

// Fire TV system apps that aren't useful on a home screen.
const HIDDEN_PACKAGES = new Set([
  'com.amazon.audiohome',
  'com.amazon.shoptv.firetv.client',
  'com.amazon.firetv.troubleshooting',
  'com.amazon.spiderpork'
]);

/**
 * The apps to show, in the user's order.
 * - Browser (installed = null): the mock tiles.
 * - TV: only apps that are installed (with their real logos), plus any other
 *   installed TV apps at the end. Live TV and HDMI stay as built-in tiles.
 */
export function resolveApps(order: string[], installed: InstalledApp[] | null, hidden: string[] = []): ResolvedApp[] {
  return placeApps(order, installed).filter((a) => !hidden.includes(a.id));
}

function placeApps(order: string[], installed: InstalledApp[] | null): ResolvedApp[] {
  const ordered = [...APPS].sort((a, b) => {
    const ia = order.indexOf(a.id);
    const ib = order.indexOf(b.id);
    return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
  });
  if (!installed) return ordered;

  const byPkg = new Map(installed.map((a) => [a.packageName, a]));
  const used = new Set<string>();
  const out: ResolvedApp[] = [];
  for (const app of ordered) {
    if (!app.packages) {
      out.push(app); // built-in tiles (Live TV, HDMI)
      continue;
    }
    const pkg = app.packages.find((p) => byPkg.has(p));
    if (!pkg) continue; // not installed on this TV
    const real = byPkg.get(pkg)!;
    used.add(pkg);
    out.push({ ...app, pkg, banner: real.banner, appIcon: real.icon });
  }
  // other installed TV apps, at the end
  for (const real of installed) {
    if (!real.tv || used.has(real.packageName) || HIDDEN_PACKAGES.has(real.packageName)) continue;
    out.push({
      id: real.packageName,
      name: real.label,
      word: real.label,
      tile: { background: 'var(--chip)' },
      wordStyle: { ...inter(600, 20), color: 'var(--ink)' },
      pkg: real.packageName,
      banner: real.banner,
      appIcon: real.icon
    });
  }
  // apps the user moved (any app, including ones found on the TV) go where they put them
  const rank = (id: string) => {
    const i = order.indexOf(id);
    return i < 0 ? Infinity : i;
  };
  return out.map((app, i) => ({ app, i })).sort((a, b) => rank(a.app.id) - rank(b.app.id) || a.i - b.i).map((x) => x.app);
}

/** The new app order after moving `id` one place left (-1) or right (+1) among the apps on screen. */
export function moveApp(order: string[], shown: string[], id: string, dir: -1 | 1): string[] {
  const list = [...shown];
  const i = list.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return order;
  [list[i], list[j]] = [list[j], list[i]];
  // keep apps that aren't on screen right now (not installed, hidden) after the ones that are
  return [...list, ...order.filter((x) => !list.includes(x))];
}
