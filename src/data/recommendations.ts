import type { ResolvedApp } from './apps';
import type { InstalledApp, TvRecommendation } from '../native/tvApps';

// Sample movies and shows for the "Recommended for you" row.
// Made-up titles with drawn artwork until a real catalogue (with posters) is connected.

export interface Recommendation {
  id: string;
  title: string;
  meta: string;
  /** Which app plays it (an id from data/apps.ts). OK opens that app. */
  app: string;
  /** 0–1 for things already started (draws a progress bar). */
  progress?: number;
  /** Colours for the drawn scene: sky top, sky bottom, sun, far hill, near hill. */
  art: [string, string, string, string, string];
}

export const RECOMMENDATIONS: Recommendation[] = [
  { id: 'long-coast', title: 'The Long Coast', meta: 'Series · S2 E5 · 38 min left', app: 'netflix', progress: 0.55, art: ['#1B2A4A', '#E9825B', '#FFD27A', '#3B3355', '#1A1730'] },
  { id: 'northbound', title: 'Northbound', meta: 'Movie · 2h 4m', app: 'prime', art: ['#0E2236', '#4F8FB5', '#E6F2FF', '#2E5872', '#16303F'] },
  { id: 'paper-moons', title: 'Paper Moons', meta: 'Movie · 1h 46m', app: 'disney', art: ['#26124A', '#7A4DB3', '#FCE9A8', '#4A2D78', '#21123A'] },
  { id: 'glass-harbor', title: 'Glass Harbor', meta: 'Series · New episode', app: 'max', art: ['#0B1D26', '#2E7D86', '#BFF5EE', '#185159', '#0A2B30'] },
  { id: 'night-shift', title: 'Night Shift', meta: 'Series · S1 E3 · 12 min left', app: 'hulu', progress: 0.8, art: ['#05070F', '#273A6E', '#F1F3FF', '#1C2448', '#0B0F22'] },
  { id: 'wildflower', title: 'Wildflower', meta: 'Movie · 1h 58m', app: 'netflix', art: ['#5BA8D9', '#F6D5A8', '#FFF4D6', '#7FAF6A', '#4C7F45'] },
  { id: 'signal-lost', title: 'Signal Lost', meta: 'Documentary · 52 min', app: 'youtube', art: ['#1A1A1A', '#8A3B2E', '#FF9F6B', '#4A2620', '#221210'] },
  { id: 'quiet-year', title: 'The Quiet Year', meta: 'Movie · 1h 39m', app: 'appletv', art: ['#C9D6E3', '#F2E6D9', '#FFFFFF', '#9DB0C2', '#6F8396'] }
];

/** The drawn "poster" for a card: sky, sun and two hills, all plain gradients (cheap on TV sticks). */
export function sceneBackground([skyTop, skyBottom, sun, farHill, nearHill]: Recommendation['art']): string {
  return [
    `radial-gradient(ellipse 70% 38% at 18% 104%, ${nearHill} 0 98%, transparent 100%)`,
    `radial-gradient(ellipse 85% 42% at 88% 108%, ${nearHill} 0 98%, transparent 100%)`,
    `radial-gradient(ellipse 75% 46% at 62% 100%, ${farHill} 0 98%, transparent 100%)`,
    `radial-gradient(circle at 72% 40%, ${sun} 0 11%, transparent 12%)`,
    `radial-gradient(circle at 72% 40%, ${sun}55 0 20%, transparent 34%)`,
    `linear-gradient(180deg, ${skyTop} 0%, ${skyBottom} 78%)`
  ].join(', ');
}

// ---- Real recommendations from the streaming apps on the TV ----


/** One card in the row, from either the sample list or a real app recommendation. */
export interface RecCard {
  id: string;
  title: string;
  meta: string;
  progress?: number;
  image?: string; // real poster (data URL)
  art: Recommendation['art']; // drawn stand-in when there's no poster
  app: ResolvedApp;
  /** Set for real recommendations: opens the title itself. */
  tvKey?: string;
}

// Apps whose "recommendations" are setup prompts and the like, not titles.
const SKIP_PACKAGES = new Set(['com.amazon.venezia', 'com.amazon.tv.launcher', 'com.amazon.device.software.ota']);
// Apps that post both real titles and setup prompts: only titles with a rating (a show or movie) count.
const TITLES_ONLY = new Set(['com.amazon.tahoe']); // Amazon Kids+
const APP_NAMES: Record<string, string> = { 'com.amazon.tahoe': 'Amazon Kids+' };

const PALETTES = RECOMMENDATIONS.map((r) => r.art);

function runtime(seconds: number): string {
  const m = Math.round(seconds / 60);
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m} min`;
}

/** Real titles, mixed across apps (best-ranked first from each), only from apps on this TV. */
export function tvCards(items: TvRecommendation[], apps: ResolvedApp[], installed: InstalledApp[] | null, max = 16): RecCard[] {
  const byApp = new Map<string, RecCard[]>();
  const sorted = [...items].sort((a, b) => a.rank - b.rank || b.posted - a.posted);
  const seen = new Set<string>();
  for (const it of sorted) {
    if (SKIP_PACKAGES.has(it.packageName) || seen.has(it.title)) continue;
    if (TITLES_ONLY.has(it.packageName) && !it.rating) continue;
    const app = apps.find((a) => a.pkg === it.packageName) ?? fromInstalled(installed, it.packageName);
    if (!app) continue;
    seen.add(it.title);
    const started = it.progress > 0 && it.progressMax > it.progress;
    const parts = [it.rating, started ? `${runtime(it.progressMax - it.progress)} left` : it.progressMax > 0 ? runtime(it.progressMax) : undefined];
    const card: RecCard = {
      id: it.key,
      title: it.title,
      meta: parts.filter(Boolean).join(' · ') || app.name,
      progress: started ? it.progress / it.progressMax : undefined,
      image: it.image,
      art: PALETTES[it.title.length % PALETTES.length],
      app,
      tvKey: it.key
    };
    byApp.set(app.id, [...(byApp.get(app.id) ?? []), card]);
  }
  // take turns between apps so one app doesn't fill the whole row
  const lists = [...byApp.values()];
  const out: RecCard[] = [];
  for (let i = 0; out.length < max && lists.some((l) => l.length > i); i++) {
    for (const l of lists) if (l[i] && out.length < max) out.push(l[i]);
  }
  return out;
}

/** Some apps (e.g. Tubi) aren't in the app row but still recommend titles. */
function fromInstalled(installed: InstalledApp[] | null, pkg: string): ResolvedApp | undefined {
  const real = installed?.find((a) => a.packageName === pkg);
  const name = real?.label ?? APP_NAMES[pkg];
  if (!name) return undefined;
  return { id: pkg, name, word: name, tile: { background: 'var(--chip)' }, wordStyle: { color: 'var(--ink)' }, pkg, appIcon: real?.icon };
}

/** The sample titles, for the browser (or a TV without access). */
export function sampleCards(apps: ResolvedApp[]): RecCard[] {
  return RECOMMENDATIONS.flatMap((r) => {
    const app = apps.find((a) => a.id === r.app);
    return app ? [{ id: r.id, title: r.title, meta: r.meta, progress: r.progress, art: r.art, app }] : [];
  });
}
