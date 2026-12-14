// RetroChess in a real browser, desktop and mobile: two different solutions accepted, a wrong one refused with the
// differing squares, hint, shown solution, saved progress; bots gone; 404 page.
const { chromium } = require('playwright');
const retro = require('/tmp/retro.cjs');
const PUZZLES = require('../../src/retro/puzzles.json');
(async () => {
  const browser = await chromium.launch();
  const errors = [], must = (c, m) => { if (!c) errors.push('CHECK ' + m); };
  // a puzzle with several solutions: find two that start differently
  const puzzle = PUZZLES.find((p) => p.level === 'facile' && p.solutions >= 2 && p.plies >= 4);
  const start = retro.parseFen(retro.START_FEN), lines = [];
  for (const m of retro.legalMoves(start)) {
    const s = retro.solve(puzzle.target, puzzle.plies - 1, { from: retro.toFen(retro.makeMove(start, m)) });
    if (s.example) lines.push([retro.toUci(m), ...s.example]);
    if (lines.length === 2) break;
  }
  must(lines.length === 2, 'two solutions found');
  // a wrong sequence of the right length: shuffle knights out and back
  const wrong = ['b1c3', 'b8c6', 'c3b1', 'c6b8', 'g1f3', 'g8f6'].slice(0, puzzle.plies);
  for (const [view, viewport] of [['desktop', { width: 1280, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
    const page = await browser.newPage({ viewport });
    page.on('pageerror', (e) => errors.push(`${view} pageerror ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`${view} console ${m.text()}`); });
    await page.addInitScript(() => localStorage.setItem('onboarded', '1'));
    await page.route('https://api.chess.com/**', (x) => x.fulfill({ status: 404, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' }));
    const sq = (s) => page.locator(`[data-testid=retro-board] [data-square="${s}"] rect`).first();
    const playLine = async (line) => { for (const u of line) { await sq(u.slice(0, 2)).click(); await sq(u.slice(2, 4)).click(); await page.waitForTimeout(80); } };
    // home: no bot any more, RetroChess instead
    await page.goto('http://localhost:5173/#/');
    const home = await page.textContent('body');
    must(!/bot/i.test(home), `${view}: no bot on the home page`);
    must(/RetroChess/.test(home), `${view}: RetroChess on the home page`);
    // the old address leads to RetroChess
    await page.goto('http://localhost:5173/#/@play');
    await page.waitForFunction(() => location.hash === '#/@retro');
    await page.waitForSelector('h1:has-text("RetroChess")');
    must(await page.locator('[data-puzzle]').count() >= 10, `${view}: puzzle list`);
    for (const l of ['Facile', 'Intermédiaire', 'Difficile']) must(await page.locator(`button:has-text("${l}")`).count() >= 1, `${view}: tab ${l}`);
    must(await page.evaluate(() => document.scrollingElement.scrollWidth - innerWidth) <= 2, `${view}: no horizontal overflow on the list`);
    await page.screenshot({ path: `/tmp/shots-retro/${view}-list.png`, fullPage: true });
    // solution 1
    await page.click(`[data-puzzle="${puzzle.id}"]`);
    await page.waitForSelector('[data-testid=retro-board]');
    must(await page.evaluate(() => document.scrollingElement.scrollWidth - innerWidth) <= 2, `${view}: no horizontal overflow on a puzzle`);
    await playLine(lines[0]);
    await page.waitForSelector('text=Position reconstruite', { timeout: 5000 }).catch(() => errors.push(`${view}: solution 1 not accepted (${lines[0].join(' ')})`));
    await page.screenshot({ path: `/tmp/shots-retro/${view}-solved.png`, fullPage: true });
    const saved = await page.evaluate((id) => JSON.parse(localStorage.getItem('retrochess-progress') || '{}')[id], puzzle.id);
    must(saved?.solved === true && saved.attempts === 1, `${view}: progress saved ${JSON.stringify(saved)}`);
    // solution 2, different from the first
    await page.click('button:has-text("Recommencer")');
    await playLine(lines[1]);
    await page.waitForSelector('text=Position reconstruite', { timeout: 5000 }).catch(() => errors.push(`${view}: solution 2 not accepted (${lines[1].join(' ')})`));
    // a wrong attempt of the right length
    await page.click('button:has-text("Recommencer")');
    await playLine(wrong);
    await page.waitForSelector('text=Pas tout à fait', { timeout: 5000 }).catch(() => errors.push(`${view}: wrong attempt not refused`));
    must(await page.locator('text=/case.* diff/').count() >= 1, `${view}: differing squares explained`);
    // undo, hint, shown solution
    await page.click('button:has-text("Recommencer")');
    await page.click('button:has-text("Indice")');
    await page.waitForFunction(() => !document.body.innerText.includes('Recherche…'), null, { timeout: 20000 });
    must(await page.locator('[data-testid=retro-board] svg').first().innerHTML().then((h) => /#fbbf24/i.test(h)), `${view}: hint drawn on the board`);
    await page.click('button:has-text("Voir une solution")');
    await page.waitForSelector('text=Un chemin possible');
    await page.waitForTimeout(450 * (puzzle.plies + 2));
    const after = await page.evaluate((id) => JSON.parse(localStorage.getItem('retrochess-progress') || '{}')[id], puzzle.id);
    must(after.attempts === 3 && after.hints === 1, `${view}: attempts and hints counted ${JSON.stringify(after)}`);
    // back to the list: the puzzle is marked as solved
    await page.click('text=← Tous les défis');
    await page.waitForSelector('[data-puzzle]');
    must(await page.locator(`[data-puzzle="${puzzle.id}"] [aria-label="réussi"]`).count() === 1, `${view}: solved mark in the list: ${await page.locator(`[data-puzzle="${puzzle.id}"]`).textContent().catch(() => 'absent')} ${await page.evaluate(() => location.hash)}`);
    // a hard puzzle opens and shows its themes
    await page.click('button:has-text("Difficile")');
    await page.locator('[data-puzzle^="d"]').first().click();
    await page.waitForSelector('[data-testid=retro-board]');
    await page.screenshot({ path: `/tmp/shots-retro/${view}-hard.png`, fullPage: true });
    // 404s
    for (const bad of ['#/@nimportequoi', '#/@retro/zz99', '#/quelquun/pageinconnue']) {
      await page.goto('http://localhost:5173/' + bad);
      await page.waitForTimeout(400);
      const t = await page.textContent('body');
      must(/n’existe pas/.test(t), `${view}: ${bad} → page not found`);
    }
    await page.screenshot({ path: `/tmp/shots-retro/${view}-404.png` });
    await page.close();
  }
  await browser.close();
  if (errors.length) { console.log('FAIL\n' + errors.join('\n')); process.exit(1); }
  console.log('retro OK');
})().catch((e) => { console.error(e); process.exit(1); });
