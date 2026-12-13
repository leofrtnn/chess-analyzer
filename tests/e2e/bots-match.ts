// Runs in the browser, with the real Stockfish: each level plays the one below it.
import { createBot, LEVELS, STYLES, type Style } from '../../src/play/bots';
import { ending, replay, type Setup } from '../../src/play/game';
import { legalMoves, toUci, typeOf, colorOf, VALUE } from '../../src/chess/chess';

const setup: Setup = { level: 'easy', style: 'balanced', color: 'w', clock: '', assisted: false, advice: false, goal: 'none' };
/** Points of the white side: 1, 0.5 or 0. A game too long is judged on material. */
async function play(white: number, black: number) {
  const bots = [await createBot(), await createBot()], moves: string[] = [];
  let points: number | undefined;
  while (points === undefined) {
    const end = ending(setup, moves);
    if (end) { points = end.winner === 'w' ? 1 : end.winner === 'b' ? 0 : 0.5; break; }
    const { pos, fen } = replay(setup, moves);
    if (moves.length >= 160) {
      const material = pos.board.reduce((s, p) => (p && typeOf(p) !== 'k' ? s + VALUE[typeOf(p)] * (colorOf(p) === 'w' ? 1 : -1) : s), 0);
      points = material >= 3 ? 1 : material <= -3 ? 0 : 0.5; break;
    }
    const side = pos.turn === 'w' ? 0 : 1;
    const uci = await bots[side].move(fen, LEVELS[side ? black : white], 'balanced');
    if (!legalMoves(pos).some((m) => toUci(m) === uci)) throw new Error(`illegal move ${uci} in ${fen}`);
    moves.push(uci);
  }
  bots.forEach((b) => b.quit());
  return { points, plies: moves.length };
}
(window as unknown as Record<string, unknown>).match = async () => {
  const out: string[] = [];
  let strongerTotal = 0, games = 0;
  const weaker: string[] = [];
  for (let i = 0; i + 1 < LEVELS.length; i++) {
    // the two weak levels are the noisiest: more games for them
    const pairs = i < 2 ? 3 : 1;
    let score = 0;
    const plies: number[] = [];
    for (let k = 0; k < pairs; k++) {
      const a = await play(i + 1, i), b = await play(i, i + 1);
      score += a.points + (1 - b.points);
      plies.push(a.plies, b.plies);
    }
    strongerTotal += score; games += 2 * pairs;
    out.push(`${LEVELS[i + 1].name} vs ${LEVELS[i].name}: ${score}/${2 * pairs} (demi-coups ${plies.join(', ')})`);
    if (score < pairs) weaker.push(out[out.length - 1]);
    console.log(out[out.length - 1]);
  }
  // every style, at every styled level, must produce legal moves
  const bot = await createBot();
  for (const level of LEVELS) for (const style of Object.keys(STYLES) as Style[]) {
    const { pos, fen } = replay(setup, ['e2e4', 'e7e5', 'g1f3']);
    const uci = await bot.move(fen, level, style);
    if (!legalMoves(pos).some((m) => toUci(m) === uci)) throw new Error(`illegal move for ${level.key} ${style}`);
  }
  bot.quit();
  return { out, strongerTotal, games, weaker };
};
