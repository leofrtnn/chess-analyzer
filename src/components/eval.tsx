/** Advantage in pawns: the vertical bar next to the board and the helpers shared with the curve. */
import { formatScore, winChance, type Score } from '../analysis/analyze';

export const pawns = (s: Score, limit = 10) =>
  s.winner ? (s.winner === 'w' ? limit : -limit) : s.mate !== undefined ? (s.mate > 0 ? limit : -limit) : Math.max(-limit, Math.min(limit, (s.cp ?? 0) / 100));
export const signed = (v: number) => (v > 0 ? `+${v}` : String(v));
export const leader = (s: Score) => {
  if (s.winner) return s.winner === 'w' ? 'Les Blancs ont gagné' : 'Les Noirs ont gagné';
  if (s.mate !== undefined) return `Mat en ${Math.abs(s.mate)} pour les ${s.mate > 0 ? 'Blancs' : 'Noirs'}`;
  const p = (s.cp ?? 0) / 100;
  return Math.abs(p) < 0.5 ? 'Position équilibrée' : `${Math.abs(p) < 1.5 ? 'Léger avantage' : Math.abs(p) < 4 ? 'Net avantage' : 'Avantage décisif'} ${p > 0 ? 'blanc' : 'noir'}`;
};

export function EvalBar({ score, flipped }: { score: Score | undefined; flipped: boolean }) {
  const height = score ? winChance(score) : 50;
  const text = score ? (score.mate !== undefined || score.winner ? formatScore(score) : Math.abs((score.cp ?? 0) / 100).toFixed(1)) : '…';
  const whiteLeads = height >= 50;
  return (
    <div className="eval-bar relative w-7 shrink-0 overflow-hidden rounded-md bg-[#35304f]" role="img" aria-label={score ? `Évaluation ${formatScore(score)}, ${leader(score)}` : 'Évaluation en cours'} title={score ? leader(score) : undefined}>
      <div className={`absolute inset-x-0 bg-zinc-100 transition-[height] duration-300 ${flipped ? 'top-0' : 'bottom-0'}`} style={{ height: `${height}%` }} />
      {[5, 3, 1, 0, -1, -3, -5].map((p) => {
        const at = winChance({ cp: p * 100 });
        return <span key={p} className="absolute inset-x-0 flex items-center justify-between px-0.5 mix-blend-difference" style={{ [flipped ? 'top' : 'bottom']: `calc(${at}% - 0.5px)` }}><i className="h-px w-1.5 bg-zinc-400" />{p !== 0 && Math.abs(p) !== 1 && <em className="text-[8px] not-italic text-zinc-400">{Math.abs(p)}</em>}<i className={`h-px bg-zinc-400 ${p === 0 ? 'w-3' : 'w-1.5'}`} /></span>;
      })}
      <span className={`absolute inset-x-0 text-center text-[10px] font-black ${whiteLeads !== flipped ? 'bottom-0.5' : 'top-0.5'} ${whiteLeads ? 'text-zinc-900' : 'text-white'}`}>{text}</span>
    </div>
  );
}
