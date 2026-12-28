/**
 * "Mon profil de joueur": who you are on the board, from your analysed games only. Archetypes are at the centre;
 * every number says how many games it rests on and opens those games.
 */
import { memo, useMemo, useState } from 'react';
import { openingFamily, type Game, type Profile as ChessProfile, type Stats } from '../api/chesscom';
import { ARCHETYPE_ART, Mascot } from '../components/Mascot';
import { Avatar } from '../components/Players';
import { CADENCE_FR, CAT as CATS, Glyph, PHASE_FR, RESULT_COLOR } from '../components/ui';
import { explore } from '../explore';
import { archetypes, type Archetype } from '../stats/archetypes';
import { comparableGroup } from '../stats/comparable';
import { MIN_HALF, evolution } from '../stats/evolution';
import { findings, performance, ratedCadences, ratingHistory, type Perf } from '../stats/progress';
import { PHASES, accuracy, fmt, openings, playerMoves, type Analyzed } from '../stats/stats';
import { Others, Reference } from './ProgressDashboard';
import { Donut } from '../components/charts';
import { Block, Gauge, QualityBar, ResultBar, Tile, TrendLine, grade, rolling } from '../components/visual';
import { CAT } from '../components/ui';
import type { Category } from '../analysis/analyze';

const CONF: Record<string, string> = { élevée: 'Confiance élevée', modérée: 'Confiance modérée', faible: 'Confiance faible' };
const sign = (v: number, unit = '') => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v).toFixed(1).replace('.', ',')}${unit}`;
const n1 = (v: number | null, unit = '') => (v === null ? '—' : `${v.toFixed(1).replace('.', ',')}${unit}`);

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const lo = Math.min(...values), hi = Math.max(...values), w = 220, h = 48;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * w},${h - 4 - ((v - lo) / Math.max(1, hi - lo)) * (h - 8)}`).join(' ');
  return <svg viewBox={`0 0 ${w} ${h}`} className="h-12 w-full max-w-[240px]" aria-hidden><polyline points={pts} fill="none" stroke="#8e63ff" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" /><circle cx={w} cy={pts.split(' ').at(-1)!.split(',')[1]} r={3.5} fill="#ffc53d" /></svg>;
}

function ArchetypeCard({ a, change }: { a: Archetype; change: 'new' | 'kept' | null }) {
  return (
    <article className="relative overflow-hidden rounded-[1.4rem] bg-gradient-to-b from-raised to-panel p-4 ring-1 ring-violet/30 sm:p-5" data-archetype={a.key}>
      <div className="flex gap-4">
        <img src={`brand/${ARCHETYPE_ART[a.key] ?? 'neutral'}.webp`} alt="" className="size-24 shrink-0 object-contain sm:size-32" />
        <div className="min-w-0">
          <h3 className="t-display text-[1.7rem] leading-[1.05] sm:text-[2rem]">{a.title}</h3>
          <p className="mt-1 flex flex-wrap gap-1.5 text-xs">
            {a.confidence && <span className="rounded-full bg-gold/15 px-2 py-0.5 font-semibold text-gold">{CONF[a.confidence]}</span>}
            <span className="rounded-full bg-white/[.07] px-2 py-0.5 text-zinc-300">{a.games} parties</span>
            {change && <span className="rounded-full bg-violet/25 px-2 py-0.5 text-violet-100">{change === 'new' ? 'Nouveau' : 'Depuis le début'}</span>}
          </p>
          <p className="mt-1 text-sm text-zinc-300">{a.idea}</p>
        </div>
      </div>
      <ul className="mt-4 divide-y divide-white/[.06] text-sm">
        {a.indicators.map((i) => <li key={i.label} className="flex items-baseline justify-between gap-3 py-1.5" title={`Seuil : ${i.op} ${i.threshold}${i.unit}`}><span className="text-zinc-300">{i.label}</span><b className="t-num text-base">{n1(i.value, i.unit)}</b></li>)}
      </ul>
      {(a.spots.length > 0 || a.ids.length > 0) && <button className="btn mt-3 !min-h-9 text-sm" onClick={() => explore(a.spots.length ? { title: a.title, spots: a.spots } : { title: a.title, ids: a.ids })}>Voir {a.spots.length ? `les ${a.spots.length} positions` : `les ${a.ids.length} parties`} qui le montrent</button>}
    </article>
  );
}

const wdl = (gs: Game[]) => ({ win: gs.filter((g) => g.result === 'win').length, draw: gs.filter((g) => g.result === 'draw').length, loss: gs.filter((g) => g.result === 'loss').length });

/** One line per colour or cadence: games, results bar, accuracy as a coloured grade. */
function PerfRows({ rows }: { rows: [string, Perf, () => void, Game[]][] }) {
  return (
    <ul className="space-y-3">{rows.map(([label, p, open, gs]) => {
      const g = grade(p.analyzed ? p.accuracy : null);
      return (
        <li key={label}>
          <button className="w-full text-left" onClick={open}>
            <div className="mb-1.5 flex items-baseline justify-between gap-2 text-sm">
              <span><b>{label}</b> <span className="text-zinc-500">{p.games} parties</span></span>
              {p.analyzed ? <span className="text-xs font-semibold" style={{ color: g.color }}><b className="t-num text-sm">{fmt(p.accuracy, ' %', 0)}</b> {g.label}</span> : <span className="text-xs text-zinc-500">non analysé</span>}
            </div>
            <ResultBar {...wdl(gs)} />
          </button>
        </li>
      );
    })}</ul>
  );
}

export const PlayerProfile = memo(function PlayerProfile({ username, profile, stats, games, analyzed }: {
  username: string; profile: ChessProfile; stats: Stats; games: Game[]; analyzed: Analyzed[];
}) {
  const u = encodeURIComponent(username);
  const all = useMemo(() => performance(games, analyzed), [games, analyzed]);
  const arch = useMemo(() => archetypes(analyzed), [analyzed]);
  const evo = useMemo(() => evolution(analyzed), [analyzed]);
  const found = useMemo(() => findings(games, analyzed), [games, analyzed]);
  const cads = useMemo(() => ratedCadences(games).map((c) => c.cadence), [games]);
  const [cadence, setCadence] = useState(cads[0] ?? 'blitz');
  const [side, setSide] = useState<'all' | 'w' | 'b'>('all');
  const history = useMemo(() => ratingHistory(games, cadence), [games, cadence]);
  const yes = arch.filter((a) => a.status === 'oui').sort((a, b) => (b.confidence === 'élevée' ? 1 : 0) - (a.confidence === 'élevée' ? 1 : 0));
  const insufficient = arch.every((a) => a.status === 'insuffisant');
  const ids = (l: Game[] | Analyzed[]) => (l as (Game | Analyzed)[]).map((x) => ('game' in x ? x.game.id : x.id));
  const show = (title: string, l: Game[] | Analyzed[]) => () => explore({ title, ids: ids(l) });
  const by = (pred: (g: Game) => boolean): [Game[], Analyzed[]] => [games.filter(pred), analyzed.filter((a) => pred(a.game))];
  const colorRows: [string, Perf, () => void, Game[]][] = (['w', 'b'] as const).map((c) => { const [g, a] = by((x) => x.color === c); return [c === 'w' ? '♔ Blancs' : '♚ Noirs', performance(g, a), show(`Parties avec les ${c === 'w' ? 'Blancs' : 'Noirs'}`, g), g]; });
  const cadRows: [string, Perf, () => void, Game[]][] = [...new Set(games.map((g) => g.timeClass))].map((c) => { const [g, a] = by((x) => x.timeClass === c); return [CADENCE_FR[c] ?? c, performance(g, a), show(`Parties en ${CADENCE_FR[c] ?? c}`, g), g] as [string, Perf, () => void, Game[]]; }).sort((a, b) => b[1].games - a[1].games);
  const myMoves = useMemo(() => analyzed.flatMap((a) => playerMoves(a).map((m) => ({ m, a }))), [analyzed]);
  const trend = useMemo(() => rolling([...analyzed].sort((x, y) => x.game.endTime - y.game.endTime).map((a) => accuracy(playerMoves(a))).filter((x): x is number => x !== null)), [analyzed]);
  const results = wdl(games);
  const pick = (c: Category) => explore({ title: `Mes coups : ${CAT[c].label}`, spots: myMoves.filter((x) => x.m.category === c).slice(-60).map((x) => ({ gameId: x.a.game.id, ply: x.m.ply, label: `${CAT[c].label} · vs ${x.a.game.opponent}` })) });
  const phases = PHASES.map((p) => { const ms = analyzed.flatMap(playerMoves).filter((m) => m.phase === p); return { p, acc: accuracy(ms), n: ms.length, err: ms.filter((m) => m.category === 'blunder' || m.category === 'mistake').length }; });
  const ops = useMemo(() => openings(games, analyzed).sort((a, b) => b.total - a.total).slice(0, 6), [games, analyzed]);
  const ratingNow = stats[`chess_${cadence}`]?.last?.rating ?? history.last;
  const archTitle = (k: string) => arch.find((a) => a.key === k)?.title ?? k;

  return (
    <div className="space-y-8">
      {/* identity */}
      <header className="relative overflow-hidden rounded-[1.6rem] bg-gradient-to-br from-raised via-panel to-panel p-5 ring-1 ring-white/[.07] sm:p-7">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end">
          <div className="flex min-w-0 flex-1 items-center gap-4">
            <Avatar src={profile.avatar} name={username} size={76} />
            <div className="min-w-0">
              <h1 className="t-display truncate text-[clamp(2.2rem,7vw,3.6rem)] leading-none">{profile.title ? <span className="mr-2 text-gold">{profile.title}</span> : null}{username}</h1>
              <p className="mt-1.5 text-sm text-zinc-400">Mon profil de joueur, d’après mes parties. <a className="text-zinc-300 underline decoration-zinc-600 underline-offset-4 hover:text-white" href={profile.url} target="_blank" rel="noreferrer">Profil Chess.com</a></p>
            </div>
          </div>
          {cads.length > 0 && (
            <div className="w-full sm:w-auto sm:min-w-[240px]">
              <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Cadence du classement">
                {cads.map((c) => <button key={c} role="tab" aria-selected={c === cadence} className="chip !px-2.5 !py-0.5 !text-xs" onClick={() => setCadence(c)}>{CADENCE_FR[c] ?? c}</button>)}
              </div>
              <p className="mt-2 flex items-baseline gap-2"><b className="t-num text-[2.6rem] leading-none">{ratingNow ?? '—'}</b> <span className="t-num text-lg" style={{ color: history.change && history.change > 0 ? RESULT_COLOR.win : history.change && history.change < 0 ? RESULT_COLOR.loss : undefined }}>{history.change !== null ? sign(history.change) : ''}</span></p>
              <Sparkline values={history.points.map((p) => p.rating)} />
            </div>
          )}
        </div>
        <div className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          <Tile value={String(games.length)} label="Parties" color="#f4f1fb" onClick={show('Toutes mes parties', games)} />
          <Tile value={String(analyzed.length)} label="Analysées" sub={games.length ? `${Math.round((100 * analyzed.length) / games.length)} % des parties` : ''} color="#6fb2ff" onClick={() => (location.hash = `#/${u}/analyze`)} />
          <Tile value={fmt(all.winRate, ' %', 0)} label="Victoires" color={RESULT_COLOR.win} onClick={show('Victoires', games.filter((g) => g.result === 'win'))} />
          <Tile value={fmt(all.accuracy, ' %', 0)} label="Précision" sub={grade(all.accuracy).label} color={grade(all.accuracy).color} />
          <Tile value={fmt(all.blunders, '', 1)} label="Gaffes par partie" color={CATS.blunder.color} onClick={() => pick('blunder')} />
          <Tile value={fmt(all.errors, '', 1)} label="Erreurs par partie" color={CATS.mistake.color} onClick={() => pick('mistake')} />
        </div>
      </header>

      {/* at a glance */}
      <Block title="En un coup d’œil" help="Touchez une couleur pour voir les parties ou les coups concernés." id="glance">
        {!analyzed.length && !games.length ? <p className="text-sm text-zinc-400">Aucune partie pour l’instant.</p> : (
          <div className="grid items-center gap-6 md:grid-cols-[auto_auto_1fr]">
            <Gauge value={all.accuracy} label={`Précision moyenne sur ${analyzed.length} parties`} />
            <Donut center={`${results.win + results.draw + results.loss}`} parts={[
              { label: 'Victoires', value: results.win, color: RESULT_COLOR.win, onClick: show('Victoires', games.filter((g) => g.result === 'win')) },
              { label: 'Nulles', value: results.draw, color: RESULT_COLOR.draw, onClick: show('Nulles', games.filter((g) => g.result === 'draw')) },
              { label: 'Défaites', value: results.loss, color: RESULT_COLOR.loss, onClick: show('Défaites', games.filter((g) => g.result === 'loss')) },
            ]} />
            <div className="min-w-0">
              <h3 className="mb-2 text-base">Qualité de mes coups</h3>
              {myMoves.length ? <QualityBar moves={myMoves.map((x) => x.m)} onPick={pick} /> : <p className="text-xs text-zinc-500"><a className="text-gold underline" href={`#/${u}/analyze`}>Analysez vos parties</a> pour voir la qualité de vos coups.</p>}
            </div>
          </div>
        )}
      </Block>

      {/* progress */}
      <Block title="Ma progression" help="Précision moyenne sur les 10 dernières parties, partie après partie." id="evo">
        <TrendLine values={trend} label="Précision" />
        {!evo ? <p className="mt-2 text-xs text-zinc-500" data-testid="evolution-insufficient">Comparaison débuts / récent : il faut {2 * MIN_HALF} parties analysées de la même façon ({comparableGroup(analyzed).kept.length} pour l’instant).</p> : (
          <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {([['Précision', evo.early.accuracy, evo.late.accuracy, ' %', true], ['Gaffes', evo.early.blunders, evo.late.blunders, '', false], ['Erreurs', evo.early.errors, evo.late.errors, '', false], ['Victoires', evo.early.winRate, evo.late.winRate, ' %', true]] as const).map(([l, a, b, unit, higher]) => {
              const d = a !== null && b !== null ? b - a : null, good = d !== null && Math.abs(d) >= (unit === ' %' ? 1 : 0.1) ? (d > 0) === higher : null;
              return <li key={l} className="rounded-[.9rem] bg-ink/55 px-3 py-2.5 ring-1 ring-white/[.06]"><span className="block text-[13px] text-zinc-400">{l}</span><b className="t-num block text-[1.45rem] leading-tight" style={{ color: good === null ? undefined : good ? RESULT_COLOR.win : RESULT_COLOR.loss }}>{d === null ? '—' : good === null ? 'stable' : `${good ? '▲' : '▼'} ${sign(d, unit)}`}</b><span className="text-xs tabular-nums text-zinc-500">{n1(a, unit)} au début, {n1(b, unit)} récemment</span></li>;
            })}
          </ul>
        )}
        {evo && (evo.appeared.length > 0 || evo.faded.length > 0) && <p className="mt-3 text-sm text-zinc-300">{evo.appeared.length ? `Nouveau : ${evo.appeared.map(archTitle).join(', ')}. ` : ''}{evo.faded.length ? `Moins visible : ${evo.faded.map(archTitle).join(', ')}.` : ''}</p>}
      </Block>

      {/* archetypes */}
      <section aria-labelledby="style" className="border-t border-edge pt-5">
        <h2 id="style" className="text-[1.6rem] leading-tight">Mon style</h2>
        <p className="mb-4 mt-1 text-sm text-zinc-400">Ce que vos parties analysées disent de votre façon de jouer.</p>
        {insufficient ? (
          <div className="flex items-center gap-4 rounded-2xl border border-edge p-4" data-testid="archetypes-insufficient">
            <Mascot mood="waiting" size={96} />
            <p className="text-sm text-zinc-300"><b className="block text-base text-white">Pas encore assez de parties analysées.</b>{arch[0]?.why} <a className="text-gold underline" href={`#/${u}/analyze`}>Analyser mes parties</a></p>
          </div>
        ) : yes.length ? (
          <div className="grid gap-4 lg:grid-cols-2">{yes.map((a) => <ArchetypeCard key={a.key} a={a} change={evo ? (evo.appeared.includes(a.key) ? 'new' : evo.kept.includes(a.key) ? 'kept' : null) : null} />)}</div>
        ) : <p className="rounded-2xl border border-edge p-4 text-sm text-zinc-300" data-testid="archetypes-none">Aucun style ne ressort nettement de vos {analyzed.length} parties : un jeu équilibré.</p>}
        <details className="mt-2 text-sm text-zinc-400">
          <summary className="cursor-pointer">Les autres styles</summary>
          <ul className="mt-2 space-y-2">{arch.filter((a) => a.status !== 'oui').map((a) => <li key={a.key}><b className="block text-zinc-200">{a.title}</b>{a.why}</li>)}</ul>
        </details>
      </section>

      {/* strengths and weaknesses */}
      <Block title="Forces et faiblesses" help="Touchez une carte pour voir les positions qui le montrent." id="sw">
        {!found ? <p className="text-sm text-zinc-400">Il faut au moins 5 parties analysées.</p> : !found.length ? <p className="text-sm text-zinc-400">Rien de net pour l’instant.</p> : (
          <div className="grid gap-3 sm:grid-cols-2">
            {found.map((f) => (
              <button key={f.key + f.kind} className="flex gap-3 rounded-[1rem] bg-ink/55 p-3.5 text-left ring-1 ring-white/[.06] transition hover:ring-white/[.16]" onClick={() => (f.spots || f.ids) && explore(f.spots ? { title: f.title, spots: f.spots } : { title: f.title, ids: f.ids! })}>
                <Glyph c={f.kind === 'strength' ? CATS.great : CATS.mistake} />
                <span className="min-w-0"><span className="text-[13px] font-semibold" style={{ color: f.kind === 'strength' ? CATS.great.color : CATS.mistake.color }}>{f.kind === 'strength' ? 'Force' : 'À travailler'}</span>
                  <b className="block leading-snug">{f.title}</b><span className="mt-0.5 block text-sm text-zinc-400">{f.evidence}</span></span>
              </button>
            ))}
          </div>
        )}
      </Block>

      {/* where */}
      <div className="grid gap-x-10 gap-y-6 lg:grid-cols-2">
        <Block title="Par couleur et cadence" id="perf">
          <PerfRows rows={[...colorRows, ...cadRows]} />
        </Block>
        <Block title="Par phase de jeu" help="Ouverture, milieu de jeu, finale : où vous jouez le mieux." id="phases">
          <div className="grid grid-cols-3 gap-1">{phases.map((x) => <Gauge key={x.p} size="sm" value={x.acc} label={PHASE_FR[x.p] ?? x.p} />)}</div>
          <ul className="mt-3 grid grid-cols-3 gap-1 text-center text-xs text-zinc-400">{phases.map((x) => <li key={x.p}><b className="t-num text-sm text-zinc-200">{x.err}</b> erreur{x.err > 1 ? 's' : ''}</li>)}</ul>
        </Block>
      </div>

      <Block title="Mes ouvertures" help="Les plus jouées, avec vos résultats." id="openings">
        <ul className="grid gap-3 sm:grid-cols-2">{ops.map((o) => {
          const gs = games.filter((g) => openingFamily(g.opening) === o.name);
          return (
            <li key={o.name}><button className="w-full text-left" onClick={show(o.name, gs)}>
              <div className="mb-1.5 flex items-baseline justify-between gap-2 text-sm"><b className="truncate">{o.name}</b><span className="shrink-0 text-xs text-zinc-400"><b className="t-num text-sm text-zinc-200">{fmt(o.score, ' %', 0)}</b> sur {o.total} parties</span></div>
              <ResultBar {...wdl(gs)} compact />
            </button></li>
          );
        })}</ul>
      </Block>

      {/* comparisons */}
      <section aria-labelledby="cmp" className="space-y-4 border-t border-edge pt-5">
        <div><h2 id="cmp" className="text-[1.6rem] leading-tight">Me comparer</h2>
        <p className="mt-1 text-sm text-zinc-400">Vos adversaires de même niveau, et des références Chess.com par niveau quand elles sont publiées.</p></div>
        <Others analyzed={analyzed} rating={ratingNow ?? null} cadence={cadence} />
        <div className="flex flex-wrap gap-1 text-xs" role="tablist" aria-label="Couleur comparée">
          {([['all', 'Toutes couleurs'], ['w', 'Blancs'], ['b', 'Noirs']] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={k === side} className="chip" onClick={() => setSide(k)}>{l}</button>)}
        </div>
        <Reference analyzed={analyzed} rating={ratingNow ?? null} cadence={cadence} color={side} />
      </section>

      <nav className="grid grid-cols-1 gap-2 border-t border-edge pt-5 text-sm sm:grid-cols-3" aria-label="Aller plus loin">
        <a className="btn btn-primary" href={`#/${u}/training`}>Rejouer mes erreurs</a>
        <a className="btn" href={`#/${u}/compare`}>Comparer avec un autre joueur</a>
        <a className="btn" href={`#/${u}/stats`}>Toutes les statistiques</a>
      </nav>
    </div>
  );
});
