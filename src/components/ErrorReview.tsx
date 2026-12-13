/** Only the moves to learn from, one tap to put the board on each. */
import { useState } from 'react';
import type { AnalyzedMove } from '../analysis/analyze';
import { frSan } from '../analysis/explain';
import { lossOf, moveLabel } from '../analysis/summary';

const KINDS = [
  ['blunder', 'Gaffes', (m: AnalyzedMove) => m.category === 'blunder'],
  ['mistake', 'Erreurs', (m: AnalyzedMove) => m.category === 'mistake'],
  ['inaccuracy', 'Imprécisions', (m: AnalyzedMove) => m.category === 'inaccuracy'],
  ['tactic', 'Tactiques manquées', (m: AnalyzedMove) => m.missedTactic],
  ['mate', 'Mats ratés', (m: AnalyzedMove) => m.missedMate],
] as const;
export const toReview = (moves: AnalyzedMove[], me: 'w' | 'b') => moves.filter((m) => m.color === me && KINDS.some(([, , is]) => is(m)));

export function ErrorReview({ moves, me, ply, onGo, onClose }: { moves: AnalyzedMove[]; me: 'w' | 'b'; ply: number; onGo: (ply: number) => void; onClose: () => void }) {
  const all = toReview(moves, me);
  const [kind, setKind] = useState('all');
  const shown = kind === 'all' ? all : all.filter(KINDS.find((k) => k[0] === kind)![2]);
  const at = shown.findIndex((m) => m.ply === ply);
  const step = (by: number) => { const next = by > 0 ? shown.find((m) => m.ply > ply) ?? shown[0] : [...shown].reverse().find((m) => m.ply < ply) ?? shown[shown.length - 1]; if (next) onGo(next.ply); };
  return (
    <section className="card !p-3" aria-label="Revoir mes erreurs">
      <div className="flex items-center gap-2"><h2 className="mr-auto font-semibold">Mes erreurs à revoir</h2><button className="btn !py-1 !text-xs" onClick={onClose}>Fermer</button></div>
      <div className="my-2 flex flex-wrap gap-1.5">
        <button className={`btn !rounded-full !px-3 !py-1 !text-xs ${kind === 'all' ? 'btn-primary' : ''}`} aria-pressed={kind === 'all'} onClick={() => setKind('all')}>Tout ({all.length})</button>
        {KINDS.map(([k, label, is]) => { const n = all.filter(is).length; return n > 0 && <button key={k} className={`btn !rounded-full !px-3 !py-1 !text-xs ${kind === k ? 'btn-primary' : ''}`} aria-pressed={kind === k} onClick={() => { setKind(k); const first = all.find(is); if (first) onGo(first.ply); }}>{label} ({n})</button>; })}
      </div>
      {!shown.length ? <p className="text-sm text-zinc-400">Rien à revoir : aucune erreur détectée de ton côté.</p> : (
        <>
          <ul className="max-h-44 space-y-1 overflow-y-auto">{shown.map((m) => (
            <li key={m.ply}><button className={`flex w-full cursor-pointer justify-between gap-2 rounded px-2 py-1 text-left text-sm ${m.ply === ply ? 'bg-violet/35' : 'hover:bg-raised'}`} onClick={() => onGo(m.ply)}>
              <span>{moveLabel(m)}{m.bestUci !== m.uci && <span className="text-zinc-400"> · mieux : {frSan(m.bestSan)}</span>}</span><span className="text-zinc-500">−{lossOf(m).toFixed(0)}</span></button></li>
          ))}</ul>
          <div className="mt-2 flex items-center justify-between text-sm"><button className="btn !py-1" onClick={() => step(-1)}>‹ Précédente</button><span className="text-zinc-400">{at >= 0 ? at + 1 : '–'} / {shown.length}</span><button className="btn !py-1" onClick={() => step(1)}>Suivante ›</button></div>
        </>
      )}
    </section>
  );
}
