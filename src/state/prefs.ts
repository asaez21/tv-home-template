import { useCallback, useEffect, useState } from 'react';
import type { NewsSource, Team } from '../data/live';
import { defaultUnit, type Place, type TempUnit } from '../data/weather';

export type Theme = 'light' | 'dark';
export type ClockStyle = 'compact' | 'greeting' | 'large';
export type HouseView = 'overhead' | 'angled' | 'top' | 'mine';
/** Which landscape is around your house: follow the real weather, or always one. */
export type HouseSky = 'auto' | 'sunny' | 'rain' | 'snow';
/** What's behind the clock and apps: the house picture, your photos taking turns, or one photo. */
export type Backdrop = 'house' | 'reel' | 'wallpaper';
export type Corner = 'tl' | 'tr' | 'bl' | 'br';
export type SaverStyle = 'house' | 'photos' | 'clock';
export type ShelfLayout = 'mixed' | 'cameras' | 'weather' | 'controls' | 'car' | 'markets' | 'network';

export interface Profile {
  id: string;
  name: string;
  kid: boolean;
  limitMin: number; // daily screen time on school days
  bedtime: number; // minutes after midnight
}

export interface Prefs {
  theme: Theme;
  toggles: Record<string, boolean>;
  clock: { style: ClockStyle; hour24: boolean; weather: boolean };
  weather: { place?: Place; unit: TempUnit }; // where the weather is for (Settings › Weather location)
  house: { view: HouseView; fade: boolean; sky: HouseSky; backdrop: Backdrop; wallpaper?: string; reelSeconds: number };
  sports: { leagues: string[]; teams: Team[] }; // Sports widget (Settings › Sports)
  markets: { symbols: string[] }; // Markets widget watchlist
  news: { source: NewsSource }; // Headlines widget
  widgets: string[]; // chosen widget ids, in shelf order (max 5)
  shelfLayout: ShelfLayout; // 'mixed' shows `widgets`; the others show one topic in detail
  appOrder: string[]; // app ids in row order
  hiddenApps: string[]; // app ids taken off the home screen (Settings › App order shows them again)
  popups: { corner: Corner; seconds: number; quietFrom: number; quietTo: number; bellInQuiet: boolean };
  saver: { style: SaverStyle; wait: number; showTime: boolean; wake: boolean };
  profiles: Profile[];
  tvName: string;
  pairCode: string;
}

const STORAGE_KEY = 'tvhome.prefs.v2';

export const DEFAULT_TOGGLES: Record<string, boolean> = {
  homeButton: true,
  doorbell: true,
  motion: false,
  deliveries: true,
  carCharged: true,
  screensaver: true,
  nightDim: true,
  kidsMode: false,
  showGreeting: true,
  chooseProfile: false,
  motionAnim: true,
  saveClips: false,
  shareUsage: false
};

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I lookalikes

export function newPairCode(): string {
  let s = '';
  for (let i = 0; i < 6; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return s;
}

export function defaultPrefs(): Prefs {
  return {
    theme: 'light',
    toggles: { ...DEFAULT_TOGGLES },
    clock: { style: 'compact', hour24: false, weather: true },
    weather: { unit: defaultUnit() },
    house: { view: 'mine', fade: true, sky: 'auto', backdrop: 'house', reelSeconds: 30 },
    sports: { leagues: ['nfl', 'nba'], teams: [] },
    markets: { symbols: ['^GSPC', '^IXIC', 'AAPL', 'NVDA', 'BTC-USD'] },
    news: { source: 'google' },
    widgets: ['weather', 'air', 'sports', 'headlines', 'markets'],
    shelfLayout: 'mixed',
    hiddenApps: [],
    appOrder: ['live', 'netflix', 'youtube', 'prime', 'disney', 'max', 'hulu', 'appletv', 'spotify', 'plex', 'hdmi1'],
    popups: { corner: 'tr', seconds: 10, quietFrom: 23 * 60, quietTo: 7 * 60, bellInQuiet: true },
    saver: { style: 'house', wait: 10, showTime: true, wake: true },
    profiles: [{ id: 'p1', name: 'Me', kid: false, limitMin: 120, bedtime: 20 * 60 + 30 }],
    tvName: 'Living room TV',
    pairCode: newPairCode()
  };
}

function load(): Prefs {
  const d = defaultPrefs();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return d;
    const p = JSON.parse(raw) as Partial<Prefs>;
    return {
      ...d,
      ...p,
      theme: p.theme === 'dark' ? 'dark' : 'light',
      toggles: { ...d.toggles, ...(p.toggles ?? {}) },
      clock: { ...d.clock, ...(p.clock ?? {}) },
      weather: { ...d.weather, ...(p.weather ?? {}) },
      sports: { ...d.sports, ...(p.sports ?? {}) },
      markets: { ...d.markets, ...(p.markets ?? {}) },
      news: { ...d.news, ...(p.news ?? {}) },
      hiddenApps: p.hiddenApps ?? [],
      // always the Gemini picture of the house (the sample views are no longer offered)
      house: { ...d.house, ...(p.house ?? {}), view: 'mine' },
      popups: { ...d.popups, ...(p.popups ?? {}) },
      saver: { ...d.saver, ...(p.saver ?? {}) },
      profiles: p.profiles?.length ? p.profiles : d.profiles
    };
  } catch {
    // Storage can be unavailable on some TVs; fall back to defaults.
    return d;
  }
}

export type Update = (fn: (p: Prefs) => Prefs) => void;

export function usePrefs() {
  const [prefs, setPrefs] = useState<Prefs>(load);

  useEffect(() => {
    document.documentElement.dataset.theme = prefs.theme;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // ignore
    }
  }, [prefs]);

  const update: Update = useCallback((fn) => setPrefs(fn), []);

  const toggle = useCallback((key: string) => {
    setPrefs((p) => ({ ...p, toggles: { ...p.toggles, [key]: !p.toggles[key] } }));
  }, []);

  const setTheme = useCallback((theme: Theme) => {
    setPrefs((p) => ({ ...p, theme }));
  }, []);

  /** "Unpair": forget this home on this TV but keep the theme. */
  const reset = useCallback(() => {
    setPrefs((p) => ({ ...defaultPrefs(), theme: p.theme }));
  }, []);

  return { prefs, toggle, setTheme, update, reset };
}

export function formatMinutes(m: number, hour24 = false): string {
  const h = Math.floor(m / 60) % 24;
  const mm = String(m % 60).padStart(2, '0');
  if (hour24) return `${String(h).padStart(2, '0')}:${mm}`;
  return `${h % 12 || 12}:${mm} ${h >= 12 ? 'PM' : 'AM'}`;
}
