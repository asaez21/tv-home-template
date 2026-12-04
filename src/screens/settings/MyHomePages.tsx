import { useEffect, useRef, useState } from 'react';
import { House } from '../../components/House';
import { PhotoBackdrop } from '../../components/PhotoBackdrop';
import { isNativeTv, removePhoto, startPhotoUpload, stopPhotoUpload, usePhotos, type PhotoKind } from '../../native/tvApps';
import { Icon } from '../../components/Icon';
import { ROOMS } from '../../data/home';
import type { Backdrop, HouseSky } from '../../state/prefs';
import type { PageProps } from './types';
import { Button, DetailHeader, Panel, Pills, QrCode, QrSpot, Section, ToggleRow } from './ui';

const SKIES: { value: HouseSky; label: string }[] = [
  { value: 'auto', label: 'Same as outside' },
  { value: 'sunny', label: 'Sunny' },
  { value: 'rain', label: 'Rainy' },
  { value: 'snow', label: 'Snowy' }
];

export function HousePage(props: PageProps) {
  return (
    <div className="detail">
      <DetailHeader crumb="Appearance" title="House picture" desc="The picture of your home behind the clock and apps." />
      <HouseOptions {...props} />
    </div>
  );
}

const BACKDROPS: { value: Backdrop; label: string }[] = [
  { value: 'house', label: 'House' },
  { value: 'reel', label: 'Photo reel' },
  { value: 'wallpaper', label: 'Wallpaper' }
];

const REEL_SECONDS: { value: number; label: string }[] = [
  { value: 15, label: '15 sec' },
  { value: 30, label: '30 sec' },
  { value: 60, label: '1 min' },
  { value: 300, label: '5 min' }
];

/** Appearance: what's behind the clock and apps (on the Appearance section itself and on its page). */
export function HouseOptions({ prefs, update, open }: Pick<PageProps, 'prefs' | 'update'> & { open?: PageProps['open'] }) {
  const h = prefs.house;
  const set = (patch: Partial<typeof h>) => update((p) => ({ ...p, house: { ...p.house, ...patch } }));
  const all = usePhotos();
  const photos = h.backdrop === 'wallpaper' ? all.wallpapers : all.reel;
  const wallpaper = photos.some((p) => p.name === h.wallpaper) ? h.wallpaper : photos[0]?.name;
  const onPhoto = h.backdrop !== 'house';
  return (
    <div style={{ display: 'flex', gap: 32, alignItems: 'flex-start' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16, width: 560, flex: 'none' }}>
        <div className="house-preview" aria-hidden="true">
          {onPhoto ? (
            photos.length ? (
              <div className="photo-preview-inner">
                <PhotoBackdrop photos={photos} wallpaper={h.backdrop === 'wallpaper' ? wallpaper : undefined} seconds={8} />
              </div>
            ) : (
              <div className="photo-preview-empty">
                <Icon name="plus" size={40} />
                <span>No photos on this TV yet</span>
              </div>
            )
          ) : (
            <div className="house-preview-inner">
              <House inline view="mine" fade={h.fade} sky={h.sky} fx={false} />
            </div>
          )}
          <span className="house-preview-tag">{h.backdrop === 'house' ? 'Your house' : h.backdrop === 'reel' ? `Photo reel · ${photos.length} of 10` : 'Wallpaper'}</span>
        </div>
      </div>

      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 22 }}>
        <Section label="Behind the clock and apps">
          <Pills label="Behind the clock and apps" options={BACKDROPS} value={h.backdrop} onChange={(v) => set({ backdrop: v })} />
        </Section>

        {h.backdrop === 'house' && (
          <>
            <Section label="Weather around the house">
              <Pills label="Weather around the house" options={SKIES} value={h.sky} onChange={(v) => set({ sky: v })} />
            </Section>
            <Panel>
              <ToggleRow name="Fade into the background" hint="Soft edges behind the apps" on={h.fade} onToggle={() => set({ fade: !h.fade })} />
            </Panel>
          </>
        )}

        {h.backdrop === 'reel' && photos.length > 0 && (
          <Section label="Next photo every">
            <Pills label="Next photo every" options={REEL_SECONDS} value={h.reelSeconds} onChange={(v) => set({ reelSeconds: v })} />
          </Section>
        )}

        {h.backdrop === 'wallpaper' && photos.length > 0 && (
          <Section label="Pick a photo">
            <div className="photo-picks">
              {photos.map((p) => (
                <button
                  key={p.name}
                  type="button"
                  className={p.name === wallpaper ? 'photo-pick on' : 'photo-pick'}
                  data-nav
                  aria-pressed={p.name === wallpaper}
                  aria-label={p.name}
                  onClick={() => set({ wallpaper: p.name })}
                >
                  <img src={p.bg} alt="" decoding="async" />
                  {p.subject && <img src={p.subject} alt="" decoding="async" />}
                </button>
              ))}
            </div>
          </Section>
        )}

        {onPhoto && (
          <>
            {open && (
              <div style={{ display: 'flex', gap: 14 }}>
                <Button kind={photos.length ? 'soft' : 'solid'} onClick={() => open('photos', h.backdrop)}>
                  <Icon name="phone" size={24} />
                  {photos.length ? 'Add or remove photos' : 'Add photos from your phone'}
                </Button>
              </div>
            )}
            <p className="d-note">
              {photos.length
                ? h.backdrop === 'wallpaper'
                  ? 'Fills the whole screen, a little darker behind the clock and apps.'
                  : 'Up to 10 photos, fitted next to the clock.'
                : 'Scan a code with your phone and pick pictures. They come straight here over your Wi-Fi.'}
            </p>
          </>
        )}
      </div>
    </div>
  );
}

/** Add photos: a phone on the same Wi-Fi scans the code and sends pictures (PhotoInbox.java). */
export function PhotosPage({ back, arg }: PageProps) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { reel, wallpapers } = usePhotos();
  const [asking, setAsking] = useState<string | null>(null); // the photo waiting for a second press to go
  // Phone pictures are named phone-yyyyMMdd-HHmmss-SSS (TV's local time), so newer names sort later.
  const since = useRef(`phone-${stamp(new Date())}`);

  useEffect(() => {
    let alive = true;
    if (!isNativeTv) {
      setUrl('http://192.168.1.20:8790/?c=PREVIEW0');
      return;
    }
    startPhotoUpload()
      .then((u) => alive && setUrl(u))
      .catch((e: unknown) => alive && setError(e instanceof Error && e.message ? e.message : 'Couldn’t start'));
    return () => {
      alive = false;
      stopPhotoUpload();
    };
  }, []);

  const all = [...reel.map((p) => ({ ...p, kind: 'reel' as PhotoKind })), ...wallpapers.map((p) => ({ ...p, kind: 'wallpaper' as PhotoKind }))];
  const key = (p: { kind: PhotoKind; name: string }) => `${p.kind}/${p.name}`;
  const received = all.filter((p) => p.name.startsWith('phone-') && p.name >= since.current).length;
  const first: PhotoKind = arg === 'wallpaper' ? 'wallpaper' : 'reel';
  const groups: { kind: PhotoKind; label: string; items: typeof all }[] = [
    { kind: 'reel' as PhotoKind, label: `Photo reel · ${reel.length} of 10`, items: all.filter((p) => p.kind === 'reel') },
    { kind: 'wallpaper' as PhotoKind, label: `Wallpapers · ${wallpapers.length} of 10`, items: all.filter((p) => p.kind === 'wallpaper') }
  ].sort((a, b) => (a.kind === first ? -1 : b.kind === first ? 1 : 0));

  return (
    <div className="detail">
      <DetailHeader crumb="Appearance" title="Add photos" desc="Scan the code with your phone's camera, then pick pictures. Your phone needs to be on the same Wi-Fi as the TV." />
      <div style={{ display: 'flex', gap: 56, alignItems: 'flex-start', minHeight: 0 }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16, flex: 'none' }}>
          {url ? <QrCode value={url} size={300} /> : <QrSpot size={300} />}
          <span className="d-note" style={{ maxWidth: 300, textAlign: 'center', overflowWrap: 'anywhere' }}>
            {error ? error : url ? (isNativeTv ? url.replace(/^https?:\/\//, '') : 'Only works on the TV itself') : 'Starting…'}
          </span>
        </div>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 22 }}>
          {groups.map((g) => (
            <Section key={g.kind} label={g.label}>
              {g.items.length ? (
                <div className="photo-picks">
                  {g.items.map((p) => {
                    const k = key(p);
                    return (
                      <button
                        key={k}
                        type="button"
                        className={asking === k ? 'photo-pick asking' : 'photo-pick'}
                        data-nav
                        aria-label={asking === k ? `Remove ${p.name}` : p.name}
                        onBlur={() => setAsking((a) => (a === k ? null : a))}
                        onClick={() => {
                          if (asking !== k) return setAsking(k);
                          setAsking(null);
                          removePhoto(p.kind, p.name).catch(() => undefined);
                        }}
                      >
                        <img src={p.bg} alt="" decoding="async" />
                        {p.subject && <img src={p.subject} alt="" decoding="async" />}
                        {asking === k && <span className="photo-pick-ask">Press OK again to remove</span>}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="d-note">None yet</p>
              )}
            </Section>
          ))}
          <p className="d-note">Select a photo to remove it. Adding an 11th replaces the oldest.</p>
        </div>
      </div>
      <div className="d-panel" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: '20px 28px', marginTop: 'auto' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 22 }}>
          {received ? <Icon name="check" size={26} /> : <span className="pulse-dot" />}
          {received ? `Got ${received} photo${received === 1 ? '' : 's'}. Send more, or press Done.` : 'Waiting for your phone…'}
        </span>
        <Button autoFocus kind={received ? 'solid' : 'soft'} onClick={back}>
          Done
        </Button>
      </div>
    </div>
  );
}

function stamp(d: Date): string {
  const two = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}-000`;
}

export function RescanPage({ back }: PageProps) {
  const steps = [
    ['Scan the code with your phone', 'It opens the phone app and links it to this TV.'],
    ['Capture your home', 'Walk slowly around the outside, or upload drone photos for the overhead view.'],
    ['We clean it up and send it here', 'Usually ready in about 20 minutes. Your current image stays until then.']
  ];
  return (
    <div className="detail">
      <DetailHeader crumb="My home › House image" title="Re-scan your house" desc="Use your phone to capture your home. It shows up here when it's ready." />
      <div style={{ display: 'flex', gap: 56, alignItems: 'center' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
          <QrSpot size={300} />
          <span className="d-note">The phone app isn't available yet</span>
        </div>
        <ol className="steps">
          {steps.map(([title, text], i) => (
            <li key={title}>
              <span className={i === 0 ? 'step-num on' : 'step-num'}>{i + 1}</span>
              <span className="d-text">
                <span className="d-name">{title}</span>
                <span className="d-hint">{text}</span>
              </span>
            </li>
          ))}
        </ol>
      </div>
      <div className="d-panel" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: '20px 28px', marginTop: 'auto' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 22 }}>
          <span className="pulse-dot" />
          Waiting for your phone…
        </span>
        <Button autoFocus onClick={back}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

export function RoomsPage(_: PageProps) {
  const [sel, setSel] = useState(0);
  return (
    <div className="detail">
      <DetailHeader crumb="My home" title="Rooms" desc="Group devices by room so widgets and controls make sense." />
      <div className="d-grid" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
        {ROOMS.map((r, i) => (
          <button
            key={r.name}
            type="button"
            className={sel === i ? 'd-card on' : 'd-card'}
            style={{ height: 190 }}
            data-nav
            data-autofocus={i === 0 ? '' : undefined}
            aria-pressed={sel === i}
            onClick={() => setSel(i)}
          >
            <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
              <span className="d-card-title">{r.name}</span>
              {r.here && <span className="d-chip" style={{ fontSize: 15, padding: '4px 10px' }}>This TV</span>}
            </span>
            <span className="d-chips">
              {r.devices.map((d) => (
                <span key={d} className="d-chip" style={{ fontSize: 16, padding: '6px 12px' }}>
                  {d}
                </span>
              ))}
            </span>
          </button>
        ))}
        <button type="button" className="d-card add-card" style={{ height: 190 }} data-nav>
          <Icon name="plus" size={36} />
          <span className="d-card-title">Add a room</span>
        </button>
      </div>
      <p className="d-note">Renaming rooms and moving devices will use the phone app, since typing on a TV remote is slow.</p>
    </div>
  );
}
