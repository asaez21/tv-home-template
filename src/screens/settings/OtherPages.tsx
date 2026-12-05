import { Icon } from '../../components/Icon';
import { openTvSettings } from '../../native/tvApps';
import { checkForUpdate, installUpdate, useUpdate, type UpdateState } from '../../native/update';
import { formatMinutes, type Corner, type Prefs, type SaverStyle } from '../../state/prefs';
import { Screensaver } from '../Screensaver';
import type { PageProps } from './types';
import { Button, DetailHeader, InfoRow, Panel, Pills, Section, StepperRow, ToggleRow } from './ui';

const CORNERS: { value: Corner; label: string }[] = [
  { value: 'tl', label: 'Top left' },
  { value: 'tr', label: 'Top right' },
  { value: 'bl', label: 'Bottom left' },
  { value: 'br', label: 'Bottom right' }
];

const DURATIONS = [
  { value: 5, label: '5 seconds' },
  { value: 10, label: '10 seconds' },
  { value: 0, label: 'Until dismissed' }
];

const wrapDay = (m: number) => (m + 1440) % 1440;

export function PopupsPage({ prefs, update }: PageProps) {
  const pop = prefs.popups;
  const set = (patch: Partial<typeof pop>) => update((p) => ({ ...p, popups: { ...p.popups, ...patch } }));
  return (
    <div className="detail">
      <DetailHeader crumb="Notifications" title="Pop-ups & quiet hours" desc="Where alerts appear over what you're watching, and when to stay quiet." />
      <div style={{ display: 'flex', gap: 40, alignItems: 'flex-start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, flex: 'none' }}>
          <div className="tv-preview" aria-label="Preview of a pop-up on the TV">
            <div className={`tv-popup ${pop.corner}`}>
              <span className="tv-popup-thumb" />
              <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <b style={{ fontSize: 14 }}>Front door</b>
                <span style={{ fontSize: 12, opacity: 0.8 }}>Someone is at the door</span>
              </span>
            </div>
          </div>
          <Pills label="Pop-up position" options={CORNERS} value={pop.corner} onChange={(v) => set({ corner: v })} />
        </div>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 22 }}>
          <Section label="Show pop-ups for">
            <Pills label="Pop-up duration" options={DURATIONS} value={pop.seconds} onChange={(v) => set({ seconds: v })} />
          </Section>
          <Panel>
            <StepperRow
              name="Quiet from"
              value={formatMinutes(pop.quietFrom, prefs.clock.hour24)}
              onDec={() => set({ quietFrom: wrapDay(pop.quietFrom - 30) })}
              onInc={() => set({ quietFrom: wrapDay(pop.quietFrom + 30) })}
            />
            <StepperRow
              name="Until"
              value={formatMinutes(pop.quietTo, prefs.clock.hour24)}
              onDec={() => set({ quietTo: wrapDay(pop.quietTo - 30) })}
              onInc={() => set({ quietTo: wrapDay(pop.quietTo + 30) })}
            />
            <ToggleRow name="Doorbell still allowed" hint="Even during quiet hours" on={pop.bellInQuiet} onToggle={() => set({ bellInQuiet: !pop.bellInQuiet })} />
          </Panel>
        </div>
      </div>
    </div>
  );
}

const SAVERS: { value: SaverStyle; label: string }[] = [
  { value: 'house', label: 'Your house' },
  { value: 'photos', label: 'Family photos' },
  { value: 'clock', label: 'Clock only' }
];

const WAITS = [
  { value: 5, label: '5 min' },
  { value: 10, label: '10 min' },
  { value: 30, label: '30 min' }
];

/** The real screensaver for one style, shrunk to fit its choice (still: no slideshow or moving clock). */
function SaverPreview({ prefs, style }: { prefs: Prefs; style: SaverStyle }) {
  return (
    <span className="saver-prev">
      <span className="saver-prev-inner">
        <Screensaver prefs={{ ...prefs, saver: { ...prefs.saver, style } }} still />
      </span>
    </span>
  );
}

export function ScreensaverPage({ prefs, update, toggle }: PageProps) {
  const s = prefs.saver;
  const on = !!prefs.toggles.screensaver;
  const set = (patch: Partial<typeof s>) => update((p) => ({ ...p, saver: { ...p.saver, ...patch } }));
  return (
    <div className="detail">
      <DetailHeader crumb="Display" title="Screensaver" desc="What the TV shows when nobody is using it." />
      <Panel>
        <ToggleRow name="Use the screensaver" on={on} onToggle={() => toggle('screensaver')} />
      </Panel>
      <div className="d-grid" role="radiogroup" aria-label="Screensaver style" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', opacity: on ? 1 : 0.7 }}>
        {SAVERS.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={s.style === o.value}
            className={s.style === o.value ? 'd-card on' : 'd-card'}
            style={{ padding: 14, gap: 14 }}
            data-nav
            onClick={() => set({ style: o.value })}
          >
            <SaverPreview prefs={prefs} style={o.value} />
            <span style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 22, fontWeight: 600 }}>
              <span className={s.style === o.value ? 'd-radio on' : 'd-radio'} />
              {o.label}
            </span>
          </button>
        ))}
      </div>
      <Section label="Start after">
        <Pills label="Start after" options={WAITS} value={s.wait} onChange={(v) => set({ wait: v })} />
      </Section>
      <Panel>
        <ToggleRow name="Show the time" on={s.showTime} onToggle={() => set({ showTime: !s.showTime })} />
      </Panel>
    </div>
  );
}

/** What the update button says and does, for each step (src/native/update.ts). */
function updateLine(u: UpdateState): { hint: string; action?: string; run?: () => void; ready?: boolean } {
  const build = __APP_VERSION__.includes('-dev') ? 'Test build, not a release yet' : 'Release build';
  switch (u.step) {
    case 'off':
      return { hint: `${build}. Updates aren't set up for this copy (see README › Updates).` };
    case 'idle':
      return { hint: build, action: 'Check for updates', run: checkForUpdate };
    case 'checking':
      return { hint: 'Looking for a newer version…' };
    case 'current':
      return { hint: `${build}. You have the newest version.`, action: 'Check again', run: checkForUpdate };
    case 'available':
      return { hint: `Version ${u.update.version} is ready (${Math.round(u.update.size / 1e6)} MB). Your settings and photos stay.`, action: `Update to ${u.update.version}`, run: installUpdate, ready: true };
    case 'downloading':
      return { hint: `Downloading version ${u.update.version}… ${u.percent}%` };
    case 'permission':
      return { hint: 'Turn on "Allow" for Ale TV on the screen that opened, press Back, then update again.', action: `Update to ${u.update.version}`, run: installUpdate, ready: true };
    case 'error':
      return { hint: u.message, action: 'Try again', run: u.update ? installUpdate : checkForUpdate };
  }
}

function VersionPanel() {
  const u = useUpdate();
  const line = updateLine(u);
  const notes = 'update' in u && u.update && u.step !== 'error' ? u.update.notes : '';
  return (
    <div className="d-panel" style={{ gap: 18, padding: '22px 28px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 24 }}>
        <span className={line.ready ? 'empty-icon' : 'empty-icon ok'}>
          <Icon name={line.ready ? 'download' : 'check'} size={30} width={2.4} />
        </span>
        <span className="d-text" style={{ flex: 1 }}>
          <span className="d-name">Version {__APP_VERSION__}</span>
          <span className="d-hint">{line.hint}</span>
        </span>
        {line.action && (
          <Button kind={line.ready ? 'solid' : 'soft'} onClick={line.run}>
            {line.action}
          </Button>
        )}
      </div>
      {notes && <p className="d-note update-notes">{notes.replace(/^#+ .*$/gm, '').replace(/\*\*/g, '').trim()}</p>}
    </div>
  );
}

export function AboutPage({ open }: PageProps) {
  const stored: [string, string, boolean][] = [
    ['Your settings and layout', 'Widgets, clock, app order and house picture', true],
    ['Weather location', 'Only the place you picked, to fetch its forecast', true],
    ['Recommendations', 'The last ones your apps posted, so the row never goes empty', true],
    ['Accounts and passwords', 'This app never asks for them', false]
  ];
  return (
    <div className="detail">
      <DetailHeader crumb="About" title="About" desc="What this TV keeps, and which version you're running." />
      <VersionPanel />
      <Section label="Stored on this TV">
        <Panel>
          {stored.map(([name, why, yes]) => (
            <InfoRow key={name} name={name} hint={why}>
              <span className={yes ? 'd-chip' : 'd-chip muted'}>{yes ? 'On this TV' : 'Not stored'}</span>
            </InfoRow>
          ))}
        </Panel>
      </Section>
      <div className="d-actions" style={{ marginTop: 'auto' }}>
        <Button onClick={() => openTvSettings().catch(() => undefined)}>
          <Icon name="display" size={22} /> Open TV settings
        </Button>
        <span className="d-note">Picture, sound and inputs</span>
        <span style={{ marginLeft: 'auto' }}>
          <Button kind="danger" onClick={() => open('unpair')}>
            Remove everything from this TV
          </Button>
        </span>
      </div>
    </div>
  );
}
