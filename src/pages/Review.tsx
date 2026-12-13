import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { DEPTHS, CATEGORIES, formatScore, toEvaluated, terminal, type DepthKey, type Score } from '../analysis/analyze';
import type { CachedSearch } from '../analysis/position';
import type { Progress as Job } from '../analysis/progressive';
import { explain, frSan } from '../analysis/explain';
import { KIND_FR, difficulty, kinds, why as whyText } from '../analysis/diagnose';
import { describeMove, mateNote } from '../analysis/mate';
import { keyMoments, type Moment } from '../analysis/moments';
import { PlayerBar } from '../components/Players';
import { ask, onCommand, publish } from '../neuille/bus';
import { toSquares } from '../neuille/tools';
import { ErrorReview, toReview } from '../components/ErrorReview';
import { GameSummary } from '../components/GameSummary';
import { notesFor } from '../components/annotations';
import { fromSan, fromUci, lineToSan, makeMove, parseFen, toFen, toSan, toUci, type Move } from '../chess/chess';
import { Board, type Arrow } from '../components/Board';
import { useFullscreen } from '../components/useFullscreen';
import { setPrefs } from '../prefs';
import { usePrefs } from '../usePrefs';
import { ChessCoach } from '../components/ChessCoach';
import { LazyMount } from '../components/LazyMount';
import { TimeChart, type Marker } from '../components/TimeChart';
import { EvalBar, leader, pawns, signed } from '../components/eval';
import { CAT, Card, CopyButton, Info, PHASE_FR, Progress, Select, Tabs } from '../components/ui';
import { PHASES, accuracy, fmt, isError, isOptimal, summarize, type Analyzed } from '../stats/stats';
import { date } from './Games';

const DEPTH_FR: Record<DepthKey, string> = { fast: 'Rapide', standard: 'Standard', deep: 'Profonde' };
type Level = 'simple' | 'strategic' | 'expert';
const MOMENT_COLOR: Record<Moment['kind'], string> = { turn: '#a78bfa', worst: '#f43f5e', missed: '#fbab3c', swing: '#60a5fa', conversion: '#22c55e', mate: '#f472b6' };

/** Positions reached by following a SAN line from `fen`. */
function walk(fen: string, sans: string[]) {
  let pos = parseFen(fen);
  return sans.map((s) => { const m = fromSan(pos, s)!; pos = makeMove(pos, m); return { fen: toFen(pos), from: m.from, to: m.to, uci: toUci(m) }; });
}
const numbered = (fen: string, sans: string[]) => {
  const p = parseFen(fen);
  return sans.map((s, i) => { const k = i + (p.turn === 'b' ? 1 : 0), n = p.full + Math.floor(k / 2); return k % 2 === 0 ? `${n}. ${s}` : i === 0 ? `${n}... ${s}` : s; }).join(' ');
};

type Live = { fen: string; result?: CachedSearch; score?: Score; thinking: boolean; error?: string };

/** One half-move of the list: only the two rows whose selection changes are redrawn. */
const MoveRow = memo(function MoveRow({ move: m, active, onGo }: { move: Analyzed['analysis']['moves'][number]; active: boolean; onGo: (ply: number) => void }) {
  const special = isError(m) || m.category === 'inaccuracy' || m.category === 'brilliant' || m.category === 'great';
  return <li><button title={CAT[m.category].label} onClick={() => onGo(m.ply)} className={`flex w-full cursor-pointer justify-between rounded px-1.5 py-1 text-left ${active ? 'bg-violet/35' : 'hover:bg-raised'}`}><span style={{ color: special ? CAT[m.category].color : undefined }}>{frSan(m.san)}</span><b style={{ color: CAT[m.category].color }}>{CAT[m.category].icon}</b></button></li>;
});

export function Review({ data, job, username, startPly, errorsOnly, onBack, onReanalyze, search, peek, prefetch, busy }: {
  data: Analyzed; job?: Job; username: string; startPly: number; errorsOnly?: boolean; onBack: () => void; onReanalyze: (d: DepthKey) => void; busy: boolean;
  search: (fen: string, depth: DepthKey, signal: AbortSignal) => Promise<CachedSearch>;
  peek: (fen: string) => Promise<CachedSearch | undefined>;
  prefetch: (fens: string[], signal: AbortSignal) => void;
}) {
  const { game, analysis } = data, { moves } = analysis;
  const total = analysis.total ?? moves.length;
  const [ply, setPly] = useState(() => (errorsOnly ? toReview(moves, game.color)[0]?.ply ?? 0 : Math.min(startPly, moves.length)));
  const [flipped, setFlipped] = useState(game.color === 'b');
  const [playing, setPlaying] = useState(false);
  const [line, setLine] = useState<{ base: string; sans: string[]; step: number; free?: boolean } | null>(null);
  const [showBest, setShowBest] = useState(true);
  const [depth, setDepth] = useState<DepthKey>(analysis.depth === 'fast' ? 'standard' : analysis.depth);
  const prefs = usePrefs(), level = prefs.level, setLevel = (v: Level) => setPrefs({ level: v });
  const [why, setWhy] = useState(false);
  const [tab, setTab] = useState<'analysis' | 'moves' | 'summary'>('analysis');
  const [review, setReview] = useState(!!errorsOnly);
  const [settings, setSettings] = useState(false);
  const [live, setLive] = useState<Live | null>(null);
  const [full, toggleFull] = useFullscreen();
  const go = (n: number) => { setLine(null); setPly(Math.max(0, Math.min(moves.length, n))); };
  const latestGo = useRef(go);
  latestGo.current = go;
  const goStable = useMemo(() => (n: number) => latestGo.current(n), []);
  const stepLine = (by: number) => setLine((l) => l && { ...l, step: Math.max(-1, Math.min(l.sans.length - 1, l.step + by)) });

  const move = ply ? moves[ply - 1] : undefined;
  const mine = move?.color === game.color;
  const info = useMemo(() => (move ? explain(move, mine!) : null), [move, mine]);
  const variation = useMemo(() => (line ? walk(line.base, line.sans) : []), [line?.base, line?.sans]);
  const step = line && line.step >= 0 ? variation[line.step] : undefined;
  const fen = line ? step?.fen ?? line.base : move?.fenAfter ?? moves[0].fenBefore;

  // Neuille sees this position, and can ask the board to show things
  const [coachDraw, setCoachDraw] = useState<{ fen: string; arrows: string[]; squares: string[] }>({ fen: '', arrows: [], squares: [] });
  useEffect(() => {
    publish('review', { game, moves, ply, fen, variation: line ? line.sans.slice(0, line.step + 1) : undefined, drawings: notesFor(fen).map((n) => (n.from === n.to ? 'case ' : 'flèche ') + [n.from, n.to].join('-')) });
  }, [game, moves, ply, fen]);
  useEffect(() => () => publish('review', undefined), []);
  useEffect(() => onCommand((c) => {
    setPlaying(false); setTab('analysis');
    if (c.kind === 'goto') go(c.ply);
    else if (c.kind === 'show') { go(c.ply); setCoachDraw({ fen: c.ply ? moves[c.ply - 1].fenAfter : moves[0].fenBefore, arrows: c.arrows, squares: c.squares ?? [] }); }
    else if (c.kind === 'variation') { setPly(c.ply); setLine({ base: moves[c.ply - 1].fenBefore, sans: c.sans, step: 0 }); }
    else setCoachDraw((d) => ({ ...(d.fen === fen ? d : { arrows: [], squares: [] }), fen, ...(c.kind === 'arrows' ? { arrows: c.moves } : { squares: c.squares }) }));
  }), [fen, moves]);
  const drawn = coachDraw.fen === fen ? coachDraw : null;

  // away from the game's moves, evaluate the position: cache first, then a quick search, then a deeper one
  useEffect(() => {
    if (!line) { setLive(null); return; }
    const abort = new AbortController();
    const at = fen, done = terminal(at);
    if (done) { setLive({ fen: at, score: done.scores[0], thinking: false }); return; }
    const show = (result: CachedSearch, thinking: boolean) => { if (!abort.signal.aborted) setLive({ fen: at, result, score: toEvaluated(at, result).scores[0], thinking }); };
    setLive({ fen: at, thinking: true });
    (async () => {
      const cached = await peek(at);
      if (cached) show(cached, cached.depth < DEPTHS.standard.depth);
      if (!cached) show(await search(at, 'fast', abort.signal), true);
      show(await search(at, 'standard', abort.signal), false);
    })().catch((e) => { if ((e as Error).name !== 'AbortError') setLive({ fen: at, thinking: false, error: (e as Error).message }); });
    return () => abort.abort();
  }, [fen, !!line]);

  // look ahead from the selected move, so that trying the best continuations answers at once
  useEffect(() => {
    if (!move || line || job && job.phase !== 'done') return;
    const abort = new AbortController();
    const after = (from: string, sans: string[]) => walk(from, sans).map((p) => p.fen);
    const t = setTimeout(() => prefetch([...after(move.fenBefore, move.pv.slice(0, 3)), ...after(move.fenBefore, move.altPv.slice(0, 2)), ...after(move.fenAfter, (move.replyPv ?? []).slice(0, 2))], abort.signal), 250);
    return () => { clearTimeout(t); abort.abort(); };
  }, [move?.fenBefore, !!line, job?.phase]);

  const here = live?.fen === fen ? live : null;
  const score: Score | undefined = line ? here?.score : move?.after ?? moves[0].before;
  const liveArrows: Arrow[] = line && showBest && here?.result
    ? here.result.lines.filter(Boolean).slice(0, 3).map((l, i) => ({ uci: l.pv[0], color: i ? '#60a5fa' : '#22c55e', faint: i > 0 })).reverse() : [];
  const reply = move && why && move.replyPv?.[0] ? fromSan(parseFen(move.fenAfter), move.replyPv[0]) : null;
  const arrows: Arrow[] = line ? liveArrows : move && showBest ? [...(move.bestUci !== move.uci ? [{ uci: move.bestUci, color: prefs.arrow }] : []), ...(reply ? [{ uci: toUci(reply), color: '#ef4444' }] : [])] : [];
  const names = { w: game.color === 'w' ? username : game.opponent, b: game.color === 'b' ? username : game.opponent };
  const mate = useMemo(() => (move ? mateNote(move) : null), [move]);
  const points = (c: 'w' | 'b') => (game.unfinished ? '*' : game.result === 'draw' ? '½' : (game.result === 'win') === (c === game.color) ? '1' : '0');
  const bar = (c: 'w' | 'b') => <PlayerBar name={names[c]} color={c} rating={c === game.color ? game.rating : game.opponentRating} score={points(c)} you={c === game.color} lookup={game.source !== 'pgn' && game.source !== 'lichess' && !(c === game.color && username === 'Toi')} />;
  const sides = (['w', 'b'] as const).map((c) => ({ c, ...summarize(moves.filter((m) => m.color === c)) }));
  const moments = useMemo(() => keyMoments(moves, game.color, game.result === 'win'), [moves, game]);
  const errors = moves.filter((m) => m.color === game.color && (isError(m) || m.category === 'inaccuracy'));
  const bests = moves.filter((m) => m.color === game.color && isOptimal(m));
  const following = (list: { ply: number }[], dir: 1 | -1 = 1) => (dir > 0 ? list.find((m) => m.ply > ply) ?? list[0] : [...list].reverse().find((m) => m.ply < ply) ?? list[list.length - 1]);
  const jump = (list: { ply: number }[], dir: 1 | -1 = 1) => { const t = following(list, dir); if (t) { setPlaying(false); go(t.ply); } };
  const labels = moves.map((m) => `${Math.ceil(m.ply / 2)}${m.color === 'w' ? '.' : '…'} ${frSan(m.san)}`);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const k = e.key.toLowerCase();
      let used = true;
      if ((e.ctrlKey || e.metaKey) && (k === 'z' || k === 'y')) stepLine(k === 'y' || e.shiftKey ? 1 : -1);
      else if (e.ctrlKey || e.metaKey || e.altKey) used = false;
      else if (k === 'arrowleft') { setPlaying(false); if (line) stepLine(-1); else go(ply - 1); }
      else if (k === 'arrowright') { setPlaying(false); if (line) stepLine(1); else go(ply + 1); }
      else if (k === 'home') go(0);
      else if (k === 'end') go(moves.length);
      else if (k === 'escape') setLine(null);
      else if (k === 'e') jump(errors, e.shiftKey ? -1 : 1);
      else if (k === 'b') jump(bests, e.shiftKey ? -1 : 1);
      else if (k === 'm') jump(moments, e.shiftKey ? -1 : 1);
      else if (k === 'f') setFlipped((f) => !f);
      else used = false;
      if (used) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  useEffect(() => {
    if (!playing) return;
    if (ply >= moves.length) { setPlaying(false); return; }
    const t = setTimeout(() => go(ply + 1), 900);
    return () => clearTimeout(t);
  }, [playing, ply]);

  const explore = (m: Move) => {
    const p = parseFen(fen), san = toSan(p, m);
    setPlaying(false);
    if (!line) setLine({ base: fen, sans: [san], step: 0, free: true });
    else if (line.sans[line.step + 1] === san) stepLine(1);
    else setLine({ base: line.base, sans: [...line.sans.slice(0, line.step + 1), san], step: line.step + 1, free: true });
  };
  const show = (sans: string[]) => { if (move && sans.length) { setPlaying(false); setLine({ base: move.fenBefore, sans, step: 0 }); } };
  const goReview = (n: number) => { go(n); setTab('analysis'); document.getElementById('board')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); };
  const only = (t: typeof tab) => (tab === t ? '' : 'max-lg:hidden');

  // the advantage curve: index = number of half-moves played
  const peak = Math.max(0, ...moves.flatMap((m) => (m.after.cp !== undefined ? [Math.abs(m.after.cp) / 100] : [])));
  const limit = Math.min(10, Math.max(3, Math.ceil(peak)));
  const first = moves[0].before;
  const curve = useMemo(() => [{ label: 'Départ', value: pawns(first, limit), note: signed(+pawns(first, limit).toFixed(2)) }, ...moves.map((m, i) => ({ label: labels[i], value: pawns(m.after, limit), note: formatScore(m.after) }))], [moves, limit]);
  const markers: Marker[] = useMemo(() => [
    ...errors.map((m): Marker => ({ index: m.ply, color: CAT[m.category].color, kind: 'error', title: `${CAT[m.category].label} : ${labels[m.ply - 1]}` })),
    ...moments.map((m): Marker => ({ index: m.ply, color: MOMENT_COLOR[m.kind], kind: 'moment', title: m.label })),
  ], [moves, moments, game]);
  const zones = PHASES.flatMap((p) => { const ms = moves.filter((m) => m.phase === p); return ms.length > 2 ? [{ label: PHASE_FR[p], from: ms[0].ply - 1, to: ms[ms.length - 1].ply }] : []; });
  const running = job && job.phase !== 'done';

  return (
    <div className="space-y-4">
      <div className="board-grid three">
        <div className="g-top min-w-0 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn" onClick={onBack}>← Parties</button>
        <div className="mr-auto min-w-0 text-sm max-sm:hidden">♔ <b>{names.w}</b> (Blancs) contre ♚ <b>{names.b}</b> (Noirs) <span className="text-zinc-500">· {date(game.endTime)} · {game.opening}</span></div>
        <Select label="Profondeur" value={depth} onChange={setDepth} options={Object.keys(DEPTHS).map((k): [DepthKey, string] => [k as DepthKey, DEPTH_FR[k as DepthKey]])} />
        <button className="btn" disabled={busy} onClick={() => onReanalyze(depth)}>Ré-analyser</button>
        <button className="btn" onClick={() => ask()}>Demander à Neuille</button>
      </div>
      {running ? (
        <div className="card !p-3 text-sm" role="status">
          <div className="mb-1.5 flex flex-wrap justify-between gap-x-3">
            <b>{job.phase === 'quick' ? 'Analyse rapide en cours' : 'Analyse rapide terminée · analyse approfondie en cours'}</b>
            <span className="tabular-nums text-zinc-400">{Math.round((100 * job.done) / job.total)} % · {job.done}/{job.total} positions · profondeur {job.depth}</span>
          </div>
          <Progress value={job.done / job.total} />
        </div>
      ) : (
        <p className="text-xs text-zinc-500">{analysis.stage === 'quick' || analysis.stage === 'partial' ? 'Analyse provisoire (première passe). Relance l’analyse pour la terminer.' : `Analyse complète · ${moves.length} coups · profondeur ${DEPTHS[analysis.depth].depth}.`}</p>
      )}
        </div>
        <div id="board" className={`g-board min-w-0 ${full ? 'full' : ''}`}>
          <div className="mb-1">{bar(flipped ? 'w' : 'b')}</div>
          <div className="flex gap-1.5">
            <EvalBar score={score} flipped={flipped} />
            <div className="min-w-0 flex-1"><Board fen={fen} flipped={flipped} arrows={drawn ? [...arrows, ...drawn.arrows.map((uci) => ({ uci, color: '#22d3ee' }))] : arrows} last={line ? step : move} badge={!line && move ? CAT[move.category] : undefined} marks={[...(!line && info && why ? info.marks : []), ...toSquares(drawn?.squares ?? []).map((square) => ({ square, color: '#22d3ee' }))]} onMove={explore} annotate /></div>
          </div>
                    <div className="mt-1">{bar(flipped ? 'b' : 'w')}</div>
          <div className="mt-2 grid grid-cols-7 gap-1">
            <button className="btn !px-0" aria-label="Début" onClick={() => go(0)}>⏮</button>
            <button className="btn !px-0" aria-label="Coup précédent" onClick={() => (line ? stepLine(-1) : go(ply - 1))}>◀</button>
            <button className="btn !px-0" onClick={() => { if (!playing && ply >= moves.length) go(0); else setLine(null); setPlaying(!playing); }}>{playing ? 'Pause' : 'Lire'}</button>
            <button className="btn !px-0" aria-label="Coup suivant" onClick={() => (line ? stepLine(1) : go(ply + 1))}>▶</button>
            <button className="btn !px-0" aria-label="Fin" onClick={() => go(moves.length)}>⏭</button>
            <button className="btn !px-0" aria-label="Retourner l’échiquier" onClick={() => setFlipped(!flipped)}>⇅</button>
            <button className="btn !px-0" aria-label={full ? 'Quitter le plein écran' : 'Plein écran'} aria-pressed={full} onClick={toggleFull}>{full ? '✕' : '⛶'}</button>
          </div>
          <p className="mt-1 text-center text-xs text-zinc-400">{score ? `${formatScore(score)} · ${leader(score)}` : 'Stockfish réfléchit…'}</p>
          <div className="mt-1 pl-8"><TimeChart compact height={70} name={`Évolution de l’avantage, ${game.id}`} points={curve} min={-limit} max={limit} baseline={0} split cursor={ply} onSelect={(i) => { setPlaying(false); go(i); }} /></div>
          <div className="mt-1 grid grid-cols-3 gap-1">
            {([['Erreur', errors, '#f9703e'], ['Meilleur', bests, '#22c55e'], ['Moment', moments, '#a78bfa']] as const).map(([label, list, color]) => (
              <div key={label} className="flex items-center justify-between rounded-xl border border-edge">
                <button className="cursor-pointer px-2 py-1.5 disabled:opacity-30" aria-label={`${label} précédent`} disabled={!list.length} onClick={() => jump(list, -1)}>‹</button>
                <span className="text-xs font-semibold" style={{ color }}>{label} ({list.length})</span>
                <button className="cursor-pointer px-2 py-1.5 disabled:opacity-30" aria-label={`${label} suivant`} disabled={!list.length} onClick={() => jump(list)}>›</button>
              </div>
            ))}
          </div>
          {line && (
            <div className="mt-2 space-y-2 rounded-xl border border-electric/40 p-2 text-sm">
              <div className="flex flex-wrap items-center gap-1">
                <b className="mr-1">{line.free ? 'Ta variante' : 'Variante du moteur'}</b>
                {line.sans.map((san, i) => <button key={i} className={`cursor-pointer rounded px-1.5 py-0.5 text-xs ${line.step === i ? 'bg-violet text-white' : 'bg-raised'} ${i > line.step ? 'opacity-50' : ''}`} onClick={() => setLine({ ...line, step: i })}>{frSan(san)}</button>)}
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <button className="btn !py-1 !text-xs" disabled={line.step < 0} onClick={() => stepLine(-1)}>Annuler</button>
                <button className="btn !py-1 !text-xs" disabled={line.step >= line.sans.length - 1} onClick={() => stepLine(1)}>Refaire</button>
                <button className="btn btn-primary !py-1 !text-xs" onClick={() => setLine(null)}>Revenir à la partie</button>
              </div>
              <p className="text-xs text-zinc-300">
                {here?.error ?? (here?.result && here.score ? <>Meilleur coup : <b>{frSan(lineToSan(fen, [here.result.best], 1)[0] ?? '—')}</b> · {numbered(fen, lineToSan(fen, here.result.lines[0]?.pv ?? [], 6).map(frSan))} (prof. {here.result.depth}{here.thinking ? ', j’approfondis…' : ''})</> : here?.score ? leader(here.score) : 'Stockfish réfléchit…')}
              </p>
              {here?.score && move && <p className="text-xs text-zinc-500">Position de la partie : {formatScore(move.after)} · ta variante : {formatScore(here.score)}</p>}
            </div>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <CopyButton label="Copier FEN" text={fen} />
            <CopyButton label="Copier PGN" text={game.pgn} />
            <button className="btn !py-1 !text-xs" aria-expanded={settings} onClick={() => setSettings(!settings)}>Apparence</button>
            <label className="ml-auto text-xs text-zinc-400"><input type="checkbox" className="accent-violet" checked={showBest} onChange={(e) => setShowBest(e.target.checked)} /> flèches du moteur</label>
          </div>
          {settings && (
            <div className="mt-2 flex flex-wrap gap-2">
              <a className="btn !py-1 !text-xs" href="#/@settings">Thèmes, pièces et couleurs ›</a>
              <code className="w-full break-all text-xs text-zinc-500">{fen}</code>
              <p className="w-full text-xs text-zinc-500 max-sm:hidden">Clavier : ← → coups · E erreur · B meilleur coup · M moment (avec Maj : précédent) · F retourner · Échap revenir à la partie · Ctrl+Z annuler.</p>
            </div>
          )}
          <div className="mt-3 lg:hidden"><Tabs label="Sections de la revue" value={tab} onChange={setTab} options={[['analysis', 'Analyse'], ['moves', 'Coups'], ['summary', 'Résumé']]} /></div>
        </div>

        <div className={`g-moves min-w-0 ${only('moves')}`}>
          <div className="card !p-3">
            <h2 className="mb-2 font-semibold">Coups {moves.length < total && <span className="text-xs font-normal text-zinc-500">({moves.length}/{total})</span>}</h2>
            <button className="btn btn-primary mb-2 w-full" disabled={!errors.length} onClick={() => { const t = following(errors); if (t) goReview(t.ply); }}>{errors.length ? `Revoir mes erreurs (${errors.length})` : 'Aucune erreur à revoir'}</button>
            <ol className="grid max-h-[26rem] lg:max-h-48 min-[1680px]:max-h-[calc(100dvh-14rem)] grid-cols-[2rem_1fr_1fr] gap-x-1 overflow-y-auto text-sm">
              {moves.map((m, i) => [
                (m.color === 'w' || i === 0) && <li key={`n${i}`} className="py-1 text-zinc-500">{Math.ceil(m.ply / 2)}.</li>,
                i === 0 && m.color === 'b' && <li key="gap" />,
                <MoveRow key={i} move={m} active={ply === m.ply} onGo={goStable} />,
              ])}
            </ol>
          </div>
        </div>

        <div className={`g-main min-w-0 space-y-3 ${only('analysis')}`}>
          {review && <ErrorReview moves={moves} me={game.color} ply={ply} onGo={(n) => { setPlaying(false); go(n); }} onClose={() => setReview(false)} />}
          {!review && <button className="btn w-full" onClick={() => { setReview(true); const first = toReview(moves, game.color)[0]; if (first) go(first.ply); }}>Revoir uniquement mes erreurs</button>}
          {!move || !info ? (
            <ChessCoach mood="neutral" title="Prêt ?" text="Avance avec ▶, ton clavier ou la courbe. Tu peux aussi glisser une pièce pour essayer tes propres idées." />
          ) : (
            <>
              <ChessCoach mood={info.mood} title={`${CAT[move.category].icon} ${frSan(move.san)} · ${CAT[move.category].label}`} color={CAT[move.category].color}
                text={`${info.headline} ${info.simple}`} open={why} onWhy={() => setWhy(!why)} onShow={move.pv.length ? () => { show(move.pv); document.getElementById('board')?.scrollIntoView({ block: 'nearest' }); } : undefined}>
                <div className="mt-3 space-y-2 border-t border-edge pt-2 text-sm">
                  <Select label="Niveau d’explication" value={level} onChange={setLevel} options={[['simple', 'Niveau 1 · Simple'], ['strategic', 'Niveau 2 · Stratégique'], ['expert', 'Niveau 3 · Expert']]} />
                  {level !== 'simple' && info.strategic.map((t) => <p key={t} className="text-zinc-300">{t}</p>)}
                  {level === 'expert' && info.expert.map((t) => <p key={t} className="text-zinc-400">{t}</p>)}
                  {level === 'expert' && <p className="text-xs text-zinc-500">{analysis.engine}, profondeur {DEPTHS[analysis.depth].depth}.</p>}
                  <p className="text-zinc-300"><b>Pourquoi « {CAT[move.category].label} » :</b> {whyText(move)} {difficulty(move)}</p>
                  {kinds(move).length > 0 && <div className="flex flex-wrap gap-1">{kinds(move).map((k) => <span key={k} className="rounded-full bg-raised px-2 py-0.5 text-xs text-amber-200">{KIND_FR[k]}</span>)}</div>}
                  <p><b className="text-electric">La prochaine fois :</b> {info.advice}</p>
                </div>
              </ChessCoach>
              {mate && (
                <div className={`card !p-3 text-sm ${mate.kind === 'delivered' || mate.kind === 'forced' ? '!border-mint' : mate.kind === 'threat' ? '!border-amber-400' : '!border-rose-500'}`} role="status">
                  <b className="text-base">♚ {mate.title}</b><p className="text-zinc-300">{mate.detail}</p>
                  {mate.line && mate.line.sans.length > 0 && <button className="btn mt-2 !py-1 !text-xs" onClick={() => { setPlaying(false); setLine({ base: mate.line!.fen, sans: mate.line!.sans, step: 0 }); }}>{mate.line.label}</button>}
                  {mate.kind !== 'delivered' && mate.kind !== 'threat' && <p className="mt-1 text-xs text-zinc-500">Distance donnée par {analysis.engine} à la profondeur {DEPTHS[analysis.depth].depth}.</p>}
                </div>
              )}
              <div className="card !p-3 text-sm">
                <b>{describeMove(move)}</b> <span className="text-zinc-400">· {Math.ceil(move.ply / 2)}{move.color === 'w' ? '.' : '…'} {frSan(move.san)} · {move.color === 'w' ? 'Blancs' : 'Noirs'}</span>
                <p className="text-zinc-300">{move.bestUci === move.uci ? 'C’est le coup recommandé par le moteur.' : <>Coup recommandé : <b className="text-mint">{frSan(move.bestSan)}</b>. Écart avec le coup joué : {move.cpLoss} centipions, {Math.max(0, move.color === 'w' ? move.winBefore - move.winAfter : move.winAfter - move.winBefore).toFixed(0)} points de chances de gain.</>}</p>
              </div>
              <div className="card grid grid-cols-3 gap-2 text-center text-sm">
                <div><div className="text-xs text-zinc-500">Avant → après<Info text="Avantage en pions, vu des Blancs. Positif : les Blancs sont mieux. M3 : mat en 3." /></div><b>{formatScore(move.before)} → {formatScore(move.after)}</b></div>
                <div><div className="text-xs text-zinc-500">Écart<Info text="En centipions : 100 équivaut à la valeur d’un pion." /></div><b>{move.cpLoss} cp</b></div>
                <div><div className="text-xs text-zinc-500">Temps</div><b>{move.spent !== undefined ? `${move.spent} s` : '—'}</b></div>
              </div>
              {([['Meilleur coup', move.pv, '#22c55e'], ['Deuxième choix', move.altPv, '#60a5fa']] as const).map(([label, sans, color]) => sans.length > 0 && (
                <div key={label} className="card !p-3">
                  <div className="mb-2 flex items-center justify-between gap-2"><b className="text-sm" style={{ color }}>{label} : {frSan(sans[0])}</b><CopyButton label="Copier la variante" text={`[SetUp "1"]\n[FEN "${move.fenBefore}"]\n\n${numbered(move.fenBefore, sans)}`} /></div>
                  <div className="flex flex-wrap gap-1">{sans.map((s, i) => <button key={i} className={`cursor-pointer rounded px-1.5 py-0.5 text-xs ${line && !line.free && line.sans === sans && line.step === i ? 'bg-violet text-white' : 'bg-raised'}`} onClick={() => { setPlaying(false); setLine({ base: move.fenBefore, sans, step: i }); }}>{frSan(s)}</button>)}</div>
                </div>
              ))}
                          </>
          )}
        </div>
      </div>

      <div className={`space-y-4 ${only('summary')}`}>
        <Card title="Courbe d’avantage" info="Avantage en pions après chaque coup, vu des Blancs : +3, les Blancs ont environ trois pions d’avance ; −2, les Noirs en ont deux. Les mats sont collés au bord."
          note={`Méthode : évaluation de ${analysis.engine} à chaque position, échelle limitée à ±${limit}. Traits en bas : tes erreurs. Pointillés : moments décisifs.`}>
          <LazyMount height={340}><TimeChart name={`Courbe d’avantage, ${game.id}`} points={curve} min={-limit} max={limit} baseline={0} split format={(v) => signed(+v.toFixed(1))} cursor={ply} markers={markers} zones={zones} height={280} onSelect={(i) => { setPlaying(false); go(i); setTab((t) => (t === 'summary' ? 'summary' : t)); }} /></LazyMount>
        </Card>
        <Card title="En bref"><GameSummary moves={moves} me={game.color} won={game.result === 'win'} onGo={goReview} /></Card>
        <Card title="Moments décisifs">
          {!moments.length ? <p className="text-sm text-zinc-500">Partie linéaire : aucun moment ne ressort.</p> : (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{moments.map((m) => <button key={m.kind + m.ply} className="btn flex items-center gap-2 text-left" onClick={() => goReview(m.ply)}><i className="size-2.5 shrink-0 rounded-full" style={{ background: MOMENT_COLOR[m.kind] }} /><span className="min-w-0 flex-1">{m.label}</span><span className="text-zinc-400">{labels[m.ply - 1]}</span></button>)}</div>
          )}
        </Card>
        <Card title="Résumé de la partie" note={game.officialAccuracy !== undefined ? `Précision officielle Chess.com pour toi : ${game.officialAccuracy} % (méthode différente).` : 'Chess.com n’a pas publié de précision pour cette partie.'}>
          <table className="w-full text-sm tabular-nums">
            <thead><tr className="text-zinc-500"><th /><th className="max-w-24 truncate text-right">♔ Blancs · {names.w}</th><th className="max-w-24 truncate text-right">♚ Noirs · {names.b}</th></tr></thead>
            <tbody>
              <tr><td>Précision<Info text="Note de 0 à 100 basée sur les chances de gain perdues à chaque coup." /></td>{sides.map((s) => <td key={s.c} className="text-right text-xl font-bold">{fmt(s.accuracy, ' %')}</td>)}</tr>
              {CATEGORIES.map((c) => <tr key={c}><td style={{ color: CAT[c].color }}>{CAT[c].icon} {CAT[c].label}</td>{sides.map((s) => <td key={s.c} className="text-right">{s.counts[c] ? <button className="cursor-pointer px-2 underline decoration-edge underline-offset-2" aria-label={`${CAT[c].label}, ${s.c === 'w' ? 'Blancs' : 'Noirs'} : voir`} onClick={() => { const t = following(moves.filter((m) => m.color === s.c && m.category === c)); if (t) goReview(t.ply); }}>{s.counts[c]}</button> : 0}</td>)}</tr>)}
              {PHASES.map((p) => <tr key={p} className="border-t border-edge"><td className="text-zinc-400">{PHASE_FR[p]}</td>{sides.map((s) => <td key={s.c} className="text-right">{fmt(accuracy(moves.filter((m) => m.color === s.c && m.phase === p)), ' %')}</td>)}</tr>)}
            </tbody>
          </table>
        </Card>
        <details className="card text-sm text-zinc-400">
          <summary className="cursor-pointer font-semibold text-zinc-200">Comment les coups sont classés</summary>
          <p className="mt-2">Ces étiquettes viennent de NeuilleChess et de {analysis.engine} (profondeur {DEPTHS[analysis.depth].depth}). Ce ne sont pas les classements officiels de Chess.com, absents de son API publique. Les commentaires sont générés par des règles, sans IA.</p>
          <ul className="mt-2 list-disc pl-5">
            <li>Perte : baisse des chances de gain par rapport au choix du moteur.</li>
            <li>Brillant : perd 2 points au plus, laisse 2 points de matériel à prendre, garde au moins 50 %, sans autre ligne déjà au-dessus de 90 %.</li>
            <li>Très bon : le coup du moteur quand le deuxième choix est pire de 15 points ou plus.</li>
            <li>Meilleur : premier choix. Excellent ≤ 2, Bon ≤ 5, Imprécision ≤ 10, Erreur ≤ 20, Gaffe au-delà.</li>
            <li>Finale : 26 points de matériel (hors pions) ou moins. Ouverture : jusqu’au coup 10.</li>
          </ul>
        </details>
      </div>
    </div>
  );
}
