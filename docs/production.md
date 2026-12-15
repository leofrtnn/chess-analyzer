# Mise en production de NeuilleChess — préparation (étape 5)

État au 14 décembre 2026 (phase finale) : le site statique est publié depuis `main` après fusion de `refonte-resume`
(voir le rapport de livraison). Aucun Worker ni aucune base D1 n'est déployé : **le secret `CLOUDFLARE_API_TOKEN`
n'existe pas** (contrôle en lecture seule du 14/12 à 17 h 33 UTC), et le domaine neuillechess.com est géré chez IONOS.
Aucun service n'est décrit ici comme fonctionnel en production tant qu'il n'y a pas été testé.

Audit des workflows : `docs/workflows.md`.

## 1. Services

| Service | Rôle | Hébergement | Déclenchement | État |
|---|---|---|---|---|
| Site | application (React, Stockfish dans le navigateur) | GitHub Pages, domaine neuillechess.com | `pages.yml` à chaque push sur `main` | en production (version de `main`) |
| Moteur | Stockfish 19 lite (GPL-3.0) servi par le site ; secours Stockfish 10 sur cdnjs | GitHub Pages | téléchargé au build (`npm run build`) | en production |
| Base partagée d'analyses (Supabase, choisie) | `supabase/shared.sql` : table `shared_analyses` lisible par tous, écriture seulement par la fonction `publish_analysis` ; le navigateur y accède avec la clé publique du projet | Supabase, projet `neuillechess` (haphlfhhbumihlihczih, Irlande) | SQL appliqué le 15/12/2026 ; `supabaseUrl` et `supabaseKey` (clé publique) dans `public/config.json` | créée, branchée sur la branche de travail |
| Base partagée d'analyses (variante Cloudflare, non utilisée) | `server-cf/` : Worker `neuillechess-api`, tables `shared`, `sync`. Chaque analyse reçue est revérifiée par l'appareil qui la reçoit (`src/library/verify.ts` : 6 positions au hasard + les erreurs annoncées) | Cloudflare Workers + D1 `neuillechess` | `shared.yml`, manuel uniquement ; puis `apiUrl` dans `public/config.json` | jamais déployée |
| Serveur de comptes | `server-account/` : sessions, profils associés, synchronisation | Worker `neuillechess-account` + D1 `neuillechess-accounts` + tâche planifiée toutes les 30 min | `account.yml`, manuel uniquement | jamais déployé |
| Références par tranche Elo | collecte et agrégation | GitHub Actions + D1 `neuillechess` (tables `ref_*`) | `references.yml` : commit de `references/request.json` sur `refonte-resume`, ou manuel | pilotes jetables faits ; aucune référence validée |
| API publique Chess.com | parties, profils | Chess.com | — | utilisée (lecture seule, sans compte) |

La publication du site ne déploie plus jamais de Worker ni de base, quels que soient les secrets.

## 2. Configuration

`public/config.json` (publié avec le site, donc public : aucun secret) :

| Clé | Valeur | Effet si vide |
|---|---|---|
| `supabaseUrl`, `supabaseKey` | projet Supabase et sa clé publique (« publishable » / « anon », faite pour être dans le navigateur ; jamais la clé `service_role`) | prioritaires sur `apiUrl` |
| `apiUrl` | adresse de la base partagée (écrite automatiquement par `deploy-server.sh`, qui garde désormais les autres clés) | analyses gardées sur chaque appareil |
| `accountApi` | adresse du serveur de comptes, idéalement `https://api.neuillechess.com` | page « Mon compte » : « comptes pas encore activés » |

Worker de comptes (`server-account/wrangler.toml`, variable non secrète) : `ALLOWED_ORIGINS =
https://neuillechess.com,https://www.neuillechess.com`.

## 3. Secrets (GitHub › Settings › Secrets › Actions)

| Secret | Obligatoire | Utilisé par | Droits |
|---|---|---|---|
| `CLOUDFLARE_API_TOKEN` | oui | comptes, références (et base partagée) | Account › D1 › Edit ; Account › Workers Scripts › Edit (+ droits sur la zone DNS si le Worker est rattaché à api.neuillechess.com) |
| `CLOUDFLARE_ACCOUNT_ID` | non (trouvé à partir du jeton) | surcharge facultative (plus aucun effet sur la publication du site) | — |
| `REFERENCE_SALT` | non (créé et gardé dans la base) | références | — |
| `D1_DATABASE_ID` | non | références | — |

Aucun secret dans le code, dans `config.json` ni dans le navigateur. Le jeton n'est jamais affiché par les scripts.

## 4. Bases de données et migrations

- `neuillechess-accounts` (nouveau, séparé) : données personnelles des comptes. Migrations versionnées dans
  `server-account/migrations.ts`, appliquées au premier appel du Worker et enregistrées dans `meta.schema_version`.
  Une migration publiée n'est jamais modifiée : on en ajoute une.
- `neuillechess` : analyses partagées (`shared`, `sync`) et références (`ref_*`), schémas créés au premier usage.
- Les deux bases n'ont aucune table en commun ; la séparation permet de sauvegarder, exporter ou effacer les données
  personnelles indépendamment.

## 5. Domaines et CORS

- Site : `neuillechess.com` (GitHub Pages, domaine chez IONOS).
- Serveur de comptes sur **`api.neuillechess.com`** : même site que la page, donc session dans un cookie HttpOnly que
  les scripts ne peuvent pas lire. Il faut que la zone DNS de neuillechess.com soit gérée par Cloudflare : ajouter le
  domaine sur Cloudflare (offre gratuite), puis remplacer chez IONOS les serveurs de noms par ceux indiqués par
  Cloudflare, en recréant d'abord les enregistrements GitHub Pages (A/AAAA vers GitHub, CNAME www) dans Cloudflare.
- `scripts/deploy-account.ts` vérifie la zone : si elle n'est pas active sur le compte Cloudflare, **il s'arrête** et
  explique pourquoi. Le mode `…workers.dev` (jeton gardé dans le navigateur, protection réduite) n'est utilisé que si
  `ALLOW_WORKERS_DEV=1` est donné explicitement : jamais de repli silencieux.
- CORS : seules les origines listées ; requêtes avec identifiants ; préflight pour tout POST JSON.

## 6. Coûts et limites (tarifs Cloudflare et GitHub vérifiés le 14/12/2026)

| Poste | Offre gratuite | Ce que NeuilleChess en fait |
|---|---|---|
| GitHub Pages | site ≤ 1 Go, ~100 Go/mois de bande passante (limite souple) | site et moteur : quelques Mo, large marge |
| Workers Free | 100 000 requêtes/jour, **10 ms de CPU par requête**, 50 sous-requêtes, 5 tâches planifiées par compte | API de comptes : suffisant ; **synchronisation : risquée** (CPU) |
| D1 Free | 5 M lignes lues/jour, 100 000 écrites/jour, 500 Mo par base, 5 Go en tout, **50 requêtes D1 par exécution**, Time Travel 7 jours | ~1,5 Ko par partie : 100 joueurs × 12 mois ≈ 270 Mo |
| Workers Paid | 5 $/mois : CPU 30 s (jusqu'à 5 min), 1 000 requêtes D1 par exécution, Time Travel 30 jours | recommandé dès que la synchronisation serveur est ouverte à plusieurs joueurs |

Mesures prises pour l'offre gratuite : écriture des parties par lots de 20 (un mois de 140 parties = 7 requêtes au lieu
de 140) ; passe de synchronisation bornée à 12 requêtes Chess.com. Reste non mesuré en conditions réelles : le temps CPU
d'une passe sur un gros mois (analyse JSON) face à la limite de 10 ms.

## 7. Sauvegarde et restauration

- D1 garde un historique de 7 jours (gratuit) ou 30 jours (payant) : restauration à un instant donné avec
  `wrangler d1 time-travel restore <base> --timestamp=<date ISO>` (vérifier d'abord avec `time-travel info`).
- Export complet avant toute migration ou fusion importante : `wrangler d1 export neuillechess-accounts --output
  sauvegarde.sql` (fichier contenant des données personnelles : ne pas le mettre dans Git).
- Données des appareils : chaque navigateur garde ses parties et analyses (IndexedDB) ; la carte « Sauvegarde » de la
  page d'import (`#/@import`) exporte un fichier JSON restaurable.

## 8. Retour arrière

- Site : `git revert` du commit de fusion sur `main` (ou nouveau push de 8e14a63) ; `pages.yml` redéploie en quelques
  minutes. Les données des navigateurs restent compatibles (aucun changement de format destructif : champs ajoutés
  seulement, comme `reached`).
- Serveur de comptes : `wrangler rollback` vers la version précédente du Worker ; pour couper les comptes sans toucher au
  Worker, vider `accountApi` dans `config.json` (le site retombe sur « comptes pas encore activés »).
- Base : Time Travel (ci-dessus). Les migrations n'effacent jamais de colonne.

## 9. Tests à faire après chaque déploiement

1. Site : page d'accueil, recherche d'un vrai pseudo, chargement de ses parties, analyse d'une partie avec le **vrai**
   Stockfish (console sans erreur, en particulier sans refus de la politique CSP), Game Review, Statistiques, Wrapped,
   Fair Play (page privée), sur ordinateur et téléphone.
2. Serveur de comptes : `GET /api/account/health` ; suivi d'un profil ; preuve par code sur un compte de test ;
   synchronisation manuelle ; vérifier dans le navigateur que le jeton n'est pas dans `localStorage` (cas
   api.neuillechess.com) ; connexion d'un 2e appareil par code ; déconnexion de tous les appareils ; suppression du
   compte de test ; tâche planifiée visible dans les journaux du Worker au bout de 30 min.
3. En-têtes : réponses de l'API avec `cache-control: no-store`, `x-content-type-options`, cookie `HttpOnly; Secure`.
4. Retour arrière répété une fois à blanc avant d'ouvrir les comptes au public.
