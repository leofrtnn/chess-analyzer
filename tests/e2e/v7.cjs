// Link import, "Mes parties" and the new menu, against mocked Chess.com and Lichess.
const { chromium } = require('playwright');
const now = Math.floor(Date.now() / 1000);
const moves = ['1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7#', '1. f3 e5 2. g4 Qh4#', '1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7'];
const res = ['1-0', '0-1', '1/2-1/2'];
const pgn = (w, b, i, site = 'Chess.com') => `[Event "Live"]\n[Site "${site}"]\n[White "${w}"]\n[Black "${b}"]\n[Result "${res[i % 3]}"]\n[UTCDate "2026.11.01"]\n[UTCTime "${String(i % 24).padStart(2, '0')}:${String(Math.floor(i / 24) % 60).padStart(2, '0')}:00"]\n[WhiteElo "1500"]\n[BlackElo "1480"]\n[TimeControl "180"]\n\n${moves[i % 3]} ${res[i % 3]}\n`;
const raw = (i) => {
  const white = i % 2 === 0, w = white ? 'tester' : 'rival' + i, b = white ? 'rival' + i : 'tester';
  const r = i % 3 === 0 ? ['win', 'checkmated'] : i % 3 === 1 ? ['checkmated', 'win'] : ['agreed', 'agreed'];
  return { url: 'https://www.chess.com/game/live/' + (1000 + i), pgn: pgn(w, b, i), time_control: '180', time_class: i % 4 ? 'blitz' : 'rapid', end_time: now - (i + 1) * 3600, rated: true, rules: 'chess',
    white: { username: w, rating: 1500, result: r[0] }, black: { username: b, rating: 1480, result: r[1] } };
};
const few = Array.from({ length: 12 }, (_, i) => raw(i)), many = Array.from({ length: 3000 }, (_, i) => raw(i));

(async () => {
  const browser = await chromium.launch();
  require('fs').mkdirSync('/tmp/shots', { recursive: true });
  for (const [name, viewport] of [['desktop', { width: 1280, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
    const errors = [], must = (c, m) => { if (!c) errors.push('CHECK ' + m); };
    const setup = async (list) => {
      const context = await browser.newContext({ viewport });
      const page = await context.newPage();
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('dialog', (d) => d.accept());
      await page.addInitScript(() => { localStorage.setItem('onboarded', '1'); localStorage.setItem('background', 'off'); });
      await page.route(/flagcdn\.com|www\.chess\.com\/bundles/, (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>' }));
      await page.route('https://api.chess.com/**', (r) => {
        const u = r.request().url(), json = (b, status = 200) => r.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
        if (u.includes('/nobody')) return json({}, 404);
        if (u.endsWith('/archives')) return json({ archives: ['https://api.chess.com/pub/player/tester/games/2026/11'] });
        if (/games\/\d{4}\/\d\d$/.test(u)) return json({ games: list });
        if (u.endsWith('/stats')) return json({});
        return json({ username: 'tester', url: 'https://www.chess.com/member/tester' });
      });
      await page.route('https://lichess.org/**', (r) => (r.request().url().includes('private1')
        ? r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '' })
        : r.fulfill({ contentType: 'application/x-chess-pgn', headers: { 'access-control-allow-origin': '*' }, body: pgn('Lia', 'Max', 1, 'https://lichess.org/abcdEF12') })));
      return page;
    };
    const page = await setup(few);
    const shot = (s) => page.screenshot({ path: `/tmp/shots/v7-${name}-${s}.png`, fullPage: true });
    const overflow = async (s) => { const w = await page.evaluate(() => document.documentElement.scrollWidth); must(w <= viewport.width, `overflow on ${s}: ${w}`); };
    const link = 'textarea[aria-label="Lien de la partie"]';
    const analyse = async (value) => { await page.goto('http://localhost:5173/#/@analyze'); await page.reload(); await page.fill(link, value); await page.click('form.link-box button:has-text("Analyser")'); };
    await page.goto('http://localhost:5173/'); await shot('home'); await overflow('home');
    // 3 and 4: invalid and inaccessible
    await analyse('https://example.com/partie'); await page.waitForSelector('text=Seuls les liens Chess.com et Lichess');
    await analyse('https://lichess.org/private1'); await page.waitForSelector('text=elle est privée');
    // 1: a Chess.com link, asking for a player the first time
    await analyse('https://www.chess.com/game/live/1001');
    await page.fill('input[aria-label="Pseudo d’un joueur de la partie"]', 'tester'); await page.click('text=Chercher la partie');
    await page.waitForSelector('text=Lancer l’analyse'); await shot('preview'); await overflow('preview');
    await page.selectOption('select[aria-label="Ta couleur dans cette partie"]', 'b');
    await page.click('text=Lancer l’analyse');
    await page.waitForSelector('text=Courbe d’avantage', { state: 'attached', timeout: 30000 });
    await page.waitForSelector('text=Analyse complète', { timeout: 30000 }); await shot('review');
    // 5: the same game again: recognised, nothing recomputed
    await analyse('https://www.chess.com/game/live/1001'); await page.waitForSelector('text=Déjà analysée sur cet appareil');
    // 2: a Lichess link
    await analyse('https://lichess.org/abcdEF12'); await page.click('text=Lancer l’analyse');
    await page.waitForSelector('text=Analyse complète', { timeout: 30000 });
    // 6: several links at once
    await analyse('https://www.chess.com/game/live/1003\nhttps://www.chess.com/game/live/1004\nnimporte');
    await page.waitForSelector('text=2 parties trouvées'); await page.click('text=Tout importer'); await page.waitForSelector('text=dans ton historique');
    // 7, 8, 9: kept after a reload, filtered, opened
    await page.goto('http://localhost:5173/#/tester/games'); await page.waitForSelector('text=rival11'); await page.reload(); await page.waitForSelector('text=rival11');
    must((await page.locator('li.game-card').count()) === 12, 'no duplicate after link + sync: ' + (await page.locator('li.game-card').count()));
    await shot('games'); await overflow('games');
    await page.click('text=Plus de filtres');
    await page.selectOption('select[aria-label="Couleur"]', 'w'); await page.selectOption('select[aria-label="Résultat"]', 'win'); await page.selectOption('select[aria-label="Cadence"]', 'rapid');
    const n = await page.locator('li.game-card').count(); must(n === 1, 'white + win + rapid = game 0 only, got ' + n);
    await page.selectOption('select[aria-label="Couleur"]', 'all'); await page.selectOption('select[aria-label="Résultat"]', 'all'); await page.selectOption('select[aria-label="Cadence"]', 'all');
    // 10: grouped analysis
    await page.click('text=Sélectionner 10 récentes'); await page.click('text=Analyser la sélection 10');
    await page.waitForSelector('text=partie(s) analysée(s)', { timeout: 90000 });
    await page.click('li.game-card button:has-text("Résumé") >> nth=0'); await page.waitForSelector('text=Moment décisif'); await shot('summary'); await overflow('summary');
    await page.click('li.game-card button:has-text("Mes erreurs") >> nth=0'); await page.waitForSelector('text=Mes erreurs à revoir'); await shot('errors'); await overflow('errors');
    await page.goto('http://localhost:5173/#/tester/games'); await page.waitForSelector('li.game-card button:has-text("Revoir")');
    await page.check('input[aria-label^="Sélectionner"] >> nth=0'); await page.check('input[aria-label^="Sélectionner"] >> nth=1');
    await page.click('button:has-text("Comparer") >> nth=-1'); await page.waitForSelector('text=Comparaison de 2 parties'); await overflow('compare');
    // removing keeps the shared analysis, and synchronisation does not bring the game back
    await page.click('button:has-text("Effacer")');
    await page.click('button[title="Retirer de mon historique"] >> nth=0'); await page.waitForFunction(() => document.querySelectorAll('li.game-card').length === 11); await page.reload(); await page.waitForSelector('li.game-card'); await page.waitForTimeout(800);
    const left = await page.locator('li.game-card').count(); must(left === 11, 'removed game stays removed, cards: ' + left);
    // 12: one analysis per game in the store
    const stored = await page.evaluate(() => new Promise((ok) => { const r = indexedDB.open('chess-analyzer'); r.onsuccess = () => { const all = r.result.transaction('results').objectStore('results').getAll(); all.onsuccess = () => ok(all.result.map((x) => x.fp)); }; }));
    must(new Set(stored).size === stored.length, 'duplicate analyses');
    // the menu reaches every page
    await page.goto('http://localhost:5173/'); await page.waitForSelector('text=Salut tester'); await shot('home-player'); await overflow('home player');
    if (name === 'mobile') await page.click('button:has-text("Plus")');
    await page.click('text=Entraînement >> visible=true'); await page.waitForSelector('text=Mes résultats');
    await page.context().close();
    // 11: thousands of games
    const big = await setup(many);
    await big.addInitScript(() => localStorage.setItem('background', 'off'));
    let t = Date.now();
    await big.goto('http://localhost:5173/#/tester/games'); await big.waitForSelector('text=(3000)', { timeout: 60000 });
    const load = Date.now() - t; t = Date.now();
    await big.fill('input[aria-label="Rechercher une partie"]', 'rival1501'); await big.waitForSelector('text=(1)'); const filter = Date.now() - t; t = Date.now();
    await big.fill('input[aria-label="Rechercher une partie"]', ''); await big.click('button[aria-label="Page suivante"]'); await big.waitForSelector('text=2 / 100'); const turn = Date.now() - t;
    must((await big.locator('li.game-card').count()) === 30, '30 cards drawn');
    await big.reload(); t = Date.now(); await big.waitForSelector('text=(3000)', { timeout: 60000 }); 
    console.log(name, `3000 games: first load ${load} ms, reload ${Date.now() - t} ms, filter ${filter} ms, page ${turn} ms`);
    await big.context().close();
    console.log(name, errors.length ? errors : 'V7 OK');
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
