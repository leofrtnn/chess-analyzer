# Références par tranche Elo

Objectif : comparer un joueur aux joueurs de même niveau, avec la même méthode que ses statistiques personnelles. Aucune référence n'apparaît sur le site tant qu'elle n'est pas fiable et validée par une personne.

## Chaîne de traitement

1. **Collecte** (`scripts/references/pipeline.ts`, `collect`) : joueurs tirés au hasard (graine reproductible) dans les listes publiques par pays de Chess.com, puis leurs parties récentes (2 derniers mois, au plus 120 jours). Quotas par tranche et par cadence : une case pleine ne reçoit plus de parties.
2. **Déduplication** : empreinte de l'URL de la partie (clé primaire). Une partie vue chez ses deux joueurs n'est stockée qu'une fois ; un joueur déjà tiré n'est plus retiré.
3. **Analyse** (`analyse`) : le code d'analyse du site (`analyzeGame`, `buildMoves`, mêmes catégories et même précision), Stockfish 19 lite (même fichier que le site), profondeur Standard (14) atteinte à chaque position. Plusieurs processus, une partie à la fois chacun.
4. **Agrégation** (`buildReference`) : recalculée entièrement à chaque fois à partir des faits stockés (peu coûteux). Chaque joueur pèse autant : moyenne par joueur, puis médiane et quartiles entre joueurs. Au plus 10 parties par joueur et par case.
5. **Validation** : le fichier produit (`elo-bands.json`) n'est publié dans `public/references/` qu'après relecture ; son identifiant de jeu de données est alors inscrit dans `references/validated.json`. Le site ignore tout fichier non validé et toute case sous les seuils.

## Ce qui est conservé

Par partie : empreinte, source, date, cadence, cadence brute, Elo des deux joueurs au moment de la partie, résultat, coups en notation algébrique (sans en-têtes, sans commentaires). Les joueurs ne sont jamais stockés en clair : seulement un hachage HMAC avec un sel secret (`REFERENCE_SALT`). Par côté analysé : précision, erreurs, gaffes, imprécisions, perte moyenne, part de bons coups, précision par phase, moteur, profondeur, version de méthode.

## Seuils et contrôles

- Case tranche × cadence : 30 joueurs et 200 parties ; case par couleur : 20 joueurs et 100 parties. Sinon « Données insuffisantes ».
- Exclusions comptées et publiées : parties de moins de 10 demi-coups, précision ou perte impossibles, classement hors 100–3500, autre moteur, autre profondeur, autre version de méthode, doublons, joueurs surreprésentés.
- Tranches : moins de 800, puis par 200 points jusqu'à 2400 et plus.
- Biais connus : seuls les joueurs qui affichent un pays figurent dans les listes ; les listes contiennent beaucoup de comptes peu classés ; les hautes tranches sont rares. Ce n'est pas un échantillon représentatif de tous les joueurs, et le site le dit.

## Exécution (GitHub Actions, `.github/workflows/references.yml`)

- Aucune planification : chaque exécution est demandée en modifiant `references/request.json` sur `refonte-resume` (ou, une fois le workflow sur la branche par défaut, par un lancement manuel).
- `{"mode": "check"}` : présence des secrets (jamais leur valeur), accès à D1, migrations du schéma, tables et index, historique des exécutions précédentes. Rien n'est collecté.
- `{"mode": "pilot"}` : base SQLite jetée à la fin, sel tiré pour l'exécution.
- `{"mode": "run", "config": {...}}` : base D1 persistante, dans les limites écrites dans la demande (`maxNewGames`, `maxGames`, `maxPlayers`, `budgetMinutes`). Nécessite un seul secret, `CLOUDFLARE_API_TOKEN` (permission D1 en écriture) : le compte est trouvé, la base D1 « neuillechess » créée si besoin par le mode `check`, et le sel de hachage tiré une fois puis gardé dans la base. `CLOUDFLARE_ACCOUNT_ID`, `D1_DATABASE_ID` et `REFERENCE_SALT` restent possibles pour forcer un choix.
- Protections : groupe de concurrence GitHub, verrou dans la base (10 min renouvelées toutes les 2 min ; une exécution tuée le perd au plus tard 10 min après), reprise des parties interrompues (bail de 8 min), trois essais par partie, budget de temps, une requête à la fois vers Chess.com avec pause et respect de `Retry-After`.
- Contrôle final de chaque exécution : aucun pseudo vu pendant l'exécution ni aucun secret ne doit apparaître dans le journal ou le résumé, sinon l'exécution échoue.
- Le workflow ne peut pas écrire dans le dépôt (`contents: read`) et ne déploie rien. Les résultats sortent dans le journal et en artefact.
