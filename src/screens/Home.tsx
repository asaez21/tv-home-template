import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { House, moodFor } from '../components/House';
import { PhotoBackdrop } from '../components/PhotoBackdrop';
import { WeatherFx } from '../components/WeatherFx';
import { WeatherIcon } from '../components/WeatherIcon';
import { Icon } from '../components/Icon';
import { WidgetShelf } from '../components/WidgetShelf';
import { moveApp, resolveApps, type ResolvedApp } from '../data/apps';
import { AppMenu } from './AppMenu';
import { sampleCards, sceneBackground, tvCards, type RecCard } from '../data/recommendations';
import { useWeather } from '../data/weather';
import { useBackdrop } from '../hooks/useBackdrop';
import { formatClock, formatDay, greeting, useNow } from '../hooks/useNow';
import { focusEl, focusFirst } from '../nav/remote';
import { isNativeTv, launchApp, openRecommendation, useHomeHelperOff, useInstalledApps, useTvInputs, useTvRecommendations } from '../native/tvApps';
import type { Prefs, Update } from '../state/prefs';
import { useUpdate } from '../native/update';
import type { PageId } from './settings/types';
import './home.css';

// `?live` in the URL draws the live 3D house (used to re-render its pictures).
const LIVE_HOUSE = new URLSearchParams(location.search).has('live');

/** The text stand-in for a logo, sized for the small app tiles. */
const small = (style: CSSProperties): CSSProperties => ({ ...style, fontSize: Math.round(Number(style.fontSize ?? 24) * 0.62) });

interface Props {
  prefs: Prefs;
  update: Update;
  onOpenQuick: () => void;
  onOpenSearch: () => void;
  onOpenInputs: () => void;
  onOpenApp: (id: string) => void;
  onEditWidgets: () => void;
  onOpenPage: (page: PageId, arg?: string) => void;
}

function clockParts(now: Date, hour24: boolean) {
  if (hour24) return { time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`, ampm: '' };
  return formatClock(now);
}

export function Home({ prefs, update, onOpenQuick, onOpenSearch, onOpenInputs, onOpenApp, onEditWidgets, onOpenPage }: Props) {
  const now = useNow();
  const { style, hour24, weather } = prefs.clock;
  const { time, ampm } = clockParts(now, hour24);
  const { weekday, date } = formatDay(now);
  const showGreeting = !!prefs.toggles.showGreeting;
  const helperOff = useHomeHelperOff(prefs.toggles.homeButton !== false);
  // Photo reel / Wallpaper (Settings › Appearance), when there are photos for it; else the house
  const { photos, wallpaper, onPhoto } = useBackdrop(prefs.house);
  const upd = useUpdate();
  const hasUpdate = upd.step === 'available' || upd.step === 'permission';
  const installed = useInstalledApps();
  // On the TV, wait for the real apps instead of flashing the stand-in tiles first.
  const tvInputs = useTvInputs();
  // HDMI tiles only where the TV has HDMI inputs (a Fire TV Stick has none of its own)
  const noHdmi = !!tvInputs && !tvInputs.some((i) => i.passthrough);
  const apps = (isNativeTv && !installed ? [] : resolveApps(prefs.appOrder, installed, prefs.hiddenApps)).filter((a) => !(noHdmi && a.id.startsWith('hdmi')));
  // Movies and shows the streaming apps on this TV recommend (sample titles in the browser).
  const tvRecs = useTvRecommendations();
  const realCards = tvRecs ? tvCards(tvRecs, apps, installed) : [];
  const recs = realCards.length > 0 ? realCards : sampleCards(apps);

  const open = (app: ResolvedApp) => {
    if (app.id === 'live' || app.id.startsWith('hdmi')) return onOpenInputs();
    if (app.pkg) launchApp(app.pkg).catch(() => undefined);
    onOpenApp(app.id);
  };

  // Hold OK on an app (or press the remote's menu button) for: Move, Hide, App info.
  const [menuFor, setMenuFor] = useState<ResolvedApp | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const holdTimer = useRef(0);
  const okHeld = useRef(false); // OK is down: ignore its repeats (and don't let them press menu items)

  const focusApp = (id: string) =>
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`.apps [data-app-id="${CSS.escape(id)}"]`);
      if (el) focusEl(el);
    });

  const closeMenu = (app: ResolvedApp | null) => {
    setMenuFor(null);
    if (app) focusApp(app.id);
  };

  const shiftApp = (id: string, dir: -1 | 1) => {
    update((p) => ({ ...p, appOrder: moveApp(p.appOrder, apps.map((a) => a.id), id, dir) }));
    focusApp(id);
  };

  const hideApp = (app: ResolvedApp) => {
    update((p) => ({ ...p, hiddenApps: [...p.hiddenApps.filter((x) => x !== app.id), app.id] }));
    setMenuFor(null);
    // focus the app that takes its place
    const i = apps.findIndex((a) => a.id === app.id);
    const next = apps[i + 1] ?? apps[i - 1];
    if (next) focusApp(next.id);
  };

  // Back closes the menu / finishes moving; OK repeats from holding the button are swallowed.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && okHeld.current) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      if (e.key !== 'Escape' && e.key !== 'Backspace' && e.key !== 'GoBack') return;
      if (moving) {
        e.preventDefault();
        e.stopImmediatePropagation();
        focusApp(moving);
        setMoving(null);
      } else if (menuFor) {
        e.preventDefault();
        e.stopImmediatePropagation();
        closeMenu(menuFor);
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.key === 'Enter') okHeld.current = false;
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onUp, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onUp, true);
    };
  });

  const appKeyDown = (app: ResolvedApp) => (e: ReactKeyboardEvent) => {
    if (moving === app.id) {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') shiftApp(app.id, e.key === 'ArrowLeft' ? -1 : 1);
      if (e.key === 'Enter') {
        okHeld.current = true;
        setMoving(null);
      }
      // stay on the app while it's picked up
      if (e.key.startsWith('Arrow') || e.key === 'Enter') e.preventDefault();
      return;
    }
    if (e.key === 'ContextMenu' || e.keyCode === 82 || e.keyCode === 93) {
      e.preventDefault();
      setMenuFor(app);
      return;
    }
    if (e.key !== 'Enter') return;
    // OK opens the app when let go quickly; held down, it opens the menu instead
    e.preventDefault();
    if (okHeld.current) return;
    okHeld.current = true;
    window.clearTimeout(holdTimer.current);
    holdTimer.current = window.setTimeout(() => {
      holdTimer.current = 0;
      setMenuFor(app);
    }, 550);
  };

  const appKeyUp = (app: ResolvedApp) => (e: ReactKeyboardEvent) => {
    if (e.key !== 'Enter') return;
    okHeld.current = false;
    if (holdTimer.current) {
      window.clearTimeout(holdTimer.current);
      holdTimer.current = 0;
      open(app);
    }
  };

  /** Opens the title itself when the app gave us a link to it, otherwise just its app. */
  const openRec = (card: RecCard) => {
    if (card.tvKey) openRecommendation(card.tvKey).catch(() => open(card.app));
    else open(card.app);
  };

  useEffect(() => {
    focusFirst(document);
  }, []);

  // On the TV the real app list arrives a moment later: focus its first card then.
  const loaded = !!installed;
  useEffect(() => {
    if (loaded) focusFirst(document);
  }, [loaded]);

  // When the real titles replace the samples, the focused card goes away: focus the first one again.
  const hasRealRecs = realCards.length > 0;
  useEffect(() => {
    const el = document.activeElement;
    if (hasRealRecs && (!el || el === document.body)) focusFirst(document);
  }, [hasRealRecs]);

  // Real weather for the town picked in Settings (hidden until one is picked).
  const wx = useWeather(prefs.weather.place, prefs.weather.unit);
  const showWeather = weather && !!wx;
  const weatherText = wx ? `${wx.temp}° ${wx.label}` : '';
  const weatherLine = showWeather && (
    <span className="clock-sub">
      <WeatherIcon kind={wx.kind} night={!wx.isDay} size={22} />
      {weatherText}
    </span>
  );

  const fxMood = onPhoto ? 'sunny' : prefs.house.view === 'mine' ? (prefs.house.sky === 'auto' ? moodFor(wx?.kind) : prefs.house.sky) : 'sunny';

  return (
    <div className={onPhoto ? 'home on-photo' : 'home'}>
      {onPhoto ? (
        <PhotoBackdrop photos={photos} wallpaper={wallpaper} seconds={prefs.house.reelSeconds} />
      ) : (
        <House view={prefs.house.view} fade={prefs.house.fade} live={LIVE_HOUSE} kind={wx?.kind} sky={prefs.house.sky} fx={false} />
      )}

      <section className={`clock clock-${style}`} aria-label="Time and welcome">
        {style === 'compact' && (
          <>
            <div className="clock-row">
              <p className="clock-time">
                {time}
                {ampm && <span className="clock-ampm">{ampm}</span>}
              </p>
              <div className="clock-divider" aria-hidden="true" />
              <div className="clock-meta">
                <span className="clock-day">{weekday}</span>
                <span className="clock-sub">{date}</span>
                {weatherLine}
              </div>
            </div>
            {showGreeting && (
              <>
                <h1 className="welcome">Welcome home</h1>
                <p className="welcome-sub">{greeting(now)}. What are we watching?</p>
              </>
            )}
          </>
        )}

        {style === 'greeting' && (
          <>
            <p className="clock-line">
              <b>
                {time}
                {ampm && ` ${ampm}`}
              </b>
              <span>·</span>
              <span>
                {weekday} {date}
              </span>
              {showWeather && (
                <>
                  <span>·</span>
                  <span>{weatherText}</span>
                </>
              )}
            </p>
            <h1 className="greeting-big">{greeting(now)}</h1>
            {showGreeting && <p className="welcome-sub big">Welcome home. What are we watching?</p>}
          </>
        )}

        {style === 'large' && (
          <>
            <p className="clock-date-caps">
              {weekday.toUpperCase()} {date.toUpperCase()}
              {showWeather && ` · ${weatherText.toUpperCase()}`}
            </p>
            <p className="clock-time large">
              {time}
              {ampm && <span className="clock-ampm">{ampm.toLowerCase()}</span>}
            </p>
            {showGreeting && (
              <>
                <h1 className="welcome">Welcome home</h1>
                <p className="welcome-sub">{greeting(now)}. What are we watching?</p>
              </>
            )}
          </>
        )}
      </section>

      {helperOff && (
        <p className="helper-off" role="status">
          The Home button can't open TV Home right now, so it goes to Amazon's screen. Reinstalling TV Home fixes it.
        </p>
      )}

      <div className="top-actions">
        <button className="icon-btn" type="button" data-nav aria-label="Search" onClick={onOpenSearch}>
          <Icon name="search" />
        </button>
        <button className="icon-btn" type="button" data-nav aria-label="Live TV and inputs" onClick={onOpenInputs}>
          <Icon name="inputs" />
        </button>
        <button className="icon-btn" type="button" data-nav aria-label={hasUpdate ? 'Settings, update available' : 'Settings'} onClick={onOpenQuick}>
          <Icon name="settings" />
          {hasUpdate && <span className="icon-dot" aria-hidden="true" />}
        </button>
      </div>

      <section className="recs" aria-label="Recommended for you">
        <h2>Recommended for you</h2>
        <div className="rec-row" data-scroll-x>
          {recs.map((rec, i) => (
            <button
              key={rec.id}
              className="rec"
              type="button"
              data-nav
              data-autofocus={i === 0 ? '' : undefined}
              aria-label={`${rec.title}, ${rec.meta}, on ${rec.app.name}`}
              onClick={() => openRec(rec)}
            >
              <span className="rec-art" style={{ backgroundImage: rec.image ? `url(${rec.image})` : sceneBackground(rec.art) }}>
                <span className="rec-text">
                  <b>{rec.title}</b>
                  <span>{rec.meta}</span>
                </span>
                {rec.progress !== undefined && (
                  <span className="rec-progress">
                    <span style={{ width: `${Math.round(rec.progress * 100)}%` }} />
                  </span>
                )}
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className="apps" aria-label="Apps">
        <div className="app-row" data-scroll-x>
          {apps.map((app) => (
            <button
              key={app.id}
              className={moving === app.id ? 'app moving' : 'app'}
              type="button"
              data-nav
              data-app-id={app.id}
              aria-label={app.name}
              aria-pressed={moving === app.id ? true : undefined}
              onClick={(e) => e.detail > 0 && open(app)}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenuFor(app);
              }}
              onKeyDown={appKeyDown(app)}
              onKeyUp={appKeyUp(app)}
            >
              <span className="app-tile" style={app.banner ? { backgroundImage: `url(${app.banner})` } : app.tile}>
                {!app.banner && app.appIcon && <img className="app-icon" src={app.appIcon} alt="" />}
                {!app.banner && !app.appIcon && app.icon && (
                  <span style={{ color: 'var(--ink)' }}>
                    <Icon name={app.icon} size={28} width={1.8} />
                  </span>
                )}
                {!app.banner && <span style={small(app.wordStyle)}>{app.word}</span>}
              </span>
              <span className="app-label">{moving === app.id ? 'Left / Right to move · OK to drop' : app.name}</span>
            </button>
          ))}
        </div>
      </section>

      {menuFor && (
        <AppMenu
          app={menuFor}
          onMove={() => {
            setMenuFor(null);
            setMoving(menuFor.id);
            focusApp(menuFor.id);
          }}
          onHide={() => hideApp(menuFor)}
          onClose={() => closeMenu(menuFor)}
        />
      )}

      <WidgetShelf ids={prefs.widgets} layout={prefs.shelfLayout} onEdit={onEditWidgets} weather={wx} prefs={prefs} onOpen={onOpenPage} />

      {/* falling rain or snow over the whole screen, apps included ("My house" only) */}
      {fxMood !== 'sunny' && <WeatherFx kind={fxMood} heavy={wx?.kind === 'storm'} full />}
    </div>
  );
}
