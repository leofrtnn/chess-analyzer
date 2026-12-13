// Playing against a bot (test engine), big board, full screen.
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch();
  require('fs').mkdirSync('/tmp/shots', { recursive: true });
  for (const [name, viewport] of [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
    const errors = [], must = (c, m) => { if (!c) errors.push('CHECK ' + m); };
    const page = await (await browser.newContext({ viewport })).newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('dialog', (d) => d.accept());
    await page.addInitScript(() => localStorage.setItem('onboarded', '1'));
    await page.route(/^https:/, (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' }));
    const shot = (s) => page.screenshot({ path: `/tmp/shots/v8-${name}-${s}.png` });
    const overflow = async (s) => { const w = await page.evaluate(() => document.documentElement.scrollWidth); must(w <= viewport.width, `overflow ${s}: ${w}`); };
    const click = async (sq) => { const b = await page.locator(`#board [data-square="${sq}"] rect >> nth=0`).boundingBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); };
    const moves = () => page.locator('ol li button').count();
    await page.goto('http://localhost:5173/#/@play'); await page.waitForSelector('text=Jouer contre un bot'); await shot('setup'); await overflow('setup');
    // normal game: no help at all
    await page.click('button[role="radio"]:has-text("Facile")'); await page.click('button:has-text("♔ Blancs")'); await page.click('button:has-text("∞ Sans limite")');
    await page.click('button:has-text("▶ Jouer")');
    await click('e2'); await click('e4');
    await page.waitForFunction(() => document.querySelectorAll('ol li button').length >= 2);
    must(!(await page.locator('.eval-bar').count()), 'no evaluation bar in a normal game');
    must(!(await page.locator('button:has-text("Indice")').count()), 'no hint in a normal game');
    must(!(await page.locator('[data-arrow="engine"]').count()), 'no engine arrow in a normal game');
    await shot('normal'); await overflow('normal');
    await page.click('button[aria-label="Plein écran"]'); await page.waitForTimeout(300); await shot('full'); await page.click('button[aria-label="Quitter le plein écran"]');
    // the game survives a reload
    await page.reload(); await page.click('button:has-text("Reprendre")'); must((await moves()) >= 2, 'resumed game');
    await page.click('button:has-text("Abandonner")'); await page.waitForSelector('text=Revoir ma partie', { timeout: 30000 }); await page.waitForSelector('text=Précision'); await shot('report'); await overflow('report');
    await page.click('text=Revoir ma partie'); await page.waitForSelector('text=Analyse complète', { state: 'attached', timeout: 30000 });
    // assisted game: evaluation, advice, hint, take back
    await page.goto('http://localhost:5173/#/@play'); await page.click('button:has-text("Entraînement assisté")'); await page.click('button:has-text("♚ Noirs")'); await page.click('button:has-text("▶ Jouer")');
    await page.waitForFunction(() => document.querySelectorAll('ol li button').length >= 1);
    await click('g7'); await click('g5');
    await page.waitForFunction(() => document.querySelectorAll('ol li button').length >= 3);
    await page.waitForSelector('.eval-bar'); await page.waitForSelector('text=/g5 · /', { timeout: 30000 }); await shot('assisted'); await overflow('assisted');
    await page.click('button:has-text("Indice")'); await page.waitForSelector('text=Stockfish jouerait');
    await page.click('button:has-text("Reprendre le coup")'); await page.waitForFunction(() => document.querySelectorAll('ol li button').length === 1);
    await page.context().close();
    console.log(name, errors.length ? errors : 'V8 OK');
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
