import type { GlobalStats } from '../src/library/server';
import type { Database } from './db';

/** Every figure is computed from the stored games; nothing is estimated. */
export function globalStats(db: Database): GlobalStats {
  const count = (sql: string) => db.one<{ n: number }>(sql)!.n;
  const results = db.one<{ white: number; black: number; draw: number }>(
    "SELECT COALESCE(SUM(result='1-0'),0) white, COALESCE(SUM(result='0-1'),0) black, COALESCE(SUM(result='1/2-1/2'),0) draw FROM games")!;
  const openings = db.all<GlobalStats['openings'][number]>(
    "SELECT COALESCE(eco,'') eco, COALESCE(opening, eco, 'Ouverture inconnue') name, COUNT(*) games, SUM(result='1-0') white, SUM(result='1/2-1/2') draw, SUM(result='0-1') black FROM games GROUP BY name ORDER BY games DESC LIMIT 10");
  // one row per player and per analyzed game
  const sides = `SELECT g.white_elo elo, a.white_accuracy acc, a.white_blunders bl FROM analyses a JOIN games g USING (fp)
    UNION ALL SELECT g.black_elo, a.black_accuracy, a.black_blunders FROM analyses a JOIN games g USING (fp)`;
  const bands = db.all<GlobalStats['bands'][number] & { low: number }>(
    `SELECT CASE WHEN elo IS NULL THEN 'Classement inconnu' WHEN elo < 800 THEN 'moins de 800' WHEN elo < 1200 THEN '800–1199' WHEN elo < 1600 THEN '1200–1599' WHEN elo < 2000 THEN '1600–1999' ELSE '2000 et plus' END band,
      MIN(COALESCE(elo, 99999)) low, COUNT(*) games, AVG(acc) accuracy, AVG(bl) blundersPerGame FROM (${sides}) GROUP BY band ORDER BY low`);
  const overall = db.one<{ accuracy: number | null; blundersPerGame: number | null; accuracyGames: number }>(`SELECT AVG(acc) accuracy, AVG(bl) blundersPerGame, COUNT(acc) accuracyGames FROM (${sides})`)!;
  return {
    games: count('SELECT COUNT(*) n FROM games'), analyzed: count('SELECT COUNT(*) n FROM analyses'),
    queued: count("SELECT COUNT(*) n FROM jobs WHERE status IN ('queued','running','quick')"), positions: count('SELECT COUNT(*) n FROM positions'),
    results: { white: results.white, black: results.black, draw: results.draw }, openings, bands: bands.map(({ low: _, ...b }) => b), ...overall, updatedAt: Date.now(),
  };
}
