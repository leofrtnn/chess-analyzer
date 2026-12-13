/**
 * Stockfish opponents. Weak levels look shallow and pick among the engine's own candidate moves, never more than
 * `window` centipawns below the best one; middle levels use Stockfish's own strength limiter; the top one is unlimited.
 * A playing style is a preference between candidates of nearly equal value.
 */
import { colorOf, fromUci, inCheck, legalMoves, makeMove, parseFen, typeOf, VALUE, type Move, type Position } from '../chess/chess';
import { parseInfo, startWorker, type Line } from '../engine/stockfish';

export interface Level { key: string; name: string; icon: string; note: string; depth: number; movetime: number; multipv: number; window: number; temperature: number; elo?: number; }
export const LEVELS: Level[] = [
  { key: 'beginner', name: 'Débutant', icon: '🌱', note: 'Regarde à peine 2 coups devant et se trompe souvent.', depth: 2, movetime: 300, multipv: 10, window: 600, temperature: 320 },
  { key: 'easy', name: 'Facile', icon: '🙂', note: 'Voit les prises simples, laisse passer des occasions.', depth: 3, movetime: 400, multipv: 6, window: 300, temperature: 130 },
  { key: 'medium', name: 'Intermédiaire', icon: '⚔️', note: 'Stockfish bridé (réglage UCI_Elo 1500).', depth: 12, movetime: 500, multipv: 1, window: 0, temperature: 0, elo: 1500 },
  { key: 'advanced', name: 'Avancé', icon: '🔥', note: 'Stockfish bridé (réglage UCI_Elo 1900).', depth: 16, movetime: 700, multipv: 1, window: 0, temperature: 0, elo: 1900 },
  { key: 'expert', name: 'Expert', icon: '🧠', note: 'Stockfish bridé (réglage UCI_Elo 2400).', depth: 18, movetime: 900, multipv: 1, window: 0, temperature: 0, elo: 2400 },
  { key: 'max', name: 'Très fort', icon: '👑', note: 'Stockfish sans bride, 1,5 s par coup.', depth: 30, movetime: 1500, multipv: 1, window: 0, temperature: 0 },
];
export type Style = 'balanced' | 'aggressive' | 'defensive' | 'tactical' | 'positional';
export const STYLES: Record<Style, [string, string]> = {
  balanced: ['Équilibré', '⚖️'], aggressive: ['Agressif', '🗡️'], defensive: ['Défensif', '🛡️'], tactical: ['Tactique', '💥'], positional: ['Positionnel', '🏰'],
};
/** A style needs candidates to choose from: depth and margin used instead of the strength limiter. */
const STYLED: Record<string, [depth: number, window: number]> = { medium: [8, 70], advanced: [10, 50], expert: [13, 35], max: [16, 20] };

const distance = (a: number, b: number) => Math.max(Math.abs((a % 8) - (b % 8)), Math.abs((a >> 3) - (b >> 3)));
/** How much a style likes a move, in centipawns of preference. */
export function liking(style: Style, pos: Position, m: Move): number {
  if (style === 'balanced') return 0;
  const next = makeMove(pos, m), check = inCheck(next), taken = m.captured ? VALUE[typeOf(m.captured)] : 0;
  const enemy = pos.board.indexOf(pos.turn === 'w' ? 'k' : 'K'), own = pos.board.indexOf(pos.turn === 'w' ? 'K' : 'k');
  const forward = ((m.from >> 3) - (m.to >> 3)) * (pos.turn === 'w' ? 1 : -1), type = typeOf(m.piece);
  if (style === 'aggressive') return (check ? 60 : 0) + (distance(m.from, enemy) - distance(m.to, enemy)) * 18 + Math.max(0, forward) * 8;
  if (style === 'defensive') return (m.flag === 'castle' ? 70 : 0) + (distance(m.from, own) - distance(m.to, own)) * 14 - Math.max(0, forward) * 10 + (taken && taken >= VALUE[type as 'p'] ? 30 : 0);
  if (style === 'tactical') return (check ? 45 : 0) + taken * 15 + legalMoves({ ...next, turn: pos.turn, ep: -1 }).filter((x) => x.captured).length * 12;
  const centre = (i: number) => 3.5 - Math.max(Math.abs((i % 8) - 3.5), Math.abs((i >> 3) - 3.5));
  return (m.flag === 'castle' ? 50 : 0) + (m.captured || check ? -30 : 15) + (type === 'k' || type === 'q' ? 0 : (centre(m.to) - centre(m.from)) * 20);
}

/** Picks the move to play among the engine's candidates (best first). */
export function choose(fen: string, lines: Line[], best: string, level: Level, style: Style, random = Math.random): string {
  const window = style === 'balanced' ? level.window : STYLED[level.key]?.[1] ?? level.window;
  const all = lines.filter(Boolean);
  if (!window || all.length < 2) return best;
  const value = (l: Line) => (l.mate !== undefined ? (l.mate > 0 ? 100000 - l.mate : -100000 - l.mate) : l.cp ?? 0);
  const top = Math.max(...all.map(value));
  // a forced mate that it can see is played, except by the beginner now and then
  if (top > 90000 && (level.key !== 'beginner' || random() < 0.6)) return all.find((l) => value(l) === top)!.pv[0];
  const pos = parseFen(fen);
  const pool = all.filter((l) => top - value(l) <= window).map((l) => {
    const m = fromUci(pos, l.pv[0]);
    return { uci: l.pv[0], score: value(l) - top + (m ? liking(style, pos, m) : 0) };
  });
  const temperature = level.temperature || 12;
  const high = Math.max(...pool.map((c) => c.score));
  const weights = pool.map((c) => Math.exp((c.score - high) / temperature));
  let r = random() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < pool.length; i++) if ((r -= weights[i]) <= 0) return pool[i].uci;
  return pool[pool.length - 1].uci;
}

export interface Bot { move(fen: string, level: Level, style: Style): Promise<string>; quit(): void; }
/** A bot has its own engine, so that analyses running elsewhere never make it wait. */
export async function createBot(): Promise<Bot> {
  const { worker } = await startWorker();
  let queue: Promise<unknown> = Promise.resolve(), closed = false;
  const think = (fen: string, level: Level, style: Style) => new Promise<string>((resolve, reject) => {
    if (closed) return reject(new Error('closed'));
    const styled = style !== 'balanced' ? STYLED[level.key] : undefined;
    const depth = styled ? styled[0] : level.depth, multipv = styled ? 5 : level.multipv, lines: Line[] = [];
    const watchdog = setTimeout(() => reject(new Error('Le bot ne répond plus.')), level.movetime + 30000);
    worker.onmessage = (e) => {
      for (const text of String(e.data).split('\n')) {
        const info = parseInfo(text);
        if (info) lines[info.multipv - 1] = info;
        if (text.startsWith('bestmove')) { clearTimeout(watchdog); resolve(choose(fen, lines, text.split(' ')[1], level, style)); }
      }
    };
    const limit = !!level.elo && !styled;
    worker.postMessage(`setoption name UCI_LimitStrength value ${limit}`);
    if (limit) worker.postMessage(`setoption name UCI_Elo value ${level.elo}`);
    worker.postMessage(`setoption name MultiPV value ${multipv}`);
    worker.postMessage(`position fen ${fen}`);
    worker.postMessage(`go depth ${depth} movetime ${level.movetime}`);
  });
  return {
    move(fen, level, style) { const p = queue.then(() => think(fen, level, style), () => think(fen, level, style)); queue = p.catch(() => undefined); return p; },
    quit() { closed = true; worker.terminate(); },
  };
}

/** Whether a side still has enough to give mate. */
export function canMate(board: string[], color: 'w' | 'b'): boolean {
  const own = board.filter((p) => p && colorOf(p) === color && typeOf(p) !== 'k').map(typeOf);
  return own.some((t) => 'pqr'.includes(t)) || own.length > 1;
}
