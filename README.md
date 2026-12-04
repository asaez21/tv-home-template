# TV Home

A home screen for smart TVs: a clock, an overhead picture of your house, your apps,
and home widgets. Built as a web app (React + TypeScript + Vite) so the same code can
be packaged for LG webOS, Samsung Tizen and Android TV.

Design: the "TV Home Screen" canvas (light and dark sections).

## Run it

Needs Node.js 20 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:5173. Use the keyboard as the remote:

| Remote | Keyboard |
|---|---|
| Arrows | Arrow keys |
| OK | Enter |
| Back | Escape or Backspace |

## Run it on a Fire TV / Android TV

One-time: turn on developer mode and ADB debugging on the device, and install
Java 21 + the Android SDK (here: `~/.local/jdk-21`, `~/.local/android-sdk`).

```bash
cp .env.example .env.local   # then put your device's address in FIRETV_IP
sh scripts/firetv.sh
```

This builds the web app, packages it as an Android TV app (`android/`, made with
Capacitor) and installs and opens it on the device. The remote's Back button is
passed to the app as Escape.

"Recommended for you" shows the titles that the streaming apps (Netflix, Tubi, ...)
recommend for the TV, with their posters; OK opens the title. The app reads them
with notification access, which the script grants over adb
(`cmd notification allow_listener com.tvhome.app/com.tvhome.app.RecsListener`).
In the browser, sample titles are shown instead.

The remote's Home button (and turning the TV on) opens TV Home instead of Amazon's
home screen. Fire TV doesn't let you pick another home screen, so a small
accessibility helper (`HomeWatcher.java`, turned on by the script) watches for
Amazon's home screen and opens TV Home. Android holds app launches back for about
5 seconds after Home is pressed, so a picture of TV Home covers the screen
during that wait. Settings > Home screen > "Open with the Home button" turns it off.

"My house" (Settings › Appearance) shows a photoreal picture of a house, one per kind of
weather (`home-{sunny,rain,snow}.webp`); the home screen shows the one that matches the weather
outside, with rain or snow falling over the top of the screen (`src/components/WeatherFx.tsx`).
Out of the box that's a made-up sample house (`src/assets/sample-house/`). Put your own three
pictures in `personal/house/` and the build uses them instead. How to make them, and every other
AI prompt the project uses, is in [`prompts/`](prompts/README.md).

## Your own stuff stays out of git

Everything about your home and devices lives in places git ignores, so the repo can be shared
as a template:

| Where | What |
|---|---|
| `.env.local` | Your TV's address (`FIRETV_IP`) and an optional Gemini API key (see `.env.example`) |
| `personal/house/` | Your "My house" pictures |
| `personal/house-photos/`, `personal/prompts/` | Photos and a description of your house, for making those pictures |
| `photos/` | Photos put on the TV from the Mac (`scripts/photos.sh`) |

Photos for the Photo reel and Wallpaper are usually added from a phone instead: Settings ›
Appearance › Add photos shows a QR code, and the pictures go straight to the TV over your Wi-Fi.

## Versions

One version number, in `package.json`, for every TV build. The Android app reads it
(`versionName`, and `versionCode` = major·10000 + minor·100 + patch) and Settings › About shows it.

- A bug fix bumps the last number (`1.0.1`), a new feature the middle one (`1.1.0`), a big
  change the first (`2.0.0`): `npm version patch|minor|major --no-git-tag-version`.
- Work happens on `dev`; builds from there show as `1.1.0-dev+<commit>`.
- A release is merged into `main`, tagged `v1.1.0` and noted in [`CHANGELOG.md`](CHANGELOG.md).
  A build from that tag shows plain `1.1.0`.
- `sh scripts/publish-template.sh` copies `main` into the shareable template repo
  (`tv-home-template`) as one new commit, with none of this repo's history.

The sample house on the Home screen is a pre-rendered picture of the 3D model
(`src/assets/house-*.png`), because the live 3D model is too slow on TV sticks.
After changing `scripts/house_model.py`, open the app with `?live` and run
`node scripts/render-house.mjs` (see the script) to re-render the pictures.

## What's in it

- `src/screens/Home.tsx`: clock, house, "Recommended for you" row and the app row
- `src/native/tvApps.ts` + `android/.../TvAppsPlugin.java`: lists the installed TV apps with their real logos and opens them
- `src/components/WidgetShelf.tsx` + `ShelfLayouts.tsx`: the widget shelf under the apps.
  Live, no account needed: weather and air quality (Open-Meteo), sports scores (ESPN's public
  scoreboard), headlines (Google News / BBC / NPR feeds), markets (Yahoo Finance chart data),
  internet speed (Cloudflare, measured natively on the TV) and Wi-Fi signal. Data lives in
  `src/data/live.ts`; on the TV feeds are fetched natively (`src/data/http.ts`), in the browser
  through a small dev-only proxy in `vite.config.ts`. Cameras, car, home controls, energy,
  calendar and deliveries say "Not set up yet" until they're connected from the phone app.
- `src/screens/Screensaver.tsx`: starts after the idle time set in Settings › Display
  (house at night, posters from your apps, or a clock). While TV Home is in front it keeps
  Fire TV's own screensaver away, and hands back to it after an hour so the TV can sleep.
- `src/screens/AppMenu.tsx`: hold OK on an app to move it, hide it, or open its app info.
  Hidden apps come back from Settings › Home screen › App order.
- `src/screens/QuickSettings.tsx`: the panel the gear opens
- `src/screens/Settings.tsx`: full settings (categories + options)
- `src/screens/settings/`: the settings detail pages (widgets, order, clock, appearance,
  add photos, re-scan, rooms, devices, pairing, unpair, profiles, pop-ups, screensaver, about)
- `src/nav/remote.ts`: arrow-key focus movement and TV Back keys (webOS 461, Tizen 10009)
- `src/state/prefs.ts`: theme and toggles, saved in localStorage
- `src/assets/house.html`: the mock 3D house (to be replaced by a real scan),
  generated by `python3 scripts/house_model.py` — edit the script, not the HTML

Device widgets (cameras, car, home controls) aren't connected yet; everything else above is live.

## Not done yet

- The phone app, real account connection and real device data
  (device widgets wait for it; settings pages store choices on the TV; QR codes are placeholders)
- Packaging for each TV platform (webOS / Tizen / Android TV)
- Older TV browsers may need extra polyfills (`@vitejs/plugin-legacy`)
