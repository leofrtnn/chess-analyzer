import { useMemo, useRef, useState } from 'react';
import { KIND_FR } from '../analysis/diagnose';
import { explain, frSan } from '../analysis/explain';
import { fromUci, lineToSan, makeMove, parseFen, toFen, toUci, type Move } from '../chess/chess';
import { Board, loadLook } from '../components/Board';
import { ChessCoach } from '../components/ChessCoach';
import { TimeChart } from '../components/TimeChart';
import { Card, Empty, Progress, Select, Stat } from '../components/ui';
import { fmt, type Analyzed } from '../stats/stats';
import { exercises, queue, readHistory, trainingStats, writeHistory, type Attempt, type Exercise } from '../stats/training';
import { date } from './Games';

export function Training({ username, analyzed, onOpen }: { username: string; analyzed: Analyzed[]; onOpen: (id: string, ply?: number) => void }) {
  const all = useMemo(() => exercises(analyzed), [analyzed]);
  const [history, setHistory] = useState(() => readHistory(username));
  const [kind, setKind] = useState('all');
  const [currentId, setCurrentId] = useState('');
  const list = useMemo(() => queue(all.filter((e) => kind === 'all' || e.kind === kind), history), [all, kind, currentId]);
  const exercise: Exercise | undefined = all.find((e) => e.id === currentId) ?? list[0];
  const s = useMemo(() => trainingStats(history), [history]);
  const kinds = [...new Set(all.map((e) => e.kind))];

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-black">Entraînement</h1>
      {!exercise ? <Empty mood="teacher">Aucun exercice pour l’instant. Analyse des parties : chaque erreur et chaque gaffe deviendra une position à retravailler.</Empty> : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Select label="Type d’exercice" value={kind} onChange={(k) => { setKind(k); setCurrentId(''); }} options={[['all', `Tous (${all.length})`], ...kinds.map((k): [string, string] => [k, `${KIND_FR[k]} (${all.filter((e) => e.kind === k).length})`])]} />
            <span className="text-xs text-zinc-500">Tirés de {analyzed.length} parties analysées.</span>
          </div>
          <Puzzle key={exercise.id} exercise={exercise} onOpen={onOpen}
            onStart={() => setCurrentId(exercise.id)}
            onAttempt={(a) => { const next = [...history, a]; setHistory(next); writeHistory(username, next); }}
            onNext={() => { const next = queue(all.filter((e) => (kind === 'all' || e.kind === kind) && e.id !== exercise.id), readHistory(username))[0]; setCurrentId(next?.id ?? ''); }} />
        </>
      )}
      <Card title="Mes résultats" note="Un exercice compte comme réussi s’il est trouvé du premier coup, sans indice ni solution. Historique enregistré sur cet appareil.">
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          <Stat label="Exercices tentés" value={s.n} />
          <Stat label="Réussite" value={fmt(s.rate, ' %', 0)} color="#34d399" />
          <Stat label="Temps moyen" value={fmt(s.seconds, ' s', 0)} />
          <Stat label="Progression" value={s.recent === null ? '—' : `${s.recent >= s.before! ? '+' : ''}${(s.recent - s.before!).toFixed(0)} pt`} hint={s.recent === null ? 'à partir de 20 essais' : '10 derniers vs 10 précédents'} />
        </div>
        {s.byKind.length > 0 && <ul className="mt-3 space-y-2">{s.byKind.map((k) => <li key={k.kind} className="text-sm"><div className="flex justify-between"><span>{KIND_FR[k.kind]}{k.n >= 5 && k.rate >= 80 ? ' · maîtrisé' : k.n >= 3 && k.rate < 50 ? ' · difficulté récurrente' : ''}</span><span className="text-zinc-400">{k.rate.toFixed(0)} % sur {k.n}</span></div><Progress value={k.rate / 100} /></li>)}</ul>}
        {history.length >= 5 && <div className="mt-3"><TimeChart name="Réussite aux exercices" height={180} min={0} max={100} format={(v) => `${Math.round(v)} %`} points={history.map((h, i) => { const l = history.slice(Math.max(0, i - 9), i + 1); return { label: new Date(h.at).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' }), value: (100 * l.filter((x) => x.ok && !x.hint).length) / l.length }; })} /></div>}
      </Card>
    </div>
  );
}

function Puzzle({ exercise, onStart, onAttempt, onNext, onOpen }: { exercise: Exercise; onStart: () => void; onAttempt: (a: Attempt) => void; onNext: () => void; onOpen: (id: string, ply?: number) => void }) {
  const { move } = exercise;
  const start = useRef(Date.now());
  const recorded = useRef(false);
  const [hint, setHint] = useState(0);
  const [state, setState] = useState<'try' | 'wrong' | 'solved' | 'shown'>('try');
  const [fen, setFen] = useState(move.fenBefore);
  const [last, setLast] = useState<{ from: number; to: number } | undefined>(undefined);
  // only the first answer counts
  const record = (ok: boolean) => { if (recorded.current) return; recorded.current = true; onStart(); onAttempt({ id: exercise.id, ok, ms: Date.now() - start.current, hint: hint > 0, kind: exercise.kind, at: Date.now() }); };
  const best = fromUci(parseFen(move.fenBefore), move.bestUci)!;
  const reveal = (m: Move) => { setFen(toFen(makeMove(parseFen(move.fenBefore), m))); setLast({ from: m.from, to: m.to }); };
  const play = (m: Move) => {
    onStart();
    const san = lineToSan(move.fenBefore, [toUci(m)], 1)[0] ?? '';
    if (toUci(m) === move.bestUci || san.endsWith('#')) { record(true); reveal(m); setState('solved'); }
    else { record(false); setState('wrong'); }
  };
  const done = state === 'solved' || state === 'shown';
  const info = useMemo(() => explain({ ...move }, true), [move]);
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,26rem)_1fr]">
      <div className="mx-auto w-full max-w-md">
        <Board fen={fen} flipped={exercise.flipped} look={loadLook()} last={last} onMove={done ? undefined : play}
          marks={hint > 0 && !done ? [{ square: best.from, color: '#fbbf24' }] : []} arrows={state === 'shown' || hint > 1 && !done ? [{ uci: move.bestUci, color: '#22c55e' }] : []} />
      </div>
      <div className="space-y-3">
        <ChessCoach mood={state === 'solved' ? 'proud' : state === 'wrong' ? 'sad' : state === 'shown' ? 'teacher' : 'focused'}
          title={state === 'solved' ? 'Trouvé !' : state === 'wrong' ? 'Pas celui-là' : state === 'shown' ? 'La solution' : `${parseFen(move.fenBefore).turn === 'w' ? 'Les Blancs' : 'Les Noirs'} jouent`}
          text={done ? `Le meilleur coup était ${frSan(move.bestSan)}. Dans la partie tu avais joué ${frSan(move.san)}. ${info.headline}`
            : state === 'wrong' ? 'Réessaie, ou demande un indice.' : `${KIND_FR[exercise.kind]} contre ${exercise.opponent}, le ${date(exercise.date)}. Trouve mieux que ce que tu as joué.`} />
        {done && <div className="card !p-3 text-sm"><p><b>Suite du moteur :</b> {move.pv.map(frSan).join(' ')}</p><p className="mt-1 text-zinc-400">{info.strategic[0]}</p></div>}
        <div className="flex flex-wrap gap-2">
          {!done && <button className="btn" disabled={hint >= 2} onClick={() => { onStart(); setHint(hint + 1); }}>{hint ? 'Autre indice' : 'Indice'}</button>}
          {!done && <button className="btn" onClick={() => { record(false); reveal(best); setState('shown'); }}>Voir la solution</button>}
          <button className="btn" onClick={() => onOpen(exercise.gameId, move.ply - 1)}>Revoir la partie</button>
          <button className="btn btn-primary" onClick={onNext}>Exercice suivant</button>
        </div>
      </div>
    </div>
  );
}
