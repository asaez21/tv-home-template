import { useEffect, useRef } from 'react';
import { Icon, type IconName } from '../components/Icon';
import type { ResolvedApp } from '../data/apps';
import { focusFirst } from '../nav/remote';
import { openAppSettings } from '../native/tvApps';
import './quick.css';

interface Props {
  app: ResolvedApp;
  onMove: () => void;
  onHide: () => void;
  onClose: () => void;
}

/** Holding OK on an app: move it, take it off the home screen, or open the TV's page for it. */
export function AppMenu({ app, onMove, onHide, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) focusFirst(ref.current);
  }, []);

  const row = (icon: IconName, name: string, hint: string, action: () => void) => (
    <button className="quick-row link" type="button" data-nav onClick={action}>
      <span className="quick-icon">
        <Icon name={icon} />
      </span>
      <span className="quick-text">
        <span className="quick-name">{name}</span>
        <span className="quick-hint">{hint}</span>
      </span>
    </button>
  );

  return (
    <div className="quick" ref={ref} data-nav-scope>
      <div className="quick-scrim" aria-hidden="true" onClick={onClose} />
      <aside className="quick-panel app-menu" aria-label={`${app.name} options`}>
        <div className="quick-head app-menu-head">
          {app.appIcon && <img src={app.appIcon} alt="" width={56} height={56} />}
          <h1>{app.name}</h1>
        </div>
        <div className="quick-list">
          {row('move', 'Move', 'Change where it sits in the row', onMove)}
          {row('hide', 'Hide from home screen', 'Bring it back in Settings › App order', onHide)}
          {app.pkg &&
            row('info', 'App info', 'Storage, force stop, uninstall', () => {
              openAppSettings(app.pkg!).catch(() => undefined);
              onClose();
            })}
        </div>
        <p className="quick-foot">Press Back to close</p>
      </aside>
    </div>
  );
}
