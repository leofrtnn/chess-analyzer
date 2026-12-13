// Measures the app on a 600-game account with the CPU slowed 4×. Serve dist on :5173 first.
const { chromium } = require('playwright');
const data = require('/tmp/perf-fixtures.json');
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
(async () => {
  // software rendering only, as on a computer with hardware acceleration switched off
  const browser = await chromium.launch({ args: ['--disable-gpu', '--disable-accelerated-2d-canvas', '--disable-gpu-compositing'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('https://api.chess.com/**', (route) => {
    const u = route.request().url();
    const json = (b) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
    if (u.endsWith('/archives')) return json({ archives: data.months.map((_, i) => `https://api.chess.com/pub/player/tester/games/2026/${String(12 - i).padStart(2, '0')}`).reverse() });
    const m = u.match(/games\/\d{4}\/(\d\d)$/);
    if (m) return json({ games: data.months[12 - Number(m[1])] ?? [] });
    if (u.endsWith('/stats')) return json({ chess_blitz: { last: { rating: 1221 }, record: { win: 300, loss: 260, draw: 40 }, best: { rating: 1301 } } });
    return json({ username: 'tester', url: 'https://www.chess.com/member/Tester', joined: 1600000000, name: 'Test Player' });
  });
  await page.addInitScript(() => {
    localStorage.setItem('onboarded', '1'); localStorage.setItem('background', 'off');
    window.__long = [];
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push(e.duration); }).observe({ entryTypes: ['longtask'] });
  });
  await page.goto('http://localhost:5173/');
  await page.evaluate(async (results) => {
    const db = await new Promise((ok, ko) => {
      const r = indexedDB.open('chess-analyzer', 2);
      r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('analyses', { keyPath: 'id' }); d.createObjectStore('library', { keyPath: 'id' }).createIndex('owner', 'owner'); d.createObjectStore('results', { keyPath: 'fp' }); d.createObjectStore('positions', { keyPath: 'key' }); };
      r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
    });
    const t = db.transaction('results', 'readwrite');
    for (const r of results) t.objectStore('results').put(r);
    await new Promise((ok) => { t.oncomplete = ok; });
    db.close();
  }, data.results);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await cdp.send('Performance.enable');
  const out = {};
  const settle = () => page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => setTimeout(ok, 0))));
  const timed = async (name, fn) => {
    await page.evaluate(() => (window.__long = []));
    const t = Date.now(); await fn(); await settle();
    out[name] = { ms: Date.now() - t, blocked: Math.round(await page.evaluate(() => window.__long.reduce((s, d) => s + Math.max(0, d - 50), 0))) };
  };
  await timed('load games list (first 3 months)', async () => { await page.goto('http://localhost:5173/#/tester/games'); await page.waitForSelector('text=rival0'); await page.waitForFunction(() => !document.body.textContent.includes('Chargement'), null, { timeout: 120000 }); await page.waitForTimeout(500); });
  out.domNodes = await page.evaluate(() => document.getElementsByTagName('*').length);
  await timed('open profile', async () => { await page.click('nav >> text=Tableau de bord'); await page.waitForSelector('text=Meilleur rating'); });
  await timed('change period filter', async () => { await page.selectOption('select[aria-label="Cadence"]', 'blitz'); });
  await timed('open progress charts', async () => { await page.click('nav >> text=Progrès'); await page.waitForSelector('text=Courbes de progression'); });
  await timed('open games list', async () => { await page.click('nav >> text=Parties'); await page.waitForSelector('text=rival0'); });
  await page.screenshot({ path: '/tmp/perf.png' });
  console.log(JSON.stringify(out));
  await timed('open a review', async () => { await page.click('li button:has-text("Revoir") >> nth=0'); await page.waitForSelector('text=Courbe d’avantage', { state: 'attached' }); });
  const work = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
  const cost = async (name, n, fn) => {
    const b = await work(); for (let i = 0; i < n; i++) { await fn(i); await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)))); } const a = await work();
    out[name] = Object.fromEntries(['ScriptDuration', 'LayoutDuration', 'RecalcStyleDuration', 'TaskDuration'].map((k) => [k, +(((a[k] - b[k]) * 1000) / n).toFixed(1)]));
  };
  if (process.env.PROFILE) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.start'); }
  await cost('per next move (ms of renderer work)', 20, () => page.keyboard.press('ArrowRight'));
  if (process.env.PROFILE) {
    const { profile } = await cdp.send('Profiler.stop');
    const self = {}; const byId = new Map(profile.nodes.map((n) => [n.id, n]));
    profile.samples.forEach((id, i) => { const f = byId.get(id).callFrame; const k = `${f.functionName || '(anon)'} ${f.url.split('/').pop()}:${f.lineNumber}:${f.columnNumber}`; self[k] = (self[k] || 0) + profile.timeDeltas[i] / 1000; });
    console.log(Object.entries(self).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, v]) => `${v.toFixed(0)}ms ${k}`).join('\n'));
  }
  await page.keyboard.press('Home');
  const steps = [];
  for (let i = 0; i < 25; i++) {
    const t = await page.evaluate(() => performance.now());
    await page.keyboard.press('ArrowRight');
    await settle();
    steps.push((await page.evaluate(() => performance.now())) - t);
  }
  out['next move (median ms)'] = Math.round(median(steps));
  await page.locator('h2:has-text("Courbe d’avantage")').scrollIntoViewIfNeeded();
  const curve = page.locator('svg[aria-label^="Courbe d’avantage"]');
  await curve.scrollIntoViewIfNeeded();
  const box = await curve.boundingBox();
  await timed('hover across the curve (30 moves)', async () => { for (let i = 0; i < 30; i++) { await page.mouse.move(box.x + 40 + (i / 30) * (box.width - 60), box.y + box.height / 2); await settle(); } });
  await cost('per hover step (ms of renderer work)', 30, (i) => page.mouse.move(box.x + 40 + (i / 30) * (box.width - 60), box.y + box.height / 2));
  // analysis running in the background: how often is the interface blocked?
  await page.click('nav >> text=Parties');
  await page.evaluate(() => (window.__long = []));
  await page.selectOption('select[aria-label="Analyse en arrière-plan (site ouvert)"]', 'fast').catch(async () => page.selectOption('select[aria-label*="arrière-plan"]', 'fast'));
  await page.waitForTimeout(10000);
  out['blocked during 10 s of background analysis (ms)'] = Math.round(await page.evaluate(() => window.__long.reduce((s, d) => s + Math.max(0, d - 50), 0)));
  out['JS heap (MB)'] = Math.round((await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'JSHeapUsedSize').value / 1e6);
  console.log(JSON.stringify(out, null, 1));
  if (errors.length) console.log(errors);
  await browser.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
