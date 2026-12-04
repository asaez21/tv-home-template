import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { lastSpeed, runSpeedTest, type Speed } from '../data/live';
import type { Weather, WeatherKind } from '../data/weather';
import type { NetworkInfo } from '../native/tvApps';
import type { PageId } from '../screens/settings/types';
import type { Prefs } from '../state/prefs';
import { Icon, type IconName } from './Icon';

const Sub = ({ children }: { children: ReactNode }) => <span className="w-sub">{children}</span>;

// Pieces shared by the mixed widget shelf (WidgetShelf.tsx) and the single-topic layouts (ShelfLayouts.tsx).

export function Card({ id, label, icon, children, dark, onClick, wide }: { id: string; label: string; icon: IconName; children: ReactNode; dark?: boolean; onClick?: () => void; wide?: boolean }) {
  return (
    <button type="button" className={['widget', dark ? 'dark' : '', wide ? 'wide-tile' : ''].filter(Boolean).join(' ')} data-nav data-widget={id} aria-label={`${label} widget`} onClick={onClick}>
      <span className="w-label">
        <Icon name={icon} size={20} width={2} />
        {label}
      </span>
      {children}
    </button>
  );
}

export type PillTone = 'live' | 'good' | 'warn' | 'bad' | 'plain';

/**
 * The widget look (started from the Sports scoreboard): a small uppercase label and a status
 * pill on top, the content below, on a background softly tinted with two colours.
 */
export function Tile({
  id,
  label,
  pill,
  tone = 'plain',
  tint,
  onClick,
  ariaLabel,
  className,
  children
}: {
  id: string;
  label: string;
  pill?: ReactNode;
  tone?: PillTone;
  tint: [string, string];
  onClick?: () => void;
  ariaLabel?: string;
  className?: string;
  children: ReactNode;
}) {
  const style = { '--t1': tint[0], '--t2': tint[1] } as CSSProperties;
  return (
    <button type="button" className={`widget tile2${className ? ` ${className}` : ''}`} style={style} data-nav data-widget={id} aria-label={ariaLabel ?? `${label} widget`} onClick={onClick}>
      <span className="wf-head">
        <span className="wf-label">{label}</span>
        {pill && (
          <span className={`wf-pill ${tone}`}>
            {tone === 'live' && <span className="wf-dot" />}
            {pill}
          </span>
        )}
      </span>
      {children}
    </button>
  );
}

/** What every widget can use: the weather, the settings, and a way to open a settings page. */
export interface ShelfProps {
  prefs: Prefs;
  weather: Weather | null;
  onOpen: (page: PageId, arg?: string) => void;
}

/** Back-compat name used by the layouts. */
export type WeatherProps = ShelfProps;

export const SETUP: Record<string, { label: string; icon: IconName; kind: string; what: string }> = {
  cameras: { label: 'Cameras', icon: 'camera', kind: 'cameras', what: 'your doorbell or cameras' },
  car: { label: 'Car', icon: 'car', kind: 'car', what: 'your car' },
  controls: { label: 'Home', icon: 'bulb', kind: 'climate', what: 'lights, locks and thermostat' },
  energy: { label: 'Energy', icon: 'bolt', kind: 'energy', what: 'solar and home battery' },
  calendar: { label: 'Calendar', icon: 'calendar', kind: 'calendar', what: 'your family calendar' },
  deliveries: { label: 'Deliveries', icon: 'box', kind: 'cameras', what: 'package tracking' }
};

export function SetupCard({ id, onOpen }: { id: string; onOpen: ShelfProps['onOpen'] }) {
  const s = SETUP[id];
  return (
    <Tile id={id} label={s.label} pill="Not set up" tint={['#6b7280', '#4a5568']} className="setup" onClick={() => onOpen('device', s.kind)}>
      <span className="wf-setup">
        <span className="wf-disc">
          <Icon name={s.icon} size={30} width={1.8} />
        </span>
        <span className="wf-setup-text">
          <b>Connect {s.what}</b>
          <Sub>from your phone app</Sub>
        </span>
      </span>
    </Tile>
  );
}

export function connectionText(n: NetworkInfo | null): string {
  if (!n) return 'Checking…';
  if (!n.online) return 'Offline';
  if (n.type === 'ethernet') return 'Wired';
  if (n.type === 'wifi') {
    const signal = ['Very weak', 'Weak', 'OK', 'Good', 'Strong'][n.bars ?? 0];
    return `Wi-Fi · ${signal} signal${n.ghz ? ` · ${n.ghz} GHz` : ''}`;
  }
  return 'Online';
}

/** Runs a short speed test now (and once a day when the widget is showing). */
export function useSpeed(): { speed: Speed | null; testing: boolean; test: () => void; failed: boolean } {
  const [speed, setSpeed] = useState<Speed | null>(lastSpeed);
  const [testing, setTesting] = useState(false);
  const [failed, setFailed] = useState(false);
  const test = () => {
    if (testing) return;
    setTesting(true);
    setFailed(false);
    runSpeedTest()
      .then(setSpeed)
      .catch(() => setFailed(true))
      .finally(() => setTesting(false));
  };
  useEffect(() => {
    const last = lastSpeed();
    if (!last || Date.now() - last.at > 24 * 3600_000) {
      const id = window.setTimeout(test, 8000); // after the screen has settled
      return () => window.clearTimeout(id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return { speed, testing, test, failed };
}


// Two colours for the card's tint, by sky.
export const SKY: Record<WeatherKind | 'night', [string, string]> = {
  clear: ['#f5a623', '#ffcf5c'],
  night: ['#3a3f9a', '#6a4fb0'],
  partly: ['#e8a84a', '#5f87b8'],
  cloudy: ['#7d8ba1', '#56657d'],
  fog: ['#8a94a3', '#6b7686'],
  drizzle: ['#4f8fb5', '#5b6f9a'],
  rain: ['#2f6bff', '#3f8fb0'],
  snow: ['#9fd3ff', '#c9d6ea'],
  storm: ['#5b3fa0', '#2f4b7a']
};


/** Wi-Fi signal bars (1–4). */
export function Bars({ n }: { n: number }) {
  return (
    <span className="wf-bars" aria-hidden="true">
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className={i < n ? 'on' : undefined} style={{ height: 6 + i * 4 }} />
      ))}
    </span>
  );
}

