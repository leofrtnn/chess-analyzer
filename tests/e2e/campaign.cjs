// "Analyser toutes mes parties" in a real browser (engine: test double). Covers: games already analysed are not
// redone, a duplicate counts once, start, pause, reload while paused, resume, the game opened on screen goes first,
// closing and reopening the browser resumes by itself, cancel; empty profile; mobile layout.
const { chromium } = require('playwright');
const fs = require('fs');
const { fingerprint } = require('/tmp/pgnfile.cjs');
const N = Number(process.env.GAMES || 120), SEEDED = 10;
const now = Math.floor(Date.now() / 1000);
const pgns = [
  '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d4 exd4 6. cxd4 Bb4+ 7. Nc3 Nxe4 8. O-O Nxc3 9. bxc3 Bxc3 10. Qb3 d5 1-0',
  '1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 Be7 5. e3 O-O 6. Nf3 h6 7. Bh4 b6 8. cxd5 Nxd5 9. Bxe7 Qxe7 10. Nxd5 exd5 1/2-1/2',
  '1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. Be3 e5 7. Nb3 Be6 8. f3 Be7 9. Qd2 O-O 10. O-O-O Nbd7 0-1',
];
const month = (() => { const d = new Date(); return `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`; })();
const games = Array.from({ length: N }, (_, i) => {
  const white = i % 2 === 0, p = pgns[i % 3], end = now - (N - i) * 3600;
  const d = new Date(end * 1000).toISOString().slice(0, 10).replace(/-/g, '.');
  const res = p.endsWith('1-0') ? ['win', 'checkmated'] : p.endsWith('0-1') ? ['checkmated', 'win'] : ['agreed', 'agreed'];
  return { url: `https://www.chess.com/game/live/m${i}`, pgn: `[White "${white ? 'massif' : 'adv' + i}"]\n[Black "${white ? 'adv' + i : 'massif'}"]\n[UTCDate "${d}"]\n[Round "${i}"]\n\n${p}`,
    time_control: '180', time_class: 'blitz', end_time: end, rated: true, rules: 'chess', eco: 'https://www.chess.com/openings/Italian-Game',
    white: { username: white ? 'massif' : 'adv' + i, rating: 1500, result: res[0] }, black: { username: white ? 'adv' + i : 'massif', rating: 1490, result: res[1] } };
});
// the same game listed twice by the API (same PGN, another address): it must count once
games.push({ ...games[5], url: 'https://www.chess.com/game/live/m5-copy' });
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const seeded = games.slice(0, SEEDED).map((g) => ({ fp: fingerprint(g.pgn), analysis: { version: 1, engine: 'Stockfish 19 (double de test)', depth: 'standard', date: Date.now(), stage: 'final', total: 20, reached: 14,
  moves: Array.from({ length: 20 }, (_, k) => ({ ply: k + 1, color: k % 2 ? 'b' : 'w', san: 'a3', uci: 'a2a3', bestUci: 'a2a3', bestSan: 'a3', gap: 5, category: 'best', accuracy: 100, cpLoss: 0, phase: 'opening', winBefore: 50, winAfter: 50, before: { cp: 0 }, after: { cp: 0 }, pv: [], altPv: [], from: 52, to: 44, fenBefore: START, fenAfter: START, missedMate: false, missedTactic: false })) } }));

async function setup(page, errors, view) {
  page.on('pageerror', (e) => errors.push(`${view} pageerror ${e.message}`));
  await page.route(/flagcdn\.com|www\.chess\.com\/bundles|images\.chesscomfiles/, (x) => x.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>' }));
  await page.route('https://api.chess.com/**', (x) => {
    const u = x.request().url(), json = (b) => x.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
    if (!/player\/massif/.test(u)) return x.fulfill({ status: 404, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' });
    if (u.endsWith('/archives')) return json({ archives: [`https://api.chess.com/pub/player/massif/games/${month}`] });
    if (/games\/\d{4}\/\d\d$/.test(u)) return json({ games });
    if (u.endsWith('/stats')) return json({ chess_blitz: { last: { rating: 1500 } } });
    return json({ username: 'massif', url: 'https://www.chess.com/member/massif' });
  });
}
const counts = (page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-count]')].map((e) => [e.dataset.count, Number(e.querySelector('p').textContent) || 0])));
const state = (page) => page.textContent('[data-testid=campaign-state]');

(async () => {
  const errors = [], must = (c, m) => { if (!c) errors.push('CHECK ' + m); };
  fs.mkdirSync('/tmp/shots-campaign', { recursive: true });
  const dir = fs.mkdtempSync('/tmp/campaign-profile-');
  let ctx = await chromium.launchPersistentContext(dir, { viewport: { width: 1280, height: 900 } });
  let page = ctx.pages()[0] ?? await ctx.newPage();
  await setup(page, errors, 'desktop');
  await page.goto('http://localhost:5173/');
  await page.click('text=Passer').catch(() => {});
  await page.evaluate(async (rows) => {
    const db = await new Promise((ok, ko) => { const q = indexedDB.open('chess-analyzer', 2); q.onupgradeneeded = () => { const d = q.result; d.createObjectStore('analyses', { keyPath: 'id' }); d.createObjectStore('library', { keyPath: 'id' }).createIndex('owner', 'owner'); d.createObjectStore('results', { keyPath: 'fp' }); d.createObjectStore('positions', { keyPath: 'key' }); }; q.onsuccess = () => ok(q.result); q.onerror = ko; });
    const tx = db.transaction('results', 'readwrite'); for (const r of rows) tx.objectStore('results').put(r);
    await new Promise((ok) => (tx.oncomplete = ok)); db.close();
  }, seeded);
  // profile before any analysis of mine: no archetype is invented
  await page.goto('http://localhost:5173/#/massif/profile');
  await page.waitForSelector('[data-testid=archetypes-insufficient]', { timeout: 30000 }).catch(() => errors.push('profile without data'));
  await page.waitForSelector('[data-testid=evolution-insufficient]').catch(() => errors.push('evolution without data'));
  await page.screenshot({ path: '/tmp/shots-campaign/profile-empty.png', fullPage: true });
  // the page before starting
  await page.goto('http://localhost:5173/#/massif/analyze');
  await page.waitForSelector('[data-count=done]');
  await page.waitForFunction((n) => [...document.querySelectorAll('[data-count]')].reduce((s, e) => s + (Number(e.querySelector('p').textContent) || 0), 0) === n, N, { timeout: 30000 }).catch(() => {});
  let c = await counts(page);
  must(c.done === SEEDED && c.pending === N - SEEDED, `before: ${SEEDED} done, the rest waiting, the duplicate counted once ${JSON.stringify(c)}`);
  must((await state(page)).startsWith('Arrêtée'), 'nothing runs before the player asks');
  await page.screenshot({ path: '/tmp/shots-campaign/before.png', fullPage: true });
  // fast mode first: every game ends up done, and a finished game is never taken again (it used to loop forever)
  await page.click('[data-mode=fast]');
  await page.waitForFunction((n) => Number(document.querySelector('[data-count=done] p').textContent) === n, N, { timeout: 240000 }).catch(() => errors.push('fast campaign did not finish'));
  await page.waitForTimeout(4000);
  c = await counts(page);
  must(c.done === N && c.pending === 0 && c.running === 0, `fast mode finished and stays finished ${JSON.stringify(c)}`);
  must((await state(page)).startsWith('Terminée'), `fast mode: finished state (${await state(page)})`);
  await page.screenshot({ path: '/tmp/shots-campaign/fast-finished.png', fullPage: true });
  await page.click('text=Annuler les analyses en attente');
  // then the deeper mode deepens the fast analyses
  await page.click('[data-mode=standard]');
  await page.waitForFunction((d) => Number(document.querySelector('[data-count=done] p').textContent) >= d + 3, SEEDED, { timeout: 60000 }).catch(() => errors.push('analyses do not progress'));
  await page.screenshot({ path: '/tmp/shots-campaign/running.png', fullPage: true });
  // pause: nothing more finishes
  await page.click('text=Mettre en pause');
  // results are shown in batches every 2 s: let the last batch arrive
  await page.waitForTimeout(3000);
  const paused = (await counts(page)).done;
  await page.waitForTimeout(3000);
  must((await counts(page)).done === paused, 'paused: no new analysis');
  must((await state(page)).startsWith('En pause'), 'state shows the pause');
  // reload: still paused
  await page.reload();
  await page.waitForSelector('[data-testid=campaign-state]');
  must((await state(page)).startsWith('En pause'), 'pause survives a reload');
  must((await counts(page)).done >= paused, 'results kept after reload');
  // the game opened on screen goes first
  const target = games[N - 25];
  await page.click('text=Reprendre');
  await page.goto(`http://localhost:5173/#/massif/review/${encodeURIComponent(target.url)}/0`);
  const priority = await page.waitForSelector('text=/Analyse complète|Analyse terminée/', { timeout: 60000 }).then(() => true).catch(() => false);
  must(priority, 'the game on screen is analysed first');
  // close the browser, open it again: the campaign continues by itself
  await page.goto('http://localhost:5173/#/massif/analyze');
  const beforeClose = (await counts(page)).done; console.log('before close', JSON.stringify(await counts(page)));
  must(beforeClose < N, 'test needs games left when the browser closes');
  await ctx.close();
  ctx = await chromium.launchPersistentContext(dir, { viewport: { width: 1280, height: 900 } });
  page = ctx.pages()[0] ?? await ctx.newPage();
  await setup(page, errors, 'desktop-reopened');
  await page.goto('http://localhost:5173/#/massif/analyze');
  await page.waitForSelector('[data-count=done]');
  await page.waitForFunction((d) => Number(document.querySelector('[data-count=done] p').textContent) > d, beforeClose, { timeout: 60000 }).catch(() => errors.push('no automatic resumption after reopening'));
  must((await state(page)).startsWith('En cours') || (await state(page)).startsWith('Terminée'), 'running again after reopening, without clicking');
  // until the end
  await page.waitForFunction((n) => Number(document.querySelector('[data-count=done] p').textContent) === n, N, { timeout: 240000 }).catch(() => errors.push('campaign did not finish'));
  c = await counts(page);
  must(c.done === N && c.pending === 0 && c.error === 0, `finished ${JSON.stringify(c)}`);
  must((await state(page)).startsWith('Terminée'), 'finished state');
  await page.screenshot({ path: '/tmp/shots-campaign/finished.png', fullPage: true });
  // cancel: the campaign stops and nothing is lost
  await page.click('text=Annuler les analyses en attente');
  must((await state(page)).startsWith('Arrêtée'), 'cancelled');
  must((await counts(page)).done === N, 'results kept after cancelling');
  // the profile now has data
  await page.goto('http://localhost:5173/#/massif/profile');
  await page.waitForSelector('h2:has-text("Mon style")');
  const shown = await page.textContent('[data-stat="Parties"] span');
  must(shown === String(N), `the duplicate counts once on the profile: ${shown}`);
  await page.screenshot({ path: '/tmp/shots-campaign/profile.png', fullPage: true });
  // mobile layout of the page
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('http://localhost:5173/#/massif/analyze'); await page.waitForSelector('[data-count=done]');
  must(await page.evaluate(() => document.scrollingElement.scrollWidth - innerWidth) <= 2, 'no horizontal overflow on mobile');
  await page.screenshot({ path: '/tmp/shots-campaign/mobile.png', fullPage: true });
  await page.goto('http://localhost:5173/#/massif/profile'); await page.waitForSelector('h2:has-text("Mon style")');
  must(await page.evaluate(() => document.scrollingElement.scrollWidth - innerWidth) <= 2, 'no horizontal overflow on the profile, mobile');
  await page.screenshot({ path: '/tmp/shots-campaign/profile-mobile.png', fullPage: true });
  await ctx.close();
  if (errors.length) { console.log('FAIL\n' + errors.join('\n')); process.exit(1); }
  console.log('campaign OK');
})().catch((e) => { console.error(e); process.exit(1); });
