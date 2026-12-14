/**
 * Runs the Fair Play method on SYNTHETIC players and writes docs/fairplay-simulations.md.
 * Reproducible: fixed seeds. Usage: npx tsx scripts/fairplay/run.ts [replicates=200]
 * These numbers describe the method on a caricature of human play. They are NOT a measure of performance on real cases.
 */
import { writeFileSync } from 'node:fs';
import { comparableGroup } from '../../src/stats/comparable';
import { fairPlay, informative, MIN_GAME_MOVES, RATING_WINDOW, zProportions, Z_DEVIATION } from '../../src/stats/fairplay';
import type { Analyzed } from '../../src/stats/stats';
import { player, type Scenario } from './sim';

const R = Number(process.argv[2] ?? 200);
const SCENARIOS: { group: string; name: string; sc: Scenario }[] = [
  { group: 'Joueurs ordinaires', name: 'Débutant, 800', sc: { rating: 800 } },
  { group: 'Joueurs ordinaires', name: 'Intermédiaire, 1500', sc: { rating: 1500 } },
  { group: 'Joueurs ordinaires', name: 'Fort, 2200', sc: { rating: 2200 } },
  { group: 'Joueurs ordinaires', name: 'Avec horloges, blitz et rapide', sc: { clocks: true } },
  { group: 'Régularité', name: 'Très régulier (aucune variation de forme)', sc: { sigmaGame: 0 } },
  { group: 'Régularité', name: 'Très irrégulier (forme très variable)', sc: { sigmaGame: 0.9 } },
  { group: 'Taille des échantillons', name: '20 parties', sc: { games: 20 } },
  { group: 'Taille des échantillons', name: '40 parties', sc: { games: 40 } },
  { group: 'Taille des échantillons', name: '200 parties', sc: { games: 200 } },
  { group: 'Taille des échantillons', name: 'Parties courtes (30 demi-coups)', sc: { plies: 30 } },
  { group: 'Ouvertures', name: 'Spécialiste : théorie jusqu’au 12e coup', sc: { book: { untilPly: 24, rate: 0.95 } } },
  { group: 'Ouvertures', name: 'Spécialiste : théorie jusqu’au 15e coup', sc: { book: { untilPly: 30, rate: 0.95 } } },
  { group: 'Progression', name: '+300 points de niveau sur la période', sc: { progress: 300 } },
  { group: 'Progression', name: '+600 points de niveau sur la période', sc: { progress: 600 } },
  { group: 'Classement', name: 'Sous-classé de 200 points', sc: { strength: 1700, rating: 1500 } },
  { group: 'Classement', name: 'Sous-classé de 400 points', sc: { strength: 1900, rating: 1500 } },
  { group: 'Classement', name: 'Adversaires en moyenne 120 points plus faibles', sc: { oppShift: 120 } },
  { group: 'Données incomplètes', name: '30 % de coups sans deuxième choix', sc: { missingGap: 0.3 } },
  { group: 'Données incomplètes', name: 'Analyses mélangées (30 % autre profondeur, 20 % provisoires)', sc: { otherDepth: 0.3, provisional: 0.2 } },
  { group: 'Données incomplètes', name: 'Sans horloges', sc: { clocks: false } },
  { group: 'Anomalies synthétiques', name: '10 % des parties assistées', sc: { assistedGames: 0.1, clocks: true } },
  { group: 'Anomalies synthétiques', name: '25 % des parties assistées', sc: { assistedGames: 0.25, clocks: true } },
  { group: 'Anomalies synthétiques', name: '50 % des parties assistées', sc: { assistedGames: 0.5, clocks: true } },
  { group: 'Anomalies synthétiques', name: '10 % des coups assistés', sc: { assistedMoves: 0.1, clocks: true } },
  { group: 'Anomalies synthétiques', name: '25 % des coups assistés', sc: { assistedMoves: 0.25, clocks: true } },
  { group: 'Anomalies synthétiques', name: '25 % des parties assistées, sans horloges', sc: { assistedGames: 0.25 } },
];

/** The naive test the method used before: every move treated as independent. Kept here only for comparison. */
function naiveMatchZ(list: Analyzed[]) {
  const games = comparableGroup(list).kept;
  const top = (a: Analyzed, own: boolean) => a.analysis.moves.filter((m) => (m.color === a.game.color) === own && informative(m));
  const mine = games.filter((a) => top(a, true).length >= MIN_GAME_MOVES);
  const base = mine.filter((a) => Math.abs(a.game.opponentRating - a.game.rating) <= RATING_WINDOW);
  const P = mine.flatMap((a) => top(a, true)), B = base.flatMap((a) => top(a, false));
  if (P.length < 150 || B.length < 150) return null;
  return zProportions(P.filter((m) => m.uci === m.bestUci).length, P.length, B.filter((m) => m.uci === m.bestUci).length, B.length);
}

const pct = (k: number, n: number) => `${((100 * k) / n).toFixed(1)} %`;
const rows: string[] = [];
let lastGroup = '';
const t0 = Date.now();
for (const [i, { group, name, sc }] of SCENARIOS.entries()) {
  const count = { insuffisant: 0, normal: 0, faible: 0, examiner: 0, fort: 0 }, sig: Record<string, number> = {};
  let naive = 0, naiveN = 0, deff = 0, deffN = 0;
  for (let k = 0; k < R; k++) {
    const list = player(sc, 1000 * (i + 1) + k);
    const f = fairPlay(list, { resamples: 0 });
    count[f.status]++;
    for (const s of f.signals) if (s.level === 'écart' || s.level === 'marqué') sig[s.key] = (sig[s.key] ?? 0) + 1;
    const z = naiveMatchZ(list);
    if (z !== null) { naiveN++; if (z >= Z_DEVIATION) naive++; }
    if (f.data.designEffect !== null) { deff += f.data.designEffect; deffN++; }
  }
  if (group !== lastGroup) { rows.push(`| **${group}** | | | | | | |`); lastGroup = group; }
  const top = Object.entries(sig).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k} ${pct(v, R)}`).join(', ') || '—';
  rows.push(`| ${name} | ${pct(count.insuffisant, R)} | ${pct(count.faible, R)} | ${pct(count.examiner + count.fort, R)} | ${top} | ${naiveN ? pct(naive, naiveN) : '—'} | ${deffN ? (deff / deffN).toFixed(2) : '—'} |`);
}
const md = `# Simulations Fair Play (joueurs synthétiques)

> **Ces chiffres ne mesurent pas la performance de la méthode sur de vrais joueurs.** Ils décrivent son comportement sur
> des joueurs inventés par un modèle volontairement simple (\`scripts/fairplay/sim.ts\`). Ils servent à repérer les
> fausses alertes évidentes et à comparer des variantes de la méthode, rien de plus.

Reproductible : \`npx tsx scripts/fairplay/run.ts ${R}\` (graines fixes). ${R} joueurs simulés par ligne, 80 parties de
80 demi-coups par joueur sauf mention contraire, forme du jour σ = 0,4 (logit) sauf mention contraire.
Durée du calcul : ${Math.round((Date.now() - t0) / 1000)} s.

Colonnes :
- **Insuffisant** : part des joueurs pour lesquels la page affiche « données insuffisantes ».
- **Écart isolé** : un seul groupe de mesures en écart (lecture « rien de particulier »).
- **Examen humain** : « comportement inhabituel » ou « écarts marqués » — c’est la ligne qui compte pour les fausses alertes.
- **Mesures en écart** : les trois mesures le plus souvent en écart (≥ 2,5 σ).
- **Test naïf** : part des joueurs où l’ancien test (coups supposés indépendants) dépassait 2,5 σ sur l’accord avec le moteur.
- **Effet de grappe** : variance réelle du taux d’accord divisée par celle qu’il aurait si les coups étaient indépendants.

| Scénario | Insuffisant | Écart isolé | Examen humain | Mesures en écart | Test naïf | Effet de grappe |
|---|---|---|---|---|---|---|
${rows.join('\n')}

## Lecture

- Pour les joueurs ordinaires, la colonne « Examen humain » doit rester proche de 0 : c’est le critère principal.
- L’effet de grappe supérieur à 1 montre que les coups d’une même partie se ressemblent. Le test naïf, qui l’ignorait,
  donne alors trop d’écarts ; la variance robuste par partie corrige cela.
- Les joueurs sous-classés et ceux qui progressent ressortent au-dessus de leurs adversaires : c’est attendu, c’est une
  explication ordinaire, et c’est pourquoi un écart isolé n’appelle aucun examen.
- Les lignes « anomalies synthétiques » indiquent seulement qu’une anomalie de cette forme, dans ce modèle, déclenche les
  mesures prévues. De vraies aides extérieures peuvent être bien plus discrètes.
`;
writeFileSync(new URL('../../docs/fairplay-simulations.md', import.meta.url), md);
console.log(md);
