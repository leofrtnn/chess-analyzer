// Wrapped in a real browser: 70 mocked public games (fake engine), checks the numbers against the mocked data.
const { chromium } = require('playwright');
const now = Math.floor(Date.now() / 1000);
const base = [
  '1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0',
  '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0',
  '1. f3 e5 2. g4 Qh4# 0-1',
  '1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 Be7 5. e3 O-O 6. Nf3 h6 7. Bh4 b6 8. cxd5 Nxd5 9. Bxe7 Qxe7 10. Nxd5 exd5 1/2-1/2',
  '1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. Be3 e5 7. Nb3 Be6 8. f3 Be7 9. Qd2 O-O 10. O-O-O Nbd7 11. g4 b5 12. g5 b4 13. Ne2 Ne8 14. f4 a5 15. f5 a4 16. Nbd4 exd4 17. Nxd4 b3 0-1',
];
const clocks = (p) => { let t = [180, 180], i = 0; return p.replace(/(\d+\. )?([A-Za-z][\w=+#-]*)/g, (m, n, san) => { const s = i++ % 2; t[s] -= (i % 5) * 3 + 1; return `${n || ''}${san} {[%clk 0:${String(Math.floor(t[s] / 60)).padStart(2, '0')}:${String(t[s] % 60).padStart(2, '0')}]}`; }); };
let r = 1180;
const games = Array.from({ length: 70 }, (_, i) => {
  const p = base[i % base.length], meWhite = (i * 7) % 3 !== 0, tc = i % 4 === 0 ? 'rapid' : 'blitz';
  const res = p.endsWith('1/2-1/2') ? ['agreed', 'agreed'] : p.endsWith('1-0') ? ['win', 'checkmated'] : ['checkmated', 'win'];
  const end = Math.round(now - (i * 3.1 + 0.5) * 86400);
  const d = new Date(end * 1000).toISOString().slice(0, 10).replace(/-/g, '.');
  if (tc === 'blitz') r += res[0] === 'agreed' ? 0 : (res[0] === 'win') === meWhite ? 8 : -7;
  return { url: 'https://www.chess.com/game/live/w' + i, pgn: `[White "${meWhite ? 'tester' : 'rival' + i}"]\n[Black "${meWhite ? 'rival' + i : 'tester'}"]\n[UTCDate "${d}"]\n[Round "${i}"]\n\n${clocks(p)}`,
    time_control: tc === 'rapid' ? '600' : '180', time_class: tc, end_time: end, rated: true, rules: 'chess',
    eco: 'https://www.chess.com/openings/' + ['Philidor-Defense', 'Bishops-Opening', 'Barnes-Opening', 'Queens-Gambit-Declined', 'Sicilian-Defense'][i % 5],
    white: { username: meWhite ? 'tester' : 'rival' + i, rating: meWhite ? r : 1200, result: res[0] }, black: { username: meWhite ? 'rival' + i : 'tester', rating: meWhite ? 1200 : r, result: res[1] } };
});
const mine = (g) => (g.white.username === 'tester' ? g.white : g.black);
const year = new Date().getFullYear();
const inYear = games.filter((g) => new Date(g.end_time * 1000).getFullYear() === year);
(async () => {
  const browser = await chromium.launch();
  const out = process.env.SHOTS || '/tmp/shots-wrapped';
  require('fs').mkdirSync(out, { recursive: true });
  const errors = [];
  const must = (c, m) => { if (!c) errors.push('CHECK ' + m); };
  for (const [name, viewport] of [['desktop', { width: 1280, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
    const page = await browser.newPage({ viewport });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route(/flagcdn\.com|www\.chess\.com\/bundles/, (x) => x.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>' }));
    await page.route('https://api.chess.com/**', (x) => {
      const u = x.request().url(), json = (b) => x.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
      if (u.endsWith('/archives')) return json({ archives: ['https://api.chess.com/pub/player/tester/games/2026/12'] });
      if (/games\/\d{4}\/\d\d$/.test(u)) return json({ games });
      if (u.endsWith('/stats')) return json({ chess_blitz: { last: { rating: r }, best: { rating: 1301 } } });
      return json({ username: 'tester', url: 'https://www.chess.com/member/Tester' });
    });
    await page.goto('http://localhost:5173/');
    await page.click('text=Suivant'); await page.click('text=Passer');
    await page.goto('http://localhost:5173/#/tester/games');
    await page.waitForSelector('text=rival0');
    for (let k = 0; k < 3; k++) {
      await page.click('text=Sélectionner 10 récentes').catch(() => {});
      await page.click('button:has-text("Analyser la sélection")').catch(() => {});
      await page.waitForSelector('text=/partie\\(s\\) analysée\\(s\\)/', { timeout: 120000 }).catch(() => {});
      await page.waitForTimeout(1000);
    }
    await page.goto('http://localhost:5173/#/tester/wrapped');
    await page.addStyleTag({ content: '.card.fixed, button.card.fixed, .neuille-fab { display:none !important }' });
    const screen = () => page.locator('section.wrapped-screen').getAttribute('data-screen');
    await page.waitForSelector('section.wrapped-screen[data-screen="intro"]');
    // the default period is this year (at least 10 games): the big number is exactly the number of games of the year
    must(inYear.length >= 10, 'mock has 10 games this year');
    const big = (await page.locator('section.wrapped-screen p.font-display').first().textContent()).replace(/\s/g, '');
    must(big === String(inYear.length), `games of the year: ${big} / ${inYear.length}`);
    must((await page.locator('[data-testid=screen-sample]').textContent()).includes(`${inYear.length} parties · ${year}`), 'sample and period shown');
    await page.screenshot({ path: `${out}/${name}-intro.png` });
    // next screen: results, wins counted from the mock
    await page.keyboard.press('ArrowRight');
    must(await screen() === 'results', 'arrow key moves on');
    const wins = inYear.filter((g) => mine(g).result === 'win').length;
    must((await page.locator('section.wrapped-screen').textContent()).includes(`${wins} gagnées`), `wins ${wins}`);
    await page.screenshot({ path: `${out}/${name}-results.png` });
    // the games behind the number
    await page.click('section.wrapped-screen footer button:has-text("Voir les parties")');
    await page.waitForURL(/\/games/);
    await page.waitForSelector('text=/Résultats|victoires/');
    await page.goBack();
    await page.waitForSelector('section.wrapped-screen');
    // tap on the right edge, swipe, tap on the left edge
    const box = await page.locator('section.wrapped-screen').boundingBox();
    const tap = async (fx) => { await page.mouse.move(box.x + box.width * fx, box.y + 40); await page.mouse.down(); await page.mouse.up(); };
    await tap(0.95); const a = await screen();
    await tap(0.95); const b = await screen();
    must(a !== b, `tap on the right moves on (${a} → ${b})`);
    await tap(0.05);
    must(await screen() === a, 'tap on the left goes back');
    await page.mouse.move(box.x + box.width * 0.8, box.y + 200); await page.mouse.down(); await page.mouse.move(box.x + box.width * 0.2, box.y + 200, { steps: 6 }); await page.mouse.up();
    must(await screen() === b, 'swipe to the left moves on');
    // each screen: a sample line, no NaN, no "undefined"
    let count = 0;
    for (;;) {
      const text = await page.locator('section.wrapped-screen').textContent();
      must(!/NaN|undefined|Infinity/.test(text), `clean numbers on ${await screen()}`);
      must((await page.locator('[data-testid=screen-sample]').textContent()).trim().length > 5, 'sample line');
      const key = await screen();
      if (['quality', 'archetypes', 'habits', 'compare'].includes(key)) await page.screenshot({ path: `${out}/${name}-${key}.png` });
      if (key === 'compare') {
        must(/Moyenne mondiale\s*:\s*non disponible/.test(text), 'no world average');
        must(/en cours de constitution/.test(text), 'no rating band yet');
      }
      if (key === 'archetypes') must(/confiance (élevée|modérée|faible)|Données insuffisantes|Aucun archétype/.test(text), 'archetype status');
      if (await page.locator('button:has-text("Suivant")').isDisabled()) break;
      await page.click('button:has-text("Suivant")'); count++;
      if (count > 30) break;
    }
    must(await screen() === 'share', 'the last screen is the summary to share');
    const canvas = page.locator('[data-testid=share-canvas]');
    const before = await canvas.evaluate((c) => c.toDataURL());
    await page.fill('input[aria-label="Nom affiché sur l’image"]', 'Moi');
    await page.waitForTimeout(200);
    const after = await canvas.evaluate((c) => c.toDataURL());
    must(before !== after && after.length > 20000, 'the image follows the chosen name');
    await page.screenshot({ path: `${out}/${name}-share.png` });
    // the whole history: all 70 games
    await page.selectOption('select[aria-label="Période du Wrapped"]', 'all');
    await page.waitForSelector('section.wrapped-screen[data-screen="intro"]');
    must((await page.locator('section.wrapped-screen p.font-display').first().textContent()).replace(/\s/g, '') === '70', 'all history: 70 games');
    const w = await page.evaluate(() => document.documentElement.scrollWidth);
    if (w > viewport.width) errors.push(`${name}: horizontal overflow ${w}`);
    await page.close();
  }
  console.log('wrapped', errors.length ? errors : 'OK');
  await browser.close();
  process.exit(errors.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
