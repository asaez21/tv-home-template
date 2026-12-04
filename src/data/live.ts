import { useEffect, useState } from 'react';
import { nativeSpeedTest } from '../native/tvApps';
import { getJson, getText } from './http';
import type { Place } from './weather';

// Live data for the free widgets: air quality, headlines, sports scores, markets, internet speed.
// Each keeps its last result on the TV, so a widget shows straight away and survives a dropped
// connection, and only refreshes while it's on screen.

interface Cached<T> {
  at: number;
  data: T;
}

function readCache<T>(key: string): Cached<T> | null {
  try {
    return JSON.parse(localStorage.getItem(`tvhome.live.${key}`) ?? 'null') as Cached<T> | null;
  } catch {
    return null;
  }
}

function writeCache<T>(key: string, data: T) {
  try {
    localStorage.setItem(`tvhome.live.${key}`, JSON.stringify({ at: Date.now(), data }));
  } catch {
    // storage full: it just loads fresh next time
  }
}

export interface Live<T> {
  data: T | null;
  failed: boolean; // the last try failed (data may still be an older copy)
}

/**
 * Loads `key` with `load` now (unless the saved copy is fresher than `every`), then every
 * `every` ms while the page is visible. `every` may depend on the data (e.g. faster during a game).
 */
export function usePolled<T>(key: string | null, load: () => Promise<T>, every: number | ((data: T | null) => number)): Live<T> {
  const [state, setState] = useState<Live<T>>(() => ({ data: key ? (readCache<T>(key)?.data ?? null) : null, failed: false }));

  useEffect(() => {
    if (!key) {
      setState({ data: null, failed: false });
      return;
    }
    let alive = true;
    let timer = 0;
    const cached = readCache<T>(key);
    let latest: T | null = cached?.data ?? null;
    setState({ data: latest, failed: false });
    const period = () => (typeof every === 'function' ? every(latest) : every);
    const run = () => {
      if (document.visibilityState !== 'visible') {
        timer = window.setTimeout(run, 30_000);
        return;
      }
      load()
        .then((data) => {
          if (!alive) return;
          latest = data;
          writeCache(key, data);
          setState({ data, failed: false });
        })
        .catch(() => alive && setState((s) => ({ ...s, failed: true })))
        .finally(() => {
          if (alive) timer = window.setTimeout(run, period());
        });
    };
    const age = cached ? Date.now() - cached.at : Infinity;
    timer = window.setTimeout(run, Math.max(0, period() - age));
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return state;
}

/* ---------- Air quality (Open-Meteo, no key) ---------- */

export interface Air {
  aqi: number; // US AQI
  label: string;
  tone: 'ok' | 'muted' | 'down';
  pm25: number;
  humidity: number;
}

export function aqiLabel(aqi: number): [string, Air['tone']] {
  if (aqi <= 50) return ['Good', 'ok'];
  if (aqi <= 100) return ['Moderate', 'muted'];
  if (aqi <= 150) return ['Unhealthy for some', 'down'];
  if (aqi <= 200) return ['Unhealthy', 'down'];
  return ['Very unhealthy', 'down'];
}

async function fetchAir(place: Place): Promise<Air> {
  const at = `latitude=${place.lat}&longitude=${place.lon}`;
  const [air, wx] = await Promise.all([
    fetch(`https://air-quality-api.open-meteo.com/v1/air-quality?${at}&current=us_aqi,pm2_5`).then((r) => r.json()),
    fetch(`https://api.open-meteo.com/v1/forecast?${at}&current=relative_humidity_2m`).then((r) => r.json())
  ]);
  const aqi = Math.round(air.current.us_aqi);
  const [label, tone] = aqiLabel(aqi);
  return { aqi, label, tone, pm25: Math.round(air.current.pm2_5), humidity: Math.round(wx.current.relative_humidity_2m) };
}

export function useAir(place: Place | undefined): Live<Air> {
  return usePolled(place ? `air.${place.lat.toFixed(2)},${place.lon.toFixed(2)}` : null, () => fetchAir(place!), 30 * 60_000);
}

/* ---------- Headlines (RSS) ---------- */

export type NewsSource = 'google' | 'bbc' | 'npr';

export const NEWS_SOURCES: { value: NewsSource; label: string; url: string }[] = [
  { value: 'google', label: 'Google News', url: 'https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en' },
  { value: 'bbc', label: 'BBC News', url: 'https://feeds.bbci.co.uk/news/rss.xml' },
  { value: 'npr', label: 'NPR', url: 'https://feeds.npr.org/1001/rss.xml' }
];

export interface Headline {
  title: string;
  source: string;
}

async function fetchNews(source: NewsSource): Promise<Headline[]> {
  const feed = NEWS_SOURCES.find((s) => s.value === source) ?? NEWS_SOURCES[0];
  const xml = new DOMParser().parseFromString(await getText(feed.url), 'text/xml');
  return Array.from(xml.querySelectorAll('item'))
    .slice(0, 12)
    .map((item) => {
      let title = item.querySelector('title')?.textContent?.trim() ?? '';
      let from = item.querySelector('source')?.textContent?.trim() ?? feed.label;
      // Google News puts the paper after a dash: "Headline - The Paper"
      const dash = title.lastIndexOf(' - ');
      if (source === 'google' && dash > 20) {
        from = title.slice(dash + 3);
        title = title.slice(0, dash);
      }
      return { title, source: from };
    })
    .filter((h) => h.title);
}

export function useHeadlines(source: NewsSource): Live<Headline[]> {
  return usePolled(`news.${source}`, () => fetchNews(source), 20 * 60_000);
}

/* ---------- Sports (ESPN's public scoreboard) ---------- */

export interface League {
  id: string;
  name: string;
  path: string; // sport/league on ESPN
}

export const LEAGUES: League[] = [
  { id: 'nfl', name: 'NFL', path: 'football/nfl' },
  { id: 'nba', name: 'NBA', path: 'basketball/nba' },
  { id: 'mlb', name: 'MLB', path: 'baseball/mlb' },
  { id: 'nhl', name: 'NHL', path: 'hockey/nhl' },
  { id: 'wnba', name: 'WNBA', path: 'basketball/wnba' },
  { id: 'cfb', name: 'College football', path: 'football/college-football' },
  { id: 'mls', name: 'MLS', path: 'soccer/usa.1' },
  { id: 'epl', name: 'Premier League', path: 'soccer/eng.1' },
  { id: 'laliga', name: 'LaLiga', path: 'soccer/esp.1' },
  { id: 'ucl', name: 'Champions League', path: 'soccer/uefa.champions' }
];

export interface Team {
  league: string;
  id: string;
  name: string;
  abbr: string;
  logo?: string;
}

export interface Side {
  id: string;
  name: string;
  abbr: string;
  score: string;
  logo?: string; // ESPN's team logo (made for dark backgrounds)
  color?: string; // team colour, '#rrggbb'
}

export interface Game {
  league: string;
  state: 'pre' | 'in' | 'post';
  detail: string; // "Q3 5:12", "78'", "Final", "7:00 PM"
  start: number;
  home: Side;
  away: Side;
}

interface EspnCompetitor {
  homeAway: 'home' | 'away';
  score?: string;
  team: { id: string; abbreviation: string; shortDisplayName: string; logo?: string; color?: string };
}
interface EspnEvent {
  date: string;
  status: { type: { state: 'pre' | 'in' | 'post'; shortDetail: string } };
  competitions: { competitors: EspnCompetitor[] }[];
}

/** ESPN logos come at 500 px; ask its image resizer for a small one (~3 KB instead of ~40 KB). */
export function smallLogo(url: string | undefined, size = 64): string | undefined {
  const m = url?.match(/^https:\/\/a\.espncdn\.com(\/i\/.+)$/);
  return m ? `https://a.espncdn.com/combiner/i?img=${m[1]}&w=${size}&h=${size}` : url;
}

const side = (c: EspnCompetitor | undefined): Side => ({ id: c?.team.id ?? '', name: c?.team.shortDisplayName ?? '', abbr: c?.team.abbreviation ?? '', score: c?.score ?? '', logo: smallLogo(c?.team.logo), color: c?.team.color ? `#${c.team.color}` : undefined });

async function fetchLeague(league: League): Promise<Game[]> {
  const j = await getJson<{ events?: EspnEvent[] }>(`https://site.api.espn.com/apis/site/v2/sports/${league.path}/scoreboard`);
  return (j.events ?? []).map((e) => {
    const cs = e.competitions[0]?.competitors ?? [];
    const start = Date.parse(e.date);
    const state = e.status.type.state;
    return {
      league: league.id,
      state,
      // before the game, the local start time reads better than ESPN's "12/2 - 7:00 PM EST"
      detail: state === 'pre' ? startLabel(start) : e.status.type.shortDetail,
      start,
      home: side(cs.find((c) => c.homeAway === 'home')),
      away: side(cs.find((c) => c.homeAway === 'away'))
    };
  });
}

function startLabel(t: number): string {
  const d = new Date(t);
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return time;
  return `${d.toLocaleDateString([], { weekday: 'short' })} ${time}`;
}

const has = (g: Game, teams: Team[]) => teams.some((t) => t.league === g.league && (t.id === g.home.id || t.id === g.away.id));

/** Games worth showing, best first: your teams playing now, then any game now, then your teams' next or last games, then the rest. */
export function rankGames(games: Game[], teams: Team[]): Game[] {
  const score = (g: Game) => {
    const mine = has(g, teams);
    if (g.state === 'in') return mine ? 0 : 1;
    if (mine) return g.state === 'pre' ? 2 : 3;
    return g.state === 'pre' ? 4 : 5;
  };
  return [...games].sort((a, b) => score(a) - score(b) || (a.state === 'post' ? b.start - a.start : a.start - b.start));
}

export function useScores(leagues: string[], teams: Team[]): Live<Game[]> {
  const chosen = LEAGUES.filter((l) => leagues.includes(l.id));
  const key = chosen.length ? `sports4.${chosen.map((l) => l.id).join(',')}` : null;
  const live = usePolled(
    key,
    async () => (await Promise.all(chosen.map((l) => fetchLeague(l).catch(() => [] as Game[])))).flat(),
    // every 45 s while a game is on, otherwise every 10 minutes
    (games) => (games?.some((g) => g.state === 'in') ? 45_000 : 10 * 60_000)
  );
  return { ...live, data: live.data ? rankGames(live.data, teams) : null };
}

/** A league's teams, for picking favourites in Settings. */
export async function fetchTeams(leagueId: string): Promise<Team[]> {
  const league = LEAGUES.find((l) => l.id === leagueId);
  if (!league) return [];
  const j = await getJson<{ sports: { leagues: { teams: { team: { id: string; displayName: string; abbreviation: string; logos?: { href: string }[] } }[] }[] }[] }>(
    `https://site.api.espn.com/apis/site/v2/sports/${league.path}/teams?limit=400`
  );
  return (j.sports[0]?.leagues[0]?.teams ?? []).map(({ team }) => ({ league: league.id, id: team.id, name: team.displayName, abbr: team.abbreviation, logo: smallLogo(team.logos?.[0]?.href) })).sort((a, b) => a.name.localeCompare(b.name));
}

/* ---------- Markets (Yahoo Finance's public chart data) ---------- */

export interface Quote {
  symbol: string;
  name: string;
  price: number;
  change: number; // % since yesterday's close
  points: number[]; // today's prices, for the little chart
  currency: string;
}

// Friendlier names for common symbols.
const NAMES: Record<string, string> = { '^GSPC': 'S&P 500', '^IXIC': 'NASDAQ', '^DJI': 'Dow Jones', '^RUT': 'Russell 2000', 'BTC-USD': 'Bitcoin', 'ETH-USD': 'Ether' };
export const symbolLabel = (s: string) => ({ '^GSPC': 'S&P 500', '^IXIC': 'NASDAQ', '^DJI': 'DOW', '^RUT': 'R2000', 'BTC-USD': 'BTC', 'ETH-USD': 'ETH' })[s] ?? s;

interface YahooChart {
  chart: {
    result:
      | {
          meta: { symbol: string; regularMarketPrice: number; regularMarketChangePercent?: number; chartPreviousClose?: number; previousClose?: number; shortName?: string; longName?: string; currency?: string };
          indicators: { quote: { close: (number | null)[] }[] };
        }[]
      | null;
  };
}

export async function fetchQuote(symbol: string): Promise<Quote> {
  const j = await getJson<YahooChart>(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=15m`);
  const r = j.chart.result?.[0];
  if (!r) throw new Error(`No quote for ${symbol}`);
  const prev = r.meta.chartPreviousClose ?? r.meta.previousClose ?? r.meta.regularMarketPrice;
  const points = (r.indicators.quote[0]?.close ?? []).filter((x): x is number => typeof x === 'number');
  return {
    symbol: r.meta.symbol,
    name: NAMES[r.meta.symbol] ?? r.meta.shortName ?? r.meta.longName ?? r.meta.symbol,
    price: r.meta.regularMarketPrice,
    change: r.meta.regularMarketChangePercent ?? (prev ? ((r.meta.regularMarketPrice - prev) / prev) * 100 : 0),
    points: points.length > 1 ? points : [prev, r.meta.regularMarketPrice],
    currency: r.meta.currency ?? 'USD'
  };
}

export function useQuotes(symbols: string[]): Live<Quote[]> {
  return usePolled(
    symbols.length ? `markets.${symbols.join(',')}` : null,
    async () => {
      const got = await Promise.all(symbols.map((s) => fetchQuote(s).catch(() => null)));
      const quotes = got.filter((q): q is Quote => !!q);
      if (!quotes.length) throw new Error('no quotes');
      return quotes;
    },
    2 * 60_000
  );
}

export function formatPrice(q: Quote): string {
  const digits = q.price >= 1000 ? 0 : 2;
  return q.price.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/* ---------- Internet speed (Cloudflare's speed test) ---------- */

export interface Speed {
  down: number; // Mbps
  up: number;
  ping: number; // ms
  at: number;
}

const SPEED_KEY = 'tvhome.live.speed';

export function lastSpeed(): Speed | null {
  try {
    return JSON.parse(localStorage.getItem(SPEED_KEY) ?? 'null') as Speed | null;
  } catch {
    return null;
  }
}

/** A short speed test: on the TV it runs natively (see TvAppsPlugin.speedTest); in the browser ~10 MB down, 2 MB up. */
export async function runSpeedTest(): Promise<Speed> {
  const native = await nativeSpeedTest();
  if (native) {
    const result = { ...native, at: Date.now() };
    try {
      localStorage.setItem(SPEED_KEY, JSON.stringify(result));
    } catch {
      // fine
    }
    return result;
  }
  const base = 'https://speed.cloudflare.com';
  const pings: number[] = [];
  for (let i = 0; i < 4; i++) {
    const t = performance.now();
    await fetch(`${base}/__down?bytes=0`, { cache: 'no-store' });
    pings.push(performance.now() - t);
  }
  const bytes = 10_000_000;
  let t = performance.now();
  const blob = await (await fetch(`${base}/__down?bytes=${bytes}`, { cache: 'no-store' })).blob();
  const down = (blob.size * 8) / ((performance.now() - t) / 1000) / 1e6;
  const up_bytes = 2_000_000;
  t = performance.now();
  await fetch(`${base}/__up`, { method: 'POST', body: new Uint8Array(up_bytes), cache: 'no-store' });
  const up = (up_bytes * 8) / ((performance.now() - t) / 1000) / 1e6;
  const result = { down: Math.round(down), up: Math.round(up), ping: Math.round(Math.min(...pings.slice(1))), at: Date.now() };
  try {
    localStorage.setItem(SPEED_KEY, JSON.stringify(result));
  } catch {
    // fine
  }
  return result;
}
