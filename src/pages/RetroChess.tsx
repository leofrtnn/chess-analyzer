/**
 * RetroChess: rebuild a target position from the initial position, in an exact number of half-moves, playing both
 * sides. Every legal sequence that reaches the target exactly is accepted. Progress is kept on this device.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { START_FEN, colorOf, fromUci, makeMove, parseFen, toFen, toSan, toUci, typeOf, type Move, type Position } from '../chess/chess';
import { PieceShape } from '../components/pieces';
import { frSan } from '../analysis/explain';
import { Board } from '../components/Board';
import { ChessCoach } from '../components/ChessCoach';
import { Progress, Tabs } from '../components/ui';
import { publish } from '../neuille/bus';
import PUZZLES from '../retro/puzzles.json';
import { check, differences, hint as findHint, readProgress, record, stillPossible, type Puzzle, type Result } from '../retro/retro';

const ALL = PUZZLES as Puzzle[];
const LEVELS: [Puzzle['level'], string][] = [['facile', 'Facile'], ['intermediaire', 'Intermédiaire'], ['difficile', 'Difficile']];
const THEME: Record<string, string> = { capture: 'Prise', roque: 'Roque', droits: 'Droits de roque', promotion: 'Promotion', tempo: 'Coups d’attente' };
const Themes = ({ list }: { list?: string[] }) => (list?.length ? <span className="flex flex-wrap gap-1">{list.map((t) => <span key={t} className="rounded-full border border-zinc-700 px-2 py-0.5 text-[11px] text-zinc-300">{THEME[t] ?? t}</span>)}</span> : null);
const time = (ms: number) => { const s = Math.round(ms / 1000); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')}`; };

/** Small board for the lists (no interaction), with the site's own pieces. */
function MiniBoard({ fen, size = 112 }: { fen: string; size?: number }) {
  const p = parseFen(fen);
  return (
    <svg viewBox="0 0 800 800" width={size} height={size} role="img" aria-label="Position cible" className="shrink-0 rounded-md shadow">
      {p.board.map((pc, i) => {
        const x = (i % 8) * 100, y = Math.floor(i / 8) * 100, dark = (i % 8 + Math.floor(i / 8)) % 2 === 1;
        return (
          <g key={i}>
            <rect x={x} y={y} width={100} height={100} fill={dark ? '#7a5c3e' : '#e9d8b4'} />
            {pc && <g transform={`translate(${x} ${y})`}><PieceShape type={typeOf(pc)} color={colorOf(pc)} /></g>}
          </g>
        );
      })}
    </svg>
  );
}

function Plies({ total, played }: { total: number; played: number }) {
  return (
    <div className="flex flex-wrap gap-1.5" aria-label={`${played} demi-coups joués sur ${total}`}>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} title={i % 2 ? 'Coup des Noirs' : 'Coup des Blancs'}
          className={`grid size-7 place-items-center rounded-full border text-[11px] font-bold transition ${i < played ? (i % 2 ? 'border-zinc-500 bg-zinc-900 text-zinc-200' : 'border-zinc-300 bg-zinc-100 text-zinc-900') : i === played ? 'border-gold text-gold ring-2 ring-gold/40' : 'border-zinc-700 text-zinc-600'}`}>
          {i + 1}
        </span>
      ))}
    </div>
  );
}

function Solve({ puzzle, onNext, onBack, onSaved }: { puzzle: Puzzle; onNext: (() => void) | null; onBack: () => void; onSaved: () => void }) {
  const [moves, setMoves] = useState<string[]>([]);
  const [state, setState] = useState<'play' | 'solved' | 'wrong' | 'shown'>('play');
  const [diff, setDiff] = useState<number[]>([]);
  const [hintMove, setHintMove] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [note, setNote] = useState('');
  const started = useRef(Date.now());
  const target = useMemo(() => parseFen(puzzle.target), [puzzle.target]);
  const [pos, last] = useMemo((): [Position, { from: number; to: number } | undefined] => {
    let p = parseFen(START_FEN), m: Move | undefined;
    for (const u of moves) { m = fromUci(p, u)!; p = makeMove(p, m); }
    return [p, m ? { from: m.from, to: m.to } : undefined];
  }, [moves]);
  const san = useMemo(() => { let p = parseFen(START_FEN); return moves.map((u) => { const m = fromUci(p, u)!, s = toSan(p, m); p = makeMove(p, m); return s; }); }, [moves]);
  const left = puzzle.plies - moves.length;
  const possible = state === 'play' && left > 0 ? stillPossible(pos, target, left) : true;
  const progress = readProgress()[puzzle.id];

  useEffect(() => { setMoves([]); setState('play'); setDiff([]); setHintMove(null); setNote(''); started.current = Date.now(); }, [puzzle.id]);
  // Neuille does not give the answer while a puzzle is being solved
  useEffect(() => { publish('playing', state === 'play'); return () => publish('playing', false); }, [state]);

  const play = (m: Move) => {
    if (state !== 'play' || left <= 0) return;
    const next = [...moves, toUci(m)];
    setMoves(next); setHintMove(null); setNote('');
    if (next.length === puzzle.plies) {
      const v = check(puzzle, next);
      if (v.ok) {
        const ms = Date.now() - started.current;
        record(puzzle.id, (r) => ({ ...r, solved: true, attempts: r.attempts + 1, bestMs: r.bestMs === null ? ms : Math.min(r.bestMs, ms), solvedAt: r.solvedAt ?? Date.now(), lastSolution: next }));
        setState('solved');
      } else {
        record(puzzle.id, (r) => ({ ...r, attempts: r.attempts + 1 }));
        setDiff(v.ok === false && v.diff ? v.diff : []); setState('wrong');
      }
      onSaved();
    }
  };
  const undo = () => { if (state === 'play' || state === 'wrong') { setMoves(moves.slice(0, -1)); setState('play'); setDiff([]); setHintMove(null); } };
  const restart = () => { setMoves([]); setState('play'); setDiff([]); setHintMove(null); setNote(''); };
  const askHint = () => {
    setSearching(true); setNote('');
    // let the button show that it is searching before the (bounded) search runs
    setTimeout(() => {
      const h = findHint(puzzle.target, puzzle.plies, moves, 40_000);
      let move = h.move;
      // the search is bounded; if it found nothing and the player follows the reference solution, give its next move
      if (!move && puzzle.solution.slice(0, moves.length).join() === moves.join()) move = puzzle.solution[moves.length] ?? null;
      setSearching(false);
      if (move) { setHintMove(move); record(puzzle.id, (r) => ({ ...r, hints: r.hints + 1 })); onSaved(); }
      else setNote(h.complete ? 'Depuis cette position, la cible n’est plus atteignable : annulez un ou plusieurs coups.' : 'Pas de suite trouvée rapidement depuis ici : essayez d’annuler un coup.');
    }, 30);
  };
  const show = async () => {
    setState('shown'); setDiff([]); setHintMove(null);
    for (let i = 0; i <= puzzle.solution.length; i++) { setMoves(puzzle.solution.slice(0, i)); await new Promise((r) => setTimeout(r, 450)); }
  };
  const hm = hintMove ? fromUci(pos, hintMove) : undefined;

  return (
    <div className="space-y-4">
      <button className="text-sm text-zinc-400 underline-offset-4 hover:underline" onClick={onBack}>← Tous les défis</button>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-gold">{LEVELS.find((l) => l[0] === puzzle.level)![1]} · défi {puzzle.id.slice(1)}{puzzle.title ? ` · ${puzzle.title}` : ''}</p>
              <h1 className="font-display text-2xl sm:text-3xl">Atteins la cible en <span className="text-gold">{puzzle.plies}</span> demi-coups</h1>
              <Themes list={puzzle.themes} />
            </div>
            <span className="text-sm text-zinc-400">Au trait : <b className="text-zinc-100">{pos.turn === 'w' ? 'les Blancs' : 'les Noirs'}</b></span>
          </div>
          {/* on a phone the target comes first, small, above the board */}
          <div className="card flex items-center gap-3 !p-2 lg:hidden">
            <MiniBoard fen={puzzle.target} size={132} />
            <p className="text-sm"><b>Position cible</b><br /><span className="text-zinc-400">{puzzle.solutions > 1 ? `${puzzle.solutions} chemins possibles` : 'un seul chemin'}</span></p>
          </div>
          <Plies total={puzzle.plies} played={moves.length} />
          <div className="mx-auto max-w-[640px]" data-testid="retro-board">
            <Board fen={toFen(pos)} flipped={false} last={last} onMove={state === 'play' ? play : undefined}
              marks={[...diff.map((s) => ({ square: s, color: '#ef4444' })), ...(hm ? [{ square: hm.from, color: '#fbbf24' }] : [])]}
              arrows={hm ? [{ uci: hintMove!, color: '#fbbf24' }] : []} />
          </div>
        </div>
        <aside className="min-w-0 space-y-3">
          <div className="card hidden !p-3 lg:block">
            <div className="mb-2 flex items-center justify-between text-sm"><b>Position cible</b><span className="text-zinc-400">{puzzle.solutions > 1 ? `${puzzle.solutions} chemins possibles` : 'un seul chemin'}</span></div>
            <div className="mx-auto max-w-[300px]"><Board fen={puzzle.target} flipped={false} /></div>
          </div>
          <ChessCoach mood={state === 'solved' ? 'proud' : state === 'wrong' ? 'sad' : state === 'shown' ? 'teacher' : possible ? 'focused' : 'sad'}
            title={state === 'solved' ? 'Position reconstruite !' : state === 'wrong' ? 'Pas tout à fait' : state === 'shown' ? 'Un chemin possible' : !possible ? 'Plus possible ainsi' : left === puzzle.plies ? 'À vous de jouer' : `Encore ${left} demi-coup${left > 1 ? 's' : ''}`}
            text={state === 'solved' ? `Réussi en ${time(Date.now() - started.current)}.${puzzle.solutions > 1 ? ` Il existe ${puzzle.solutions} suites différentes : toutes sont acceptées.` : ''}`
              : state === 'wrong' ? `Les ${puzzle.plies} demi-coups sont joués, mais ${diff.length} case${diff.length > 1 ? 's' : ''} diffère${diff.length > 1 ? 'nt' : ''} de la cible (en rouge). Annulez ou recommencez.`
              : state === 'shown' ? `Voici la suite trouvée par le générateur. ${puzzle.solutions > 1 ? 'D’autres existent.' : ''}`
              : !possible ? 'Il ne reste plus assez de coups pour atteindre la cible depuis cette position. Annulez un coup.'
              : 'Vous jouez les deux camps, Blancs puis Noirs. Toute suite légale qui arrive exactement sur la cible est acceptée.'} />
          {note && <p className="card !p-3 text-sm text-amber-200" role="status">{note}</p>}
          <div className="card !p-3">
            <b className="text-sm">Coups joués</b>
            <ol className="mt-1 flex min-h-6 flex-wrap gap-x-2 gap-y-1 text-sm" aria-label="Coups joués">
              {san.map((s, i) => <li key={i} className={i % 2 ? 'text-zinc-400' : ''}>{i % 2 === 0 && <span className="text-zinc-500">{i / 2 + 1}. </span>}{frSan(s)}</li>)}
              {!san.length && <li className="text-zinc-500">aucun</li>}
            </ol>
          </div>
          <div className="flex flex-wrap gap-2">
            {(state === 'play' || state === 'wrong') && <button className="btn" disabled={!moves.length} onClick={undo}>↶ Annuler</button>}
            <button className="btn" disabled={!moves.length && state === 'play'} onClick={restart}>↻ Recommencer</button>
            {state === 'play' && <button className="btn" disabled={searching} onClick={askHint}>{searching ? 'Recherche…' : 'Indice'}</button>}
            {state !== 'solved' && state !== 'shown' && <button className="btn" onClick={() => void show()}>Voir une solution</button>}
            {onNext && <button className="btn btn-primary" onClick={onNext}>Défi suivant →</button>}
          </div>
          {progress?.solved && state !== 'solved' && <p className="text-xs text-zinc-500">Déjà réussi{progress.bestMs !== null ? `, meilleur temps ${time(progress.bestMs)}` : ''}.</p>}
        </aside>
      </div>
    </div>
  );
}

export function RetroChess({ id, onRoute }: { id: string | null; onRoute: (id: string | null) => void }) {
  const [progress, setProgress] = useState<Record<string, Result>>(() => readProgress());
  const [level, setLevel] = useState<Puzzle['level']>(() => {
    const first = ALL.find((p) => !readProgress()[p.id]?.solved);
    return first?.level ?? 'facile';
  });
  const current = id ? ALL.find((p) => p.id === id) ?? null : null;
  const solved = ALL.filter((p) => progress[p.id]?.solved).length;
  if (id && !current) return <div className="card"><h1 className="text-xl font-bold">Ce défi n’existe pas.</h1><button className="btn mt-3" onClick={() => onRoute(null)}>Voir tous les défis</button></div>;
  if (current) {
    const list = ALL.filter((p) => p.level === current.level), i = list.indexOf(current);
    const next = list[i + 1] ?? ALL[ALL.indexOf(current) + 1] ?? null;
    return <Solve puzzle={current} onBack={() => onRoute(null)} onNext={next ? () => onRoute(next.id) : null} onSaved={() => setProgress(readProgress())} />;
  }
  const list = ALL.filter((p) => p.level === level);
  return (
    <div className="space-y-5">
      <header className="rise">
        <p className="text-xs font-semibold uppercase tracking-wider text-gold">Mode puzzle</p>
        <h1 className="font-display text-3xl sm:text-5xl">RetroChess</h1>
        <p className="mt-2 max-w-2xl text-zinc-300">Une position, un nombre exact de demi-coups. Rejouez la partie qui y mène depuis la position de départ, en jouant les deux camps. Plusieurs chemins existent souvent : tous ceux qui arrivent exactement sont acceptés.</p>
      </header>
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="card !p-3"><p className="text-xs text-zinc-400">Défis réussis</p><p className="text-2xl font-black">{solved}<span className="text-base text-zinc-500"> / {ALL.length}</span></p><Progress value={ALL.length ? solved / ALL.length : 0} /></div>
        {LEVELS.map(([k, label]) => { const l = ALL.filter((p) => p.level === k), s = l.filter((p) => progress[p.id]?.solved).length; return (
          <div key={k} className="card !p-3"><p className="text-xs text-zinc-400">{label}</p><p className="text-lg font-bold">{s} / {l.length}</p><Progress value={l.length ? s / l.length : 0} /></div>
        ); })}
      </div>
      <Tabs label="Niveau" value={level} onChange={setLevel} options={LEVELS} />
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Défis">
        {list.map((p) => { const r = progress[p.id]; return (
          <li key={p.id}>
            <button className="card flex w-full items-center gap-3 !p-3 text-left transition hover:-translate-y-0.5 hover:border-gold" onClick={() => onRoute(p.id)} data-puzzle={p.id}>
              <MiniBoard fen={p.target} />
              <span className="min-w-0">
                <span className="block text-sm font-bold">Défi {p.id.slice(1)}{p.title ? ` · ${p.title}` : ''} {r?.solved && <span className="text-emerald-400" aria-label="réussi">✓</span>}</span>
                <span className="block text-2xl font-black text-gold">{p.plies}<span className="ml-1 text-xs font-normal text-zinc-400">demi-coups</span></span>
                <Themes list={p.themes} />
                <span className="mt-1 block text-xs text-zinc-400">{p.solutions === 1 ? 'un seul chemin' : `${p.solutions} chemins`}{r ? ` · ${r.attempts} essai${r.attempts > 1 ? 's' : ''}` : ''}{r?.bestMs ? ` · ${time(r.bestMs)}` : ''}</span>
              </span>
            </button>
          </li>
        ); })}
      </ul>
      <p className="text-xs text-zinc-500">Chaque défi est vérifié : la cible vient d’une vraie suite de coups, et un solveur a compté toutes les suites qui y mènent exactement. La progression est gardée sur cet appareil.</p>
    </div>
  );
}
