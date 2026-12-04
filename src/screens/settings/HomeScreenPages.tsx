import { useEffect, useState, type KeyboardEvent } from 'react';
import { Icon } from '../../components/Icon';
import { moveApp, resolveApps, type ResolvedApp } from '../../data/apps';
import { isNativeTv, useInstalledApps } from '../../native/tvApps';
import { MAX_WIDGETS, WIDGETS } from '../../data/home';
import type { ClockStyle, ShelfLayout } from '../../state/prefs';
import type { PageProps } from './types';
import { Button, DetailHeader, Panel, Pills, Section, ToggleRow } from './ui';

const widgetName = (id: string) => WIDGETS.find((w) => w.id === id)?.name ?? id;

export const SHELF_LAYOUTS: { value: ShelfLayout; label: string }[] = [
  { value: 'mixed', label: 'Mixed' },
  { value: 'cameras', label: 'Cameras' },
  { value: 'weather', label: 'Weather & calendar' },
  { value: 'controls', label: 'Home controls' },
  { value: 'car', label: 'Car' },
  { value: 'markets', label: 'Markets' },
  { value: 'network', label: 'Network' }
];

export function WidgetsPage({ prefs, update, open }: PageProps) {
  const picked = prefs.widgets;
  const toggleWidget = (id: string) =>
    update((p) => {
      if (p.widgets.includes(id)) return { ...p, widgets: p.widgets.filter((x) => x !== id) };
      if (p.widgets.length >= MAX_WIDGETS) return p;
      return { ...p, widgets: [...p.widgets, id] };
    });

  const mixed = prefs.shelfLayout === 'mixed';
  return (
    <div className="detail" style={{ gap: 22 }}>
      <DetailHeader crumb="Home screen" title="Widgets" desc="What shows on the shelf under your apps." />
      <Section label="Shelf layout">
        <Pills
          label="Shelf layout"
          options={SHELF_LAYOUTS}
          value={prefs.shelfLayout}
          onChange={(v) => update((p) => ({ ...p, shelfLayout: v }))}
        />
      </Section>
      <Section label={mixed ? `Your widgets · ${picked.length} of ${MAX_WIDGETS} chosen` : 'Your widgets · used with the Mixed layout'}>
      <div className="d-grid" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', opacity: mixed ? 1 : 0.5 }}>
        {WIDGETS.map((w) => {
          const idx = picked.indexOf(w.id);
          const on = idx >= 0;
          const full = !on && picked.length >= MAX_WIDGETS;
          return (
            <button
              key={w.id}
              type="button"
              className={on ? 'd-card on' : 'd-card'}
              style={{ height: 120, opacity: full ? 0.5 : 1 }}
              data-nav
              aria-pressed={on}
              onClick={() => toggleWidget(w.id)}
            >
              <span style={{ display: 'flex', justifyContent: 'space-between', width: '100%' }}>
                <Icon name={w.icon} size={32} width={1.8} />
                <span className={on ? 'd-badge' : 'd-badge empty'}>{on ? idx + 1 : ''}</span>
              </span>
              <span style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span className="d-card-title">{w.name}</span>
                <span className="d-card-sub">{w.desc}</span>
              </span>
            </button>
          );
        })}
      </div>
      </Section>
      <div className="d-actions">
        <span className="d-note">Shelf order: {picked.length ? picked.map(widgetName).join(', ') : 'none chosen'}</span>
        <Button onClick={() => open('order')}>Change order</Button>
      </div>
    </div>
  );
}

type ListKey = 'widgets' | 'appOrder';

export function OrderPage({ prefs, update }: PageProps) {
  const [moving, setMoving] = useState<{ list: ListKey; id: string } | null>(null);
  const installed = useInstalledApps();
  const all = isNativeTv && !installed ? [] : resolveApps(prefs.appOrder, installed);
  const shown = all.filter((a) => !prefs.hiddenApps.includes(a.id));
  const hidden = all.filter((a) => prefs.hiddenApps.includes(a.id));
  const unhide = (id: string) => update((p) => ({ ...p, hiddenApps: p.hiddenApps.filter((x) => x !== id) }));

  const tile = (app: ResolvedApp) =>
    app.banner ? (
      <span style={{ position: 'absolute', inset: 0, backgroundImage: `url(${app.banner})`, backgroundSize: 'cover', backgroundPosition: 'center' }} />
    ) : app.appIcon ? (
      <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <img src={app.appIcon} alt="" width={40} height={40} />
        <span style={{ ...app.wordStyle, fontSize: 18 }}>{app.word}</span>
      </span>
    ) : (
      <span style={{ ...app.wordStyle, fontSize: 22 }}>{app.word}</span>
    );

  // Keep focus on the item being moved after it changes place.
  useEffect(() => {
    if (moving) document.querySelector<HTMLElement>(`[data-move-id="${moving.id}"]`)?.focus({ preventScroll: true });
  }, [prefs.widgets, prefs.appOrder, moving]);

  const onKey = (list: ListKey, id: string) => (e: KeyboardEvent) => {
    if (!moving || moving.id !== id) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const dir = e.key === 'ArrowLeft' ? -1 : 1;
      if (list === 'appOrder') {
        update((p) => ({ ...p, appOrder: moveApp(p.appOrder, shown.map((a) => a.id), id, dir) }));
        return;
      }
      update((p) => {
        const arr = [...p[list]];
        const i = arr.indexOf(id);
        const j = i + dir;
        if (j < 0 || j >= arr.length) return p;
        [arr[i], arr[j]] = [arr[j], arr[i]];
        return { ...p, [list]: arr };
      });
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault(); // stay on the item while it is picked up
    }
  };

  const pick = (list: ListKey, id: string) => setMoving((m) => (m && m.id === id ? null : { list, id }));

  return (
    <div className="detail">
      <DetailHeader crumb="Home screen" title="Widget & app order" desc="Press OK to pick something up, move it with Left and Right, then press OK to put it down." />

      <Section label="Widget shelf">
        {prefs.widgets.length === 0 ? (
          <p className="d-note">No widgets chosen yet.</p>
        ) : (
          <div style={{ display: 'flex', gap: 20 }}>
            {prefs.widgets.map((id, i) => {
              const isMoving = moving?.id === id;
              return (
                <button
                  key={id}
                  type="button"
                  className={`d-card d-move${isMoving ? ' moving' : ''}`}
                  style={{ width: 240, height: 96, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: 14 }}
                  data-nav
                  data-move-id={id}
                  data-autofocus={i === 0 ? '' : undefined}
                  aria-pressed={isMoving}
                  onClick={() => pick('widgets', id)}
                  onKeyDown={onKey('widgets', id)}
                >
                  <span className="d-badge">{i + 1}</span>
                  <span className="d-card-title">{widgetName(id)}</span>
                </button>
              );
            })}
          </div>
        )}
      </Section>

      <Section label="Apps">
        <div className="d-grid" style={{ gridTemplateColumns: 'repeat(6, minmax(0, 1fr))', gap: 16 }}>
          {shown.map((app) => {
            const id = app.id;
            const isMoving = moving?.id === id;
            return (
              <button
                key={id}
                type="button"
                className={`d-card d-move${isMoving ? ' moving' : ''}`}
                style={{ ...app.tile, position: 'relative', overflow: 'hidden', height: 84, padding: 0, alignItems: 'center', justifyContent: 'center' }}
                data-nav
                data-move-id={id}
                aria-label={app.name}
                aria-pressed={isMoving}
                onClick={() => pick('appOrder', id)}
                onKeyDown={onKey('appOrder', id)}
              >
                {tile(app)}
              </button>
            );
          })}
        </div>
      </Section>

      {hidden.length > 0 && (
        <Section label="Hidden from the home screen">
          <div className="d-grid" style={{ gridTemplateColumns: 'repeat(6, minmax(0, 1fr))', gap: 16 }}>
            {hidden.map((app) => (
              <button
                key={app.id}
                type="button"
                className="d-card"
                style={{ ...app.tile, position: 'relative', overflow: 'hidden', height: 84, padding: 0, alignItems: 'center', justifyContent: 'center', opacity: 0.6 }}
                data-nav
                aria-label={`Show ${app.name} again`}
                onClick={() => unhide(app.id)}
              >
                {tile(app)}
              </button>
            ))}
          </div>
          <p className="d-note">Press OK on an app to put it back on the home screen.</p>
        </Section>
      )}

      <p className="d-note">{moving ? 'Moving — use Left and Right, then OK to drop it.' : 'Changes save automatically.'}</p>
    </div>
  );
}

const CLOCK_STYLES: { value: ClockStyle; label: string }[] = [
  { value: 'compact', label: 'Compact' },
  { value: 'greeting', label: 'Greeting first' },
  { value: 'large', label: 'Large' }
];

function ClockPreview({ style }: { style: ClockStyle }) {
  if (style === 'greeting')
    return (
      <span className="clock-prev">
        <span style={{ fontSize: 14, color: 'var(--muted)' }}>
          <b style={{ color: 'var(--ink)' }}>8:42 PM</b> · Friday 28 Nov · 12°
        </span>
        <span style={{ marginTop: 8, fontSize: 46, fontWeight: 500, lineHeight: 1, letterSpacing: '-0.02em' }}>Good evening</span>
        <span style={{ marginTop: 8, fontSize: 15, color: 'var(--muted)' }}>Welcome home.</span>
      </span>
    );
  if (style === 'large')
    return (
      <span className="clock-prev">
        <span style={{ fontSize: 12, fontWeight: 600, letterSpacing: '0.14em', color: 'var(--muted)' }}>FRIDAY 28 NOVEMBER</span>
        <span style={{ fontSize: 90, fontWeight: 300, lineHeight: 0.9, letterSpacing: '-0.04em' }}>
          8:42<span style={{ fontSize: 22, color: 'var(--muted)' }}>pm</span>
        </span>
        <span style={{ marginTop: 8, fontSize: 24, fontWeight: 500 }}>Welcome home</span>
      </span>
    );
  return (
    <span className="clock-prev">
      <span style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
        <span style={{ fontWeight: 600, fontSize: 52, letterSpacing: '-0.03em' }}>
          8:42<span style={{ fontSize: 16, color: 'var(--muted)', marginLeft: 4 }}>PM</span>
        </span>
        <span style={{ width: 1, height: 46, background: 'var(--line2)' }} />
        <span style={{ display: 'flex', flexDirection: 'column', fontSize: 14, color: 'var(--muted)' }}>
          <b style={{ color: 'var(--ink)', fontSize: 15 }}>Friday</b>28 November<span>12° Clear</span>
        </span>
      </span>
      <span style={{ marginTop: 18, fontSize: 26, fontWeight: 500 }}>Welcome home</span>
    </span>
  );
}

export function ClockPage({ prefs, update }: PageProps) {
  const c = prefs.clock;
  const set = (patch: Partial<typeof c>) => update((p) => ({ ...p, clock: { ...p.clock, ...patch } }));
  return (
    <div className="detail">
      <DetailHeader crumb="Home screen" title="Clock style" desc="How the time and greeting look on your home screen." />
      <div className="d-grid" role="radiogroup" aria-label="Clock style" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
        {CLOCK_STYLES.map((s) => (
          <button
            key={s.value}
            type="button"
            role="radio"
            aria-checked={c.style === s.value}
            className={c.style === s.value ? 'd-card on' : 'd-card'}
            style={{ padding: 16, gap: 16 }}
            data-nav
            data-autofocus={c.style === s.value ? '' : undefined}
            onClick={() => set({ style: s.value })}
          >
            <ClockPreview style={s.value} />
            <span style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 22, fontWeight: 600 }}>
              <span className={c.style === s.value ? 'd-radio on' : 'd-radio'} />
              {s.label}
            </span>
          </button>
        ))}
      </div>
      <Panel>
        <ToggleRow name="24-hour time" on={c.hour24} onToggle={() => set({ hour24: !c.hour24 })} />
        <ToggleRow name="Show weather next to the time" on={c.weather} onToggle={() => set({ weather: !c.weather })} />
      </Panel>
    </div>
  );
}
