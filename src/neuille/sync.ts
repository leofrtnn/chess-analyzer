/** Settings and conversations across devices, with a personal code instead of an account. Offline: local only. */
import { apiUrl } from '../library/server';
import { clean, getPrefs, reloadPrefs } from '../prefs';
import { loadChats, merge, saveChats, type Store } from './chats';

export interface Carried extends Store { prefs: unknown; prefsAt: number; }
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const newCode = () => [...crypto.getRandomValues(new Uint8Array(20))].map((b) => ALPHABET[b % ALPHABET.length]).join('');
export const readCode = () => { try { return localStorage.getItem('sync.code') ?? ''; } catch { return ''; } };
export const writeCode = (c: string) => { try { c ? localStorage.setItem('sync.code', c) : localStorage.removeItem('sync.code'); } catch { /* ignore */ } };
export const tidy = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, '');

const local = (): Carried => ({ ...loadChats(), prefs: getPrefs(), prefsAt: Number(localStorage.getItem('prefs.at') ?? 0) });
/** The newest settings win as a whole; conversations are merged one by one. */
export function combine(mine: Carried, theirs: Carried | null): Carried {
  if (!theirs) return mine;
  const newer = (theirs.prefsAt ?? 0) > mine.prefsAt;
  return { ...merge(mine, theirs), prefs: newer ? clean(theirs.prefs) : mine.prefs, prefsAt: Math.max(mine.prefsAt, theirs.prefsAt ?? 0) };
}

export async function syncNow(): Promise<'ok' | 'off' | 'error'> {
  const code = readCode(), url = code && (await apiUrl());
  if (!url) return 'off';
  const call = async (body: unknown) => {
    const res = await fetch(`${url}/api/sync`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(String(res.status));
    return (await res.json()) as { data?: Carried | null };
  };
  try {
    const { data } = await call({ code });
    const all = combine(local(), data ?? null);
    saveChats({ chats: all.chats, deleted: all.deleted });
    if (all.prefsAt > Number(localStorage.getItem('prefs.at') ?? 0)) { localStorage.setItem('prefs', JSON.stringify(all.prefs)); localStorage.setItem('prefs.at', String(all.prefsAt)); reloadPrefs(); }
    await call({ code, data: all });
    window.dispatchEvent(new Event('neuille:synced'));
    return 'ok';
  } catch { return 'error'; }
}
