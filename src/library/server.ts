/** Optional central server (see server/). Without it the app works entirely on this device. */
import type { Analysis } from '../analysis/analyze';

export interface GlobalStats {
  games: number; analyzed: number; queued: number; positions: number; updatedAt: number;
  results: { white: number; black: number; draw: number };
  openings: { eco: string; name: string; games: number; white: number; draw: number; black: number }[];
  bands: { band: string; games: number; accuracy: number | null; blundersPerGame: number | null }[];
  accuracy: number | null; blundersPerGame: number | null; accuracyGames: number;
}

let base: Promise<string> | null = null;
export const apiUrl = () => (base ??= fetch('config.json').then((r) => (r.ok ? r.json() : {})).then((c: { apiUrl?: string }) => String(c.apiUrl ?? '').replace(/\/$/, ''), () => ''));

async function call<T>(path: string, init?: RequestInit): Promise<T | null> {
  const url = await apiUrl();
  if (!url) return null;
  try {
    const res = await fetch(url + path, init);
    return res.ok ? ((await res.json()) as T) : null;
  } catch { return null; }
}
const post = <T>(path: string, body: unknown) => call<T>(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

/** Sends games to the shared database; returns the analyses the server already has for them. */
export async function shareGames(games: { fp: string; pgn: string }[]): Promise<Map<string, Analysis>> {
  const found = new Map<string, Analysis>();
  for (let i = 0; i < games.length; i += 50) {
    const res = await post<{ analyses: Record<string, Analysis> }>('/api/games', { games: games.slice(i, i + 50).map((g) => g.pgn) });
    if (!res) break;
    for (const [fp, a] of Object.entries(res.analyses)) found.set(fp, a);
  }
  return found;
}
/** Offers an analysis made on this device to everyone else. The private-server variant ignores it. */
export const publishAnalysis = (pgn: string, analysis: Analysis) => post<{ fp: string }>('/api/analysis', { pgn, analysis });
export const hasServer = async () => !!(await apiUrl());
export const globalStats = () => call<GlobalStats>('/api/stats/global');

/** Live notifications when the server finishes an analysis. */
export async function onServerAnalysis(listener: (fp: string, analysis: Analysis) => void): Promise<() => void> {
  const url = await apiUrl();
  if (!url) return () => undefined;
  const events = new EventSource(`${url}/api/events`);
  events.addEventListener('analysis', (e) => {
    const { fp } = JSON.parse((e as MessageEvent).data) as { fp: string };
    void call<Analysis>(`/api/analysis/${fp}`).then((a) => a && listener(fp, a));
  });
  return () => events.close();
}
