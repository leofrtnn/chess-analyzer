import { useEffect, useState } from 'react';
import { Bars, Donut } from '../components/charts';
import { Card, Empty, Loading, Stat } from '../components/ui';
import { globalStats, type GlobalStats } from '../library/server';
import { accuracy, fmt, playerMoves, record, type Analyzed } from '../stats/stats';
import type { Game } from '../api/chesscom';

/** Figures over every game in the central database. Kept apart from personal figures. */
export function Global({ username, games, analyzed }: { username: string; games: Game[]; analyzed: Analyzed[] }) {
  const [data, setData] = useState<GlobalStats | null | undefined>(undefined);
  useEffect(() => { void globalStats().then(setData); }, []);
  if (data === undefined) return <Loading label="Je consulte la base commune…" />;
  if (!data) return (
    <Card title="Statistiques globales">
      <Empty>La base commune n’est pas encore en ligne. Elle a besoin du serveur NeuilleChess (dossier server/ du dépôt) : aucun chiffre global n’est affiché tant qu’il ne tourne pas. Tes statistiques personnelles restent dans ton profil.</Empty>
    </Card>
  );
  const note = `Base commune, toutes les périodes · ${data.analyzed} parties analysées · mis à jour le ${new Date(data.updatedAt).toLocaleString('fr-FR')}.`;
  const mine = analyzed.map((a) => accuracy(playerMoves(a))).filter((x): x is number => x !== null);
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-black">Statistiques globales</h1>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Stat label="Parties importées" value={data.games} />
        <Stat label="Parties analysées" value={data.analyzed} />
        <Stat label="En attente" value={data.queued} />
        <Stat label="Positions analysées" value={data.positions} />
      </div>
      {data.analyzed < 30 && <p className="text-sm text-amber-300">Base encore petite : ces chiffres ne sont pas des tendances fiables.</p>}
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Répartition des résultats" note={note}><Donut center={`${data.results.white + data.results.black + data.results.draw}`} parts={[{ label: 'Blancs gagnent', value: data.results.white, color: '#e4e4e7' }, { label: 'Nulles', value: data.results.draw, color: '#64748b' }, { label: 'Noirs gagnent', value: data.results.black, color: '#8b5cf6' }]} /></Card>
        <Card title="Ouvertures les plus jouées" note={note}><Bars rows={data.openings.map((o) => ({ label: `${o.name} · ${o.games} parties (Blancs ${o.white} · nulles ${o.draw} · Noirs ${o.black})`, values: [{ value: o.games, color: '#a78bfa' }] }))} /></Card>
        <Card title="Selon le classement" note={`Un joueur par partie et par couleur. ${note}`}><Bars max={100} unit=" %" rows={data.bands.map((b) => ({ label: `${b.band} · ${b.games} parties-joueur · ${fmt(b.blundersPerGame)} gaffe(s)/partie`, values: [{ value: b.accuracy, color: '#34d399', name: 'préc.' }] }))} /></Card>
        <Card title={`${username || 'Toi'} face à la base`} note="Précision NeuilleChess, pas celle de Chess.com.">
          {!mine.length ? <Empty>Ouvre ton profil et analyse des parties pour comparer.</Empty> : <Bars max={100} unit=" %" rows={[
            { label: `Précision (toi : ${mine.length} parties ; base : ${data.accuracyGames} parties-joueur)`, values: [{ value: mine.reduce((a, b) => a + b, 0) / mine.length, color: '#a78bfa', name: 'toi' }, { value: data.accuracy, color: '#64748b', name: 'base' }] },
            { label: `Victoires (toi : ${record(games).total} parties)`, values: [{ value: record(games).winRate, color: '#22c55e', name: 'toi' }] },
          ]} />}
        </Card>
      </div>
    </div>
  );
}
