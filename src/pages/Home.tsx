import { InstallCard } from '../components/AppBanner';
import { grade } from '../components/visual';
import { useEffect, useMemo, useState } from 'react';
import type { Game } from '../api/chesscom';
import { Mascot, type Mood } from '../components/Mascot';
import { CAT, Glyph, Stat } from '../components/ui';
import type { Category } from '../analysis/analyze';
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

const RES = { win: '#4fdc9c', loss: '#ff6b81', draw: '#a69dc4' } as const;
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
        <h2 className="text-[clamp(1.8rem,5vw,2.6rem)]">Salut {me}</h2>
        <p className="text-sm text-zinc-400">{synced ? `Synchronisé le ${new Date(synced).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}` : 'Pas encore synchronisé'} <a className="ml-1 font-semibold text-zinc-200 underline-offset-4 hover:underline" href={games}>Actualiser</a></p>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map(([href, title, note, mood]) => (
          <a key={href} href={href} className="group flex min-w-0 items-center gap-2.5 overflow-hidden rounded-2xl bg-white/[.04] p-2.5 ring-1 ring-white/[.06] transition hover:bg-white/[.07] hover:ring-violet/60 sm:p-3">
            <Mascot mood={mood} size={44} />
            <span className="min-w-0"><b className="block truncate font-display text-[15px] leading-tight sm:text-xl">{title}</b><span className="block text-xs text-zinc-400 sm:text-[13px]">{note}</span></span>
          </a>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2 [&>*]:min-w-0">
        <Stat label="Précision récente" value={fmt(stats.now, ' %', 0)} hint={stats.past !== null && stats.now !== null ? `${stats.now >= stats.past ? '▲ +' : '▼ '}${(stats.now - stats.past).toFixed(1)} vs les 10 d’avant` : `${stats.n} partie(s) analysée(s)`} />
        <Stat label="Victoires" value={stats.wins === null ? '—' : `${stats.wins} %`} hint={`${stats.of} dernières`} />
        <Stat label="Gaffes / partie" value={fmt(stats.blunders)} hint={`${stats.n} analysée(s)`} />
      </div>
      {puzzle && (
        <a className="flex items-center gap-3 rounded-2xl bg-gold/[.07] p-3 ring-1 ring-gold/30 transition hover:ring-gold/70" href={`#/${u}/training`} onClick={() => { try { sessionStorage.setItem('dailyPuzzle', puzzle.id); } catch { /* ignore */ } }}>
          <Mascot mood="teacher" size={48} />
          <span className="mr-auto"><b>Puzzle du jour</b><span className="block text-sm text-zinc-400">{THEME_FR[puzzle.kind]}, tiré de ta partie contre {puzzle.opponent}</span></span>
          {streak > 0 && <span className="font-bold text-gold" title="Jours d’entraînement d’affilée">{streak} j d’affilée</span>}
        </a>
      )}
      {data.analyzed.length > 0 && (
        <section>
          <h3 className="mb-2 text-lg">Dernières parties analysées</h3>
          <div className="grid gap-2 sm:grid-cols-2">{data.analyzed.slice(0, 4).map((a) => {
            const acc = accuracy(playerMoves(a)), r = a.game.result;
            return (
              <button key={a.game.id} className="flex items-center gap-3 rounded-2xl bg-white/[.04] p-2.5 text-left ring-1 ring-white/[.06] transition hover:bg-white/[.07]" onClick={() => onOpen(me, a.game.id)}>
                <span className="t-num grid size-10 shrink-0 place-items-center rounded-xl text-lg" style={{ background: `${RES[r]}22`, color: RES[r] }} aria-label={r === 'win' ? 'Victoire' : r === 'loss' ? 'Défaite' : 'Nulle'}>{r === 'win' ? 'V' : r === 'loss' ? 'D' : 'N'}</span>
                <span className="min-w-0 flex-1"><b className="block truncate"><span className="font-normal text-zinc-400">contre</span> {a.game.opponent}</b><span className="text-xs text-zinc-400">{new Date(a.game.endTime * 1000).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}</span></span>
                {acc !== null && <span className="t-num text-2xl" style={{ color: grade(acc).color }} title="Précision">{acc.toFixed(0)}</span>}
              </button>
            );
          })}</div>
        </section>
      )}
    </div>
  );
}

/** The annotation marks the analysis gives to every move: the vocabulary of the whole site. */
const MARKS: Category[] = ['brilliant', 'great', 'best', 'inaccuracy', 'mistake', 'blunder'];

export function Home({ me, onSearch, onOpen }: {
  me: string; onSearch: (u: string) => void; onOpen: (owner: string, id: string, ply?: number) => void;
}) {
  const [name, setName] = useState('');
  const recent = readList('recent'), favorites = readList('favorites');
  const known = [...new Set([...favorites, ...recent])].slice(0, 6);
  return (
    <div className="space-y-10">
      <Onboarding />
      <section className="grid items-center gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]" aria-labelledby="hero-title">
        <img src="brand/hero.webp" alt="Neuille, la mascotte, entre deux rois" className="mx-auto w-44 sm:w-56 lg:order-2 lg:w-full lg:max-w-[440px]" />
        <div className="@container min-w-0 lg:order-1">
          {/* the title is sized on its column, so that « chaque coup. » always holds on one line */}
          <h1 id="hero-title" className="t-display text-[clamp(2.3rem,11cqi,4.6rem)]">Comprends <span className="block whitespace-nowrap">chaque coup.</span></h1>
          <p className="mt-4 max-w-xl text-lg text-zinc-300">Tes parties Chess.com analysées par Stockfish, sur ton appareil. Ton style, tes erreurs et tes progrès, calculés sur tes vraies parties.</p>
          <form className="mt-6 flex max-w-xl flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); if (name.trim()) onSearch(name.trim()); }}>
            <input className="field flex-1 !py-3.5 !text-base" placeholder="Ton pseudo Chess.com" aria-label="Pseudo Chess.com" autoCapitalize="none" autoCorrect="off" value={name} onChange={(e) => setName(e.target.value)} />
            <button className="btn btn-primary !px-6 !py-3.5 !text-base" disabled={!name.trim()}>Voir mes parties</button>
          </form>
          {known.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-zinc-400">Récemment
              {known.map((u) => <button type="button" key={u} className="chip" onClick={() => onSearch(u)}>{u}</button>)}
            </div>
          )}
          <p className="mt-3 text-sm text-zinc-400">Un lien de partie ou un PGN ? <a className="font-semibold text-gold underline-offset-4 hover:underline" href="#/@import">Importer une partie</a></p>
        </div>
      </section>
      <section aria-label="Les annotations de l’analyse" className="rounded-3xl bg-white/[.03] p-4 ring-1 ring-white/[.06] sm:p-5">
        <p className="mb-3 text-sm text-zinc-300">Chaque coup reçoit une annotation, comme dans les livres d’échecs :</p>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {MARKS.map((c) => <li key={c}><Glyph c={CAT[c]} label /></li>)}
        </ul>
      </section>
      <InstallCard compact />
      {me ? <MyDay me={me} onOpen={onOpen} /> : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Ce que fait NeuilleChess">
          {([
            ['analysis', 'Chaque coup expliqué', 'La meilleure suite, ce que tu as manqué et pourquoi.'],
            ['proud', 'Ton profil de joueur', 'Précision, style, forces, faiblesses et progression.'],
            ['happy', 'Analyses partagées', 'Une partie déjà analysée par quelqu’un arrive tout de suite.'],
            ['teacher', 'RetroChess', '25 ouvertures, des pièges et des techniques à rejouer.'],
          ] as const).map(([mood, title, text]) => (
            <li key={title} className="flex items-start gap-3 rounded-2xl bg-white/[.03] p-4 ring-1 ring-white/[.06]">
              <Mascot mood={mood} size={52} />
              <span className="min-w-0"><b className="block text-lg leading-tight [overflow-wrap:anywhere]">{title}</b><span className="mt-1 block text-sm text-zinc-400">{text}</span></span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
