import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

// Development only: lets the browser preview read the free feeds the widgets use
// (on the TV the app fetches them natively, see src/data/http.ts).
const PROXY_HOSTS = ['api.github.com', 'news.google.com', 'feeds.bbci.co.uk', 'feeds.npr.org', 'site.api.espn.com', 'query1.finance.yahoo.com'];

function feedProxy(): Plugin {
  return {
    name: 'feed-proxy',
    configureServer(server) {
      server.middlewares.use('/__proxy', async (req, res) => {
        try {
          const target = new URL(new URL(req.url ?? '', 'http://x').searchParams.get('url') ?? '');
          if (target.protocol !== 'https:' || !PROXY_HOSTS.includes(target.hostname)) {
            res.statusCode = 403;
            res.end('host not allowed');
            return;
          }
          const r = await fetch(target, { headers: { 'User-Agent': 'Mozilla/5.0' } });
          res.statusCode = r.status;
          res.setHeader('Content-Type', r.headers.get('content-type') ?? 'text/plain');
          res.end(Buffer.from(await r.arrayBuffer()));
        } catch {
          res.statusCode = 502;
          res.end('fetch failed');
        }
      });
    }
  };
}

// Development only: the browser preview's Photo reel / Wallpaper use the pictures in photos/out
// (made by tools/photo_pop.swift; the folder is never committed or bundled).
function devPhotos(): Plugin {
  return {
    name: 'dev-photos',
    configureServer(server) {
      server.middlewares.use('/__photos', (req, res) => {
        // photos/out: the reel; photos/out/wallpaper: full-screen wallpapers
        const dir = path.resolve('photos/out');
        const file = decodeURIComponent((req.url ?? '/').split('?')[0]).replace(/^\//, '');
        const list = (sub: string) => {
          const d = path.join(dir, sub);
          const names = fs.existsSync(d) ? fs.readdirSync(d).filter((n) => n.endsWith('.bg.jpg')).sort().slice(0, 10) : [];
          return names.map((n) => {
            const name = n.slice(0, -'.bg.jpg'.length);
            const at = (f: string) => `/__photos/${sub ? `${sub}/` : ''}${encodeURIComponent(f)}`;
            const subject = fs.existsSync(path.join(d, `${name}.subject.png`)) ? at(`${name}.subject.png`) : undefined;
            return { name, bg: at(n), subject };
          });
        };
        if (!file) {
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ reel: list(''), wallpapers: list('wallpaper') }));
          return;
        }
        const parts = file.split('/');
        const sub = parts.length > 1 && parts[0] === 'wallpaper' ? 'wallpaper' : '';
        const full = path.join(dir, sub, path.basename(file));
        if (!fs.existsSync(full)) {
          res.statusCode = 404;
          res.end();
          return;
        }
        res.setHeader('Content-Type', full.endsWith('.png') ? 'image/png' : 'image/jpeg');
        fs.createReadStream(full).pipe(res);
      });
    }
  };
}

// The one version number lives in package.json (Android reads it too: android/app/build.gradle).
// A build from a commit tagged v<version> is a release; anything else says which commit it is.
const VERSION: string = JSON.parse(fs.readFileSync('package.json', 'utf8')).version;
function appVersion(): string {
  const git = (cmd: string) => {
    try {
      return execSync(`git ${cmd}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    } catch {
      return '';
    }
  };
  const tags = git('tag --points-at HEAD').split('\n');
  if (tags.includes(`v${VERSION}`) && !git('status --porcelain --untracked-files=no')) return VERSION;
  const sha = git('rev-parse --short HEAD');
  return sha ? `${VERSION}-dev+${sha}` : `${VERSION}-dev`;
}

// Where the TV looks for updates (Settings › About): the GitHub repo whose releases carry the TV
// app. UPDATE_REPO=owner/name from the environment (GitHub's build sets it) or .env.local.
function updateRepo(): string {
  const local = fs.existsSync('.env.local') ? /^UPDATE_REPO=(.*)$/m.exec(fs.readFileSync('.env.local', 'utf8'))?.[1] : undefined;
  const repo = (process.env.UPDATE_REPO ?? local ?? '').replace(/["\r]/g, '').trim();
  return /^[\w.-]+\/[\w.-]+$/.test(repo) ? repo : '';
}

// "My house" pictures: your own from personal/house (never committed) when all three are there,
// otherwise the made-up sample house that ships with the template.
const HOUSE = ['home-sunny.webp', 'home-rain.webp', 'home-snow.webp'];
const houseDir = HOUSE.every((f) => fs.existsSync(path.resolve('personal/house', f))) ? 'personal/house' : 'src/assets/sample-house';

// `base: './'` keeps asset paths relative, so the built app works when a TV
// loads it from a local package (webOS / Tizen) instead of a web server.
export default defineConfig({
  plugins: [react(), feedProxy(), devPhotos()],
  base: './',
  define: { __APP_VERSION__: JSON.stringify(appVersion()), __UPDATE_REPO__: JSON.stringify(updateRepo()) },
  resolve: { alias: { '@house': path.resolve(houseDir) } },
  server: { port: 5173, strictPort: true },
  build: { target: 'es2017' }
});
