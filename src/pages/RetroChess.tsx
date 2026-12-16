/**
 * RetroChess, the game: rebuild a target position from the initial position in an exact number of half-moves, playing
 * both sides. Six worlds with their own rule (chrono, memory, no safety net), stars, levels, achievements, a daily
 * puzzle with a streak and a three-minute rush. Every legal sequence reaching the target exactly is accepted.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { START_FEN, colorOf, fromUci, makeMove, parseFen, toFen, toSan, toUci, typeOf, type Move, type Position } from '../chess/chess';
import { PieceShape } from '../components/pieces';
import { frSan } from '../analysis/explain';
import { Board } from '../components/Board';
import { ChessCoach } from '../components/ChessCoach';
import { publish } from '../neuille/bus';
import { check, hint as findHint, readProgress, record, stillPossible, type Puzzle, type Result } from '../retro/retro';
import {
  ALL, RUSH_MS, SKIP_MS, WORLDS, achievements, dailyPuzzle, liveStreak, par, puzzlesOf, rank, readDaily, readRush, recordDaily, recordRush,
  LESSONS, findPuzzle, isLesson, rushPool, starsFor, starsOf, timeLimit, today, totalStars, worldOf, xpOf, type Lesson, type World,
} from '../retro/game';
import { play as sound, setSound, soundOn } from '../retro/sound';

const THEME: Record<string, string> = { capture: 'Prise', roque: 'Roque', droits: 'Droits de roque', promotion: 'Promotion', tempo: 'Coups d’attente' };
const Themes = ({ list }: { list?: string[] }) => (list?.length ? <span className="flex flex-wrap gap-1">{list.map((t) => <span key={t} className="rounded-full bg-black/30 px-2 py-0.5 text-[11px] text-zinc-200">{THEME[t] ?? t}</span>)}</span> : null);
const time = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? `${s} s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const grad = (w: World) => `linear-gradient(135deg, ${w.from}, ${w.to})`;

function Stars({ n, size = 'text-base', animate = false }: { n: number; size?: string; animate?: boolean }) {
  return <span className={`inline-flex gap-0.5 ${size}`} aria-label={`${n} étoile${n > 1 ? 's' : ''} sur 3`}>{[0, 1, 2].map((i) => <span key={i} className={animate && i < n ? 'star-pop' : ''} style={{ animationDelay: `${i * 0.25}s`, color: i < n ? '#facc15' : '#3f3f46' }}>★</span>)}</span>;
}

/** Small board for the lists (no interaction), with the site's own pieces. */
function MiniBoard({ fen, size = 112, hidden = false }: { fen: string; size?: number; hidden?: boolean }) {
  const p = parseFen(fen);
  return (
    <svg viewBox="0 0 800 800" width={size} height={size} role="img" aria-label={hidden ? 'Position cible cachée' : 'Position cible'} className="shrink-0 rounded-md shadow-lg">
      {p.board.map((pc, i) => {
        const x = (i % 8) * 100, y = Math.floor(i / 8) * 100, dark = (i % 8 + Math.floor(i / 8)) % 2 === 1;
        return (
          <g key={i}>
            <rect x={x} y={y} width={100} height={100} fill={dark ? '#7a5c3e' : '#e9d8b4'} />
            {pc && !hidden && <g transform={`translate(${x} ${y})`}><PieceShape type={typeOf(pc)} color={colorOf(pc)} /></g>}
          </g>
        );
      })}
      {hidden && <text x="400" y="470" textAnchor="middle" fontSize="260">🧠</text>}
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

function Confetti() {
  const bits = useMemo(() => Array.from({ length: 36 }, (_, i) => ({ left: (i * 37) % 100, delay: (i % 9) * 0.08, color: ['#facc15', '#a855f7', '#22c55e', '#38bdf8', '#f43f5e'][i % 5], rot: (i * 53) % 360 })), []);
  return <div className="pointer-events-none fixed inset-0 z-50 overflow-hidden" aria-hidden>{bits.map((b, i) => <i key={i} className="confetti" style={{ left: `${b.left}%`, animationDelay: `${b.delay}s`, background: b.color, transform: `rotate(${b.rot}deg)` }} />)}</div>;
}

function useClock(running: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (!running) return; const t = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(t); }, [running]);
  return now;
}

/** What the lesson teaches, shown once the position is rebuilt (or the line shown). */
function LessonCard({ lesson, onReplay }: { lesson: Lesson; onReplay: () => void }) {
  const line = lesson.san.split(' ');
  return (
    <div className="rounded-2xl border border-teal-500/40 bg-teal-500/10 p-3 text-sm" data-testid="lesson-card">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-teal-300">{lesson.kind === 'ouverture' ? `📖 Ouverture${lesson.eco ? ` · ${lesson.eco}` : ''}` : lesson.kind === 'piege' ? '🪤 Piège' : '🛠️ Technique'}</p>
      <b className="block font-display text-xl">{lesson.name}</b>
      <p className="mt-1 font-mono text-xs leading-relaxed text-zinc-200">{line.map((s, i) => <span key={i} className={i % 2 ? 'text-zinc-400' : ''}>{i % 2 === 0 ? `${i / 2 + 1}.` : ''}{frSan(s)} </span>)}</p>
      <p className="mt-2 text-zinc-200">{lesson.idea}</p>
      <ul className="mt-2 space-y-1">{lesson.tips.map((t) => <li key={t} className="flex gap-2"><span className="text-teal-300">✔</span>{t}</li>)}</ul>
      <button className="btn mt-3 !py-1 !text-xs" onClick={onReplay}>▶ Revoir la ligne</button>
    </div>
  );
}

type Mode = 'campaign' | 'daily' | 'rush';
function Solve({ puzzle, mode, onNext, onBack, onSaved, onSolved }: {
  puzzle: Puzzle; mode: Mode; onNext: (() => void) | null; onBack: (() => void) | null; onSaved: () => void; onSolved?: () => void;
}) {
  const world = worldOf(puzzle), rule = mode === 'rush' ? 'none' : world.rule, lesson = isLesson(puzzle) ? puzzle : null;
  const [moves, setMoves] = useState<string[]>([]);
  const [state, setState] = useState<'play' | 'solved' | 'wrong' | 'shown' | 'timeout'>('play');
  const [diff, setDiff] = useState<number[]>([]);
  const [hintMove, setHintMove] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [note, setNote] = useState('');
  const [peek, setPeek] = useState(false);
  const [won, setWon] = useState(0);
  const started = useRef(Date.now()), undos = useRef(0), hints = useRef(0), peeks = useRef(0), solvedAt = useRef(0);
  const limit = mode === 'rush' ? null : timeLimit(puzzle);
  const now = useClock(state === 'play');
  const elapsed = (state === 'play' ? now : solvedAt.current || now) - started.current;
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
  const hidden = rule === 'memory' && moves.length > 0 && state === 'play' && !peek;
  const noNet = rule === 'nonet';

  const reset = () => { setMoves([]); setState('play'); setDiff([]); setHintMove(null); setNote(''); setWon(0); started.current = Date.now(); solvedAt.current = 0; undos.current = 0; hints.current = 0; peeks.current = 0; };
  useEffect(reset, [puzzle.id]);
  // Neuille does not give the answer while a puzzle is being solved
  useEffect(() => { publish('playing', state === 'play'); return () => publish('playing', false); }, [state]);
  // chrono rule
  useEffect(() => { if (limit && state === 'play' && elapsed >= limit) { setState('timeout'); sound('wrong'); record(puzzle.id, (r) => ({ ...r, attempts: r.attempts + 1 })); onSaved(); } }, [elapsed, limit, state]);
  useEffect(() => { if (limit && state === 'play' && limit - elapsed <= 5000 && limit - elapsed > 0) sound('tick'); }, [Math.floor(elapsed / 1000)]);

  const play = (m: Move) => {
    if (state !== 'play' || left <= 0) return;
    const next = [...moves, toUci(m)];
    setMoves(next); setHintMove(null); setNote(''); sound('move');
    if (next.length === puzzle.plies) {
      const v = check(puzzle, next);
      if (v.ok) {
        const ms = Date.now() - started.current;
        solvedAt.current = Date.now();
        const stars = Math.max(1, starsFor(puzzle, { hints: hints.current, undos: undos.current, ms }) - (peeks.current ? 1 : 0));
        record(puzzle.id, (r) => ({ ...r, solved: true, attempts: r.attempts + 1, bestMs: r.bestMs === null ? ms : Math.min(r.bestMs, ms), solvedAt: r.solvedAt ?? Date.now(), lastSolution: next, stars: Math.max(r.stars ?? (r.solved ? 1 : 0), stars) }));
        if (mode === 'daily') recordDaily();
        setWon(stars); setState('solved'); sound('win');
        onSolved?.();
      } else {
        record(puzzle.id, (r) => ({ ...r, attempts: r.attempts + 1 }));
        setDiff(v.ok === false && v.diff ? v.diff : []); setState('wrong'); sound('wrong');
      }
      onSaved();
    }
  };
  const undo = () => { if (!noNet && (state === 'play' || state === 'wrong')) { undos.current++; setMoves(moves.slice(0, -1)); setState('play'); setDiff([]); setHintMove(null); } };
  const restart = () => { setMoves([]); setState('play'); setDiff([]); setHintMove(null); setNote(''); setWon(0); if (state !== 'play' || noNet || limit) { started.current = Date.now(); solvedAt.current = 0; } };
  const askHint = () => {
    setSearching(true); setNote('');
    // let the button show that it is searching before the (bounded) search runs
    setTimeout(() => {
      // a lesson teaches its own move order: its next move first, as long as the player follows it
      const onLine = puzzle.solution.slice(0, moves.length).join() === moves.join();
      const h = lesson && onLine ? { move: puzzle.solution[moves.length] ?? null, complete: true } : findHint(puzzle.target, puzzle.plies, moves, 40_000);
      let move = h.move;
      // the search is bounded; if it found nothing and the player follows the reference solution, give its next move
      if (!move && puzzle.solution.slice(0, moves.length).join() === moves.join()) move = puzzle.solution[moves.length] ?? null;
      setSearching(false);
      if (move) { hints.current++; setHintMove(move); record(puzzle.id, (r) => ({ ...r, hints: r.hints + 1 })); onSaved(); }
      else setNote(h.complete ? 'Depuis cette position, la cible n’est plus atteignable : annulez un ou plusieurs coups.' : 'Pas de suite trouvée rapidement depuis ici : essayez d’annuler un coup.');
    }, 30);
  };
  const show = async () => {
    setState('shown'); setDiff([]); setHintMove(null);
    for (let i = 0; i <= puzzle.solution.length; i++) { setMoves(puzzle.solution.slice(0, i)); await new Promise((r) => setTimeout(r, 450)); }
  };
  const look = () => { peeks.current++; setPeek(true); setTimeout(() => setPeek(false), 2500); };
  const hm = hintMove ? fromUci(pos, hintMove) : undefined;
  const remaining = limit ? limit - elapsed : null;

  const targetCard = (big: boolean) => (
    <div className="relative">
      {big ? <div className="mx-auto max-w-[300px]">{hidden ? <MiniBoard fen={puzzle.target} size={300} hidden /> : <Board fen={puzzle.target} flipped={false} />}</div> : <MiniBoard fen={puzzle.target} size={132} hidden={hidden} />}
      {rule === 'memory' && hidden && <button className="btn mt-2 w-full !py-1 !text-xs" onClick={look}>👁 Regarder 2 s (−1 ★)</button>}
    </div>
  );

  return (
    <div className="space-y-4">
      {state === 'solved' && <Confetti />}
      {onBack && <button className="text-sm text-zinc-400 underline-offset-4 hover:underline" onClick={onBack}>← Tous les défis</button>}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-3">
          <div className="overflow-hidden rounded-2xl p-3 text-white shadow-lg" style={{ background: grad(world) }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wider opacity-90">{lesson ? `📚 École · ${lesson.kind === 'ouverture' ? lesson.group : lesson.kind === 'piege' ? 'Pièges' : 'Techniques'}` : `${mode === 'daily' ? '📅 Défi du jour' : mode === 'rush' ? '⚡ Rush' : `${world.emoji} Monde ${world.n} · ${world.name}`} · défi ${puzzle.id.slice(1)}${puzzle.title ? ` · ${puzzle.title}` : ''}`}</p>
              <span className={`rounded-full bg-black/30 px-2.5 py-0.5 font-mono text-sm tabular-nums ${remaining !== null && remaining < 10_000 ? 'animate-pulse text-red-300' : ''}`} data-testid="retro-clock">⏱ {remaining !== null ? time(remaining) : time(elapsed)}</span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl">{lesson ? <>Rejouez : {lesson.name} <span className="text-yellow-200">({puzzle.plies} demi-coups)</span></> : <>Atteins la cible en <span className="text-yellow-200">{puzzle.plies}</span> demi-coups</>}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-2"><Themes list={puzzle.themes} />{rule !== 'none' && <span className="rounded-full bg-black/40 px-2 py-0.5 text-[11px] font-semibold">{world.ruleText}</span>}</div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="text-zinc-400">Au trait : <b className="text-zinc-100">{pos.turn === 'w' ? 'les Blancs' : 'les Noirs'}</b></span>
            {mode !== 'rush' && <span className="text-xs text-zinc-500">3 ★ : sans indice, 2 annulations au plus, en moins de {time(par(puzzle))}</span>}
          </div>
          {/* on a phone the target comes first, small, above the board */}
          <div className="card flex items-center gap-3 !p-2 lg:hidden">
            {targetCard(false)}
            <p className="text-sm"><b>Position cible</b><br /><span className="text-zinc-400">{puzzle.solutions === 0 ? 'de très nombreux chemins' : puzzle.solutions > 1 ? `${puzzle.solutions.toLocaleString('fr-FR')} chemins possibles` : 'un seul chemin'}</span></p>
          </div>
          <Plies total={puzzle.plies} played={moves.length} />
          <div className={`mx-auto max-w-[640px] ${state === 'wrong' || state === 'timeout' ? 'shake' : ''}`} data-testid="retro-board">
            <Board fen={toFen(pos)} flipped={false} last={last} onMove={state === 'play' ? play : undefined}
              marks={[...diff.map((s) => ({ square: s, color: '#ef4444' })), ...(hm ? [{ square: hm.from, color: '#fbbf24' }] : [])]}
              arrows={hm ? [{ uci: hintMove!, color: '#fbbf24' }] : []} />
          </div>
        </div>
        <aside className="min-w-0 space-y-3">
          <div className="card hidden !p-3 lg:block">
            <div className="mb-2 flex items-center justify-between text-sm"><b>Position cible</b><span className="text-zinc-400">{puzzle.solutions === 0 ? 'de très nombreux chemins' : puzzle.solutions > 1 ? `${puzzle.solutions.toLocaleString('fr-FR')} chemins possibles` : 'un seul chemin'}</span></div>
            {targetCard(true)}
          </div>
          {lesson && (state === 'solved' || state === 'shown') && <LessonCard lesson={lesson} onReplay={() => void show()} />}
          {state === 'solved' && mode !== 'rush' && <div className="card !p-3 text-center" data-testid="retro-stars"><Stars n={won} size="text-4xl" animate /><p className="mt-1 text-sm text-zinc-300">+{won * 10 * world.n} XP</p></div>}
          <ChessCoach mood={state === 'solved' ? 'proud' : state === 'wrong' || state === 'timeout' ? 'sad' : state === 'shown' ? 'teacher' : possible ? 'focused' : 'sad'}
            title={state === 'solved' ? 'Position reconstruite !' : state === 'wrong' ? 'Pas tout à fait' : state === 'timeout' ? 'Temps écoulé' : state === 'shown' ? 'Un chemin possible' : !possible ? 'Plus possible ainsi' : left === puzzle.plies ? 'À vous de jouer' : `Encore ${left} demi-coup${left > 1 ? 's' : ''}`}
            text={state === 'solved' ? `Réussi en ${time(solvedAt.current - started.current)}.${puzzle.solutions !== 1 ? ' D’autres ordres de coups mènent aussi à cette position : tous sont acceptés.' : ''}`
              : state === 'wrong' ? `Les ${puzzle.plies} demi-coups sont joués, mais ${diff.length} case${diff.length > 1 ? 's' : ''} diffère${diff.length > 1 ? 'nt' : ''} de la cible (en rouge). ${noNet ? 'Sans filet : recommencez.' : 'Annulez ou recommencez.'}`
              : state === 'timeout' ? 'Le sablier est vide. Recommencez : le chrono repart.'
              : state === 'shown' ? (lesson ? 'Voici l’ordre de coups classique.' : `Voici la suite trouvée par le générateur. ${puzzle.solutions > 1 ? 'D’autres existent.' : ''}`)
              : !possible ? `Il ne reste plus assez de coups pour atteindre la cible depuis cette position. ${noNet ? 'Recommencez.' : 'Annulez un coup.'}`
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
            {!noNet && (state === 'play' || state === 'wrong') && <button className="btn" disabled={!moves.length} onClick={undo}>↶ Annuler</button>}
            <button className="btn" disabled={!moves.length && state === 'play'} onClick={restart}>↻ Recommencer</button>
            {!noNet && mode !== 'rush' && state === 'play' && <button className="btn" disabled={searching} onClick={askHint}>{searching ? 'Recherche…' : '💡 Indice'}</button>}
            {mode !== 'rush' && state !== 'solved' && state !== 'shown' && <button className="btn" onClick={() => void show()}>Voir une solution</button>}
            {onNext && <button className="btn btn-primary" onClick={onNext}>{mode === 'rush' ? `Passer (−${SKIP_MS / 1000} s)` : 'Défi suivant →'}</button>}
          </div>
          {progress?.solved && state !== 'solved' && mode !== 'rush' && <p className="text-xs text-zinc-500">Déjà réussi <Stars n={starsOf(progress)} size="text-xs" />{progress.bestMs !== null ? `, meilleur temps ${time(progress.bestMs)}` : ''}.</p>}
        </aside>
      </div>
    </div>
  );
}

/** Three minutes, as many puzzles as possible; a skip costs ten seconds. */
function Rush({ onBack, onSaved }: { onBack: () => void; onSaved: () => void }) {
  const pool = useMemo(rushPool, []);
  const [phase, setPhase] = useState<'ready' | 'play' | 'over'>('ready');
  const [score, setScore] = useState(0);
  const [i, setI] = useState(() => Math.floor(Math.random() * pool.length));
  const [penalty, setPenalty] = useState(0);
  const start = useRef(0);
  const [result, setResult] = useState<{ best: number; record: boolean } | null>(null);
  const now = useClock(phase === 'play');
  const left = RUSH_MS - (now - start.current) - penalty;
  useEffect(() => { if (phase === 'play' && left <= 0) { setPhase('over'); setResult(recordRush(score)); onSaved(); sound('win'); } }, [left, phase]);
  const next = () => setI((x) => (x + 1 + Math.floor(Math.random() * (pool.length - 1))) % pool.length);
  if (phase !== 'play') {
    return (
      <div className="mx-auto max-w-lg space-y-4 text-center">
        <button className="text-sm text-zinc-400 underline-offset-4 hover:underline" onClick={onBack}>← Tous les défis</button>
        <div className="rounded-3xl bg-gradient-to-br from-amber-600 to-fuchsia-700 p-6 text-white shadow-xl">
          <p className="text-6xl">⚡</p>
          <h1 className="font-display text-4xl">Rush</h1>
          {phase === 'ready' ? <p className="mt-2">3 minutes pour reconstruire un maximum de positions. Passer un défi coûte 10 secondes.</p>
            : <><p className="mt-2 text-lg">Temps écoulé !</p><p className="font-display text-7xl" data-testid="rush-score">{score}</p><p>{result?.record ? '🏆 Nouveau record !' : `Record : ${result?.best ?? readRush().best}`}</p></>}
          <p className="mt-1 text-sm opacity-80">Record actuel : {readRush().best}</p>
        </div>
        <button className="btn btn-primary !px-8 !py-3 text-lg" onClick={() => { setScore(0); setPenalty(0); start.current = Date.now(); next(); setPhase('play'); }}>{phase === 'ready' ? 'Lancer le Rush' : 'Rejouer'}</button>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <div className="sticky top-0 z-30 flex items-center justify-between rounded-2xl bg-gradient-to-r from-amber-600 to-fuchsia-700 px-4 py-2 text-white shadow-lg">
        <b className="font-display text-xl">⚡ {score}</b>
        <span className={`font-mono text-2xl tabular-nums ${left < 20_000 ? 'animate-pulse text-red-200' : ''}`} data-testid="rush-clock">{time(left)}</span>
        <button className="btn !py-1 !text-xs" onClick={() => { setPhase('over'); setResult(recordRush(score)); onSaved(); }}>Arrêter</button>
      </div>
      <Solve key={`${pool[i].id}-${score}-${penalty}`} puzzle={pool[i]} mode="rush" onBack={null} onSaved={onSaved}
        onNext={() => { setPenalty((p) => p + SKIP_MS); next(); }}
        onSolved={() => setTimeout(() => { setScore((s) => s + 1); next(); }, 900)} />
    </div>
  );
}

const KINDS = [['ouverture', '📖 Ouvertures'], ['piege', '🪤 Pièges'], ['technique', '🛠️ Techniques']] as const;
/** Openings, traps and techniques to rebuild: the useful part of RetroChess. */
function School({ progress, onRoute }: { progress: Record<string, Result>; onRoute: (id: string) => void }) {
  const [kind, setKind] = useState<Lesson['kind']>('ouverture');
  const list = LESSONS.filter((l) => l.kind === kind), groups = [...new Set(list.map((l) => l.group))];
  const done = LESSONS.filter((l) => progress[l.id]?.solved).length;
  return (
    <section aria-labelledby="school" className="rounded-3xl bg-gradient-to-br from-teal-900/70 via-ink to-ink p-4 ring-1 ring-teal-500/30 sm:p-5">
      <h2 id="school" className="font-display text-3xl">📚 L’école <span className="text-base text-zinc-400">{done} / {LESSONS.length}</span></h2>
      <p className="mb-3 text-sm text-zinc-300">Rejouez de mémoire les ouvertures, les pièges et les techniques à connaître. Après chaque position reconstruite : l’idée, les plans et les erreurs à éviter.</p>
      <div className="mb-3 flex flex-wrap gap-2" role="tablist" aria-label="École">
        {KINDS.map(([k, l]) => <button key={k} role="tab" aria-selected={k === kind} className={`rounded-full px-3 py-1 text-sm ${k === kind ? 'bg-teal-500 text-white' : 'border border-edge text-zinc-300'}`} onClick={() => setKind(k)}>{l}</button>)}
      </div>
      {groups.map((g) => (
        <div key={g} className="mb-4">
          {kind === 'ouverture' && <h3 className="mb-2 text-sm font-semibold text-teal-300">{g}</h3>}
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {list.filter((l) => l.group === g).map((l) => { const res = progress[l.id]; return (
              <li key={l.id}>
                <button className="flex w-full items-center gap-2 rounded-2xl border border-white/10 bg-black/30 p-2 text-left transition hover:-translate-y-0.5 hover:border-teal-400" onClick={() => onRoute(l.id)} data-lesson={l.id}>
                  <MiniBoard fen={l.target} size={56} />
                  <span className="min-w-0">
                    <b className="block text-sm leading-tight">{l.name}</b>
                    <span className="block text-[11px] text-zinc-400">{l.eco ? `${l.eco} · ` : ''}{l.plies} demi-coups</span>
                    {res?.solved ? <Stars n={starsOf(res)} size="text-xs" /> : <span className="text-[11px] text-teal-300">À apprendre</span>}
                  </span>
                </button>
              </li>
            ); })}
          </ul>
        </div>
      ))}
    </section>
  );
}

function Hub({ progress, onRoute, onSound }: { progress: Record<string, Result>; onRoute: (id: string | null) => void; onSound: () => void }) {
  const [world, setWorld] = useState<World>(() => WORLDS.find((w) => puzzlesOf(w).some((p) => !progress[p.id]?.solved)) ?? WORLDS[0]);
  const xp = xpOf(progress), r = rank(xp), stars = totalStars(progress), maxStars = 3 * ALL.length;
  const daily = dailyPuzzle(), dailyDone = readDaily().last === today(), streak = liveStreak(), rush = readRush();
  const badges = achievements(progress), list = puzzlesOf(world);
  const [on, setOn] = useState(soundOn());
  return (
    <div className="space-y-6">
      <header className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-violet-800 via-indigo-900 to-ink p-5 text-white shadow-xl sm:p-7">
        <div className="pointer-events-none absolute -right-10 -top-10 text-[10rem] opacity-10" aria-hidden>♞</div>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[.3em] text-gold">Le jeu</p>
            <h1 className="font-display text-4xl sm:text-6xl">RetroChess</h1>
            <p className="mt-1 max-w-xl text-sm text-zinc-200">Une position. Un nombre exact de demi-coups. Rejouez la partie qui y mène, en jouant les deux camps.</p>
          </div>
          <button className="btn !py-1 !text-xs" aria-pressed={on} onClick={() => { setSound(!on); setOn(!on); onSound(); }}>{on ? '🔊 Son' : '🔇 Son'}</button>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-2xl bg-black/30 p-3" data-testid="retro-rank">
            <p className="text-xs text-zinc-300">Niveau {r.level}</p>
            <p className="font-display text-xl">{r.title}</p>
            <div className="mt-1 h-2 rounded-full bg-white/10"><div className="h-2 rounded-full bg-gradient-to-r from-gold to-amber-300" style={{ width: `${Math.round(100 * r.progress)}%` }} /></div>
            <p className="mt-1 text-[11px] text-zinc-400">{xp} XP · encore {r.next} XP</p>
          </div>
          <div className="rounded-2xl bg-black/30 p-3"><p className="text-xs text-zinc-300">Étoiles</p><p className="font-display text-3xl text-yellow-300">★ {stars}<span className="text-base text-zinc-400"> / {maxStars}</span></p></div>
          <div className="rounded-2xl bg-black/30 p-3"><p className="text-xs text-zinc-300">Défis réussis</p><p className="font-display text-3xl">{ALL.filter((p) => progress[p.id]?.solved).length}<span className="text-base text-zinc-400"> / {ALL.length}</span></p></div>
        </div>
      </header>

      <div className="grid gap-3 sm:grid-cols-2">
        <button className="group flex items-center gap-4 rounded-3xl bg-gradient-to-br from-sky-700 to-indigo-800 p-4 text-left text-white shadow-lg transition hover:-translate-y-0.5" onClick={() => onRoute('jour')} data-testid="retro-daily">
          <MiniBoard fen={daily.target} size={88} />
          <span className="min-w-0">
            <span className="block text-xs font-semibold uppercase tracking-wider text-sky-200">📅 Défi du jour</span>
            <span className="block font-display text-2xl">{dailyDone ? 'Réussi ✓' : `${daily.plies} demi-coups`}</span>
            <span className="block text-sm">{streak > 0 ? `🔥 Série de ${streak} jour${streak > 1 ? 's' : ''}` : 'Commencez une série !'}</span>
          </span>
        </button>
        <button className="flex items-center gap-4 rounded-3xl bg-gradient-to-br from-amber-600 to-fuchsia-700 p-4 text-left text-white shadow-lg transition hover:-translate-y-0.5" onClick={() => onRoute('rush')} data-testid="retro-rush">
          <span className="grid size-[88px] shrink-0 place-items-center rounded-2xl bg-black/25 text-5xl">⚡</span>
          <span className="min-w-0">
            <span className="block text-xs font-semibold uppercase tracking-wider text-amber-100">Rush · 3 minutes</span>
            <span className="block font-display text-2xl">Record : {rush.best}</span>
            <span className="block text-sm">Un maximum de défis avant la fin du sablier.</span>
          </span>
        </button>
      </div>

      <School progress={progress} onRoute={onRoute} />

      <section aria-labelledby="worlds">
        <h2 id="worlds" className="mb-3 font-display text-3xl">🗺️ Les mondes</h2>
        <div className="-mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-2" role="tablist" aria-label="Niveau">
          {WORLDS.map((w) => {
            const l = puzzlesOf(w), s = l.reduce((a, p) => a + starsOf(progress[p.id]), 0);
            return (
              <button key={w.level} role="tab" aria-selected={w === world} onClick={() => setWorld(w)} data-world={w.level}
                className={`min-w-[9.5rem] snap-start rounded-2xl p-3 text-left text-white transition ${w === world ? 'ring-2 ring-white' : 'opacity-80 hover:opacity-100'}`} style={{ background: grad(w) }}>
                <span className="block text-2xl">{w.emoji}</span>
                <span className="block text-[11px] uppercase tracking-wider opacity-80">Monde {w.n} · {w.label}</span>
                <span className="block text-sm font-bold leading-tight">{w.name}</span>
                <span className="mt-1 block text-xs">★ {s} / {3 * l.length}</span>
              </button>
            );
          })}
        </div>
        <div className="mt-3 rounded-3xl p-4 text-white" style={{ background: `linear-gradient(180deg, ${world.from}66, transparent)` }}>
          <p className="mb-3 text-sm">{world.emoji} <b>{world.name}</b> — {world.ruleText}</p>
          {!list.length ? <p className="text-sm text-zinc-400">Les défis de ce monde arrivent bientôt.</p> : (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" aria-label="Défis">
              {list.map((p, k) => { const res = progress[p.id]; return (
                <li key={p.id}>
                  <button className="flex w-full flex-col items-center gap-1.5 rounded-2xl border border-white/10 bg-black/30 p-2.5 text-center transition hover:-translate-y-0.5 hover:border-gold" onClick={() => onRoute(p.id)} data-puzzle={p.id}>
                    <span className="flex w-full items-center justify-between text-xs"><b>#{k + 1}</b>{res?.solved ? <span className="text-emerald-400" aria-label="réussi">✓</span> : <span className="text-zinc-500">{p.plies} ½</span>}</span>
                    <MiniBoard fen={p.target} size={96} />
                    <span className="font-display text-lg text-gold">{p.plies}<span className="ml-1 text-[11px] font-normal text-zinc-400">demi-coups</span></span>
                    <Stars n={starsOf(res)} size="text-sm" />
                    <span className="text-[11px] text-zinc-400">{p.solutions === 1 ? 'chemin unique' : `${p.solutions.toLocaleString('fr-FR')} chemins`}</span>
                  </button>
                </li>
              ); })}
            </ul>
          )}
        </div>
      </section>

      <section aria-labelledby="badges">
        <h2 id="badges" className="mb-3 font-display text-3xl">🏅 Succès <span className="text-base text-zinc-400">{badges.filter((b) => b.done).length} / {badges.length}</span></h2>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
          {badges.map((b) => (
            <li key={b.key} className={`rounded-2xl border p-3 text-center ${b.done ? 'border-gold/60 bg-gold/10' : 'border-edge opacity-50 grayscale'}`} data-badge={b.key} data-done={b.done}>
              <span className="block text-3xl">{b.emoji}</span><b className="block text-xs">{b.name}</b><span className="text-[11px] text-zinc-400">{b.text}</span>
            </li>
          ))}
        </ul>
      </section>
      <p className="text-xs text-zinc-500">Chaque défi est vérifié : la cible vient d’une vraie suite de coups, et un solveur a compté toutes les suites qui y mènent exactement. La progression est gardée sur cet appareil.</p>
    </div>
  );
}

export function RetroChess({ id, onRoute }: { id: string | null; onRoute: (id: string | null) => void }) {
  const [progress, setProgress] = useState<Record<string, Result>>(() => readProgress());
  const refresh = () => setProgress(readProgress());
  if (id === 'rush') return <Rush onBack={() => onRoute(null)} onSaved={refresh} />;
  if (id === 'jour') { const p = dailyPuzzle(); return <Solve puzzle={p} mode="daily" onBack={() => onRoute(null)} onNext={null} onSaved={refresh} />; }
  const current = id ? findPuzzle(id) ?? null : null;
  if (id && !current) return <div className="card"><h1 className="text-xl font-bold">Ce défi n’existe pas.</h1><button className="btn mt-3" onClick={() => onRoute(null)}>Voir tous les défis</button></div>;
  if (current) {
    const pool = isLesson(current) ? LESSONS : ALL, list = pool.filter((p) => p.level === current.level), i = list.indexOf(current);
    const next = list[i + 1] ?? pool[pool.indexOf(current) + 1] ?? null;
    return <Solve puzzle={current} mode="campaign" onBack={() => onRoute(null)} onNext={next ? () => onRoute(next.id) : null} onSaved={refresh} />;
  }
  return <Hub progress={progress} onRoute={onRoute} onSound={refresh} />;
}
