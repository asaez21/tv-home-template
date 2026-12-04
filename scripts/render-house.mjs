// Renders the 3D house to transparent PNGs (one per view) using the real TV
// web view, so the app can show a cheap image instead of live CSS 3D.
//
// The app must be showing the live model: open it with ?live in the URL, or
// set a non-default glow first. Needs web debugging and a forwarded port:
//   adb forward tcp:9222 localabstract:webview_devtools_remote_$(adb shell pidof com.tvhome.app)
//   node scripts/render-house.mjs
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'assets');
const VIEWS = { overhead: '-42deg', angled: '-24deg', top: '-80deg' };

const pages = await (await fetch('http://localhost:9222/json')).json();
const ws = new WebSocket(pages[0].webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let next = 1;
const waiting = new Map();
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data);
  if (waiting.has(msg.id)) {
    waiting.get(msg.id)(msg);
    waiting.delete(msg.id);
  }
};
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const id = next++;
    waiting.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
const run = (expression) => send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });

// Only the house, on a transparent page, no fade (the app applies the fade).
await run(`(() => {
  const s = document.createElement('style');
  s.id = 'render-house';
  s.textContent = 'html,body,#root,.stage{background:transparent !important} .stage *{visibility:hidden !important} .house, .house *{visibility:visible !important} .house{-webkit-mask-image:none !important;mask-image:none !important} .scene{transition:none !important;animation:none !important}';
  document.head.appendChild(s);
  const h = document.querySelector('.house');
  h.style.setProperty('--glow', '#FFC56B');
})()`);
await send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });

for (const [view, tilt] of Object.entries(VIEWS)) {
  await run(`document.querySelector('.house').style.setProperty('--tilt', '${tilt}'); new Promise(r => setTimeout(r, 800))`);
  const shot = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  const file = join(OUT, `house-${view}.png`);
  writeFileSync(file, Buffer.from(shot.result.data, 'base64'));
  console.log('wrote', file);
}

// put the page back the way it was
await run(`document.getElementById('render-house')?.remove(); const h = document.querySelector('.house'); h.style.removeProperty('--tilt'); h.style.removeProperty('--glow');`);
await send('Emulation.setDefaultBackgroundColorOverride', {});
ws.close();
