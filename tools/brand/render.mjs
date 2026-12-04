// Renders tools/brand/logo.html into the Android pictures listed in tools/brand/assets.txt
// (kind, path under android/app/src/main/res, width, height). Needs Google Chrome.
//   node tools/brand/render.mjs
import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
const HTML = resolve("tools/brand/logo.html"), LIST = "tools/brand/assets.txt", OUT = "android/app/src/main/res";
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--remote-debugging-port=9445', `--user-data-dir=${mkdtempSync('/tmp/chr')}`, '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pages;
for (let i = 0; i < 40; i++) { try { pages = await (await fetch('http://127.0.0.1:9445/json')).json(); break; } catch { await sleep(250); } }
const ws = new WebSocket(pages.find((p) => p.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const wait = new Map();
ws.onmessage = (m) => { const j = JSON.parse(m.data); wait.get(j.id)?.(j.result); };
const send = (method, params = {}) => new Promise((r) => { const n = ++id; wait.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
await send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
for (const line of readFileSync(LIST, 'utf8').trim().split('\n')) {
  const [kind, path, w, h] = line.trim().split(/\s+/);
  await send('Emulation.setDeviceMetricsOverride', { width: +w, height: +h, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `file://${HTML}?kind=${kind}` });
  await sleep(500);
  const r = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: +w, height: +h, scale: 1 } });
  mkdirSync(dirname(`${OUT}/${path}`), { recursive: true });
  writeFileSync(`${OUT}/${path}`, Buffer.from(r.data, 'base64'));
}
console.log('rendered');
chrome.kill(); process.exit(0);
