import { useEffect, useState } from 'react';
import type { Photo } from '../native/tvApps';
import './photoBackdrop.css';

interface Props {
  photos: Photo[];
  /** One full-screen photo (Wallpaper), or all of them taking turns (Photo reel). */
  wallpaper?: string;
  seconds?: number;
  /** Small, still version for the settings preview. */
  still?: boolean;
}

/**
 * Your photos behind the clock and apps. Each photo is two layers (tools/photo_pop.swift): a
 * blurred, darkened background and the people cut out on top. The two drift slowly in opposite
 * directions, so the people look like they stand in front of the background.
 */
export function PhotoBackdrop({ photos, wallpaper, seconds = 30, still = false }: Props) {
  const reel = wallpaper === undefined;
  const list = reel ? photos : photos.filter((p) => p.name === wallpaper).slice(0, 1);
  // `turn` counts photo changes: it keys each slide, so the one leaving keeps playing smoothly
  const [turn, setTurn] = useState(0);
  const [leaving, setLeaving] = useState<number | null>(null);

  useEffect(() => {
    if (!reel || still || list.length < 2) return;
    const t = window.setInterval(() => {
      setTurn((n) => {
        setLeaving(n);
        return n + 1;
      });
    }, seconds * 1000);
    return () => window.clearInterval(t);
  }, [reel, still, list.length, seconds]);

  // the old photo stays until the new one has come in (see .pb-slide.in / .out)
  useEffect(() => {
    if (leaving === null) return;
    const t = window.setTimeout(() => setLeaving(null), CHANGE_MS);
    return () => window.clearTimeout(t);
  }, [leaving]);

  if (!list.length) return null;
  const at = (n: number) => list[n % list.length];
  const style = { '--drift': `${reel ? seconds + 2 : 40}s` } as React.CSSProperties;
  return (
    <figure className={`photo-bd${still ? ' still' : ''}${reel ? ' reel' : ' wall'}`} style={style} role="img" aria-label="Your photos">
      {leaving !== null && <Slide key={leaving} photo={at(leaving)} state="out" />}
      <Slide key={turn} photo={at(turn)} state={turn > 0 ? 'in' : undefined} />
    </figure>
  );
}

/** How long a photo change takes (matches .pb-slide.in in photoBackdrop.css). */
const CHANGE_MS = 2200;

function Slide({ photo, state }: { photo: Photo; state?: 'in' | 'out' }) {
  // the people wait for the room behind them, so they never show on black for a moment
  const [bgReady, setBgReady] = useState(false);
  return (
    <div className={state ? `pb-slide ${state}` : 'pb-slide'}>
      <img className="pb-bg" src={photo.bg} alt="" decoding="async" onLoad={() => setBgReady(true)} />
      {/* hidden, not left out: both layers must start moving at the same moment to stay lined up */}
      {photo.subject && <img className="pb-fg" src={photo.subject} alt="" decoding="async" style={bgReady ? undefined : { visibility: 'hidden' }} />}
    </div>
  );
}
