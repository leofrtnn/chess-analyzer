// Real engine check (no fake): Chess.com is mocked, Stockfish is the one shipped by the build.
const { chromium } = require('playwright');
const game = { url: 'https://www.chess.com/game/live/1', pgn: '1. f3 e5 2. g4 Qh4# 0-1', time_control: '180', time_class: 'blitz', end_time: Math.floor(Date.now() / 1000) - 3600, rated: true, rules: 'chess',
  white: { username: 'tester', rating: 1000, result: 'checkmated' }, black: { username: 'rival', rating: 1000, result: 'win' } };
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  page.on('pageerror', (e) => { console.error(e.message); process.exitCode = 1; });
  // a Content-Security-Policy refusal (engine, worker, wasm, fallback) must fail the check
  page.on('console', (m) => { if (m.type() === 'error' && /Content Security Policy|Refused to/i.test(m.text())) { console.error('CSP:', m.text()); process.exitCode = 1; } });
  await page.addInitScript(() => localStorage.setItem('onboarded', '1'));
  await page.route('https://api.chess.com/**', (route) => {
    const u = route.request().url();
    const body = u.endsWith('/archives') ? { archives: ['https://api.chess.com/pub/player/tester/games/2026/12'] } : /games\/\d{4}\/\d\d$/.test(u) ? { games: [game] } : u.endsWith('/stats') ? {} : { username: 'tester', url: 'https://www.chess.com/member/Tester' };
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
  });
  await page.goto('http://localhost:5173/#/tester/games');
  await page.click('li button:has-text("Analyser")', { timeout: 30000 });
  await page.waitForSelector('text=Analyse complète', { timeout: 180000 });
  await page.waitForSelector('text=Comment les coups sont classés', { state: 'attached', timeout: 120000 });
  const text = await page.locator('details').textContent();
  const engine = text.match(/NeuilleChess et de (.*?) \(profondeur/)?.[1];
  console.log('Engine:', engine);
  const moves = await page.locator('ol li button').evaluateAll((b) => b.map((x) => `${x.textContent} [${x.title}]`));
  console.log('Moves:', moves.join(' | '));
  if (!/Stockfish 19/.test(engine ?? '')) throw new Error('Stockfish 19 did not load');
  if (!moves[2].includes('[Gaffe]')) throw new Error('g4 should be a blunder');
  if (!/\[(Meilleur|Très bon)\]/.test(moves[3])) throw new Error('Qh4# should be the best move');
  if (process.exitCode) throw new Error('errors in the page (see above)');
  console.log('REAL ENGINE OK');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
