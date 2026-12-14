import { useEffect, useMemo, useState } from 'react';
import type { DepthKey } from '../analysis/analyze';
import type { Game } from '../api/chesscom';
import { Insights } from '../components/Insights';
import { LinkImport, type Linked } from '../components/LinkImport';
import { Mascot, type Mood } from '../components/Mascot';
import { Stat } from '../components/ui';
import { accuracy, aggregate, fmt, mean, playerMoves, type Analyzed } from '../stats/stats';
import { loadLibrary, readList } from '../storage/db';
import { exercises, THEME_FR } from '../stats/training';
import { dayOf, readDays, streakOf } from '../stats/week';

const FEATURES: [Mood, string, string][] = [
  ['teacher', 'Comprendre chaque coup', 'Neuille explique pourquoi un coup est bon ou mauvais, à partir des lignes de Stockfish.'],
  ['focused', 'Une vraie revue de partie', 'Échiquier, flèches, moments clés et navigation d’erreur en erreur.'],
  ['proud', 'Voir ta progression', 'Style de jeu, ouvertures, faiblesses et objectifs, calculés sur tes parties.'],
];

const STEPS: [Mood, string, string][] = [
  ['happy', 'Salut, moi c’est Neuille !', 'Je suis ton coach. Donne-moi ton pseudo Chess.com : aucun compte à créer.'],
  ['focused', 'Choisis des parties', 'Stockfish les analyse sur ton appareil. Commence par le mode Rapide si tu es sur téléphone.'],
  ['teacher', 'Comprends et progresse', 'Ouvre une revue, touche « Pourquoi ? », puis suis tes faiblesses dans ton profil.'],
];

function Onboarding() {
  const [step, setStep] = useState(() => { try { return localStorage.getItem('onboarded') ? -1 : 0; } catch { return -1; } });
  if (step < 0) return null;
  const [mood, title, text] = STEPS[step];
  const close = () => { setStep(-1); try { localStorage.setItem('onboarded', '1'); } catch { /* ignore */ } };
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="card w-full max-w-sm text-center">
        <div key={step} className="pop flex justify-center"><Mascot mood={mood} size={140} /></div>
        <h2 className="text-xl font-bold">{title}</h2>
        <p className="mt-2 text-sm text-zinc-400">{text}</p>
        <div className="mt-4 flex justify-between"><button className="btn" onClick={close}>Passer</button><button className="btn btn-primary" onClick={() => (step === STEPS.length - 1 ? close() : setStep(step + 1))}>{step === STEPS.length - 1 ? 'C’est parti' : 'Suivant'}</button></div>
      </div>
    </div>
  );
}

const mean10 = (l: Analyzed[]) => mean(l.map((a) => accuracy(playerMoves(a))).filter((x): x is number => x !== null));

/** What you have on this device about your own games. */
function MyDay({ me, onOpen }: { me: string; onOpen: (owner: string, id: string, ply?: number) => void }) {
  const [data, setData] = useState<{ games: Game[]; analyzed: Analyzed[] } | null>(null);
  useEffect(() => {
    let live = true;
    void loadLibrary(me).then(({ rows, results }) => {
      if (!live) return;
      const sorted = [...rows].sort((a, b) => b.game.endTime - a.game.endTime);
      setData({ games: sorted.map((r) => r.game), analyzed: sorted.flatMap((r) => { const analysis = results.get(r.fp); return analysis ? [{ game: r.game, analysis }] : []; }) });
    });
    return () => { live = false; };
  }, [me]);
  const stats = useMemo(() => {
    if (!data) return null;
    const recent = data.analyzed.slice(0, 10), before = data.analyzed.slice(10, 20), last = data.games.slice(0, 20);
    return { now: mean10(recent), past: before.length >= 5 ? mean10(before) : null, n: recent.length,
      wins: last.length ? Math.round((100 * last.filter((g) => g.result === 'win').length) / last.length) : null, of: last.length,
      blunders: recent.length ? aggregate(recent).counts.blunder / recent.length : null };
  }, [data]);
  if (!data || !stats) return null;
  const synced = Number(localStorage.getItem(`synced|${me.toLowerCase()}`));
  const games = `#/${encodeURIComponent(me)}/games`;
  // the same position all day, a different one tomorrow
  const pool = exercises(data.analyzed), today = dayOf(Date.now());
  const puzzle = pool.length ? pool[today % pool.length] : undefined, streak = streakOf(readDays(), today);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <h2 className="text-xl font-bold">Salut {me}</h2>
        <a className="text-zinc-400" href={games}>{synced ? `Synchronisé avec Chess.com le ${new Date(synced).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}` : 'Pas encore synchronisé'} · actualiser ›</a>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Stat label="Précision récente" value={fmt(stats.now, ' %', 0)} hint={stats.past !== null && stats.now !== null ? `${stats.now >= stats.past ? '▲ +' : '▼ '}${(stats.now - stats.past).toFixed(1)} vs avant` : `${stats.n} partie(s) analysée(s)`} />
        <Stat label="Victoires" value={stats.wins === null ? '—' : `${stats.wins} %`} hint={`${stats.of} dernières`} />
        <Stat label="Gaffes / partie" value={fmt(stats.blunders)} hint={`${stats.n} analysée(s)`} />
      </div>
      {puzzle && (
        <a className="card flex items-center gap-3 !p-3 hover:!border-gold" href={`#/${encodeURIComponent(me)}/training`} onClick={() => { try { sessionStorage.setItem('dailyPuzzle', puzzle.id); } catch { /* ignore */ } }}>
          <span className="text-3xl" aria-hidden="true">🧠</span>
          <span className="mr-auto"><b>Puzzle du jour</b><span className="block text-sm text-zinc-400">{THEME_FR[puzzle.kind]} · tiré de ta partie contre {puzzle.opponent}</span></span>
          {streak > 0 && <span className="font-bold text-gold" title="Jours d’entraînement d’affilée">🔥 {streak} j</span>}
        </a>
      )}
      <Insights games={data.games} analyzed={data.analyzed} onOpen={(id, ply) => onOpen(me, id, ply)} />
      {data.analyzed.length > 0 && (
        <section>
          <h2 className="mb-2 font-semibold">Dernières parties analysées</h2>
          <div className="grid gap-2 sm:grid-cols-2">{data.analyzed.slice(0, 4).map((a) => <button key={a.game.id} className="btn flex justify-between gap-2 text-left" onClick={() => onOpen(me, a.game.id)}><span className="truncate"><i className="mr-2 inline-block size-2 rounded-full" style={{ background: a.game.result === 'win' ? '#34d399' : a.game.result === 'loss' ? '#fb7185' : '#8b87a3' }} />vs {a.game.opponent}</span><span className="text-zinc-500">{new Date(a.game.endTime * 1000).toLocaleDateString('fr-FR')}</span></button>)}</div>
        </section>
      )}
      <div className="grid gap-2 sm:grid-cols-3">
        <a className="btn btn-primary !py-3 text-center" href={`#/${encodeURIComponent(me)}/training`}>M’entraîner</a>
        <a className="btn !py-3 text-center" href={games}>Mes parties</a>
        <a className="btn !py-3 text-center" href={`#/${encodeURIComponent(me)}/progress`}>Ma progression</a>
      </div>
    </div>
  );
}

export function Home({ me, busy, onSearch, onImport, onOpen }: {
  me: string; busy: boolean; onSearch: (u: string) => void; onImport: (list: Linked[], depth?: DepthKey) => Promise<void>; onOpen: (owner: string, id: string, ply?: number) => void;
}) {
  const [name, setName] = useState('');
  const recent = readList('recent'), favorites = readList('favorites');
  return (
    <div className="space-y-8">
      <Onboarding />
      <div className="grid items-start gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="rise space-y-4">
          <h1 className="text-3xl font-black tracking-tight sm:text-5xl">Comprends chaque coup.</h1>
          <a href="#/@retro" className="btn btn-primary block !py-3 text-center !text-base">↺ RetroChess : reconstruis une position</a>
          <LinkImport me={me} busy={busy} onImport={onImport} onOpen={(o, g) => onOpen(o, g.id)} />
          <form className="card" onSubmit={(e) => { e.preventDefault(); if (name.trim()) onSearch(name.trim()); }}>
            <h2 className="mb-2 font-semibold">Toutes tes parties Chess.com</h2>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input className="field flex-1" placeholder="Pseudo Chess.com" aria-label="Pseudo Chess.com" autoCapitalize="none" autoCorrect="off" value={name} onChange={(e) => setName(e.target.value)} />
              <button className="btn btn-primary" disabled={!name.trim()}>Voir mes parties</button>
            </div>
            {([['★ Favoris', favorites], ['Récents', recent]] as const).map(([label, list]) => list.length > 0 && (
              <div key={label} className="mt-3 flex flex-wrap items-center gap-2 text-xs text-zinc-500">{label}
                {list.map((u) => <button type="button" key={u} className="btn !py-1 !text-xs" onClick={() => onSearch(u)}>{u}</button>)}
              </div>
            ))}
          </form>
        </div>
        <img src="brand/hero.webp" alt="Neuille accoudé devant ses pièces" className="mx-auto w-3/5 lg:w-full" />
      </div>
      {me ? <MyDay me={me} onOpen={onOpen} /> : <div className="grid gap-6 sm:grid-cols-3">{FEATURES.map(([mood, t, d]) => <div key={t} className="text-center"><div className="flex justify-center"><Mascot mood={mood} size={96} /></div><h3 className="font-semibold">{t}</h3><p className="mt-1 text-sm text-zinc-400">{d}</p></div>)}</div>}
    </div>
  );
}
