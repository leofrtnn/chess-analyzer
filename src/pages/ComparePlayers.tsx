/** Me against another Chess.com account, or against the opponents I actually met at my level. */
import { useEffect, useState } from 'react';
import { ApiError, fetchArchives, fetchMonth, fetchProfile, fetchStats, type Game, type Profile, type Stats } from '../api/chesscom';
import { Bars, Radar } from '../components/charts';
import { TimeChart } from '../components/TimeChart';
import { CADENCE_FR, Card, Empty, ErrorBox, Loading } from '../components/ui';
import { globalStats, type GlobalStats } from '../library/server';
import { buckets, startOf } from '../stats/series';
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

export function ComparePlayers({ username, games, analyzed, onAnalyze, busy, version }: { username: string; games: Game[]; analyzed: Analyzed[]; busy: boolean; version: number; onAnalyze: (games: Game[], owner: string) => Promise<void> }) {
  const [input, setInput] = useState('');
  const [other, setOther] = useState<Other | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [server, setServer] = useState<GlobalStats | null>(null);
  useEffect(() => { void globalStats().then(setServer); }, []);
  const reload = async (o: Other) => {
    const saved = await loadLibrary(o.name);
    const fps = new Map(saved.rows.map((r) => [r.game.id, r.fp]));
    setOther({ ...o, analyzed: o.games.flatMap((game): Analyzed[] => { const a = saved.results.get(fps.get(game.id) ?? ''); return a ? [{ game, analysis: a }] : []; }) });
  };
  // results of an analysis launched from here appear once it ends
  useEffect(() => { if (other && !busy) void reload(other); }, [busy, version]);

  const load = async () => {
    const name = input.trim();
    if (!name || name.toLowerCase() === username.toLowerCase()) { setError('Entre le pseudo d’un autre joueur.'); return; }
    setLoading(true); setError(''); setOther(null);
    try {
      const profile = await fetchProfile(name), stats = await fetchStats(name), archives = await fetchArchives(name);
      const list: Game[] = [];
      for (const url of archives.slice(0, 2)) list.push(...await fetchMonth(url, name));
      await reload({ name, profile, stats, games: list.sort((a, b) => b.endTime - a.endTime), analyzed: [] });
    } catch (e) { setError(e instanceof ApiError ? e.message : 'Chargement impossible.'); }
    finally { setLoading(false); }
  };

  const mine = measure(games, analyzed), theirs = other && measure(other.games, other.analyzed);
  // the opponents I met within 100 points of my rating: their moves in my analyzed games are real data about my level
  const rating = ratingOf(games);
  const peers = analyzed.filter((a) => rating !== null && Math.abs(a.game.opponentRating - rating) <= 100)
    .map((a): Analyzed => ({ analysis: a.analysis, game: { ...a.game, color: a.game.color === 'w' ? 'b' : 'w', result: a.game.result === 'win' ? 'loss' : a.game.result === 'loss' ? 'win' : 'draw' } }));
  const peer = measure(peers.map((p) => p.game), peers);
  const rows: [string, keyof ReturnType<typeof measure>, string, boolean][] = [
    ['Parties', 'games', '', true], ['Parties analysées', 'analyzed', '', true], ['Victoires', 'winRate', ' %', true], ['Précision', 'accuracy', ' %', true],
    ['Gaffes / partie', 'blunders', '', false], ['Erreurs / partie', 'mistakes', '', false], ['Précision ouverture', 'opening', ' %', true], ['Précision finale', 'endgame', ' %', true], ['Régularité (écart-type)', 'regularity', ' pt', false],
  ];
  const uneven = theirs && (Math.min(mine.analyzed, theirs.analyzed) < 10 || Math.max(mine.analyzed, theirs.analyzed) > 3 * Math.max(1, Math.min(mine.analyzed, theirs.analyzed)));

  const months = other ? (() => {
    const a = buckets(games, [], 'week').list, b = buckets(other.games, [], 'week').list;
    const times = [...new Set([...a, ...b].map((x) => x.time))].sort((x, y) => x - y);
    const last = (list: typeof a, t: number) => list.find((x) => x.time === startOf(t, 'week'))?.rows.filter((r) => r.game.rated).at(-1)?.game.rating ?? null;
    return times.map((t) => ({ label: new Date(t * 1000).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' }), mine: last(a, t), theirs: last(b, t) }));
  })() : [];
  const table = (second: ReturnType<typeof measure>, name: string) => (
    <table className="w-full text-sm tabular-nums">
      <thead><tr><th /><th className="max-w-28 truncate text-right">{username}</th><th className="max-w-28 truncate text-right">{name}</th><th className="text-right text-zinc-500">écart</th></tr></thead>
      <tbody>{rows.map(([label, k, unit, higher]) => {
        const a = mine[k], b = second[k], diff = a !== null && b !== null ? a - b : null;
        const count = k === 'games' || k === 'analyzed';
        return <tr key={k} className="border-t border-edge"><td className="py-1.5 text-zinc-400">{label}</td><td className="text-right">{fmt(a, unit, count ? 0 : 1)}</td><td className="text-right">{fmt(b, unit, count ? 0 : 1)}</td>
          <td className={`text-right ${diff === null || count || Math.abs(diff) < 0.05 ? 'text-zinc-500' : (diff > 0) === higher ? 'text-mint' : 'text-rose-300'}`}>{diff === null ? '—' : `${diff > 0 ? '+' : ''}${diff.toFixed(count ? 0 : 1)}`}</td></tr>;
      })}</tbody>
    </table>
  );
  const band = server && rating !== null ? server.bands.find((b) => b.band === (rating < 800 ? 'moins de 800' : rating < 1200 ? '800–1199' : rating < 1600 ? '1200–1599' : rating < 2000 ? '1600–1999' : '2000 et plus')) : undefined;

  return (
    <div className="space-y-4">
      <Card title="Comparer avec un joueur">
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void load(); }}>
          <input className="field flex-1" aria-label="Pseudo à comparer" placeholder="Pseudo Chess.com" value={input} onChange={(e) => setInput(e.target.value)} />
          <button className="btn btn-primary" disabled={loading}>Comparer</button>
        </form>
        {error && <div className="mt-2"><ErrorBox>{error}</ErrorBox></div>}
        {loading && <Loading label="Je vais chercher ses parties…" />}
      </Card>

      {other && theirs && <>
        <Card title={`${username} face à ${other.name}`} note={`Ses 2 derniers mois (${other.games.length} parties) · tes parties chargées (${games.length}). Précision et erreurs : parties analysées par NeuilleChess uniquement.`}>
          <div className="mb-3 flex flex-wrap gap-2">
            {(['chess_bullet', 'chess_blitz', 'chess_rapid'] as const).map((k) => <span key={k} className="rounded-lg bg-raised px-2 py-1 text-xs">{CADENCE_FR[k.slice(6)]} : <b>{other.stats[k]?.last?.rating ?? '—'}</b> (record {other.stats[k]?.best?.rating ?? '—'})</span>)}
          </div>
          {theirs.analyzed < 20 && <button className="btn btn-primary mb-3" disabled={busy} onClick={() => void onAnalyze(other.games.filter((g) => !other.analyzed.some((a) => a.game.id === g.id)).slice(0, 20 - theirs.analyzed), other.name)}>{busy ? 'Analyse en cours…' : 'Analyser ses 20 dernières parties (rapide)'}</button>}
          {uneven && <p className="mb-2 text-sm text-amber-300">Échantillons faibles ou très différents ({mine.analyzed} contre {theirs.analyzed} parties analysées) : à prendre avec prudence.</p>}
          {table(theirs, other.name)}
        </Card>
        <div className="grid gap-4 md:grid-cols-2">
          <Card title="Style de jeu" note="Violet : toi. Bleu pointillé : l’autre joueur. « ? » : pas assez de données."><Radar axes={style(analyzed).dims.map((d) => ({ label: d.label, value: d.score }))} other={style(other.analyzed).dims.map((d) => d.score)} /></Card>
          <Card title="Par cadence (victoires)"><Bars max={100} unit=" %" rows={[...new Set([...games, ...other.games].map((g) => g.timeClass))].map((c) => ({ label: `${CADENCE_FR[c] ?? c} · ${games.filter((g) => g.timeClass === c).length} contre ${other.games.filter((g) => g.timeClass === c).length} parties`, values: [{ value: record(games.filter((g) => g.timeClass === c)).winRate, color: '#a78bfa', name: 'toi' }, { value: record(other.games.filter((g) => g.timeClass === c)).winRate, color: '#38bdf8', name: 'lui' }] }))} /></Card>
        </div>
        <Card title="Rating dans le temps" note="Dernier classement de chaque semaine, toutes cadences de la cadence jouée en dernier.">
          <TimeChart name="Rating comparé" points={months.map((m) => ({ label: m.label, value: m.mine }))} second={{ name: other.name, color: '#38bdf8', values: months.map((m) => m.theirs) }} />
        </Card>
        <Card title="Ses ouvertures les plus jouées"><Bars max={100} unit=" %" rows={openings(other.games, other.analyzed).slice(0, 5).map((o) => ({ label: `${o.name} · ${o.total} parties`, values: [{ value: o.score, color: '#38bdf8', name: 'lui' }, { value: openings(games, []).find((x) => x.name === o.name)?.score ?? null, color: '#a78bfa', name: 'toi' }] }))} /></Card>
      </>}

      <Card title="Joueurs de ton niveau" note={rating === null ? undefined : `Tes adversaires classés à ${rating} ± 100 dans tes parties analysées (${peers.length}). Ce sont leurs coups contre toi, pas une moyenne de tous les joueurs.`}>
        {peers.length < 5 ? <Empty>Il faut au moins 5 parties analysées contre des joueurs de ton niveau ({peers.length} pour l’instant).</Empty> : table({ ...peer }, 'Ton niveau')}
      </Card>
      <Card title="Moyennes de la base NeuilleChess">
        {!server ? <Empty>La base commune n’est pas en ligne : pas de moyenne par niveau ni globale à afficher pour l’instant.</Empty> : (
          <ul className="space-y-1 text-sm">
            <li>Toute la base : précision {fmt(server.accuracy, ' %')}, {fmt(server.blundersPerGame)} gaffe(s) par partie ({server.accuracyGames} parties-joueur). Toi : {fmt(mine.accuracy, ' %')}, {fmt(mine.blunders)}.</li>
            {band && <li>Ton groupe ({band.band}) : précision {fmt(band.accuracy, ' %')}, {fmt(band.blundersPerGame)} gaffe(s) par partie ({band.games} parties-joueur).</li>}
          </ul>
        )}
      </Card>
    </div>
  );
}
