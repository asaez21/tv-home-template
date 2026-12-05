import { useState } from 'react';
import { focusEl } from '../../nav/remote';
import { WeatherIcon } from '../../components/WeatherIcon';
import { showKeyboard } from '../../native/tvApps';
import { searchPlaces, useWeather, type Place, type TempUnit } from '../../data/weather';
import type { PageProps } from './types';
import { WidgetHeader } from './WidgetsHub';
import { Button, Panel, Pills, Section } from './ui';

const UNITS: { value: TempUnit; label: string }[] = [
  { value: 'f', label: '°F Fahrenheit' },
  { value: 'c', label: '°C Celsius' }
];

/** Settings › Home screen › Weather location: type a town, pick it, choose °F/°C. */
export function WeatherPage({ prefs, update }: PageProps) {
  const w = prefs.weather;
  const set = (patch: Partial<typeof w>) => update((p) => ({ ...p, weather: { ...p.weather, ...patch } }));
  const now = useWeather(w.place, w.unit);

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Place[] | null>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'error'>('idle');

  const search = () => {
    const q = query.trim();
    if (q.length < 2) return;
    setState('busy');
    searchPlaces(q)
      .then((r) => {
        setResults(r);
        setState('idle');
        // jump to the first result so OK picks it
        requestAnimationFrame(() => {
          const first = document.querySelector<HTMLElement>('.d-results [data-nav]');
          if (first) focusEl(first);
        });
      })
      .catch(() => setState('error'));
  };

  const pick = (place: Place) => {
    set({ place });
    setResults(null);
    setQuery('');
    // the list closes: put focus back on the search box
    window.setTimeout(() => {
      const box = document.querySelector<HTMLElement>('.d-input');
      if (box) focusEl(box);
    }, 50);
  };

  return (
    <div className="detail">
      <WidgetHeader id="weather" title="Weather" desc="The town the weather on your home screen is for. Air quality and the clock use it too." prefs={prefs} update={update} />
      <div style={{ display: 'flex', gap: 40, alignItems: 'flex-start' }}>
        <div
          style={{
            flex: 1,
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: 22
          }}
        >
          <Section label="Find your town">
            <div className="d-search">
              <input
                className="d-input"
                type="text"
                data-nav
                data-autofocus={w.place ? undefined : ''}
                placeholder="Town or city"
                value={query}
                enterKeyHint="search"
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  // OK on an empty box opens the TV keyboard; the keyboard's own Search/Enter then searches
                  if (query.trim()) search();
                  else showKeyboard();
                }}
              />
              <Button kind="solid" onClick={search}>
                {state === 'busy' ? 'Searching…' : 'Search'}
              </Button>
            </div>
            {state === 'error' && <p className="d-note">Couldn't search right now. Check the TV's internet connection.</p>}
            {results && results.length === 0 && <p className="d-note">No towns found for "{query}".</p>}
          </Section>
          {results && results.length > 0 && (
            <div className="d-results">
              <Panel>
                {results.map((r) => (
                  <button key={`${r.lat},${r.lon}`} className="d-row" type="button" data-nav onClick={() => pick(r)}>
                    <span className="d-text">
                      <span className="d-name">{r.name}</span>
                      <span className="d-hint">{r.detail}</span>
                    </span>
                  </button>
                ))}
              </Panel>
            </div>
          )}
          <Section label="Show temperatures in">
            <Pills label="Temperature unit" options={UNITS} value={w.unit} onChange={(v) => set({ unit: v })} />
          </Section>
        </div>
        <div className="d-weather-now" aria-live="polite">
          {w.place ? (
            <>
              <span className="d-hint">Now in</span>
              <b className="d-name">{w.place.name}</b>
              <span className="d-hint">{w.place.detail}</span>
              {now ? (
                <span className="d-weather-temp">
                  <WeatherIcon kind={now.kind} night={!now.isDay} size={48} />
                  {now.temp}° <span className="d-hint">{now.label}</span>
                </span>
              ) : (
                <span className="d-hint">Loading the weather…</span>
              )}
            </>
          ) : (
            <span className="d-hint">No town set yet. Weather is hidden on the home screen until you pick one.</span>
          )}
        </div>
      </div>
    </div>
  );
}
