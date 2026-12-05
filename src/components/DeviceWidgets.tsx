import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { accountsFor, useConnections } from '../native/connections';
import { isNativeTv } from '../native/tvApps';
import { ago, clockTime, deviceAction, useDevices, useSnapshot, type CalEvent, type Camera, type Car, type Control, type Devices, type EnergySite, type Router, type Thermostat } from '../native/devices';
import { Icon, type IconName } from './Icon';
import { SetupCard, Tile, type ShelfProps } from './widgetParts';

// The widgets for devices connected from a phone (cameras, lights and locks, the car, the calendar…),
// in the same tile look as the rest of the shelf. Each brand's data arrives in the same shapes
// (native/devices.ts), so nothing here knows which brand a device came from.

const Sub = ({ children }: { children: ReactNode }) => <span className="w-sub">{children}</span>;
const GREY: [string, string] = ['#6b7280', '#4a5568'];

/** Which connected-account kinds feed each widget. */
const KINDS: Record<string, string[]> = {
  cameras: ['cameras'],
  controls: ['climate', 'locks'],
  car: ['car'],
  energy: ['energy'],
  calendar: ['calendar'],
  network: ['network']
};

const HAS: Record<string, (d: Devices) => boolean> = {
  cameras: (d) => d.cameras.length > 0,
  controls: (d) => d.controls.length + d.thermostats.length > 0,
  car: (d) => d.cars.length > 0,
  energy: (d) => d.energy.length > 0,
  calendar: (d) => d.events.length > 0,
  network: (d) => d.network.length > 0
};

/**
 * Where a device widget stands: "ready" (show it), "waiting" (connected, nothing read yet or it
 * failed: `message` says which), or "none" (nothing connected: show the set-up card).
 */
export function useDeviceWidget(id: string): { d: Devices; state: 'ready' | 'waiting' | 'none'; message: string } {
  const d = useDevices();
  const accounts = useConnections().filter((a) => KINDS[id]?.some((k) => accountsFor([a], k).length));
  const has = HAS[id]?.(d) ?? false;
  // the browser preview has no accounts: sample data (?demo) stands in for them
  if (has && (accounts.length || !isNativeTv)) return { d, state: 'ready', message: '' };
  if (!accounts.length) return { d, state: 'none', message: '' };
  const err = d.errors.find((e) => accounts.some((a) => a.id === e.account));
  // a calendar read without a problem but with nothing in it is simply free
  if (id === 'calendar' && !err && d.readAt) return { d, state: 'ready', message: '' };
  return { d, state: 'waiting', message: err ? err.message : `Reading ${accounts[0].brandName}…` };
}

/** A tile for "connected, but nothing to show yet" (or what went wrong). */
function Waiting({ id, label, icon, message, onOpen, className }: { id: string; label: string; icon: IconName; message: string; onOpen: ShelfProps['onOpen']; className?: string }) {
  return (
    <Tile id={id} label={label} tint={GREY} className={className} onClick={() => onOpen('widget', id)}>
      <span className="wf-setup">
        <span className="wf-disc">
          <Icon name={icon} size={30} width={1.8} />
        </span>
        <span className="wf-setup-text">
          <b>{message}</b>
          <Sub>OK for the settings</Sub>
        </span>
      </span>
    </Tile>
  );
}

/** A short message on a tile for a few seconds (an action that worked, or why it can't). */
function useFlash(): [string, (text: string) => void] {
  const [text, setText] = useState('');
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return [
    text,
    (t: string) => {
      setText(t);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setText(''), 4000);
    }
  ];
}

/* ---------- Cameras ---------- */

const RECENT_MOTION_MS = 5 * 60_000;

/** One camera: its latest still picture, the name and what's happening in a dark foot. */
export function CameraFeed({ cam, big }: { cam: Camera; big?: boolean }) {
  const [tick, setTick] = useState(0);
  const src = useSnapshot(cam, 60_000, tick);
  const [shotAt, setShotAt] = useState(0);
  useEffect(() => {
    if (src) setShotAt(Date.now());
  }, [src]);
  const motion = cam.motionAt && Date.now() - cam.motionAt < RECENT_MOTION_MS;
  const offline = cam.online === false;
  const scene = sceneFor(cam);
  return (
    <button
      type="button"
      className={['feed', src ? '' : scene, motion ? 'alert' : '', offline ? 'offline' : '', big ? 'big' : ''].filter(Boolean).join(' ')}
      data-nav
      data-widget={`cam-${cam.id}`}
      aria-label={`${cam.name} camera${offline ? ', offline' : ''}. Press OK for a new picture.`}
      onClick={() => setTick((t) => t + 1)}
    >
      {src && <img className="feed-img" src={src} alt="" />}
      <span className={offline ? 'feed-live off' : 'feed-live'}>
        {offline ? 'OFFLINE' : cam.live ? (
          <>
            <span className="wf-dot" /> LIVE
          </>
        ) : (
          cam.brand.toUpperCase()
        )}
      </span>
      {shotAt > 0 && !offline && <span className="feed-time">{clockTime(shotAt)}</span>}
      {!src && !offline && cam.snapshot && isNativeTv && <span className="feed-wait">Getting a picture…</span>}
      <span className="feed-foot">
        <b>{cam.name}</b>
        <span className={motion ? 'feed-alert' : undefined}>{motion && cam.motionAt ? `Motion · ${ago(cam.motionAt)}` : cam.detail ?? cam.brand}</span>
      </span>
    </button>
  );
}

/** A drawn stand-in until the first picture arrives, matched to the camera's name where it can be. */
function sceneFor(cam: Camera) {
  const n = `${cam.name} ${cam.detail ?? ''}`.toLowerCase();
  if (/garage/.test(n)) return 'scene-garage';
  if (/drive|street|car/.test(n)) return 'scene-drive';
  if (/yard|back|pool|garden/.test(n)) return 'scene-yard';
  return 'scene-door';
}

export function CamerasShelf({ onOpen }: ShelfProps) {
  const { d, state, message } = useDeviceWidget('cameras');
  if (state === 'none') return <NotSetUp icon="camera" title="Cameras" what="your doorbell and cameras" id="cameras" onOpen={onOpen} />;
  if (state === 'waiting')
    return (
      <div className="shelf-row">
        <Waiting id="cameras" label="Cameras" icon="camera" message={message} onOpen={onOpen} className="wide" />
      </div>
    );
  // cameras with motion first, then the order the brand gives
  const cams = [...d.cameras].sort((a, b) => Number(b.online !== false) - Number(a.online !== false) || (b.motionAt ?? 0) - (a.motionAt ?? 0)).slice(0, 4);
  return (
    <div className="shelf-row">
      {cams.map((c) => (
        <CameraFeed key={`${c.account}/${c.id}`} cam={c} />
      ))}
      <Tile id="all-cams" label="All" tint={GREY} className="all-cams" onClick={() => onOpen('widget', 'cameras')} ariaLabel={`All ${d.cameras.length} cameras`}>
        <span className="wf-col all-cams-body">
          <Icon name="grid" size={34} width={1.8} />
          <b>{d.cameras.length} camera{d.cameras.length === 1 ? '' : 's'}</b>
          <Sub>{d.cameras.filter((c) => c.online === false).length ? `${d.cameras.filter((c) => c.online === false).length} offline` : 'All online'}</Sub>
        </span>
      </Tile>
    </div>
  );
}

/** Mixed shelf: the camera with the latest motion (or the first one). */
export function CamerasCard({ onOpen }: ShelfProps) {
  const { d, state, message } = useDeviceWidget('cameras');
  if (state === 'none') return <SetupCard id="cameras" onOpen={onOpen} />;
  if (state === 'waiting') return <Waiting id="cameras" label="Cameras" icon="camera" message={message} onOpen={onOpen} />;
  const cam = [...d.cameras].sort((a, b) => (b.motionAt ?? 0) - (a.motionAt ?? 0) || Number(b.online !== false) - Number(a.online !== false))[0];
  return <CameraFeed cam={cam} />;
}

/* ---------- Home controls ---------- */

const CONTROL_ICON: Record<Control['type'], IconName> = { light: 'bulb', lock: 'lock', garage: 'house', alarm: 'shield', blinds: 'grid', switch: 'plug' };
const CONTROL_NAME: Record<Control['type'], string> = { light: 'Light', lock: 'Lock', garage: 'Garage', alarm: 'Alarm', blinds: 'Blinds', switch: 'Switch' };
/** The one safe thing OK does for each state (never unlock, open or disarm). */
const NEXT: Partial<Record<Control['state'], Control['actions'] extends (infer A)[] | undefined ? A : never>> = { on: 'off', off: 'on', unlocked: 'lock', open: 'close' };
/** Where to go instead, for what the TV won't do. */
const ONLY_IN_APP: Partial<Record<Control['state'], string>> = { locked: 'Unlock it from the {b} app', closed: 'Open it from the {b} app', disarmed: 'Arm it from the {b} app', armed: 'Turn it off from the {b} app' };

function stateTone(c: Control): 'good' | 'warn' | 'bad' | 'plain' {
  if (c.state === 'locked' || c.state === 'closed' || c.state === 'armed') return 'good';
  if (c.state === 'unlocked' || c.state === 'open') return 'warn';
  return 'plain';
}

function ControlTile({ c }: { c: Control }) {
  const [flash, setFlash] = useFlash();
  const [busy, setBusy] = useState(false);
  const next = NEXT[c.state];
  const can = next && c.actions?.includes(next);
  const on = c.state === 'on';
  const press = async () => {
    if (busy) return;
    if (!can) {
      setFlash((ONLY_IN_APP[c.state] ?? 'Change it from the {b} app').replace('{b}', c.brand));
      return;
    }
    setBusy(true);
    try {
      await deviceAction(c, next);
    } catch (e) {
      setFlash(e instanceof Error && e.message ? e.message : "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  };
  const label = c.label ?? c.state;
  return (
    <Tile
      id={`ctl-${c.id}`}
      label={CONTROL_NAME[c.type]}
      pill={busy ? '…' : label.split(' · ')[0]}
      tone={busy ? 'plain' : stateTone(c)}
      tint={on ? ['#f5b942', '#e08a2c'] : c.state === 'unlocked' || c.state === 'open' ? ['#e8b923', '#6b7280'] : GREY}
      className={on ? 'ctl on' : 'ctl'}
      onClick={press}
      ariaLabel={`${c.name}: ${label}.${can ? ` Press OK to ${next === 'off' ? 'turn off' : next === 'on' ? 'turn on' : next}.` : ''}`}
    >
      <span className="wf-col ctl-body">
        <span className={on ? 'wf-disc lit' : 'wf-disc'}>
          <Icon name={CONTROL_ICON[c.type]} size={28} width={1.8} />
        </span>
        <b>{c.name}</b>
        <Sub>{flash || (c.battery != null && c.battery < 20 ? `Battery ${c.battery}%` : label.split(' · ').slice(1).join(' · ') || (can ? `OK to ${next === 'off' ? 'turn off' : next === 'on' ? 'turn on' : next}` : c.brand))}</Sub>
      </span>
    </Tile>
  );
}

/** The thermostat: − and + set the target; sent once you stop pressing. */
function ThermostatCard({ t }: { t: Thermostat }) {
  const [target, setTarget] = useState(t.target);
  const [flash, setFlash] = useFlash();
  const send = useRef(0);
  const want = useRef(t.target); // the latest press, even before React shows it
  useEffect(() => {
    want.current = t.target;
    setTarget(t.target);
  }, [t.target]);
  useEffect(() => () => window.clearTimeout(send.current), []);
  const step = (by: number) => {
    if (!t.canSet || want.current == null) {
      setFlash(`Change it from the ${t.brand} app`);
      return;
    }
    const v = want.current + by;
    want.current = v;
    setTarget(v);
    window.clearTimeout(send.current);
    send.current = window.setTimeout(() => {
      deviceAction(t, 'setTemp', v).catch((e) => {
        want.current = t.target;
        setTarget(t.target);
        setFlash(e instanceof Error && e.message ? e.message : "That didn't work. Try again.");
      });
    }, 1200);
  };
  const tint: [string, string] = t.mode === 'cool' ? ['#2f8fff', '#5f6b8a'] : t.mode === 'off' ? GREY : ['#ff7a3d', '#c8502b'];
  const style = { '--t1': tint[0], '--t2': tint[1] } as CSSProperties;
  const changed = target !== t.target;
  return (
    <div className="widget tile2 thermo" style={style} data-widget="thermostat" role="group" aria-label={`${t.name}: ${t.indoor ?? ''} degrees indoors, set to ${target ?? ''}`}>
      <span className="wf-head">
        <span className="wf-label">{t.name}</span>
        <span className="wf-pill">{changed ? `Set to ${target}°` : t.mode === 'off' ? 'Off' : t.label?.split(' to ')[0] ?? t.mode}</span>
      </span>
      <span className="thermo-row">
        <button type="button" className="round-btn" data-nav aria-label="Cooler" onClick={() => step(-1)}>
          −
        </button>
        <span className="wf-col thermo-mid">
          <span className="wf-num thermo-num">{target != null ? `${target}°` : '—'}</span>
          <Sub>{flash || [t.indoor != null && `Indoors ${t.indoor}°`, t.humidity != null && `${t.humidity}%`].filter(Boolean).join(' · ')}</Sub>
        </span>
        <button type="button" className="round-btn" data-nav aria-label="Warmer" onClick={() => step(1)}>
          +
        </button>
      </span>
    </div>
  );
}

export function ControlsShelf({ onOpen }: ShelfProps) {
  const { d, state, message } = useDeviceWidget('controls');
  if (state === 'none') return <NotSetUp icon="bulb" title="Home controls" what="lights, locks and the thermostat" id="controls" onOpen={onOpen} />;
  if (state === 'waiting')
    return (
      <div className="shelf-row">
        <Waiting id="controls" label="Home" icon="bulb" message={message} onOpen={onOpen} className="wide" />
      </div>
    );
  const room = d.thermostats.length ? 5 : 7;
  // the doors first (locks, garage, alarm), then lights
  const order: Control['type'][] = ['lock', 'garage', 'alarm', 'light', 'switch', 'blinds'];
  const controls = [...d.controls].sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type)).slice(0, room);
  return (
    <div className="shelf-row" data-scroll-x>
      {d.thermostats.slice(0, 1).map((t) => (
        <ThermostatCard key={t.id} t={t} />
      ))}
      {controls.map((c) => (
        <ControlTile key={`${c.account}/${c.id}`} c={c} />
      ))}
    </div>
  );
}

/** Mixed shelf: the thermostat and how the doors stand. */
export function ControlsCard({ onOpen }: ShelfProps) {
  const { d, state, message } = useDeviceWidget('controls');
  if (state === 'none') return <SetupCard id="controls" onOpen={onOpen} />;
  if (state === 'waiting') return <Waiting id="controls" label="Home" icon="bulb" message={message} onOpen={onOpen} />;
  const t = d.thermostats[0];
  const doors = d.controls.filter((c) => c.type === 'lock' || c.type === 'garage');
  const open = doors.filter((c) => c.state === 'unlocked' || c.state === 'open');
  const lights = d.controls.filter((c) => c.type === 'light' && c.state === 'on').length;
  return (
    <Tile
      id="controls"
      label="Home"
      pill={doors.length ? (open.length ? `${open.length} open` : 'All locked') : undefined}
      tone={doors.length ? (open.length ? 'warn' : 'good') : 'plain'}
      tint={['#ff7a3d', '#5f6b8a']}
      onClick={() => onOpen('widget', 'controls')}
    >
      <span className="wf-main">
        {t?.indoor != null ? <span className="wf-num">{t.indoor}°</span> : <span className="wf-disc"><Icon name="house" size={30} width={1.8} /></span>}
        <span className="wf-col wf-right">
          <b>{open.length ? open.map((c) => c.name).join(', ') : t?.label ?? `${doors.length} doors closed`}</b>
          <Sub>{lights ? `${lights} light${lights === 1 ? '' : 's'} on` : 'Lights off'}</Sub>
        </span>
      </span>
    </Tile>
  );
}

/* ---------- Car ---------- */

function CarHero({ car, onOpen }: { car: Car; onOpen: ShelfProps['onOpen'] }) {
  const pct = car.battery ?? 0;
  const low = pct < 20;
  return (
    <Tile
      id="car"
      label={car.name}
      pill={car.asleep ? 'Asleep' : car.where === 'driving' ? 'Driving' : car.charging ? 'Charging' : undefined}
      tone={car.where === 'driving' ? 'live' : car.charging ? 'good' : 'plain'}
      tint={car.charging ? ['#3cb371', '#2f6b5a'] : ['#5f6b8a', '#3a4a66']}
      className="car-hero"
      onClick={() => onOpen('widget', 'car')}
      ariaLabel={`${car.name}: ${pct}% battery, ${car.range ?? ''} ${car.rangeUnit ?? ''} range. ${car.chargeLabel ?? ''}`}
    >
      <span className="wf-main car-main">
        <svg className="car-shape" width="150" height="62" viewBox="0 0 150 62" aria-hidden="true">
          <path d="M8 44 Q6 30 22 27 L44 24 Q58 10 80 9 L102 10 Q118 12 130 26 Q144 29 144 40 L144 44" />
          <path d="M8 44 H142" />
          <circle cx="38" cy="46" r="10" />
          <circle cx="114" cy="46" r="10" />
        </svg>
        <span className="wf-col wf-right">
          <span className="car-pct">
            <span className="wf-num">{car.battery ?? '—'}</span>
            <span>%</span>
            {car.range != null && <Sub>{`${car.range} ${car.rangeUnit ?? 'mi'}`}</Sub>}
          </span>
          <span className="car-bar">
            <span className={low ? 'low' : car.charging ? 'charging' : undefined} style={{ width: `${Math.max(3, pct)}%` }} />
          </span>
          <Sub>{car.chargeLabel ?? (car.updatedAt ? `Updated ${ago(car.updatedAt)}` : ' ')}</Sub>
        </span>
      </span>
    </Tile>
  );
}

/** A state the car reports (read only: the TV never wakes or unlocks the car). */
function CarState({ id, label, icon, on, state, sub }: { id: string; label: string; icon: IconName; on: boolean; state: string; sub?: string }) {
  return (
    <Tile id={`car-${id}`} label={label} tint={on ? ['#3cb371', '#5f6b8a'] : GREY} className="ctl" ariaLabel={`${label}: ${state}`}>
      <span className="wf-col ctl-body">
        <span className={on ? 'wf-disc on' : 'wf-disc'}>
          <Icon name={icon} size={28} width={1.8} />
        </span>
        <b>{state}</b>
        {sub && <Sub>{sub}</Sub>}
      </span>
    </Tile>
  );
}

export function CarShelf({ onOpen }: ShelfProps) {
  const { d, state, message } = useDeviceWidget('car');
  if (state === 'none') return <NotSetUp icon="car" title="Car controls" what="your car" id="car" onOpen={onOpen} />;
  if (state === 'waiting')
    return (
      <div className="shelf-row">
        <Waiting id="car" label="Car" icon="car" message={message} onOpen={onOpen} className="wide" />
      </div>
    );
  const car = d.cars[0];
  const t = car.insideTemp;
  return (
    <div className="shelf-row">
      <CarHero car={car} onOpen={onOpen} />
      {car.locked != null && <CarState id="lock" label="Doors" icon="lock" on={car.locked && !car.doorsOpen} state={car.doorsOpen ? 'Open' : car.locked ? 'Locked' : 'Unlocked'} />}
      {car.climateOn != null && <CarState id="climate" label="Climate" icon="bolt" on={car.climateOn} state={car.climateOn ? 'On' : 'Off'} sub={t != null ? `Inside ${t}°` : undefined} />}
      {car.sentry != null && <CarState id="sentry" label="Sentry" icon="shield" on={car.sentry} state={car.sentry ? 'On' : 'Off'} />}
      {car.trunkOpen != null && <CarState id="trunk" label="Trunk" icon="box" on={!car.trunkOpen} state={car.trunkOpen ? 'Open' : 'Closed'} />}
      <Tile id="car-status" label="Status" pill={car.tires === 'low' ? 'Tyres low' : undefined} tone={car.tires === 'low' ? 'warn' : 'plain'} tint={GREY} className="grow" onClick={() => onOpen('widget', 'car')}>
        <span className="wf-col">
          <b className="wf-title">{car.asleep ? 'Asleep' : car.whereLabel ?? 'Parked'}</b>
          <Sub>{[car.updatedAt && `Updated ${ago(car.updatedAt)}`, car.tires === 'ok' && 'Tyres OK', `${car.brand} · read only`].filter(Boolean).join(' · ')}</Sub>
        </span>
      </Tile>
    </div>
  );
}

/** Mixed shelf: battery and range. */
export function CarCard({ onOpen }: ShelfProps) {
  const { d, state, message } = useDeviceWidget('car');
  if (state === 'none') return <SetupCard id="car" onOpen={onOpen} />;
  if (state === 'waiting') return <Waiting id="car" label="Car" icon="car" message={message} onOpen={onOpen} />;
  const car = d.cars[0];
  return (
    <Tile id="car" label={car.name} pill={car.charging ? 'Charging' : car.whereLabel} tone={car.charging ? 'good' : 'plain'} tint={car.charging ? ['#3cb371', '#2f6b5a'] : ['#5f6b8a', '#3a4a66']} onClick={() => onOpen('widget', 'car')}>
      <span className="wf-stack">
        <span className="wf-main">
          <span className="wf-num">{car.battery ?? '—'}%</span>
          <span className="wf-col wf-right">
            <b>{car.range != null ? `${car.range} ${car.rangeUnit ?? 'mi'}` : car.name}</b>
            <Sub>{car.locked === false ? 'Unlocked' : car.locked ? 'Locked' : car.brand}</Sub>
          </span>
        </span>
        <span className="car-bar">
          <span className={(car.battery ?? 0) < 20 ? 'low' : car.charging ? 'charging' : undefined} style={{ width: `${Math.max(3, car.battery ?? 0)}%` }} />
        </span>
      </span>
    </Tile>
  );
}

/* ---------- Calendar ---------- */

function whenText(e: CalEvent): string {
  const d = new Date(e.start);
  const today = new Date();
  const tomorrow = new Date(today.getTime() + 86_400_000);
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  const day = same(d, today) ? 'Today' : same(d, tomorrow) ? 'Tomorrow' : d.toLocaleDateString([], { weekday: 'short' });
  return e.allDay ? day : `${day} ${clockTime(e.start)}`;
}

/** What's next: from now (or still going) onwards. */
const upcoming = (events: CalEvent[]) => {
  const now = Date.now();
  return events.filter((e) => (e.end ?? e.start + (e.allDay ? 86_400_000 : 3_600_000)) > now).sort((a, b) => a.start - b.start);
};

export function CalendarCard({ onOpen, wide }: ShelfProps & { wide?: boolean }) {
  const { d, state, message } = useDeviceWidget('calendar');
  if (state === 'none') return <SetupCard id="calendar" onOpen={onOpen} />;
  if (state === 'waiting') return <Waiting id="calendar" label="Calendar" icon="calendar" message={message} onOpen={onOpen} className={wide ? 'grow' : undefined} />;
  const next = upcoming(d.events);
  const first = next[0];
  const soon = first && first.start - Date.now() < 3_600_000 && first.start > Date.now();
  return (
    <Tile
      id="calendar"
      label="Calendar"
      pill={first ? (soon ? `In ${Math.max(1, Math.round((first.start - Date.now()) / 60_000))} min` : whenText(first).split(' ')[0]) : 'Free'}
      tone={soon ? 'warn' : 'plain'}
      tint={['#7a5bb4', '#d0506b']}
      className={wide ? 'grow' : undefined}
      onClick={() => onOpen('widget', 'calendar')}
      ariaLabel={first ? `Next: ${first.title}, ${whenText(first)}` : 'Calendar: nothing coming up'}
    >
      {!first ? (
        <span className="wf-main">
          <span className="wf-disc">
            <Icon name="calendar" size={30} width={1.8} />
          </span>
          <span className="wf-col">
            <b className="wf-title">Nothing coming up</b>
            <Sub>The next 2 weeks are free</Sub>
          </span>
        </span>
      ) : wide ? (
        <span className="cal-list">
          {next.slice(0, 3).map((e) => (
            <span key={`${e.account}/${e.id}/${e.start}`} className="cal-row">
              <span className="cal-when">{whenText(e)}</span>
              <b>{e.title}</b>
              {e.where && <Sub>{e.where}</Sub>}
            </span>
          ))}
        </span>
      ) : (
        <span className="wf-col cal-one">
          <b className="wrap">{first.title}</b>
          <Sub>{[whenText(first), first.where].filter(Boolean).join(' · ')}</Sub>
          {next[1] && <Sub>Then {next[1].title}, {whenText(next[1])}</Sub>}
        </span>
      )}
    </Tile>
  );
}

/* ---------- Energy ---------- */

const kw = (w?: number) => (w == null ? '—' : Math.abs(w) >= 1000 ? `${(Math.abs(w) / 1000).toFixed(1)} kW` : `${Math.round(Math.abs(w))} W`);

export function EnergyCard({ onOpen }: ShelfProps) {
  const { d, state, message } = useDeviceWidget('energy');
  if (state === 'none') return <SetupCard id="energy" onOpen={onOpen} />;
  if (state === 'waiting') return <Waiting id="energy" label="Energy" icon="bolt" message={message} onOpen={onOpen} />;
  const s: EnergySite = d.energy[0];
  const exporting = (s.gridW ?? 0) < 0;
  return (
    <Tile
      id="energy"
      label="Energy"
      pill={s.gridW == null ? undefined : exporting ? `Selling ${kw(s.gridW)}` : `Using ${kw(s.gridW)}`}
      tone={exporting ? 'good' : 'plain'}
      tint={['#f5b942', '#3cb371']}
      onClick={() => onOpen('widget', 'energy')}
      ariaLabel={`Solar ${kw(s.solarW)}, home ${kw(s.homeW)}${s.batteryPct != null ? `, battery ${s.batteryPct}%` : ''}`}
    >
      <span className="energy-row">
        {[
          ['Solar', kw(s.solarW)],
          ['Home', kw(s.homeW)],
          s.batteryPct != null ? ['Battery', `${s.batteryPct}%`] : ['Grid', kw(s.gridW)]
        ].map(([l, v]) => (
          <span key={l} className="wf-col">
            <b className="energy-num">{v}</b>
            <Sub>{l}</Sub>
          </span>
        ))}
      </span>
    </Tile>
  );
}

/* ---------- Router ---------- */

function uptime(sec: number) {
  const days = Math.floor(sec / 86_400);
  return days >= 1 ? `${days} day${days === 1 ? '' : 's'}` : `${Math.max(1, Math.round(sec / 3600))} h`;
}

export function RouterTile({ onOpen }: ShelfProps) {
  const { d, state, message } = useDeviceWidget('network');
  if (state === 'waiting') return <Waiting id="router" label="Your router" icon="wifi" message={message} onOpen={onOpen} className="grow" />;
  if (state === 'none')
    return (
      <Tile id="router" label="Your router" pill="Not set up" tint={GREY} className="grow" onClick={() => onOpen('widget', 'network')}>
        <span className="wf-setup">
          <span className="wf-disc">
            <Icon name="wifi" size={30} width={1.8} />
          </span>
          <span className="wf-setup-text">
            <b>Connect your router from your phone</b>
            <Sub>See how many devices are on and if any access point is down.</Sub>
          </span>
        </span>
      </Tile>
    );
  const r: Router = d.network[0];
  const down = (r.devices ?? []).filter((x) => !x.online);
  return (
    <Tile
      id="router"
      label={r.name || 'Your router'}
      pill={r.online === false ? 'Offline' : down.length ? `${down.length} down` : 'All good'}
      tone={r.online === false || down.length ? 'bad' : 'good'}
      tint={['#2f6bff', '#00a99d']}
      className="grow"
      onClick={() => onOpen('widget', 'network')}
    >
      <span className="wf-main">
        <span className="wf-num">{r.clients ?? '—'}</span>
        <span className="wf-col wf-right">
          <b>devices online</b>
          <Sub>
            {[r.latencyMs != null && `${r.latencyMs} ms`, r.uptimeSec != null && `up ${uptime(r.uptimeSec)}`, down.length && `${down.map((x) => x.name).join(', ')} down`].filter(Boolean).join(' · ')}
          </Sub>
        </span>
      </span>
    </Tile>
  );
}

/* ---------- nothing connected (single-topic layouts) ---------- */

function NotSetUp({ icon, title, what, id, onOpen }: { icon: IconName; title: string; what: string; id: string; onOpen: ShelfProps['onOpen'] }) {
  return (
    <div className="shelf-row">
      <Tile id={id} label={title} pill="Not set up" tint={GREY} className="wide" onClick={() => onOpen('widget', id)}>
        <span className="wf-main" style={{ gap: 24 }}>
          <span className="wf-disc big">
            <Icon name={icon} size={40} width={1.6} />
          </span>
          <span className="wf-col wf-right">
            <b className="wf-title">{title} aren't set up yet</b>
            <Sub>Connect {what} from your phone, then they show up here.</Sub>
          </span>
          <Icon name="chevronRight" size={30} />
        </span>
      </Tile>
    </div>
  );
}
