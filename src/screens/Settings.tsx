import { useEffect, useRef, type ComponentType, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Icon, Switch } from '../components/Icon';
import { CATEGORIES, orderRows, rowValue, type Row } from '../data/settings';
import { formatClock, useNow } from '../hooks/useNow';
import { focusFirst } from '../nav/remote';
import type { Prefs, Theme, Update } from '../state/prefs';
import { AddDevicePage, DevicePage, PairingPage, ProfilesPage, UnpairDialog } from './settings/AccountPages';
import { ClockPage, OrderPage } from './settings/HomeScreenPages';
import { HouseOptions, HousePage, PhotosPage, RescanPage, RoomsPage } from './settings/MyHomePages';
import { AboutPage, PopupsPage, ScreensaverPage } from './settings/OtherPages';
import { WeatherPage } from './settings/WeatherPage';
import { WidgetList, WidgetPage } from './settings/WidgetsHub';
import { MarketsPage, NewsPage, SportsPage } from './settings/WidgetPages';
import type { Detail, PageId, PageProps } from './settings/types';
import './settings.css';
import './settings/detail.css';

const PAGES: Record<Exclude<PageId, 'unpair'>, ComponentType<PageProps>> = {
  widget: WidgetPage,
  order: OrderPage,
  clock: ClockPage,
  weather: WeatherPage,
  sports: SportsPage,
  markets: MarketsPage,
  news: NewsPage,
  house: HousePage,
  photos: PhotosPage,
  rescan: RescanPage,
  rooms: RoomsPage,
  device: DevicePage,
  addDevice: AddDevicePage,
  pairing: PairingPage,
  profiles: ProfilesPage,
  popups: PopupsPage,
  screensaver: ScreensaverPage,
  about: AboutPage
};

interface Props {
  prefs: Prefs;
  category: number;
  details: Detail[];
  onCategory: (i: number) => void;
  onToggle: (key: string) => void;
  onToggleTheme: () => void;
  setTheme: (t: Theme) => void;
  update: Update;
  onOpen: (d: Detail) => void;
  onBack: () => void;
  onReset: () => void;
  onHome: () => void;
}

export function Settings(props: Props) {
  const { prefs, category, details, onCategory, onToggle, onToggleTheme, onHome } = props;
  const navRef = useRef<HTMLElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const lastRow = useRef<string | null>(null);
  const { time, ampm } = formatClock(useNow());
  const cat = CATEGORIES[category];

  // The dialog (unpair) draws over the page underneath it.
  const top = details[details.length - 1];
  const dialog = top?.page === 'unpair' ? top : undefined;
  const page = dialog ? details[details.length - 2] : top;

  // Start on the selected category in the left menu.
  useEffect(() => {
    navRef.current?.querySelector<HTMLElement>('[aria-current="page"]')?.focus({ preventScroll: true });
  }, []);

  // When a page opens, focus its first control; when all pages close,
  // return to the row that opened them.
  const pageKey = page ? `${page.page}:${page.arg ?? ''}` : '';
  useEffect(() => {
    if (dialog) return; // the dialog focuses itself
    if (page && mainRef.current) {
      focusFirst(mainRef.current);
    } else if (!page && lastRow.current) {
      panelRef.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(lastRow.current)}"]`)?.focus({ preventScroll: true });
      lastRow.current = null;
    }
  }, [pageKey, !!dialog]);

  const open = (row: Row) => {
    if (!('page' in row) || !row.page) return;
    if (!page) lastRow.current = row.name;
    props.onOpen({ page: row.page, arg: row.arg });
  };

  // a row in a list drawn by the category itself (Widgets): back on it when the page closes
  const openFrom = (rowName: string, p: PageId, arg?: string) => {
    if (!page) lastRow.current = rowName;
    props.onOpen({ page: p, arg });
  };

  // Left from the options always returns to the open category.
  const backToCategory = (e: ReactKeyboardEvent) => {
    if (e.key !== 'ArrowLeft') return;
    e.preventDefault();
    navRef.current?.querySelector<HTMLElement>('[aria-current="page"]')?.focus({ preventScroll: true });
  };

  // Right from the menu enters the content at its first control.
  const intoContent = (e: ReactKeyboardEvent) => {
    if (e.key !== 'ArrowRight') return;
    e.preventDefault();
    const root = page ? mainRef.current : panelRef.current;
    if (root) focusFirst(root);
  };

  const renderRow = (row: Row) => {
    if (row.kind === 'toggle' || row.kind === 'theme') {
      const on = row.kind === 'theme' ? prefs.theme === 'dark' : !!prefs.toggles[row.key];
      return (
        <button
          key={row.name}
          className="set-row"
          type="button"
          role="switch"
          aria-checked={on}
          data-nav
          data-row={row.name}
          onClick={() => (row.kind === 'theme' ? onToggleTheme() : onToggle(row.key))}
        >
          <span className="set-text">
            <span className="set-name">{row.name}</span>
            {row.hint && <span className="set-hint">{row.hint}</span>}
          </span>
          <Switch on={on} />
        </button>
      );
    }
    const value = rowValue(row, prefs);
    const hint = row.kind === 'status' ? undefined : row.hint;
    return (
      <button key={row.name} className="set-row" type="button" data-nav data-row={row.name} onClick={() => open(row)}>
        <span className="set-text">
          <span className={row.kind === 'danger' ? 'set-name danger' : 'set-name'}>{row.name}</span>
          {hint && <span className="set-hint">{hint}</span>}
        </span>
        <span className="set-value">
          {row.kind === 'status' && <span className={row.ok ? 'dot ok' : 'dot'} />}
          {value}
          {row.kind !== 'danger' && (
            <span className="chev">
              <Icon name="chevronRight" size={18} width={2.2} />
            </span>
          )}
        </span>
      </button>
    );
  };

  const pageProps = (d: Detail): PageProps => ({
    prefs,
    update: props.update,
    toggle: onToggle,
    setTheme: props.setTheme,
    open: (p, arg) => props.onOpen({ page: p, arg }),
    back: props.onBack,
    reset: props.onReset,
    arg: d.arg
  });

  const Page = page && page.page !== 'unpair' ? PAGES[page.page] : null;

  return (
    <div className="settings">
      <nav className="set-nav" ref={navRef} aria-label="Settings categories" data-nav-group onKeyDown={intoContent}>
        <button className="set-home" type="button" data-nav onClick={onHome}>
          <Icon name="chevronLeft" size={22} />
          Home
        </button>
        <h1>Settings</h1>
        <div className="set-cats">
          {CATEGORIES.map((c, i) => (
            <button
              key={c.name}
              className={i === category ? 'set-cat current' : 'set-cat'}
              type="button"
              data-nav
              aria-current={i === category ? 'page' : undefined}
              onFocus={(e) => {
                if (i === category) return;
                // Coming back from the content (Left) lands on the open category,
                // so it never switches category by accident.
                const from = e.relatedTarget as Node | null;
                if (from && mainRef.current?.contains(from)) {
                  navRef.current?.querySelector<HTMLElement>('[aria-current="page"]')?.focus({ preventScroll: true });
                  return;
                }
                onCategory(i);
              }}
              onClick={() => onCategory(i)}
            >
              <Icon name={c.icon} size={26} width={1.8} />
              <span>{c.name}</span>
              {i === category && <span className="cat-dot" />}
            </button>
          ))}
        </div>
      </nav>

      <main className="set-main" ref={mainRef}>
        <div className="set-top">
          {prefs.tvName} · {time} {ampm}
        </div>
        {Page && page ? (
          <Page key={pageKey} {...pageProps(page)} />
        ) : (
          <>
            <div>
              <h2>{cat.name}</h2>
              <p className="set-desc">{cat.desc}</p>
            </div>
            {cat.content === 'widgets' ? (
              <div className="set-free wl" ref={panelRef} data-nav-group>
                <WidgetList prefs={prefs} update={props.update} openFrom={openFrom} />
              </div>
            ) : cat.content === 'house' ? (
              <div className="set-free" ref={panelRef} data-nav-group>
                <HouseOptions prefs={prefs} update={props.update} open={(p, arg) => props.onOpen({ page: p, arg })} />
              </div>
            ) : (
              <div className="set-panel" ref={panelRef} data-nav-group data-scroll-y onKeyDown={backToCategory}>
                {orderRows(cat.rows).map(renderRow)}
              </div>
            )}
            <p className="set-foot">Picture, sound and inputs are in your TV's own settings menu.</p>
          </>
        )}
      </main>

      {dialog && <UnpairDialog {...pageProps(dialog)} />}
    </div>
  );
}
