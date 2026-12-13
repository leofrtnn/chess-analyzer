import type { Analysis } from '../analysis/analyze';
import type { Game } from '../api/chesscom';

export interface Saved { id: string; username: string; game: Game; analysis: Analysis; }

const open = () => new Promise<IDBDatabase>((resolve, reject) => {
  const req = indexedDB.open('chess-analyzer', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('analyses', { keyPath: 'id' });
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
const run = async <T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>) => {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const req = op(db.transaction('analyses', mode).objectStore('analyses'));
    req.onsuccess = () => { resolve(req.result); db.close(); };
    req.onerror = () => { reject(req.error); db.close(); };
  });
};
const memory = new Map<string, Saved>(); // used when IndexedDB is unavailable (private browsing)
const key = (username: string, gameId: string) => `${username.toLowerCase()}|${gameId}`;

export async function saveAnalysis(username: string, game: Game, analysis: Analysis) {
  const row: Saved = { id: key(username, game.id), username: username.toLowerCase(), game, analysis };
  memory.set(row.id, row);
  try { await run('readwrite', (s) => s.put(row)); } catch { /* memory only */ }
}
export async function loadAnalyses(username: string): Promise<Saved[]> {
  let rows: Saved[] = [...memory.values()];
  try { rows = await run('readonly', (s) => s.getAll() as IDBRequest<Saved[]>); } catch { /* memory only */ }
  return rows.filter((r) => r.username === username.toLowerCase() && r.analysis.version === 1);
}

export async function recentAnalyses(limit = 5): Promise<Saved[]> {
  try {
    const rows = await run('readonly', (s) => s.getAll() as IDBRequest<Saved[]>);
    return rows.sort((a, b) => b.analysis.date - a.analysis.date).slice(0, limit);
  } catch { return []; }
}

export const readList = (name: string): string[] => { try { return JSON.parse(localStorage.getItem(name) ?? '[]'); } catch { return []; } };
export const writeList = (name: string, v: string[]) => { try { localStorage.setItem(name, JSON.stringify(v)); } catch { /* ignore */ } };
