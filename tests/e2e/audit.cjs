// Whole-site walkthrough on a LARGE synthetic history: every page, every internal link, desktop and mobile.
// Reports page errors, console errors (including Content-Security-Policy refusals), dead links, horizontal overflow
// on mobile and how long each page takes to settle. Games and analyses are SYNTHETIC.
const { chromium } = require('playwright');
const { fingerprint } = require('/tmp/pgnfile.cjs');
const N = Number(process.env.GAMES || 1500), ANALYSED = Number(process.env.ANALYSED || 400);
const now = Math.floor(Date.now() / 1000);
const pgns = [
  '1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0',
  '1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 Be7 5. e3 O-O 6. Nf3 h6 7. Bh4 b6 8. cxd5 Nxd5 9. Bxe7 Qxe7 10. Nxd5 exd5 1/2-1/2',
  '1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. Be3 e5 7. Nb3 Be6 8. f3 Be7 9. Qd2 O-O 10. O-O-O Nbd7 11. g4 b5 12. g5 b4 13. Ne2 Ne8 14. f4 a5 15. f5 a4 16. Nbd4 exd4 17. Nxd4 b3 0-1',
];
const clocks = (p) => { let t = [180, 180], i = 0; return p.replace(/(\d+\. )?([A-Za-z][\w=+#-]*)/g, (m, n, san) => { const s = i++ % 2; t[s] -= (i % 5) * 3 + 1; return `${n || ''}${san} {[%clk 0:${String(Math.floor(t[s] / 60)).padStart(2, '0')}:${String(t[s] % 60).padStart(2, '0')}]}`; }); };
const months = [];
for (let k = 11; k >= 0; k--) { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - k); months.push(`${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`); }
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
let r = 1300;
const games = Array.from({ length: N }, (_, i) => {
  const p = pgns[i % pgns.length], white = i % 2 === 0, tc = ['blitz', 'rapid', 'bullet'][i % 3];
  const res = p.endsWith('1/2-1/2') ? ['agreed', 'agreed'] : p.endsWith('1-0') ? ['win', 'checkmated'] : ['checkmated', 'win'];
  const end = now - Math.round((N - i) * (330 * 86400) / N);
  const d = new Date(end * 1000).toISOString().slice(0, 10).replace(/-/g, '.');
  r += (i % 7) - 3;
  return { url: 'https://www.chess.com/game/live/au' + i, pgn: `[White "${white ? 'auditeur' : 'adv' + i}"]\n[Black "${white ? 'adv' + i : 'auditeur'}"]\n[UTCDate "${d}"]\n[Round "${i}"]\n\n${clocks(p)}`,
    time_control: tc === 'rapid' ? '600' : tc === 'bullet' ? '60' : '180', time_class: tc, end_time: end, rated: true, rules: 'chess',
    eco: 'https://www.chess.com/openings/' + ['Philidor-Defense', 'Queens-Gambit-Declined', 'Sicilian-Defense'][i % 3],
    white: { username: white ? 'auditeur' : 'adv' + i, rating: white ? r : r - 40, result: res[0] }, black: { username: white ? 'adv' + i : 'auditeur', rating: white ? r - 40 : r, result: res[1] } };
});
const monthOf = (g) => { const d = new Date(g.end_time * 1000); return `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };
// synthetic analyses for the most recent games (so that every statistics page has something to show)
const rng = ((s) => () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32))(42);
const results = games.slice(-ANALYSED).map((g) => {
  const white = g.white.username === 'auditeur', moves = [];
  let win = 50;
  for (let ply = 1; ply <= 70; ply++) {
    const c = ply % 2 ? 'w' : 'b', hit = rng() < 0.5, cp = hit ? 0 : Math.round(-Math.log(1 - rng()) * 70), wb = win;
    win = Math.min(99, Math.max(1, win + (c === 'w' ? -1 : 1) * Math.min(30, cp / 8)));
    moves.push({ ply, color: c, san: 'a3', uci: hit ? 'a2a3' : 'b2b3', bestUci: 'a2a3', bestSan: rng() < 0.2 ? 'Nxe5' : 'a3', gap: rng() < 0.25 ? 20 : 5, category: cp > 200 ? 'blunder' : cp > 100 ? 'mistake' : hit ? 'best' : 'good', accuracy: hit ? 100 : 70, cpLoss: cp,
      phase: ply <= 20 ? 'opening' : ply <= 55 ? 'middlegame' : 'endgame', winBefore: wb, winAfter: win, before: { cp: 0 }, after: { cp: 0 }, pv: [], altPv: [], from: 52, to: 44, fenBefore: START, fenAfter: START, missedMate: false, missedTactic: !hit && rng() < 0.1, spent: 3 + rng() * 8 });
  }
  void white;
  return { fp: fingerprint(g.pgn), analysis: { version: 1, engine: 'Stockfish 17 (simulé)', depth: 'standard', date: Date.now(), stage: 'final', moves, total: 70, reached: 14 } };
});

(async () => {
  const browser = await chromium.launch();
  const out = process.env.SHOTS || '/tmp/shots-audit';
  require('fs').mkdirSync(out, { recursive: true });
  const report = [];
  for (const [view, viewport] of [['desktop', { width: 1280, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
    const page = await browser.newPage({ viewport });
    let errors = [];
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text().slice(0, 200)); });
    page.on('response', (x) => { if (x.status() >= 400 && !/api\.chess\.com\/pub\/player\/(nobody|inconnu)/.test(x.url())) errors.push(`HTTP ${x.status()} ${x.url()}`); });
    await page.route(/flagcdn\.com|www\.chess\.com\/bundles|images\.chesscomfiles/, (x) => x.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>' }));
    await page.route('https://api.chess.com/**', (x) => {
      const u = x.request().url(), json = (b) => x.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
      if (!/player\/auditeur/.test(u)) return x.fulfill({ status: 404, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' });
      if (u.endsWith('/archives')) return json({ archives: months.map((m) => `https://api.chess.com/pub/player/auditeur/games/${m}`) });
      const m = u.match(/games\/(\d{4}\/\d\d)$/);
      if (m) { const l = games.filter((g) => monthOf(g) === m[1]); if (process.env.DEBUG) console.log('month', m[1], l.length); return json({ games: l }); }
      if (u.endsWith('/stats')) return json({ chess_blitz: { last: { rating: r }, best: { rating: r + 50 } }, chess_rapid: { last: { rating: r } }, chess_bullet: { last: { rating: r } } });
      return json({ username: 'auditeur', url: 'https://www.chess.com/member/auditeur', avatar: 'https://images.chesscomfiles.com/x.png', joined: now - 400 * 86400, followers: 3 });
    });
    await page.goto('http://localhost:5173/');
    await page.click('text=Suivant').catch(() => {}); await page.click('text=Passer').catch(() => {});
    await page.evaluate(async (rows) => {
      const db = await new Promise((ok, ko) => { const q = indexedDB.open('chess-analyzer', 2); q.onupgradeneeded = () => { const d = q.result; d.createObjectStore('analyses', { keyPath: 'id' }); d.createObjectStore('library', { keyPath: 'id' }).createIndex('owner', 'owner'); d.createObjectStore('results', { keyPath: 'fp' }); d.createObjectStore('positions', { keyPath: 'key' }); }; q.onsuccess = () => ok(q.result); q.onerror = ko; });
      const tx = db.transaction('results', 'readwrite');
      for (const row of rows) tx.objectStore('results').put(row);
      await new Promise((ok) => (tx.oncomplete = ok));
      db.close();
    }, results);
    // first load of the whole history
    let t = Date.now();
    await page.goto('http://localhost:5173/#/auditeur/games');
    await page.waitForSelector('text=/3\\/12 mois chargés/', { timeout: 120000 }).catch(() => errors.push('first months not loaded'));
    const libraryMs = Date.now() - t;
    // load every month (the site loads three recent months first)
    t = Date.now();
    for (let k = 0; k < 12; k++) {
      const more = page.locator('button:has-text("Charger")').first();
      if (!(await more.count())) break;
      await more.click().catch(() => {});
      await page.waitForFunction(() => !/Synchronisation avec Chess/.test(document.body.innerText), null, { timeout: 60000 }).catch(() => {});
      await page.waitForTimeout(300);
    }
    await page.waitForSelector('text=/12\\/12 mois chargés/', { timeout: 120000 }).catch(() => errors.push('not every month loaded'));
    const allMs = Date.now() - t;
    const counters = await page.evaluate(() => document.body.innerText.match(/\d+\/\d+ (analysées|mois chargés)/g));
    report.push({ view, route: `(chargement des 12 mois : ${counters})`, ms: allMs, errors: [...errors] });
    const id = games.at(-1).url;
    const routes = ['#/', '#/@retro', '#/@retro/f01', '#/@import', '#/@account', '#/@settings', '#/auditeur/profile', '#/auditeur/analyze', '#/auditeur/games', '#/auditeur/stats',
      '#/auditeur/progress', '#/auditeur/openings', '#/auditeur/compare', '#/auditeur/training', '#/auditeur/fairplay', `#/auditeur/review/${encodeURIComponent(id)}/0`,
      '#/auditeur/nimportequoi', '#/@inconnu', '#/inconnu/games', '#/auditeur/wrapped', '#/@play', '#/@global'];
    const links = new Set();
    for (const route of routes) {
      errors = [];
      t = Date.now();
      await page.evaluate((h) => { location.hash = h; }, route);
      await page.waitForTimeout(300);
      await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]') && document.body.innerText.trim().length > 50, null, { timeout: 30000 }).catch(() => errors.push('page empty or busy after 30 s'));
      const ms = Date.now() - t;
      if (route.endsWith('/fairplay')) await page.click('text=J’ai compris, afficher l’examen').catch(() => {});
      if (route.endsWith('/wrapped')) await page.waitForTimeout(500);
      const info = await page.evaluate(() => ({ overflow: document.scrollingElement.scrollWidth - window.innerWidth, text: document.body.innerText.slice(0, 160).replace(/\s+/g, ' '),
        links: [...document.querySelectorAll('a[href^="#"]')].map((a) => a.getAttribute('href')) }));
      for (const l of info.links) links.add(l);
      if (view === 'mobile' && info.overflow > 2) errors.push(`horizontal overflow ${info.overflow}px`);
      await page.screenshot({ path: `${out}/${view}-${route.replace(/[^a-z0-9]+/gi, '_').slice(0, 60)}.png` });
      report.push({ view, route, ms, errors: [...errors], text: info.text.slice(0, 80) });
    }
    // every internal link found on those pages
    for (const href of [...links].filter((h) => !routes.includes(h)).slice(0, 80)) {
      errors = [];
      await page.evaluate((h) => { location.hash = h; }, href);
      await page.waitForTimeout(400);
      const empty = await page.evaluate(() => document.body.innerText.trim().length < 50);
      if (empty) errors.push('empty page');
      if (errors.length) report.push({ view, route: 'lien ' + href, ms: 0, errors: [...errors] });
    }
    report.push({ view, route: '(premier affichage, 3 mois)', ms: libraryMs, errors: [] });
    await page.close();
  }
  await browser.close();
  for (const x of report) console.log(`${x.view.padEnd(7)} ${String(x.ms).padStart(6)} ms  ${x.route.padEnd(48)} ${x.errors.length ? 'ERREURS: ' + x.errors.join(' | ') : 'ok'}`);
  require('fs').writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 1));
})().catch((e) => { console.error(e); process.exit(1); });
