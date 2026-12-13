# NeuilleChess — Chess.com game analyzer and coach

Enter a Chess.com username, load real games from the public API, analyze them with Stockfish in the browser.
French interface with an original mascot (Pio), move-by-move teaching comments, player profile,
playing-style radar, weaknesses, openings and goals, PGN import, zoomable advantage and progress curves.
The website works on its own (no account, no secret). An optional server adds a shared database and global statistics.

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
