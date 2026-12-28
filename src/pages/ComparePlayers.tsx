/** Me against another Chess.com account, or against the opponents I actually met at my level. */
import { useEffect, useState } from 'react';
import { ApiError, fetchArchives, fetchMonth, fetchProfile, fetchStats, type Game, type Profile, type Stats } from '../api/chesscom';
import { Bars, Radar } from '../components/charts';
import { CADENCE_FR, Card, Empty, ErrorBox, Loading } from '../components/ui';
import { globalStats, type GlobalStats } from '../library/server';
import { startOf } from '../stats/series';
import { accuracy, fmt, groupBy, mean, openings, playerMoves, record, summarize, type Analyzed } from '../stats/stats';
import { stdev, style } from '../stats/style';
import { loadLibrary } from '../storage/db';

interface Other { name: string; profile: Profile; stats: Stats; games: Game[]; analyzed: Analyzed[]; }

function measure(games: Game[], analyzed: Analyzed[]) {
  const moves = analyzed.flatMap(playerMoves), s = summarize(moves);
  const acc = analyzed.map((a) => accuracy(playerMoves(a))).filter((x): x is number => x !== null);
  const per = (n: number) => (analyzed.length ? n / analyzed.length : null);
  return { games: games.length, analyzed: analyzed.length, winRate: record(games).winRate, accuracy: mean(acc), blunders: per(s.counts.blunder), mistakes: per(s.counts.mistake),
    opening: accuracy(moves.filter((m) => m.phase === 'opening')), endgame: accuracy(moves.filter((m) => m.phase === 'endgame')), regularity: acc.length >= 3 ? stdev(acc) : null };
}
const ratingOf = (games: Game[]) => { const main = groupBy(games.filter((g) => g.rated), (g) => g.timeClass)[0]; return main ? [...main[1]].sort((a, b) => b.endTime - a.endTime)[0].rating : null; };

/** One colour per player, in the order they were added; the first is always you. */
export const PALETTE = ['#a78bfa', '#38bdf8', '#f59e0b', '#34d399', '#fb7185', '#f472b6', '#facc15', '#2dd4bf', '#c084fc', '#60a5fa'];
const colorOf = (i: number) => PALETTE[i % PALETTE.length];
type Measure = ReturnType<typeof measure>;
const ROWS: [string, keyof Measure, string, boolean][] = [
  ['Parties', 'games', '', true], ['Parties analysées', 'analyzed', '', true], ['Victoires', 'winRate', ' %', true], ['Précision', 'accuracy', ' %', true],
  ['Gaffes / partie', 'blunders', '', false], ['Erreurs / partie', 'mistakes', '', false], ['Précision ouverture', 'opening', ' %', true], ['Précision finale', 'endgame', ' %', true], ['Régularité (écart-type)', 'regularity', ' pt', false],
];
const listKey = (me: string) => `compare|${me.toLowerCase()}`;
const readNames = (me: string): string[] => { try { const v = JSON.parse(localStorage.getItem(listKey(me)) ?? '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; } };
const writeNames = (me: string, names: string[]) => { try { localStorage.setItem(listKey(me), JSON.stringify(names)); } catch { /* private mode */ } };

/** Rating of several players over time: last rating of each week, one line per player. */
function RatingLines({ series }: { series: { name: string; color: string; points: { time: number; rating: number }[] }[] }) {
  const all = series.flatMap((s) => s.points);
  if (all.length < 2) return <Empty>Pas assez de parties classées.</Empty>;
  const t0 = Math.min(...all.map((p) => p.time)), t1 = Math.max(...all.map((p) => p.time)), lo = Math.min(...all.map((p) => p.rating)), hi = Math.max(...all.map((p) => p.rating));
  const W = 640, H = 220, x = (t: number) => 40 + ((t - t0) / Math.max(1, t1 - t0)) * (W - 50), y = (r: number) => 10 + (1 - (r - lo) / Math.max(1, hi - lo)) * (H - 30);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={series.map((s) => `${s.name} ${s.points.at(-1)?.rating ?? '—'}`).join(', ')}>
      {[lo, Math.round((lo + hi) / 2), hi].map((r) => <g key={r}><line x1={40} x2={W - 10} y1={y(r)} y2={y(r)} stroke="#2c3044" /><text x={4} y={y(r) + 4} fontSize="11" fill="#a1a1aa">{r}</text></g>)}
      {series.map((s) => s.points.length > 0 && <polyline key={s.name} points={s.points.map((p) => `${x(p.time)},${y(p.rating)}`).join(' ')} fill="none" stroke={s.color} strokeWidth="2.2" strokeLinejoin="round"><title>{s.name}</title></polyline>)}
    </svg>
  );
}
const weekly = (games: Game[]) => {
  const main = groupBy(games.filter((g) => g.rated && g.rating > 0), (g) => g.timeClass)[0]?.[1] ?? [];
  const byWeek = new Map<number, { time: number; rating: number }>();
  for (const g of [...main].sort((a, b) => a.endTime - b.endTime)) byWeek.set(startOf(g.endTime, 'week'), { time: g.endTime, rating: g.rating });
  return [...byWeek.values()];
};

/**
 * Me against as many Chess.com players as I want: 1 vs 2 vs 3 vs 4… Each column is one player; the best value of each
 * row is marked. Players are loaded one after the other (Chess.com asks for serial requests) and the list is kept.
 */
export function ComparePlayers({ username, games, analyzed, onAnalyze, busy, version }: { username: string; games: Game[]; analyzed: Analyzed[]; busy: boolean; version: number; onAnalyze: (games: Game[], owner: string) => Promise<void> }) {
  const [input, setInput] = useState('');
  const [others, setOthers] = useState<Other[]>([]);
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [server, setServer] = useState<GlobalStats | null>(null);
  useEffect(() => { void globalStats().then(setServer); }, []);
  const withAnalyses = async (o: Other): Promise<Other> => {
    const saved = await loadLibrary(o.name);
    const fps = new Map(saved.rows.map((r) => [r.game.id, r.fp]));
    return { ...o, analyzed: o.games.flatMap((game): Analyzed[] => { const a = saved.results.get(fps.get(game.id) ?? ''); return a ? [{ game, analysis: a }] : []; }) };
  };
  // results of an analysis launched from here appear once it ends
  useEffect(() => { if (others.length && !busy) void Promise.all(others.map(withAnalyses)).then(setOthers); }, [busy, version]);

  const fetchPlayer = async (name: string): Promise<Other> => {
    const profile = await fetchProfile(name), stats = await fetchStats(name), archives = await fetchArchives(name);
    const list: Game[] = [];
    for (const url of archives.slice(0, 2)) list.push(...await fetchMonth(url, name));
    return withAnalyses({ name, profile, stats, games: list.sort((a, b) => b.endTime - a.endTime), analyzed: [] });
  };
  const add = async (raw: string[], save = true) => {
    const have = new Set([username, ...others.map((o) => o.name)].map((n) => n.toLowerCase()));
    const names = [...new Set(raw.map((n) => n.trim()).filter(Boolean))].filter((n) => !have.has(n.toLowerCase()));
    if (!names.length) { if (raw.length) setError('Ces joueurs sont déjà dans la comparaison.'); return; }
    setError('');
    const failed: string[] = [];
    // one after the other: Chess.com asks for serial requests
    for (const name of names) {
      setLoading(name);
      try { const o = await fetchPlayer(name); setOthers((old) => { const next = [...old, o]; if (save) writeNames(username, next.map((x) => x.name)); return next; }); }
      catch (e) { failed.push(`${name} : ${e instanceof ApiError ? e.message : 'chargement impossible'}`); }
    }
    setLoading(null);
    if (failed.length) setError(failed.join(' · '));
  };
  // the players compared last time come back
  useEffect(() => { setOthers([]); const saved = readNames(username); if (saved.length) void add(saved, false); }, [username]);
  const remove = (name: string) => setOthers((old) => { const next = old.filter((o) => o.name !== name); writeNames(username, next.map((x) => x.name)); return next; });

  const players = [{ name: username, games, analyzed, stats: null as Stats | null }, ...others.map((o) => ({ name: o.name, games: o.games, analyzed: o.analyzed, stats: o.stats }))];
  const measures = players.map((p) => measure(p.games, p.analyzed));
  const rating = ratingOf(games);
  const peers = analyzed.filter((a) => rating !== null && Math.abs(a.game.opponentRating - rating) <= 100)
    .map((a): Analyzed => ({ analysis: a.analysis, game: { ...a.game, color: a.game.color === 'w' ? 'b' : 'w', result: a.game.result === 'win' ? 'loss' : a.game.result === 'loss' ? 'win' : 'draw' } }));
  const peer = measure(peers.map((p) => p.game), peers);
  const weak = measures.filter((m, i) => i > 0 && m.analyzed < 10).length;
  const cadences = [...new Set(players.flatMap((p) => p.games.map((g) => g.timeClass)))];
  const opNames = [...new Set(players.flatMap((p) => openings(p.games, []).sort((a, b) => b.total - a.total).slice(0, 3).map((o) => o.name)))].slice(0, 8);
  const band = server && rating !== null ? server.bands.find((b) => b.band === (rating < 800 ? 'moins de 800' : rating < 1200 ? '800–1199' : rating < 1600 ? '1200–1599' : rating < 2000 ? '1600–1999' : '2000 et plus')) : undefined;
  const cell = (v: number | null, unit: string, count: boolean) => fmt(v, unit, count ? 0 : 1);

  return (
    <div className="space-y-4">
      <Card title="Comparer des joueurs" note="Ajoutez autant de joueurs que vous voulez : 1 contre 2 contre 3 contre 4… Les deux derniers mois de chacun sont chargés depuis Chess.com.">
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void add(input.split(/[\s,;]+/)); setInput(''); }}>
          <input className="field flex-1" aria-label="Pseudos à comparer" placeholder="Un ou plusieurs pseudos, séparés par des virgules" value={input} onChange={(e) => setInput(e.target.value)} />
          <button className="btn btn-primary" disabled={!!loading || !input.trim()}>Ajouter</button>
        </form>
        <ul className="mt-3 flex flex-wrap gap-2" aria-label="Joueurs comparés">
          {players.map((p, i) => (
            <li key={p.name} className="flex items-center gap-1.5 rounded-full border border-edge py-1 pl-2 pr-1 text-sm" data-player={p.name}>
              <i className="size-3 rounded-full" style={{ background: colorOf(i) }} /><b>{p.name}</b>{i === 0 && <span className="text-xs text-zinc-500">(vous)</span>}
              {i > 0 && <button className="rounded-full px-1.5 text-zinc-400 hover:text-white" aria-label={`Retirer ${p.name}`} onClick={() => remove(p.name)}>×</button>}
            </li>
          ))}
        </ul>
        {error && <div className="mt-2"><ErrorBox>{error}</ErrorBox></div>}
        {loading && <Loading label={`Je vais chercher les parties de ${loading}…`} />}
      </Card>

      {others.length > 0 && <>
        <Card title={players.map((p) => p.name).join(' contre ')} note="Précision et erreurs : parties analysées par NeuilleChess uniquement. En couleur : le meilleur de chaque ligne.">
          {weak > 0 && <p className="mb-2 text-sm text-amber-300">{weak} joueur{weak > 1 ? 's ont' : ' a'} moins de 10 parties analysées : leurs chiffres de précision et d’erreurs sont fragiles.</p>}
          <div className="overflow-x-auto">
            <table className="w-full min-w-max text-sm tabular-nums" aria-label="Comparaison des joueurs">
              <thead><tr><th className="sticky left-0 bg-panel" />{players.map((p, i) => <th key={p.name} className="px-2 text-right"><span className="inline-flex items-center gap-1"><i className="size-2.5 rounded-full" style={{ background: colorOf(i) }} />{p.name}</span></th>)}</tr></thead>
              <tbody>
                {ROWS.map(([label, k, unit, higher]) => {
                  const v = measures.map((m) => m[k]), count = k === 'games' || k === 'analyzed';
                  const known = v.filter((x): x is number => x !== null), best = known.length > 1 && !count ? (higher ? Math.max(...known) : Math.min(...known)) : null;
                  return <tr key={k} className="border-t border-edge"><td className="sticky left-0 bg-panel py-1.5 pr-3 text-zinc-400">{label}</td>
                    {v.map((x, i) => <td key={i} className={`px-2 text-right ${best !== null && x === best ? 'font-bold' : ''}`} style={best !== null && x === best ? { color: colorOf(i) } : undefined}>{cell(x, unit, count)}</td>)}</tr>;
                })}
                {(['chess_bullet', 'chess_blitz', 'chess_rapid'] as const).map((k) => (
                  <tr key={k} className="border-t border-edge"><td className="sticky left-0 bg-panel py-1.5 pr-3 text-zinc-400">Classement {CADENCE_FR[k.slice(6)]?.toLowerCase()}</td>
                    {players.map((p, i) => <td key={i} className="px-2 text-right">{i === 0 ? ratingOf(games.filter((g) => g.timeClass === k.slice(6))) ?? '—' : p.stats?.[k]?.last?.rating ?? '—'}</td>)}</tr>
                ))}
                <tr className="border-t border-edge"><td className="sticky left-0 bg-panel py-1.5 pr-3 text-zinc-400" />{players.slice(1).length ? [<td key="me" />, ...others.map((o, i) => <td key={o.name} className="px-2 text-right">{measures[i + 1].analyzed < 20 && <button className="btn !px-2 !py-0.5 !text-xs" disabled={busy} onClick={() => void onAnalyze(o.games.filter((g) => !o.analyzed.some((a) => a.game.id === g.id)).slice(0, 20 - measures[i + 1].analyzed), o.name)}>{busy ? 'Analyse…' : 'Analyser 20 parties'}</button>}</td>)] : null}</tr>
              </tbody>
            </table>
          </div>
        </Card>
        <div className="grid gap-4 md:grid-cols-2">
          <Card title="Style de jeu" note="Une forme par joueur, dans sa couleur. « ? » : pas assez de données pour vous.">
            <Radar axes={style(analyzed).dims.map((d) => ({ label: d.label, value: d.score }))} others={others.map((o, i) => ({ name: o.name, color: colorOf(i + 1), values: style(o.analyzed).dims.map((d) => d.score) }))} />
          </Card>
          <Card title="Victoires par cadence">
            <Bars max={100} unit=" %" rows={cadences.map((c) => ({ label: `${CADENCE_FR[c] ?? c}, ${players.map((p) => p.games.filter((g) => g.timeClass === c).length).join(' / ')} parties`, values: players.map((p, i) => ({ value: record(p.games.filter((g) => g.timeClass === c)).winRate, color: colorOf(i), name: p.name })) }))} />
          </Card>
        </div>
        <Card title="Classement dans le temps" note="Dernier classement de chaque semaine, dans la cadence la plus jouée de chacun.">
          <RatingLines series={players.map((p, i) => ({ name: p.name, color: colorOf(i), points: weekly(p.games) }))} />
        </Card>
        <Card title="Ouvertures (score)" note="Les ouvertures les plus jouées par chacun ; un tiret : jamais jouée sur la période.">
          <div className="overflow-x-auto">
            <table className="w-full min-w-max text-sm tabular-nums"><tbody>{opNames.map((n) => <tr key={n} className="border-t border-edge"><td className="sticky left-0 bg-panel py-1 pr-3">{n}</td>{players.map((p, i) => { const o = openings(p.games, []).find((x) => x.name === n); return <td key={i} className="px-2 text-right" style={{ color: o ? colorOf(i) : undefined }}>{o ? `${fmt(o.score, ' %', 0)} (${o.total})` : '—'}</td>; })}</tr>)}</tbody></table>
          </div>
        </Card>
      </>}

      <Card title="Joueurs de ton niveau" note={rating === null ? undefined : `Tes adversaires classés à ${rating} ± 100 dans tes parties analysées (${peers.length}). Ce sont leurs coups contre toi, pas une moyenne de tous les joueurs.`}>
        {peers.length < 5 ? <Empty>Il faut au moins 5 parties analysées contre des joueurs de ton niveau ({peers.length} pour l’instant).</Empty> : (
          <table className="w-full text-sm tabular-nums"><thead><tr><th /><th className="text-right">{username}</th><th className="text-right">Ton niveau</th></tr></thead>
            <tbody>{ROWS.map(([label, k, unit]) => <tr key={k} className="border-t border-edge"><td className="py-1.5 text-zinc-400">{label}</td><td className="text-right">{cell(measures[0][k], unit, k === 'games' || k === 'analyzed')}</td><td className="text-right">{cell(peer[k], unit, k === 'games' || k === 'analyzed')}</td></tr>)}</tbody></table>
        )}
      </Card>
      <Card title="Moyennes de la base NeuilleChess">
        {!server ? <Empty>La base commune n’est pas en ligne : pas de moyenne par niveau ni globale à afficher pour l’instant.</Empty> : (
          <ul className="space-y-1 text-sm">
            <li>Toute la base : précision {fmt(server.accuracy, ' %')}, {fmt(server.blundersPerGame)} gaffe(s) par partie ({server.accuracyGames} parties-joueur). Toi : {fmt(measures[0].accuracy, ' %')}, {fmt(measures[0].blunders)}.</li>
            {band && <li>Ton groupe ({band.band}) : précision {fmt(band.accuracy, ' %')}, {fmt(band.blundersPerGame)} gaffe(s) par partie ({band.games} parties-joueur).</li>}
          </ul>
        )}
      </Card>
    </div>
  );
}
