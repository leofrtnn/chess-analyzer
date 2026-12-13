import { useEffect, useMemo, useState } from 'react';
import { CATEGORIES, DEPTHS, formatScore, type DepthKey } from '../analysis/analyze';
import { fromSan, makeMove, parseFen, toFen, toUci } from '../chess/chess';
import { Board, type Arrow } from '../components/Board';
import { LineChart } from '../components/charts';
import { CAT, Card, CopyButton, Select } from '../components/ui';
import { PHASES, accuracy, fmt, summarize, type Analyzed } from '../stats/stats';
import { date } from './Games';

/** Positions reached by following a SAN line from `fen`. */
function walk(fen: string, sans: string[]) {
  let pos = parseFen(fen);
  return sans.map((s) => { const m = fromSan(pos, s)!; pos = makeMove(pos, m); return { fen: toFen(pos), from: m.from, to: m.to, uci: toUci(m) }; });
}
const numbered = (fen: string, sans: string[]) => {
  const p = parseFen(fen);
  return sans.map((s, i) => { const k = i + (p.turn === 'b' ? 1 : 0), n = p.full + Math.floor(k / 2); return k % 2 === 0 ? `${n}. ${s}` : i === 0 ? `${n}... ${s}` : s; }).join(' ');
};

export function Review({ data, username, onBack, onReanalyze, busy }: { data: Analyzed; username: string; onBack: () => void; onReanalyze: (d: DepthKey) => void; busy: boolean }) {
  const { game, analysis } = data, { moves } = analysis;
  const [ply, setPly] = useState(0);
  const [flipped, setFlipped] = useState(game.color === 'b');
  const [playing, setPlaying] = useState(false);
  const [line, setLine] = useState<{ sans: string[]; step: number } | null>(null);
  const [showBest, setShowBest] = useState(true);
  const [depth, setDepth] = useState<DepthKey>(analysis.depth);
  const go = (n: number) => { setLine(null); setPly(Math.max(0, Math.min(moves.length, n))); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement) return;
      const map: Record<string, number> = { ArrowLeft: ply - 1, ArrowRight: ply + 1, Home: 0, End: moves.length };
      if (e.key in map) { e.preventDefault(); setPlaying(false); go(map[e.key]); }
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

  const move = ply ? moves[ply - 1] : undefined;
  const variation = useMemo(() => (line && move ? walk(move.fenBefore, line.sans) : []), [line, move]);
  const step = line ? variation[line.step] : undefined;
  const fen = step?.fen ?? move?.fenAfter ?? moves[0].fenBefore;
  const score = move?.after ?? moves[0].before, win = move?.winAfter ?? moves[0].winBefore;
  const arrows: Arrow[] = !line && move && showBest && move.bestUci !== move.uci ? [{ uci: move.bestUci, color: '#34d399' }] : [];
  const names = { w: game.color === 'w' ? username : game.opponent, b: game.color === 'b' ? username : game.opponent };
  const sides = (['w', 'b'] as const).map((c) => ({ c, ...summarize(moves.filter((m) => m.color === c)) }));
  const running = (c: 'w' | 'b') => moves.map((_, i) => accuracy(moves.slice(0, i + 1).filter((m) => m.color === c)));
  const labels = moves.map((m) => `${Math.ceil(m.ply / 2)}${m.color === 'w' ? '.' : '…'} ${m.san}`);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn" onClick={onBack}>← Games</button>
        <div className="mr-auto text-sm"><b>{names.w}</b> vs <b>{names.b}</b> <span className="text-zinc-500">· {date(game.endTime)} · {game.opening}</span></div>
        <Select label="Depth" value={depth} onChange={setDepth} options={Object.entries(DEPTHS).map(([k, v]): [DepthKey, string] => [k as DepthKey, v.label])} />
        <button className="btn" disabled={busy} onClick={() => onReanalyze(depth)}>Re-analyze</button>
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,560px)_minmax(0,1fr)]">
        <div className="min-w-0">
          <div className="flex gap-2">
            <div className="relative w-5 overflow-hidden rounded-md bg-zinc-800" title={formatScore(score)} aria-label={`Evaluation ${formatScore(score)}`}>
              <div className={`absolute inset-x-0 bg-zinc-100 transition-all duration-300 ${flipped ? 'top-0' : 'bottom-0'}`} style={{ height: `${win}%` }} />
            </div>
            <div className="min-w-0 flex-1"><Board fen={fen} flipped={flipped} arrows={arrows} last={step ?? move} badge={!line && move ? CAT[move.category] : undefined} /></div>
          </div>
          <div className="mt-2 grid grid-cols-6 gap-1">
            <button className="btn" aria-label="Start" onClick={() => go(0)}>⏮</button>
            <button className="btn" aria-label="Previous move" onClick={() => go(ply - 1)}>◀</button>
            <button className="btn" aria-label={playing ? 'Pause' : 'Replay'} onClick={() => { if (!playing && ply >= moves.length) go(0); setPlaying(!playing); }}>{playing ? 'Pause' : 'Play'}</button>
            <button className="btn" aria-label="Next move" onClick={() => go(ply + 1)}>▶</button>
            <button className="btn" aria-label="End" onClick={() => go(moves.length)}>⏭</button>
            <button className="btn" aria-label="Flip board" onClick={() => setFlipped(!flipped)}>⇅</button>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <CopyButton label="Copy FEN" text={fen} />
            <CopyButton label="Copy game PGN" text={game.pgn} />
            <label className="ml-auto text-xs text-zinc-400"><input type="checkbox" className="accent-violet" checked={showBest} onChange={(e) => setShowBest(e.target.checked)} /> best-move arrow</label>
          </div>
          <code className="mt-2 block break-all text-xs text-zinc-500">{fen}</code>
        </div>

        <div className="min-w-0 space-y-4">
          <Card>
            {!move ? <p className="text-sm text-zinc-400">Start position. Use the arrows, your keyboard, the move list or the graph.</p> : (
              <div className="space-y-2 text-sm">
                <div className="text-lg font-bold" style={{ color: CAT[move.category].color }}>{CAT[move.category].icon} {move.san} · {CAT[move.category].label}</div>
                <div className="text-zinc-400">Eval {formatScore(move.before)} → {formatScore(move.after)} · loss {move.cpLoss} cp · accuracy {move.accuracy.toFixed(0)}%{move.spent !== undefined && ` · ${move.spent}s`}</div>
                {move.missedMate && <div className="text-rose-300">A forced mate was available.</div>}
                {[['Best', move.pv, '#34d399'], ['Alternative', move.altPv, '#60a5fa']].map(([label, sans, color]) => (sans as string[]).length > 0 && (
                  <div key={label as string} className="rounded-xl border border-edge p-2">
                    <div className="mb-1 flex items-center justify-between"><b style={{ color: color as string }}>{label as string}: {(sans as string[])[0]}</b><CopyButton label="Copy PGN" text={`[SetUp "1"]\n[FEN "${move.fenBefore}"]\n\n${numbered(move.fenBefore, sans as string[])}`} /></div>
                    <div className="flex flex-wrap gap-1">{(sans as string[]).map((s, i) => <button key={i} className={`rounded px-1.5 py-0.5 text-xs ${line?.sans === sans && line.step === i ? 'bg-violet text-white' : 'bg-edge'}`} onClick={() => { setPlaying(false); setLine({ sans: sans as string[], step: i }); }}>{s}</button>)}</div>
                  </div>
                ))}
                {line && <button className="btn" onClick={() => setLine(null)}>Back to the game</button>}
              </div>
            )}
          </Card>
          <Card title="Moves">
            <ol className="grid max-h-72 grid-cols-[2.5rem_1fr_1fr] gap-x-1 overflow-y-auto text-sm">
              {moves.map((m, i) => [
                (m.color === 'w' || i === 0) && <li key={`n${i}`} className="py-1 text-zinc-500">{Math.ceil(m.ply / 2)}.</li>,
                i === 0 && m.color === 'b' && <li key="gap" />,
                <li key={i}><button onClick={() => go(m.ply)} className={`flex w-full justify-between rounded px-2 py-1 text-left ${ply === m.ply ? 'bg-violet/30' : 'hover:bg-edge'}`}><span>{m.san}</span><b style={{ color: CAT[m.category].color }}>{CAT[m.category].icon}</b></button></li>,
              ])}
            </ol>
          </Card>
        </div>
      </div>

      <Card title="Evaluation (White's winning chances, %) — tap to jump to a move">
        <LineChart series={[{ name: 'White', color: '#8b5cf6', values: moves.map((m) => m.winAfter) }]} labels={labels} min={0} max={100} marker={ply ? ply - 1 : undefined} onSelect={(i) => go(i + 1)} unit="%" />
      </Card>
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Game report" note={game.officialAccuracy !== undefined ? `Chess.com's own accuracy for you: ${game.officialAccuracy}%. It uses a different method from ours.` : 'Chess.com published no accuracy for this game.'}>
          <table className="w-full text-sm tabular-nums">
            <thead><tr className="text-zinc-500"><th className="text-left font-normal">&nbsp;</th>{sides.map((s) => <th key={s.c} className="max-w-24 truncate text-right">{names[s.c]}</th>)}</tr></thead>
            <tbody>
              <tr><td>Accuracy</td>{sides.map((s) => <td key={s.c} className="text-right text-lg font-bold">{fmt(s.accuracy, '%')}</td>)}</tr>
              <tr><td>Avg. centipawn loss</td>{sides.map((s) => <td key={s.c} className="text-right">{fmt(s.acpl, '', 0)}</td>)}</tr>
              {CATEGORIES.map((c) => <tr key={c}><td style={{ color: CAT[c].color }}>{CAT[c].icon} {CAT[c].label}</td>{sides.map((s) => <td key={s.c} className="text-right">{s.counts[c]}</td>)}</tr>)}
              {PHASES.map((p) => <tr key={p}><td className="capitalize text-zinc-400">{p} accuracy</td>{sides.map((s) => <td key={s.c} className="text-right">{fmt(accuracy(moves.filter((m) => m.color === s.c && m.phase === p)), '%')}</td>)}</tr>)}
            </tbody>
          </table>
        </Card>
        <Card title="Accuracy as the game goes"><LineChart series={[{ name: 'White', color: '#8b5cf6', values: running('w') }, { name: 'Black', color: '#34d399', values: running('b') }]} labels={labels} min={0} max={100} unit="%" /></Card>
      </div>
      <details className="card text-sm text-zinc-400">
        <summary className="cursor-pointer font-semibold text-zinc-200">How moves are classified</summary>
        <p className="mt-2">These labels come from this app and {analysis.engine} ({DEPTHS[analysis.depth].label.toLowerCase()}, depth {DEPTHS[analysis.depth].depth}). They are not Chess.com's official classifications, which its public API does not provide.</p>
        <ul className="mt-2 list-disc pl-5">
          <li>Loss = drop in winning chances compared with the engine's choice.</li>
          <li>Brilliant: loses at most 2 points, leaves 2+ points of material to be taken, keeps at least 50%, and no other top line was already above 90%.</li>
          <li>Great: the engine's move when the second best is 15+ points worse (not a recapture or forced move).</li>
          <li>Best: the engine's first choice. Excellent ≤2, Good ≤5, Inaccuracy ≤10, Mistake ≤20, Blunder above 20.</li>
          <li>Phases: endgame at 26 points of non-pawn material or less; otherwise opening up to move 10, then middlegame.</li>
        </ul>
      </details>
    </div>
  );
}
