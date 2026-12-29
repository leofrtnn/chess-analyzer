# NeuilleChess — Chess.com game analyzer and coach

Enter a Chess.com username, load real games from the public API, analyze them with Stockfish in the browser.
French interface with an original mascot (Neuille), move-by-move teaching comments, player profile,
playing-style radar, weaknesses, openings and goals, PGN import, zoomable advantage and progress curves,
a training centre built from your own mistakes, player comparison, and a weekly coach (the mascot is Neuille).
The website works on its own (no account, no secret). An optional server adds a shared database and global statistics.

A game can also be brought in by its link. Lichess exports it directly. Chess.com's public API has no lookup by
link, so the game is searched in the monthly archives of one of its players (`src/library/link.ts`). The history
stays on the device.

*RetroChess* (`#/@retro`, `src/retro/`) replaces play against bots: rebuild a target position from the initial
position in an exact number of half-moves, playing both sides; every legal sequence that reaches it exactly is accepted.
Puzzles are generated and verified offline (`scripts/retro/generate.ts`: an exhaustive solver counts every solution).
Games played against bots in earlier versions stay in the library under "Mes imports".

## Run it
Needs Node 22.13+.

    npm install
    npm run dev        # downloads Stockfish, builds, serves http://localhost:5173
    npm test           # chess rules (perft), PGN, classification, API mapping
    npm run typecheck
    npm run build      # output in dist/

`npm run dev` does not watch files: run it again after a change.

## Deploy the website
GitHub Pages: Settings > Pages > Source "GitHub Actions"; every push to `main` deploys.
After deploying, analyze one game and check the engine name under "How moves are classified".

## Shared analyses (Cloudflare, free)
`server-cf/worker.ts` keeps analyses of public Chess.com games in a D1 database, so that a game analysed once is
available to every visitor and every device. To switch it on:

1. Create a free account on cloudflare.com and open **Workers & Pages** once (this registers your `workers.dev` name).
2. Create an API token (My Profile → API Tokens → template **Edit Cloudflare Workers**, then add the permission **Account · D1 · Edit**).
3. In the GitHub repository: Settings → Secrets and variables → Actions, add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
4. Run `bash scripts/deploy-server.sh` by hand with those two variables set, then publish the site with the `apiUrl`
   it writes into `dist/config.json`.

No workflow deploys it any more: publishing the site (`pages.yml`) never touches a Worker or a database.

Limits: analyses are computed in visitors' browsers, so the server can check that an upload matches its game but not
that its scores are genuine. PGN imports are never sent. Without the secrets, analyses stay in the browser; the
*Importer* page can save them to a file and restore them.

## Neuille, the coach (her own AI, no model to download, no limit)
Everything is written in this repository and runs in the page. `src/neuille/brain.ts` is a small text classifier that
learns from example sentences when the page opens. `offline.ts` then computes the answer from Stockfish, the board
(`look.ts`), the player's games and the lessons in `knowledge.ts`. No language model, no key, no quota, nothing to pay.
It only talks about chess, and says so when it does not understand.
`text.ts` fixes shorthand and typos, the answer keeps a memory of the subject (`Ctx`), `knowledge.ts` and `openings.ts`
hold the lessons. It is not a language model: unusual wordings can still be misread (measures in `tests/validation/RESULTS.md`). The optional Cloudflare Worker above only adds a
personal sync code for settings and conversations.

## Optional server (shared database, background workers, global statistics)
GitHub Pages only serves static files, so the server needs its own host (a small VPS or any container host)
with a persistent disk and HTTPS.

    npm run engine && npm run server                                # without Docker
    docker build -f server/Dockerfile -t neuillechess-server .      # with Docker
    docker run -d -p 8787:8787 -v neuillechess:/data -e ALLOWED_ORIGIN=https://neuillechess.com neuillechess-server

Then set `{ "apiUrl": "https://your-server" }` in `public/config.json` and push.
Put it behind a reverse proxy that sets `X-Forwarded-For` (used by the rate limit) and terminates HTTPS.
Once configured, games loaded from Chess.com are sent to this database; say so to your visitors.
Variables are listed in `.env.example` (set them in the environment; the file is not loaded automatically):
`PORT`, `DATABASE_PATH`, `STOCKFISH_PATH`, `WORKERS` (keep below the CPU count), `DEPTH`, `ALLOWED_ORIGIN`.

API: `POST /api/games` (PGN only, never results), `GET /api/analysis/:id`, `GET /api/events` (SSE),
`GET /api/stats/global`, `GET /api/health` (queue and engine counters).
The queue is stored in SQLite: jobs interrupted by a restart are resumed, a game is analyzed once whatever
the number of senders, and both players share that analysis.

## Performance
`tests/perf/` measures a synthetic 600-game account with the CPU slowed 4× (`tsx tests/perf/fixtures.ts`, serve `dist/`,
then `node tests/perf/perf.cjs`). The mascot drawings live in `public/brand/`.

## Architecture
    src/api/        Chess.com client (serial requests, retry on 429)
    src/chess/      rules, FEN, SAN, PGN and clock parsing
    src/engine/     UCI client, priority scheduler; Stockfish runs in Web Workers
    src/library/    PGN files, fingerprints, server client
    server/         HTTP API, SQLite database, job queue, Stockfish processes
    src/analysis/   evaluation, accuracy, move classification
    src/stats/      profile figures, style, weaknesses, goals, coach rules
    src/storage/    IndexedDB (games, analyses, positions), localStorage (recent, favorites)
    src/components/ board, original SVG pieces and mascot, coach bubble, charts
    src/pages/      home, games, review, profile, compare
    scripts/        build (esbuild + Tailwind), engine download

`.github/workflows/smoke.yml` analyzes a game with the real engine in a headless browser.

## Engine
The build downloads Stockfish 19 lite (single thread) from the
[stockfish.js releases](https://github.com/nmrugg/stockfish.js). If it is missing, the app loads
Stockfish 10 from cdnjs: weaker and slower. Depths: Fast 10, Standard 14, Deep 18, each with a time cap.
Stockfish is GPL-3.0; keep that in mind if you redistribute the site.

## Pieces and sounds
The piece drawings (`public/pieces`) are open sets collected by Lichess, unchanged, each under its author's
licence (GPL, MIT, Apache 2.0, CC0): see `public/pieces/CREDITS.txt` and `public/pieces/LICENSES`.
The sounds are not recordings: `src/sound/sfx.ts` synthesizes them (struck wooden resonances), so no audio file
from another site is used.

## Method and limits
- Accuracy and labels use the Lichess win-probability and move-accuracy formulas and this app's thresholds
  (see `src/analysis/analyze.ts`). They are **not** Chess.com's. Chess.com accuracy is shown when the API gives it.
- "Rating before" is the rating after the previous rated game of the same cadence in the same month, else "—".
- Missed tactic: a capture or check that was best, where the played move lost more than 10 points of winning chances.
- Brilliant detection is a heuristic and can miss or over-credit sacrifices.
- There is no "Book" label. Variants (Chess960 etc.) are ignored.
- Comments are rule-based (`src/analysis/explain.ts`), from the position and Stockfish lines; no AI model.
- Playing-style scores are this app's indicators; a dimension with too little data stays undetermined.
- Active days and history charts cover loaded months only.
- The latest 3 months load first; older months on demand. Statistics only cover loaded and analyzed games.
- Analyses are first quick (provisional), then complete. Positions already searched are reused.
- Without the server, analyses stay in this browser, background analysis stops when the site is closed,
  and there are no global statistics.
- The server has no user accounts; its statistics cover every game sent to it, not all Chess.com games.
