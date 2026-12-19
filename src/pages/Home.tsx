import { InstallCard } from '../components/AppBanner';
import { useEffect, useMemo, useState } from 'react';
import type { Game } from '../api/chesscom';
import { Mascot, type Mood } from '../components/Mascot';
import { Stat } from '../components/ui';
import { accuracy, aggregate, fmt, mean, playerMoves, type Analyzed } from '../stats/stats';
import { loadLibrary, readList } from '../storage/db';
import { exercises, THEME_FR } from '../stats/training';
import { dayOf, readDays, streakOf } from '../stats/week';

const STEPS: [Mood, string, string][] = [
  ['happy', 'Salut, moi c’est Neuille !', 'Je suis ton coach. Donne-moi ton pseudo Chess.com : aucun compte à créer.'],
  ['analysis', 'Analyse tout d’un coup', 'Stockfish analyse toutes tes parties sur ton appareil, en profondeur.'],
  ['proud', 'Découvre ton profil', 'Ton style, tes forces, tes faiblesses et ton évolution, calculés sur tes vraies parties.'],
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
  const u = encodeURIComponent(me);
  const left = data.games.length - data.analyzed.length;
  const tiles: [string, string, string, Mood][] = [
    [`#/${u}/analyze`, 'Analyser', left ? `${left} partie${left > 1 ? 's' : ''} à analyser` : 'Tout est analysé', left ? 'analysis' : 'proud'],
    [games, 'Mes parties', `${data.games.length} sur cet appareil`, 'focused'],
    [`#/${u}/profile`, 'Mon profil', `${data.analyzed.length} parties analysées`, 'celebrate'],
    ['#/@retro', 'RetroChess', 'Reconstruis une position', 'thinking'],
  ];
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h2 className="font-display text-3xl">Salut {me}</h2>
        <a className="text-sm text-zinc-400 hover:underline" href={games}>{synced ? `Synchronisé le ${new Date(synced).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}` : 'Pas encore synchronisé'} · actualiser ›</a>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map(([href, title, note, mood]) => (
          <a key={href} href={href} className="group flex min-w-0 items-center gap-2 overflow-hidden rounded-2xl border border-edge bg-white/[.03] p-2 transition hover:border-violet sm:p-3">
            <Mascot mood={mood} size={52} />
            <span className="min-w-0"><b className="block font-display text-lg leading-tight sm:text-xl">{title}</b><span className="block text-xs text-zinc-400">{note}</span></span>
          </a>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2 [&>*]:min-w-0">
        <Stat label="Précision récente" value={fmt(stats.now, ' %', 0)} hint={stats.past !== null && stats.now !== null ? `${stats.now >= stats.past ? '▲ +' : '▼ '}${(stats.now - stats.past).toFixed(1)} vs les 10 d’avant` : `${stats.n} partie(s) analysée(s)`} />
        <Stat label="Victoires" value={stats.wins === null ? '—' : `${stats.wins} %`} hint={`${stats.of} dernières`} />
        <Stat label="Gaffes / partie" value={fmt(stats.blunders)} hint={`${stats.n} analysée(s)`} />
      </div>
      {puzzle && (
        <a className="flex items-center gap-3 rounded-2xl border border-edge p-3 hover:border-gold" href={`#/${u}/training`} onClick={() => { try { sessionStorage.setItem('dailyPuzzle', puzzle.id); } catch { /* ignore */ } }}>
          <Mascot mood="teacher" size={48} />
          <span className="mr-auto"><b>Puzzle du jour</b><span className="block text-sm text-zinc-400">{THEME_FR[puzzle.kind]} · tiré de ta partie contre {puzzle.opponent}</span></span>
          {streak > 0 && <span className="font-bold text-gold" title="Jours d’entraînement d’affilée">{streak} j d’affilée</span>}
        </a>
      )}
      {data.analyzed.length > 0 && (
        <section>
          <h3 className="mb-2 font-semibold">Dernières parties analysées</h3>
          <div className="grid gap-2 sm:grid-cols-2">{data.analyzed.slice(0, 4).map((a) => <button key={a.game.id} className="btn flex justify-between gap-2 text-left" onClick={() => onOpen(me, a.game.id)}><span className="truncate"><i className="mr-2 inline-block size-2 rounded-full" style={{ background: a.game.result === 'win' ? '#34d399' : a.game.result === 'loss' ? '#fb7185' : '#8b87a3' }} />vs {a.game.opponent}</span><span className="text-zinc-500">{new Date(a.game.endTime * 1000).toLocaleDateString('fr-FR')}</span></button>)}</div>
        </section>
      )}
    </div>
  );
}

export function Home({ me, onSearch, onOpen }: {
  me: string; onSearch: (u: string) => void; onOpen: (owner: string, id: string, ply?: number) => void;
}) {
  const [name, setName] = useState('');
  const recent = readList('recent'), favorites = readList('favorites');
  return (
    <div className="space-y-8">
      <Onboarding />
      <div className="grid items-center gap-6 lg:grid-cols-[1.3fr_1fr]">
        <div className="rise space-y-4">
          <p className="text-xs font-semibold uppercase tracking-[.2em] text-gold">Analyse · Profil · RetroChess</p>
          <h1 className="font-display text-4xl leading-none tracking-tight sm:text-6xl">Comprends chaque coup.</h1>
          <p className="max-w-xl text-zinc-300">Toutes tes parties Chess.com analysées par Stockfish, sur ton appareil. Ton style, tes erreurs, tes progrès : rien d’inventé.</p>
          <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); if (name.trim()) onSearch(name.trim()); }}>
            <input className="field flex-1 !py-3 !text-base" placeholder="Ton pseudo Chess.com" aria-label="Pseudo Chess.com" autoCapitalize="none" autoCorrect="off" value={name} onChange={(e) => setName(e.target.value)} />
            <button className="btn btn-primary !px-6 !py-3 !text-base" disabled={!name.trim()}>Voir mes parties</button>
          </form>
          {[...new Set([...favorites, ...recent])].length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">Récemment
              {[...new Set([...favorites, ...recent])].slice(0, 6).map((u) => <button type="button" key={u} className="btn !py-1 !text-xs" onClick={() => onSearch(u)}>{u}</button>)}
            </div>
          )}
          <p className="text-sm text-zinc-500">Un lien de partie ou un PGN ? <a className="text-gold hover:underline" href="#/@import">Importer</a></p>
        </div>
        <img src="brand/hero.webp" alt="Logo NeuilleChess : Neuille entre deux rois" className="mx-auto w-3/5 max-w-[420px] lg:w-full" />
      </div>
      <InstallCard compact />
      {me ? <MyDay me={me} onOpen={onOpen} /> : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Ce que fait NeuilleChess">
          {([
            ['🔍', 'Chaque coup expliqué', 'Stockfish note chaque coup, de Brillant à Gaffe, avec la meilleure suite.', '#a78bfa'],
            ['👤', 'Ton profil de joueur', 'Précision, style, forces et faiblesses, progression : en jauges et en couleurs.', '#34d399'],
            ['🌍', 'Analyses partagées', 'Une partie déjà analysée par quelqu’un arrive tout de suite, vérifiée.', '#38bdf8'],
            ['♞', 'RetroChess', 'Apprends 25 ouvertures, des pièges et des techniques en jouant.', '#facc15'],
          ] as const).map(([icon, title, text, color]) => (
            <li key={title} className="rounded-3xl border border-edge bg-white/[.03] p-4">
              <span className="grid size-11 place-items-center rounded-2xl text-2xl" style={{ background: `${color}22` }} aria-hidden>{icon}</span>
              <b className="mt-2 block font-display text-lg" style={{ color }}>{title}</b>
              <p className="text-sm text-zinc-400">{text}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
