# Simulations Fair Play (joueurs synthétiques)

> **Ces chiffres ne mesurent pas la performance de la méthode sur de vrais joueurs.** Ils décrivent son comportement sur
> des joueurs inventés par un modèle volontairement simple (`scripts/fairplay/sim.ts`). Ils servent à repérer les
> fausses alertes évidentes et à comparer des variantes de la méthode, rien de plus.

Reproductible : `npx tsx scripts/fairplay/run.ts 300` (graines fixes). 300 joueurs simulés par ligne, 80 parties de
80 demi-coups par joueur sauf mention contraire, forme du jour σ = 0,4 (logit) sauf mention contraire.
Durée du calcul : 26 s.

Colonnes :
- **Insuffisant** : part des joueurs pour lesquels la page affiche « données insuffisantes ».
- **Écart isolé** : un seul groupe de mesures en écart (lecture « rien de particulier »).
- **Examen humain** : « comportement inhabituel » ou « écarts marqués » — c’est la ligne qui compte pour les fausses alertes.
- **Mesures en écart** : les trois mesures le plus souvent en écart (≥ 2,5 σ).
- **Test naïf** : part des joueurs où l’ancien test (coups supposés indépendants) dépassait 2,5 σ sur l’accord avec le moteur.
- **Effet de grappe** : variance réelle du taux d’accord divisée par celle qu’il aurait si les coups étaient indépendants.

| Scénario | Insuffisant | Écart isolé | Examen humain | Mesures en écart | Test naïf | Effet de grappe |
|---|---|---|---|---|---|---|
| **Joueurs ordinaires** | | | | | | |
| Débutant, 800 | 0.0 % | 8.0 % | 0.7 % | repeat 6.0 %, decided 1.3 %, complex 0.7 % | 2.3 % | 1.66 |
| Intermédiaire, 1500 | 0.0 % | 3.3 % | 0.3 % | decided 2.0 %, repeat 0.7 %, complex 0.7 % | 2.0 % | 1.72 |
| Fort, 2200 | 0.0 % | 5.7 % | 0.7 % | decided 3.0 %, complex 1.0 %, evolution 1.0 % | 2.0 % | 1.72 |
| Avec horloges, blitz et rapide | 0.0 % | 6.3 % | 0.3 % | decided 3.0 %, match 1.0 %, complex 0.7 % | 3.0 % | 1.74 |
| **Régularité** | | | | | | |
| Très régulier (aucune variation de forme) | 0.0 % | 5.3 % | 1.0 % | decided 2.7 %, cpl 1.7 %, match 1.0 % | 1.0 % | 1.01 |
| Très irrégulier (forme très variable) | 0.0 % | 5.7 % | 0.3 % | decided 4.0 %, repeat 1.0 %, cpl 0.7 % | 4.3 % | 3.48 |
| **Taille des échantillons** | | | | | | |
| 20 parties | 99.0 % | 0.0 % | 0.0 % | complex 1.7 % | 1.0 % | 1.76 |
| 40 parties | 0.0 % | 7.7 % | 1.3 % | decided 3.3 %, evolution 2.0 %, repeat 2.0 % | 2.3 % | 1.72 |
| 200 parties | 0.0 % | 6.0 % | 0.0 % | decided 2.3 %, repeat 2.0 %, evolution 0.7 % | 1.7 % | 1.70 |
| Parties courtes (30 demi-coups) | 0.0 % | 4.3 % | 0.3 % | decided 1.7 %, match 1.7 %, complex 1.0 % | — | 1.15 |
| **Ouvertures** | | | | | | |
| Spécialiste : théorie jusqu’au 12e coup | 0.0 % | 87.0 % | 13.0 % | decided 100.0 %, match 6.0 %, complex 4.7 % | 7.3 % | 1.62 |
| Spécialiste : théorie jusqu’au 15e coup | 0.0 % | 68.0 % | 32.0 % | decided 100.0 %, match 19.3 %, complex 14.3 % | 20.7 % | 1.74 |
| **Progression** | | | | | | |
| +300 points de niveau sur la période | 0.0 % | 16.7 % | 3.0 % | decided 11.0 %, cpl 4.3 %, evolution 4.0 % | 4.7 % | 1.70 |
| +600 points de niveau sur la période | 0.0 % | 16.7 % | 4.3 % | decided 12.0 %, evolution 7.0 %, cpl 4.3 % | 4.3 % | 1.77 |
| **Classement** | | | | | | |
| Sous-classé de 200 points | 0.0 % | 23.3 % | 18.7 % | decided 32.3 %, cpl 23.0 %, match 6.7 % | 11.0 % | 1.71 |
| Sous-classé de 400 points | 0.0 % | 18.0 % | 77.7 % | decided 86.7 %, cpl 85.7 %, match 20.7 % | 29.3 % | 1.71 |
| Adversaires en moyenne 120 points plus faibles | 0.0 % | 14.0 % | 1.0 % | decided 5.3 %, repeat 5.0 %, cpl 2.0 % | 3.7 % | 1.73 |
| **Données incomplètes** | | | | | | |
| 30 % de coups sans deuxième choix | 0.0 % | 7.0 % | 0.7 % | repeat 2.7 %, decided 2.0 %, evolution 1.3 % | 0.7 % | 1.49 |
| Analyses mélangées (30 % autre profondeur, 20 % provisoires) | 0.0 % | 4.7 % | 1.0 % | decided 2.0 %, cpl 1.3 %, complex 1.3 % | 3.3 % | 1.69 |
| Sans horloges | 0.0 % | 5.0 % | 0.3 % | repeat 1.7 %, decided 1.3 %, cadence 1.0 % | 1.7 % | 1.70 |
| **Anomalies synthétiques** | | | | | | |
| 10 % des parties assistées | 0.0 % | 20.7 % | 1.0 % | decided 16.7 %, repeat 3.3 %, time 1.0 % | 0.7 % | 1.71 |
| 25 % des parties assistées | 0.0 % | 58.7 % | 13.0 % | decided 68.0 %, repeat 8.7 %, time 4.7 % | 4.0 % | 1.86 |
| 50 % des parties assistées | 0.0 % | 59.0 % | 41.0 % | decided 100.0 %, time 32.0 %, repeat 10.3 % | 3.3 % | 2.11 |
| 10 % des coups assistés | 0.0 % | 40.0 % | 60.0 % | time 100.0 %, match 43.7 %, decided 35.7 % | 53.0 % | 1.57 |
| 25 % des coups assistés | 0.0 % | 0.0 % | 100.0 % | time 100.0 %, match 99.7 %, decided 97.7 % | 100.0 % | 1.36 |
| 25 % des parties assistées, sans horloges | 0.0 % | 64.7 % | 8.7 % | decided 70.3 %, repeat 7.7 %, cpl 1.3 % | 3.0 % | 1.84 |

## Lecture

- Pour les joueurs ordinaires, la colonne « Examen humain » doit rester proche de 0 : c’est le critère principal.
- L’effet de grappe supérieur à 1 montre que les coups d’une même partie se ressemblent. Le test naïf, qui l’ignorait,
  donne alors trop d’écarts ; la variance robuste par partie corrige cela.
- Les joueurs sous-classés et ceux qui progressent ressortent au-dessus de leurs adversaires : c’est attendu, c’est une
  explication ordinaire, et c’est pourquoi un écart isolé n’appelle aucun examen.
- Les lignes « anomalies synthétiques » indiquent seulement qu’une anomalie de cette forme, dans ce modèle, déclenche les
  mesures prévues. De vraies aides extérieures peuvent être bien plus discrètes.
