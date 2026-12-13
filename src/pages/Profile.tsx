import { useEffect, useMemo, useState } from 'react';
import { CATEGORIES } from '../analysis/analyze';
import { type Game, type Profile as ChessProfile, type Stats } from '../api/chesscom';
import { Board, loadLook } from '../components/Board';
import { ChessCoach } from '../components/ChessCoach';
import { Bars, Donut, Heatmap, LineChart, Radar } from '../components/charts';
import { Mascot } from '../components/Mascot';
import { CADENCE_FR, CAT, Card, Empty, Info, PHASE_FR, Progress, Select, Stat, Tabs } from '../components/ui';
import { coach, type Insight } from '../stats/coach';
import { GOAL_LABEL, MIN_GAMES, createGoal, goalProgress, type Goal, type GoalKind } from '../stats/goals';
import { PHASES, accuracy, aggregate, fmt, groupBy, mean, openings, playerMoves, rate, record, summarize, within, type Analyzed } from '../stats/stats';
import { stdev, style } from '../stats/style';
import { weaknesses } from '../stats/weaknesses';
import { date } from './Games';

export type Period = 'all' | '7' | '30' | '90' | '365';
type Tab = 'overview' | 'progress' | 'style' | 'openings' | 'errors' | 'performance';
const COLORS = ['#8b5cf6', '#3b82f6', '#34d399', '#f59e0b'];
const CLASSES = ['chess_bullet', 'chess_blitz', 'chess_rapid', 'chess_daily'] as const;
const accOf = (a: Analyzed) => accuracy(playerMoves(a));
const accMean = (l: Analyzed[]) => mean(l.map(accOf).filter((x): x is number => x !== null));
const blunders = (a: Analyzed) => playerMoves(a).filter((m) => m.category === 'blunder').length;
const rolling = (v: (number | null)[], n = 5) => v.map((_, i) => mean(v.slice(Math.max(0, i - n + 1), i + 1).filter((x): x is number => x !== null)));
const delta = (a: number | null, b: number | null, unit: string) => (a === null || b === null ? 'pas de période précédente à comparer' : `${a - b >= 0 ? '+' : ''}${(a - b).toFixed(1)}${unit} vs période précédente`);

const readGoals = (u: string): Goal[] => { try { return JSON.parse(localStorage.getItem(`goals|${u.toLowerCase()}`) ?? '[]'); } catch { return []; } };

function Goals({ username, games, analyzed }: { username: string; games: Game[]; analyzed: Analyzed[] }) {
  const [goals, setGoals] = useState(() => readGoals(username));
  const families = openings(games, []).slice(0, 8).map((o) => o.name);
  const [kind, setKind] = useState<GoalKind>('blunders');
  const [opening, setOpening] = useState(families[0] ?? '');
  const [message, setMessage] = useState('');
  const save = (g: Goal[]) => { setGoals(g); try { localStorage.setItem(`goals|${username.toLowerCase()}`, JSON.stringify(g)); } catch { /* ignore */ } };
  const add = () => {
    const g = createGoal(kind, games, analyzed, kind === 'opening' ? opening : undefined);
    setMessage(g ? '' : `Il faut au moins ${MIN_GAMES} parties concernées (et au moins une gaffe pour l’objectif gaffes).`);
    if (g) save([...goals, g]);
  };
  return (
    <Card title="Mes objectifs" info="Le point de départ est calculé sur tes parties actuelles. La progression ne compte que les parties jouées après la création.">
      <div className="space-y-4">
        {goals.map((g) => {
          const p = goalProgress(g, games, analyzed), unit = g.kind === 'blunders' ? ' gaffe/partie' : ' %';
          return (
            <div key={g.id}>
              <div className="mb-1 flex justify-between gap-2 text-sm"><b>{GOAL_LABEL[g.kind]}{g.opening ? ` : ${g.opening}` : ''}</b><button className="cursor-pointer text-xs text-zinc-500" onClick={() => save(goals.filter((x) => x.id !== g.id))}>Retirer</button></div>
              <Progress value={p.progress ?? 0} color={p.progress === 1 ? '#22c55e' : undefined} />
              <p className="mt-1 text-xs text-zinc-400">Départ {g.baseline.toFixed(1)}{unit} · cible {g.target.toFixed(1)}{unit} · {p.value === null ? `en attente de nouvelles parties (${p.n}/${MIN_GAMES})` : `actuel ${p.value.toFixed(1)}${unit} sur ${p.n} parties`}</p>
            </div>
          );
        })}
        <div className="flex flex-wrap gap-2">
          <Select label="Nouvel objectif" value={kind} onChange={setKind} options={Object.entries(GOAL_LABEL) as [GoalKind, string][]} />
          {kind === 'opening' && <Select label="Ouverture" value={opening} onChange={setOpening} options={families.map((f): [string, string] => [f, f])} />}
          <button className="btn btn-primary" onClick={add}>Ajouter</button>
        </div>
        {message && <p className="text-sm text-amber-300">{message}</p>}
      </div>
    </Card>
  );
}

export function Profile({ username, profile, stats, games: allGames, analyzed: allAnalyzed, onOpen, onNeed, loading }: {
  username: string; profile: ChessProfile; stats: Stats; games: Game[]; analyzed: Analyzed[]; loading: boolean;
  onOpen: (id: string, ply?: number) => void; onNeed: (days: number | null) => void;
}) {
  const [tab, setTab] = useState<Tab>('overview');
  const [period, setPeriod] = useState<Period>('all');
  const [cadence, setCadence] = useState('all');
  const [opening, setOpening] = useState('');
  const byCadence = (g: Game) => cadence === 'all' || g.timeClass === cadence;

  // a period needs its months and those of the period before; retried once the current loading ends
  useEffect(() => { if (period !== 'all' && !loading) onNeed(2 * Number(period)); }, [period, loading]);

  const v = useMemo(() => {
    const select = <T,>(l: T[], time: (t: T) => number) => (period === 'all' ? l : within(l, time, Number(period)));
    const games = select(allGames.filter(byCadence), (g) => g.endTime).sort((a, b) => a.endTime - b.endTime);
    const pool = allAnalyzed.filter((a) => byCadence(a.game)).sort((a, b) => a.game.endTime - b.game.endTime);
    const analyzed = select(pool, (a) => a.game.endTime);
    const previous = period === 'all' ? [] : within(pool, (a) => a.game.endTime, 2 * Number(period), Number(period));
    const prevGames = period === 'all' ? [] : within(allGames.filter(byCadence), (g) => g.endTime, 2 * Number(period), Number(period));
    return { games, analyzed, previous, prevGames, a: aggregate(analyzed), r: record(games), ops: openings(games, analyzed), tips: coach(games, analyzed), weak: weaknesses(analyzed), style: style(analyzed) };
  }, [allGames, allAnalyzed, period, cadence]);
  const { games, analyzed, previous, prevGames, a, r, ops, tips, weak } = v;

  const current = CLASSES.map((k) => ({ k: k.slice(6), r: stats[k] })).filter((x) => x.r?.last);
  const main = [...current].sort((x, y) => (y.r!.record ? y.r!.record.win + y.r!.record.loss + y.r!.record.draw : 0) - (x.r!.record ? x.r!.record.win + x.r!.record.loss + x.r!.record.draw : 0))[0];
  const totals = current.reduce((s, x) => ({ w: s.w + (x.r!.record?.win ?? 0), n: s.n + (x.r!.record ? x.r!.record.win + x.r!.record.loss + x.r!.record.draw : 0) }), { w: 0, n: 0 });
  const days = new Set(allGames.map((g) => new Date(g.endTime * 1000).toDateString())).size;
  const labels = analyzed.map((x) => date(x.game.endTime));
  const acc = analyzed.map(accOf);
  const noData = !analyzed.length && <Empty>Aucune partie analysée dans cette sélection. Va dans Parties et lance une analyse : ces graphiques se rempliront avec tes vrais résultats.</Empty>;

  // progress message only when a phase really improved between the older and newer half
  const half = Math.floor(analyzed.length / 2);
  const improved = half >= 3 ? PHASES.map((p) => {
    const part = (l: Analyzed[]) => summarize(l.flatMap(playerMoves).filter((m) => m.phase === p));
    const o = part(analyzed.slice(0, half)), n = part(analyzed.slice(half));
    return { p, gain: o.n >= 20 && n.n >= 20 ? o.errorRate! - n.errorRate! : 0 };
  }).sort((x, y) => y.gain - x.gain)[0] : null;

  const insights = (title: string, list: Insight[], color: string) => (
    <Card title={title}>
      {!list.length && <p className="text-sm text-zinc-500">Rien ne ressort encore avec assez de preuves.</p>}
      <ul className="space-y-3">{list.map((i) => <li key={i.title} className="border-l-2 pl-3" style={{ borderColor: color }}><b className="text-sm">{i.title}</b><p className="text-xs text-zinc-400">{i.detail}</p>{i.exercise && <p className="mt-1 text-xs text-electric">Exercice : {i.exercise}</p>}</li>)}</ul>
    </Card>
  );
  const months = groupBy(analyzed, (x) => new Date(x.game.endTime * 1000).toLocaleDateString('fr-FR', { month: 'short', year: '2-digit' }))
    .filter(([, l]) => l.length >= 3).map(([m, l]) => ({ m, avg: accMean(l)!, sd: stdev(l.map(accOf).filter((x): x is number => x !== null))!, n: l.length })).sort((x, y) => y.avg - x.avg);
  const openingDetail = ops.find((o) => o.name === opening) ?? ops[0];
  const rank = ops.filter((o) => o.total >= 3 && o.score !== null);

  return (
    <div className="space-y-4">
      <div className="card">
        <div className="flex items-center gap-4">
          {profile.avatar ? <img src={profile.avatar} alt="" className="size-20 rounded-2xl object-cover" /> : <Mascot mood="happy" size={80} />}
          <div className="min-w-0"><h1 className="truncate text-2xl font-black">{profile.url.split('/').pop() || username}</h1>
            <p className="text-sm text-zinc-400">{main ? `${main.r!.last!.rating} en ${CADENCE_FR[main.k]} (cadence principale)` : 'Aucun classement public'}</p></div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
          <Stat label="Meilleur rating" value={main?.r?.best?.rating ?? '—'} hint={main ? CADENCE_FR[main.k] : undefined} />
          <Stat label="Parties (total)" value={totals.n || '—'} hint="selon Chess.com" />
          <Stat label="Victoires" value={fmt(rate(totals.w, totals.n), ' %')} />
          <Stat label="Précision" value={fmt(accMean(allAnalyzed), ' %')} hint={`${allAnalyzed.length} analysées`} color="#a78bfa" info="Moyenne par partie, sur les parties que tu as analysées." />
          <Stat label="Jours actifs" value={days || '—'} hint="mois chargés" />
        </div>
      </div>

      <Tabs label="Sections du profil" value={tab} onChange={setTab} options={[['overview', 'Vue d’ensemble'], ['progress', 'Progression'], ['style', 'Style de jeu'], ['openings', 'Ouvertures'], ['errors', 'Erreurs'], ['performance', 'Performances']]} />
      <div className="flex flex-wrap items-center gap-2">
        <Select label="Période" value={period} onChange={setPeriod} options={[['all', 'Tout le chargé'], ['7', '7 jours'], ['30', '30 jours'], ['90', '90 jours'], ['365', '1 an']]} />
        <Select label="Cadence" value={cadence} onChange={setCadence} options={[['all', 'Toutes cadences'], ['bullet', 'Bullet'], ['blitz', 'Blitz'], ['rapid', 'Rapide'], ['daily', 'Différé']]} />
        {period === 'all' && <button className="btn !py-1 !text-xs" disabled={loading} onClick={() => onNeed(null)}>Charger 6 mois de plus</button>}
        <span className="text-xs text-zinc-500">{loading ? 'Chargement…' : `${games.length} parties, ${analyzed.length} analysées`}</span>
      </div>
      {analyzed.length > 0 && analyzed.length < 5 && <p className="text-sm text-amber-300">Petit échantillon ({analyzed.length}) : ces chiffres sont indicatifs.</p>}

      {tab === 'overview' && <>
        {improved && improved.gain >= 2 && <ChessCoach mood="proud" title="Tu progresses !" text={`En ${PHASE_FR[improved.p].toLowerCase()}, ton taux d’erreur a baissé de ${improved.gain.toFixed(1)} points sur tes parties les plus récentes.`} />}
        {!(improved && improved.gain >= 2) && <ChessCoach mood={tips.weaknesses.length ? 'teacher' : 'neutral'} title="Le conseil de Pio" text={tips.weaknesses[0] ? `${tips.weaknesses[0].title}. ${tips.weaknesses[0].detail}` : 'Analyse quelques parties de plus et je pourrai te dire quoi travailler.'} />}
        <div className="grid gap-4 md:grid-cols-2">
          <Card title="Résultats"><Donut center={fmt(r.winRate, '%', 0)} parts={[{ label: 'Victoires', value: r.win, color: '#22c55e' }, { label: 'Nulles', value: r.draw, color: '#94a3b8' }, { label: 'Défaites', value: r.loss, color: '#f43f5e' }]} /></Card>
          <Card title="Qualité des coups" info="Répartition de tes coups dans les parties analysées.">{noData || <Donut center={fmt(a.optimalRate, '%', 0)} parts={CATEGORIES.map((c) => ({ label: CAT[c].label, value: a.counts[c], color: CAT[c].color }))} />}</Card>
          {insights('Points forts', tips.strengths, '#22c55e')}
          {insights('À travailler', tips.weaknesses, '#f43f5e')}
        </div>
        {tips.review.length > 0 && <Card title="Parties à revoir en priorité"><div className="space-y-2">{tips.review.map((x) => <button key={x.game.id} className="btn flex w-full justify-between gap-2" onClick={() => onOpen(x.game.id)}><span className="truncate">vs {x.game.opponent} · {date(x.game.endTime)}</span><span className="text-rose-300">{x.blunders} gaffe(s) · {x.acc.toFixed(0)} %</span></button>)}</div></Card>}
      </>}

      {tab === 'progress' && <>
        <Goals username={username} games={allGames} analyzed={allAnalyzed} />
        <Card title="Évolution du rating" note="Classement après chaque partie classée chargée.">
          <div className="grid gap-4 md:grid-cols-2">{groupBy(games.filter((g) => g.rated), (g) => g.timeClass).filter(([, g]) => g.length > 1).map(([k, g], i) => <LineChart key={k} series={[{ name: CADENCE_FR[k] ?? k, color: COLORS[i % 4], values: g.map((x) => x.rating) }]} labels={g.map((x) => date(x.endTime))} />)}</div>
          {!games.filter((g) => g.rated).length && <Empty>Aucune partie classée dans cette sélection.</Empty>}
        </Card>
        <Card title="Évolution de la précision" note={period === 'all' ? 'Choisis une période pour la comparer à la précédente.' : `${fmt(accMean(analyzed), ' %')} · ${delta(accMean(analyzed), accMean(previous), ' pt')}`}>
          {noData || <LineChart series={[{ name: 'Partie', color: '#4c4f6b', values: acc }, { name: 'Tendance (5 parties)', color: '#a78bfa', values: rolling(acc) }]} labels={labels} min={0} max={100} unit=" %" />}
        </Card>
        <div className="grid gap-4 md:grid-cols-2">
          <Card title="Gaffes et erreurs par partie">{noData || <LineChart series={[{ name: 'Gaffes', color: '#f43f5e', values: rolling(analyzed.map(blunders)) }, { name: 'Erreurs', color: '#f9703e', values: rolling(analyzed.map((x) => summarize(playerMoves(x)).counts.mistake)) }]} labels={labels} min={0} />}</Card>
          <Card title="Occasions tactiques manquées">{noData || <LineChart series={[{ name: 'Manquées', color: '#fbab3c', values: rolling(analyzed.map((x) => playerMoves(x).filter((m) => m.missedTactic).length)) }]} labels={labels} min={0} />}</Card>
          <Card title="Précision en finale">{noData || <LineChart series={[{ name: 'Finale', color: '#34d399', values: rolling(analyzed.map((x) => accuracy(playerMoves(x).filter((m) => m.phase === 'endgame')))) }]} labels={labels} min={0} max={100} unit=" %" />}</Card>
          <Card title="Par ouverture" info="Score des 10 dernières parties comparé aux précédentes (victoire = 1, nulle = ½).">
            {ops.some((o) => o.total >= 6) ? <Bars max={100} unit=" %" rows={ops.filter((o) => o.total >= 6).slice(0, 4).map((o) => {
              const s = (h: typeof o.history) => rate(h.reduce((t, g) => t + (g.result === 'win' ? 1 : g.result === 'draw' ? 0.5 : 0), 0), h.length);
              const cut = Math.max(Math.floor(o.history.length / 2), o.history.length - 10);
              return { label: o.name, values: [{ value: s(o.history.slice(0, cut)), color: '#4c4f6b', name: 'avant' }, { value: s(o.history.slice(cut)), color: '#a78bfa', name: 'récent' }] };
            })} /> : <Empty>Il faut 6 parties dans une même ouverture.</Empty>}
          </Card>
        </div>
      </>}

      {tab === 'style' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="What kind of chess player are you?">
            <Radar axes={v.style.dims.map((d) => ({ label: d.label, value: d.score }))} />
            {v.style.profiles.length ? v.style.profiles.map((p) => <ChessCoach key={p.name} mood="proud" title={p.name} text={p.why} />)
              : <Empty>{v.style.known < 3 ? 'Pas assez de données pour définir ton style. Analyse au moins 10 parties.' : 'Ton profil est équilibré : aucun trait ne ressort nettement.'}</Empty>}
          </Card>
          <Card title="Les six traits" note="Ce sont des indicateurs calculés par ChessScope, pas une mesure officielle ni une analyse psychologique.">
            <ul className="space-y-4">{v.style.dims.map((d) => (
              <li key={d.key}><div className="flex justify-between text-sm"><b>{d.label}</b><span>{d.score === null ? 'indéterminé' : `${d.score}/100`}</span></div>
                <Progress value={(d.score ?? 0) / 100} /><p className="mt-1 text-xs text-zinc-500">{d.how} Base : {d.sample}{d.score === null ? ' (insuffisant)' : ''}.</p></li>
            ))}</ul>
          </Card>
        </div>
      )}

      {tab === 'openings' && (!ops.length ? <Empty>Aucune partie dans cette sélection.</Empty> : <>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {([['Meilleure', [...rank].sort((x, y) => y.score! - x.score!)[0], (o: (typeof ops)[number]) => `${fmt(o.score, ' %', 0)} de score`],
            ['La plus problématique', [...rank].sort((x, y) => x.score! - y.score!)[0], (o: (typeof ops)[number]) => `${fmt(o.score, ' %', 0)} de score`],
            ['À travailler', [...rank].filter((o) => o.accuracy !== null).sort((x, y) => x.accuracy! - y.accuracy!)[0], (o: (typeof ops)[number]) => `${fmt(o.accuracy, ' %', 0)} de précision`],
            ['Avantage souvent perdu', [...rank].filter((o) => o.lostAdvantage > 0).sort((x, y) => y.lostAdvantage - x.lostAdvantage)[0], (o: (typeof ops)[number]) => `${o.lostAdvantage} partie(s)`]] as const)
            .map(([label, o, detail]) => <Stat key={label} label={label} value={<span className="text-base">{o?.name ?? '—'}</span>} hint={o ? detail(o) : 'données insuffisantes'} />)}
        </div>
        <Card title="Ouvertures les plus jouées"><Bars max={100} unit=" %" rows={ops.slice(0, 6).map((o) => ({ label: `${o.name} · ${o.total} parties`, values: [{ value: o.score, color: '#22c55e', name: 'score' }, { value: o.accuracy, color: '#a78bfa', name: 'préc.' }] }))} /></Card>
        <Card title="Ma bibliothèque">
          <Select label="Ouverture" value={openingDetail!.name} onChange={setOpening} options={ops.map((o): [string, string] => [o.name, `${o.name} (${o.total})`])} />
          {openingDetail && <div className="mt-3 space-y-3">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Stat label="Code ECO" value={openingDetail.eco || '—'} info="Classification internationale des ouvertures." />
              <Stat label="V / N / D" value={`${openingDetail.win}/${openingDetail.draw}/${openingDetail.loss}`} />
              <Stat label="Victoires" value={fmt(openingDetail.winRate, ' %', 0)} />
              <Stat label="Précision" value={fmt(openingDetail.accuracy, ' %', 0)} hint={`${openingDetail.analyzed} analysées`} />
              <Stat label="Score Blancs" value={fmt(openingDetail.white, ' %', 0)} />
              <Stat label="Score Noirs" value={fmt(openingDetail.black, ' %', 0)} />
              <Stat label="Erreurs / partie" value={fmt(openingDetail.errorsPerGame)} hint={openingDetail.errorPhase ? `surtout : ${PHASE_FR[openingDetail.errorPhase as 'opening'].toLowerCase()}` : undefined} />
              <Stat label="Avantage perdu" value={openingDetail.lostAdvantage} hint="parties non gagnées" info="Parties analysées où tu as atteint 70 % de chances de gain sans gagner." />
            </div>
            <LineChart series={[{ name: 'Score cumulé', color: '#a78bfa', values: openingDetail.history.map((_, i, h) => (100 * h.slice(0, i + 1).reduce((t, g) => t + (g.result === 'win' ? 1 : g.result === 'draw' ? 0.5 : 0), 0)) / (i + 1)) }]} labels={openingDetail.history.map((g) => date(g.time))} min={0} max={100} unit=" %" />
          </div>}
        </Card>
      </>)}

      {tab === 'errors' && (noData || <>
        <h2 className="text-xl font-bold">Your weaknesses</h2>
        {!weak.length && <Empty mood="happy">Aucune faiblesse récurrente détectée avec assez d’exemples. Analyse plus de parties pour affiner.</Empty>}
        {weak.map((w) => (
          <Card key={w.key} title={w.title}>
            <ChessCoach mood="teacher" text={`${w.problem} Mesuré : ${w.hits} fois sur ${w.chances} coups concernés (${w.rate.toFixed(1)} %).`} />
            <p className="mt-2 text-sm text-electric">Exercice : {w.exercise}</p>
            <p className="mt-1 text-xs text-zinc-400">Évolution : {w.trend.older === null || w.trend.recent === null ? 'pas encore mesurable' : `${w.trend.older.toFixed(1)} % → ${w.trend.recent.toFixed(1)} % ${w.trend.recent < w.trend.older ? '(en progrès)' : '(à surveiller)'}`}</p>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">{w.examples.map((e) => <button key={e.gameId + e.ply} className="cursor-pointer text-left text-xs text-zinc-400" onClick={() => onOpen(e.gameId, e.ply)}><Board fen={e.fen} flipped={e.flipped} look={loadLook()} />{e.label}</button>)}</div>
          </Card>
        ))}
        <div className="grid gap-4 md:grid-cols-2">
          <Card title="Erreurs par phase" note="Part des coups classés erreur ou gaffe."><Bars unit=" %" rows={a.phases.map((p) => ({ label: `${PHASE_FR[p.phase]} (${p.n} coups)`, values: [{ value: p.errorRate, color: '#f43f5e' }] }))} /></Card>
          <Card title="Cases des erreurs" info="Cases d’arrivée de tes erreurs et gaffes."><Heatmap values={a.heat} /></Card>
        </div>
      </>)}

      {tab === 'performance' && <>
        <div className="grid gap-4 md:grid-cols-2">
          <Card title="Par cadence"><Bars max={100} unit=" %" rows={groupBy(games, (g) => g.timeClass).map(([k, gs]) => ({ label: `${CADENCE_FR[k] ?? k} · ${gs.length} parties`, values: [{ value: record(gs).winRate, color: '#22c55e', name: 'vict.' }, { value: summarize(analyzed.filter((x) => x.game.timeClass === k).flatMap(playerMoves)).accuracy, color: '#a78bfa', name: 'préc.' }] }))} /></Card>
          <Card title="Blancs contre Noirs"><Bars max={100} unit=" %" rows={(['w', 'b'] as const).map((c) => ({ label: `${c === 'w' ? 'Blancs' : 'Noirs'} · ${games.filter((g) => g.color === c).length} parties`, values: [{ value: record(games.filter((g) => g.color === c)).winRate, color: '#22c55e', name: 'vict.' }, { value: (c === 'w' ? a.white : a.black).accuracy, color: '#a78bfa', name: 'préc.' }] }))} /></Card>
        </div>
        {noData || <>
          <Card title="Par phase de jeu"><Bars max={100} unit=" %" rows={a.phases.map((p) => ({ label: PHASE_FR[p.phase], values: [{ value: p.accuracy, color: '#a78bfa', name: 'préc.' }, { value: p.optimalRate, color: '#22c55e', name: 'optimal' }] }))} /></Card>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <Stat label="Avantages convertis" value={fmt(a.conversion.rate, ' %', 0)} hint={`${a.conversion.n} parties`} info="Parties gagnées parmi celles où tu as atteint 80 % de chances de gain." />
            <Stat label="Parties sauvées" value={fmt(a.defence.rate, ' %', 0)} hint={`${a.defence.n} parties`} info="Nulles ou victoires après être tombé à 20 % ou moins." />
            <Stat label="Finales gagnées" value={fmt(a.endgame.rate, ' %', 0)} hint={`${a.endgame.n} finales`} />
            <Stat label="Mats manqués" value={a.missedMates} />
            <Stat label="Écart moyen" value={fmt(a.acpl, ' cp', 0)} info="Perte moyenne en centipions par coup (100 = un pion). Plus bas = mieux." />
            <Stat label="Erreurs en avantage" value={fmt(a.winningPositions.rate, ' %')} />
            <Stat label="Erreurs à égalité" value={fmt(a.equalPositions.rate, ' %')} />
            <Stat label="Coups rapides ratés" value={fmt(a.fast.errorRate, ' %')} hint={`sous 5 s · réfléchis : ${fmt(a.slow.errorRate, ' %')}`} />
          </div>
          <Card title="Régularité" info="Écart-type de ta précision : plus il est bas, plus tu es régulier." note={`Sur la sélection : écart-type ${fmt(stdev(acc.filter((x): x is number => x !== null)), ' pt')}. Les mois de moins de 3 parties analysées sont ignorés.`}>
            {months.length >= 2 ? <Bars max={100} unit=" %" rows={months.map((m, i) => ({ label: `${m.m} · ${m.n} parties · ±${m.sd.toFixed(1)}${i === 0 ? ' · meilleure période' : i === months.length - 1 ? ' · pire période' : ''}`, values: [{ value: m.avg, color: i === 0 ? '#22c55e' : i === months.length - 1 ? '#f43f5e' : '#a78bfa' }] }))} /> : <Empty>Il faut au moins deux mois avec 3 parties analysées.</Empty>}
          </Card>
        </>}
        {period !== 'all' && <p className="text-sm text-zinc-400">Victoires : {fmt(r.winRate, ' %')} · {delta(r.winRate, record(prevGames).winRate, ' pt')}<Info text="Comparaison avec la période de même durée juste avant." /></p>}
      </>}
    </div>
  );
}
