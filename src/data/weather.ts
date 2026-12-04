import { useEffect, useState } from 'react';

// Real weather from Open-Meteo (free, no account or key): https://open-meteo.com
// Only the chosen place's coordinates are sent.

export type TempUnit = 'f' | 'c';

export interface Place {
  name: string;
  detail: string; // region, country
  lat: number;
  lon: number;
}

export type WeatherKind = 'clear' | 'partly' | 'cloudy' | 'fog' | 'drizzle' | 'rain' | 'snow' | 'storm';

export interface DayForecast {
  day: string; // "Sat"
  kind: WeatherKind;
  hi: number;
  lo: number;
}

export interface Weather {
  temp: number;
  feels: number;
  kind: WeatherKind;
  isDay: boolean;
  label: string; // "Clear", "Light rain"...
  days: DayForecast[]; // today first
  fetchedAt: number;
}

/** WMO weather codes (what Open-Meteo returns) → a kind and a short label. */
function describe(code: number): [WeatherKind, string] {
  if (code === 0) return ['clear', 'Clear'];
  if (code === 1) return ['clear', 'Mostly clear'];
  if (code === 2) return ['partly', 'Partly cloudy'];
  if (code === 3) return ['cloudy', 'Cloudy'];
  if (code === 45 || code === 48) return ['fog', 'Fog'];
  if (code >= 51 && code <= 57) return ['drizzle', 'Drizzle'];
  if (code === 61 || code === 80) return ['rain', 'Light rain'];
  if (code === 65 || code === 82) return ['rain', 'Heavy rain'];
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return ['rain', 'Rain'];
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return ['snow', 'Snow'];
  if (code >= 95) return ['storm', 'Thunderstorm'];
  return ['cloudy', 'Cloudy'];
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

async function fetchWeather(place: Place, unit: TempUnit): Promise<Weather> {
  const q = new URLSearchParams({
    latitude: String(place.lat),
    longitude: String(place.lon),
    current: 'temperature_2m,apparent_temperature,weather_code,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min',
    timezone: 'auto',
    forecast_days: '6',
    temperature_unit: unit === 'f' ? 'fahrenheit' : 'celsius'
  });
  const res = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`);
  if (!res.ok) throw new Error(`weather ${res.status}`);
  const j = await res.json();
  const [kind, label] = describe(j.current.weather_code);
  return {
    temp: Math.round(j.current.temperature_2m),
    feels: Math.round(j.current.apparent_temperature),
    kind,
    isDay: j.current.is_day === 1,
    label,
    days: (j.daily.time as string[]).map((date, i) => ({
      day: DAY_NAMES[new Date(`${date}T12:00:00`).getDay()],
      kind: describe(j.daily.weather_code[i])[0],
      hi: Math.round(j.daily.temperature_2m_max[i]),
      lo: Math.round(j.daily.temperature_2m_min[i])
    })),
    fetchedAt: Date.now()
  };
}

/** Places matching a typed name (for Settings › Weather location). */
export async function searchPlaces(name: string): Promise<Place[]> {
  const q = new URLSearchParams({ name, count: '6', language: 'en', format: 'json' });
  const res = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${q}`);
  if (!res.ok) throw new Error(`places ${res.status}`);
  const j = await res.json();
  return ((j.results ?? []) as { name: string; admin1?: string; country?: string; latitude: number; longitude: number }[]).map((r) => ({
    name: r.name,
    detail: [r.admin1, r.country].filter(Boolean).join(', '),
    lat: r.latitude,
    lon: r.longitude
  }));
}

/** Fahrenheit where people use it (US and a few others), Celsius everywhere else. */
export function defaultUnit(): TempUnit {
  const lang = typeof navigator !== 'undefined' ? navigator.language : 'en-US';
  return /-(US|LR|MM|BS|BZ|KY|PW|FM|MH)$/i.test(lang) ? 'f' : 'c';
}

const CACHE_KEY = 'tvhome.weather.v1';
const REFRESH_MS = 30 * 60 * 1000;

function cacheId(place: Place, unit: TempUnit) {
  return `${place.lat.toFixed(3)},${place.lon.toFixed(3)},${unit}`;
}

function readCache(id: string): Weather | null {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null') as { id: string; w: Weather } | null;
    return c && c.id === id ? c.w : null;
  } catch {
    return null;
  }
}

/**
 * The weather for the chosen place, refreshed every 30 minutes. The last result is
 * kept so it shows straight away at start (and stays if the internet drops).
 * Null when no place is set yet.
 */
export function useWeather(place: Place | undefined, unit: TempUnit): Weather | null {
  const id = place ? cacheId(place, unit) : '';
  const [weather, setWeather] = useState<Weather | null>(() => (id ? readCache(id) : null));

  useEffect(() => {
    if (!place) {
      setWeather(null);
      return;
    }
    let alive = true;
    const cached = readCache(id);
    setWeather(cached);
    const load = () =>
      fetchWeather(place, unit)
        .then((w) => {
          if (!alive) return;
          setWeather(w);
          try {
            localStorage.setItem(CACHE_KEY, JSON.stringify({ id, w }));
          } catch {
            // storage full: fine
          }
        })
        .catch(() => undefined); // keep what we have; try again next round
    const fresh = cached && Date.now() - cached.fetchedAt < REFRESH_MS;
    const first = window.setTimeout(load, fresh ? REFRESH_MS - (Date.now() - cached!.fetchedAt) : 0);
    const timer = window.setInterval(load, REFRESH_MS);
    return () => {
      alive = false;
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  return weather;
}
