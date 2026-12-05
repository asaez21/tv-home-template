import { Capacitor, registerPlugin } from '@capacitor/core';
import { useEffect, useState } from 'react';

/** An app installed on the TV, with its own logo (from android/.../TvAppsPlugin.java). */
export interface InstalledApp {
  packageName: string;
  label: string;
  tv: boolean;
  banner?: string; // the app's TV banner (its real logo), as a data URL
  icon: string;
}

/** A title a streaming app recommends (read from its home-screen recommendations). */
export interface TvRecommendation {
  key: string;
  packageName: string;
  title: string;
  text?: string;
  rating?: string;
  rank: number;
  progress: number;
  progressMax: number; // running time in seconds, when the app gives it
  posted: number;
  image?: string;
}

interface TvAppsPlugin {
  list(): Promise<{ apps: InstalledApp[] }>;
  launch(options: { packageName: string }): Promise<void>;
  recommendations(): Promise<{ access: boolean; items: TvRecommendation[] }>;
  openRecommendation(options: { key: string }): Promise<void>;
  setTakeOverHome(options: { on: boolean }): Promise<void>;
  homeStatus(): Promise<{ helperOn: boolean; takeOver: boolean }>;
  showKeyboard(): Promise<void>;
  inputs(): Promise<{ inputs: TvInput[] }>;
  openInput(options: { id: string; packageName: string; passthrough: boolean }): Promise<void>;
  openUrl(options: { url: string; packageName?: string }): Promise<void>;
  keepScreenOn(options: { on: boolean }): Promise<void>;
  networkInfo(): Promise<NetworkInfo>;
  speedTest(): Promise<{ down: number; up: number; ping: number }>;
  setSaverShowing(options: { on: boolean }): Promise<void>;
  openAppSettings(options: { packageName: string }): Promise<void>;
  openTvSettings(): Promise<void>;
  photos(): Promise<{ photos: NativePhoto[]; wallpapers?: NativePhoto[] }>;
  startPhotoUpload(): Promise<{ url: string }>;
  stopPhotoUpload(): Promise<void>;
  removePhoto(options: { kind: PhotoKind; name: string }): Promise<void>;
  addListener(event: 'photosChanged', fn: (e: { kind: PhotoKind }) => void): Promise<{ remove: () => Promise<void> }>;
  addListener(event: 'updateProgress', fn: (e: { percent: number }) => void): Promise<{ remove: () => Promise<void> }>;
  addListener(event: 'connectionsChanged', fn: () => void): Promise<{ remove: () => Promise<void> }>;
  startConnect(options: { kind: string }): Promise<{ url: string }>;
  connections(): Promise<{ accounts: ConnectedAccount[] }>;
  disconnect(options: { id: string }): Promise<void>;
  devices(options: { fresh?: boolean }): Promise<Partial<import('./devices').Devices>>;
  deviceAction(options: { account: string; id: string; action: string; value?: number }): Promise<{ jpeg?: string }>;
  housePictures(): Promise<Partial<Record<'sunny' | 'rain' | 'snow', string>>>;
  installUpdate(options: { url: string; size?: number }): Promise<{ needsPermission?: boolean }>;
}

/** An account connected from a phone (Settings › Widgets › Connect). Its sign-in stays on the TV's side. */
export interface ConnectedAccount {
  id: string;
  brand: string;
  brandName: string;
  kinds: string[];
  label: string;
  added: number;
}

/** Something to watch from the Inputs button: an HDMI port, or an app's live channels. */
export interface TvInput {
  id: string;
  packageName: string;
  label: string;
  passthrough: boolean; // a real input (HDMI etc.) rather than an app
  hdmi: boolean;
}

/** How the TV is connected (Network widget). */
export interface NetworkInfo {
  online: boolean;
  type: 'wifi' | 'ethernet' | 'other' | 'none' | 'unknown';
  linkMbps?: number;
  rssi?: number;
  bars?: number; // 0-4
  ghz?: number;
}

type NativePhoto = { name: string; bg: string; subject?: string };
export type PhotoKind = 'reel' | 'wallpaper';

export const TvApps = registerPlugin<TvAppsPlugin>('TvApps');

/** True inside the Android TV / Fire TV app; false in a normal browser. */
export const isNativeTv = Capacitor.isNativePlatform();

export async function launchApp(packageName: string): Promise<void> {
  if (isNativeTv) await TvApps.launch({ packageName });
}

/** Installed TV apps, or null in the browser (where the mock tiles are used). Refreshes when the app comes back. */
export function useInstalledApps(): InstalledApp[] | null {
  // Reading every app's logo takes a while on TV sticks, so the last list is kept
  // and shown straight away, then refreshed in the background.
  const [apps, setApps] = useState<InstalledApp[] | null>(() => (isNativeTv ? readCache() : null));
  useEffect(() => {
    if (!isNativeTv) return;
    let alive = true;
    const load = () =>
      TvApps.list()
        .then((r) => {
          if (!alive) return;
          setApps(r.apps);
          writeCache(r.apps);
        })
        .catch(() => undefined);
    load();
    const onVisible = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  return apps;
}

const CACHE_KEY = 'tvhome.installedApps.v1';

function readCache(): InstalledApp[] | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as InstalledApp[]) : null;
  } catch {
    return null;
  }
}

function writeCache(apps: InstalledApp[]): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(apps));
  } catch {
    // storage full: the list just loads fresh next time
  }
}

const RECS_KEY = 'tvhome.recommendations.v1';

function readRecs(): TvRecommendation[] | null {
  try {
    const raw = localStorage.getItem(RECS_KEY);
    const v = raw ? (JSON.parse(raw) as TvRecommendation[]) : null;
    return v && v.length > 0 ? v : null;
  } catch {
    return null;
  }
}

function writeRecs(items: TvRecommendation[]): void {
  try {
    localStorage.setItem(RECS_KEY, JSON.stringify(items));
  } catch {
    // too big for storage (the posters are pictures): they just aren't remembered
  }
}

/** Opens the recommended title itself in its app. */
export async function openRecommendation(key: string): Promise<void> {
  if (isNativeTv) await TvApps.openRecommendation({ key });
}

/**
 * The streaming apps' recommendations on this TV, or null in the browser / without
 * notification access (then sample titles are shown). Refreshes every few minutes
 * and when the app comes back.
 */
export function useTvRecommendations(): TvRecommendation[] | null {
  const [items, setItems] = useState<TvRecommendation[] | null>(() => (isNativeTv ? readRecs() : null));
  useEffect(() => {
    if (!isNativeTv) return;
    let alive = true;
    let retries = 0;
    let retry = 0;
    const load = () =>
      TvApps.recommendations()
        .then((r) => {
          if (!alive) return;
          if (!r.access) setItems(null);
          else if (r.items.length > 0) {
            setItems(r.items);
            writeRecs(r.items);
          }
          // none posted right now (the apps take theirs down now and then): keep showing the last
          // ones; if one's link has expired, OK opens its app instead
          else setItems((prev) => prev ?? readRecs() ?? []);
          // right after the app starts the reader may not be connected yet: ask again shortly
          if (r.access && r.items.length === 0 && retries++ < 10) retry = window.setTimeout(load, 3000);
        })
        .catch(() => undefined);
    load();
    const timer = window.setInterval(load, 3 * 60 * 1000);
    const onVisible = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.clearTimeout(retry);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  return items;
}

/** Fire TV: whether the remote's Home button opens this screen (see HomeWatcher.java). */
/**
 * Fire TV: true when the Home-button helper is off even though Ale TV should open on Home
 * (Android turns it off when the app is force-stopped; Ale TV turns it back on by itself when
 * it can, so this is only true if that didn't work). Checked on start and each time Ale TV comes back.
 */
export function useHomeHelperOff(wanted: boolean): boolean {
  const [off, setOff] = useState(false);
  useEffect(() => {
    if (!isNativeTv || !wanted) {
      setOff(false);
      return;
    }
    let alive = true;
    const check = () =>
      TvApps.homeStatus()
        .then((r) => alive && setOff(r.takeOver && !r.helperOn))
        .catch(() => undefined);
    check();
    const onVisible = () => document.visibilityState === 'visible' && check();
    window.addEventListener('tvhome-resume', check);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      window.removeEventListener('tvhome-resume', check);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [wanted]);
  return off;
}

export function setTakeOverHome(on: boolean): void {
  if (isNativeTv) TvApps.setTakeOverHome({ on }).catch(() => undefined);
}

/** Opens the TV's on-screen keyboard for the focused text box (no-op in the browser). */
export function showKeyboard(): void {
  if (isNativeTv) TvApps.showKeyboard().catch(() => undefined);
}

/** The TV's inputs and live-channel apps, or null in the browser. */
export function useTvInputs(): TvInput[] | null {
  const [inputs, setInputs] = useState<TvInput[] | null>(null);
  useEffect(() => {
    if (!isNativeTv) return;
    let alive = true;
    TvApps.inputs()
      .then((r) => alive && setInputs(r.inputs))
      .catch(() => alive && setInputs([]));
    return () => {
      alive = false;
    };
  }, []);
  return inputs;
}

export async function openInput(input: TvInput): Promise<void> {
  if (isNativeTv) await TvApps.openInput({ id: input.id, packageName: input.packageName, passthrough: input.passthrough });
}

export async function openUrl(url: string, packageName?: string): Promise<void> {
  if (isNativeTv) await TvApps.openUrl({ url, packageName });
}

/** Stops the TV's own screensaver from starting while this screen is up (ours runs instead). */
export function keepScreenOn(on: boolean): void {
  if (isNativeTv) TvApps.keepScreenOn({ on }).catch(() => undefined);
}

/** The TV's own settings page for an app (storage, force stop, uninstall). */
/** Opens the TV's own settings menu (picture, sound, inputs). */
export async function openTvSettings(): Promise<void> {
  if (isNativeTv) await TvApps.openTvSettings();
}

export async function openAppSettings(packageName: string): Promise<void> {
  if (isNativeTv) await TvApps.openAppSettings({ packageName });
}

/** Tells the TV side the screensaver is up (so it doesn't use a picture of it for the Home button). */
export function setSaverShowing(on: boolean): void {
  if (isNativeTv) TvApps.setSaverShowing({ on }).catch(() => undefined);
}

/** The TV's connection, refreshed every minute. In the browser: whether it's online. */
export function useNetworkInfo(): NetworkInfo | null {
  const [info, setInfo] = useState<NetworkInfo | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => {
      if (!isNativeTv) {
        setInfo({ online: navigator.onLine, type: 'unknown' });
        return;
      }
      TvApps.networkInfo()
        .then((r) => alive && setInfo(r))
        .catch(() => undefined);
    };
    load();
    const id = window.setInterval(load, 60_000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, []);
  return info;
}

/** Internet speed measured by the TV itself (null in the browser: the page measures it there). */
export async function nativeSpeedTest(): Promise<{ down: number; up: number; ping: number } | null> {
  return isNativeTv ? TvApps.speedTest() : null;
}

/** A photo for the Photo reel / Wallpaper: its blurred background and, if found, its cut-out people. */
export interface Photo {
  name: string;
  bg: string; // URL
  subject?: string; // URL of a see-through PNG
}

/** The Photo reel's photos and the full-screen wallpapers on this TV (up to 10 each). */
export interface Photos {
  reel: Photo[];
  wallpapers: Photo[];
}

const NO_PHOTOS: Photos = { reel: [], wallpapers: [] };

async function readPhotos(): Promise<Photos> {
  if (isNativeTv) {
    const r = await TvApps.photos();
    const url = (p: NativePhoto): Photo => ({
      name: p.name,
      bg: Capacitor.convertFileSrc(p.bg),
      subject: p.subject ? Capacitor.convertFileSrc(p.subject) : undefined
    });
    return { reel: r.photos.map(url), wallpapers: (r.wallpapers ?? []).map(url) };
  }
  // browser preview: the dev server lists photos/out (see vite.config.ts); nothing elsewhere
  if (!import.meta.env.DEV) return NO_PHOTOS;
  const r = await fetch('/__photos');
  return r.ok ? ((await r.json()) as Photos) : NO_PHOTOS;
}

/** The photos on this TV. Looks again when Ale TV comes back to the screen. */
export function usePhotos(): Photos {
  const [photos, setPhotos] = useState<Photos>(NO_PHOTOS);
  useEffect(() => {
    let alive = true;
    const load = () =>
      readPhotos()
        .then((p) => {
          if (alive) setPhotos((prev) => (JSON.stringify(prev) === JSON.stringify(p) ? prev : p));
        })
        .catch(() => undefined);
    load();
    window.addEventListener('tvhome-resume', load);
    window.addEventListener(PHOTOS_CHANGED, load);
    // a phone just sent a photo, or one was removed
    const sub = isNativeTv ? TvApps.addListener('photosChanged', () => load()) : null;
    return () => {
      alive = false;
      window.removeEventListener('tvhome-resume', load);
      window.removeEventListener(PHOTOS_CHANGED, load);
      sub?.then((h) => h.remove()).catch(() => undefined);
    };
  }, []);
  return photos;
}

const PHOTOS_CHANGED = 'tvhome-photos';

/**
 * Lets a phone on the same Wi-Fi send photos (android/.../PhotoInbox.java). Returns the address
 * for the QR code; call stopPhotoUpload when the screen closes. Not available in the browser.
 */
export async function startPhotoUpload(): Promise<string | null> {
  if (!isNativeTv) return null;
  return (await TvApps.startPhotoUpload()).url;
}

export function stopPhotoUpload(): void {
  if (isNativeTv) TvApps.stopPhotoUpload().catch(() => undefined);
}

export async function removePhoto(kind: PhotoKind, name: string): Promise<void> {
  if (isNativeTv) await TvApps.removePhoto({ kind, name });
  window.dispatchEvent(new Event(PHOTOS_CHANGED));
}

/** Your own "My house" pictures on this TV (scripts/house.sh), by weather; null if not all three are there. */
export type HousePictures = Record<'sunny' | 'rain' | 'snow', string>;
let housePics: Promise<HousePictures | null> | null = null;
let housePicsNow: HousePictures | null | undefined = isNativeTv ? undefined : null;
function readHousePictures(): Promise<HousePictures | null> {
  housePics ??= TvApps.housePictures()
    .then((r) => (r.sunny && r.rain && r.snow ? { sunny: Capacitor.convertFileSrc(r.sunny), rain: Capacitor.convertFileSrc(r.rain), snow: Capacitor.convertFileSrc(r.snow) } : null))
    .catch(() => null)
    .then((p) => (housePicsNow = p));
  return housePics;
}

/** undefined while the TV is still being asked (so the sample house never flashes first). */
export function useHousePictures(): HousePictures | null | undefined {
  const [pics, setPics] = useState(housePicsNow);
  useEffect(() => {
    if (pics !== undefined) return;
    let alive = true;
    readHousePictures().then((p) => alive && setPics(p));
    return () => {
      alive = false;
    };
  }, [pics]);
  return pics;
}
