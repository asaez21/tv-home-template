import type { Prefs, Theme, Update } from '../../state/prefs';

export type PageId =
  | 'widgets'
  | 'order'
  | 'clock'
  | 'weather'
  | 'sports'
  | 'markets'
  | 'news'
  | 'house'
  | 'photos'
  | 'rescan'
  | 'rooms'
  | 'device'
  | 'addDevice'
  | 'pairing'
  | 'unpair'
  | 'profiles'
  | 'popups'
  | 'screensaver'
  | 'about';

export interface Detail {
  page: PageId;
  arg?: string;
}

export interface PageProps {
  prefs: Prefs;
  update: Update;
  toggle: (key: string) => void;
  setTheme: (t: Theme) => void;
  open: (page: PageId, arg?: string) => void;
  back: () => void;
  reset: () => void;
  arg?: string;
}
