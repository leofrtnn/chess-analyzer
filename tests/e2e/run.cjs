// Browser walkthrough with mocked Chess.com and a fake engine.
// Usage: node scripts/build.mjs, bundle fake-engine.ts into dist/engine/, serve dist on :5173, then run.
const { chromium } = require('playwright');
const now = Math.floor(Date.now() / 1000);
const pgns = [
  '1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0',
  '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0',
  '1. f3 e5 2. g4 Qh4# 0-1',
  '1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 Be7 5. e3 O-O 6. Nf3 h6 7. Bh4 b6 8. cxd5 Nxd5 9. Bxe7 Qxe7 10. Nxd5 exd5 1/2-1/2',
];
const withClocks = (p) => { let t = [180, 180], i = 0; return p.replace(/(\d+\. )?([A-Za-z][\w=+#-]*)/g, (m, n, san) => { const s = i++ % 2; t[s] -= (i % 5) * 4 + 1; return `${n || ''}${san} {[%clk 0:0${Math.floor(Math.max(t[s], 1) / 60)}:${String(Math.max(t[s], 1) % 60).padStart(2, '0')}]}`; }); };
const games = [...pgns, ...pgns, ...pgns].map((p, i) => {
  const meWhite = i % 2 === 0;
  const res = p.endsWith('1/2-1/2') ? ['agreed', 'agreed'] : p.endsWith('1-0') ? ['win', 'checkmated'] : ['checkmated', 'win'];
  return { url: 'https://www.chess.com/game/live/' + i, pgn: withClocks(p), time_control: '180', time_class: 'blitz', end_time: now - (i + 1) * 86400, rated: true, rules: 'chess',
    eco: 'https://www.chess.com/openings/' + ['Philidor-Defense', 'Bishops-Opening', 'Barnes-Opening', 'Queens-Gambit-Declined'][i % 4],
    white: { username: meWhite ? 'tester' : 'rival' + i, rating: 1200 + i * 7, result: res[0] }, black: { username: meWhite ? 'rival' + i : 'tester', rating: 1190, result: res[1] } };
});
(async () => {
  const browser = await chromium.launch();
  const out = process.env.SHOTS || '/tmp/shots';
  require('fs').mkdirSync(out, { recursive: true });
  for (const [name, viewport] of [['desktop', { width: 1280, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
    const page = await browser.newPage({ viewport });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.route('https://api.chess.com/**', (route) => {
      const u = route.request().url();
      const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
      if (u.includes('/nobody')) return json({ message: 'not found' }, 404);
      if (u.endsWith('/archives')) return json({ archives: ['https://api.chess.com/pub/player/tester/games/2026/11', 'https://api.chess.com/pub/player/tester/games/2026/12'] });
      if (/games\/\d{4}\/\d\d$/.test(u)) return json({ games: u.endsWith('12') ? games : [] });
      if (u.endsWith('/stats')) return json({ chess_blitz: { last: { rating: 1221 }, record: { win: 10, loss: 8, draw: 2 }, best: { rating: 1301 } } });
      return json({ username: 'tester', url: 'https://www.chess.com/member/Tester' });
    });
    const shot = (s) => page.screenshot({ path: `${out}/${name}-${s}.png` });
    const overflow = async (s) => { const w = await page.evaluate(() => document.documentElement.scrollWidth); if (w > viewport.width) errors.push(`horizontal overflow on ${s}: ${w}`); };
    const full = (n) => page.screenshot({ path: `${out}/${name}-${n}.png`, fullPage: true });
    await page.goto('http://localhost:5173/');
    await page.click('text=Suivant'); await shot('onboarding'); await page.click('text=Passer');
    await shot('home'); await overflow('home');
    await page.fill('input[aria-label="Pseudo Chess.com"]', 'nobody');
    await page.click('text=Analyze my games');
    await page.waitForSelector('text=introuvable');
    await page.goto('http://localhost:5173/#/tester');
    await page.waitForSelector('text=rival0'); await shot('games'); await overflow('games');
    await page.click('text=Sélectionner 10 récentes');
    await page.click('text=Analyser la sélection 10');
    await page.waitForSelector('text=10 partie(s) analysée(s)', { timeout: 90000 });
    await page.click('li button:has-text("Revoir") >> nth=0');
    await page.waitForSelector('text=Prêt ?');
    // legal moves + free exploration by tapping the board
    await page.locator('[data-square="e2"] rect').first().click();
    await page.locator('[data-square="e4"] rect').first().click();
    await page.waitForSelector('text=Mode exploration');
    await page.click('text=Évaluer'); await page.waitForSelector('text=Meilleur coup :');
    await page.click('text=Revenir à la partie');
    for (let i = 0; i < 9; i++) await page.keyboard.press('ArrowRight');
    await page.click('button:has-text("Pourquoi ?")');
    await page.selectOption('select[aria-label="Niveau d’explication"]', 'expert');
    await full('review'); await overflow('review');
    if (name === 'mobile') { await page.click('[role=tab]:has-text("Résumé")'); await full('review-summary'); await overflow('summary'); }
    await page.click('[role=tab]:has-text("Coups")').catch(() => {});
    await page.click('button:has-text("Revoir mes erreurs")');
    await page.click('nav >> text=Profil');
    for (const t of ['Vue d’ensemble', 'Progression', 'Style de jeu', 'Ouvertures', 'Erreurs', 'Performances']) {
      await page.click(`[role=tab]:has-text("${t}")`);
      if (t === 'Progression') { await page.click('text=Ajouter'); await page.waitForSelector('text=en attente de nouvelles parties'); }
      await page.waitForTimeout(400); await overflow(t); await full('profile-' + t.split(' ')[0]);
    }
    await page.selectOption('select[aria-label="Période"]', '30'); await overflow('period');
    await page.click('nav >> text=Comparer'); await full('compare'); await overflow('compare');
    await page.reload();
    await page.click('nav >> text=Parties');
    await page.waitForSelector('li button:has-text("Revoir")');
    console.log(name, errors.length ? errors : 'OK');
    await page.close();
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
