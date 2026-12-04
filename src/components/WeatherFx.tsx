import { useMemo, type CSSProperties } from 'react';
import './weatherFx.css';

// Falling rain or snow over the house. Each layer is one tile of drops (a small bitmap)
// that slides down forever: a transform animation, so it costs the TV almost nothing.

const TILE = 480;

function rnd(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

type Draw = (g: CanvasRenderingContext2D) => void;

function rainDrops(seed: number, count: number, len: number, opacity: number): Draw {
  return (g) => {
    const r = rnd(seed);
    g.strokeStyle = `rgba(200,225,255,${opacity})`;
    g.lineWidth = 1.5;
    g.lineCap = 'round';
    g.beginPath();
    for (let i = 0; i < count; i++) {
      const x = r() * TILE, y = r() * TILE;
      const l = len * (0.7 + r() * 0.6);
      // only slightly slanted: the layer falls straight down
      g.moveTo(x, y);
      g.lineTo(x - l * 0.08, y + l);
    }
    g.stroke();
  };
}

function snowFlakes(seed: number, count: number, size: number, opacity: number): Draw {
  return (g) => {
    const r = rnd(seed);
    g.fillStyle = `rgba(255,255,255,${opacity})`;
    for (let i = 0; i < count; i++) {
      const x = r() * TILE, y = r() * TILE;
      g.beginPath();
      g.arc(x, y, size * (0.6 + r() * 0.8), 0, Math.PI * 2);
      g.fill();
    }
  };
}

/** Draw the drops once into a plain bitmap (PNG). An SVG background is slow for the Fire TV to
 *  redraw, and it redraws the layer every time the falling loop starts over: a visible stall. */
function tile(draws: Draw[]): string {
  const c = document.createElement('canvas');
  c.width = c.height = TILE;
  const g = c.getContext('2d');
  if (g) draws.forEach((d) => d(g));
  return `url(${c.toDataURL('image/png')})`;
}

/** `full`: cover the whole screen, on top of the rows (home screen); otherwise just the house corner. */
export function WeatherFx({ kind, heavy = false, full = false }: { kind: 'rain' | 'snow'; heavy?: boolean; full?: boolean }) {
  const layers = useMemo(() => {
    if (kind === 'rain')
      // one layer, as many drops as there are snowflakes (75 a tile; a storm gets more)
      return [{ img: tile([rainDrops(11, heavy ? 70 : 45, 15, 0.25), rainDrops(23, heavy ? 50 : 30, 24, 0.4)]), speed: 9 }];
    // one layer: each layer is a screen-sized GPU texture kept moving all the time, and the
    // Fire TV only has 1 GB of memory (small, medium and big flakes all fall together)
    return [{ img: tile([snowFlakes(5, 40, 1.1, 0.7), snowFlakes(9, 24, 1.6, 0.85), snowFlakes(17, 11, 2.3, 0.9)]), speed: 9 }];
  }, [kind, heavy]);
  return (
    <div className={`wfx ${kind}${full ? ' full' : ''}`} aria-hidden="true">
      {layers.map((l, i) => (
        <div key={i} className="wfx-layer" style={{ backgroundImage: l.img, '--speed': `${l.speed}s` } as CSSProperties} />
      ))}
    </div>
  );
}
