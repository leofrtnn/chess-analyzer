// Installable app and offline use, in a real browser: the service worker caches the site; with the network cut,
// the home page, RetroChess and a saved route still open. Served on 127.0.0.1 (the worker is off on localhost).
const { chromium } = require('playwright');
const BASE = 'http://127.0.0.1:5174/';
(async () => {
  const errors = [], must = (c, m) => { if (!c) errors.push('CHECK ' + m); };
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('pageerror ' + e.message));
  await page.goto(BASE);
  const manifest = await page.evaluate(async () => (await fetch(document.querySelector('link[rel=manifest]').href)).json());
  must(manifest.display === 'standalone' && manifest.icons.some((i) => i.sizes === '512x512'), 'manifest installable');
  await page.waitForFunction(() => navigator.serviceWorker?.controller || navigator.serviceWorker?.ready.then(() => true), null, { timeout: 20000 });
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 20000 }).catch(() => errors.push('no controlling worker'));
  // visit RetroChess once online so its chunk is cached, then cut the network
  await page.goto(BASE + '#/@retro'); await page.waitForSelector('[data-testid=retro-rank]');
  await ctx.setOffline(true);
  for (const route of ['#/', '#/@retro', '#/@retro/f01']) {
    await page.goto(BASE + route).catch((e) => errors.push(`offline ${route}: ${e.message}`));
    await page.waitForSelector(route === '#/' ? 'text=Comprends chaque coup' : route.endsWith('f01') ? '[data-testid=retro-board]' : 'text=L’école', { timeout: 15000 }).catch(() => errors.push(`offline ${route} did not render`));
  }
  await page.screenshot({ path: '/tmp/offline.png' });
  await ctx.setOffline(false);
  await browser.close();
  console.log(errors.length ? 'FAIL\n' + errors.join('\n') : 'offline OK');
  process.exit(errors.length ? 1 : 0);
})();
