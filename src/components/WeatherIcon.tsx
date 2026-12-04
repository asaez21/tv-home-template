import type { WeatherKind } from '../data/weather';

// Line icons for the weather, drawn like the rest of the icon set (24×24, round strokes).
const PATHS: Record<WeatherKind | 'night', string> = {
  clear: 'M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  night: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z',
  partly: 'M9 3v1.5M3.5 9H5M5 5l1 1M13 5l-1 1M12.2 9.6A3.5 3.5 0 0 0 6 9.5M8 20h9a3.5 3.5 0 0 0 .4-7 5 5 0 0 0-9.6.6A3.3 3.3 0 0 0 8 20z',
  cloudy: 'M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 9.5 4.3 4.3 0 0 0 7 18z',
  fog: 'M7 13h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 4.5 4.3 4.3 0 0 0 7 13zM4 17h16M6 21h12',
  drizzle: 'M7 14h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 5.5 4.3 4.3 0 0 0 7 14zM9 18v1M13 18v1M17 18v1',
  rain: 'M7 14h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 5.5 4.3 4.3 0 0 0 7 14zM8 17l-1 3M12 17l-1 3M16 17l-1 3',
  snow: 'M7 14h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 5.5 4.3 4.3 0 0 0 7 14zM8 18h.01M12 18h.01M16 18h.01M10 21h.01M14 21h.01',
  storm: 'M7 14h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 5.5 4.3 4.3 0 0 0 7 14zM12 15l-2 4h4l-2 4'
};

export function WeatherIcon({ kind, night = false, size = 24, width = 1.8 }: { kind: WeatherKind; night?: boolean; size?: number; width?: number }) {
  const d = PATHS[kind === 'clear' && night ? 'night' : kind];
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
