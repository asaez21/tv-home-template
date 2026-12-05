import { Icon } from '../../components/Icon';
import { SETUP } from '../../components/widgetParts';
import { MAX_WIDGETS, WIDGETS } from '../../data/home';
import { NEWS_SOURCES } from '../../data/live';
import type { Prefs, Update } from '../../state/prefs';
import { SHELF_LAYOUTS } from './HomeScreenPages';
import type { PageId, PageProps } from './types';
import { AccountList } from './AccountPages';
import { accountsFor, useConnections } from '../../native/connections';
import type { ConnectedAccount } from '../../native/tvApps';
import { Button, DetailHeader, InfoRow, Panel, Pills, Section, StepperRow, ToggleRow } from './ui';

/** Which settings page a widget opens: its own page if it has one, otherwise the general one. */
export function widgetPage(id: string): { page: PageId; arg?: string } {
  switch (id) {
    case 'weather':
      return { page: 'weather' };
    case 'sports':
      return { page: 'sports' };
    case 'markets':
      return { page: 'markets' };
    case 'headlines':
      return { page: 'news' };
    default:
      return { page: 'widget', arg: id };
  }
}

/** One line on how a widget is set up, for the list. */
function summary(id: string, p: Prefs, accounts: ConnectedAccount[]): string {
  if (SETUP[id]) {
    const mine = accountsFor(accounts, SETUP[id].kind);
    return mine.length ? mine.map((a) => a.brandName).filter((n, i, all) => all.indexOf(n) === i).join(', ') + ' connected' : 'Not connected yet';
  }
  switch (id) {
    case 'weather':
      return p.weather.place ? `${p.weather.place.name} · °${p.weather.unit === 'f' ? 'F' : 'C'}` : 'Town not set';
    case 'air':
      return p.weather.place ? `${p.weather.place.name} (your weather town)` : 'Uses your weather town';
    case 'sports':
      return p.sports.teams.length ? p.sports.teams.map((t) => t.abbr).join(', ') : `${p.sports.leagues.length} leagues, no teams yet`;
    case 'markets':
      return `${p.markets.symbols.length} on your watchlist`;
    case 'headlines':
      return NEWS_SOURCES.find((s) => s.value === p.news.source)?.label ?? p.news.source;
    case 'network':
      return 'Speed test and Wi-Fi signal';
    default:
      return WIDGETS.find((w) => w.id === id)?.desc ?? '';
  }
}

/**
 * Settings › Widgets: every widget in one scrolling list, the ones on the shelf first.
 * OK on one opens its page (show it, move it, set it up).
 */
export function WidgetList({ prefs, update, openFrom }: { prefs: Prefs; update: Update; openFrom: (row: string, page: PageId, arg?: string) => void }) {
  const mixed = prefs.shelfLayout === 'mixed';
  const accounts = useConnections();
  const shelf = prefs.widgets.filter((id) => WIDGETS.some((w) => w.id === id));
  const list = [...shelf.map((id) => WIDGETS.find((w) => w.id === id)!), ...WIDGETS.filter((w) => !shelf.includes(w.id))];
  return (
    <>
      <div className="wl-layout">
        <span className="wl-label">Shelf layout</span>
        <Pills label="Shelf layout" options={SHELF_LAYOUTS} value={prefs.shelfLayout} onChange={(v) => update((p) => ({ ...p, shelfLayout: v }))} />
      </div>
      {!mixed && <p className="d-note">The shelf shows one topic in detail. Pick Mixed to show the widgets you've chosen below.</p>}
      <div className="set-panel wl-list" data-nav-group data-scroll-y>
        {list.map((w) => {
          const spot = shelf.indexOf(w.id);
          const { page, arg } = widgetPage(w.id);
          return (
            <button key={w.id} className="set-row wl-row" type="button" data-nav data-row={w.name} onClick={() => openFrom(w.name, page, arg)}>
              <span className={spot >= 0 ? 'wl-icon on' : 'wl-icon'}>
                <Icon name={w.icon} size={28} width={1.8} />
              </span>
              <span className="set-text">
                <span className="set-name">{w.name}</span>
                <span className="set-hint">{summary(w.id, prefs, accounts)}</span>
              </span>
              <span className="set-value">
                {spot >= 0 ? <span className="wl-spot">On the shelf · {spot + 1}</span> : <span className="wl-off">Off</span>}
                <span className="chev">
                  <Icon name="chevronRight" size={18} width={2.2} />
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </>
  );
}

/**
 * The top of every widget's page: its title, and beside it a switch to show it on the shelf and
 * where (beside the title, so the widget's own settings keep the room under it).
 */
export function WidgetHeader({ id, title, desc, prefs, update }: { id: string; title: string; desc: string; prefs: Prefs; update: Update }) {
  const spot = prefs.widgets.indexOf(id);
  const on = spot >= 0;
  const full = !on && prefs.widgets.length >= MAX_WIDGETS;
  const flip = () =>
    update((p) => {
      if (p.widgets.includes(id)) return { ...p, widgets: p.widgets.filter((x) => x !== id) };
      if (p.widgets.length >= MAX_WIDGETS) return p;
      return { ...p, widgets: [...p.widgets, id] };
    });
  const move = (by: number) =>
    update((p) => {
      const i = p.widgets.indexOf(id);
      const j = i + by;
      if (i < 0 || j < 0 || j >= p.widgets.length) return p;
      const next = [...p.widgets];
      [next[i], next[j]] = [next[j], next[i]];
      return { ...p, widgets: next };
    });
  const hint =
    prefs.shelfLayout !== 'mixed'
      ? 'Shown when the shelf layout is Mixed'
      : on
        ? `Spot ${spot + 1} of ${prefs.widgets.length}`
        : full
          ? `Shelf is full (${MAX_WIDGETS}): take one off first`
          : 'Not on the shelf';
  return (
    <div className="wl-head">
      <DetailHeader crumb="Widgets" title={title} desc={desc} />
      <div className="d-panel wl-shelf">
        <ToggleRow name="On home screen" hint={hint} on={on} onToggle={flip} />
        {on && prefs.widgets.length > 1 && <StepperRow name="Position" hint="From the left" value={`${spot + 1}`} onDec={() => move(-1)} onInc={() => move(1)} />}
      </div>
    </div>
  );
}

/** Settings › Widgets › (a widget without a page of its own): show it, move it, and what it needs. */
export function WidgetPage({ arg, prefs, update, open }: PageProps) {
  const w = WIDGETS.find((x) => x.id === arg) ?? WIDGETS[0];
  const setup = SETUP[w.id];
  const accounts = accountsFor(useConnections(), setup?.kind ?? '');
  return (
    <div className="detail">
      <WidgetHeader id={w.id} title={w.name} desc={`${w.desc}.`} prefs={prefs} update={update} />
      {setup && (
        <Section label={accounts.length ? `Connected · ${accounts.length}` : 'Connect'}>
          {accounts.length ? (
            <>
              <AccountList accounts={accounts} />
              <div className="d-actions">
                <Button onClick={() => open('addDevice', setup.kind)}>
                  <Icon name="plus" size={22} />
                  Connect another
                </Button>
              </div>
            </>
          ) : (
            <Panel>
              <InfoRow name="Not connected yet" hint={`Connect ${setup.what} from your phone. Until then the widget shows a "Not set up" card.`}>
                <Button onClick={() => open('addDevice', setup.kind)}>
                  <Icon name="plus" size={22} />
                  Connect
                </Button>
              </InfoRow>
            </Panel>
          )}
        </Section>
      )}
      {w.id === 'air' && (
        <Section label="Location">
          <Panel>
            <InfoRow name={prefs.weather.place?.name ?? 'No town set'} hint="Air quality uses the same town as the Weather widget">
              <Button onClick={() => open('weather')}>Change town</Button>
            </InfoRow>
          </Panel>
        </Section>
      )}
      {w.id === 'network' && (
        <Section label="Speed test">
          <p className="d-note">Press OK on the Internet widget to test the speed. It also shows whether the TV is on Wi-Fi or a cable, and the Wi-Fi signal.</p>
        </Section>
      )}
    </div>
  );
}
