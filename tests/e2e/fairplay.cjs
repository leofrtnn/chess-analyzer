// Anti-cheat page in a real browser. All players and analyses are SYNTHETIC, generated here and written into the
// browser's storage: ordinary players get ordinary values, no comparison without references, engine-like case high.
const { chromium } = require('playwright');
const { fingerprint } = require('/tmp/pgnfile.cjs');
const now = Math.floor(Date.now() / 1000);
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
const PLAYERS = {
  ordinaire: { n: 80, me: { top1: 0.5 }, opp: { top1: 0.5 }, expect: [25, 75], level: ['normal'] },
  peu: { n: 6, me: { top1: 0.9 }, opp: { top1: 0.5 }, expect: null },
  fort: { n: 80, me: { top1: 0.65 }, opp: { top1: 0.4 }, rating: 2200, oppRating: 1500, expect: null },
  mixte: { n: 80, me: { top1: 0.5 }, opp: { top1: 0.5 }, mixed: true, expect: [25, 75], level: ['normal'] },
  synthetique: { n: 80, me: { top1: 0.9, complex: 0.9, cp: 8, spent: 1 }, opp: { top1: 0.48 }, clocks: true, expect: [90, 100], level: ['cheater'] },
};
function build(name, o, seed) {
  const r = rng(seed), raws = [], results = [];
  for (let i = 0; i < o.n; i++) {
    const white = i % 2 === 0, me = name, other = 'adv' + i, end = now - (o.n - i) * 86400;
    const d = new Date(end * 1000).toISOString().slice(0, 10).replace(/-/g, '.');
    const pgn = `[White "${white ? me : other}"]\n[Black "${white ? other : me}"]\n[UTCDate "${d}"]\n[Round "${i}"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 *`;
    const myR = o.rating ?? 1500, opR = o.oppRating ?? 1500;
    raws.push({ url: `https://www.chess.com/game/live/${name}${i}`, pgn, time_control: '600', time_class: 'rapid', end_time: end, rated: true, rules: 'chess', eco: 'https://www.chess.com/openings/Ruy-Lopez-Opening',
      white: { username: white ? me : other, rating: white ? myR : opR, result: 'win' }, black: { username: white ? other : me, rating: white ? opR : myR, result: 'resigned' } });
    const moves = [];
    for (let ply = 1; ply <= 70; ply++) {
      const c = ply % 2 ? 'w' : 'b', side = (c === 'w') === white ? o.me : o.opp, cx = r() < 0.25;
      const hit = r() < (cx ? side.complex ?? side.top1 * 0.7 : side.top1), cp = hit ? 0 : Math.round(-Math.log(1 - r()) * (side.cp ?? 60));
      moves.push({ ply, color: c, san: 'a3', uci: hit ? 'a2a3' : 'b2b3', bestUci: 'a2a3', bestSan: 'a3', gap: cx ? 20 : 5, category: hit ? 'best' : 'good', accuracy: hit ? 100 : 70, cpLoss: cp,
        phase: ply < 20 ? 'opening' : 'middlegame', winBefore: 50, winAfter: 50, before: { cp: 0 }, after: { cp: 0 }, pv: [], altPv: [], from: 52, to: 44, fenBefore: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', fenAfter: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', missedMate: false, missedTactic: false,
        spent: o.clocks ? (cx && hit ? side.spent ?? 10 : 4) : undefined });
    }
    results.push({ fp: fingerprint(pgn), analysis: { version: 1, engine: 'Stockfish', depth: o.mixed && i % 3 === 0 ? 'fast' : 'standard', date: Date.now(), stage: 'final', moves, total: 70 } });
  }
  return { raws, results };
}
(async () => {
  const browser = await chromium.launch();
  const out = process.env.SHOTS || '/tmp/shots-fairplay';
  require('fs').mkdirSync(out, { recursive: true });
  const errors = [], must = (c, m) => { if (!c) errors.push('CHECK ' + m); };
  const data = Object.fromEntries(Object.entries(PLAYERS).map(([k, o], i) => [k, build(k, o, 100 + i)]));
  for (const [view, viewport] of [['desktop', { width: 1280, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
    const page = await browser.newPage({ viewport });
    page.on('pageerror', (e) => errors.push(e.stack || e.message));
    await page.route(/flagcdn\.com|www\.chess\.com\/bundles/, (x) => x.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>' }));
    await page.route('https://api.chess.com/**', (x) => {
      const u = x.request().url(), name = u.match(/player\/([^/]+)/)?.[1], json = (b) => x.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
      if (!data[name]) return x.fulfill({ status: 404, body: '{}' });
      if (u.endsWith('/archives')) return json({ archives: [`https://api.chess.com/pub/player/${name}/games/2026/12`] });
      if (/games\/\d{4}\/\d\d$/.test(u)) return json({ games: data[name].raws });
      if (u.endsWith('/stats')) return json({ chess_rapid: { last: { rating: 1500 } } });
      return json({ username: name, url: 'https://www.chess.com/member/' + name });
    });
    await page.goto('http://localhost:5173/');
    await page.click('text=Suivant'); await page.click('text=Passer');
    // write the synthetic analyses where the site keeps its own
    await page.evaluate(async (rows) => {
      const db = await new Promise((ok, ko) => { const q = indexedDB.open('chess-analyzer', 2); q.onupgradeneeded = () => { const d = q.result; d.createObjectStore('analyses', { keyPath: 'id' }); d.createObjectStore('library', { keyPath: 'id' }).createIndex('owner', 'owner'); d.createObjectStore('results', { keyPath: 'fp' }); d.createObjectStore('positions', { keyPath: 'key' }); }; q.onsuccess = () => ok(q.result); q.onerror = ko; });
      const tx = db.transaction('results', 'readwrite');
      for (const row of rows) tx.objectStore('results').put(row);
      await new Promise((ok) => (tx.oncomplete = ok));
      db.close();
    }, Object.values(data).flatMap((d) => d.results));
    for (const [name, o] of Object.entries(PLAYERS)) {
      await page.goto(`http://localhost:5173/#/${name}/games`);
      await page.waitForSelector(`text=${o.n}/${o.n} analysées`, { timeout: 30000 }).catch(async () => { await page.screenshot({ path: out + '/debug.png' }); console.log(errors.join('\n')); throw new Error('no games'); });
      await page.evaluate((n) => { location.hash = `#/${n}/fairplay`; }, name);
      await page.waitForSelector('[data-testid=cheat-summary]');
      if (o.expect) {
        await page.waitForSelector('[data-testid=cheat-average]', { timeout: 20000 }).catch(() => errors.push(`${view} ${name}: no average`));
        const avg = Number((await page.textContent('[data-testid=cheat-average]').catch(() => '-1')).replace(/\D/g, ''));
        must(avg >= o.expect[0] && avg <= o.expect[1], `${view} ${name}: average ${avg} %, expected ${o.expect}`);
        const lvl = await page.getAttribute('[data-testid=cheat-level]', 'data-level').catch(() => null);
        must(o.level.includes(lvl), `${view} ${name}: level ${lvl}, expected ${o.level}`);
        const lines = await page.locator('[data-game-index]').count();
        // the mixed player's fast analyses are not compared with the deep ones
        must(name === 'mixte' ? lines > 0 && lines < o.n : lines === o.n, `${name}: one line per game analysed the same way (${lines})`);
        must(await page.locator('[data-game-index] >> text=/\\d+ %/').count() > 0, `${name}: a percentage per game`);
      } else {
        await page.waitForSelector('[data-testid=cheat-none]', { timeout: 20000 }).catch(() => errors.push(`${view} ${name}: no index expected`));
        must(/Pas encore assez de parties/.test(await page.textContent('[data-testid=cheat-none]').catch(() => '')), `${name}: says why`);
      }
      if (name === 'synthetique') {
        await page.locator('[data-game-index]').first().click();
        await page.waitForURL(/review/, { timeout: 10000 }).catch(() => errors.push('a game opens its review'));
        await page.goBack();
        await page.waitForSelector('[data-testid=cheat-summary]');
      }
      await page.screenshot({ path: `${out}/${view}-${name}.png`, fullPage: true });
    }
    // reachable from the statistics page, not from the main menu
    must(await page.locator('nav >> text=Anti-triche').count() === 0, 'not in the menu');
    await page.close();
  }
  await browser.close();
  if (errors.length) { console.log('FAIL\n' + errors.join('\n')); process.exit(1); }
  console.log('OK fairplay e2e');
})();
