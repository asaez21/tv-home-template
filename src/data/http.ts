import { CapacitorHttp } from '@capacitor/core';
import { isNativeTv } from '../native/tvApps';

// Most free feeds (news, scores, quotes) don't allow pages from other sites to read them.
// On the TV the request goes out through Android instead of the web view, which has no
// such limit; in the browser (development only) it goes through Vite's small proxy.

const UA = 'Mozilla/5.0 (Linux; Android 9; AFTSSS) TVHome/' + __APP_VERSION__;

async function get(url: string, kind: 'json' | 'text'): Promise<unknown> {
  if (isNativeTv) {
    const r = await CapacitorHttp.get({ url, headers: { 'User-Agent': UA, Accept: kind === 'json' ? 'application/json' : '*/*' }, responseType: kind === 'json' ? 'json' : 'text', connectTimeout: 10000, readTimeout: 15000 });
    if (r.status < 200 || r.status >= 300) throw new Error(`HTTP ${r.status}`);
    if (kind === 'json' && typeof r.data === 'string') return JSON.parse(r.data);
    return r.data;
  }
  const res = await fetch(`/__proxy?url=${encodeURIComponent(url)}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return kind === 'json' ? res.json() : res.text();
}

export const getJson = <T>(url: string) => get(url, 'json') as Promise<T>;
export const getText = (url: string) => get(url, 'text') as Promise<string>;
