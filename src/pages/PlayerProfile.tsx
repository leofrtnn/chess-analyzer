/**
 * "Mon profil de joueur": who you are on the board, from your analysed games only. Archetypes are at the centre;
 * every number says how many games it rests on and opens those games.
 */
import { memo, useMemo, useState } from 'react';
import { openingFamily, type Game, type Profile as ChessProfile, type Stats } from '../api/chesscom';
import { ARCHETYPE_ART, Mascot } from '../components/Mascot';
import { Avatar } from '../components/Players';
import { CADENCE_FR, PHASE_FR } from '../components/ui';
import { explore } from '../explore';
import { archetypes, type Archetype } from '../stats/archetypes';
import { comparableGroup } from '../stats/comparable';
import { MIN_HALF, evolution } from '../stats/evolution';
import { findings, performance, ratedCadences, ratingHistory, type Perf } from '../stats/progress';
import { PHASES, accuracy, fmt, openings, playerMoves, type Analyzed } from '../stats/stats';
import { Others, Reference } from './ProgressDashboard';

const CONF: Record<string, string> = { élevée: 'Confiance élevée', modérée: 'Confiance modérée', faible: 'Confiance faible' };
const sign = (v: number, unit = '') => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v).toFixed(1).replace('.', ',')}${unit}`;
const n1 = (v: number | null, unit = '') => (v === null ? '—' : `${v.toFixed(1).replace('.', ',')}${unit}`);

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const lo = Math.min(...values), hi = Math.max(...values), w = 220, h = 48;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * w},${h - 4 - ((v - lo) / Math.max(1, hi - lo)) * (h - 8)}`).join(' ');
  return <svg viewBox={`0 0 ${w} ${h}`} className="h-12 w-full max-w-[220px]" aria-hidden><polyline points={pts} fill="none" stroke="#c4b5fd" strokeWidth={2.5} strokeLinejoin="round" /></svg>;
}

function Big({ label, value, note, onClick, tone = 'text-white' }: { label: string; value: string; note: string; onClick?: () => void; tone?: string }) {
  const body = <><span className={`block font-display text-3xl tabular-nums sm:text-4xl ${tone}`}>{value}</span><span className="block text-xs font-semibold uppercase tracking-wide text-zinc-300">{label}</span><span className="block text-[11px] text-zinc-500">{note}</span></>;
  return onClick ? <button className="min-w-0 text-left hover:opacity-80" data-stat={label} onClick={onClick}>{body}</button> : <div className="min-w-0" data-stat={label}>{body}</div>;
}

function ArchetypeCard({ a, change }: { a: Archetype; change: 'new' | 'kept' | null }) {
  return (
    <article className="relative overflow-hidden rounded-2xl border border-violet/40 bg-gradient-to-br from-violet/25 via-ink to-ink p-4" data-archetype={a.key}>
      <div className="flex gap-4">
        <img src={`brand/${ARCHETYPE_ART[a.key] ?? 'neutral'}.webp`} alt="" className="size-24 shrink-0 object-contain sm:size-32" />
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-gold">{a.confidence ? CONF[a.confidence] : ''} · {a.games} parties{change === 'new' ? ' · nouveau' : change === 'kept' ? ' · depuis le début' : ''}</p>
          <h3 className="font-display text-2xl leading-tight sm:text-3xl">{a.title}</h3>
          <p className="mt-1 text-sm text-zinc-300">{a.idea}</p>
        </div>
      </div>
      <ul className="mt-3 space-y-1 text-sm">
        {a.indicators.map((i) => <li key={i.label} className="flex justify-between gap-3"><span className="text-zinc-400">{i.label}</span><b className="tabular-nums">{n1(i.value, i.unit)} <span className="font-normal text-zinc-500">(seuil {i.op} {i.threshold}{i.unit})</span></b></li>)}
      </ul>
      {(a.spots.length > 0 || a.ids.length > 0) && <button className="mt-3 text-sm font-semibold text-gold underline-offset-4 hover:underline" onClick={() => explore(a.spots.length ? { title: a.title, spots: a.spots } : { title: a.title, ids: a.ids })}>Voir {a.spots.length ? `les ${a.spots.length} positions` : `les ${a.ids.length} parties`} qui le montrent →</button>}
    </article>
  );
}

function PerfTable({ rows }: { rows: [string, Perf, () => void][] }) {
  return (
    <table className="w-full text-sm">
      <thead><tr className="text-left text-xs text-zinc-500"><th className="py-1 font-normal" /><th className="font-normal">Parties</th><th className="font-normal">Victoires</th><th className="font-normal">Précision</th><th className="font-normal">Gaffes / partie</th></tr></thead>
      <tbody>{rows.map(([label, p, open]) => (
        <tr key={label} className="border-t border-edge/60">
          <td className="py-1.5"><button className="font-semibold hover:underline" onClick={open}>{label}</button></td>
          <td className="tabular-nums">{p.games}{p.analyzed < p.games ? <span className="text-zinc-500"> ({p.analyzed} an.)</span> : null}</td>
          <td className="tabular-nums">{fmt(p.winRate, ' %', 0)}</td><td className="tabular-nums">{p.analyzed ? fmt(p.accuracy, ' %') : '—'}</td><td className="tabular-nums">{p.analyzed ? fmt(p.blunders, '', 2) : '—'}</td>
        </tr>
      ))}</tbody>
    </table>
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
  const colorRows: [string, Perf, () => void][] = (['w', 'b'] as const).map((c) => { const [g, a] = by((x) => x.color === c); return [c === 'w' ? 'Blancs' : 'Noirs', performance(g, a), show(`Parties avec les ${c === 'w' ? 'Blancs' : 'Noirs'}`, g)]; });
  const cadRows: [string, Perf, () => void][] = [...new Set(games.map((g) => g.timeClass))].map((c) => { const [g, a] = by((x) => x.timeClass === c); return [CADENCE_FR[c] ?? c, performance(g, a), show(`Parties en ${CADENCE_FR[c] ?? c}`, g)] as [string, Perf, () => void]; }).sort((a, b) => b[1].games - a[1].games);
  const phases = PHASES.map((p) => { const ms = analyzed.flatMap(playerMoves).filter((m) => m.phase === p); return { p, acc: accuracy(ms), n: ms.length, err: ms.filter((m) => m.category === 'blunder' || m.category === 'mistake').length }; });
  const ops = useMemo(() => openings(games, analyzed).sort((a, b) => b.total - a.total).slice(0, 5), [games, analyzed]);
  const ratingNow = stats[`chess_${cadence}`]?.last?.rating ?? history.last;
  const archTitle = (k: string) => arch.find((a) => a.key === k)?.title ?? k;

  return (
    <div className="space-y-8">
      {/* identity */}
      <header className="relative overflow-hidden rounded-3xl border border-edge bg-gradient-to-br from-violet/30 via-ink to-ink p-5 sm:p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-4">
            <Avatar src={profile.avatar} name={username} size={72} />
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wider text-gold">Mon profil de joueur</p>
              <h1 className="truncate font-display text-4xl sm:text-5xl">{profile.title ? <span className="mr-2 text-gold">{profile.title}</span> : null}{username}</h1>
              <a className="text-xs text-zinc-400 hover:underline" href={profile.url} target="_blank" rel="noreferrer">Profil Chess.com ↗</a>
            </div>
          </div>
          {cads.length > 0 && (
            <div className="w-full sm:w-auto sm:min-w-[220px]">
              <div className="flex flex-wrap gap-1" role="tablist" aria-label="Cadence du classement">
                {cads.map((c) => <button key={c} role="tab" aria-selected={c === cadence} className={`rounded-full px-2.5 py-0.5 text-xs ${c === cadence ? 'bg-violet text-white' : 'text-zinc-400'}`} onClick={() => setCadence(c)}>{CADENCE_FR[c] ?? c}</button>)}
              </div>
              <p className="mt-1 font-display text-3xl tabular-nums">{ratingNow ?? '—'} <span className={`text-base ${history.change && history.change > 0 ? 'text-emerald-300' : history.change && history.change < 0 ? 'text-rose-300' : 'text-zinc-400'}`}>{history.change !== null ? sign(history.change) : ''}</span></p>
              <Sparkline values={history.points.map((p) => p.rating)} />
              <p className="text-[11px] text-zinc-500">{history.points.length} parties classées sur cet appareil</p>
            </div>
          )}
        </div>
        <div className="mt-6 grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3 lg:grid-cols-6">
          <Big label="Parties" value={String(games.length)} note="sur cet appareil" onClick={show('Toutes mes parties', games)} />
          <Big label="Analysées" value={String(analyzed.length)} note={games.length ? `${Math.round((100 * analyzed.length) / games.length)} % de l’historique` : ''} onClick={() => (location.hash = `#/${u}/analyze`)} tone="text-emerald-300" />
          <Big label="Victoires" value={fmt(all.winRate, ' %', 0)} note={`sur ${all.games} parties`} onClick={show('Victoires', games.filter((g) => g.result === 'win'))} />
          <Big label="Précision" value={fmt(all.accuracy, ' %')} note={`moyenne sur ${analyzed.length} parties`} tone="text-violet-300" />
          <Big label="Gaffes / partie" value={fmt(all.blunders, '', 2)} note={`sur ${analyzed.length} parties`} tone="text-rose-300" onClick={() => explore({ title: 'Mes gaffes', spots: analyzed.flatMap((a) => playerMoves(a).filter((m) => m.category === 'blunder').map((m) => ({ gameId: a.game.id, ply: m.ply, label: `Gaffe · vs ${a.game.opponent}` }))).slice(-60) })} />
          <Big label="Erreurs / partie" value={fmt(all.errors, '', 2)} note="erreurs et gaffes" tone="text-orange-300" />
        </div>
      </header>

      {/* archetypes */}
      <section aria-labelledby="style">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <h2 id="style" className="font-display text-3xl">Mon style</h2>
          <p className="text-xs text-zinc-500">Plusieurs archétypes peuvent coexister. Seuils choisis par NeuilleChess, pas encore calibrés sur les références Chess.com.</p>
        </div>
        {insufficient ? (
          <div className="flex items-center gap-4 rounded-2xl border border-edge p-4" data-testid="archetypes-insufficient">
            <Mascot mood="waiting" size={96} />
            <p className="text-sm text-zinc-300"><b className="block text-base text-white">Pas encore assez de parties analysées pour dire quel joueur vous êtes.</b>{arch[0]?.why} Aucun archétype n’est donné sans données suffisantes. <a className="text-gold underline" href={`#/${u}/analyze`}>Analyser mes parties</a></p>
          </div>
        ) : yes.length ? (
          <div className="grid gap-4 lg:grid-cols-2">{yes.map((a) => <ArchetypeCard key={a.key} a={a} change={evo ? (evo.appeared.includes(a.key) ? 'new' : evo.kept.includes(a.key) ? 'kept' : null) : null} />)}</div>
        ) : <p className="rounded-2xl border border-edge p-4 text-sm text-zinc-300" data-testid="archetypes-none">Aucun archétype ne se dégage nettement de vos {analyzed.length} parties analysées : votre jeu ne franchit aucun des seuils. C’est une réponse, pas un manque de données.</p>}
        <details className="mt-3 text-sm text-zinc-400">
          <summary className="cursor-pointer">Pourquoi pas les autres archétypes ?</summary>
          <ul className="mt-2 space-y-1">{arch.filter((a) => a.status !== 'oui').map((a) => <li key={a.key}><b className="text-zinc-200">{a.title}</b> — {a.why}</li>)}</ul>
        </details>
      </section>

      {/* evolution */}
      <section aria-labelledby="evo">
        <h2 id="evo" className="mb-3 font-display text-3xl">Mon évolution</h2>
        {!evo ? <p className="text-sm text-zinc-400" data-testid="evolution-insufficient">Il faut {2 * MIN_HALF} parties analysées de la même façon (même moteur, même profondeur) pour comparer vos débuts à vos parties récentes ({comparableGroup(analyzed).kept.length} pour l’instant).</p> : (
          <div className="grid gap-4 sm:grid-cols-2">
            <ul className="space-y-2 text-sm">
              {([['Précision', evo.early.accuracy, evo.late.accuracy, ' %', true], ['Gaffes / partie', evo.early.blunders, evo.late.blunders, '', false], ['Erreurs / partie', evo.early.errors, evo.late.errors, '', false], ['Victoires', evo.early.winRate, evo.late.winRate, ' %', true]] as const).map(([l, a, b, unit, higher]) => {
                const d = a !== null && b !== null ? b - a : null, good = d !== null && Math.abs(d) >= (unit === ' %' ? 1 : 0.1) ? (d > 0) === higher : null;
                return <li key={l} className="flex justify-between gap-2 border-b border-edge/60 pb-1"><span>{l}</span><span className="tabular-nums">{n1(a, unit)} → <b>{n1(b, unit)}</b> <span className={good === null ? 'text-zinc-500' : good ? 'text-emerald-300' : 'text-rose-300'}>{d === null ? '' : good === null ? 'stable' : sign(d, unit)}</span></span></li>;
              })}
            </ul>
            <div className="text-sm text-zinc-300">
              <p>{evo.appeared.length ? `Nouveau : ${evo.appeared.map(archTitle).join(', ')}.` : ''} {evo.faded.length ? `Plus visible récemment : ${evo.faded.map(archTitle).join(', ')}.` : ''} {!evo.appeared.length && !evo.faded.length ? 'Vos archétypes n’ont pas changé entre vos débuts et vos parties récentes.' : ''}</p>
              <p className="mt-2 text-xs text-zinc-500">Vos {evo.n[0]} plus anciennes parties analysées ({new Date(evo.span[0] * 1000).toLocaleDateString('fr-FR')} – {new Date(evo.span[1] * 1000).toLocaleDateString('fr-FR')}) contre les {evo.n[1]} plus récentes ({new Date(evo.span[2] * 1000).toLocaleDateString('fr-FR')} – {new Date(evo.span[3] * 1000).toLocaleDateString('fr-FR')}), analysées avec le même moteur à la même profondeur. « Stable » : écart inférieur à 1 point de précision ou 0,1 erreur par partie.</p>
            </div>
          </div>
        )}
      </section>

      {/* strengths and weaknesses */}
      <section aria-labelledby="sw">
        <h2 id="sw" className="mb-3 font-display text-3xl">Forces et faiblesses</h2>
        {!found ? <p className="text-sm text-zinc-400">Il faut au moins 5 parties analysées.</p> : !found.length ? <p className="text-sm text-zinc-400">Rien de net pour l’instant : aucun écart ne dépasse les seuils.</p> : (
          <div className="grid gap-3 sm:grid-cols-2">
            {found.map((f) => (
              <button key={f.key + f.kind} className={`rounded-xl border-l-4 bg-white/5 p-3 text-left ${f.kind === 'strength' ? 'border-emerald-400' : 'border-rose-400'}`} onClick={() => (f.spots || f.ids) && explore(f.spots ? { title: f.title, spots: f.spots } : { title: f.title, ids: f.ids! })}>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">{f.kind === 'strength' ? 'Force' : 'Faiblesse'}</span>
                <b className="block">{f.title}</b><span className="text-sm text-zinc-400">{f.evidence}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* performances */}
      <section aria-labelledby="perf" className="grid gap-6 lg:grid-cols-2">
        <div><h2 id="perf" className="mb-2 font-display text-2xl">Par couleur</h2><PerfTable rows={colorRows} /></div>
        <div><h2 className="mb-2 font-display text-2xl">Par cadence</h2><PerfTable rows={cadRows} /></div>
        <div>
          <h2 className="mb-2 font-display text-2xl">Par phase de jeu</h2>
          <ul className="space-y-2">{phases.map((x) => (
            <li key={x.p}><div className="flex justify-between text-sm"><span>{PHASE_FR[x.p] ?? x.p}</span><span className="tabular-nums">{fmt(x.acc, ' %')} <span className="text-zinc-500">· {x.err} erreurs sur {x.n} coups</span></span></div>
              <div className="mt-1 h-2 rounded-full bg-edge"><div className="h-2 rounded-full bg-violet" style={{ width: `${x.acc ?? 0}%` }} /></div></li>
          ))}</ul>
        </div>
        <div>
          <h2 className="mb-2 font-display text-2xl">Ouvertures préférées</h2>
          <ul className="space-y-1.5 text-sm">{ops.map((o) => (
            <li key={o.name}><button className="flex w-full justify-between gap-2 text-left hover:underline" onClick={show(o.name, games.filter((g) => openingFamily(g.opening) === o.name))}>
              <span className="truncate">{o.name}</span><span className="shrink-0 tabular-nums text-zinc-400">{o.total} parties · {fmt(o.score, ' %', 0)}{o.analyzed ? ` · ${fmt(o.accuracy, ' %')}` : ''}</span></button></li>
          ))}</ul>
        </div>
      </section>

      {/* comparisons */}
      <section aria-labelledby="cmp" className="space-y-4">
        <h2 id="cmp" className="font-display text-3xl">Me comparer</h2>
        <p className="text-sm text-zinc-400">Quatre sources, jamais mélangées : <b className="text-zinc-200">vos adversaires</b> (les mêmes parties), <b className="text-zinc-200">les utilisateurs NeuilleChess</b> (base commune, si elle est activée), <b className="text-zinc-200">un échantillon public de parties Chess.com</b> analysé par NeuilleChess (référence estimée par tranche Elo, cadence et couleur, publiée seulement après validation humaine), et aucune « moyenne de tous les joueurs Chess.com », qui n’existe pas pour ces mesures.</p>
        <Others analyzed={analyzed} rating={ratingNow ?? null} cadence={cadence} />
        <div className="flex flex-wrap gap-1 text-xs" role="tablist" aria-label="Couleur comparée">
          {([['all', 'Toutes couleurs'], ['w', 'Blancs'], ['b', 'Noirs']] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={k === side} className={`rounded-full px-2.5 py-0.5 ${k === side ? 'bg-violet text-white' : 'border border-edge text-zinc-400'}`} onClick={() => setSide(k)}>{l}</button>)}
        </div>
        <Reference analyzed={analyzed} rating={ratingNow ?? null} cadence={cadence} color={side} />
      </section>

      <nav className="flex flex-wrap gap-2 border-t border-edge pt-4 text-sm" aria-label="Aller plus loin">
        <a className="btn" href={`#/${u}/stats`}>Statistiques détaillées</a>
        <a className="btn" href={`#/${u}/training`}>Rejouer mes erreurs</a>
        <a className="btn" href={`#/${u}/compare`}>Comparer avec un autre joueur</a>
        <a className="btn" href={`#/${u}/fairplay`}>Examen statistique (privé)</a>
      </nav>
    </div>
  );
});
