import { usePhotos, type Photo } from '../native/tvApps';
import type { Prefs } from '../state/prefs';

/**
 * The picture chosen in Settings › Appearance: the photos for the Photo reel or Wallpaper, or none
 * (the house) when that's picked or there are no photos for it yet. Home and the screensaver share it.
 */
export function useBackdrop(house: Prefs['house']): { photos: Photo[]; wallpaper?: string; onPhoto: boolean; reel: Photo[] } {
  const { reel, wallpapers } = usePhotos();
  const bd = house.backdrop;
  const photos = bd === 'wallpaper' ? wallpapers : reel;
  const wallpaper = bd === 'wallpaper' ? (photos.some((p) => p.name === house.wallpaper) ? house.wallpaper : photos[0]?.name) : undefined;
  return { photos, wallpaper, onPhoto: bd !== 'house' && photos.length > 0, reel };
}
