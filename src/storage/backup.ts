/** Everything saved on this device as one file, to keep it safe or move it to another device without a server. */
import { parsePgn } from '../chess/pgn';
import { fingerprint } from '../library/pgnfile';
import { matchesGame } from '../library/shared';
import { addGames, allData, saveResult } from './db';
import type { Game } from '../api/chesscom';

const LOCAL = /^(training|goals)\||^(favorites|recent|prefs|annotations|neuille\.chats)$/;

export async function createBackup(): Promise<string> {
  const { rows, results } = await allData();
  const local: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; if (LOCAL.test(k)) local[k] = localStorage.getItem(k)!; }
  return JSON.stringify({ app: 'neuillechess', version: 1, games: rows.map((r) => ({ owner: r.owner, game: r.game })), results, local });
}

export async function restoreBackup(text: string): Promise<{ games: number; analyses: number }> {
  const data = JSON.parse(text) as { app?: string; games?: { owner: string; game: Game }[]; results?: { fp: string; analysis: unknown }[]; local?: Record<string, string> };
  if (data.app !== 'neuillechess' || !Array.isArray(data.games) || !Array.isArray(data.results)) throw new Error('Ce fichier n’est pas une sauvegarde NeuilleChess.');
  const byFp = new Map(data.results.map((r) => [r.fp, r.analysis]));
  const owners = new Map<string, Game[]>();
  let analyses = 0, games = 0;
  for (const { owner, game } of data.games) {
    if (typeof owner !== 'string' || typeof game?.pgn !== 'string') continue;
    try {
      const fp = fingerprint(game.pgn), a = byFp.get(fp);
      if (a && matchesGame(a, parsePgn(game.pgn, game.timeControl).moves)) { await saveResult(fp, a); analyses++; }
      owners.set(owner, [...(owners.get(owner) ?? []), game]);
      games++;
    } catch { /* one unreadable game does not stop the others */ }
  }
  for (const [owner, list] of owners) await addGames(owner, list);
  for (const [k, v] of Object.entries(data.local ?? {})) if (LOCAL.test(k) && typeof v === 'string' && localStorage.getItem(k) === null) localStorage.setItem(k, v);
  return { games, analyses };
}
