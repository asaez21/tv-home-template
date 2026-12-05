import { useEffect, useState } from 'react';
import { TvApps, isNativeTv } from './tvApps';

// The devices behind the widgets (cameras, lights, locks, the car…), from every account connected
// from a phone. The TV side reads each brand (android/.../Provider*.java) and hands back the same
// shapes whatever the brand, so the widgets don't care where a camera or lock came from.

interface FromAccount {
  id: string;
  account: string; // which connected account (for actions)
  brand: string; // the brand's name, e.g. "Ring"
  name: string;
}

export interface Camera extends FromAccount {
  detail?: string; // "Doorbell · motion 2 min ago"
  online?: boolean;
  snapshot?: boolean; // a still picture can be asked for
  live?: boolean;
  battery?: number;
  motionAt?: number;
}

export type ControlType = 'light' | 'lock' | 'garage' | 'alarm' | 'blinds' | 'switch';
export type ControlAction = 'on' | 'off' | 'lock' | 'close' | 'arm';

export interface Control extends FromAccount {
  type: ControlType;
  state: 'on' | 'off' | 'locked' | 'unlocked' | 'open' | 'closed' | 'armed' | 'disarmed' | 'unknown';
  label?: string; // "On · 70%", "Armed (stay)"
  battery?: number;
  actions?: ControlAction[]; // only the safe ones: the TV never unlocks, opens or disarms
}

export interface Thermostat extends FromAccount {
  indoor?: number;
  target?: number;
  unit?: 'F' | 'C';
  mode?: 'heat' | 'cool' | 'auto' | 'off';
  label?: string; // "Heating to 70°"
  canSet?: boolean;
  humidity?: number;
}

export interface Car extends FromAccount {
  battery?: number;
  range?: number;
  rangeUnit?: 'mi' | 'km';
  charging?: boolean;
  chargeLabel?: string;
  locked?: boolean;
  climateOn?: boolean;
  sentry?: boolean;
  trunkOpen?: boolean;
  doorsOpen?: boolean;
  where?: 'home' | 'away' | 'driving';
  whereLabel?: string;
  insideTemp?: number;
  tires?: 'ok' | 'low';
  asleep?: boolean;
  updatedAt?: number;
}

export interface CalEvent extends Omit<FromAccount, 'name'> {
  title: string;
  start: number;
  end?: number;
  allDay?: boolean;
  calendar?: string;
  where?: string;
}

export interface EnergySite extends FromAccount {
  solarW?: number;
  homeW?: number;
  gridW?: number; // + from the grid, − to the grid
  batteryPct?: number;
  batteryW?: number;
}

export interface Router extends FromAccount {
  online?: boolean;
  clients?: number;
  latencyMs?: number;
  lossPct?: number;
  uptimeSec?: number;
  downMbps?: number;
  upMbps?: number;
  devices?: { name: string; online: boolean }[];
}

export interface Devices {
  cameras: Camera[];
  controls: Control[];
  thermostats: Thermostat[];
  cars: Car[];
  events: CalEvent[];
  energy: EnergySite[];
  network: Router[];
  errors: { account: string; brandName: string; message: string }[];
  readAt?: number; // when the TV last read them (0 until the first reading)
}

const NONE: Devices = { cameras: [], controls: [], thermostats: [], cars: [], events: [], energy: [], network: [], errors: [] };

const CHANGED = 'tvhome-devices';
const EVERY_MS = 60_000;

// One reading shared by every widget on screen.
let current: Devices = NONE;
let loading: Promise<void> | null = null;
let readAt = 0;

function refresh(fresh = false): Promise<void> {
  if (!isNativeTv) {
    current = demoOn() ? DEMO : NONE;
    window.dispatchEvent(new Event(CHANGED));
    return Promise.resolve();
  }
  loading ??= TvApps.devices({ fresh })
    .then((d) => {
      readAt = Date.now();
      current = { ...NONE, ...d, readAt };
      window.dispatchEvent(new Event(CHANGED));
    })
    .catch(() => undefined)
    .finally(() => {
      loading = null;
    });
  return loading;
}

/** Everything the connected accounts have; read again every minute while something shows it. */
export function useDevices(): Devices {
  const [d, setD] = useState<Devices>(current);
  useEffect(() => {
    const on = () => setD(current);
    window.addEventListener(CHANGED, on);
    if (Date.now() - readAt > EVERY_MS / 2) refresh();
    else on();
    const id = window.setInterval(() => refresh(), EVERY_MS);
    // an account was added or removed (from the phone or Settings): read again now
    const again = () => refresh(true);
    window.addEventListener('tvhome-connections', again);
    window.addEventListener('tvhome-resume', again);
    const sub = isNativeTv ? TvApps.addListener('connectionsChanged', again) : null;
    return () => {
      window.removeEventListener(CHANGED, on);
      window.removeEventListener('tvhome-connections', again);
      window.removeEventListener('tvhome-resume', again);
      window.clearInterval(id);
      sub?.then((h) => h.remove()).catch(() => undefined);
    };
  }, []);
  return d;
}

/** Does one safe thing ("lock", "close", "on", "setTemp"…), then reads that account again. Throws with a message to show. */
export async function deviceAction(item: { account: string; id: string }, action: ControlAction | 'setTemp', value?: number): Promise<void> {
  if (!isNativeTv) {
    if (demoOn()) demoAct(item.id, action, value);
    return;
  }
  await TvApps.deviceAction({ account: item.account, id: item.id, action, value });
  await refresh(true);
}

/** A still picture from a camera as a data URL, refreshed every `everyMs` (and when `again` changes); null until the first one. */
export function useSnapshot(cam: Camera | undefined, everyMs = 60_000, again = 0): string | null {
  const [src, setSrc] = useState<string | null>(null);
  const key = cam ? `${cam.account}/${cam.id}` : '';
  useEffect(() => {
    if (!cam?.snapshot || !isNativeTv) return;
    let alive = true;
    const load = () =>
      TvApps.deviceAction({ account: cam.account, id: cam.id, action: 'snapshot' })
        .then((r) => alive && r.jpeg && setSrc(`data:image/jpeg;base64,${r.jpeg}`))
        .catch(() => undefined);
    load();
    const id = window.setInterval(load, everyMs);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [key, everyMs, again]);
  return src;
}

/** "in 2 min", "8:42 pm" — for event times and when something last happened. */
export function clockTime(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).toLowerCase();
}

export function ago(ms: number): string {
  const min = Math.round((Date.now() - ms) / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}

/* ---------- sample devices for the browser preview: add ?demo to the address ---------- */

const demoOn = () => typeof location !== 'undefined' && new URLSearchParams(location.search).has('demo');

const now = Date.now();
const day = (h: number, m = 0, plusDays = 0) => {
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d.getTime() + plusDays * 86_400_000;
};
const DEMO: Devices = {
  cameras: [
    { id: 'c1', account: 'demo', brand: 'Ring', name: 'Front door', detail: 'Doorbell · no activity', online: true, snapshot: true },
    { id: 'c2', account: 'demo', brand: 'Ring', name: 'Driveway', detail: 'Motion · 2 min ago', online: true, snapshot: true, motionAt: now - 120_000 },
    { id: 'c3', account: 'demo', brand: 'Reolink', name: 'Backyard', detail: 'Pool area · clear', online: true, snapshot: true },
    { id: 'c4', account: 'demo', brand: 'Ring', name: 'Garage', detail: 'Offline since 6:10 pm', online: false }
  ],
  controls: [
    { id: 'l1', account: 'demo', brand: 'Philips Hue', name: 'Living room', type: 'light', state: 'on', label: 'On · 70%', actions: ['off'] },
    { id: 'l2', account: 'demo', brand: 'Philips Hue', name: 'Porch light', type: 'light', state: 'off', label: 'Off', actions: ['on'] },
    { id: 'k1', account: 'demo', brand: 'Kwikset', name: 'Front door', type: 'lock', state: 'locked', label: 'Locked', battery: 82, actions: [] },
    { id: 'g1', account: 'demo', brand: 'Aladdin Connect', name: 'Garage', type: 'garage', state: 'closed', label: 'Closed', actions: [] },
    { id: 'a1', account: 'demo', brand: 'Alarm.com', name: 'Alarm', type: 'alarm', state: 'disarmed', label: 'Off', actions: [] }
  ],
  thermostats: [{ id: 't1', account: 'demo', brand: 'Honeywell Home', name: 'Thermostat', indoor: 68, target: 70, unit: 'F', mode: 'heat', label: 'Heating to 70°', canSet: true, humidity: 41 }],
  cars: [
    {
      id: 'v1', account: 'demo', brand: 'Tesla', name: 'Model Y', battery: 64, range: 212, rangeUnit: 'mi', charging: true,
      chargeLabel: 'Charging · 11 kW · full by 10:05 pm', locked: true, climateOn: false, sentry: true, trunkOpen: false,
      where: 'home', whereLabel: 'At home', insideTemp: 64, tires: 'ok', updatedAt: now - 300_000
    }
  ],
  events: [
    { id: 'e1', account: 'demo', brand: 'Calendar link', title: 'Soccer practice', start: day(17, 30, 1), end: day(19, 0, 1), calendar: 'Family' },
    { id: 'e2', account: 'demo', brand: 'Calendar link', title: 'Dentist', start: day(9, 15, 2), end: day(10, 0, 2), calendar: 'Family', where: 'Main St' },
    { id: 'e3', account: 'demo', brand: 'Calendar link', title: "Mom's birthday", start: day(0, 0, 3), allDay: true, calendar: 'Family' }
  ],
  energy: [{ id: 's1', account: 'demo', brand: 'Tesla', name: 'Home', solarW: 3200, homeW: 1400, gridW: -1800, batteryPct: 88, batteryW: 0 }],
  network: [
    {
      id: 'n1', account: 'demo', brand: 'UniFi', name: 'Home network', online: true, clients: 34, latencyMs: 12, lossPct: 0, uptimeSec: 1_209_600,
      devices: [{ name: 'Gateway', online: true }, { name: 'Upstairs AP', online: true }, { name: 'Garage AP', online: false }]
    }
  ],
  errors: []
};

function demoAct(id: string, action: string, value?: number) {
  const c = DEMO.controls.find((x) => x.id === id);
  if (c && (action === 'on' || action === 'off')) Object.assign(c, { state: action, label: action === 'on' ? 'On' : 'Off', actions: [action === 'on' ? 'off' : 'on'] });
  const t = DEMO.thermostats.find((x) => x.id === id);
  if (t && action === 'setTemp' && value) Object.assign(t, { target: value, label: `Heating to ${value}°` });
  current = { ...DEMO };
  window.dispatchEvent(new Event(CHANGED));
}
