import { useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { WIDGETS } from '../data/home';
import { LEAGUES, NEWS_SOURCES, formatPrice, symbolLabel, useAir, useHeadlines, useQuotes, useScores, type Game, type Side } from '../data/live';
import { useNetworkInfo } from '../native/tvApps';
import type { ShelfLayout } from '../state/prefs';
import { Icon } from './Icon';
import { Bars, SETUP, SKY, SetupCard, Tile, connectionText, useSpeed, type PillTone, type ShelfProps } from './widgetParts';
import { WeatherIcon } from './WeatherIcon';
import { CalendarCard, CamerasCard, CarCard, ControlsCard, EnergyCard } from './DeviceWidgets';
import { CamerasShelf, CarShelf, ControlsShelf, MarketsShelf, NetworkShelf, WeatherShelf } from './ShelfLayouts';
import './widgets.css';

const Sub = ({ children }: { children: ReactNode }) => <span className="w-sub">{children}</span>;

const Waiting = ({ failed, what }: { failed: boolean; what: string }) => <Sub>{failed ? `Couldn't load ${what}. Trying again soon.` : 'Loading…'}</Sub>;

/* ---------- free live data ---------- */

/* ---------- Weather ---------- */

function WeatherCard({ weather, prefs, onOpen }: ShelfProps) {
  const place = prefs.weather.place;
  if (!weather)
    return (
      <Tile id="weather" label="Weather" pill="Set up" tint={SKY.cloudy} onClick={() => onOpen('weather')}>
        <span className="wf-main">
          <span className="wf-disc">
            <Icon name="cloud" size={30} width={1.8} />
          </span>
          <span className="wf-col">
            <b className="wf-title">Set your town</b>
            <Sub>Settings › Weather location</Sub>
          </span>
        </span>
      </Tile>
    );
  const today = weather.days[0];
  const tomorrow = weather.days[1];
  const sky = weather.kind === 'clear' && !weather.isDay ? SKY.night : SKY[weather.kind];
  return (
    <Tile
      id="weather"
      label={place?.name ?? 'Weather'}
      pill={today ? `H ${today.hi}°  L ${today.lo}°` : undefined}
      tint={sky}
      onClick={() => onOpen('weather')}
      ariaLabel={`Weather: ${weather.temp} degrees, ${weather.label}`}
    >
      <span className="wf-main">
        <WeatherIcon kind={weather.kind} night={!weather.isDay} size={48} width={1.6} />
        <span className="wf-num">{weather.temp}°</span>
        <span className="wf-col wf-right">
          <b className="wrap">{weather.label}</b>
          {tomorrow && <Sub>Tomorrow {tomorrow.hi}°</Sub>}
        </span>
      </span>
    </Tile>
  );
}

/* ---------- Air quality ---------- */

const AQI_COLORS: [number, string, PillTone][] = [
  [50, '#3cb371', 'good'],
  [100, '#e8b923', 'warn'],
  [150, '#ff8c42', 'bad'],
  [200, '#e5484d', 'bad'],
  [999, '#8e44ad', 'bad']
];

function AirCard({ prefs, onOpen }: ShelfProps) {
  const place = prefs.weather.place;
  const { data, failed } = useAir(place);
  if (!place)
    return (
      <Tile id="air" label="Air quality" pill="Set up" tint={['#3cb371', '#56657d']} onClick={() => onOpen('weather')}>
        <span className="wf-main">
          <span className="wf-disc">
            <Icon name="air" size={30} width={1.8} />
          </span>
          <span className="wf-col">
            <b className="wf-title">Set your town</b>
            <Sub>Settings › Weather location</Sub>
          </span>
        </span>
      </Tile>
    );
  const level = data ? AQI_COLORS.find(([max]) => data.aqi <= max)! : AQI_COLORS[0];
  return (
    <Tile id="air" label="Air quality" pill={data?.label} tone={level[2]} tint={[level[1], level[1]]} ariaLabel={data ? `Air quality ${data.aqi}, ${data.label}` : 'Air quality'}>
      {data ? (
        <span className="wf-stack">
          <span className="wf-main">
            <span className="wf-num">{data.aqi}</span>
            <span className="wf-col wf-right">
              <b>US AQI</b>
              <Sub>
                {data.humidity}% humidity · PM2.5 {data.pm25}
              </Sub>
            </span>
          </span>
          <span className="wf-scale" aria-hidden="true">
            <span className="wf-marker" style={{ left: `${Math.min(100, (data.aqi / 300) * 100)}%`, background: level[1] }} />
          </span>
        </span>
      ) : (
        <Waiting failed={failed} what="air quality" />
      )}
    </Tile>
  );
}

/* ---------- Sports ---------- */

const leagueName = (id: string) => LEAGUES.find((l) => l.id === id)?.name ?? id;

/** One side of the scoreboard: logo on a dark disc (ESPN's logos are made for dark), then the short name. */
function TeamSide({ side, lost }: { side: Side; lost?: boolean }) {
  return (
    <span className={lost ? 'sb-team lost' : 'sb-team'}>
      <span className="sb-logo">{side.logo ? <img src={side.logo} alt="" width={44} height={44} /> : <b>{side.abbr}</b>}</span>
      <span className="sb-abbr">{side.abbr}</span>
    </span>
  );
}

/** A small scoreboard: away team, score (or VS), home team, tinted with both teams' colours. */
function Scoreboard({ g, onOpen }: { g: Game; onOpen: () => void }) {
  const a = Number(g.away.score);
  const h = Number(g.home.score);
  const done = g.state === 'post';
  const live = g.state === 'in';
  const status = done ? 'Final' : g.detail;
  const tint = (c: string | undefined, fallback: string) => (c && c !== '#000000' && c !== '#ffffff' ? c : fallback);
  const label = `${leagueName(g.league)}: ${g.away.name} ${g.state === 'pre' ? 'at' : g.away.score + ','} ${g.home.name} ${g.state === 'pre' ? '' : g.home.score}, ${status}`;
  return (
    <Tile id="sports" label={leagueName(g.league)} pill={status} tone={live ? 'live' : 'plain'} tint={[tint(g.away.color, '#3a4a66'), tint(g.home.color, '#4a3a3a')]} onClick={onOpen} ariaLabel={label}>
      <span className="sb-body">
        <TeamSide side={g.away} lost={done && a < h} />
        {g.state === 'pre' ? (
          <span className="sb-vs">vs</span>
        ) : (
          <span className="sb-score">
            <span className={done && a < h ? 'lost' : undefined}>{g.away.score}</span>
            <span className="sb-dash">–</span>
            <span className={done && h < a ? 'lost' : undefined}>{g.home.score}</span>
          </span>
        )}
        <TeamSide side={g.home} lost={done && h < a} />
      </span>
    </Tile>
  );
}

function SportsCard({ prefs, onOpen }: ShelfProps) {
  const { data, failed } = useScores(prefs.sports.leagues, prefs.sports.teams);
  const game = data?.[0];
  if (game) return <Scoreboard g={game} onOpen={() => onOpen('sports')} />;
  const none = !prefs.sports.leagues.length;
  return (
    <Tile id="sports" label="Sports" pill={none ? 'Set up' : undefined} tint={['#3a4a66', '#4a3a3a']} onClick={() => onOpen('sports')}>
      <span className="wf-main">
        <span className="wf-disc">
          <Icon name="ball" size={30} width={1.8} />
        </span>
        <span className="wf-col">
          {none ? (
            <>
              <b className="wf-title">Pick your teams</b>
              <Sub>Settings › Sports</Sub>
            </>
          ) : data ? (
            <>
              <b className="wf-title">No games today</b>
              <Sub>{prefs.sports.leagues.map(leagueName).join(' · ')}</Sub>
            </>
          ) : (
            <Waiting failed={failed} what="scores" />
          )}
        </span>
      </span>
    </Tile>
  );
}

/* ---------- Headlines ---------- */

function HeadlinesCard({ prefs, onOpen }: ShelfProps) {
  const { data, failed } = useHeadlines(prefs.news.source);
  const [i, setI] = useState(0);
  const count = data?.length ?? 0;
  useEffect(() => {
    if (count < 2) return;
    const id = window.setInterval(() => setI((x) => (x + 1) % count), 12_000);
    return () => window.clearInterval(id);
  }, [count]);
  const at = i % Math.max(1, count);
  const h = data?.[at];
  const label = NEWS_SOURCES.find((s) => s.value === prefs.news.source)?.label ?? 'Headlines';
  return (
    <Tile id="headlines" label={label} pill={count ? `${at + 1} / ${count}` : undefined} tint={['#7a5bb4', '#3d6fa8']} onClick={() => onOpen('news')} ariaLabel={h ? `${label}: ${h.title}` : label}>
      {h ? (
        <span className="wf-news" key={h.title}>
          <b className="wf-headline">{h.title}</b>
          <Sub>{h.source}</Sub>
        </span>
      ) : (
        <Waiting failed={failed} what="headlines" />
      )}
    </Tile>
  );
}

/* ---------- Markets ---------- */

function miniSpark(v: number[]) {
  const min = Math.min(...v);
  const max = Math.max(...v);
  const span = max - min || 1;
  return v.map((x, i) => `${((i * 60) / Math.max(1, v.length - 1)).toFixed(1)},${(2 + (1 - (x - min) / span) * 16).toFixed(1)}`).join(' ');
}

function MarketsCard({ prefs, onOpen }: ShelfProps) {
  const { data, failed } = useQuotes(prefs.markets.symbols.slice(0, 3));
  const lead = data?.[0];
  const up = (lead?.change ?? 0) >= 0;
  return (
    <Tile id="markets" label="Markets" pill={lead ? `${symbolLabel(lead.symbol)} ${up ? '▲' : '▼'}` : undefined} tone={lead ? (up ? 'good' : 'bad') : 'plain'} tint={up ? ['#1f9d58', '#2f6b5a'] : ['#c8322b', '#6b2f3a']} onClick={() => onOpen('markets')}>
      {data ? (
        <span className="wf-quotes">
          {data.map((q) => (
            <span key={q.symbol} className="wf-quote">
              <b>{symbolLabel(q.symbol)}</b>
              <svg className={q.change >= 0 ? 'wf-spark up' : 'wf-spark down'} width="60" height="20" viewBox="0 0 60 20" aria-hidden="true">
                <polyline points={miniSpark(q.points)} />
              </svg>
              <span className="wf-price">{formatPrice(q)}</span>
              <span className={q.change >= 0 ? 'wf-chg up' : 'wf-chg down'}>
                {q.change >= 0 ? '+' : '−'}
                {Math.abs(q.change).toFixed(2)}%
              </span>
            </span>
          ))}
        </span>
      ) : (
        <Waiting failed={failed} what="prices" />
      )}
    </Tile>
  );
}

/* ---------- Internet ---------- */

function NetworkCard() {
  const net = useNetworkInfo();
  const { speed, testing, test, failed } = useSpeed();
  const offline = net?.online === false;
  return (
    <Tile id="network" label="Internet" pill={offline ? 'Offline' : 'Online'} tone={offline ? 'bad' : 'good'} tint={['#2f6bff', '#00a99d']} onClick={test} ariaLabel="Internet speed. Press OK to test again.">
      <span className="wf-stack">
        <span className="wf-main">
          {testing ? (
            <b className="wf-title">Testing speed…</b>
          ) : speed ? (
            <>
              <span className="wf-num">{speed.down}</span>
              <span className="wf-col wf-right">
                <b>Mbps down</b>
                <Sub>
                  {speed.up} up · {speed.ping} ms
                </Sub>
              </span>
            </>
          ) : (
            <b className="wf-title">{failed ? "Speed test didn't finish" : 'Press OK to test speed'}</b>
          )}
        </span>
        <span className="wf-foot">
          {net?.type === 'wifi' && <Bars n={Math.max(1, net.bars ?? 0)} />}
          <Sub>{connectionText(net)}</Sub>
        </span>
      </span>
    </Tile>
  );
}

function WidgetCard(props: { id: string } & ShelfProps) {
  const { id } = props;
  switch (id) {
    case 'cameras':
      return <CamerasCard {...props} />;
    case 'controls':
      return <ControlsCard {...props} />;
    case 'car':
      return <CarCard {...props} />;
    case 'energy':
      return <EnergyCard {...props} />;
    case 'calendar':
      return <CalendarCard {...props} />;
    case 'weather':
      return <WeatherCard {...props} />;
    case 'air':
      return <AirCard {...props} />;
    case 'sports':
      return <SportsCard {...props} />;
    case 'headlines':
      return <HeadlinesCard {...props} />;
    case 'markets':
      return <MarketsCard {...props} />;
    case 'network':
      return <NetworkCard />;
    default:
      return SETUP[id] ? <SetupCard id={id} onOpen={props.onOpen} /> : null;
  }
}

interface Props extends ShelfProps {
  ids: string[];
  layout: ShelfLayout;
  onEdit: () => void;
}

const LAYOUTS: Record<Exclude<ShelfLayout, 'mixed'>, ComponentType<ShelfProps>> = {
  cameras: CamerasShelf,
  weather: WeatherShelf,
  controls: ControlsShelf,
  car: CarShelf,
  markets: MarketsShelf,
  network: NetworkShelf
};

export function WidgetShelf({ ids, layout, onEdit, ...shared }: Props) {
  const valid = ids.filter((id) => WIDGETS.some((w) => w.id === id));
  if (layout !== 'mixed') {
    const Layout = LAYOUTS[layout];
    return (
      <section className="shelf" aria-label="Widgets">
        <Layout {...shared} />
      </section>
    );
  }
  return (
    <section className="shelf" aria-label="Widgets">
      {valid.length ? (
        <div className="shelf-row">
          {valid.map((id) => (
            <WidgetCard key={id} id={id} {...shared} />
          ))}
        </div>
      ) : (
        <div className="shelf-row">
          <button type="button" className="widget add" data-nav onClick={onEdit}>
            <Icon name="plus" size={32} />
            <span className="w-title">Add widgets</span>
          </button>
        </div>
      )}
    </section>
  );
}
