import { useEffect, useMemo, useState } from 'react';
import { DEPTHS, CATEGORIES, formatScore, type DepthKey } from '../analysis/analyze';
import { explain, frSan } from '../analysis/explain';
import { keyMoments, type Moment } from '../analysis/moments';
import { fromSan, fromUci, lineToSan, makeMove, parseFen, toFen, toSan, toUci, type Move } from '../chess/chess';
import { BOARD_THEMES, Board, loadLook, type Arrow, type BoardTheme, type Look } from '../components/Board';
import { ChessCoach } from '../components/ChessCoach';
import { LineChart } from '../components/charts';
import { PIECE_SETS, type PieceSet } from '../components/pieces';
import { CAT, Card, CopyButton, Info, PHASE_FR, Select, Tabs } from '../components/ui';
import { PHASES, accuracy, fmt, isError, summarize, type Analyzed } from '../stats/stats';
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
const storedLevel = (): Level => { try { const v = localStorage.getItem('level'); return v === 'strategic' || v === 'expert' ? v : 'simple'; } catch { return 'simple'; } };

export function Review({ data, username, startPly, onBack, onReanalyze, onEvaluate, busy }: {
  data: Analyzed; username: string; startPly: number; onBack: () => void; onReanalyze: (d: DepthKey) => void; busy: boolean;
  onEvaluate: (fen: string) => Promise<{ score: string; best: string }>;
}) {
  const { game, analysis } = data, { moves } = analysis;
  const [ply, setPly] = useState(Math.min(startPly, moves.length));
  const [flipped, setFlipped] = useState(game.color === 'b');
  const [playing, setPlaying] = useState(false);
  const [line, setLine] = useState<{ base: string; sans: string[]; step: number; free?: boolean } | null>(null);
  const [showBest, setShowBest] = useState(true);
  const [depth, setDepth] = useState<DepthKey>(analysis.depth);
  const [level, setLevel] = useState<Level>(storedLevel);
  const [why, setWhy] = useState(false);
  const [tab, setTab] = useState<'analysis' | 'moves' | 'summary'>('analysis');
  const [look, setLook] = useState<Look>(loadLook);
  const [settings, setSettings] = useState(false);
  const [free, setFree] = useState<{ fen: string; text: string } | null>(null);
  const changeLook = (v: Look) => { setLook(v); try { localStorage.setItem('look', JSON.stringify(v)); } catch { /* ignore */ } };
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
  const mine = move?.color === game.color;
  const info = useMemo(() => (move ? explain(move, mine!) : null), [move, mine]);
  const variation = useMemo(() => (line ? walk(line.base, line.sans) : []), [line]);
  const step = line ? variation[line.step] : undefined;
  const fen = step?.fen ?? move?.fenAfter ?? moves[0].fenBefore;
  const score = move?.after ?? moves[0].before, win = move?.winAfter ?? moves[0].winBefore;
  const arrows: Arrow[] = !line && move && showBest && move.bestUci !== move.uci ? [{ uci: move.bestUci, color: '#22c55e' }] : [];
  const names = { w: game.color === 'w' ? username : game.opponent, b: game.color === 'b' ? username : game.opponent };
  const sides = (['w', 'b'] as const).map((c) => ({ c, ...summarize(moves.filter((m) => m.color === c)) }));
  const moments = useMemo(() => keyMoments(moves, game.color, game.result === 'win'), [moves, game]);
  const errors = moves.filter((m) => m.color === game.color && (isError(m) || m.category === 'inaccuracy'));
  const nextError = errors.find((m) => m.ply > ply) ?? errors[0];
  const labels = moves.map((m) => `${Math.ceil(m.ply / 2)}${m.color === 'w' ? '.' : '…'} ${frSan(m.san)}`);
  const explore = (m: Move) => {
    const base = line?.free ? line.base : fen, sans = line?.free ? line.sans.slice(0, line.step + 1) : [];
    const p = parseFen(fen);
    setPlaying(false); setLine({ base, sans: [...sans, toSan(p, m)], step: sans.length, free: true });
  };
  const show = (sans: string[]) => { if (move && sans.length) { setPlaying(false); setLine({ base: move.fenBefore, sans, step: 0 }); } };
  const evaluate = async () => {
    const at = fen;
    setFree({ fen: at, text: 'Stockfish réfléchit…' });
    try { const r = await onEvaluate(at); setFree({ fen: at, text: `Évaluation ${r.score}. Meilleur coup : ${frSan(lineToSan(at, [r.best], 1)[0] ?? '—')}.` }); }
    catch (e) { setFree({ fen: at, text: (e as Error).message }); }
  };
  const goReview = (n: number) => { go(n); setTab('analysis'); document.getElementById('board')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); };
  const only = (t: typeof tab) => (tab === t ? '' : 'max-lg:hidden');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn" onClick={onBack}>← Parties</button>
        <div className="mr-auto min-w-0 text-sm"><b>{names.w}</b> contre <b>{names.b}</b> <span className="text-zinc-500">· {date(game.endTime)} · {game.opening}</span></div>
        <Select label="Profondeur" value={depth} onChange={setDepth} options={Object.keys(DEPTHS).map((k): [DepthKey, string] => [k as DepthKey, DEPTH_FR[k as DepthKey]])} />
        <button className="btn" disabled={busy} onClick={() => onReanalyze(depth)}>Ré-analyser</button>
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,540px)_minmax(0,1fr)] xl:grid-cols-[minmax(0,560px)_230px_minmax(0,1fr)]">
        <div id="board" className="min-w-0 lg:row-span-2 xl:row-span-1">
          <div className="flex gap-1.5">
            <div className="relative w-5 overflow-hidden rounded-md bg-zinc-700" title={formatScore(score)} aria-label={`Évaluation ${formatScore(score)}`}>
              <div className={`absolute inset-x-0 bg-zinc-100 transition-all duration-300 ${flipped ? 'top-0' : 'bottom-0'}`} style={{ height: `${win}%` }} />
            </div>
            <div className="min-w-0 flex-1"><Board fen={fen} flipped={flipped} arrows={arrows} last={step ?? move} badge={!line && move ? CAT[move.category] : undefined} marks={!line && info && why ? info.marks : []} look={look} onMove={explore} /></div>
          </div>
          <div className="mt-2 grid grid-cols-6 gap-1">
            <button className="btn !px-0" aria-label="Début" onClick={() => go(0)}>⏮</button>
            <button className="btn !px-0" aria-label="Coup précédent" onClick={() => go(ply - 1)}>◀</button>
            <button className="btn !px-0" onClick={() => { if (!playing && ply >= moves.length) go(0); setPlaying(!playing); }}>{playing ? 'Pause' : 'Lire'}</button>
            <button className="btn !px-0" aria-label="Coup suivant" onClick={() => go(ply + 1)}>▶</button>
            <button className="btn !px-0" aria-label="Fin" onClick={() => go(moves.length)}>⏭</button>
            <button className="btn !px-0" aria-label="Retourner l’échiquier" onClick={() => setFlipped(!flipped)}>⇅</button>
          </div>
          {line?.free && (
            <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-electric/40 p-2 text-sm">
              <span>Mode exploration : {line.sans.slice(0, line.step + 1).map(frSan).join(' ')}</span>
              <button className="btn !py-1 !text-xs" disabled={busy} onClick={evaluate}>Évaluer</button>
              <button className="btn !py-1 !text-xs" onClick={() => setLine(null)}>Revenir à la partie</button>
              {free?.fen === fen && <span className="w-full text-zinc-300">{free.text}</span>}
            </div>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <CopyButton label="Copier FEN" text={fen} />
            <CopyButton label="Copier PGN" text={game.pgn} />
            <button className="btn !py-1 !text-xs" aria-expanded={settings} onClick={() => setSettings(!settings)}>Apparence</button>
            <label className="ml-auto text-xs text-zinc-400"><input type="checkbox" className="accent-violet" checked={showBest} onChange={(e) => setShowBest(e.target.checked)} /> flèche du meilleur coup</label>
          </div>
          {settings && (
            <div className="mt-2 flex flex-wrap gap-2">
              <Select label="Thème de l’échiquier" value={look.theme} onChange={(theme: BoardTheme) => changeLook({ ...look, theme })} options={Object.entries(BOARD_THEMES).map(([k, v]): [BoardTheme, string] => [k as BoardTheme, v[2]])} />
              <Select label="Style des pièces" value={look.pieces} onChange={(pieces: PieceSet) => changeLook({ ...look, pieces })} options={Object.entries(PIECE_SETS).map(([k, v]): [PieceSet, string] => [k as PieceSet, v.label])} />
              <code className="w-full break-all text-xs text-zinc-500">{fen}</code>
            </div>
          )}
          <div className="mt-3 lg:hidden"><Tabs label="Sections de la revue" value={tab} onChange={setTab} options={[['analysis', 'Analyse'], ['moves', 'Coups'], ['summary', 'Résumé']]} /></div>
        </div>

        <div className={`min-w-0 xl:order-none lg:order-last ${only('moves')}`}>
          <div className="card !p-3">
            <h2 className="mb-2 font-semibold">Coups</h2>
            <button className="btn btn-primary mb-2 w-full" disabled={!errors.length} onClick={() => nextError && goReview(nextError.ply)}>{errors.length ? `Revoir mes erreurs (${errors.length})` : 'Aucune erreur à revoir'}</button>
            <ol className="grid max-h-[26rem] grid-cols-[2rem_1fr_1fr] gap-x-1 overflow-y-auto text-sm">
              {moves.map((m, i) => [
                (m.color === 'w' || i === 0) && <li key={`n${i}`} className="py-1 text-zinc-500">{Math.ceil(m.ply / 2)}.</li>,
                i === 0 && m.color === 'b' && <li key="gap" />,
                <li key={i}><button title={CAT[m.category].label} onClick={() => go(m.ply)} className={`flex w-full cursor-pointer justify-between rounded px-1.5 py-1 text-left ${ply === m.ply ? 'bg-violet/35' : 'hover:bg-raised'}`}><span style={{ color: isError(m) || m.category === 'inaccuracy' || m.category === 'brilliant' || m.category === 'great' ? CAT[m.category].color : undefined }}>{frSan(m.san)}</span><b style={{ color: CAT[m.category].color }}>{CAT[m.category].icon}</b></button></li>,
              ])}
            </ol>
          </div>
        </div>

        <div className={`min-w-0 space-y-3 ${only('analysis')}`}>
          {!move || !info ? (
            <ChessCoach mood="neutral" title="Prêt ?" text="Avance dans la partie avec ▶, ton clavier ou la liste des coups. Tu peux aussi toucher une pièce pour essayer tes propres idées." />
          ) : (
            <>
              <ChessCoach mood={info.mood} title={`${CAT[move.category].icon} ${frSan(move.san)} · ${CAT[move.category].label}`} color={CAT[move.category].color}
                text={`${info.headline} ${info.simple}`} open={why} onWhy={() => setWhy(!why)} onShow={move.pv.length ? () => { show(move.pv); document.getElementById('board')?.scrollIntoView({ block: 'nearest' }); } : undefined}>
                <div className="mt-3 space-y-2 border-t border-edge pt-2 text-sm">
                  <Select label="Niveau d’explication" value={level} onChange={(v: Level) => { setLevel(v); try { localStorage.setItem('level', v); } catch { /* ignore */ } }} options={[['simple', 'Niveau 1 · Simple'], ['strategic', 'Niveau 2 · Stratégique'], ['expert', 'Niveau 3 · Expert']]} />
                  {level !== 'simple' && info.strategic.map((t) => <p key={t} className="text-zinc-300">{t}</p>)}
                  {level === 'expert' && info.expert.map((t) => <p key={t} className="text-zinc-400">{t}</p>)}
                  {level === 'expert' && <p className="text-xs text-zinc-500">{analysis.engine}, profondeur {DEPTHS[analysis.depth].depth}.</p>}
                  <p><b className="text-electric">La prochaine fois :</b> {info.advice}</p>
                </div>
              </ChessCoach>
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
              {line && !line.free && <button className="btn w-full" onClick={() => setLine(null)}>Revenir à la partie</button>}
            </>
          )}
        </div>
      </div>

      <div className={`space-y-4 ${only('summary')}`}>
        <Card title="Courbe de la partie" info="Chances de gain des Blancs après chaque coup. Touche la courbe pour aller à un coup.">
          <LineChart series={[{ name: 'Blancs', color: '#8b5cf6', values: moves.map((m) => m.winAfter) }]} labels={labels} min={0} max={100} marker={ply ? ply - 1 : undefined} onSelect={(i) => goReview(i + 1)} unit=" %" />
          <div className="relative mt-1 ml-[6.3%] h-3 mr-[1%]">
            {moments.map((m) => <button key={m.kind + m.ply} aria-label={m.label} title={m.label} onClick={() => goReview(m.ply)} className="absolute top-0 size-3 -translate-x-1/2 cursor-pointer rounded-full border border-ink" style={{ left: `${moves.length > 1 ? (100 * (m.ply - 1)) / (moves.length - 1) : 0}%`, background: MOMENT_COLOR[m.kind] }} />)}
          </div>
        </Card>
        <Card title="Moments décisifs">
          {!moments.length ? <p className="text-sm text-zinc-500">Partie linéaire : aucun moment ne ressort.</p> : (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{moments.map((m) => <button key={m.kind + m.ply} className="btn flex items-center gap-2 text-left" onClick={() => goReview(m.ply)}><i className="size-2.5 shrink-0 rounded-full" style={{ background: MOMENT_COLOR[m.kind] }} /><span className="min-w-0 flex-1">{m.label}</span><span className="text-zinc-400">{labels[m.ply - 1]}</span></button>)}</div>
          )}
        </Card>
        <Card title="Résumé de la partie" note={game.officialAccuracy !== undefined ? `Précision officielle Chess.com pour toi : ${game.officialAccuracy} % (méthode différente).` : 'Chess.com n’a pas publié de précision pour cette partie.'}>
          <table className="w-full text-sm tabular-nums">
            <thead><tr className="text-zinc-500"><th /><th className="max-w-24 truncate text-right">{names.w}</th><th className="max-w-24 truncate text-right">{names.b}</th></tr></thead>
            <tbody>
              <tr><td>Précision<Info text="Note de 0 à 100 basée sur les chances de gain perdues à chaque coup." /></td>{sides.map((s) => <td key={s.c} className="text-right text-xl font-bold">{fmt(s.accuracy, ' %')}</td>)}</tr>
              {CATEGORIES.map((c) => <tr key={c}><td style={{ color: CAT[c].color }}>{CAT[c].icon} {CAT[c].label}</td>{sides.map((s) => <td key={s.c} className="text-right">{s.counts[c]}</td>)}</tr>)}
              {PHASES.map((p) => <tr key={p} className="border-t border-edge"><td className="text-zinc-400">{PHASE_FR[p]}</td>{sides.map((s) => <td key={s.c} className="text-right">{fmt(accuracy(moves.filter((m) => m.color === s.c && m.phase === p)), ' %')}</td>)}</tr>)}
            </tbody>
          </table>
        </Card>
        <details className="card text-sm text-zinc-400">
          <summary className="cursor-pointer font-semibold text-zinc-200">Comment les coups sont classés</summary>
          <p className="mt-2">Ces étiquettes viennent de ChessScope et de {analysis.engine} (profondeur {DEPTHS[analysis.depth].depth}). Ce ne sont pas les classements officiels de Chess.com, absents de son API publique. Les commentaires sont générés par des règles, sans IA.</p>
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
