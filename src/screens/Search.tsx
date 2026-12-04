import { useEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { resolveApps, type ResolvedApp } from '../data/apps';
import { sampleCards, sceneBackground, tvCards, type RecCard } from '../data/recommendations';
import { focusEl } from '../nav/remote';
import { isNativeTv, launchApp, openRecommendation, openUrl, showKeyboard, useInstalledApps, useTvRecommendations } from '../native/tvApps';
import type { Prefs } from '../state/prefs';
import './home.css';
import './search.css';

interface Props {
  prefs: Prefs;
}

const matches = (text: string, q: string) => text.toLowerCase().includes(q);

/**
 * The search button: finds your apps and the titles your apps recommend, as you type,
 * and can hand the search to YouTube. (Fire TV doesn't let other apps use Amazon's
 * own search, and most apps don't accept searches from outside.)
 */
export function Search({ prefs }: Props) {
  const box = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const installed = useInstalledApps();
  const apps = isNativeTv && !installed ? [] : resolveApps(prefs.appOrder, installed);
  const tvRecs = useTvRecommendations();
  const q = query.trim().toLowerCase();
  const allTitles = tvRecs ? tvCards(tvRecs, apps, installed, q ? 200 : 16) : [];
  // made-up titles only in the browser; on the TV, wait for the real ones
  const titles = allTitles.length || isNativeTv ? allTitles : sampleCards(apps);

  const foundApps = q ? apps.filter((a) => a.pkg !== undefined || !isNativeTv).filter((a) => matches(a.name, q)) : [];
  const foundTitles = q ? titles.filter((t) => matches(t.title, q) || matches(t.app.name, q)).slice(0, 30) : titles;
  const youtube = apps.find((a) => a.id === 'youtube');

  useEffect(() => {
    if (box.current) focusEl(box.current);
  }, []);

  const openApp = (app: ResolvedApp) => {
    if (app.pkg) launchApp(app.pkg).catch(() => undefined);
  };
  const openTitle = (t: RecCard) => {
    if (t.tvKey) openRecommendation(t.tvKey).catch(() => openApp(t.app));
    else openApp(t.app);
  };

  return (
    <div className="search" data-nav-scope>
      <div className="search-bar">
        <Icon name="search" size={34} />
        <input
          ref={box}
          className="search-input"
          type="text"
          data-nav
          placeholder="Search your apps and shows"
          value={query}
          enterKeyHint="search"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            // OK opens the TV keyboard; results update as you type
            if (e.key === 'Enter') showKeyboard();
          }}
        />
      </div>

      {q && foundApps.length > 0 && (
        <section className="search-section">
          <h2>Apps</h2>
          <div className="app-row" data-scroll-x>
            {foundApps.map((app) => (
              <button key={app.id} className="app" type="button" data-nav aria-label={app.name} onClick={() => openApp(app)}>
                <span className="app-tile" style={app.banner ? { backgroundImage: `url(${app.banner})` } : app.tile}>
                  {!app.banner && <span style={{ ...app.wordStyle, fontSize: 18 }}>{app.word}</span>}
                </span>
                <span className="app-label">{app.name}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {foundTitles.length > 0 && (
        <section className="search-section">
          <h2>{q ? 'Shows and movies' : 'Recommended for you'}</h2>
          <div className="rec-row" data-scroll-x>
            {foundTitles.map((t) => (
              <button key={t.id} className="rec" type="button" data-nav aria-label={`${t.title}, ${t.meta}, on ${t.app.name}`} onClick={() => openTitle(t)}>
                <span className="rec-art" style={{ backgroundImage: t.image ? `url(${t.image})` : sceneBackground(t.art) }}>
                  <span className="rec-text">
                    <b>{t.title}</b>
                    <span>{t.meta}</span>
                  </span>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {q && (
        <section className="search-section">
          {foundApps.length === 0 && foundTitles.length === 0 && <p className="search-none">Nothing on this TV matches "{query.trim()}".</p>}
          {youtube && (
            <button
              className="search-more"
              type="button"
              data-nav
              onClick={() => openUrl(`https://www.youtube.com/results?search_query=${encodeURIComponent(query.trim())}`, youtube.pkg).catch(() => undefined)}
            >
              <Icon name="search" size={24} />
              Search YouTube for "{query.trim()}"
            </button>
          )}
        </section>
      )}

      <p className="search-foot">Press Back to close</p>
    </div>
  );
}
