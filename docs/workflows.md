# Audit des workflows GitHub Actions (avant fusion dans main)

Vérifié le 14/12/2026 sur `refonte-resume` (commit de fusion préparé à partir de 174606b et suivants).
État des secrets constaté par le contrôle en lecture seule du workflow References (exécution 49349137831) :
**`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `REFERENCE_SALT`, `D1_DATABASE_ID` : tous absents.**
Aucun secret n'a été créé, modifié ni supprimé.

| Workflow | Déclencheurs | Sur une fusion dans main | Déploie le site | Déploie un Worker | Crée / modifie une base D1 | Secrets utilisés |
|---|---|---|---|---|---|---|
| `pages.yml` — Deploy to GitHub Pages | push sur `main`, manuel | **oui** | **oui** (GitHub Pages) | **non** (étape de l'ancienne base partagée retirée le 14/12 avec l'accord du propriétaire) | non | aucun |
| `smoke.yml` — Real engine check | push sur `main`, manuel | oui (test seulement) | non | non | non | aucun |
| `ci.yml` — CI | push sur `refonte-resume`, pull request, manuel | non (sauf pull request : test seulement) | non | non | non | aucun |
| `references.yml` — References | push sur `refonte-resume` modifiant `references/request.json`, manuel | non | non | non | **oui** quand le jeton existe : crée la base `neuillechess` (mode check) et écrit les tables `ref_*` (mode run) | `CLOUDFLARE_API_TOKEN` (+ facultatifs) |
| `account.yml` — Account server | manuel uniquement | non | non | **oui**, `neuillechess-account`, sur `api.neuillechess.com` seulement si la zone est sur Cloudflare (sinon arrêt explicite) | **oui**, crée `neuillechess-accounts` | `CLOUDFLARE_API_TOKEN` (+ `CLOUDFLARE_ACCOUNT_ID` facultatif) |
| `bots.yml` — Bot levels | — | supprimé avec le jeu contre les bots | — | — | — | — |

## Ce que déclenche la fusion de refonte-resume dans main
1. `pages.yml` : tests, vérification des types, build, puis publication du site statique. **Aucun Worker, aucune base,
   aucun secret**, quels que soient les secrets créés plus tard.
2. `smoke.yml` : test du vrai Stockfish et de la politique CSP sur le code fusionné. Ne déploie rien.
3. Rien d'autre : `references.yml` ne réagit qu'à `refonte-resume`, `account.yml` n'est que manuel, `ci.yml` ne réagit pas
   à un push sur `main`.

## Rôle des deux secrets Cloudflare
- `CLOUDFLARE_API_TOKEN` : seul secret nécessaire pour le serveur de comptes (`account.yml`, manuel) et les références.
- `CLOUDFLARE_ACCOUNT_ID` : facultatif (le compte est trouvé à partir du jeton). Il n'a plus aucun effet sur la
  publication du site. L'ancienne base partagée (`server-cf/`) n'est plus déployée par aucun workflow ;
  `scripts/deploy-server.sh` reste disponible pour un déploiement manuel délibéré.
