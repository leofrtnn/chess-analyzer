# Examen statistique du jeu (Fair Play)

Page privée `#/{joueur}/fairplay`, calculée dans le navigateur. Rien n'est envoyé, publié ni partagé.
Pas de verdict, pas de badge, pas de probabilité : des écarts statistiques à faire examiner par une personne.
Code : `src/stats/fairplay.ts`. Simulations : `docs/fairplay-simulations.md` (joueurs synthétiques).

## Données retenues
- **Analyses comparables** : même moteur et même version (le nom renvoyé par Stockfish, par ex. « Stockfish 17 »), même
  profondeur demandée, analyse terminée, et profondeur réellement atteinte (médiane) au plus 2 demi-coups sous la profondeur
  demandée. La recherche est aussi limitée en temps : un appareil lent peut s'arrêter avant ; ces analyses sont écartées.
  Le groupe le plus fourni est gardé, les autres sont comptés et affichés.
- **Positions informatives** : après le 8e coup de chaque camp, chances de gain entre 10 et 90 %, deuxième choix connu.
- **Toutes les parties** ayant au moins une position informative, pondérées par leur nombre de positions.
- **Référence** : les adversaires des mêmes parties, classés à ±150 points du joueur (même moteur, profondeur, cadence).

## Mesures
| Mesure | Unité / méthode | Minimum |
|---|---|---|
| Accord avec le 1er choix | taux, variance robuste par partie | 150 positions et 20 parties de chaque côté |
| Coups uniques (écart ≥ 15 pts) | taux, variance robuste par partie | 40 positions, 15 parties |
| Perte moyenne (plafond 500 cp) | moyenne, variance robuste par partie | 150 positions, 20 parties |
| Parties presque parfaites | parties (Wilson) | 15 parties de ≥ 15 positions |
| Parties isolément à ≥ 3 σ | résidus par partie corrigés de la surdispersion, Poisson | 15 parties, 30 parties de référence |
| Parties rapidement décidées (≥ 90 % avant le 30e coup) | parties (Wilson), mêmes parties des deux côtés | 30 parties à niveau comparable |
| Dernier tiers vs reste | taux, variance robuste par partie | 30 parties, 100 positions par période |
| Meilleur en cadence plus rapide | différence des avances sur la référence de chaque cadence | 100 positions, 10 parties par cadence et par côté |
| Coups uniques en ≤ 2 s (hors bullet) | taux, variance robuste par partie | 30 positions, 15 parties |
| Qualité vs classement | non calculée tant que les références Elo ne sont pas validées | — |

Seuils pour 10 mesures : écart à 2,5 σ, marqué à 3,5 σ (au lieu de 2 σ pour un test isolé).
Groupes : qualité (accord, coups uniques, perte, parfaites, isolées), résultat (parties décidées), temps, évolution,
cadence. Le groupe qualité n'est « marqué » que si **deux** de ses mesures sont au moins en écart.
Lecture : données insuffisantes / aucun écart notable / écart isolé / comportement inhabituel (deux groupes en écart, ou
qualité marquée : examen humain recommandé) / écarts marqués et convergents (qualité marquée et un autre groupe).

## Audit (étape 5)

### Intervalles de confiance et corrélation intra-partie
- **Problème trouvé** : la version précédente traitait chaque coup comme indépendant (Wilson et z sur les positions).
  Or les coups d'une même partie se ressemblent (forme du jour, type de position, adversaire). Dans les simulations,
  la variance réelle d'un taux d'accord est 1,5 à 2 fois (jusqu'à 3,5 fois pour un joueur irrégulier) celle supposée
  par l'indépendance : les intervalles étaient trop étroits et les z trop grands d'un facteur 1,2 à 1,9.
- **Correction** : la partie est l'unité. Estimateur de ratio Σk/Σn avec variance « sandwich » robuste par grappe
  (correction G/(G−1)), et intervalles affichés par **bootstrap par partie** (1 000 rééchantillonnages, graine fixe pour
  un affichage stable). L'effet de grappe est affiché sur la page.
- Le joueur et sa référence viennent des mêmes parties ; les deux groupes sont traités comme indépendants. Si la
  corrélation entre eux est positive (même type de partie), cela surestime la variance de la différence : prudent.
- Variance robuste peu fiable avec peu de grappes : d'où les minimums en nombre de **parties** (15 à 30).

### Taille des échantillons
- Sous 20 à 30 parties, presque tout est « données insuffisantes » (99 % des joueurs simulés à 20 parties).
- Plus d'échantillon ne crée pas de fausses alertes chez les joueurs ordinaires simulés (0 % à 200 parties),
  mais rend visibles de petits écarts réels (sous-classement, progression) : un écart n'est pas une anomalie.

### Classements différents
- La fenêtre ±150 points borne l'écart moyen ; il est affiché (« classement supérieur de N points »).
- Les joueurs **sous-classés** sont la principale source de signaux : +200 points de niveau réel donnent un examen
  recommandé pour ~19 % des joueurs simulés, +400 points pour ~78 %. La méthode ne peut pas distinguer, à elle seule,
  un joueur plus fort que son classement d'une aide extérieure : c'est écrit sur chaque mesure.
- Correction de l'appariement : la mesure « parties décidées » comparait les parties du joueur contre tous ses
  adversaires à la référence restreinte ±150 ; elle utilise maintenant les mêmes parties des deux côtés.

### Cadence, profondeur, version de Stockfish
- **Problème trouvé** : les analyses étaient étiquetées par la profondeur *demandée* (10, 14, 18), alors que la
  recherche est aussi plafonnée en temps (0,35 s, 2 s, 6 s) : sur un appareil lent, une analyse « standard » peut
  s'arrêter vers 10–12. **Correction** : la profondeur réellement atteinte (médiane) est enregistrée dans chaque
  nouvelle analyse (`reached`) ; les analyses à plus de 2 demi-coups sous leur profondeur sont écartées de toutes les
  comparaisons (Fair Play, progression, Wrapped). Les analyses anciennes, sans cette information, restent utilisées.
- La version de Stockfish fait partie de la clé de comparaison (nom renvoyé par le moteur, par ex. version locale
  et version de secours du CDN : jamais mélangées).
- Cadence : la mesure compare l'**avance du joueur sur sa référence** dans chaque cadence (différence de différences),
  plutôt que les taux bruts, pour enlever en partie la différence d'adversaires entre cadences.

### Biais d'exclusion des positions non informatives
- **Problème trouvé** : écarter les parties de moins de 8 positions informatives écartait précisément les parties
  décidées très vite — y compris celles gagnées par un jeu très fort ou assisté (dans les simulations, 55 % des parties
  « assistées » disparaissaient). **Correction** : toutes les parties comptent, pondérées par leurs positions ; et une
  mesure au niveau de la partie (« parties rapidement décidées ») regarde ce que le filtre cache.
- Le filtre 10–90 % retire davantage de positions au joueur le plus fort (il atteint plus vite une position gagnée) :
  le taux de couverture du joueur et de la référence est affiché.
- **Spécialistes d'ouverture** : une préparation qui dépasse le 8e coup fuit dans les mesures (simulations : examen
  recommandé pour 13 % des spécialistes jusqu'au 12e coup, 32 % jusqu'au 15e coup). Sans base d'ouvertures, ce biais ne
  peut pas être corrigé ; il figure dans les explications ordinaires.

## Limites restantes
- Seuils non calibrés sur des cas réels : ils trient, ils ne concluent pas. Aucune probabilité n'est affichée.
- Les simulations reposent sur un modèle caricatural ; elles ne mesurent pas la performance sur de vrais joueurs.
- Aide partielle sans horloges : peu visible (simulations : 9 % d'examens pour 25 % de parties assistées sans horloges).
- Horloges Chess.com imprécises ; le pré-calcul explique des coups rapides.
- Joueurs sous-classés, en progression rapide, spécialistes d'ouverture : explications ordinaires fréquentes.
