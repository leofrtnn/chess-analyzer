// Shared analyses between two visitors, persistence, annotations, clickable figures, software rendering.
// Needs dist on :5173 (with the fake engine) and tests/e2e/cloud-server.ts on :8787.
const { chromium } = require('playwright');
const now = Math.floor(Date.now() / 1000);
const pgns = ['1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0', '1. f3 e5 2. g4 Qh4# 0-1', '1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 Be7 5. e3 O-O 1/2-1/2'];
const games = pgns.map((p, i) => ({ url: 'https://www.chess.com/game/live/' + i, pgn: `[White "tester"]\n[Black "rival${i}"]\n[Date "2026.12.0${i + 1}"]\n\n${p}`, time_control: '180', time_class: 'blitz', end_time: now - (i + 1) * 86400, rated: true, rules: 'chess',
  white: { username: 'tester', rating: 1200, result: p.endsWith('1-0') ? 'win' : p.endsWith('0-1') ? 'checkmated' : 'agreed' }, black: { username: 'rival' + i, rating: 1190, result: p.endsWith('1-0') ? 'checkmated' : p.endsWith('0-1') ? 'win' : 'agreed' } }));
const errors = [];
const must = (c, m) => { if (!c) errors.push('CHECK ' + m); };

async function visitor(browser, viewport) {
  const context = await browser.newContext({ viewport });
  await context.addInitScript(() => { localStorage.setItem('onboarded', '1'); localStorage.setItem('background', 'off'); });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/config.json', (r) => r.fulfill({ contentType: 'application/json', body: '{"apiUrl":"http://localhost:8787"}' }));
  await page.route(/flagcdn\.com|chess\.com\/bundles/, (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>' }));
  await page.route('https://api.chess.com/**', (route) => {
    const u = route.request().url();
    const json = (b) => route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
    if (u.endsWith('/archives')) return json({ archives: ['https://api.chess.com/pub/player/tester/games/2026/12'] });
    if (/games\/\d{4}\/\d\d$/.test(u)) return json({ games });
    if (u.endsWith('/stats')) return json({ chess_blitz: { last: { rating: 1200 }, record: { win: 1, loss: 1, draw: 1 } } });
    if (u.includes('/country/')) return json({ name: 'France' });
    return json({ username: 'tester', url: 'https://www.chess.com/member/Tester', country: 'https://api.chess.com/pub/country/FR' });
  });
  return page;
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-gpu', '--disable-accelerated-2d-canvas'] });
  const a = await visitor(browser, { width: 1280, height: 900 });
  await a.goto('http://localhost:5173/#/tester/games');
  await a.waitForSelector('text=rival0');
  await a.click('text=Sélectionner 10 récentes');
  await a.click('text=Analyser la sélection 3');
  await a.waitForSelector('text=3 partie(s) analysée(s)', { timeout: 60000 });
  await a.reload();
  await a.waitForSelector('li button:has-text("Revoir")');
  must(await a.locator('li button:has-text("Revoir")').count() === 3, 'analyses kept after reload');
  await a.waitForTimeout(1500);

  // another device: nothing local, the shared database has the three games
  const b = await visitor(browser, { width: 390, height: 844 });
  await b.goto('http://localhost:5173/#/tester/games');
  await b.waitForSelector('text=rival0');
  await b.waitForFunction(() => [...document.querySelectorAll('li button')].filter((x) => x.textContent.startsWith('Revoir')).length === 3, null, { timeout: 20000 }).catch(() => {});
  must(await b.locator('li button:has-text("Revoir")').count() === 3, 'second visitor gets the analyses without analysing');

  // a figure opens what it was computed from
  await a.goto(a.url().replace(/#.*/, '#/tester/dashboard'));
  await a.waitForSelector('img[alt="Drapeau : France"]');
  await a.waitForSelector('img[alt="Photo de tester"]');
  await a.click('[role=button]:has-text("Victoires")');
  await a.waitForSelector('text=Toutes les parties');
  must(await a.locator('li button:has-text("Revoir")').count() === 1, 'one won game listed');

  for (const [name, page] of [['desktop', a], ['mobile', b]]) {
    if (name === 'desktop') await page.goto(page.url().replace(/#.*/, '#/tester/games'));
    await page.click('li button:has-text("Revoir") >> nth=0');
    await page.waitForSelector('text=Prêt ?');
    await page.click('button[aria-label="Fin"]');
    await page.waitForSelector('text=Échec et mat');
    must(await page.locator('text=Blancs').count() > 0 && await page.locator('text=Noirs').count() > 0, 'colours named');
    const sq = async (n) => { const r = await page.locator(`#board [data-square="${n}"] rect`).first().boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2]; };
    await page.locator('#board svg[aria-label^="Échiquier"]').scrollIntoViewIfNeeded();
    const drag = async (from, to, button) => { const [x, y] = await sq(from), [u, v] = await sq(to); await page.mouse.move(x, y); await page.mouse.down({ button }); await page.mouse.move(u, v, { steps: 5 }); await page.mouse.up({ button }); };
    const mine = () => page.locator('#board [data-arrow="mine"]').count();
    if (name === 'desktop') {
      await drag('a2', 'a4', 'right'); await drag('b2', 'b4', 'right'); await drag('d4', 'd4', 'right');
    } else {
      await page.click('button:has-text("Dessiner")'); await drag('a2', 'a4', 'left'); await drag('b2', 'b4', 'left'); await drag('d4', 'd4', 'left');
    }
    must(await mine() === 2, name + ' two arrows, got ' + await mine());
    must(await page.locator('#board [data-note="square"]').count() === 1, name + ' one highlighted square');
    await page.click('button[aria-label="Début"]'); await page.click('button[aria-label="Fin"]');
    must(await mine() === 2, name + ' arrows stay with their position');
    await page.screenshot({ path: `/tmp/shots/${name}-v5-review.png` });
    await page.click('text=Tout effacer');
    must(await mine() === 0, name + ' cleared');
    if (name === 'mobile') await page.click('button:has-text("Dessiner")');
    // the cursor moves while the curve stays as drawn
    const curve = page.locator('svg[aria-label^="Évolution"]');
    const before = await curve.innerHTML();
    await page.click('button[aria-label="Début"]');
    must(before === await curve.innerHTML(), 'curve not redrawn when changing move');
    must(await page.evaluate(() => document.documentElement.classList.contains('lite')), 'light display without a graphics card');
    must(await page.evaluate((w) => document.documentElement.scrollWidth <= w, page.viewportSize().width), name + ' no horizontal overflow');
  }
  console.log('V5', errors.length ? errors : 'OK');
  await browser.close();
})().catch((e) => { console.error(e.message, errors); process.exit(1); });
