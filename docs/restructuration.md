# Grande restructuration (branche refonte-resume)

## 1. Audit avant changement

| Élément | Utilité réelle | Doublon | Coût | Décision |
|---|---|---|---|---|
| Accueil | point d'entrée | analyse par lien (aussi sur Analyser), 3 cartes décoratives, « Insights » répétées sur Parties | moyen | simplifié : pseudo, 4 actions, chiffres récents, puzzle du jour |
| Analyser une partie (`@analyze`) | lien ou PGN | même rôle que Importer | faible | fusionné dans **Importer** (l'ancienne adresse y mène) |
| Importer | PGN, sauvegarde | — | faible | devient la page unique d'entrée : synchronisation Chess.com, lien, PGN, sauvegarde |
| Analyse en arrière-plan (sélecteur sur Parties) | analyser sans y penser | « Tout analyser » sur Parties | moyen | remplacée par **Analyser toutes mes parties** (le réglage existant devient une campagne) |
| Wrapped | récit annuel, image à partager | profil, progression | élevé (277 lignes + calculs dédiés) | **supprimé** (page, récit, image, calculs `stats/wrapped.ts` non utilisés ailleurs) |
| Statistiques, Progression, Ouvertures | détails | se recouvrent avec le profil | élevé | gardés en **Statistiques détaillées** (un lien depuis le profil), retirés du menu |
| Comparer (deux joueurs), Entraînement, Fair Play | réels | — | moyen | gardés, accessibles depuis le profil et les parties |
| Global (base commune) | aucune : la base n'a jamais été activée | profil | faible | **supprimé** (l'adresse mène à l'accueil) |
| Menu | 10 entrées | — | — | **5 entrées** : Importer, Analyser, Parties, Profil, RetroChess (+ Compte, Réglages en bas) |

Aucune fréquence d'utilisation n'est mesurée par le site (pas de suivi d'audience) : les décisions reposent sur les doublons et le coût.
Aucune donnée n'a été supprimée : bibliothèque, analyses et résultats restent dans le navigateur ; les anciennes adresses redirigent.

## 2. Analyser toutes mes parties (`#/{joueur}/analyze`)

- File calculée à partir de la bibliothèque de l'appareil (`src/analysis/campaign.ts`) : chaque partie est **terminée**,
  **en attente**, **en cours**, **en erreur** ou **à refaire**, comptée une seule fois (empreinte du PGN).
- Terminée = analyse finale, au moins aussi profonde que le mode, faite par Stockfish 17 ou plus récent ayant atteint sa
  profondeur. Une analyse rapide est approfondie par le mode approfondi ; rien n'est refait inutilement.
- À refaire (obsolète) = ancienne version de Stockfish ou profondeur non atteinte : refaite seulement si on le demande.
- Modes rapide (profondeur 10) et approfondi (14), passage de l'un à l'autre, pause, reprise, annulation des tâches en
  attente, relance des erreurs, chargement de tout l'historique Chess.com.
- Ordre : la partie ouverte à l'écran d'abord (y compris pendant la campagne), puis les plus récentes.
- Concurrence : 1 partie à la fois sur téléphone, jusqu'à 3 sur ordinateur (cœurs − 1), moteurs partagés avec la revue.
- Temps restant estimé à partir des parties déjà analysées sur l'appareil (aucune estimation avant 3 parties).
- Persistance : la campagne (localStorage) et le statut de chaque partie (IndexedDB) survivent au rechargement et à la
  fermeture ; la campagne reprend seule à la visite suivante.
- **Limite, dite sur la page** : l'analyse tourne dans le navigateur. Elle continue dans un onglet en arrière-plan,
  s'arrête quand le navigateur est fermé. Un traitement côté serveur demanderait des machines qui font tourner Stockfish
  (coût et capacité réels, non engagés) : non réalisé.

## 3. Mon profil de joueur (`#/{joueur}/profile`, page d'arrivée d'un joueur)

- Identité, classement par cadence avec évolution, parties, analysées, victoires, précision, gaffes et erreurs par partie
  (chaque chiffre dit sur combien de parties il repose et ouvre ces parties).
- **Archétypes au centre**, illustrés : indicateurs réels contre seuils, confiance, nombre de parties, exemples ; aucun
  archétype sans données suffisantes ; plusieurs peuvent coexister ; « pourquoi pas les autres ».
- **Évolution** : première moitié contre seconde moitié des analyses faites de la même façon (même moteur et version,
  même profondeur, finales) ; au moins 15 parties par moitié ; archétypes apparus ou disparus ; « stable » sous 1 point
  de précision ou 0,1 erreur par partie.
- Forces et faiblesses, performances par couleur, cadence et phase, ouvertures préférées.
- Comparaisons, quatre catégories jamais mélangées : adversaires (mêmes parties), utilisateurs NeuilleChess (base
  commune, non activée), échantillon public Chess.com (référence estimée par tranche Elo, cadence, couleur), et aucune
  « moyenne de tous les joueurs Chess.com ».

### Formules
- Précision d'une partie : moyenne des précisions par coup (formule de `stats/stats.ts`, à partir des chances de gain).
- Gaffes, erreurs par partie : moyenne par partie analysée des coups classés gaffe (erreur + gaffe).
- Victoires : victoires / parties terminées.
- Archétypes : `stats/archetypes.ts` (seuils et confiance : élevée si échantillon ≥ 2 × minimum et marge ≥ 10 %,
  faible si une valeur est à moins de 3 % d'un seuil).

## 4. Références Chess.com

- Source : l'API publique de Chess.com (`api.chess.com/pub/…`) uniquement : listes publiques de joueurs par pays,
  archives mensuelles de parties. Requêtes en série, User-Agent avec contact, respect des 429 et de `Retry-After`
  (`scripts/references/client.ts`). Aucun pseudonyme n'est conservé (hachage avec sel).
- Échantillon : joueurs tirés au hasard par pays, quotas par tranche de 200 points et cadence, au plus 10 parties par
  joueur et par case, chaque joueur pesant autant. Ce n'est **pas** la population Chess.com.
- Seuils d'affichage : 30 joueurs et 200 parties par case (20 et 100 par couleur).
- État : **aucune référence publiée**. La collecte attend le jeton Cloudflare, et toute référence doit être validée par
  une personne avant affichage (`references/validated.json`). Le profil le dit au lieu d'afficher un chiffre.
- Enrichissement progressif : chaque exécution ajoute des parties sans refaire les anciennes ; les cases deviennent
  affichables quand elles franchissent les seuils.

## 5. Identité visuelle
- Nouvelle planche de Neuille et nouveau logo (`assets/brand/`), découpés par `scripts/brand/cut.py` dans
  `public/brand/`. Une vignette de la planche (geste grossier) n'est volontairement pas utilisée.
- Chaque archétype a son dessin ; titres en sans-serif gras.

## 6. Tests
- 161 tests unitaires (dont la campagne : états, doublons, priorité, 5 000 parties planifiées en moins de 200 ms,
  persistance ; l'évolution sur analyses comparables).
- Parcours navigateur : principal, **campagne** (déjà analysées non refaites, doublon compté une fois, démarrage,
  pause, rechargement en pause, reprise, priorité à la partie ouverte, fermeture puis réouverture du navigateur avec
  reprise automatique, fin, annulation, profil vide puis rempli, mobile), parcours complet sur 1 500 parties
  (22 adresses, anciennes adresses redirigées, aucun lien mort, aucun débordement mobile), comptes, Fair Play, RetroChess.
- Performance (Node, 3 000 parties analysées) : archétypes 0,4 s, évolution 0,3 s, constats 0,5 s, planification 2 ms ;
  dans le navigateur (1 500 parties) : profil 0,35 à 0,45 s, page Analyser 0,4 à 0,6 s.
- Le double de test du moteur annonce maintenant « Stockfish 19 » et la profondeur demandée, pour que ses analyses
  comptent comme complètes ; les parties de test ont des en-têtes comme celles de Chess.com (sinon des PGN identiques
  sans en-têtes sont, à juste titre, une seule partie).
