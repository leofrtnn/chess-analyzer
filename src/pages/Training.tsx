import { useEffect, useMemo, useRef, useState } from 'react';
import { ask, publish } from '../neuille/bus';
import { explain, frSan } from '../analysis/explain';
import { fromUci, lineToSan, makeMove, parseFen, toFen, toUci, type Move } from '../chess/chess';
import { Board } from '../components/Board';
import { ChessCoach } from '../components/ChessCoach';
import { TimeChart } from '../components/TimeChart';
import { Card, Empty, PageHead, Progress, Select, Stat } from '../components/ui';
import { fmt, type Analyzed } from '../stats/stats';
import { THEME_FR, exercises, next, readHistory, trainingStats, writeHistory, type Attempt, type Exercise } from '../stats/training';
import { date } from './Games';
import { markPractice } from '../stats/week';
import { playSound } from '../sound/play';

export function Training({ username, analyzed, onOpen }: { username: string; analyzed: Analyzed[]; onOpen: (id: string, ply?: number) => void }) {
  const all = useMemo(() => exercises(analyzed), [analyzed]);
  const [history, setHistory] = useState(() => readHistory(username));
  const [kind, setKind] = useState('all');
  const [currentId, setCurrentId] = useState(() => { try { const id = sessionStorage.getItem('dailyPuzzle') ?? ''; sessionStorage.removeItem('dailyPuzzle'); return id; } catch { return ''; } });
  const [round, setRound] = useState(0);
  const [revision, setRevision] = useState(false);
  const pool = useMemo(() => all.filter((e) => kind === 'all' || e.kind === kind), [all, kind]);
  const suggested = useMemo(() => next(pool, history, revision), [pool, revision, currentId]);
  const exercise: Exercise | undefined = all.find((e) => e.id === currentId) ?? suggested;
  const s = useMemo(() => trainingStats(history), [history]);
  const kinds = [...new Set(all.map((e) => e.kind))];
  const choose = (k: string) => { setKind(k); setCurrentId(''); document.getElementById('exercise')?.scrollIntoView({ block: 'nearest' }); };

  return (
    <div className="space-y-4">
      <PageHead title="Entraînement">Les positions de vos parties où un meilleur coup existait. À vous de le trouver.</PageHead>
      <div id="exercise" className="flex flex-wrap items-center gap-2">
        <Select label="Thème" value={kind} onChange={choose} options={[['all', `Tous les thèmes (${all.length})`], ...kinds.map((k): [string, string] => [k, `${THEME_FR[k]} (${all.filter((e) => e.kind === k).length})`])]} />
        <label className="text-sm text-zinc-300"><input type="checkbox" className="accent-violet" checked={revision} onChange={(e) => { setRevision(e.target.checked); setCurrentId(''); }} /> Réviser les exercices déjà faits</label>
        <span className="text-xs text-zinc-500">{all.length} positions issues de {new Set(all.map((e) => e.gameId)).size} parties.</span>
      </div>
      {!exercise ? <Empty mood="teacher">{all.length ? 'Plus d’exercice neuf dans cette sélection. Change de thème, coche « Réviser » ou analyse d’autres parties.' : 'Aucun exercice pour l’instant. Analyse des parties : leurs positions deviendront des exercices.'}</Empty> : (
        <Puzzle key={`${exercise.id}|${round}`} exercise={exercise} onRestart={() => { setCurrentId(exercise.id); setRound(round + 1); }} onOpen={onOpen}
          onStart={() => setCurrentId(exercise.id)}
          onAttempt={(a) => { markPractice(); const list = [...history, a]; setHistory(list); writeHistory(username, list); }}
          onNext={() => setCurrentId(next(pool.filter((e) => e.id !== exercise.id), readHistory(username), revision)?.id ?? '')} />
      )}
      <Card title="Mes résultats" note="Un exercice compte comme réussi s’il est trouvé du premier coup, sans indice ni solution. Historique enregistré sur cet appareil.">
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          <Stat label="Exercices réalisés" value={s.n} />
          <Stat label="Parties différentes" value={s.games} />
          <Stat label="Thèmes travaillés" value={s.byKind.length} />
          <Stat label="Réussite" value={fmt(s.rate, ' %', 0)} color="#34d399" />
          <Stat label="Temps moyen" value={fmt(s.seconds, ' s', 0)} />
          <Stat label="Progression" value={s.recent === null ? '—' : `${s.recent >= s.before! ? '+' : ''}${(s.recent - s.before!).toFixed(0)} pt`} hint={s.recent === null ? 'à partir de 20 essais' : '10 derniers vs 10 précédents'} />
        </div>
        {s.byKind.length > 0 && <>
          <p className="mt-3 text-sm"><b className="text-mint">Maîtrisés :</b> {s.mastered.map((k) => THEME_FR[k]).join(', ') || 'aucun pour l’instant (5 essais, 80 %)'}</p>
          <p className="mt-1 text-sm"><b style={{ color: '#ff6b81' }}>À retravailler :</b> {s.weak.map((k) => THEME_FR[k]).join(', ') || 'aucun'}</p>
          <ul className="mt-2 space-y-2">{s.byKind.map((k) => <li key={k.kind}><button className="w-full cursor-pointer rounded-lg p-1 text-left text-sm hover:bg-raised" onClick={() => choose(k.kind)}><span className="flex justify-between"><span>{THEME_FR[k.kind]} ›</span><span className="text-zinc-400">{k.rate.toFixed(0)} % sur {k.n}</span></span><Progress value={k.rate / 100} /></button></li>)}</ul>
        </>}
        {history.length >= 5 && <div className="mt-3"><TimeChart name="Réussite aux exercices" height={180} min={0} max={100} format={(v) => `${Math.round(v)} %`} points={history.map((h, i) => { const l = history.slice(Math.max(0, i - 9), i + 1); return { label: new Date(h.at).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' }), value: (100 * l.filter((x) => x.ok && !x.hint).length) / l.length }; })} /></div>}
      </Card>
    </div>
  );
}

function Puzzle({ exercise, onRestart, onStart, onAttempt, onNext, onOpen }: { exercise: Exercise; onRestart: () => void; onStart: () => void; onAttempt: (a: Attempt) => void; onNext: () => void; onOpen: (id: string, ply?: number) => void }) {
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
    // the move itself sounds on the board; then the verdict
    if (toUci(m) === move.bestUci || san.endsWith('#')) { record(true); reveal(m); setState('solved'); playSound('correct', 0.2); }
    else { record(false); setState('wrong'); playSound('wrong'); }
  };
  const done = state === 'solved' || state === 'shown';
  const info = useMemo(() => explain({ ...move }, true), [move]);
  const mineInGame = exercise.source === 'mistake';
  const [wrong, setWrong] = useState(0);
  useEffect(() => { if (state === 'wrong') setWrong((n) => n + 1); }, [state]);
  useEffect(() => {
    const PIECES = { p: 'pion', n: 'cavalier', b: 'fou', r: 'tour', q: 'dame', k: 'roi' } as const;
    publish('exercise', { id: exercise.id, theme: THEME_FR[exercise.kind], fen: move.fenBefore, solved: done, wrong, hints: hint, piece: PIECES[best.piece.toLowerCase() as keyof typeof PIECES], solution: done ? { best: move.bestSan, line: move.pv } : undefined });
    return () => publish('exercise', undefined);
  }, [exercise.id, done, wrong, hint]);
  return (
    <div className="board-grid">
      <div className="g-board min-w-0">
        <Board key={exercise.id} annotate fen={fen} flipped={exercise.flipped} last={last} onMove={done ? undefined : play}
          marks={hint > 0 && !done ? [{ square: best.from, color: '#fbbf24' }] : []} arrows={state === 'shown' || hint > 1 && !done ? [{ uci: move.bestUci, color: '#22c55e' }] : []} />
      </div>
      <div className="g-top min-w-0 space-y-3">
        <ChessCoach mood={state === 'solved' ? 'proud' : state === 'wrong' ? 'sad' : state === 'shown' ? 'teacher' : 'focused'}
          title={state === 'solved' ? 'Trouvé !' : state === 'wrong' ? 'Pas celui-là' : state === 'shown' ? 'La solution' : `${parseFen(move.fenBefore).turn === 'w' ? 'Les Blancs' : 'Les Noirs'} jouent`}
          text={done ? `Le meilleur coup était ${frSan(move.bestSan)}. ${mineInGame ? `Dans la partie tu avais joué ${frSan(move.san)}. ${info.headline}` : `Dans la partie, ${frSan(move.san)} avait été joué.`}`
            : state === 'wrong' ? 'Réessaie, ou demande un indice.' : `${mineInGame ? 'Tiré d’une de tes erreurs' : 'Une découverte'}, contre ${exercise.opponent}, le ${date(exercise.date)}. Trouve le meilleur coup.`} />
        {done && <div className="card !p-3 text-sm"><p><b>Suite du moteur :</b> {move.pv.map(frSan).join(' ')}</p><p className="mt-1 text-zinc-400">{info.strategic[0]}</p></div>}
        <div className="flex flex-wrap gap-2">
          {!done && <button className="btn" disabled={hint >= 2} onClick={() => { onStart(); setHint(hint + 1); }}>{hint ? 'Autre indice' : 'Indice'}</button>}
          {!done && <button className="btn" onClick={() => { record(false); reveal(best); setState('shown'); }}>Voir la solution</button>}
          {state !== 'try' && <button className="btn" onClick={onRestart}>↻ Recommencer</button>}
          <button className="btn" onClick={() => onOpen(exercise.gameId, move.ply - 1)}>Revoir la partie</button>
          <button className="btn" onClick={() => ask()}>Demander à Neuille</button>
          <button className="btn btn-primary" onClick={onNext}>Exercice suivant</button>
        </div>
      </div>
    </div>
  );
}
