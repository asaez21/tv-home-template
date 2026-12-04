import type { IconName } from '../components/Icon';
import type { PageId } from '../screens/settings/types';
import type { Prefs } from '../state/prefs';
import { WIDGETS } from './home';

type Value = string | ((p: Prefs) => string);
interface Opens {
  page?: PageId;
  arg?: string;
}

export type Row =
  | { kind: 'toggle'; name: string; key: string; hint?: string }
  | { kind: 'theme'; name: string; hint?: string }
  | ({ kind: 'value'; name: string; value: Value; hint?: string } & Opens)
  | ({ kind: 'link'; name: string; hint?: string } & Opens)
  | ({ kind: 'status'; name: string; value: Value; ok: boolean } & Opens)
  | ({ kind: 'danger'; name: string; hint?: string } & Opens);

export const rowValue = (row: Row, prefs: Prefs): string => {
  if (row.kind !== 'value' && row.kind !== 'status') return '';
  return typeof row.value === 'function' ? row.value(prefs) : row.value;
};

const hasHint = (row: Row) => 'hint' in row && !!row.hint;

/**
 * Display order inside a section: simple one-line rows first, then rows with
 * an explanation line (the more sensitive ones), so the two kinds are never
 * mixed. Destructive rows go last. The original order is kept within each group.
 */
export function orderRows(rows: Row[]): Row[] {
  const danger = rows.filter((r) => r.kind === 'danger');
  const rest = rows.filter((r) => r.kind !== 'danger');
  return [...rest.filter((r) => !hasHint(r)), ...rest.filter(hasHint), ...danger];
}

export interface Category {
  name: string;
  icon: IconName;
  desc: string;
  rows: Row[];
  /** Shown right in the section instead of rows. */
  content?: 'house';
}

const CLOCK_NAMES = { compact: 'Compact', greeting: 'Greeting first', large: 'Large' } as const;
const LAYOUT_NAMES = {
  mixed: 'Mixed',
  cameras: 'Cameras',
  weather: 'Weather & calendar',
  controls: 'Home controls',
  car: 'Car',
  markets: 'Markets',
  network: 'Network'
} as const;

const widgetList = (p: Prefs) => {
  const names = p.widgets.map((id) => WIDGETS.find((w) => w.id === id)?.name ?? id);
  if (!names.length) return 'None';
  return names.length > 3 ? `${names.slice(0, 3).join(', ')} +${names.length - 3}` : names.join(', ');
};


// Only settings that do something today; the rest come back as they get built.
export const CATEGORIES: Category[] = [
  {
    name: 'Home screen', icon: 'grid', desc: 'Choose what shows on your home screen.',
    rows: [
      { kind: 'value', name: 'Widgets', value: (p) => (p.shelfLayout === 'mixed' ? widgetList(p) : `${LAYOUT_NAMES[p.shelfLayout]} layout`), page: 'widgets' },
      { kind: 'link', name: 'Widget order', hint: 'Move widgets left or right on the shelf', page: 'order' },
      { kind: 'value', name: 'Clock style', value: (p) => CLOCK_NAMES[p.clock.style], page: 'clock' },
      { kind: 'value', name: 'Weather location', value: (p) => p.weather.place?.name ?? 'Not set', page: 'weather' },
      { kind: 'value', name: 'Sports', value: (p) => (p.sports.teams.length ? p.sports.teams.map((t) => t.abbr).join(', ') : `${p.sports.leagues.length} leagues`), page: 'sports' },
      { kind: 'value', name: 'Markets', value: (p) => `${p.markets.symbols.length} on your watchlist`, page: 'markets' },
      { kind: 'value', name: 'Headlines', value: (p) => ({ google: 'Google News', bbc: 'BBC News', npr: 'NPR' })[p.news.source], page: 'news' },
      { kind: 'link', name: 'App order', hint: 'Move apps, or show hidden ones again', page: 'order' },
      { kind: 'toggle', name: 'Show greeting', key: 'showGreeting', hint: '"Welcome home" under the clock' },
      { kind: 'toggle', name: 'Open with the Home button', key: 'homeButton', hint: "Show this screen instead of Amazon's when you press Home" }
    ]
  },
  {
    name: 'Appearance', icon: 'house', desc: 'What sits behind the clock and apps: your house or your photos.',
    rows: [],
    content: 'house'
  },
  {
    name: 'Display', icon: 'display', desc: 'Theme and screensaver.',
    rows: [
      { kind: 'theme', name: 'Dark mode', hint: 'Black background with light text' },
      { kind: 'value', name: 'Screensaver', value: (p) => (p.toggles.screensaver ? `After ${p.saver.wait} min` : 'Off'), page: 'screensaver' }
    ]
  },
  {
    name: 'About', icon: 'shield', desc: 'What this TV keeps, and this app.',
    rows: [
      { kind: 'value', name: 'Data stored on this TV', value: 'Settings only', page: 'about' },
      { kind: 'value', name: 'App version', value: __APP_VERSION__, page: 'about' },
      { kind: 'link', name: 'TV settings', hint: "Opens your TV's own menu", page: 'about' }
    ]
  }
];
