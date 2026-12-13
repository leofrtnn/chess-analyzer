// Neuille's buttons, weekly report, daily puzzle, training board.
const { chromium } = require('playwright');
const now = Math.floor(Date.now() / 1000);
const game = (i, ago) => ({ url: 'https://www.chess.com/game/live/' + i, pgn: `[White "tester"]\n[Black "r${i}"]\n[Result "0-1"]\n[UTCDate "2026.11.01"]\n[UTCTime "10:0${i}:00"]\n\n1. f3 e5 2. g4 Qh4# 0-1\n`, time_control: '180', time_class: 'blitz', end_time: now - ago, rated: true, rules: 'chess', white: { username: 'tester', rating: 1500, result: 'checkmated' }, black: { username: 'r' + i, rating: 1480, result: 'win' } });
(async () => {
  const browser = await chromium.launch();
  require('fs').mkdirSync('/tmp/shots', { recursive: true });
  for (const [name, viewport] of [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
    const errors = [], must = (c, m) => { if (!c) errors.push('CHECK ' + m); };
    const page = await (await browser.newContext({ viewport })).newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => { localStorage.setItem('onboarded', '1'); localStorage.setItem('background', 'off'); });
    await page.route(/^https:/, (r) => { const u = r.request().url(); r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(u.endsWith('/archives') ? { archives: ['https://api.chess.com/pub/player/tester/games/2026/12'] } : /\d{4}\/\d\d$/.test(u) ? { games: [game(1, 3600)] } : u.endsWith('/stats') ? {} : { username: 'tester', url: 'x' }) }); });
    const shot = (s) => page.screenshot({ path: `/tmp/shots/v9-${name}-${s}.png` });
    await page.goto('http://localhost:5173/#/tester/games');
    await page.click('li.game-card button:has-text("Analyser")'); await page.waitForSelector('text=Analyse complète', { timeout: 30000 });
    await page.click('button[aria-label="Coup suivant"]'); await page.click('button[aria-label="Coup suivant"]'); await page.click('button[aria-label="Coup suivant"]');
    await page.click('button:has-text("Demander à Neuille")'); await page.fill('input[aria-label="Message pour Neuille"]', 'Pourquoi ce coup est-il mauvais ?'); await page.click('button:has-text("Envoyer")');
    await page.waitForSelector('button:has-text("Comparer les deux coups")'); await shot('neuille');
    await page.click('button:has-text("Comparer les deux coups")'); await page.waitForTimeout(400);
    must((await page.locator('#board [data-arrow]').count()) >= 2, 'two arrows drawn: ' + (await page.locator('#board [data-arrow]').count()));
    await page.click('button[aria-label="Fermer Neuille"]');
    await page.goto('http://localhost:5173/'); await page.waitForSelector('text=Puzzle du jour'); await page.click('text=Puzzle du jour'); await page.waitForSelector('text=Mes résultats');
    await page.click('button:has-text("Voir la solution")'); await page.click('button:has-text("Recommencer")'); await page.waitForSelector('button:has-text("Voir la solution")'); await shot('training');
    await page.goto('http://localhost:5173/#/tester/progress'); await page.waitForSelector('text=Bilan de la semaine'); await page.waitForSelector('text=🔥 1 j'); await page.locator('text=Bilan de la semaine').scrollIntoViewIfNeeded(); await shot('week');
    must((await page.evaluate(() => document.documentElement.scrollWidth)) <= viewport.width, 'overflow');
    await page.context().close();
    console.log(name, errors.length ? errors : 'V9 OK');
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
