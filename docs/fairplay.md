# Examen statistique du jeu (Fair Play)

Page privée `#/{joueur}/fairplay`, calculée dans le navigateur. Rien n'est envoyé, publié ni partagé.
Pas de verdict, pas de badge, pas de probabilité : des écarts statistiques à faire examiner par une personne.

## Données retenues
- Analyses du même moteur, à la même profondeur, terminées (le groupe le plus fourni). Les autres sont écartées et comptées.
- Positions informatives : après le 8e coup de chaque camp, chances de gain entre 10 et 90 %, deuxième choix connu.
- Parties avec au moins 8 positions informatives pour le joueur (les parties courtes sont écartées).
- Référence : les adversaires des mêmes parties, classés à ±150 points du joueur (même moteur, profondeur, cadences).

## Mesures (z unilatéral « meilleur que la référence »)
| Mesure | Méthode | Minimum |
|---|---|---|
| Accord avec le 1er choix | deux proportions | 150 positions de chaque côté |
| Coups uniques (écart ≥ 15 pts) | deux proportions | 40 positions |
| Perte moyenne (plafond 500 cp) | Welch | 150 positions |
| Parties presque parfaites (≥ 90 % et ≤ 10 cp) | deux proportions | 15 parties |
| Parties isolément à ≥ 3 σ | Poisson | 15 parties |
| Dernier tiers vs reste | deux proportions (le joueur contre lui-même) | 30 parties, 100 positions par période |
| Meilleur en cadence plus rapide | deux proportions | 100 positions dans 2 cadences |
| Coups uniques en ≤ 2 s (hors bullet) | deux proportions | 30 positions avec horloge |
| Qualité vs classement | non calculée tant que les références Elo ne sont pas validées | — |

Seuils relevés pour 9 mesures : écart à 2,5 σ, marqué à 3,5 σ. Les mesures de qualité des coups sont corrélées
et ne comptent que pour un groupe. Lecture d'ensemble : données insuffisantes / aucun écart notable / écart isolé /
comportement inhabituel (examen humain recommandé) / écarts marqués convergents (examen humain nécessaire).

## Limites
- Seuils non calibrés sur des cas connus : ils trient, ils ne concluent pas.
- Les positions ne sont pas indépendantes ; les intervalles (Wilson 95 %) sont optimistes.
- La référence dépend des adversaires rencontrés : un compte sous-classé ressort au-dessus.
- Les horloges Chess.com sont imprécises ; le pré-calcul explique des coups rapides.
- Les tests synthétiques vérifient surtout l'absence de fausses alertes ; ils ne valident pas la sensibilité sur de vrais cas.
