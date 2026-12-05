<p align="center">
  <img src="docs/images/hero.jpg" alt="Ale TV on a living-room TV: a big clock, a picture of a house at dusk, recommended shows, apps and widgets" width="100%">
</p>

<h1 align="center">Ale TV</h1>

<p align="center">
  <b>A calmer home screen for your TV.</b><br>
  A big clock, a picture of your home (or your family), your apps, and the things you check every day: all in one place, on any TV.
</p>

<p align="center">
  <img alt="Version 1.1.0" src="https://img.shields.io/badge/version-1.1.0-111">
  <img alt="Tested on Fire TV" src="https://img.shields.io/badge/tested%20on-Fire%20TV%20Stick-2f7d6d">
</p>

---

## What you get

<table>
  <tr>
    <td width="50%"><img src="docs/images/home.jpg" alt="Home screen with a sample house on a clear evening"></td>
    <td width="50%"><img src="docs/images/home-snow.jpg" alt="The same home screen when it's snowing outside"></td>
  </tr>
  <tr>
    <td><b>Your home, in today's weather.</b> A photoreal picture of a house that changes with the weather outside: clear, rain or snow.</td>
    <td><b>Everything at a glance.</b> What the streaming apps recommend, your apps with their real logos, and widgets for weather, air, sports, markets and your internet.</td>
  </tr>
  <tr>
    <td><img src="docs/images/settings-appearance.jpg" alt="Settings, Appearance: choose House, Photo reel or Wallpaper"></td>
    <td><img src="docs/images/add-photos.jpg" alt="Add photos: a QR code to scan with your phone"></td>
  </tr>
  <tr>
    <td><b>Your house, your photos or a wallpaper.</b> Pick what sits behind the clock. The Photo reel fits the people in each photo next to the clock and moves slowly between them.</td>
    <td><b>Add photos from your phone.</b> Scan the code on the TV and pick pictures. They go straight to the TV over your Wi-Fi, never through the internet.</td>
  </tr>
</table>

<img src="docs/images/phone.jpg" alt="The phone page: choose Photo reel or Wallpaper, copy the AI prompt, choose photos" width="260" align="right">

### Made for a remote

- Arrows, OK and Back are all you need. Hold OK on an app to move or hide it.
- Takes over the TV's own home screen when you press Home or turn the TV on (Fire TV).
- A screensaver with your house at night, posters from your apps, or a clock.
- Settings for the clock, widgets, app order, photos, screensaver and more.

### AI where it helps

Photos look best when the people are framed for a wide TV. The phone page has a
**Copy prompt** button and opens Gemini: paste, send, save, upload. Every prompt the
project uses (photos and house pictures) is plain text in [`prompts/`](prompts/README.md).

<br clear="right">

## Works on

Only what has actually been run on a real TV is marked as working.

| TV | Status |
|---|---|
| **Amazon Fire TV Stick** | ✅ **Works.** Tested daily on a Fire TV Stick (Fire OS 7) plugged into a Roku TV |
| **Android TV / Google TV** | ⚪ **Not tested.** Uses the same Android app as Fire TV, so it should mostly work; Fire TV-only parts (taking over the home screen, Amazon's recommendations) won't |
| **Roku TV** | ✅ **Works with a streaming stick plugged in.** Tested: a Fire TV Stick in a Roku TV's HDMI port. A Chromecast with Google TV or Google TV Streamer should also work, apart from the Fire TV-only parts (not tested). Ale TV can't run on Roku's own system: Roku doesn't let apps open other apps or replace its home screen |
| **LG** (webOS) | ⚪ **Not tested.** No LG TV to try it on yet |
| **Samsung** (Tizen) | ⚪ **Not tested.** No Samsung TV to try it on yet |

Some steps only apply to certain devices. Taking over the home screen is a Fire TV
feature, for example; with a Fire TV Stick on a Roku TV, the TV only needs to switch to the
stick's HDMI input when it turns on.

## Try it

**In your browser** (no TV needed). Needs [Node.js](https://nodejs.org) 20 or newer:

```bash
npm install
npm run dev
```

Open http://localhost:5173 and use the keyboard as the remote: arrow keys, Enter for OK,
Escape for Back.

**On a Fire TV / Android TV.** Turn on developer options and ADB debugging on the device,
install Node.js 24 or newer, Java 21 and the Android SDK, then:

```bash
cp .env.example .env.local   # put your device's IP address in FIRETV_IP
sh scripts/firetv.sh         # builds, installs and opens Ale TV
```

## Make it yours

Out of the box you get a made-up sample house. Everything about *your* home stays on your
computer: git never commits it.

| Where | What |
|---|---|
| `personal/house/` | Your own house pictures, `home-sunny.webp`, `home-rain.webp`, `home-snow.webp`. Used instead of the sample when all three are there; `scripts/firetv.sh` (or `scripts/house.sh`) copies them onto the TV, next to the app, so updates keep them. |
| `personal/house-photos/`, `personal/prompts/` | Photos and a description of your house, used to make those pictures with AI ([how](prompts/README.md)). |
| `.env.local` | Your TV's address, an optional Gemini API key, and the update settings (see `.env.example`). |
| `personal/tvhome-release.jks` | The key that signs your TV app, so your TVs accept updates only from you ([Updates](#updates)). Back it up. |
| `photos/` | Photos put on the TV from a computer (`scripts/photos.sh`), if you'd rather not use your phone. |

To rename it or change the logo, edit `tools/brand/logo.html`, then run
`node tools/brand/render.mjs`: it draws the opening screen, app icon and Fire TV banner.

Click **Use this template** on GitHub to start your own copy.

## Versions

There's one version number, in `package.json`; the TV app and **Settings › About** both show it.
Fixes bump the last number (`1.0.1`), new features the middle one (`1.1.0`), big changes the
first (`2.0.0`). Every release is tagged and listed in [`CHANGELOG.md`](CHANGELOG.md).

<details>
<summary>For maintainers</summary>

- Work happens on `dev`; builds from there show as `1.1.0-dev+<commit>`.
- Bump with `npm version patch|minor|major --no-git-tag-version`, merge into `main`, tag
  `v1.1.0`, and add a `CHANGELOG.md` entry. A build from that tag shows plain `1.1.0`.
- `sh scripts/publish-template.sh` copies `main` into the shareable template repo as one new
  commit, with none of the private repo's history. For a release it also pushes the tag, and
  GitHub builds the TV app for it there ([Updates](#updates)).

</details>

## Updates

TVs update themselves from GitHub. Every release gets a ready-to-install TV app, built by GitHub
([`release.yml`](.github/workflows/release.yml)) and attached to the release. Ale TV looks for
a newer one a minute after it starts and twice a day; when there is one, a dot appears on the
Settings button and **Settings › About** shows **Update to …** with what's new. Press it, then
**Install** on Android's screen. Settings, photos and your house pictures stay.

The first time, Fire TV asks to allow Ale TV to install apps: turn it on, press Back, and
press **Update** again.

**Setting it up for your copy** (once):

```bash
sh scripts/setup-updates.sh   # makes your signing key, gives it to GitHub, points your TV at your repo
sh scripts/firetv.sh          # installs a build signed with that key
```

Your repo has to be public for TVs to download from it (`personal/` and `.env.local` are never
in it). If the TV already has Ale TV signed with another key, `sh scripts/switch-key.sh` moves
it over once, keeping its settings and photos.

## How it's built

A web app (React, TypeScript, Vite) so one codebase can run on every TV that has a web
engine, wrapped as a native app per TV (Android with Capacitor today). Everything the app
asks of the TV (apps, inputs, recommendations, photos) goes through one file,
`src/native/tvApps.ts`. Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

Live data comes from free, keyless sources: weather and air quality from
[Open-Meteo](https://open-meteo.com), scores from ESPN's public scoreboard, markets from
Yahoo Finance charts, internet speed from Cloudflare.

Cameras, car, locks and the other device widgets are connected from your phone: the TV shows a
QR code, the phone opens a small page the TV serves on your Wi-Fi, and you sign in there.
Passwords are used once and never saved; only each service's sign-in stays on the TV, in the
app's private storage (`Connections.java`). Ring works today; more brands follow.

## Credits

The device connections (Ring, Reolink, Alarm.com, Kwikset, Aladdin Connect, Honeywell Home,
Google Nest, Tesla and UniFi) are adapted from [Mantel](https://github.com/fjimenez77/mantel-tv-dashboard)
by Felix Jimenez (Apache 2.0), with his permission. See [NOTICE](NOTICE). Connecting a Tesla needs
your own Tesla developer app: see [docs/TESLA.md](docs/TESLA.md).
