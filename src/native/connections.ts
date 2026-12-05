import { useEffect, useState } from 'react';
import { TvApps, isNativeTv, stopPhotoUpload, type ConnectedAccount } from './tvApps';

// Accounts behind the device widgets (cameras, car, locks…), connected from a phone: the TV shows a
// QR code, the phone signs in (android/.../Connections.java), and the account shows up here.

const CHANGED = 'tvhome-connections';

/** The connected accounts, kept up to date. Empty in the browser preview. */
export function useConnections(): ConnectedAccount[] {
  const [accounts, setAccounts] = useState<ConnectedAccount[]>([]);
  useEffect(() => {
    if (!isNativeTv) return;
    let alive = true;
    const load = () =>
      TvApps.connections()
        .then((r) => alive && setAccounts((prev) => (JSON.stringify(prev) === JSON.stringify(r.accounts) ? prev : r.accounts)))
        .catch(() => undefined);
    load();
    window.addEventListener(CHANGED, load);
    window.addEventListener('tvhome-resume', load);
    // a phone just connected or removed one
    const sub = TvApps.addListener('connectionsChanged', () => load());
    return () => {
      alive = false;
      window.removeEventListener(CHANGED, load);
      window.removeEventListener('tvhome-resume', load);
      sub.then((h) => h.remove()).catch(() => undefined);
    };
  }, []);
  return accounts;
}

/** The accounts for one kind of device ('cameras', 'car', 'climate'…). */
export const accountsFor = (accounts: ConnectedAccount[], kind: string) => accounts.filter((a) => a.kinds.includes(kind));

/**
 * Opens the phone page for connecting one kind of device and returns its address for the QR code
 * (null in the browser). Call stopConnect when the screen closes.
 */
export async function startConnect(kind: string): Promise<string | null> {
  if (!isNativeTv) return null;
  return (await TvApps.startConnect({ kind })).url;
}

/** The phone page shares its little server with Add photos. */
export const stopConnect = stopPhotoUpload;

export async function disconnectAccount(id: string): Promise<void> {
  if (isNativeTv) await TvApps.disconnect({ id });
  window.dispatchEvent(new Event(CHANGED));
}
