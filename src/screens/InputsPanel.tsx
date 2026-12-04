import { useEffect, useRef } from 'react';
import { Icon } from '../components/Icon';
import { focusFirst } from '../nav/remote';
import { openInput, useInstalledApps, useTvInputs, type TvInput } from '../native/tvApps';
import './quick.css';

// In the browser (no TV underneath) a few sample inputs show what the panel looks like.
const SAMPLE: TvInput[] = [
  { id: 'hdmi1', packageName: '', label: 'HDMI 1', passthrough: true, hdmi: true },
  { id: 'hdmi2', packageName: '', label: 'HDMI 2', passthrough: true, hdmi: true },
  { id: 'pluto', packageName: 'tv.pluto.android', label: 'Pluto TV', passthrough: false, hdmi: false }
];

/** The Inputs button (and the Live TV tile): HDMI ports and the apps that have live channels. */
export function InputsPanel() {
  const ref = useRef<HTMLDivElement>(null);
  const real = useTvInputs();
  const installed = useInstalledApps();
  const inputs = real ?? SAMPLE;
  const ports = inputs.filter((i) => i.passthrough);
  const live = inputs.filter((i) => !i.passthrough);
  const iconFor = (pkg: string) => installed?.find((a) => a.packageName === pkg)?.icon;

  useEffect(() => {
    if (ref.current) focusFirst(ref.current);
  }, [real]);

  const row = (input: TvInput, hint: string) => {
    const icon = iconFor(input.packageName);
    return (
      <button key={input.id} className="quick-row link" type="button" data-nav onClick={() => openInput(input).catch(() => undefined)}>
        <span className="quick-icon">{icon ? <img src={icon} alt="" width={36} height={36} /> : <Icon name={input.hdmi ? 'hdmi' : 'liveTv'} />}</span>
        <span className="quick-text">
          <span className="quick-name">{input.label}</span>
          <span className="quick-hint">{hint}</span>
        </span>
        <Icon name="chevronRight" size={22} />
      </button>
    );
  };

  return (
    <div className="quick" ref={ref} data-nav-scope>
      <div className="quick-scrim" aria-hidden="true" />
      <aside className="quick-panel" aria-label="Live TV and inputs">
        <div className="quick-head">
          <h1>Live TV & inputs</h1>
        </div>

        {ports.length > 0 && (
          <>
            <h2 className="quick-section">Inputs</h2>
            <div className="quick-list">{ports.map((i) => row(i, i.hdmi ? 'HDMI' : 'Input'))}</div>
          </>
        )}

        {live.length > 0 && (
          <>
            {ports.length > 0 && <div className="quick-divider" />}
            <h2 className="quick-section">Live channels</h2>
            <div className="quick-list">{live.map((i) => row(i, 'Live TV from this app'))}</div>
          </>
        )}

        {real && ports.length === 0 && (
          <p className="quick-note">This Fire TV plugs into your TV, so it can't switch the TV's own inputs. Use your TV remote's Input button for those.</p>
        )}
        {real && inputs.length === 0 && <p className="quick-note">No live TV apps are installed yet.</p>}
        <p className="quick-foot">Press Back to close</p>
      </aside>
    </div>
  );
}
