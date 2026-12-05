import { useEffect, useState } from 'react';
import { Icon } from '../../components/Icon';
import { LEAGUES, NEWS_SOURCES, fetchQuote, fetchTeams, formatPrice, symbolLabel, useHeadlines, useQuotes, type Team } from '../../data/live';
import { focusEl } from '../../nav/remote';
import { showKeyboard } from '../../native/tvApps';
import type { PageProps } from './types';
import { WidgetHeader } from './WidgetsHub';
import { Button, Panel, Pills, Section } from './ui';

/* ---------- Sports ---------- */

/** Settings › Widgets › Sports: the leagues to follow and your favourite teams (shown first). */
export function SportsPage({ prefs, update }: PageProps) {
  const { leagues, teams } = prefs.sports;
  const set = (patch: Partial<typeof prefs.sports>) => update((p) => ({ ...p, sports: { ...p.sports, ...patch } }));
  const [browse, setBrowse] = useState(leagues[0] ?? LEAGUES[0].id);
  const [list, setList] = useState<Team[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    setList(null);
    setFailed(false);
    fetchTeams(browse)
      .then((t) => alive && setList(t))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [browse]);

  const flipLeague = (id: string) => set({ leagues: leagues.includes(id) ? leagues.filter((x) => x !== id) : [...leagues, id] });
  const isFav = (t: Team) => teams.some((x) => x.league === t.league && x.id === t.id);
  const flipTeam = (t: Team) => {
    if (isFav(t)) set({ teams: teams.filter((x) => !(x.league === t.league && x.id === t.id)) });
    // following a team also follows its league
    else set({ teams: [...teams, t], leagues: leagues.includes(t.league) ? leagues : [...leagues, t.league] });
  };

  return (
    <div className="detail">
      <WidgetHeader id="sports" title="Sports" desc="Live scores on your home screen. Your teams' games come first." prefs={prefs} update={update} />
      <Section label="Leagues to follow">
        <div className="d-grid" style={{ gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 12 }}>
          {LEAGUES.map((l) => (
            <button key={l.id} type="button" role="switch" aria-checked={leagues.includes(l.id)} className={leagues.includes(l.id) ? 'd-card on' : 'd-card'} style={{ padding: '14px 18px', flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: 12 }} data-nav onClick={() => flipLeague(l.id)}>
              <span className={leagues.includes(l.id) ? 'd-check on' : 'd-check'}>{leagues.includes(l.id) && <Icon name="check" size={18} width={3} />}</span>
              <span style={{ fontSize: 20, fontWeight: 600 }}>{l.name}</span>
            </button>
          ))}
        </div>
      </Section>
      <Section label={teams.length ? `Your teams (${teams.length}) · OK on a team to remove it` : 'Your teams'}>
        {teams.length ? (
          <div className="d-chips">
            {teams.map((t) => (
              <button key={`${t.league}-${t.id}`} type="button" className="d-chip" data-nav onClick={() => flipTeam(t)} aria-label={`Remove ${t.name}`}>
                {t.logo && <img src={t.logo} alt="" width={24} height={24} style={{ objectFit: 'contain' }} />}
                {t.name} <span className="d-hint">· {LEAGUES.find((l) => l.id === t.league)?.name}</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="d-note">No favourite teams yet. Pick some below.</p>
        )}
      </Section>
      <Section label="Add a team" fill>
        <Pills label="League" options={LEAGUES.map((l) => ({ value: l.id, label: l.name }))} value={browse} onChange={setBrowse} />
        <div className="d-scroll" data-scroll-y style={{ flex: 1, minHeight: 120 }}>
          {failed && <p className="d-note">Couldn't load the teams. Check the TV's internet connection.</p>}
          {!list && !failed && <p className="d-note">Loading teams…</p>}
          {list && (
            <div className="d-grid" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 10 }}>
              {list.map((t) => (
                <button key={t.id} type="button" role="switch" aria-checked={isFav(t)} className={isFav(t) ? 'd-card on' : 'd-card'} style={{ padding: '10px 16px', flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: 10, minWidth: 0 }} data-nav onClick={() => flipTeam(t)}>
                  <span className={isFav(t) ? 'd-check on' : 'd-check'}>{isFav(t) && <Icon name="check" size={16} width={3} />}</span>
                  {t.logo && <img src={t.logo} alt="" width={28} height={28} loading="lazy" style={{ flex: 'none', objectFit: 'contain' }} />}
                  <span style={{ fontSize: 18, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </Section>
    </div>
  );
}

/* ---------- Markets ---------- */

const POPULAR = ['^GSPC', '^IXIC', '^DJI', 'AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META', 'TSLA', 'BTC-USD', 'ETH-USD'];
const MAX_SYMBOLS = 8;

/** Settings › Widgets › Markets: the watchlist. */
export function MarketsPage({ prefs, update }: PageProps) {
  const symbols = prefs.markets.symbols;
  const setSymbols = (list: string[]) => update((p) => ({ ...p, markets: { symbols: list } }));
  const { data } = useQuotes(symbols);
  const [query, setQuery] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'missing' | 'full'>('idle');

  const flip = (s: string) => {
    if (symbols.includes(s)) setSymbols(symbols.filter((x) => x !== s));
    else if (symbols.length >= MAX_SYMBOLS) setState('full');
    else setSymbols([...symbols, s]);
  };

  const add = () => {
    const s = query.trim().toUpperCase();
    if (!s) return showKeyboard();
    if (symbols.includes(s)) return setQuery('');
    if (symbols.length >= MAX_SYMBOLS) return setState('full');
    setState('busy');
    fetchQuote(s)
      .then((q) => {
        setSymbols([...symbols, q.symbol]);
        setQuery('');
        setState('idle');
        const box = document.querySelector<HTMLElement>('.d-input');
        if (box) focusEl(box);
      })
      .catch(() => setState('missing'));
  };

  return (
    <div className="detail">
      <WidgetHeader id="markets" title="Markets" desc={`Your watchlist (up to ${MAX_SYMBOLS}). The first three show on the Markets widget.`} prefs={prefs} update={update} />
      <Section label="Popular">
        <div className="d-chips">
          {POPULAR.map((s) => (
            <button key={s} type="button" role="switch" aria-checked={symbols.includes(s)} className={symbols.includes(s) ? 'd-chip on' : 'd-chip'} data-nav onClick={() => flip(s)}>
              {symbols.includes(s) && <Icon name="check" size={16} width={3} />} {symbolLabel(s)}
            </button>
          ))}
        </div>
      </Section>
      <Section label="Add any stock by its symbol">
        <div className="d-search">
          <input
            className="d-input"
            type="text"
            data-nav
            placeholder="Symbol, like COST or VOO"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setState('idle');
            }}
            onKeyDown={(e) => e.key === 'Enter' && add()}
          />
          <Button kind="solid" onClick={add}>
            {state === 'busy' ? 'Checking…' : 'Add'}
          </Button>
        </div>
        {state === 'missing' && <p className="d-note">Couldn't find "{query.trim().toUpperCase()}". Check the symbol.</p>}
        {state === 'full' && <p className="d-note">The watchlist is full. Remove one first.</p>}
      </Section>
      <Section label="Your watchlist · OK on one to remove it">
        {symbols.length ? (
          <Panel>
            {symbols.map((s) => {
              const q = data?.find((x) => x.symbol === s);
              return (
                <button key={s} type="button" className="d-row" data-nav onClick={() => flip(s)} aria-label={`Remove ${symbolLabel(s)}`}>
                  <span className="d-text">
                    <span className="d-name">{symbolLabel(s)}</span>
                    <span className="d-hint">{q ? q.name : s}</span>
                  </span>
                  {q && (
                    <span className={q.change >= 0 ? 'chg up' : 'chg down'} style={{ fontSize: 20 }}>
                      {formatPrice(q)} · {q.change >= 0 ? '▲' : '▼'} {Math.abs(q.change).toFixed(2)}%
                    </span>
                  )}
                </button>
              );
            })}
          </Panel>
        ) : (
          <p className="d-note">Nothing on your watchlist yet.</p>
        )}
      </Section>
    </div>
  );
}

/* ---------- Headlines ---------- */

/** Settings › Widgets › Headlines: where the news comes from. */
export function NewsPage({ prefs, update }: PageProps) {
  const source = prefs.news.source;
  const { data, failed } = useHeadlines(source);
  return (
    <div className="detail">
      <WidgetHeader id="headlines" title="Headlines" desc="Top stories on your home screen, changing every few seconds." prefs={prefs} update={update} />
      <Section label="News source">
        <Pills label="News source" options={NEWS_SOURCES.map((s) => ({ value: s.value, label: s.label }))} value={source} onChange={(v) => update((p) => ({ ...p, news: { source: v } }))} />
      </Section>
      <Section label="Top stories right now">
        {data ? (
          <Panel>
            {data.slice(0, 5).map((h) => (
              <div key={h.title} className="d-row static">
                <span className="d-text">
                  <span className="d-name" style={{ fontSize: 20 }}>
                    {h.title}
                  </span>
                  <span className="d-hint">{h.source}</span>
                </span>
              </div>
            ))}
          </Panel>
        ) : (
          <p className="d-note">{failed ? "Couldn't load the news. Check the TV's internet connection." : 'Loading…'}</p>
        )}
      </Section>
    </div>
  );
}
