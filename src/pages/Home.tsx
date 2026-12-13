import { useEffect, useState } from 'react';
import { Board } from '../components/Board';
import { ChessCoach } from '../components/ChessCoach';
import { Mascot, type Mood } from '../components/Mascot';
import { readList, recentRows, type Row } from '../storage/db';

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

export function Home({ onSearch }: { onSearch: (u: string) => void }) {
  const [name, setName] = useState('');
  const [past, setPast] = useState<Row[]>([]);
  useEffect(() => { recentRows().then(setPast); }, []);
  const recent = readList('recent'), favorites = readList('favorites');
  return (
    <div className="space-y-12">
      <Onboarding />
      <div className="grid items-center gap-10 pt-6 lg:grid-cols-[1.2fr_1fr]">
        <div className="rise">
          <h1 className="text-4xl font-black tracking-tight sm:text-5xl">Understand Every Move.<br /><span className="text-violet">Master Every Game.</span></h1>
          <p className="mt-4 max-w-xl text-zinc-400">Tes parties Chess.com, expliquées en français par Neuille et analysées par Stockfish sur ton appareil.</p>
          <form className="mt-6 flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); if (name.trim()) onSearch(name.trim()); }}>
            <input className="field flex-1" placeholder="Pseudo Chess.com" aria-label="Pseudo Chess.com" autoCapitalize="none" autoCorrect="off" value={name} onChange={(e) => setName(e.target.value)} />
            <button className="btn btn-primary !py-3" disabled={!name.trim()}>Analyze my games</button>
          </form>
          <p className="mt-3 text-sm text-zinc-400">Pas de pseudo ? <a className="text-electric underline" href="#/@import">Importer un PGN</a>{past.some((p) => p.owner === '@imports') && <> · <a className="text-electric underline" href="#/@imports">Mes imports</a></>}</p>
          {([['★ Favoris', favorites], ['Récents', recent]] as const).map(([label, list]) => list.length > 0 && (
            <div key={label} className="mt-3 flex flex-wrap items-center gap-2 text-xs text-zinc-500">{label}
              {list.map((u) => <button key={u} className="btn !py-1 !text-xs" onClick={() => onSearch(u)}>{u}</button>)}
            </div>
          ))}
        </div>
        <div className="mx-auto w-full max-w-sm space-y-3">
          <Board fen="r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4" flipped={false} arrows={[{ uci: 'h5f7', color: '#22c55e' }]} />
          <img src="brand/hero.webp" alt="Neuille accoudé devant son échiquier" width={472} height={498} className="mx-auto w-4/5" />
          <ChessCoach mood="teacher" text="Exemple : ici, Dxf7 est mat. La dame est protégée par le fou en c4." />
        </div>
      </div>
      {past.length > 0 && (
        <section>
          <h2 className="mb-2 font-semibold">Tes dernières analyses</h2>
          <div className="grid gap-2 sm:grid-cols-2">{past.map((p) => <a key={p.id} className="btn flex justify-between gap-2" href={`#/${encodeURIComponent(p.owner)}/review/${encodeURIComponent(p.game.id)}`}><span className="truncate">{p.owner === '@imports' ? 'Import' : p.owner} vs {p.game.opponent}</span><span className="text-zinc-500">{new Date(p.game.endTime * 1000).toLocaleDateString('fr-FR')}</span></a>)}</div>
        </section>
      )}
      <div className="grid gap-6 sm:grid-cols-3">{FEATURES.map(([mood, t, d]) => <div key={t} className="text-center"><div className="flex justify-center"><Mascot mood={mood} size={96} /></div><h3 className="font-semibold">{t}</h3><p className="mt-1 text-sm text-zinc-400">{d}</p></div>)}</div>
    </div>
  );
}
