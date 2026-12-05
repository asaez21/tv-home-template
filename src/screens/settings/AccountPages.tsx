import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../components/Icon';
import { AVATAR_COLORS, DEVICE_KINDS } from '../../data/home';
import { focusFirst } from '../../nav/remote';
import { formatMinutes, newPairCode, type Profile } from '../../state/prefs';
import type { PageProps } from './types';
import { Button, DetailHeader, InfoRow, Panel, QrCode, QrSpot, Section, StepperRow, ToggleRow } from './ui';
import { accountsFor, disconnectAccount, startConnect, stopConnect, useConnections } from '../../native/connections';
import { isNativeTv, type ConnectedAccount } from '../../native/tvApps';

/** The accounts connected for one kind of device, each with Disconnect. */
export function AccountList({ accounts }: { accounts: ConnectedAccount[] }) {
  return (
    <Panel>
      {accounts.map((a) => (
        <InfoRow key={a.id} name={a.brandName} hint={a.label}>
          <Button onClick={() => disconnectAccount(a.id)}>
            <Icon name="unlink" size={20} />
            Disconnect
          </Button>
        </InfoRow>
      ))}
    </Panel>
  );
}

export function DevicePage({ arg, open }: PageProps) {
  const kind = DEVICE_KINDS.find((k) => k.id === arg) ?? DEVICE_KINDS[0];
  const accounts = accountsFor(useConnections(), kind.id);
  if (accounts.length)
    return (
      <div className="detail">
        <DetailHeader crumb="Widgets" title={kind.name} desc={`${accounts.length} connected. ${kind.examples}.`} />
        <Section label="Connected">
          <AccountList accounts={accounts} />
        </Section>
        <div className="d-actions">
          <Button onClick={() => open('addDevice', kind.id)}>
            <Icon name="plus" size={22} />
            Connect another
          </Button>
        </div>
      </div>
    );
  return (
    <div className="detail">
      <DetailHeader crumb="Widgets" title={kind.name} desc={`Nothing connected yet. ${kind.examples}.`} />
      <div className="empty-state">
        <span className="empty-icon">
          <Icon name={kind.icon} size={56} width={1.6} />
        </span>
        <span className="d-name">No {kind.name.toLowerCase()} connected</span>
        <span className="d-hint">Connect an account to show it on your home screen.</span>
        <div className="d-actions" style={{ marginTop: 12 }}>
          <Button kind="solid" autoFocus onClick={() => open('addDevice', kind.id)}>
            <Icon name="plus" size={22} />
            Connect {kind.name.toLowerCase()}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function AddDevicePage({ arg }: PageProps) {
  const [sel, setSel] = useState(() => Math.max(0, DEVICE_KINDS.findIndex((k) => k.id === arg)));
  const kind = DEVICE_KINDS[sel];
  const accounts = accountsFor(useConnections(), kind.id);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState('');

  // the phone page for the chosen kind (same little server as Add photos); closed when you leave
  useEffect(() => {
    let alive = true;
    setError('');
    if (!isNativeTv) {
      setUrl(`http://192.168.1.20:8790/connect?c=PREVIEW0&k=${kind.id}`);
      return;
    }
    startConnect(kind.id)
      .then((u) => alive && setUrl(u))
      .catch((e: unknown) => alive && setError(e instanceof Error && e.message ? e.message : 'Couldn’t start'));
    return () => {
      alive = false;
    };
  }, [kind.id]);
  useEffect(() => () => stopConnect(), []);

  return (
    <div className="detail">
      <DetailHeader crumb="Widgets" title="Add a device" desc="Choose what to connect. You'll sign in on your phone, not with the remote." />
      <div className="d-grid" role="radiogroup" aria-label="Device type" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 16 }}>
        {DEVICE_KINDS.map((k, i) => (
          <button
            key={k.id}
            type="button"
            role="radio"
            aria-checked={sel === i}
            className={sel === i ? 'd-card on' : 'd-card'}
            style={{ height: 104, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: 16 }}
            data-nav
            data-autofocus={sel === i ? '' : undefined}
            onClick={() => setSel(i)}
          >
            <Icon name={k.icon} size={32} width={1.8} />
            <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span className="d-card-title" style={{ fontSize: 21 }}>{k.name}</span>
              <span className="d-card-sub" style={{ fontSize: 16 }}>{k.examples}</span>
            </span>
          </button>
        ))}
      </div>
      <div className="d-panel" style={{ flexDirection: 'row', alignItems: 'center', gap: 40, padding: '24px 32px' }}>
        {url ? <QrCode value={url} size={200} /> : <QrSpot size={200} />}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <span style={{ fontSize: 34, fontWeight: 500 }}>Connect {kind.name.toLowerCase()}</span>
          <span className="d-hint" style={{ fontSize: 21, maxWidth: 640 }}>
            {error
              ? `Couldn't open the phone page: ${error}. The TV needs to be on Wi-Fi.`
              : `Scan the code with your phone, pick your brand and sign in. It appears here when you're done. Your phone needs to be on the same Wi-Fi as the TV.`}
          </span>
          <span className="d-hint" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Icon name="lock" size={20} /> Your password is used once to sign in and is never saved on the TV.
          </span>
        </div>
      </div>
      {accounts.length > 0 && (
        <Section label={`Connected · ${accounts.length}`}>
          <AccountList accounts={accounts} />
        </Section>
      )}
    </div>
  );
}

export function PairingPage({ prefs, update, open }: PageProps) {
  const code = prefs.pairCode;
  return (
    <div className="detail">
      <DetailHeader
        crumb="Account"
        title="Connect to your account"
        desc="Sign in with your phone. This TV then loads your house, devices and settings."
      />
      <div className="d-panel" style={{ flexDirection: 'row', alignItems: 'center', gap: 48, padding: '28px 36px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, flex: 1 }}>
          <span style={{ fontSize: 22, color: 'var(--muted2)' }}>
            On your phone, go to <b style={{ color: 'var(--ink)' }}>[yourapp].com/tv</b> and enter:
          </span>
          <span className="pair-code" aria-label={`Connection code ${code.split('').join(' ')}`}>
            {code.split('').map((ch, i) => (
              <span key={i} className={i === 3 ? 'pair-char gap' : 'pair-char'}>
                {ch}
              </span>
            ))}
          </span>
          <div className="d-actions">
            <Button autoFocus onClick={() => update((p) => ({ ...p, pairCode: newPairCode() }))}>
              <Icon name="refresh" size={22} /> Get a new code
            </Button>
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
          <QrSpot size={200} />
          <span className="d-note">Or scan to open it</span>
        </div>
      </div>
      <Section label="This TV">
        <Panel>
          <InfoRow name="Account">
            <span className="d-value">Not connected</span>
          </InfoRow>
          <InfoRow name="TV name" hint="Shown in your account">
            <span className="d-value">{prefs.tvName}</span>
          </InfoRow>
          <button type="button" className="d-row" data-nav onClick={() => open('unpair')}>
            <span className="d-text">
              <span className="d-name danger">Disconnect this TV</span>
              <span className="d-hint">Removes your home and settings from this TV</span>
            </span>
          </button>
        </Panel>
      </Section>
    </div>
  );
}

/** Confirmation over the current page. The safe choice has focus. */
export function UnpairDialog({ prefs, back, reset }: PageProps) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) focusFirst(ref.current);
  }, []);
  return (
    <div className="d-modal" ref={ref} data-nav-scope role="alertdialog" aria-labelledby="unpair-title" aria-describedby="unpair-desc">
      <div className="d-dialog">
        <span className="empty-icon danger">
          <Icon name="unlink" size={36} width={1.8} />
        </span>
        <h2 id="unpair-title">Disconnect this TV?</h2>
        <p id="unpair-desc">
          Your house image, widgets and settings will be removed from <b style={{ color: 'var(--ink)' }}>{prefs.tvName}</b>. Your account
          keeps everything, so you can connect again any time.
        </p>
        <div className="d-actions" style={{ marginTop: 10 }}>
          <Button kind="solid" autoFocus onClick={back}>
            Stay connected
          </Button>
          <Button kind="danger" onClick={reset}>
            Disconnect
          </Button>
        </div>
      </div>
    </div>
  );
}

export function ProfilesPage({ prefs, update }: PageProps) {
  const [sel, setSel] = useState(0);
  const people = prefs.profiles;
  const cur = people[Math.min(sel, people.length - 1)];

  const patch = (id: string, change: Partial<Profile>) =>
    update((p) => ({ ...p, profiles: p.profiles.map((x) => (x.id === id ? { ...x, ...change } : x)) }));

  const add = () =>
    update((p) => {
      if (p.profiles.length >= 6) return p;
      const n = p.profiles.length + 1;
      const profile: Profile = { id: `p${Date.now()}`, name: `Person ${n}`, kid: false, limitMin: 120, bedtime: 20 * 60 + 30 };
      return { ...p, profiles: [...p.profiles, profile] };
    });

  const remove = (id: string) => {
    update((p) => ({ ...p, profiles: p.profiles.filter((x) => x.id !== id) }));
    setSel(0);
  };

  return (
    <div className="detail">
      <DetailHeader crumb="People" title="Profiles" desc="Everyone gets their own apps and widgets. Kids get limits." />
      <div style={{ display: 'flex', gap: 24 }}>
        {people.map((person, i) => (
          <button
            key={person.id}
            type="button"
            className="avatar-btn"
            data-nav
            data-autofocus={i === 0 ? '' : undefined}
            aria-pressed={cur.id === person.id}
            onClick={() => setSel(i)}
            onFocus={() => setSel(i)}
          >
            <span className={cur.id === person.id ? 'avatar on' : 'avatar'} style={{ background: AVATAR_COLORS[i % AVATAR_COLORS.length] }}>
              {person.name[0]}
            </span>
            <span className="d-name" style={{ fontSize: 22 }}>{person.name}</span>
            <span className="d-hint">{i === 0 ? 'Owner' : person.kid ? 'Kid' : 'Adult'}</span>
          </button>
        ))}
        {people.length < 6 && (
          <button type="button" className="avatar-btn" data-nav onClick={add}>
            <span className="avatar add">
              <Icon name="plus" size={40} />
            </span>
            <span className="d-name" style={{ fontSize: 22 }}>Add person</span>
          </button>
        )}
      </div>

      <Section label={`${cur.name}'s settings`}>
        <Panel>
          {sel !== 0 && <ToggleRow name="Kid profile" hint="Turns on screen time and bedtime limits" on={cur.kid} onToggle={() => patch(cur.id, { kid: !cur.kid })} />}
          {cur.kid ? (
            <>
              <StepperRow
                name="Screen time on school days"
                value={`${Math.floor(cur.limitMin / 60)} h${cur.limitMin % 60 ? ` ${cur.limitMin % 60} min` : ''}`}
                onDec={() => patch(cur.id, { limitMin: Math.max(30, cur.limitMin - 30) })}
                onInc={() => patch(cur.id, { limitMin: Math.min(360, cur.limitMin + 30) })}
              />
              <StepperRow
                name="Bedtime"
                hint="The TV shows a goodnight screen"
                value={formatMinutes(cur.bedtime)}
                onDec={() => patch(cur.id, { bedtime: Math.max(18 * 60, cur.bedtime - 15) })}
                onInc={() => patch(cur.id, { bedtime: Math.min(23 * 60, cur.bedtime + 15) })}
              />
            </>
          ) : (
            <InfoRow name="Can change settings" hint={sel === 0 ? 'The owner always can' : undefined}>
              <span className="d-value">Yes</span>
            </InfoRow>
          )}
          {sel !== 0 && (
            <button type="button" className="d-row" data-nav onClick={() => remove(cur.id)}>
              <span className="d-name danger">Remove {cur.name}</span>
            </button>
          )}
        </Panel>
      </Section>
    </div>
  );
}
