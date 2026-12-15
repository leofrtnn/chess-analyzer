// Shared analyses through Supabase, in real browsers (engine: test double; Supabase: an in-memory imitation of its
// REST interface). A analyses a profile; B, another browser, gets every analysis without computing; a forged analysis
// is refused by C, which computes that game itself; imported PGN files are never sent.
const { chromium } = require('playwright');
const fs = require('fs');
const { fingerprint } = require('/tmp/pgnfile.cjs');
const N = 6, now = Math.floor(Date.now() / 1000);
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
  return { url: `https://www.chess.com/game/live/s${i}`, pgn: `[White "${white ? 'partage' : 'adv' + i}"]\n[Black "${white ? 'adv' + i : 'partage'}"]\n[UTCDate "${d}"]\n[Round "${i}"]\n\n${p}`,
    time_control: '180', time_class: 'blitz', end_time: end, rated: true, rules: 'chess', eco: 'https://www.chess.com/openings/Italian-Game',
    white: { username: white ? 'partage' : 'adv' + i, rating: 1500, result: res[0] }, black: { username: white ? 'adv' + i : 'partage', rating: 1490, result: res[1] } };
});
const store = new Map(), published = [];
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'apikey, authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' };

async function setup(page, errors, name) {
  page.on('pageerror', (e) => errors.push(`${name} pageerror ${e.message}`));
  await page.route(/flagcdn\.com|www\.chess\.com\/bundles|images\.chesscomfiles/, (x) => x.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>' }));
  await page.route('**/config.json', (x) => x.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ supabaseUrl: 'https://projet.supabase.co', supabaseKey: 'cle-publique' }) }));
  await page.route('https://projet.supabase.co/**', async (x) => {
    const r = x.request(), u = decodeURIComponent(r.url());
    if (r.method() === 'OPTIONS') return x.fulfill({ status: 204, headers: CORS });
    if (r.headers().apikey !== 'cle-publique') return x.fulfill({ status: 401, headers: CORS, body: '{}' });
    if (u.includes('/rpc/publish_analysis')) {
      const b = JSON.parse(r.postData()); published.push(b.p_fp);
      const old = store.get(b.p_fp), rank = (a) => (a.stage === 'quick' ? 0 : 100) + ({ fast: 10, standard: 14, deep: 18 })[a.depth];
      if (!old || rank(b.p_analysis) >= rank(old)) store.set(b.p_fp, b.p_analysis);
      return x.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: 'true' });
    }
    const fps = u.match(/fp=in\.\(([^)]*)\)/)[1].split(',');
    return x.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(fps.filter((f) => store.has(f)).map((fp) => ({ fp, analysis: store.get(fp) }))) });
  });
  await page.route('https://api.chess.com/**', (x) => {
    const u = x.request().url(), json = (b) => x.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
    if (!/player\/partage/.test(u)) return x.fulfill({ status: 404, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' });
    if (u.endsWith('/archives')) return json({ archives: [`https://api.chess.com/pub/player/partage/games/${month}`] });
    if (/games\/\d{4}\/\d\d$/.test(u)) return json({ games });
    if (u.endsWith('/stats')) return json({ chess_blitz: { last: { rating: 1500 } } });
    return json({ username: 'partage', url: 'https://www.chess.com/member/partage' });
  });
}
const done = (page) => page.evaluate(() => Number(document.querySelector('[data-count=done] p')?.textContent) || 0);
async function browser(name, errors) {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(`/tmp/shared-${name}-`), { viewport: { width: 1280, height: 900 } });
  const page = ctx.pages()[0] ?? await ctx.newPage();
  await setup(page, errors, name);
  await page.goto('http://localhost:5173/');
  await page.click('text=Passer').catch(() => {});
  await page.goto('http://localhost:5173/#/partage/analyze');
  await page.waitForSelector('[data-count=done]', { timeout: 30000 });
  return { ctx, page };
}

(async () => {
  const errors = [], must = (c, m) => { if (!c) errors.push('CHECK ' + m); };
  // A analyses everything: each finished analysis is published
  const a = await browser('A', errors);
  await a.page.click('[data-mode=standard]');
  await a.page.waitForFunction((n) => Number(document.querySelector('[data-count=done] p').textContent) === n, N, { timeout: 120000 }).catch(() => errors.push('A did not finish'));
  await a.page.waitForTimeout(1500);
  must(store.size === N, `A published every game (${store.size}/${N})`);
  must(games.every((g) => store.has(fingerprint(g.pgn))), 'stored under the fingerprint of each game');
  await a.ctx.close();

  // B: another browser gets them all without starting anything
  const b = await browser('B', errors);
  await b.page.waitForFunction((n) => Number(document.querySelector('[data-count=done] p').textContent) === n, N, { timeout: 60000 }).catch(() => {});
  must(await done(b.page) === N, `B received the ${N} analyses (${await done(b.page)})`);
  must(/déjà analysée/.test(await b.page.textContent('[data-testid=shared-received]').catch(() => '')), 'B says the analyses were received');
  must((await b.page.textContent('[data-testid=campaign-state]')).startsWith('Arrêtée'), 'B computed nothing on its own');
  await b.ctx.close();

  // a forged analysis: a blunder invented in game 2
  const victim = fingerprint(games[2].pgn), forged = JSON.parse(JSON.stringify(store.get(victim)));
  forged.moves[7] = { ...forged.moves[7], category: 'blunder', winBefore: 99 };
  store.set(victim, forged);
  const c = await browser('C', errors);
  // shown at once, then dropped by the check on this device
  await c.page.waitForFunction((n) => Number(document.querySelector('[data-count=done] p').textContent) === n - 1, N, { timeout: 60000 }).catch(() => {});
  must(await done(c.page) === N - 1, `C refused the forged analysis (${await done(c.page)} done)`);
  // C computes that game itself, and its honest analysis replaces the forged one for everyone
  await c.page.click('[data-mode=standard]');
  await c.page.waitForFunction((n) => Number(document.querySelector('[data-count=done] p').textContent) === n, N, { timeout: 60000 }).catch(() => errors.push('C did not compute the refused game'));
  await c.page.waitForTimeout(1500);
  must(store.get(victim).moves[7].category !== 'blunder' || store.get(victim).moves[7].winBefore !== 99, 'the shared copy is repaired');
  await c.ctx.close();

  // an imported PGN file is never sent
  const before = published.length;
  const d = await browser('D', errors);
  await d.page.goto('http://localhost:5173/#/@import');
  await d.page.setInputFiles('input[type=file]', { name: 'prive.pgn', mimeType: 'application/x-chess-pgn', buffer: Buffer.from('[White "Moi"]\n[Black "Ami"]\n[Result "1-0"]\n\n1. f3 e5 2. g4 Qh4# 0-1\n') }).catch((e) => errors.push('import ' + e.message));
  await d.page.waitForTimeout(8000);
  must(published.length === before || published.slice(before).every((f) => games.some((g) => fingerprint(g.pgn) === f)), 'private PGN never published');
  await d.ctx.close();

  console.log(errors.length ? 'FAIL\n' + errors.join('\n') : 'OK');
  process.exit(errors.length ? 1 : 0);
})();
