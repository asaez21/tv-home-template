# Changelog

Every release on `main`, newest first. Version numbers: bug fix = last number,
new feature = middle number, big change = first number (see README › Versions).

## 1.2.0 — 2026-12-04

- Settings › Widgets: every widget in one scrolling list. Each has its own page to put it on the
  shelf, move it, and connect what it needs.
- Connect devices from your phone: scan the code on the TV, pick the brand and sign in. Works
  with Ring, Reolink, Alarm.com, Kwikset, Aladdin Connect, Honeywell Home, Google Nest, Tesla,
  Philips Hue, UniFi and calendar links (Google, iCloud, Outlook). The TV only does safe things:
  lock, close, lights and the thermostat, never unlock, open or disarm.
- The cameras, home controls, car, calendar, energy and router widgets show your real devices.
  Device code adapted from Mantel by Felix Jimenez (Apache 2.0), with his permission; see NOTICE.
- Settings › Display › Screensaver: the three choices show the real screensaver instead of
  breaking out of their cards. "Home screen picture" is now "Your house" and always shows the
  house; the house screensaver is no longer dimmed twice.

## 1.1.0 — 2026-12-03

- Renamed Ale TV, with its own logo: the A drawn as a house with a lit window. It's on the
  opening screen (now dark instead of a white flash), the app icon and the Fire TV banner
  (`tools/brand/`, made from a Gemini design).
- Settings › About in the settings list showed "App version 0.1.0" forever; it shows the real
  version now.

## 1.0.2 — 2026-12-03

- Remote: Up from the first widget goes to the first app (Live TV), the one lined up above it.
- Screensaver: Photo reel pictures fill the screen, the people centred, instead of sitting top
  right where they go on the home screen.

## 1.0.1 — 2026-12-03

- The screensaver's "Home screen picture" (was "House at night") shows what Settings › Appearance
  has picked: the house, the Photo reel or the Wallpaper. "Family photos" shows your Photo reel
  when it has photos.
- Updates from GitHub: Settings › About finds a newer TV Home and installs it (Android asks
  once on the TV). A dot on the Settings button says when one is ready. GitHub builds the TV app
  for every release (`.github/workflows/release.yml`); set up with `scripts/setup-updates.sh`.
- Your house pictures live on the TV next to the app (`scripts/house.sh`, run by
  `scripts/firetv.sh`), so updates keep them.

## 1.0.0 — 2026-12-03

The first numbered release. Runs on Fire TV / Android TV (tested on a Fire TV Stick).

- Home screen: clock and welcome, "Recommended for you" from the streaming apps, your apps
  with their real logos, and a widget shelf (weather, air quality, sports, news, markets,
  internet speed, Wi-Fi).
- Behind the home screen, your choice of:
  - **My house**: a photoreal house picture that follows the weather outside (sample house included);
  - **Photo reel**: up to 10 photos, people fitted next to the clock, changing every 15 s to 5 min;
  - **Wallpaper**: one photo filling the screen.
- Add photos from a phone: scan the QR code in Settings › Appearance, with a Copy prompt /
  Open Gemini step to frame reel photos with AI first. Remove photos from the same page.
- Takes over Amazon's home screen on the Home button and when the TV turns on.
- Screensaver, live inputs, quick settings, app order and hiding.
- Template-ready: personal pictures, photos and device addresses live in git-ignored places;
  all AI prompts are in `prompts/`.
