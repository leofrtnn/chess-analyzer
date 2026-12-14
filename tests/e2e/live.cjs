// Checks the PUBLISHED site (LIVE_URL), desktop and mobile, with the real Stockfish it serves. Changes nothing.
// Chess.com is mocked only for the analysed game (a fixed fool's mate), and also queried for real once.
const { chromium } = require('playwright');
const fs = require('fs');
const BASE = (process.env.LIVE_URL || 'https://neuillechess.com').replace(/\/$/, '');
const PUZZLES = require('../../src/retro/puzzles.json');
const game = { url: 'https://www.chess.com/game/live/1', pgn: '1. f3 e5 2. g4 Qh4# 0-1', time_control: '180', time_class: 'blitz', end_time: Math.floor(Date.now() / 1000) - 3600, rated: true, rules: 'chess',
  white: { username: 'tester', rating: 1000, result: 'checkmated' }, black: { username: 'rival', rating: 1000, result: 'win' } };
(async () => {
  fs.mkdirSync('live-shots', { recursive: true });
  const browser = await chromium.launch();
  const problems = [], log = (...a) => console.log(...a);
  for (const [view, opts] of [['desktop', { viewport: { width: 1366, height: 900 } }], ['mobile', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }]]) {
    const ctx = await browser.newContext(opts), page = await ctx.newPage();
    const bad = [];
    page.on('pageerror', (e) => bad.push('pageerror: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error') bad.push('console: ' + m.text().slice(0, 200)); });
    page.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(BASE)) bad.push(`HTTP ${r.status()} ${r.url()}`); if (r.url().includes('api.chess.com')) log(`[${view}] réponse api.chess.com ${r.status()} ${r.url().replace('https://api.chess.com/pub/player/', '')}`); });
    // 1. home, headers of the published page
    const res = await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    const head = await page.evaluate(() => ({ csp: document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content ?? null, title: document.title, text: document.body.innerText }));
    log(`[${view}] home HTTP ${res.status()} · "${head.title}" · CSP ${head.csp ? 'présente' : 'ABSENTE'} · mot "bot" : ${/\bbots?\b/i.test(head.text) ? 'PRÉSENT' : 'absent'} · RetroChess : ${/RetroChess/.test(head.text) ? 'oui' : 'NON'}`);
    if (!head.csp) problems.push(`${view}: CSP absente`);
    if (/\bbots?\b/i.test(head.text)) problems.push(`${view}: bot encore présent`);
    await page.click('text=Suivant').catch(() => {}); await page.click('text=Passer').catch(() => {});
    await page.screenshot({ path: `live-shots/${view}-home.png` });
    // 2. routes
    for (const [route, expect] of [['#/@retro', 'RetroChess'], ['#/@analyze', 'partie'], ['#/@import', 'PGN'], ['#/@account', 'compte'], ['#/@settings', 'Réglages'], ['#/@global', ''], ['#/@nimportequoi', 'n’existe pas'], ['#/hikaru/zzz', 'n’existe pas']]) {
      await page.goto(BASE + '/' + route); await page.waitForTimeout(1500);
      const t = await page.evaluate(() => document.body.innerText);
      const ok = t.trim().length > 50 && (!expect || t.includes(expect));
      log(`[${view}] ${route} ${ok ? 'ok' : 'PROBLÈME'}`);
      if (!ok) problems.push(`${view}: ${route}`);
      await page.screenshot({ path: `live-shots/${view}-${route.replace(/[^a-z]+/gi, '_')}.png` });
    }
    await page.goto(BASE + '/#/@play'); await page.waitForTimeout(1200);
    const redirected = await page.evaluate(() => location.hash);
    log(`[${view}] #/@play → ${redirected}`); if (redirected !== '#/@retro') problems.push(`${view}: redirection @play`);
    // 3. RetroChess: solve the first puzzle on the published site
    const p = PUZZLES[0];
    await page.goto(`${BASE}/#/@retro/${p.id}`); await page.waitForSelector('[data-testid=retro-board]');
    for (const u of p.solution) { for (const s of [u.slice(0, 2), u.slice(2, 4)]) await page.locator(`[data-testid=retro-board] [data-square="${s}"] rect`).first().click(); await page.waitForTimeout(150); }
    const solved = await page.waitForSelector('text=Position reconstruite', { timeout: 8000 }).then(() => true).catch(() => false);
    log(`[${view}] RetroChess défi ${p.id} : ${solved ? 'résolu' : 'ÉCHEC'}`); if (!solved) problems.push(`${view}: RetroChess`);
    await page.screenshot({ path: `live-shots/${view}-retro-solved.png`, fullPage: true });
    // 4. Chess.com for real: a public profile loads through the site
    await page.goto(BASE + '/#/hikaru/games');
    const real = await page.waitForSelector('text=/Synchronisé avec Chess.com|mois chargés/', { timeout: 30000 }).then(() => true).catch(() => false);
    log(`[${view}] profil Chess.com réel (hikaru) : ${real ? 'chargé' : 'NON CHARGÉ'}`); if (!real) problems.push(`${view}: Chess.com réel`);
    await page.screenshot({ path: `live-shots/${view}-hikaru.png` });
    // 5. the real Stockfish of the published site on a fixed game
    await page.route('https://api.chess.com/pub/player/tester**', (route) => {
      const u = route.request().url();
      const body = u.endsWith('/archives') ? { archives: ['https://api.chess.com/pub/player/tester/games/2026/12'] } : /games\/\d{4}\/\d\d$/.test(u) ? { games: [game] } : u.endsWith('/stats') ? {} : { username: 'tester', url: 'https://www.chess.com/member/Tester' };
      return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    });
    await page.goto(BASE + '/#/tester/games');
    await page.click('li button:has-text("Analyser")', { timeout: 30000 });
    await page.waitForSelector('text=Analyse complète', { timeout: 240000 });
    await page.waitForSelector('text=Comment les coups sont classés', { state: 'attached', timeout: 120000 });
    const engine = (await page.locator('details').textContent()).match(/NeuilleChess et de (.*?) \(profondeur/)?.[1] ?? '?';
    const moves = await page.locator('ol li button').evaluateAll((b) => b.slice(0, 4).map((x) => `${x.textContent.trim()} [${x.title}]`));
    log(`[${view}] moteur : ${engine} · ${moves.join(' | ')}`);
    if (!/Stockfish 19/.test(engine)) problems.push(`${view}: moteur ${engine}`);
    if (!/Gaffe/.test(moves[2] ?? '')) problems.push(`${view}: g4 non classé gaffe`);
    await page.screenshot({ path: `live-shots/${view}-review.png` });
    const overflow = await page.evaluate(() => document.scrollingElement.scrollWidth - innerWidth);
    if (view === 'mobile' && overflow > 2) problems.push(`mobile: débordement horizontal ${overflow}px`);
    const resources = await page.evaluate(() => performance.getEntriesByType('resource').filter((r) => r.name.includes(location.host)).map((r) => r.name.replace(location.origin, '')));
    log(`[${view}] ressources du site chargées : ${resources.length} (${resources.filter((r) => /engine|stockfish/.test(r)).join(', ')})`);
    log(`[${view}] erreurs dans la page : ${bad.length ? bad.join(' || ') : 'aucune'}`);
    for (const b of bad) if (!/api\.chess\.com/.test(b)) problems.push(`${view}: ${b}`);
    await ctx.close();
  }
  await browser.close();
  console.log(problems.length ? 'PROBLÈMES :\n' + problems.join('\n') : 'SITE PUBLIÉ VÉRIFIÉ');
  if (problems.length) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
