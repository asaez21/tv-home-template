import { useEffect, useRef } from 'react';
import { Icon, Switch, type IconName } from '../components/Icon';
import { useNow, formatClock } from '../hooks/useNow';
import { focusFirst } from '../nav/remote';
import type { Prefs } from '../state/prefs';
import type { PageId } from './settings/types';
import { useUpdate } from '../native/update';
import { ABOUT_CATEGORY, WIDGETS_CATEGORY } from '../data/settings';
import './quick.css';

interface Props {
  prefs: Prefs;
  onToggle: (key: string) => void;
  onToggleTheme: () => void;
  onAllSettings: (category?: number, page?: PageId) => void;
}

const TOGGLES: { key: string; name: string; hint: string }[] = [
  { key: 'screensaver', name: 'Screensaver', hint: 'Your house, photos or a clock when idle' }
];

const LINKS: { name: string; hint: string; icon: IconName; category: number; page?: PageId }[] = [
  { name: 'Edit widgets', hint: 'What shows on the shelf', icon: 'edit', category: WIDGETS_CATEGORY },
  { name: 'TV settings', hint: "Opens your TV's own menu", icon: 'display', category: ABOUT_CATEGORY, page: 'about' }
];

export function QuickSettings({ prefs, onToggle, onToggleTheme, onAllSettings }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const { time, ampm } = formatClock(useNow());
  const upd = useUpdate();

  useEffect(() => {
    if (ref.current) focusFirst(ref.current);
  }, []);

  return (
    <div className="quick" ref={ref} data-nav-scope>
      <div className="quick-scrim" aria-hidden="true" />
      <aside className="quick-panel" aria-label="Quick settings">
        <div className="quick-head">
          <h1>Quick settings</h1>
          <span>
            {time} {ampm}
          </span>
        </div>

        <div className="quick-list">
          <button className="quick-row" type="button" role="switch" aria-checked={prefs.theme === 'dark'} data-nav data-autofocus onClick={onToggleTheme}>
            <span className="quick-text">
              <span className="quick-name">Dark mode</span>
              <span className="quick-hint">Black background with light text</span>
            </span>
            <Switch on={prefs.theme === 'dark'} />
          </button>
          {TOGGLES.map((t) => (
            <button key={t.key} className="quick-row" type="button" role="switch" aria-checked={!!prefs.toggles[t.key]} data-nav onClick={() => onToggle(t.key)}>
              <span className="quick-text">
                <span className="quick-name">{t.name}</span>
                <span className="quick-hint">{t.hint}</span>
              </span>
              <Switch on={!!prefs.toggles[t.key]} />
            </button>
          ))}
        </div>

        <div className="quick-divider" />

        <div className="quick-list">
          {(upd.step === 'available' || upd.step === 'permission') && (
            <button className="quick-row link" type="button" data-nav onClick={() => onAllSettings(ABOUT_CATEGORY, 'about')}>
              <span className="quick-icon"><Icon name="download" /></span>
              <span className="quick-text">
                <span className="quick-name">Update to {upd.update.version}</span>
                <span className="quick-hint">A newer Ale TV is ready to install</span>
              </span>
              <Icon name="chevronRight" size={22} />
            </button>
          )}
          {LINKS.map((l) => (
            <button key={l.name} className="quick-row link" type="button" data-nav onClick={() => onAllSettings(l.category, l.page)}>
              <span className="quick-icon"><Icon name={l.icon} /></span>
              <span className="quick-text">
                <span className="quick-name">{l.name}</span>
                <span className="quick-hint">{l.hint}</span>
              </span>
              <Icon name="chevronRight" size={22} />
            </button>
          ))}
        </div>

        <button className="quick-all" type="button" data-nav onClick={() => onAllSettings()}>
          <Icon name="settings" size={26} />
          All settings
        </button>
        <p className="quick-foot">Press Back to close</p>
      </aside>
    </div>
  );
}
