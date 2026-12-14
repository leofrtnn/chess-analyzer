# Audit des workflows GitHub Actions (avant fusion dans main)

Vérifié le 14/12/2026 sur `refonte-resume` (commit de fusion préparé à partir de 174606b et suivants).
État des secrets constaté par le contrôle en lecture seule du workflow References (exécution 49349137831) :
**`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `REFERENCE_SALT`, `D1_DATABASE_ID` : tous absents.**
Aucun secret n'a été créé, modifié ni supprimé.

| Workflow | Déclencheurs | Sur une fusion dans main | Déploie le site | Déploie un Worker | Crée / modifie une base D1 | Secrets utilisés |
|---|---|---|---|---|---|---|
| `pages.yml` — Deploy to GitHub Pages | push sur `main`, manuel | **oui** | **oui** (GitHub Pages) | **ancienne base partagée `neuillechess-api`, seulement si `CLOUDFLARE_API_TOKEN` ET `CLOUDFLARE_ACCOUNT_ID` existent** (`scripts/deploy-server.sh` s'arrête sinon, code 0) | idem : crée la base `neuillechess` si les deux secrets existent | les deux secrets Cloudflare |
| `smoke.yml` — Real engine check | push sur `main`, manuel | oui (test seulement) | non | non | non | aucun |
| `ci.yml` — CI | push sur `refonte-resume`, pull request, manuel | non (sauf pull request : test seulement) | non | non | non | aucun |
| `references.yml` — References | push sur `refonte-resume` modifiant `references/request.json`, manuel | non | non | non | **oui** quand le jeton existe : crée la base `neuillechess` (mode check) et écrit les tables `ref_*` (mode run) | `CLOUDFLARE_API_TOKEN` (+ facultatifs) |
| `account.yml` — Account server | manuel uniquement | non | non | **oui**, `neuillechess-account`, sur `api.neuillechess.com` seulement si la zone est sur Cloudflare (sinon arrêt explicite) | **oui**, crée `neuillechess-accounts` | `CLOUDFLARE_API_TOKEN` (+ `CLOUDFLARE_ACCOUNT_ID` facultatif) |
| `bots.yml` — Bot levels | — | supprimé avec le jeu contre les bots | — | — | — | — |

## Ce que déclenche la fusion de refonte-resume dans main
1. `pages.yml` : tests, vérification des types, build, puis publication du site statique. L'étape « shared analysis
   database » s'exécute mais s'arrête aussitôt : les deux secrets Cloudflare sont absents. **Aucun Worker, aucune base.**
2. `smoke.yml` : test du vrai Stockfish et de la politique CSP sur le code fusionné. Ne déploie rien.
3. Rien d'autre : `references.yml` ne réagit qu'à `refonte-resume`, `account.yml` n'est que manuel, `ci.yml` ne réagit pas
   à un push sur `main`.

## Rôle des deux secrets Cloudflare
- `CLOUDFLARE_API_TOKEN` : seul secret nécessaire pour le serveur de comptes et les références. Seul, il **n'active pas**
  l'ancienne base partagée.
- `CLOUDFLARE_ACCOUNT_ID` : facultatif pour les comptes et les références (le compte est trouvé à partir du jeton).
  **Avec le jeton, il fait déployer l'ancienne base partagée à chaque push sur `main`** par `pages.yml`. Recommandation :
  ne pas le créer. (Retirer cette étape de `pages.yml` a été tenté pendant cette étape mais refusé par le garde-fou de
  sécurité de l'agent, qui ne modifie pas un workflow de déploiement sans accord explicite : à décider par le
  propriétaire.)
