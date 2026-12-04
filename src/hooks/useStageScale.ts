import { useEffect, useState } from 'react';

const W = 1920;
const H = 1080;

/**
 * Scale and centre the 1920x1080 design to fit whatever the TV actually shows.
 * Uses the *visible* area (visualViewport): Fire TV's web view lays pages out
 * 1920 wide but only shows 960x540 CSS pixels, so innerWidth alone is wrong there.
 */
export function useStageScale() {
  const [box, setBox] = useState({ scale: 1, x: 0, y: 0 });
  useEffect(() => {
    const fit = () => {
      const vv = window.visualViewport;
      const vw = vv ? Math.min(vv.width, window.innerWidth) : window.innerWidth;
      const vh = vv ? Math.min(vv.height, window.innerHeight) : window.innerHeight;
      const scale = Math.min(vw / W, vh / H);
      setBox({ scale, x: (vw - W * scale) / 2, y: (vh - H * scale) / 2 });
    };
    fit();
    window.addEventListener('resize', fit);
    window.visualViewport?.addEventListener('resize', fit);
    return () => {
      window.removeEventListener('resize', fit);
      window.visualViewport?.removeEventListener('resize', fit);
    };
  }, []);
  return box;
}
