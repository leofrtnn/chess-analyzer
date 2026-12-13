// Real engine: the difficulty levels must play legal chess, and the stronger level must score more overall.
const { chromium } = require('playwright');
(async () => {
  require('esbuild').buildSync({ entryPoints: ['tests/e2e/bots-match.ts'], bundle: true, format: 'iife', outfile: 'dist/bots-match.js' });
  const browser = await chromium.launch();
  const page = await browser.newPage();
  page.on('console', (m) => console.log(m.text()));
  await page.goto('http://localhost:5173/');
  await page.addScriptTag({ url: 'bots-match.js' });
  const r = await page.evaluate(() => window.match());
  console.log(`Stronger side: ${r.strongerTotal}/${r.games}`);
  if (r.strongerTotal < r.games * 0.7) throw new Error('levels are not clearly ordered');
  if (r.weaker.length) throw new Error('a level loses against the one below: ' + r.weaker.join(' ; '));
  console.log('BOT LEVELS OK');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
