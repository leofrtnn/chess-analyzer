# Serveur de comptes NeuilleChess

Associe durablement un profil Chess.com à un compte NeuilleChess et synchronise ses parties côté serveur.
Même code dans un Worker Cloudflare (D1) et en local (SQLite, Node 22).

## Statuts d'un profil

- **Non associé** : aucun lien.
- **Suivi** : ajouté sans preuve. Affiché « Suivi · propriété non vérifiée ».
- **Vérifié** : l'utilisateur a écrit un code à usage unique (`NEUILLE-XXXXXX`) dans le champ « Lieu » ou « Nom » de son profil Chess.com ; le serveur l'a relu par l'API publique. La dernière preuve l'emporte : un autre compte qui avait vérifié le même profil repasse en « suivi ».

Aucun mot de passe Chess.com n'est demandé ni stocké. Codes : valables 30 min, 5 essais, une seule utilisation, stockés hachés.

## Comptes et sessions

- Un compte naît à la première association. Session : jeton aléatoire de 256 bits, stocké haché côté serveur, 90 jours glissants. Sur le même site que la page (api.neuillechess.com pour neuillechess.com), il voyage dans un cookie `__Host-neuille_session` HttpOnly, Secure, SameSite=Lax, illisible par les scripts de la page. Sur un autre site (adresse `…workers.dev`), le navigateur bloquerait ce cookie : le site demande alors le jeton (`x-neuille-session: bearer`) et le garde dans localStorage, lisible par un script injecté — d'où la politique CSP de la page et la recommandation d'un domaine `api.neuillechess.com`.
- « Déconnecter tous mes appareils » supprime toutes les sessions du compte.
- Nouvel appareil : code de connexion à usage unique (10 min) affiché sur un appareil connecté, ou nouvelle preuve sur le profil vérifié.
- Dissociation d'un profil, déconnexion, suppression du compte : les parties et l'historique d'un profil que plus personne ne suit sont effacés.
- OAuth Chess.com (OpenID Connect, https://oauth.chess.com) : la route `/api/account/oauth/chesscom` répond 501 tant que Chess.com n'a pas accordé d'identifiant client. Les liens ont déjà un champ `method` (`profile-code` aujourd'hui, `oauth` demain).

## Synchronisation

- Passe bornée (12 requêtes Chess.com), une requête à la fois, ETag sur les archives et les mois : un mois inchangé coûte une réponse 304.
- 3 derniers mois au départ, puis un mois plus ancien par passe jusqu'à 12 mois. Un mois terminé n'est plus jamais redemandé.
- Progression enregistrée après chaque mois ; bail de 5 min contre les passes simultanées ; une passe interrompue reprend où elle s'était arrêtée.
- Déclenchement : toutes les 30 min par le Worker (3 profils non synchronisés depuis 1 h), ou à la demande (1 fois par 2 min et par compte).
- États visibles : synchronisé, en cours, nécessaire (plus de 6 h ou passe incomplète), erreur, jamais.
- Le site récupère les nouvelles parties du serveur (`/api/account/games?after=`) et les ajoute à sa bibliothèque, qui déduplique.

## Sécurité

Origines autorisées (CORS avec identifiants) et refus des autres ; avec le cookie, toute requête qui modifie quelque chose doit venir d'une origine autorisée et être en JSON (pas de formulaire d'un autre site) ; corps limité à 4 Ko, pseudos validés avant toute requête, réponses de Chess.com vérifiées, limites par adresse, par pseudo et par compte, aucun identifiant interne dans les réponses, erreurs internes masquées. Une demande de connexion par code ne dit pas si un profil est associé à un compte : seul son propriétaire l'apprend, après la preuve. Nettoyage à chaque passe planifiée : sessions et codes expirés, fenêtres de limitation de plus d'un jour, historique de synchronisation de plus de 90 jours. Base D1 dédiée (`neuillechess-accounts`), séparée des analyses partagées et des références.

## Local

    FAKE_CHESSCOM=1 npx tsx server-account/dev.ts   # Chess.com simulé (tests du navigateur)
    npx tsx server-account/dev.ts                   # vraie API publique Chess.com

Puis mettre `"accountApi": "http://localhost:8788"` dans `public/config.json` (sans le pousser).

## Mise en service (pas encore faite)

1. Secret GitHub `CLOUDFLARE_API_TOKEN` (D1 Edit + Workers Scripts Edit).
2. Actions › Account server › Run workflow (une fois le workflow sur la branche par défaut) : trouve ou crée la base D1, déploie le Worker.
3. Mettre l'adresse `…workers.dev` du Worker dans `public/config.json` (`accountApi`).

Limite connue : sur l'offre gratuite, un Worker dispose de 10 ms de calcul par exécution ; le traitement d'un gros mois de parties peut la dépasser. L'offre payante (5 $/mois) lève cette limite.
