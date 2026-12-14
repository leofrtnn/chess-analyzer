# Étape 5 — audit final (branche refonte-resume)

## Problèmes trouvés et corrigés

| # | Domaine | Problème | Correction | Test |
|---|---|---|---|---|
| 1 | Fair Play | Coups d'une même partie traités comme indépendants : intervalles trop étroits, z gonflés (effet de grappe 1,5 à 3,5 dans les simulations) | la partie est l'unité : variance robuste par grappe, intervalles par bootstrap de parties, effet de grappe affiché | `fairplay.test.ts` (statistiques par grappe), simulations |
| 2 | Fair Play | Les parties de moins de 8 positions informatives étaient écartées : ce sont justement les parties décidées très vite (55 % des parties « assistées » simulées disparaissaient) | toutes les parties comptent, pondérées ; nouvelle mesure « parties rapidement décidées » | test dédié + simulations |
| 3 | Fair Play | Une seule mesure de qualité « marquée » suffisait à demander un examen (joueurs sous-classés) | groupe qualité marqué seulement si deux mesures concordent | simulations |
| 4 | Fair Play | Cadence : taux bruts comparés entre cadences aux adversaires différents | avance sur la référence de chaque cadence (différence de différences) | — |
| 5 | Fiabilité | Profondeur étiquetée = profondeur demandée ; la recherche est aussi limitée en temps : un appareil lent s'arrête plus tôt | profondeur atteinte enregistrée (`reached`) ; analyses trop courtes écartées des comparaisons (Fair Play, progression, Wrapped) | test dédié |
| 6 | Comptes | Jeton de session dans `localStorage`, lisible par tout script injecté | cookie `__Host-` HttpOnly Secure SameSite=Lax quand l'API est sur le même site ; repli jeton seulement sinon | `account.test.ts`, parcours navigateur (jeton absent du stockage) |
| 7 | Comptes | Pas de politique CSP | CSP dans `index.html` (scripts du site et de cdnjs seulement, pas d'objets, pas de `base` étrangère) ; en-têtes stricts sur l'API | tous les parcours navigateur (aucun refus CSP) |
| 8 | Comptes | Avec un cookie, risque de requêtes forgées depuis un autre site | origine obligatoire et autorisée, corps JSON obligatoire pour toute modification | test dédié |
| 9 | Comptes | La demande de connexion par code révélait si un profil utilisait NeuilleChess | réponse identique pour tous ; l'information n'est donnée qu'après la preuve | test modifié |
| 10 | Comptes | Pas de déconnexion globale ; tables de limitation et sessions expirées jamais nettoyées | « Déconnecter tous mes appareils » ; nettoyage à chaque passe planifiée | tests dédiés |
| 11 | Comptes | Clé de limitation construite à partir d'un pseudo non validé | clé seulement pour un pseudo valide | — |
| 12 | Comptes | Données personnelles dans la même base D1 que les analyses partagées et les références | base dédiée `neuillechess-accounts` | — |
| 13 | Comptes | Un mois de 140 parties = 140 requêtes D1 (limite de 50 par exécution sur l'offre gratuite) | écriture par lots de 20 | test dédié |
| 14 | Comptes | Texte de suppression inexact (les parties d'un profil suivi par un autre compte restent) | texte exact ; règle testée | test dédié |
| 15 | Production | `deploy-server.sh` réécrivait `config.json` et aurait effacé `accountApi` | fusion des clés | essai local |
| 16 | Site | « 1/12 mois chargés » alors que les 12 mois étaient dans la bibliothèque | un mois compte s'il est chargé ou déjà présent sur l'appareil | parcours complet |

## Tests réalisés
- 160 tests unitaires (dont simulations Fair Play reproductibles), vérification de types.
- Parcours navigateur ordinateur et mobile : principal, comptes (serveur local, Chess.com simulé), Wrapped, Fair Play,
  et un parcours complet du site sur 1 500 parties synthétiques (19 pages et tous les liens internes trouvés).
- Simulations : `docs/fairplay-simulations.md` (300 joueurs synthétiques par scénario, 26 scénarios).
- Mesures de performance (Node, machine à 2 cœurs, 3 000 parties analysées) : Wrapped 1,7 s, Fair Play 0,6 s,
  constats 0,4 s ; dans le navigateur avec 1 500 parties dont ~400 analysées, chaque page s'affiche en 0,3 à 1,8 s
  (mobile émulé) ; chargement des 12 mois depuis Chess.com simulé : ~19 s.

## Constats sans correction (à décider)
- Le jeu contre les bots est toujours présent (accueil « Jouer contre un bot », page Jouer) : sa suppression était
  prévue avec RetroChess, pas encore construit.
- Une adresse inconnue (`#/joueur/nimportequoi`, `#/@inconnu`) affiche la page par défaut sans message.
- Les statistiques générales mélangent analyses rapides et approfondies (affiché : « dont N provisoires »,
  « profondeurs : 10, 14 ») ; seules les comparaisons dans le temps sont restreintes aux analyses comparables.
- Wrapped sur 3 000 parties analysées : 1,7 s de calcul sur le fil principal (acceptable pour un historique réaliste,
  à déporter dans un Worker si besoin).
- Le vrai Stockfish n'a pas pu être testé ici (réseau fermé) : le test « Real engine check » doit passer avec la CSP
  avant toute fusion.
