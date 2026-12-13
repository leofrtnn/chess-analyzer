# PlyScope — Chess.com game analyzer

Enter a Chess.com username, load real games from the public API, analyze them with Stockfish in the browser.
No account, no server, no secret, no environment variable (hence no `.env.example`).

## Run it
Needs Node 20+.

    npm install
    npm run dev        # downloads Stockfish, builds, serves http://localhost:5173
    npm test           # chess rules (perft), PGN, classification, API mapping
    npm run typecheck
    npm run build      # output in dist/

`npm run dev` does not watch files: run it again after a change.

## Publish on GitHub
Create an **empty** repository named `chess-analyzer` on github.com, then, in this folder:

    git init
    git add .
    git commit -m "Initial version"
    git branch -M main
    git remote add origin https://github.com/<your-user>/chess-analyzer.git
    git push -u origin main

## Deploy
- **Vercel** (recommended): New Project, import the repository, Deploy. `vercel.json` already sets the build.
- **GitHub Pages**: Settings > Pages > Source "GitHub Actions", then run the "Deploy to GitHub Pages" workflow.

After deploying, analyze one game and check the engine name under "How moves are classified".

## Architecture
    src/api/        Chess.com client (serial requests, retry on 429)
    src/chess/      rules, FEN, SAN, PGN and clock parsing
    src/engine/     UCI client; Stockfish runs in a Web Worker
    src/analysis/   evaluation, accuracy, move classification
    src/stats/      dashboard figures and coach rules
    src/storage/    IndexedDB (analyses), localStorage (recent, favorites)
    src/components/ board, charts, UI
    src/pages/      home, games, review, dashboard, compare
    scripts/        build (esbuild + Tailwind), engine download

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
- The latest 3 months load first; older months on demand. Statistics only cover loaded and analyzed games.
- Analyses are saved in this browser only.
