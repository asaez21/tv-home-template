import { useEffect, useState } from 'react';
import { House } from '../components/House';
import { PhotoBackdrop } from '../components/PhotoBackdrop';
import { WeatherIcon } from '../components/WeatherIcon';
import { resolveApps } from '../data/apps';
import { sampleCards, sceneBackground, tvCards, type RecCard } from '../data/recommendations';
import { useWeather } from '../data/weather';
import { useBackdrop } from '../hooks/useBackdrop';
import { formatDay, useNow } from '../hooks/useNow';
import { isNativeTv, useInstalledApps, useTvRecommendations } from '../native/tvApps';
import type { Prefs } from '../state/prefs';
import './screensaver.css';

// The time moves to a new spot every few minutes so nothing stays lit in one place.
// Centres of where the time sits, as % of the screen.
const SPOTS = [
  { left: '26%', top: '24%' },
  { left: '72%', top: '74%' },
  { left: '72%', top: '24%' },
  { left: '28%', top: '74%' },
  { left: '50%', top: '50%' }
];
const MOVE_EVERY = 3 * 60 * 1000;
const PHOTO_EVERY = 9000;

function useTick(ms: number): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setN((x) => x + 1), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return n;
}

function TimeBlock({ prefs, big }: { prefs: Prefs; big?: boolean }) {
  const now = useNow(10_000);
  const wx = useWeather(prefs.weather.place, prefs.weather.unit);
  const h = now.getHours();
  const m = String(now.getMinutes()).padStart(2, '0');
  const time = prefs.clock.hour24 ? `${String(h).padStart(2, '0')}:${m}` : `${h % 12 || 12}:${m}`;
  const { weekday, date } = formatDay(now);
  return (
    <div className={big ? 'saver-time big' : 'saver-time'}>
      <span className="saver-clock">{time}</span>
      <span className="saver-date">
        {weekday}, {date}
        {wx && (
          <span className="saver-wx">
            <WeatherIcon kind={wx.kind} night={!wx.isDay} size={big ? 34 : 28} />
            {wx.temp}°
          </span>
        )}
      </span>
    </div>
  );
}

/** Titles from the apps on this TV, for the photo slideshow until photos come from the phone. */
function usePosters(prefs: Prefs): RecCard[] {
  const installed = useInstalledApps();
  const recs = useTvRecommendations();
  const apps = isNativeTv && !installed ? [] : resolveApps(prefs.appOrder, installed);
  const real = recs ? tvCards(recs, apps, installed, 40).filter((c) => c.image) : [];
  return real.length ? real : isNativeTv ? [] : sampleCards(apps);
}

function Slideshow({ prefs, still }: { prefs: Prefs; still?: boolean }) {
  const posters = usePosters(prefs);
  const n = useTick(still ? 3_600_000 : PHOTO_EVERY);
  if (!posters.length) return <House view="overhead" />;
  const i = n % posters.length;
  return (
    <>
      {posters.map((p, k) => (
        <div
          key={p.id}
          className={k === i ? 'saver-photo on' : 'saver-photo'}
          style={{ backgroundImage: p.image ? `url(${p.image})` : sceneBackground(p.art) }}
          aria-hidden={k !== i}
        />
      ))}
      <div className="saver-caption">
        <b>{posters[i].title}</b>
        <span>on {posters[i].app.name}</span>
      </div>
    </>
  );
}

/**
 * Shown after the TV has been idle for a while (Settings › Display › Screensaver). Any key closes it.
 * `still`: a small, unmoving copy for the choices in Settings (no slideshow, the time in the middle).
 */
export function Screensaver({ prefs, still = false }: { prefs: Prefs; still?: boolean }) {
  const { style, showTime } = prefs.saver;
  const moved = SPOTS[useTick(still ? 3_600_000 : MOVE_EVERY) % SPOTS.length];
  const spot = still ? SPOTS[4] : moved;
  const wx = useWeather(prefs.weather.place, prefs.weather.unit);
  const { reel } = useBackdrop(prefs.house);
  return (
    <div className={`saver saver-is-${style}${still ? ' still' : ''}`} role={still ? undefined : 'dialog'} aria-label={still ? undefined : 'Screensaver'} aria-hidden={still || undefined}>
      {/* 'house': always the picture of the house (photos have their own style) */}
      {style === 'house' && (
        <div className="saver-house">
          <House view={prefs.house.view} fade={false} kind={wx?.kind} sky={prefs.house.sky} fx={!still} />
        </div>
      )}
      {style === 'photos' &&
        (reel.length ? (
          <div className="saver-house saver-pics saver-reel">
            <PhotoBackdrop photos={reel} seconds={prefs.house.reelSeconds} still={still} />
          </div>
        ) : (
          <Slideshow prefs={prefs} still={still} />
        ))}
      {style === 'clock' ? (
        <div className="saver-spot" style={spot}>
          <TimeBlock prefs={prefs} big />
        </div>
      ) : (
        showTime && (
          <div className="saver-spot" style={spot}>
            <TimeBlock prefs={prefs} />
          </div>
        )
      )}
    </div>
  );
}
