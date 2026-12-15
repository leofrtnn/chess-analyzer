/**
 * Everything kept on this device. A game's analysis is stored once, under its fingerprint; each profile that owns the
 * game has its own library row pointing to it. Falls back to memory when IndexedDB is unavailable.
 */
import { DEPTHS, isProvisional, type Analysis } from '../analysis/analyze';
import type { CachedSearch, PositionCache } from '../analysis/position';
import type { Game } from '../api/chesscom';
import { fingerprint } from '../library/pgnfile';

export type Status = 'pending' | 'running' | 'quick' | 'done' | 'error';
export interface Row { id: string; owner: string; fp: string; game: Game; status: Status; error?: string; addedAt: number;
  /** Imported without analysis: the background queue leaves it alone. */
  manual?: boolean; }

type StoreName = 'library' | 'results' | 'positions';
const fallback: Record<StoreName, Map<string, unknown>> = { library: new Map(), results: new Map(), positions: new Map() };
let database: Promise<IDBDatabase> | null = null;

function open() {
  return (database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('chess-analyzer', 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('analyses')) db.createObjectStore('analyses', { keyPath: 'id' }); // version 1 data
      if (!db.objectStoreNames.contains('library')) db.createObjectStore('library', { keyPath: 'id' }).createIndex('owner', 'owner');
      if (!db.objectStoreNames.contains('results')) db.createObjectStore('results', { keyPath: 'fp' });
      if (!db.objectStoreNames.contains('positions')) db.createObjectStore('positions', { keyPath: 'key' });
    };
    req.onsuccess = () => { req.result.onversionchange = () => req.result.close(); resolve(req.result); };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('database blocked by another tab'));
  }));
}
const done = <T>(req: IDBRequest<T>) => new Promise<T>((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
async function store(name: string, mode: IDBTransactionMode = 'readonly') { return (await open()).transaction(name, mode).objectStore(name); }

const keyOf = (name: StoreName, v: unknown) => (v as Record<string, string>)[name === 'library' ? 'id' : name === 'results' ? 'fp' : 'key'];
async function get<T>(name: StoreName, key: string): Promise<T | undefined> {
  try { return (await done((await store(name)).get(key))) as T | undefined; } catch { return fallback[name].get(key) as T | undefined; }
}
async function put(name: StoreName, values: unknown[]) {
  try {
    const s = await store(name, 'readwrite');
    await Promise.all(values.map((v) => done(s.put(v))));
  } catch { for (const v of values) fallback[name].set(keyOf(name, v), v); }
}

export const positionStore: PositionCache = (() => {
  const hot = new Map<string, CachedSearch>();
  return {
    async get(key) {
      const m = hot.get(key) ?? (await get<CachedSearch & { key: string }>('positions', key));
      if (m) hot.set(key, m);
      return m;
    },
    async put(key, value) {
      const old = hot.get(key);
      if (old && old.depth > value.depth) return;
      hot.set(key, value);
      await put('positions', [{ ...value, key }]);
    },
  };
})();

const ownerKey = (owner: string) => owner.toLowerCase();
export const rowId = (owner: string, fp: string) => `${ownerKey(owner)}|${fp}`;

async function rowsOf(owner: string): Promise<Row[]> {
  try { return await done((await store('library')).index('owner').getAll(ownerKey(owner))) as Row[]; }
  catch { return [...fallback.library.values() as Iterable<Row>].filter((r) => r.owner === ownerKey(owner)); }
}

/** Better means final over provisional, then deeper. */
export function better(a: Analysis, b: Analysis | undefined) {
  if (!b) return true;
  if (isProvisional(a) !== isProvisional(b)) return !isProvisional(a);
  return DEPTHS[a.depth].depth >= DEPTHS[b.depth].depth;
}
export const getResult = async (fp: string) => (await get<{ fp: string; analysis: Analysis }>('results', fp))?.analysis;
export async function saveResult(fp: string, analysis: Analysis) {
  if (analysis.stage === 'partial') return;
  if (better(analysis, await getResult(fp))) await put('results', [{ fp, analysis }]);
}

/** Replaces a stored analysis whatever its depth (a received analysis confirmed or refused by the check). */
export async function replaceResult(fp: string, analysis: Analysis | null) {
  if (analysis) return put('results', [{ fp, analysis }]);
  fallback.results.delete(fp);
  try { await done((await store('results', 'readwrite')).delete(fp)); } catch { /* memory only */ }
}

/** Games removed from a profile by hand: synchronisation must not bring them back. */
export const hiddenGames = (owner: string) => new Set(readList(`hidden|${ownerKey(owner)}`));
/** Removes games from a profile only. Their analyses are stored by game and stay available to other profiles. */
export async function removeGames(owner: string, fps: string[]) {
  writeList(`hidden|${ownerKey(owner)}`, [...new Set([...hiddenGames(owner), ...fps])]);
  for (const fp of fps) fallback.library.delete(rowId(owner, fp));
  try { const s = await store('library', 'readwrite'); await Promise.all(fps.map((fp) => done(s.delete(rowId(owner, fp))))); } catch { /* memory only */ }
}

/** Adds games to a profile. A game already there is updated but keeps its status, so nothing is counted twice. */
export async function addGames(owner: string, games: Game[], from: { sync?: boolean; manual?: boolean } = {}): Promise<{ rows: Row[]; added: number }> {
  const hidden = hiddenGames(owner);
  // adding a game by hand brings a removed one back
  if (!from.sync && hidden.size) writeList(`hidden|${ownerKey(owner)}`, [...hidden].filter((fp) => !games.some((g) => fingerprint(g.pgn) === fp)));
  const have = new Map((await rowsOf(owner)).map((r) => [r.fp, r]));
  let added = 0;
  const changed: Row[] = [];
  for (const game of games) {
    const fp = fingerprint(game.pgn), old = have.get(fp);
    if (from.sync && hidden.has(fp)) continue;
    if (old) {
      // the Chess.com copy carries more information than a hand-imported one
      if (old.game.source === 'pgn' && game.source !== 'pgn') { old.game = game; changed.push(old); }
      continue;
    }
    const result = await getResult(fp);
    const row: Row = { id: rowId(owner, fp), owner: ownerKey(owner), fp, game, addedAt: Date.now(), manual: from.manual, status: !result ? 'pending' : isProvisional(result) ? 'quick' : 'done' };
    have.set(fp, row); changed.push(row); added++;
  }
  if (changed.length) await put('library', changed);
  return { rows: [...have.values()], added };
}
export async function setStatus(row: Row, status: Status, error?: string) {
  await put('library', [{ ...row, status, error }]);
}

export async function loadLibrary(owner: string): Promise<{ rows: Row[]; results: Map<string, Analysis> }> {
  await migrate(owner);
  const hidden = hiddenGames(owner);
  const rows = (await rowsOf(owner)).filter((r) => !hidden.has(r.fp)), results = new Map<string, Analysis>();
  await Promise.all(rows.map(async (r) => {
    const a = await getResult(r.fp);
    if (a) results.set(r.fp, a);
    // an analysis interrupted by closing the page is queued again
    const status: Status = a ? (isProvisional(a) ? 'quick' : 'done') : r.status === 'error' ? 'error' : 'pending';
    if (status !== r.status) { r.status = status; await setStatus(r, status); }
  }));
  return { rows, results };
}

/** Moves analyses saved by the first version into the shared store. */
async function migrate(owner: string) {
  try {
    const s = await store('analyses');
    const old = (await done(s.getAll())) as { id: string; username: string; game: Game; analysis: Analysis }[];
    const mine = old.filter((r) => r.username === ownerKey(owner) && r.analysis.version === 1);
    if (!mine.length) return;
    for (const r of mine) { await saveResult(fingerprint(r.game.pgn), r.analysis); await addGames(owner, [r.game]); }
    const w = await store('analyses', 'readwrite');
    await Promise.all(mine.map((r) => done(w.delete(r.id))));
  } catch { /* nothing to migrate */ }
}

export async function recentRows(limit = 5): Promise<Row[]> {
  try {
    const rows = (await done((await store('library')).getAll())) as Row[];
    return rows.filter((r) => r.status === 'done' || r.status === 'quick').sort((a, b) => b.game.endTime - a.game.endTime).slice(0, limit);
  } catch { return []; }
}

export const readList = (name: string): string[] => { try { return JSON.parse(localStorage.getItem(name) ?? '[]'); } catch { return []; } };
export const writeList = (name: string, v: string[]) => { try { localStorage.setItem(name, JSON.stringify(v)); } catch { /* ignore */ } };

export async function allData(): Promise<{ rows: Row[]; results: { fp: string; analysis: Analysis }[] }> {
  try {
    return { rows: (await done((await store('library')).getAll())) as Row[], results: (await done((await store('results')).getAll())) as { fp: string; analysis: Analysis }[] };
  } catch { return { rows: [...fallback.library.values()] as Row[], results: [...fallback.results.values()] as { fp: string; analysis: Analysis }[] }; }
}
