import type { CSSProperties } from 'react';
import homeRain from '@house/home-rain.webp';
import homeSnow from '@house/home-snow.webp';
import homeSunny from '@house/home-sunny.webp';
import angledImg from '../assets/house-angled.png';
import houseMarkup from '../assets/house.html?raw';
import overheadImg from '../assets/house-overhead.png';
import topImg from '../assets/house-top.png';
import type { WeatherKind } from '../data/weather';
import { useHousePictures } from '../native/tvApps';
import type { HouseSky, HouseView } from '../state/prefs';
import { WeatherFx } from './WeatherFx';
import './house.css';

// Static, bundled markup (our own file), so injecting it is safe.
const markup = { __html: houseMarkup };

const TILT: Record<Exclude<HouseView, 'mine'>, string> = {
  overhead: '-42deg',
  angled: '-24deg',
  top: '-80deg'
};

/**
 * Pre-rendered pictures of the same 3D scene (scripts/render-house.mjs).
 * A flat picture is far cheaper than ~240 live 3D pieces: on a Fire TV Stick
 * the live version runs at ~10 fps, the picture keeps the UI smooth.
 * Re-render them whenever scripts/house_model.py changes.
 */
const IMAGES: Record<Exclude<HouseView, 'mine'>, string> = { overhead: overheadImg, angled: angledImg, top: topImg };
const RENDERED_GLOW = '#FFC56B';

/**
 * "My house": photoreal pictures of the owner's real house, one per kind of weather, made with
 * Google's image AI (Gemini) from photos of the house and placed for the screen with
 * blender/ai_realism.py --wide and blender/finish.py --wide. The app ships with a sample house;
 * yours go on the TV with scripts/house.sh (and are built in for the browser preview).
 */
export type Mood = Exclude<HouseSky, 'auto'>;
const MINE: Record<Mood, string> = { sunny: homeSunny, rain: homeRain, snow: homeSnow };

export function moodFor(kind: WeatherKind | undefined): Mood {
  if (kind === 'snow') return 'snow';
  if (kind === 'rain' || kind === 'drizzle' || kind === 'storm') return 'rain';
  return 'sunny';
}

interface Props {
  glow?: string;
  spin?: boolean;
  view?: HouseView;
  fade?: boolean;
  /** Draw at the top-left of its parent (settings preview) instead of the home-screen corner. */
  inline?: boolean;
  /** Always draw the live 3D model (e.g. to re-render the pictures). */
  live?: boolean;
  /** For "My house": the weather right now, and whether to follow it. */
  kind?: WeatherKind;
  sky?: HouseSky;
  /** Falling rain or snow on top (off in small previews). */
  fx?: boolean;
}

export function House({ glow = RENDERED_GLOW, spin = false, view = 'overhead', fade = true, inline = false, live = false, kind, sky = 'auto', fx = true }: Props) {
  // your own pictures on the TV (scripts/house.sh) win over the ones built into the app
  const onTv = useHousePictures();
  const cls = ['house', fade ? 'fade' : '', inline ? 'inline' : ''].filter(Boolean).join(' ');
  if (view === 'mine') {
    const mood = sky === 'auto' ? moodFor(kind) : sky;
    return (
      <figure className={`${cls} mine ${mood}`} role="img" aria-label="Your home">
        {onTv !== undefined && <img className="house-img" src={(onTv ?? MINE)[mood]} alt="" decoding="async" />}
        {fx && mood !== 'sunny' && <WeatherFx kind={mood} heavy={kind === 'storm'} />}
      </figure>
    );
  }
  // Turning and custom window colours need the live model; everything else uses the picture.
  const usePicture = !live && !spin && glow.toUpperCase() === RENDERED_GLOW;
  return (
    <figure className={cls} role="img" aria-label="Overhead view of your home" style={{ '--glow': glow, '--tilt': TILT[view] } as CSSProperties}>
      {usePicture ? (
        <img className="house-img" src={IMAGES[view]} alt="" decoding="async" />
      ) : (
        <>
          <div className="house-shadow" />
          <div className={spin ? 'scene spin' : 'scene'} dangerouslySetInnerHTML={markup} />
        </>
      )}
    </figure>
  );
}
