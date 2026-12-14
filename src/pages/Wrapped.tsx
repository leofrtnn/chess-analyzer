/** NeuilleChess Wrapped: one screen per discovery, each with its sample, its period and the games behind it. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Game } from '../api/chesscom';
import { explore, type Spot } from '../explore';
import type { ReferenceFile } from '../references/model';
import { defaultPeriod, MIN_ANALYSED, periods, wrapped, type Monthly, type Wrapped as W } from '../stats/wrapped';
import type { Analyzed } from '../stats/stats';
import { CADENCE_FR, PHASE_FR } from '../components/ui';

const VIOLET = '#9554fb', GOLD = '#f9ad5b', MINT = '#3ddc97', ROSE = '#f43f5e', SKY = '#69acfc';
const n0 = (v: number) => Math.round(v).toLocaleString('fr-FR');
const n1 = (v: number | null | undefined) => (v === null || v === undefined ? '—' : (Math.round(v * 10) / 10).toLocaleString('fr-FR'));
const day = (t: number) => new Date(t * 1000).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
const DAYS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

let refFile: Promise<ReferenceFile | null> | null = null;
const loadRef = () => (refFile ??= fetch('references/elo-bands.json').then((r) => (r.ok ? r.json() : null), () => null).catch(() => null));

function Line({ points, color, unit = '', min, max }: { points: Monthly[]; color: string; unit?: string; min?: number; max?: number }) {
  const vals = points.map((p) => p.value).filter((v): v is number => v !== null);
  if (vals.length < 2) return null;
  const W = 600, H = 180, P = 16;
  const lo = min ?? Math.min(...vals), hi = max ?? Math.max(...vals), span = hi - lo || 1;
  const x = (i: number) => P + (i / (points.length - 1)) * (W - 2 * P), y = (v: number) => P + (1 - (v - lo) / span) * (H - 2 * P - 18);
  let d = '';
  points.forEach((p, i) => { if (p.value !== null) d += `${i && points[i - 1].value !== null ? 'L' : 'M'}${x(i)},${y(p.value)}`; });
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Évolution mois par mois : ${points.map((p) => `${p.label} ${n1(p.value)}${unit}`).join(', ')}`}>
      <path d={d} fill="none" stroke={color} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      {points.map((p, i) => p.value !== null && <g key={p.time}><circle cx={x(i)} cy={y(p.value)} r="5" fill={color} /><text x={x(i)} y={H - 4} textAnchor="middle" fontSize="15" fill="currentColor" opacity=".6">{p.label}</text></g>)}
    </svg>
  );
}

function Bar({ parts }: { parts: [string, number, string][] }) {
  const total = parts.reduce((s, p) => s + p[1], 0) || 1;
  return (
    <div>
      <div className="flex h-5 overflow-hidden rounded-full">{parts.map(([l, v, c]) => v ? <i key={l} style={{ width: `${(100 * v) / total}%`, background: c }} /> : null)}</div>
      <p className="mt-2 flex flex-wrap gap-x-4 text-sm opacity-80">{parts.map(([l, v, c]) => <span key={l}><i className="mr-1 inline-block size-2.5 rounded-sm" style={{ background: c }} />{l} {v}</span>)}</p>
    </div>
  );
}

interface Screen { key: string; bg: string; ink?: string; kicker: string; body: ReactNode; sample: string; ids?: string[]; spots?: Spot[]; title: string; }

function build(w: W, openGame: (id: string) => void, username: string): Screen[] {
  const per = w.period.label, s: Screen[] = [];
  const sample = (games: number, what = 'parties') => `${games} ${what} · ${per}`;
  const link = (id: string, label: string) => <button type="button" className="underline decoration-2 underline-offset-4" onClick={() => openGame(id)}>{label}</button>;

  s.push({ key: 'intro', bg: '#1b1240', kicker: `Wrapped ${per}`, title: 'Ton année aux échecs', sample: sample(w.games),
    body: <>
      <p className="font-display text-7xl leading-none sm:text-8xl">{n0(w.games)}</p>
      <p className="text-2xl">parties jouées, dont <b style={{ color: MINT }}>{n0(w.analysed)}</b> analysées.</p>
      <p className="mt-4 text-lg opacity-80">{w.volume.activeDays} jours de jeu{w.volume.longestStreak > 1 ? `, dont ${w.volume.longestStreak} d’affilée au plus` : ''}.{w.volume.busiest && w.volume.busiest.n > 1 ? ` Record : ${w.volume.busiest.n} parties le ${day(w.volume.busiest.time)}.` : ''}</p>
      {w.volume.thinking && <p className="text-lg opacity-80">{n1(w.volume.thinking.hours)} heures de réflexion sur tes coups, mesurées sur les {w.volume.thinking.games} parties analysées qui ont une horloge.</p>}
    </>, ids: w.volume.busiest?.ids });

  if (w.finished) s.push({ key: 'results', bg: '#0f2a24', kicker: 'Résultats', title: w.results.halves ? ((w.results.halves[1] ?? 0) > (w.results.halves[0] ?? 0) ? 'Une année qui finit mieux' : (w.results.halves[1] ?? 0) < (w.results.halves[0] ?? 0) ? 'Une fin d’année plus dure' : 'Une année régulière') : 'Tes résultats', sample: sample(w.finished, 'parties terminées'), ids: w.results.ids.win,
    body: <>
      <p className="font-display text-6xl leading-none sm:text-7xl">{n1(w.results.winRate)} %</p>
      <p className="text-xl">de victoires : {w.results.win} gagnées, {w.results.draw} nulles, {w.results.loss} perdues.</p>
      <Bar parts={[['Victoires', w.results.win, MINT], ['Nulles', w.results.draw, '#94a3b8'], ['Défaites', w.results.loss, ROSE]]} />
      {w.results.halves && <p className="text-lg">{(w.results.halves[1] ?? 0) > (w.results.halves[0] ?? 0) ? 'Mieux en seconde moitié' : (w.results.halves[1] ?? 0) < (w.results.halves[0] ?? 0) ? 'Moins bien en seconde moitié' : 'Aussi bien d’un bout à l’autre'} : {n1(w.results.halves[0])} % puis {n1(w.results.halves[1])} %.</p>}
      <Line points={w.results.months} color={MINT} unit=" %" min={0} max={100} />
    </> });

  if (w.rating) s.push({ key: 'rating', bg: '#10213a', kicker: `Classement ${(CADENCE_FR[w.rating.cadence] ?? w.rating.cadence).toLowerCase()}`, title: 'Ton classement', sample: sample(w.rating.games, 'parties classées') + ' · source : Chess.com',
    body: <>
      <p className="font-display text-6xl leading-none sm:text-7xl">{w.rating.start} → {w.rating.end}</p>
      <p className="text-2xl" style={{ color: (w.rating.change ?? 0) >= 0 ? MINT : ROSE }}>{w.rating.change === null ? '' : `${w.rating.change >= 0 ? '+' : '−'}${Math.abs(w.rating.change)} points`}</p>
      <p className="text-lg">Sommet à <b style={{ color: GOLD }}>{w.rating.peak.rating}</b> le {day(w.rating.peak.time)} ({link(w.rating.peak.id, 'la partie')}), plancher à {w.rating.low}.</p>
      <Line points={w.rating.months} color={SKY} />
      <p className="text-xs opacity-60">Classement après la dernière partie de chaque mois.</p>
    </> });

  if (w.quality) s.push({ key: 'quality', bg: '#24103a', kicker: 'Qualité de jeu', title: 'Ta précision', sample: sample(w.analysed, 'parties analysées'),
    body: <>
      <p className="font-display text-7xl leading-none sm:text-8xl" style={{ color: '#c4b5fd' }}>{n1(w.quality.accuracy)}</p>
      <p className="text-xl">de précision moyenne, et {n1(w.quality.cpLoss)} centipions perdus par coup.</p>
      <Line points={w.quality.months} color="#c4b5fd" min={0} max={100} />
      {w.quality.record && <p className="text-lg">Record : <b style={{ color: GOLD }}>{n1(w.quality.record.accuracy)}</b> contre {w.quality.record.opponent} ({link(w.quality.record.id, 'revoir')}).</p>}
    </> });

  if (w.errors) s.push({ key: 'errors', bg: '#2a1018', kicker: 'Les erreurs', title: 'Ce qui coûte des points', sample: sample(w.analysed, 'parties analysées'), spots: w.errors.costliest ? [w.errors.costliest.spot] : undefined,
    body: <>
      <div className="grid grid-cols-3 gap-4 text-center">
        {([['gaffes', w.errors.blunders, ROSE], ['erreurs', w.errors.mistakes, '#f9703e'], ['imprécisions', w.errors.inaccuracies, GOLD]] as const).map(([l, v, c]) => <div key={l}><p className="font-display text-5xl sm:text-6xl" style={{ color: c }}>{v}</p><p className="opacity-80">{l}</p></div>)}
      </div>
      <p className="text-xl">{n1(w.errors.perGame)} erreur ou gaffe par partie.{w.errors.worstPhase ? ` C’est en ${PHASE_FR[w.errors.worstPhase.phase].toLowerCase()} qu’elles sont le plus fréquentes (${n1(w.errors.worstPhase.rate)} % des coups).` : ''}</p>
      {w.errors.costliest && <p className="text-lg">La plus chère t’a coûté <b style={{ color: ROSE }}>{n0(w.errors.costliest.drop)} points</b> de chances de gain : {w.errors.costliest.spot.label.replace('Ta gaffe la plus chère · ', '')}.</p>}
    </> });

  const g3 = w.games3;
  if (g3 && (g3.best || g3.comeback || g3.strongestWin || g3.toughest)) s.push({ key: 'games', bg: '#2b1d0a', kicker: 'Les parties marquantes', title: 'Quatre parties à revoir', sample: sample(w.games),
    body: <ul className="space-y-4 text-lg">
      {g3.best && <li><b style={{ color: GOLD }}>La plus précise :</b> {n1(g3.best.accuracy)} contre {g3.best.opponent}. {link(g3.best.id, 'Revoir')}</li>}
      {g3.comeback && <li><b style={{ color: MINT }}>Le plus gros retournement :</b> tombé à {n0(g3.comeback.low)} % de chances contre {g3.comeback.opponent}, et pourtant {g3.comeback.result === 'win' ? 'gagnée' : 'nulle'}. {link(g3.comeback.id, 'Revoir')}</li>}
      {g3.strongestWin && <li><b style={{ color: SKY }}>Le plus gros scalp :</b> victoire contre {g3.strongestWin.opponent} ({g3.strongestWin.opponentRating}). {link(g3.strongestWin.id, 'Revoir')}</li>}
      {g3.toughest && <li><b style={{ color: ROSE }}>La plus compliquée :</b> {n1(g3.toughest.accuracy)} de précision contre {g3.toughest.opponent}. {link(g3.toughest.id, 'Revoir')}</li>}
    </ul> });

  if (w.openings.length) s.push({ key: 'openings', bg: '#0f1f2a', kicker: 'Ouvertures', title: 'Ton répertoire', sample: sample(w.openings.reduce((x, o) => x + o.n, 0), 'parties dans ces ouvertures'), ids: w.openings[0].ids,
    body: <ol className="space-y-5">{w.openings.map((o, i) => (
      <li key={o.name}>
        <p className="flex items-baseline justify-between gap-3"><span className="font-display text-2xl sm:text-3xl"><span className="opacity-50">{i + 1}.</span> {o.name}</span><b className="text-xl">{n1(o.score)} %</b></p>
        <Bar parts={[['V', o.win, MINT], ['N', o.draw, '#94a3b8'], ['D', o.loss, ROSE]]} />
        <button type="button" className="text-sm underline underline-offset-4" onClick={() => explore({ title: `${o.name} · ${per}`, ids: o.ids })}>{o.n} parties</button>
      </li>))}</ol> });

  if (w.colors.w.n >= 5 && w.colors.b.n >= 5) s.push({ key: 'colors', bg: '#151515', kicker: 'Blancs et Noirs', title: w.colors.w.score! >= w.colors.b.score! ? 'Plus à l’aise avec les Blancs' : 'Plus à l’aise avec les Noirs', sample: sample(w.colors.w.n + w.colors.b.n, 'parties terminées'),
    body: <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl">
      {(['w', 'b'] as const).map((c) => <button type="button" key={c} onClick={() => explore({ title: `${c === 'w' ? 'Blancs' : 'Noirs'} · ${per}`, ids: w.colors[c].ids })} className={`p-5 text-left ${c === 'w' ? 'bg-zinc-100 text-zinc-900' : 'bg-black text-zinc-100 ring-1 ring-inset ring-zinc-700'}`}>
        <p className="text-sm opacity-70">{c === 'w' ? 'Avec les Blancs' : 'Avec les Noirs'}</p>
        <p className="font-display text-5xl">{n1(w.colors[c].score)} %</p>
        <p className="text-sm opacity-80">de points · {w.colors[c].n} parties{w.colors[c].accuracy !== null ? ` · précision ${n1(w.colors[c].accuracy)}` : ''}</p>
      </button>)}
    </div> });

  if (w.phases && w.phases.some((p) => p.accuracy !== null)) s.push({ key: 'phases', bg: '#1a1033', kicker: 'Phases de jeu', title: 'Où tu joues le mieux', sample: sample(w.analysed, 'parties analysées'), spots: w.phases.flatMap((p) => p.spots),
    body: <div className="space-y-5">{w.phases.map((p) => (
      <div key={p.phase}>
        <p className="flex items-baseline justify-between"><span className="font-display text-2xl">{PHASE_FR[p.phase]}</span><b className="text-2xl">{p.accuracy === null ? '—' : n1(p.accuracy)}</b></p>
        <div className="h-3 rounded-full bg-white/10"><i className="block h-full rounded-full" style={{ width: `${p.accuracy ?? 0}%`, background: VIOLET }} /></div>
        <p className="text-sm opacity-70">{p.accuracy === null ? `${p.moves} coups : moins de 30, pas de conclusion` : `${p.moves} coups · ${n1(p.errorRate)} % d’erreurs ou de gaffes`}</p>
      </div>))}</div> });

  if (w.findings && w.findings.length) s.push({ key: 'forces', bg: '#0f2a1d', kicker: 'Forces et faiblesses', title: 'Ce que disent tes parties', sample: sample(w.analysed, 'parties analysées'),
    body: <ul className="space-y-4">{w.findings.slice(0, 5).map((f) => (
      <li key={f.key} className="border-l-4 pl-3" style={{ borderColor: f.kind === 'strength' ? MINT : ROSE }}>
        <b className="text-lg">{f.title}</b><p className="text-sm opacity-80">{f.evidence}</p>
        {(f.spots?.length || f.ids?.length) ? <button type="button" className="text-sm underline underline-offset-4" onClick={() => explore(f.spots?.length ? { title: f.title, spots: f.spots } : { title: f.title, ids: f.ids })}>Voir les exemples</button> : null}
      </li>))}</ul> });

  if (w.progression) { const p = w.progression; s.push({ key: 'progression', bg: '#10213a', kicker: 'Progression', title: (p.late.accuracy ?? 0) > (p.early.accuracy ?? 0) ? 'Tu as progressé' : 'Pas de progrès net cette fois', sample: `${p.early.n} premières et ${p.late.n} dernières parties analysées · ${per}`,
    body: <>
      <div className="grid grid-cols-2 gap-6">
        <div><p className="text-sm opacity-70">Au début</p><p className="font-display text-5xl">{n1(p.early.accuracy)}</p><p className="opacity-70">{n1(p.early.cpLoss)} cp perdus par coup</p></div>
        <div><p className="text-sm opacity-70">À la fin</p><p className="font-display text-5xl" style={{ color: (p.late.accuracy ?? 0) >= (p.early.accuracy ?? 0) ? MINT : ROSE }}>{n1(p.late.accuracy)}</p><p className="opacity-70">{n1(p.late.cpLoss)} cp perdus par coup</p></div>
      </div>
      <p className="text-lg">Précision du premier tiers de tes parties analysées contre celle du dernier tiers.</p>
      {w.quality && <Line points={w.quality.cpMonths} color={GOLD} />}
      {w.quality && <p className="text-xs opacity-60">Perte moyenne en centipions, mois par mois (plus bas, c’est mieux).</p>}
    </> }); }

  if (w.games >= 10) { const max = Math.max(...w.volume.grid.flat()); s.push({ key: 'habits', bg: '#1b1240', kicker: 'Habitudes', title: w.volume.topHour !== null ? `Ton heure : ${w.volume.topHour} h` : 'Tes habitudes', sample: sample(w.games),
    body: <>
      <div className="overflow-x-auto"><div className="grid w-max grid-cols-[4.5rem_repeat(24,14px)] gap-[3px] text-[10px]" role="img" aria-label="Parties par jour de la semaine et par heure">
        <span />{Array.from({ length: 24 }, (_, h) => <span key={`h${h}`} className="text-center opacity-60">{h % 6 === 0 ? `${h}h` : ''}</span>)}
        {w.volume.grid.map((row, d) => [<span key={`l${d}`} className="pr-1 opacity-70">{DAYS[d]}</span>, ...row.map((v, h) => <i key={`${d}-${h}`} title={`${DAYS[d]} ${h} h : ${v}`} className="size-[14px] rounded-[3px]" style={{ background: v ? `color-mix(in oklab, ${GOLD} ${20 + (80 * v) / max}%, #1b1636)` : '#2a2350' }} />)])}
      </div></div>
      <p className="text-lg">Ton jour le plus joué : <b>{DAYS[w.habits.weekdays.indexOf(Math.max(...w.habits.weekdays))]}</b>. {w.volume.perWeek !== null ? `${n1(w.volume.perWeek)} parties par semaine en moyenne.` : ''}</p>
      <Bar parts={w.habits.cadences.map((c, i) => [CADENCE_FR[c.cadence] ?? c.cadence, c.n, [VIOLET, SKY, MINT, GOLD][i % 4]] as [string, number, string])} />
    </> }); }

  const got = w.archetypes.filter((a) => a.status === 'oui');
  s.push({ key: 'archetypes', bg: '#2b1d0a', kicker: 'Archétypes', title: got.length ? got.map((a) => a.title).join(' · ') : w.analysed < MIN_ANALYSED ? 'Données insuffisantes' : 'Aucun archétype net', sample: sample(w.analysed, 'parties analysées'),
    body: <>
      {got.length ? <ul className="space-y-5">{got.map((a) => (
        <li key={a.key}>
          <p className="flex flex-wrap items-baseline gap-x-3"><b className="font-display text-3xl" style={{ color: GOLD }}>{a.title}</b><span className="text-sm opacity-80">confiance {a.confidence}</span></p>
          <p className="text-lg">{a.why}</p>
          <ul className="mt-1 space-y-1 text-sm opacity-80">{a.indicators.map((i) => <li key={i.label}>{i.label} : <b>{n1(i.value)}{i.unit}</b> (seuil {i.op} {n1(i.threshold)}{i.unit}, {i.sample})</li>)}</ul>
          {(a.spots.length || a.ids.length) ? <button type="button" className="mt-1 text-sm underline underline-offset-4" onClick={() => explore(a.spots.length ? { title: a.title, spots: a.spots } : { title: a.title, ids: a.ids })}>Voir les exemples</button> : null}
        </li>))}</ul> : <p className="text-lg">{w.analysed < MIN_ANALYSED ? `Il faut plus de parties analysées : ${w.analysed} pour l’instant.` : 'Aucun des dix archétypes n’atteint ses seuils : ton jeu ne penche pas nettement d’un côté.'}</p>}
      <details className="text-sm opacity-80"><summary className="cursor-pointer">Les {w.archetypes.length - got.length} autres archétypes</summary>
        <ul className="mt-2 space-y-1">{w.archetypes.filter((a) => a.status !== 'oui').map((a) => <li key={a.key}><b>{a.title}</b> : {a.status === 'insuffisant' ? `données insuffisantes (il faut ${a.minimum})` : a.why}</li>)}</ul></details>
      <p className="text-xs opacity-60">Seuils fixés par NeuilleChess, pas encore calibrés sur des joueurs de ton niveau.</p>
    </> });

  const c = w.comparison;
  s.push({ key: 'compare', bg: '#151515', kicker: 'En comparaison', title: 'Toi face aux autres', sample: c.opponents ? sample(c.opponents.games, 'parties analysées') : sample(w.analysed, 'parties analysées'),
    body: <ul className="space-y-4 text-lg">
      <li><b>Toi, période précédente :</b> {c.previous ? `${c.previous.games} parties, ${n1(c.previous.winRate)} % de victoires${c.previous.accuracy !== null && c.previous.nowAccuracy !== null ? `, précision ${n1(c.previous.accuracy)}` : ' (pas assez de parties analysées de la même façon pour comparer la précision)'}, contre ${n1(w.results.winRate)} %${c.previous.accuracy !== null && c.previous.nowAccuracy !== null ? ` et ${n1(c.previous.nowAccuracy)}` : ''} cette fois.` : 'pas assez de parties sur la période d’avant.'}</li>
      <li><b>Tes adversaires</b> (mêmes parties, même moteur) : {c.opponents ? `précision ${n1(c.opponents.me.accuracy)} pour toi contre ${n1(c.opponents.them.accuracy)} pour eux, ${n1(c.opponents.me.errors)} erreurs par partie contre ${n1(c.opponents.them.errors)}.` : 'pas assez de parties analysées.'}</li>
      <li><b>Joueurs de ta tranche Elo :</b> {'cell' in c.band ? 'disponible.' : c.band.missing}</li>
      <li><b>Moyenne des utilisateurs NeuilleChess :</b> pas encore disponible (base commune pas encore en ligne).</li>
      <li><b>Moyenne mondiale :</b> non disponible, aucune source représentative.</li>
    </ul> });

  s.push({ key: 'share', bg: '#1b1240', kicker: 'À partager', title: 'Ton résumé', sample: sample(w.games), body: <Share w={w} /> });
  return s;
}

/** A vertical image: chosen name, period, archetype and three numbers. No opponent, no date of a game, no link. */
function Share({ w }: { w: W }) {
  const [name, setName] = useState(''), [url, setUrl] = useState(''), canvas = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const cv = canvas.current, ctx = cv?.getContext('2d');
    if (!cv || !ctx) return;
    cv.width = 1080; cv.height = 1920;
    ctx.fillStyle = '#120e26'; ctx.fillRect(0, 0, 1080, 1920);
    ctx.fillStyle = VIOLET; ctx.fillRect(0, 0, 1080, 14);
    ctx.fillStyle = '#ffffff'; ctx.font = '700 54px system-ui, sans-serif'; ctx.fillText('NeuilleChess Wrapped', 80, 160);
    ctx.fillStyle = '#a49fba'; ctx.font = '400 42px system-ui, sans-serif'; ctx.fillText(w.period.label, 80, 222);
    ctx.fillStyle = '#ffffff'; ctx.font = '800 96px Georgia, serif'; ctx.fillText(name.slice(0, 18) || ' ', 80, 420);
    const arch = w.archetypes.filter((a) => a.status === 'oui').map((a) => a.title).slice(0, 2);
    ctx.fillStyle = GOLD; ctx.font = '700 60px Georgia, serif'; ctx.fillText(arch[0] ?? '', 80, 540); ctx.fillText(arch[1] ?? '', 80, 620);
    const stats: [string, string][] = [[n0(w.games), 'parties jouées'], [w.quality ? n1(w.quality.accuracy) : '—', 'de précision moyenne'], [w.results.winRate === null ? '—' : `${n1(w.results.winRate)} %`, 'de victoires']];
    if (w.rating) stats.push([String(w.rating.peak.rating), `au sommet en ${(CADENCE_FR[w.rating.cadence] ?? w.rating.cadence).toLowerCase()}`]);
    stats.forEach(([v, l], i) => { ctx.fillStyle = ['#c4b5fd', MINT, SKY, GOLD][i]; ctx.font = '800 150px Georgia, serif'; ctx.fillText(v, 80, 900 + i * 260); ctx.fillStyle = '#d4d0e6'; ctx.font = '400 44px system-ui, sans-serif'; ctx.fillText(l, 80, 960 + i * 260); });
    ctx.fillStyle = '#6b6390'; ctx.font = '400 32px system-ui, sans-serif'; ctx.fillText(`${w.analysed} parties analysées avec Stockfish · neuillechess.com`, 80, 1850);
    setUrl(cv.toDataURL('image/png'));
  }, [w, name]);
  const share = async () => {
    const blob = await (await fetch(url)).blob(), file = new File([blob], 'neuillechess-wrapped.png', { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: 'NeuilleChess Wrapped' }).catch(() => undefined);
    else { const a = document.createElement('a'); a.href = url; a.download = 'neuillechess-wrapped.png'; a.click(); }
  };
  return (
    <div className="grid gap-5 sm:grid-cols-[1fr_auto] sm:items-start">
      <div className="space-y-3">
        <label className="block text-sm opacity-80">Nom affiché sur l’image<input className="field mt-1 w-full text-base text-white" placeholder="Vide par défaut : rien n’est montré sans votre choix" value={name} maxLength={18} onChange={(e) => setName(e.target.value)} aria-label="Nom affiché sur l’image" /></label>
        <p className="text-sm opacity-70">L’image ne montre que ce nom, la période, tes archétypes et quatre chiffres. Aucun adversaire, aucune partie.</p>
        <button type="button" className="btn btn-primary" onClick={() => void share()} disabled={!url}>Partager ou télécharger l’image</button>
      </div>
      <canvas ref={canvas} className="mx-auto h-[300px] w-[169px] rounded-xl ring-1 ring-white/20 sm:h-[400px] sm:w-[225px]" aria-label="Aperçu de l’image à partager" data-testid="share-canvas" />
    </div>
  );
}

export function Wrapped({ games, analyzed, username, onOpen }: { games: Game[]; analyzed: Analyzed[]; username: string; onOpen: (id: string) => void }) {
  const list = useMemo(() => periods(games), [games]);
  const [key, setKey] = useState<string | null>(null);
  const period = list.find((p) => p.key === key) ?? defaultPeriod(list, games);
  const [ref, setRef] = useState<ReferenceFile | null>(null);
  useEffect(() => { void loadRef().then(setRef); }, []);
  // computed once per period and data change, never on navigation
  const data = useMemo(() => wrapped(games, analyzed, period, ref), [games, analyzed, period, ref]);
  const analysedIds = useMemo(() => new Set(analyzed.map((a) => a.game.id)), [analyzed]);
  const openGame = (id: string) => (analysedIds.has(id) ? onOpen(id) : explore({ title: 'Partie', ids: [id] }));
  const screens = useMemo(() => build(data, openGame, username), [data, username]);
  const [i, setI] = useState(0);
  useEffect(() => setI(0), [period.key]);
  const go = (d: number) => setI((x) => Math.max(0, Math.min(screens.length - 1, x + d)));
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.target as HTMLElement)?.closest?.('input,textarea,select')) return; if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1); };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [screens.length]);
  const start = useRef<number | null>(null);
  if (!games.length) return <section className="mx-auto max-w-xl py-10 text-center"><h1 className="font-display text-4xl">Wrapped</h1><p className="mt-2 text-zinc-400">Aucune partie chargée pour {username} : rien à raconter pour l’instant.</p></section>;
  const sc = screens[Math.min(i, screens.length - 1)];
  return (
    <div className="mx-auto max-w-3xl py-2" aria-label="Wrapped">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <select className="field !py-1 text-sm" aria-label="Période du Wrapped" value={period.key} onChange={(e) => setKey(e.target.value)}>{list.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}</select>
        <span className="text-xs text-zinc-500">Écran {i + 1} sur {screens.length} · flèches, balayage ou bords de l’écran</span>
      </div>
      <div className="mb-3 flex gap-1" aria-hidden="true">{screens.map((x, k) => <i key={x.key} className="h-1 flex-1 rounded-full transition-colors" style={{ background: k <= i ? '#fff' : 'rgba(255,255,255,.2)' }} />)}</div>
      <section key={sc.key} aria-label={sc.title} data-screen={sc.key}
        className="wrapped-screen relative flex min-h-[min(760px,calc(100dvh-12rem))] select-none flex-col gap-5 overflow-hidden rounded-3xl p-6 text-zinc-50 sm:p-10"
        style={{ background: sc.bg }}
        onPointerDown={(e) => { start.current = e.clientX; }}
        onPointerUp={(e) => {
          const dx = start.current === null ? 0 : e.clientX - start.current; start.current = null;
          if (Math.abs(dx) > 50) { go(dx < 0 ? 1 : -1); return; }
          if ((e.target as HTMLElement).closest('button,a,input,select,summary,details,label,canvas')) return;
          const r = e.currentTarget.getBoundingClientRect();
          go(e.clientX - r.left < r.width * 0.3 ? -1 : 1);
        }}>
        <p className="text-xs uppercase tracking-[0.25em] opacity-70">{sc.kicker}</p>
        <h2 className="font-display text-4xl leading-tight sm:text-5xl">{sc.title}</h2>
        <div className="flex flex-1 flex-col justify-center gap-4">{sc.body}</div>
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-white/15 pt-3 text-xs opacity-80">
          <span data-testid="screen-sample">{sc.sample}</span>
          {(sc.ids?.length || sc.spots?.length) ? <button type="button" className="underline underline-offset-4" onClick={() => explore(sc.spots?.length ? { title: `${sc.title} · ${period.label}`, spots: sc.spots } : { title: `${sc.title} · ${period.label}`, ids: sc.ids })}>Voir les parties</button> : null}
        </footer>
      </section>
      <div className="mt-3 flex justify-between">
        <button className="btn" disabled={i === 0} onClick={() => go(-1)}>‹ Précédent</button>
        <button className="btn btn-primary" disabled={i >= screens.length - 1} onClick={() => go(1)}>Suivant ›</button>
      </div>
    </div>
  );
}
