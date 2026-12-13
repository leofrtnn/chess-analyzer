/** Playing against Stockfish bots, with or without help, then the report of the game. */
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { DEPTHS, buildMoves, terminal, toEvaluated, type Analysis, type AnalyzedMove, type Evaluated, type Score } from '../analysis/analyze';
import { explain, frSan } from '../analysis/explain';
import { mateNote, mateThreat } from '../analysis/mate';
import { analyzeProgressive } from '../analysis/progressive';
import type { CachedSearch } from '../analysis/position';
import { fromUci, parseFen, toUci, type Move } from '../chess/chess';
import { parsePgn } from '../chess/pgn';
import { Board, type Arrow } from '../components/Board';
import { ChessCoach } from '../components/ChessCoach';
import { GameSummary } from '../components/GameSummary';
import { EvalBar, pawns, signed } from '../components/eval';
import { Mascot } from '../components/Mascot';
import { TimeChart } from '../components/TimeChart';
import { CAT, ErrorBox, Progress, Select } from '../components/ui';
import { useFullscreen } from '../components/useFullscreen';
import type { Scheduler } from '../engine/scheduler';
import { PRIORITY } from '../engine/scheduler';
import { LOCAL_OWNER, toImportedGame } from '../library/import';
import { fingerprint } from '../library/pgnfile';
import { ask, onCommand, publish } from '../neuille/bus';
import { toSquares } from '../neuille/tools';
import { LEVELS, STYLES, canMate, createBot, type Bot, type Style } from '../play/bots';
import { CLOCKS, GOALS, STARTS, ending, readSaved, readScore, readSetup, record, replay, toPgn, writeSaved, writeScore, writeSetup, type Goal, type Setup, type State } from '../play/game';
import { accuracy, fmt, summarize } from '../stats/stats';
import { markPractice } from '../stats/week';
import { addGames, saveResult, setStatus } from '../storage/db';

const botName = (s: Setup) => `Bot ${LEVELS.find((l) => l.key === s.level)!.name}`;
const other = (c: 'w' | 'b') => (c === 'w' ? 'b' : 'w');
const clockText = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

function SetupScreen({ onStart, saved, onResume }: { onStart: (s: Setup) => void; saved: State | null; onResume: () => void }) {
  const before = useMemo(readSetup, []);
  const [level, setLevel] = useState(before.level ?? 'easy');
  const [style, setStyle] = useState<Style>(before.style ?? 'balanced');
  const [color, setColor] = useState<'w' | 'b' | 'random'>('random');
  const [clock, setClock] = useState(before.clock ?? '600+5');
  const [assisted, setAssisted] = useState(before.assisted ?? false);
  const [advice, setAdvice] = useState(before.advice ?? true);
  const [goal, setGoal] = useState<Goal>('none');
  const [start, setStart] = useState('');
  const score = useMemo(readScore, []);
  const day = Math.floor(Date.now() / 86400000);
  const challenge = { level: LEVELS[1 + (day % 4)], style: (Object.keys(STYLES) as Style[])[day % 5], goal: (day % 2 ? 'fast' : 'clean') as Goal };
  const go = (change: Partial<Setup> = {}) => {
    const position = STARTS.find((s) => s.name === start);
    onStart({ level, style, clock, assisted, advice, goal, start: position, color: position ? 'w' : color === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : color, ...change });
  };
  const chip = (on: boolean) => `btn !px-3 ${on ? 'btn-primary' : ''}`;
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h1 className="text-2xl font-black">Jouer contre un bot</h1>
        <p className="text-sm text-zinc-400">🏆 {score.wins} · 🤝 {score.draws} · ✖ {score.losses} · 🔥 série {score.streak} (record {score.best})</p>
      </div>
      {saved && <div className="card flex flex-wrap items-center gap-2 !border-gold"><b className="mr-auto">Une partie contre le {botName(saved.setup)} est en cours.</b><button className="btn btn-primary" onClick={onResume}>Reprendre</button></div>}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Niveau du bot">
        {LEVELS.map((l) => (
          <button key={l.key} role="radio" aria-checked={level === l.key} onClick={() => setLevel(l.key)} className={`card cursor-pointer !p-3 text-left ${level === l.key ? '!border-gold' : 'hover:!border-violet'}`}>
            <span className="text-2xl" aria-hidden="true">{l.icon}</span><b className="ml-2">{l.name}</b><span className="mt-1 block text-xs text-zinc-400">{l.note}</span>
          </button>
        ))}
      </div>
      <p className="text-xs text-zinc-500">Ces niveaux sont des réglages du moteur, pas des classements Elo mesurés.</p>
      <div className="card space-y-3">
        <div><h2 className="mb-1 text-sm font-semibold">Style</h2><div className="flex flex-wrap gap-1.5">{(Object.keys(STYLES) as Style[]).map((k) => <button key={k} className={chip(style === k)} aria-pressed={style === k} onClick={() => setStyle(k)}>{STYLES[k][1]} {STYLES[k][0]}</button>)}</div></div>
        <div><h2 className="mb-1 text-sm font-semibold">Cadence</h2><div className="flex flex-wrap gap-1.5">{CLOCKS.map(([v, l]) => <button key={v} className={chip(clock === v)} aria-pressed={clock === v} onClick={() => setClock(v)}>{l}</button>)}</div></div>
        <div><h2 className="mb-1 text-sm font-semibold">Ta couleur</h2><div className="flex flex-wrap gap-1.5">{([['w', '♔ Blancs'], ['random', '🎲 Au hasard'], ['b', '♚ Noirs']] as const).map(([v, l]) => <button key={v} className={chip(color === v && !start)} disabled={!!start} aria-pressed={color === v} onClick={() => setColor(v)}>{l}</button>)}</div></div>
        <div><h2 className="mb-1 text-sm font-semibold">Mode</h2>
          <div className="flex flex-wrap gap-1.5">
            <button className={chip(!assisted)} aria-pressed={!assisted} onClick={() => setAssisted(false)}>⚔️ Partie normale</button>
            <button className={chip(assisted)} aria-pressed={assisted} onClick={() => setAssisted(true)}>🎓 Entraînement assisté</button>
          </div>
          <p className="mt-1 text-xs text-zinc-400">{assisted ? 'Évaluation après chaque coup, indices et reprise de coup.' : 'Aucune aide : ni évaluation, ni meilleur coup.'}</p>
          {assisted && <label className="mt-1 block text-sm"><input type="checkbox" className="accent-violet" checked={advice} onChange={(e) => setAdvice(e.target.checked)} /> Conseils de Neuille après chaque coup</label>}
        </div>
        <div className="flex flex-wrap gap-3">
          <Select label="Objectif" value={goal} onChange={setGoal} options={Object.entries(GOALS) as [Goal, string][]} />
          <Select label="Position de départ" value={start} onChange={setStart} options={[['', 'Partie complète'], ...STARTS.map((s): [string, string] => [s.name, s.name])]} />
        </div>
        <button className="btn btn-primary w-full !py-3 !text-base" onClick={() => go()}>▶ Jouer</button>
      </div>
      <button className="card flex w-full cursor-pointer items-center gap-3 text-left hover:!border-gold" onClick={() => go({ level: challenge.level.key, style: challenge.style, goal: challenge.goal, start: undefined, assisted: false, color: day % 2 ? 'w' : 'b' })}>
        <span className="text-3xl" aria-hidden="true">🎯</span>
        <span><b>Défi du jour</b><span className="block text-sm text-zinc-400">{GOALS[challenge.goal]} contre le bot {challenge.level.name} {STYLES[challenge.style][0].toLowerCase()}.</span></span>
      </button>
    </div>
  );
}

/** Redraws itself only: the rest of the screen does not tick. */
const Clock = memo(function Clock({ left, running, since, onFlag }: { left: number; running: boolean; since: number; onFlag: () => void }) {
  const [, tick] = useState(0);
  const now = running ? left - (performance.now() - since) : left;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => { if (left - (performance.now() - since) <= 0) onFlag(); tick((n) => n + 1); }, 200);
    return () => clearInterval(t);
  }, [running, since, left]);
  return <span className={`rounded-lg px-3 py-1 font-mono text-lg font-bold tabular-nums ${running ? (now < 20000 ? 'bg-rose-600 text-white' : 'bg-zinc-100 text-zinc-900') : 'bg-raised text-zinc-400'}`}>{clockText(now)}</span>;
});

function Player({ name, icon, thinking, children }: { name: string; icon: string; thinking?: boolean; children?: React.ReactNode }) {
  return <div className="flex h-10 items-center gap-2 rounded-xl border border-edge bg-panel px-2 text-sm"><span aria-hidden="true">{icon}</span><b className="truncate">{name}</b>{thinking && <span className="animate-pulse text-xs text-electric" role="status">réfléchit…</span>}<span className="ml-auto">{children}</span></div>;
}

/** Evaluations of the positions of the game being played, filled as they come. */
function useLiveAnalysis(state: State, scheduler: () => Scheduler, on: boolean) {
  const [moves, setMoves] = useState<AnalyzedMove[]>([]);
  const [error, setError] = useState('');
  const known = useRef(new Map<string, Evaluated>());
  useEffect(() => {
    if (!on || !state.moves.length) { setMoves([]); return; }
    const abort = new AbortController();
    const game = { headers: {}, moves: replay(state.setup, state.moves).moves };
    const fens = [game.moves[0].fenBefore, ...game.moves.map((m) => m.fenAfter)];
    (async () => {
      for (const fen of fens) {
        if (known.current.has(fen)) continue;
        known.current.set(fen, terminal(fen) ?? toEvaluated(fen, await scheduler().search(fen, 'fast', PRIORITY.interactive, abort.signal)));
      }
      if (!abort.signal.aborted) { setMoves(buildMoves(game, fens.map((f) => known.current.get(f)))); setError(''); }
    })().catch((e) => { if ((e as Error).name !== 'AbortError') setError((e as Error).message); });
    return () => abort.abort();
  }, [state.moves.length, state.id, on]);
  return { moves, error };
}

function Report({ state, me, scheduler, onRematch, onNew }: { state: State; me: string; scheduler: () => Scheduler; onRematch: () => void; onNew: () => void }) {
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [done, setDone] = useState(0);
  const [error, setError] = useState('');
  const [link, setLink] = useState('');
  const pgn = useMemo(() => toPgn(state, me, botName(state.setup)), [state.id]);
  useEffect(() => {
    if (state.moves.length < 2) return;
    const abort = new AbortController();
    (async () => {
      const fp = fingerprint(pgn), game = toImportedGame({ pgn, fp, headers: parsePgn(pgn).headers, parsed: parsePgn(pgn), unfinished: false }, me);
      // kept apart from real games: bot games never change your statistics
      const { rows } = await addGames(LOCAL_OWNER, [game], { manual: true });
      const final = await analyzeProgressive(scheduler(), parsePgn(pgn), 'standard', (_, p) => { if (!abort.signal.aborted) setDone(p.done / p.total); }, { signal: abort.signal, priority: PRIORITY.interactive });
      await saveResult(fp, final);
      const row = rows.find((r) => r.fp === fp);
      if (row) await setStatus(row, 'done');
      if (!abort.signal.aborted) { setAnalysis(final); setLink(`#/${encodeURIComponent(LOCAL_OWNER)}/review/${encodeURIComponent(game.id)}`); }
    })().catch((e) => { if ((e as Error).name !== 'AbortError') setError((e as Error).message); });
    return () => abort.abort();
  }, [state.id]);

  const { setup, over } = state, mine = setup.color;
  const won = over?.winner === mine, drawn = over?.winner === null;
  const sides = analysis && (['w', 'b'] as const).map((c) => ({ c, ...summarize(analysis.moves.filter((m) => m.color === c)) }));
  const my = sides?.find((s) => s.c === mine);
  const goalMet = setup.goal === 'none' ? null : !won ? false : setup.goal === 'fast' ? Math.ceil(state.moves.length / 2) <= 40 : analysis ? !my!.counts.blunder : null;
  const worst = analysis?.moves.filter((m) => m.color === mine).sort((a, b) => b.cpLoss - a.cpLoss)[0];
  const tip = !analysis || !my ? '' : my.counts.blunder ? 'Travaille les pièces non protégées : tes gaffes deviennent des exercices dans Entraînement.'
    : my.counts.mistake ? 'Rejoue tes erreurs dans Entraînement, puis retente ce niveau.' : won ? 'Partie propre. Essaie le niveau au-dessus.' : 'Pas de grosse faute : travaille les finales avec les positions de départ.';
  const curve = useMemo(() => (analysis ? [{ label: 'Départ', value: pawns(analysis.moves[0].before, 8), note: '' }, ...analysis.moves.map((m) => ({ label: `${Math.ceil(m.ply / 2)}${m.color === 'w' ? '.' : '…'} ${frSan(m.san)}`, value: pawns(m.after, 8), note: signed(+pawns(m.after, 8).toFixed(1)) }))] : []), [analysis]);
  return (
    <div className="card space-y-3" role="region" aria-label="Bilan de la partie">
      <div className="flex items-center gap-3">
        <Mascot mood={won ? 'celebrate' : drawn ? 'neutral' : 'sad'} size={72} />
        <div><h2 className="text-xl font-black">{won ? '🏆 Victoire !' : drawn ? '🤝 Nulle' : 'Défaite'}</h2><p className="text-sm text-zinc-400">{over?.reason} · {Math.ceil(state.moves.length / 2)} coup{state.moves.length > 2 ? 's' : ''}</p>
          {goalMet !== null && <p className={`text-sm ${goalMet ? 'text-mint' : 'text-rose-300'}`}>🎯 {GOALS[setup.goal]} : {goalMet ? 'réussi' : 'manqué'}</p>}</div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-primary" onClick={onRematch}>↻ Revanche</button>
        <button className="btn" onClick={onNew}>Changer de bot</button>
        {link && <a className="btn btn-primary" href={link}>🔍 Revoir ma partie</a>}
      </div>
      {error && <ErrorBox>{error}</ErrorBox>}
      {!analysis && !error && (state.moves.length < 2 ? <p className="text-sm text-zinc-500">Partie trop courte pour un bilan.</p> : <div role="status"><p className="mb-1 text-sm">Stockfish prépare ton bilan…</p><Progress value={done} /></div>)}
      {analysis && sides && (
        <>
          <table className="w-full text-sm tabular-nums">
            <thead><tr className="text-zinc-500"><th /><th className="text-right">Toi</th><th className="text-right">Bot</th></tr></thead>
            <tbody>
              {([['Précision', (s: typeof sides[number]) => fmt(accuracy(analysis.moves.filter((m) => m.color === s.c)), ' %')], ['Erreurs', (s: typeof sides[number]) => s.counts.mistake], ['Gaffes', (s: typeof sides[number]) => s.counts.blunder]] as const).map(([label, value]) => (
                <tr key={label}><td>{label}</td>{[mine, other(mine)].map((c) => <td key={c} className="text-right text-lg font-bold">{value(sides.find((s) => s.c === c)!)}</td>)}</tr>
              ))}
            </tbody>
          </table>
          <TimeChart compact height={90} name="Évolution de l’avantage pendant la partie" points={curve} min={-8} max={8} baseline={0} split />
          {worst && worst.bestUci !== worst.uci && worst.cpLoss > 50 && <p className="text-sm">Ton coup le plus coûteux : <b style={{ color: CAT[worst.category].color }}>{Math.ceil(worst.ply / 2)}. {frSan(worst.san)}</b>, Stockfish préférait <b className="text-mint">{frSan(worst.bestSan)}</b>.</p>}
          <GameSummary moves={analysis.moves} me={mine} won={won} onGo={(ply) => { location.hash = `${link.slice(1)}/${ply}`; }} />
          <p className="text-sm text-electric">💡 {tip}</p>
        </>
      )}
    </div>
  );
}

export function Play({ me, scheduler }: { me: string; scheduler: () => Scheduler }) {
  const [state, setState] = useState<State | null>(null);
  const [saved, setSaved] = useState(readSaved);
  const name = me || 'Toi';
  const start = (setup: Setup) => {
    writeSetup(setup);
    const [minutes] = setup.clock ? setup.clock.split('+').map(Number) : [0];
    setState({ setup, moves: [], clocks: [minutes * 1000, minutes * 1000], id: Date.now() });
  };
  const leave = () => { setState(null); setSaved(readSaved()); };
  if (!state) return <SetupScreen onStart={start} saved={saved} onResume={() => setState(saved)} />;
  return <Table key={state.id} initial={state} me={name} scheduler={scheduler} onStart={start} onLeave={leave} />;
}

function Table({ initial, me, scheduler, onStart, onLeave }: { initial: State; me: string; scheduler: () => Scheduler; onStart: (s: Setup) => void; onLeave: () => void }) {
  const [state, setState] = useState(initial);
  const { setup, over } = state, mine = setup.color, level = LEVELS.find((l) => l.key === setup.level)!;
  const [full, toggleFull] = useFullscreen();
  const [flipped, setFlipped] = useState(mine === 'b');
  const [view, setView] = useState<number | null>(null);
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [help, setHelp] = useState<{ fen: string; arrows: Arrow[]; text: string } | null>(null);
  const [drawn, setDrawn] = useState<{ fen: string; arrows: string[]; squares: string[] }>({ fen: '', arrows: [], squares: [] });
  const bot = useRef<Promise<Bot> | null>(null);
  const turnStart = useRef(performance.now());
  const [since, setSince] = useState(turnStart.current);
  const game = useMemo(() => replay(setup, state.moves), [state.moves]);
  const live = useLiveAnalysis(state, scheduler, setup.assisted);
  const timed = !!setup.clock, increment = timed ? Number(setup.clock.split('+')[1]) * 1000 : 0;
  const myTurn = !over && game.pos.turn === mine;

  useEffect(() => () => { void bot.current?.then((b) => b.quit(), () => undefined); bot.current = null; }, []);

  const finish = (s: State, end: NonNullable<State['over']>): State => {
    const score = record(readScore(), end.winner === null ? 'draw' : end.winner === mine ? 'win' : 'loss');
    writeScore(score);
    markPractice();
    return { ...s, over: end };
  };
  const play = (uci: string) => setState((s) => {
    if (s.over) return s;
    const turn = replay(s.setup, s.moves).pos.turn, side = turn === 'w' ? 0 : 1, clocks = [...s.clocks] as State['clocks'];
    if (timed) clocks[side] = clocks[side] - (performance.now() - turnStart.current) + increment;
    turnStart.current = performance.now(); setSince(turnStart.current);
    const next = { ...s, moves: [...s.moves, uci], clocks };
    const end = ending(s.setup, next.moves);
    return end ? finish(next, end) : next;
  });
  const flag = () => setState((s) => {
    if (s.over) return s;
    const { pos } = replay(s.setup, s.moves), winner = other(pos.turn);
    return finish({ ...s, clocks: s.clocks.map((c, i) => (i === (pos.turn === 'w' ? 0 : 1) ? 0 : c)) as State['clocks'] }, { winner: canMate(pos.board, winner) ? winner : null, reason: 'temps écoulé' });
  });

  // a game in progress survives closing the page
  useEffect(() => { writeSaved(over || !state.moves.length ? null : state); }, [state]);

  useEffect(() => {
    if (over || game.pos.turn === mine) return;
    let cancelled = false;
    setThinking(true); setError('');
    bot.current ??= createBot();
    const asked = performance.now();
    bot.current.then((b) => b.move(game.fen, level, setup.style)).then(async (uci) => {
      // an instant answer is hard to follow
      await new Promise((r) => setTimeout(r, Math.max(0, 450 - (performance.now() - asked))));
      if (!cancelled) { setThinking(false); play(uci); }
    }).catch((e) => { if (cancelled) return; bot.current = null; setThinking(false); setError((e as Error).message); });
    return () => { cancelled = true; };
  }, [state.moves.length, !!over, retry]);

  const shown = view === null ? state.moves.length : view;
  const at = useMemo(() => (view === null ? game : replay(setup, state.moves.slice(0, view))), [view, game]);
  const last = at.moves[at.moves.length - 1];

  // the advice is about the last move the player made
  const lastMine = [...live.moves].reverse().find((m) => m.color === mine);
  const fresh = lastMine && lastMine.ply >= state.moves.length - 1 ? lastMine : undefined;
  const info = useMemo(() => (fresh ? explain(fresh, true) : null), [fresh?.ply, fresh?.uci]);
  const mate = fresh ? mateNote(fresh) : null;
  const score: Score | undefined = live.moves.length >= shown && shown > 0 ? live.moves[shown - 1].after : live.moves[0]?.before;

  // without help, Neuille only knows that a game is running
  useEffect(() => { publish('playing', !setup.assisted && !over); return () => publish('playing', false); }, [setup.assisted, !!over]);
  // Neuille follows the game only when help is on
  useEffect(() => {
    if (setup.assisted && live.moves.length) {
      const g = { ...toImportedGame({ pgn: toPgn(state, me, botName(setup)), fp: `live-${state.id}`, headers: { White: mine === 'w' ? me : botName(setup), Black: mine === 'b' ? me : botName(setup) }, parsed: { headers: {}, moves: game.moves }, unfinished: !over }, me) };
      const ply = Math.min(shown, live.moves.length);
      publish('review', { game: g, moves: live.moves, ply, fen: at.fen, drawings: [] });
    } else publish('review', undefined);
    return () => publish('review', undefined);
  }, [live.moves, shown, setup.assisted]);
  useEffect(() => onCommand((c) => {
    if (c.kind === 'goto') setView(c.ply >= state.moves.length ? null : c.ply);
    else if (c.kind === 'arrows') setDrawn({ fen: at.fen, arrows: c.moves, squares: [] });
    else if (c.kind === 'squares') setDrawn({ fen: at.fen, arrows: [], squares: c.squares });
    else if (c.kind === 'show') { const m = live.moves[c.ply]; setView(c.ply >= state.moves.length ? null : c.ply); setDrawn({ fen: m?.fenBefore ?? live.moves[c.ply - 1]?.fenAfter ?? at.fen, arrows: c.arrows, squares: c.squares ?? [] }); }
    else { const m = live.moves[c.ply - 1]; if (m) { setView(c.ply - 1); setDrawn({ fen: m.fenBefore, arrows: [m.bestUci], squares: [] }); } }
  }), [at.fen, live.moves, state.moves.length]);

  const hint = async () => {
    const fen = game.fen;
    setHelp({ fen, arrows: [], text: 'Je regarde…' });
    try {
      const r: CachedSearch = await scheduler().search(fen, 'fast', PRIORITY.interactive);
      const best = fromUci(parseFen(fen), r.lines[0]?.pv[0] ?? r.best)!;
      const threat = mateThreat(fen);
      setHelp({ fen, arrows: [{ uci: toUci(best), color: '#22c55e' }], text: `${threat ? `Attention, mat en un menacé : ${frSan(threat)}. ` : ''}Stockfish jouerait ${frSan(replay(setup, [...state.moves, toUci(best)]).moves[state.moves.length].san)}.` });
    } catch (e) { setHelp({ fen, arrows: [], text: (e as Error).message }); }
  };
  const takeBack = () => {
    // back to the position where it was last your turn
    let n = state.moves.length - 1;
    while (n > 0 && replay(setup, state.moves.slice(0, n)).pos.turn !== mine) n--;
    turnStart.current = performance.now(); setSince(turnStart.current);
    setThinking(false); setView(null); setHelp(null);
    setState({ ...state, moves: state.moves.slice(0, Math.max(0, n)), over: undefined });
  };

  const arrows: Arrow[] = [...(help?.fen === at.fen ? help.arrows : []), ...(drawn.fen === at.fen ? drawn.arrows.map((uci) => ({ uci, color: '#22d3ee' })) : [])];
  const badge = setup.assisted && setup.advice && view === null && last && live.moves[state.moves.length - 1]?.color === mine ? CAT[live.moves[state.moves.length - 1].category] : undefined;
  const clock = (c: 'w' | 'b') => timed && <Clock left={state.clocks[c === 'w' ? 0 : 1]} since={since} running={!over && game.pos.turn === c && state.moves.length > 0} onFlag={flag} />;
  const bar = (c: 'w' | 'b') => (c === mine ? <Player name={me} icon={c === 'w' ? '♔' : '♚'}>{clock(c)}</Player> : <Player name={botName(setup)} icon={level.icon} thinking={thinking}>{clock(c)}</Player>);
  const notation = game.moves.map((m, i) => ({ i, san: frSan(m.san) }));

  return (
    <div className="board-grid">
      <div id="board" className={`g-board min-w-0 ${full ? 'full' : ''}`}>
        <div className="mb-1">{bar(flipped ? 'w' : 'b')}</div>
        <div className="flex gap-1.5">
          {setup.assisted && <EvalBar score={score} flipped={flipped} />}
          <div className="min-w-0 flex-1">
            <Board fen={at.fen} flipped={flipped} last={last} arrows={arrows} badge={badge} annotate
              marks={drawn.fen === at.fen ? toSquares(drawn.squares).map((square) => ({ square, color: '#22d3ee' })) : []}
              onMove={myTurn && view === null ? (m: Move) => { setHelp(null); play(toUci(m)); } : undefined} />
          </div>
        </div>
        <div className="mt-1">{bar(flipped ? 'b' : 'w')}</div>
        <div className="mt-2 grid grid-cols-6 gap-1">
          <button className="btn !px-0" aria-label="Début" onClick={() => setView(0)}>⏮</button>
          <button className="btn !px-0" aria-label="Coup précédent" disabled={!shown} onClick={() => setView(shown - 1)}>◀</button>
          <button className="btn !px-0" aria-label="Coup suivant" disabled={view === null} onClick={() => setView(shown + 1 >= state.moves.length ? null : shown + 1)}>▶</button>
          <button className="btn !px-0" aria-label="Fin" disabled={view === null} onClick={() => setView(null)}>⏭</button>
          <button className="btn !px-0" aria-label="Retourner l’échiquier" onClick={() => setFlipped(!flipped)}>⇅</button>
          <button className="btn !px-0" aria-label={full ? 'Quitter le plein écran' : 'Plein écran'} aria-pressed={full} onClick={toggleFull}>{full ? '✕' : '⛶'}</button>
        </div>
      </div>

      <div className="g-top min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn" onClick={onLeave}>← Bots</button>
          <span className="mr-auto text-sm"><b>{level.icon} {level.name}</b> <span className="text-zinc-400">· {STYLES[setup.style][0]} · {setup.assisted ? '🎓 assisté' : '⚔️ sans aide'}{setup.start ? ` · ${setup.start.name}` : ''}</span></span>
          {!over && <button className="btn" onClick={() => { if (confirm('Abandonner la partie ?')) setState((s) => finish(s, { winner: other(mine), reason: 'abandon' })); }}>🏳 Abandonner</button>}
        </div>
        {(error || live.error) && <div className="mt-2"><ErrorBox>{error || live.error} <button className="btn ml-2" onClick={() => setRetry(retry + 1)}>Réessayer</button></ErrorBox></div>}
      </div>

      <div className="g-moves min-w-0">
        <div className="card !p-3">
          {!notation.length ? <p className="text-sm text-zinc-500">{myTurn ? 'À toi de commencer.' : 'Le bot commence.'}</p> : (
            <ol className="flex max-h-32 flex-wrap gap-x-1 gap-y-0.5 overflow-y-auto text-sm">
              {notation.map(({ i, san }) => <li key={i}>{i % 2 === 0 && <span className="mr-1 text-zinc-500">{i / 2 + 1}.</span>}<button className={`cursor-pointer rounded px-1 ${shown === i + 1 ? 'bg-violet/40' : ''}`} style={{ color: setup.assisted && live.moves[i]?.color === mine && ['inaccuracy', 'mistake', 'blunder'].includes(live.moves[i].category) ? CAT[live.moves[i].category].color : undefined }} onClick={() => setView(i + 1 >= state.moves.length ? null : i + 1)}>{san}</button></li>)}
            </ol>
          )}
        </div>
      </div>

      <div className="g-main min-w-0 space-y-3">
        {over && <Report state={state} me={me} scheduler={scheduler} onRematch={() => onStart({ ...setup })} onNew={onLeave} />}
        {!over && setup.assisted && (
          <>
            <div className="flex flex-wrap gap-2">
              <button className="btn" disabled={!myTurn} onClick={() => void hint()}>💡 Indice</button>
              <button className="btn" disabled={!state.moves.length} onClick={takeBack}>↶ Reprendre le coup</button>
              <button className="btn" onClick={() => ask()}>Demander à Neuille</button>
            </div>
            {help?.fen === game.fen && <p className="card !p-3 text-sm" role="status">{help.text}</p>}
            {setup.advice && (fresh && info ? (
              <ChessCoach mood={info.mood} title={`${CAT[fresh.category].icon} ${frSan(fresh.san)} · ${CAT[fresh.category].label}`} color={CAT[fresh.category].color} text={`${info.headline} ${info.simple}`}
                onShow={fresh.bestUci !== fresh.uci ? () => { setView(fresh.ply - 1); setDrawn({ fen: fresh.fenBefore, arrows: [fresh.bestUci], squares: [] }); } : undefined} />
            ) : <ChessCoach mood="focused" title="Je regarde" text="Joue : je te dirai ce que vaut ton coup." />)}
            {setup.advice && mate && <p className="card !p-3 text-sm" role="status"><b>♚ {mate.title}.</b> {mate.detail}</p>}
            <p className="text-xs text-zinc-500">Analyse rapide (profondeur {DEPTHS.fast.depth}) : le bilan de fin est plus précis.</p>
          </>
        )}
        {!over && !setup.assisted && <ChessCoach mood="focused" title="Bonne partie !" text="Je ne dis rien avant la fin. Le bilan t’attend après." />}
      </div>
    </div>
  );
}
