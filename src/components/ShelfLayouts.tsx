import type { ReactNode } from 'react';
import { formatPrice, symbolLabel, useQuotes, type Quote } from '../data/live';
import { useNetworkInfo } from '../native/tvApps';
import { Icon, type IconName } from './Icon';
import { WeatherIcon } from './WeatherIcon';
import { Bars, SKY, SetupCard, Tile, connectionText, useSpeed, type ShelfProps } from './widgetParts';

// Single-topic shelf layouts (from the design canvas), in the same tile look as the mixed shelf.
// Weather, markets and the internet are live; cameras, home controls and the car wait for you
// to connect them from your phone.

const Sub = ({ children }: { children: ReactNode }) => <span className="w-sub">{children}</span>;
const GREY: [string, string] = ['#6b7280', '#4a5568'];

/* ---------- devices not connected yet ---------- */

function NotSetUp({ icon, title, what, kind, onOpen }: { icon: IconName; title: string; what: string; kind: string; onOpen: ShelfProps['onOpen'] }) {
  return (
    <div className="shelf-row">
      <Tile id={kind} label={title} pill="Not set up" tint={GREY} className="wide" onClick={() => onOpen('device', kind)}>
        <span className="wf-main" style={{ gap: 24 }}>
          <span className="wf-disc big">
            <Icon name={icon} size={40} width={1.6} />
          </span>
          <span className="wf-col wf-right">
            <b className="wf-title">{title} aren't set up yet</b>
            <Sub>Connect {what} from your phone app, then they show up here.</Sub>
          </span>
          <Icon name="chevronRight" size={30} />
        </span>
      </Tile>
    </div>
  );
}

export const CamerasShelf = ({ onOpen }: ShelfProps) => <NotSetUp icon="camera" title="Cameras" what="your doorbell and cameras" kind="cameras" onOpen={onOpen} />;
export const ControlsShelf = ({ onOpen }: ShelfProps) => <NotSetUp icon="bulb" title="Home controls" what="lights, locks and the thermostat" kind="climate" onOpen={onOpen} />;
export const CarShelf = ({ onOpen }: ShelfProps) => <NotSetUp icon="car" title="Car controls" what="your car" kind="car" onOpen={onOpen} />;

/* ---------- Weather & calendar ---------- */

export function WeatherShelf({ weather, prefs, onOpen }: ShelfProps) {
  if (!weather)
    return (
      <div className="shelf-row">
        <Tile id="weather" label="Weather" pill="Set up" tint={SKY.cloudy} className="wide" onClick={() => onOpen('weather')}>
          <span className="wf-main">
            <span className="wf-disc">
              <Icon name="cloud" size={30} width={1.8} />
            </span>
            <span className="wf-col">
              <b className="wf-title">Set your town for the weather</b>
              <Sub>Settings › Weather location</Sub>
            </span>
          </span>
        </Tile>
        <SetupCard id="calendar" onOpen={onOpen} />
      </div>
    );
  const today = weather.days[0];
  const sky = weather.kind === 'clear' && !weather.isDay ? SKY.night : SKY[weather.kind];
  return (
    <div className="shelf-row">
      <Tile
        id="weather"
        label={prefs.weather.place?.name ?? 'Weather'}
        pill={today ? `H ${today.hi}°  L ${today.lo}°` : undefined}
        tint={sky}
        className="wide"
        onClick={() => onOpen('weather')}
        ariaLabel={`Weather: ${weather.temp} degrees, ${weather.label}, ${weather.days.length - 1}-day forecast`}
      >
        <span className="wf-main wx-row">
          <span className="wf-main wx-now">
            <WeatherIcon kind={weather.kind} night={!weather.isDay} size={52} width={1.6} />
            <span className="wf-num">{weather.temp}°</span>
            <span className="wf-col">
              <b>{weather.label}</b>
              <Sub>Feels like {weather.feels}°</Sub>
            </span>
          </span>
          <span className="wx-days">
            {weather.days.slice(1, 6).map((d) => (
              <span key={d.day} className="wx-day">
                <span className="wx-name">{d.day}</span>
                <WeatherIcon kind={d.kind} size={30} width={1.6} />
                <span className="wx-temp">
                  {d.hi}° <span>{d.lo}°</span>
                </span>
              </span>
            ))}
          </span>
        </span>
      </Tile>
      <SetupCard id="calendar" onOpen={onOpen} />
    </div>
  );
}

/* ---------- Markets ---------- */

function spark(v: number[]) {
  const min = Math.min(...v);
  const max = Math.max(...v);
  const span = max - min || 1;
  return v.map((x, i) => `${((i * 280) / Math.max(1, v.length - 1)).toFixed(1)},${(4 + (1 - (x - min) / span) * 40).toFixed(1)}`).join(' ');
}

function StockCard({ q, onOpen }: { q: Quote; onOpen: ShelfProps['onOpen'] }) {
  const up = q.change >= 0;
  const line = spark(q.points);
  const change = `${Math.abs(q.change).toFixed(2)}%`;
  const label = symbolLabel(q.symbol);
  const name = q.name !== label ? q.name : q.symbol.startsWith('^') ? 'Index' : '';
  return (
    <Tile
      id={`stock-${q.symbol}`}
      label={label}
      pill={`${up ? '▲' : '▼'} ${change}`}
      tone={up ? 'good' : 'bad'}
      tint={up ? ['#1f9d58', '#2f6b5a'] : ['#c8322b', '#6b2f3a']}
      onClick={() => onOpen('markets')}
      ariaLabel={`${q.name} ${formatPrice(q)}, ${up ? 'up' : 'down'} ${change}`}
    >
      <span className="wf-stack" style={{ gap: 6 }}>
        <span className="wf-col">
          <span className="wf-num" style={{ fontSize: 38 }}>
            {formatPrice(q)}
          </span>
          {name && <Sub>{name}</Sub>}
        </span>
        <svg className={up ? 'spark up' : 'spark down'} width="100%" height="34" viewBox="0 0 280 48" preserveAspectRatio="none" aria-hidden="true">
          <polygon points={`${line} 280,48 0,48`} />
          <polyline points={line} />
        </svg>
      </span>
    </Tile>
  );
}

export function MarketsShelf({ prefs, onOpen }: ShelfProps) {
  const { data, failed } = useQuotes(prefs.markets.symbols);
  const empty = !prefs.markets.symbols.length;
  if (empty || !data)
    return (
      <div className="shelf-row">
        <Tile id="markets" label="Markets" tint={['#1f9d58', '#2f6b5a']} className="wide" onClick={() => onOpen('markets')}>
          <span className="wf-main">
            <span className="wf-disc">
              <Icon name="chart" size={30} width={1.8} />
            </span>
            <span className="wf-col">
              <b className="wf-title">{empty ? 'Add stocks to your watchlist' : failed ? "Couldn't load prices" : 'Loading prices…'}</b>
              <Sub>{empty ? 'Settings › Markets' : failed ? 'Trying again soon.' : ' '}</Sub>
            </span>
          </span>
        </Tile>
      </div>
    );
  return (
    <div className="shelf-row">
      {data.map((q) => (
        <StockCard key={q.symbol} q={q} onOpen={onOpen} />
      ))}
    </div>
  );
}

/* ---------- Network ---------- */

export function NetworkShelf({ onOpen }: ShelfProps) {
  const net = useNetworkInfo();
  const { speed, testing, test, failed } = useSpeed();
  const offline = net?.online === false;
  const when = speed ? new Date(speed.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
  return (
    <div className="shelf-row">
      <Tile id="network" label="Internet" pill={offline ? 'Offline' : 'Online'} tone={offline ? 'bad' : 'good'} tint={['#2f6bff', '#00a99d']} className="net-speed" onClick={test} ariaLabel="Internet speed. Press OK to test again.">
        {testing ? (
          <b className="wf-title">Testing speed…</b>
        ) : speed ? (
          <span className="net-nums">
            {[
              [String(speed.down), 'Mbps down'],
              [String(speed.up), 'Mbps up'],
              [String(speed.ping), 'ms ping']
            ].map(([n, l]) => (
              <span key={l} className="wf-col">
                <span className="wf-num" style={{ fontSize: 44 }}>
                  {n}
                </span>
                <Sub>{l}</Sub>
              </span>
            ))}
          </span>
        ) : (
          <b className="wf-title">{failed ? "Speed test didn't finish. Press OK to try again." : 'Press OK to test your speed'}</b>
        )}
        {speed && !testing && <Sub>Tested at {when} · OK to test again</Sub>}
      </Tile>
      <Tile id="this-tv" label="This TV" pill={net?.linkMbps ? `${net.linkMbps} Mbps link` : undefined} tint={['#2f6bff', '#5f6b8a']} ariaLabel="This TV's connection">
        <span className="wf-main">
          <span className="wf-disc">
            <Icon name="display" size={30} width={1.8} />
          </span>
          <span className="wf-col wf-right">
            <b className="wrap">{connectionText(net)}</b>
          </span>
        </span>
        <span className="wf-foot">
          {net?.type === 'wifi' && <Bars n={Math.max(1, net.bars ?? 0)} />}
          <Sub>{net?.type === 'wifi' ? 'Wi-Fi signal' : net?.type === 'ethernet' ? 'Ethernet' : ' '}</Sub>
        </span>
      </Tile>
      <Tile id="router" label="Your router" pill="Not set up" tint={GREY} className="grow" onClick={() => onOpen('device', 'network')}>
        <span className="wf-setup">
          <span className="wf-disc">
            <Icon name="wifi" size={30} width={1.8} />
          </span>
          <span className="wf-setup-text">
            <b>Connect your router from your phone</b>
            <Sub>See devices, turn on guest Wi-Fi and pause kids' internet.</Sub>
          </span>
        </span>
      </Tile>
    </div>
  );
}
