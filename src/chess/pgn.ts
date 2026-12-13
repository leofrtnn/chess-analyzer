import { START_FEN, fromSan, makeMove, parseFen, toFen, toSan, toUci } from './chess';

export interface PgnMove { san: string; uci: string; from: number; to: number; fenBefore: string; fenAfter: string; clock?: number; spent?: number; }
export interface ParsedGame { headers: Record<string, string>; moves: PgnMove[]; }

const seconds = (t: string) => t.split(':').reduce((a, x) => a * 60 + Number(x), 0);

export function parsePgn(pgn: string, timeControl = ''): ParsedGame {
  const headers: Record<string, string> = {};
  for (const [, k, v] of pgn.matchAll(/\[(\w+)\s+"([^"]*)"\]/g)) headers[k] = v;
  let text = pgn.replace(/^\s*\[\w+\s+"[^\n]*\]\s*$/gm, '');
  while (/\([^()]*\)/.test(text.replace(/\{[^}]*\}/g, ''))) {
    const next = text.replace(/\([^(){}]*(\{[^}]*\}[^(){}]*)*\)/g, ' ');
    if (next === text) break;
    text = next;
  }
  const [base, inc] = (timeControl || headers.TimeControl || '').split('+').map(Number);
  const live = Number.isFinite(base) && base > 0;
  const clocks: Record<string, number> = { w: live ? base : NaN, b: live ? base : NaN };
  let pos = parseFen(headers.FEN || START_FEN);
  const moves: PgnMove[] = [];
  for (const [token] of text.matchAll(/\{[^}]*\}|[^\s{}]+/g)) {
    if (token.startsWith('{')) {
      const clk = token.match(/\[%clk\s+([\d:.]+)\]/);
      const last = moves[moves.length - 1];
      if (clk && last) {
        last.clock = seconds(clk[1]);
        const side = last.fenBefore.split(' ')[1];
        if (live) {
          last.spent = Math.max(0, +(clocks[side] - last.clock + (inc || 0)).toFixed(1));
          clocks[side] = last.clock;
        }
      }
      continue;
    }
    const san = token.replace(/^\d+\.+/, '');
    if (!san || /^(1-0|0-1|1\/2-1\/2|\*|\$\d+)$/.test(san)) continue;
    const m = fromSan(pos, san);
    if (!m) throw new Error(`Unreadable move "${san}" in PGN`);
    const next = makeMove(pos, m);
    moves.push({ san: toSan(pos, m), uci: toUci(m), from: m.from, to: m.to, fenBefore: toFen(pos), fenAfter: toFen(next) });
    pos = next;
  }
  return { headers, moves };
}
