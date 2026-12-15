/**
 * Fair Play, private: statistical deviations for a human review. Computed in this browser only, never sent,
 * never shared, never shown on a public page. No verdict, no badge, no probability.
 */
import { useMemo, useState } from 'react';
import { explore } from '../explore';
import { fairPlay, Z_DEVIATION, Z_MARKED, type Level, type Signal } from '../stats/fairplay';
import type { Analyzed } from '../stats/stats';

const LEVEL: Record<Level, { label: string; cls: string }> = {
  insuffisant: { label: 'Données insuffisantes', cls: 'bg-zinc-800 text-zinc-300' },
  normal: { label: 'Dans la norme', cls: 'bg-emerald-900/60 text-emerald-200' },
  écart: { label: 'Écart statistique', cls: 'bg-amber-900/60 text-amber-200' },
  marqué: { label: 'Écart marqué', cls: 'bg-orange-900/70 text-orange-100' },
};
const STATUS_CLS = { insuffisant: 'border-zinc-600', normal: 'border-emerald-600', faible: 'border-amber-600', examiner: 'border-orange-500', fort: 'border-orange-400' };
const day = (t: number) => new Date(t * 1000).toLocaleDateString('fr-FR');

function SignalCard({ s }: { s: Signal }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="card !p-4" data-signal={s.key} data-level={s.level}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="font-bold">{s.title}</h3>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${LEVEL[s.level].cls}`}>{LEVEL[s.level].label}</span>
      </div>
      <dl className="mt-2 grid gap-1 text-sm sm:grid-cols-[9rem_1fr]">
        <dt className="text-zinc-400">Observé</dt><dd>{s.observed}</dd>
        <dt className="text-zinc-400">Référence</dt><dd>{s.baseline}</dd>
        {s.z !== null && <><dt className="text-zinc-400">Écart</dt><dd>{s.z.toFixed(1).replace('.', ',')} écart(s)-type(s){s.z < 0 ? ' (en dessous de la référence)' : ''}</dd></>}
        {s.level === 'insuffisant' && <><dt className="text-zinc-400">Il faut</dt><dd>{s.minimum}</dd></>}
      </dl>
      <div className="mt-2 flex flex-wrap gap-3 text-sm">
        <button type="button" className="underline underline-offset-4" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Masquer la méthode' : 'Méthode et autres explications'}</button>
        {s.level !== 'insuffisant' && s.level !== 'normal' && (s.spots.length > 0 || s.ids.length > 0) && (
          <button type="button" className="underline underline-offset-4" onClick={() => explore(s.spots.length ? { title: s.title, spots: s.spots } : { title: s.title, ids: s.ids })}>
            Voir {s.spots.length ? `les ${s.spots.length} positions` : `les ${s.ids.length} parties`} concernées
          </button>
        )}
      </div>
      {open && (
        <div className="mt-2 space-y-2 text-sm text-zinc-300">
          <p><b>Méthode.</b> {s.method}</p>
          {s.alternatives.length > 0 && <div><b>Explications ordinaires possibles :</b><ul className="ml-5 list-disc">{s.alternatives.map((a) => <li key={a}>{a}</li>)}</ul></div>}
          <p><b>Incertitude.</b> {s.uncertainty}</p>
        </div>
      )}
    </li>
  );
}

export function FairPlay({ username, analyzed }: { username: string; analyzed: Analyzed[] }) {
  const [shown, setShown] = useState(false);
  const f = useMemo(() => (shown ? fairPlay(analyzed) : null), [shown, analyzed]);
  return (
    <section className="mx-auto max-w-3xl space-y-4">
      <div>
        <h1 className="font-display text-3xl">Examen statistique du jeu</h1>
        <p className="text-sm text-zinc-400">{username} · page privée</p>
      </div>
      <div className="card !p-4 text-sm text-zinc-300" role="note">
        <p>Cette page compare la qualité des coups de {username} à celle de ses adversaires de niveau proche, dans les mêmes parties. Elle repère des <b>écarts statistiques</b>, qui ont presque toujours une explication ordinaire : progression, adversaires plus faibles, positions simples, préparation.</p>
        <p className="mt-2">Ce n’est <b>pas</b> un outil de détection : aucun résultat n’est une preuve, ni une probabilité, ni un jugement sur une personne. Rien n’est envoyé ni publié : le calcul se fait dans ce navigateur, et cette page ne se partage pas.</p>
      </div>
      {!f ? (
        <button type="button" className="btn btn-primary" onClick={() => setShown(true)}>J’ai compris, afficher l’examen</button>
      ) : (
        <>
          <div className={`card border-l-4 !p-4 ${STATUS_CLS[f.status]}`} data-status={f.status}>
            <h2 className="text-lg font-bold">{f.headline}</h2>
            <p className="mt-1 text-sm text-zinc-400">
              {f.data.used} partie(s) analysée(s) de la même façon{f.data.method ? ` (moteur ${f.data.method.split('|')[0]}, profondeur ${f.data.method.split('|')[1]}, ${f.data.method.split('|')[2]} lignes par position)` : ''}
              {f.data.period ? `, du ${day(f.data.period[0])} au ${day(f.data.period[1])}` : ''} · {f.data.informative} position(s) informative(s) · référence : {f.data.baselineMoves} coup(s) d’adversaires dans {f.data.baselineGames} partie(s).
            </p>
            {(f.data.dropped.provisional > 0 || f.data.dropped.shallow > 0 || f.data.dropped.otherMethod > 0 || f.data.excludedRating > 0) && (
              <p className="mt-1 text-sm text-zinc-400">
                Écartées : {[f.data.dropped.provisional && `${f.data.dropped.provisional} analyse(s) rapide(s) ou incomplète(s)`, f.data.dropped.shallow && `${f.data.dropped.shallow} analyse(s) qui n’ont pas atteint leur profondeur (appareil trop lent)`, f.data.dropped.otherMethod && `${f.data.dropped.otherMethod} analyse(s) faite(s) avec un autre moteur, une autre profondeur ou un autre nombre de lignes par position`, f.data.excludedRating && `${f.data.excludedRating} partie(s) sans adversaire de niveau comparable (±150 points), gardées pour le joueur mais pas pour la référence`].filter(Boolean).join(' ; ')}.
              </p>
            )}
            <p className="mt-1 text-sm text-zinc-400">
              {f.data.ratingGap !== null && `Classement du joueur ${f.data.ratingGap >= 0 ? 'supérieur' : 'inférieur'} de ${Math.abs(Math.round(f.data.ratingGap))} points en moyenne à celui de la référence. `}
              {f.data.coverage.player !== null && f.data.coverage.baseline !== null && `Positions informatives après l’ouverture : ${Math.round(100 * f.data.coverage.player)} % des coups du joueur, ${Math.round(100 * f.data.coverage.baseline)} % pour la référence. `}
              {f.data.designEffect !== null && `Les coups d’une même partie se ressemblent (effet de grappe ×${f.data.designEffect.toFixed(1).replace('.', ',')}) : les calculs prennent la partie pour unité.`}
            </p>
            {(f.status === 'examiner' || f.status === 'fort') && <p className="mt-2 text-sm">Un examen humain consiste à rejouer les parties et positions signalées, en tenant compte des explications ordinaires listées sous chaque mesure. Aucune conclusion ne doit être tirée de cette page seule.</p>}
          </div>
          <ul className="space-y-3">{f.signals.map((s) => <SignalCard key={s.key} s={s} />)}</ul>
          <details className="card !p-4 text-sm text-zinc-300">
            <summary className="cursor-pointer font-bold">Comment lire cette page</summary>
            <ul className="ml-5 mt-2 list-disc space-y-1">
              <li>Seules comptent les positions <b>informatives</b> : après les 8 premiers coups de chaque camp, ni gagnées ni perdues d’avance (chances de gain entre 10 et 90 %), avec une alternative connue. Une partie décidée très vite laisse peu de positions informatives : la mesure « parties rapidement décidées » regarde ce que ce filtre cache.</li>
              <li>Les coups d’une même partie ne sont pas indépendants (forme du jour, type de position) : chaque calcul prend la <b>partie</b> pour unité, et les intervalles sont obtenus en rééchantillonnant des parties entières.</li>
              <li>La référence est faite des <b>adversaires des mêmes parties</b>, classés à 150 points au plus du joueur : même moteur, même profondeur, mêmes cadences, niveau proche.</li>
              <li>Dix mesures sont regardées ensemble ; pour limiter les fausses alertes, un écart n’est signalé qu’à partir de {String(Z_DEVIATION).replace('.', ',')} écarts-types, et « marqué » à partir de {String(Z_MARKED).replace('.', ',')}.</li>
              <li>Les mesures de qualité des coups sont liées entre elles : elles ne comptent que pour un seul indice dans la lecture d’ensemble, et une seule d’entre elles ne suffit jamais à demander un examen.</li>
              <li>Un joueur nettement plus fort que son classement (compte récent, retour de pause, progression rapide) ressort au-dessus de ses adversaires sur presque toutes les mesures : c’est l’explication ordinaire la plus fréquente.</li>
              <li>Ces seuils n’ont pas été calibrés sur des cas connus : ils servent à trier ce qui mérite un regard, pas à conclure.</li>
              <li>La comparaison au classement attend des références par tranche Elo validées par une personne.</li>
            </ul>
          </details>
        </>
      )}
    </section>
  );
}
export default FairPlay;
