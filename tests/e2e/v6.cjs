// Neuille chat (computed answers, then a stand-in for the in-browser model), its actions on the board, board appearance, and the sync code across two devices.
// Needs dist on :5173 (with the fake engine) and tests/e2e/cloud-server.ts on :8787.
const { chromium } = require('playwright');
const now = Math.floor(Date.now() / 1000);
const pgn = '[White "tester"]\n[Black "rival"]\n[Date "2026.12.01"]\n\n1. f3 e5 2. g4 Qh4# 0-1';
const games = [{ url: 'https://www.chess.com/game/live/1', pgn, time_control: '180', time_class: 'blitz', end_time: now - 86400, rated: true, rules: 'chess',
  white: { username: 'tester', rating: 1200, result: 'checkmated' }, black: { username: 'rival', rating: 1190, result: 'win' } }];
const errors = [];
const must = (c, m) => { if (!c) errors.push('CHECK ' + m); };

async function device(browser, viewport) {
  const context = await browser.newContext({ viewport });
  await context.addInitScript(() => { localStorage.setItem('onboarded', '1'); localStorage.setItem('background', 'off'); });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/config.json', (r) => r.fulfill({ contentType: 'application/json', body: '{"apiUrl":"http://localhost:8787"}' }));
  await page.route(/flagcdn\.com|chess\.com\/bundles/, (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>' }));
  await page.route('https://api.chess.com/**', (route) => {
    const u = route.request().url();
    const json = (b) => route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
    if (u.endsWith('/archives')) return json({ archives: ['https://api.chess.com/pub/player/tester/games/2026/12'] });
    if (/games\/\d{4}\/\d\d$/.test(u)) return json({ games });
    if (u.endsWith('/stats')) return json({});
    return json({ username: 'tester' });
  });
  return page;
}
const send = async (page, text) => { await page.fill('input[aria-label="Message pour Neuille"]', text); await page.click('aside button:has-text("Envoyer")'); };

(async () => {
  const browser = await chromium.launch();
  for (const [name, viewport] of [['desktop', { width: 1280, height: 850 }], ['mobile', { width: 390, height: 844 }]]) {
    const page = await device(browser, viewport);
    await page.goto('http://localhost:5173/#/tester/games');
    await page.waitForSelector('text=rival');
    await page.click('button:has-text("Analyser") >> nth=-1');
    await page.waitForSelector('text=Demander à Neuille', { timeout: 30000 });
    await page.click('button:has-text("Demander à Neuille")');
    await page.waitForSelector('text=Pose-moi une question');
    await send(page, 'Montre-moi la menace');
    await page.click('button:has-text("Dessiner les flèches")');
    must(await page.locator('#board [data-arrow]').count() >= 1, name + ' arrow drawn by Neuille');
    await send(page, 'Qu’est-ce que je dois retenir de cette partie ?');
    await page.click('button:has-text("Aller au coup 2. g4")');
    await send(page, 'Compare mes parties');
    await page.waitForSelector('aside >> text=dernières parties contre', { timeout: 10000 });
    await page.screenshot({ path: `/tmp/shots/${name}-v6-chat.png` });
    if (name === 'mobile') {
      const board = await page.locator('#board svg[aria-label^="Échiquier"]').boundingBox(), panel = await page.locator('aside[aria-label="Discussion avec Neuille"]').boundingBox();
      must(panel.y > viewport.height * 0.4 && board.width > 250, 'mobile: the sheet leaves room for the board');
    }
    await page.click('aside button:has-text("Bilan")');
    await page.waitForSelector('text=30 dernières contre 30 précédentes');
    await page.click('button[aria-label="Fermer Neuille"]');
    // the conversation survives a reload
    await page.reload();
    await page.click('button[aria-label="Parler à Neuille"]');
    await page.click('aside button:has-text("Historique")');
    await page.click('aside button:has-text("Montre-moi la menace")');
    await page.waitForSelector('aside >> text=Montre-moi la menace');
    await page.click('button[aria-label="Fermer Neuille"]');

    // appearance: instant, then remembered
    await page.goto('http://localhost:5173/#/@settings');
    await page.click('button:has-text("Vert traditionnel")');
    await page.click('button:has-text("Pixel (geek)")');
    must(await page.locator('svg[aria-label^="Échiquier"] rect[fill="#6f9153"]').count() > 0, name + ' green squares');
    await page.screenshot({ path: `/tmp/shots/${name}-v6-settings.png`, fullPage: true });
    await page.reload();
    await page.waitForSelector('button[aria-pressed="true"]:has-text("Pixel (geek)")');
    must(await page.evaluate((w) => document.documentElement.scrollWidth <= w, viewport.width), name + ' no horizontal overflow');

    if (name === 'desktop') {
      await page.click('text=Créer mon code');
      await page.waitForSelector('text=Synchronisé.');
      const code = await page.evaluate(() => localStorage.getItem('sync.code'));
      const other = await device(browser, { width: 390, height: 844 });
      await other.goto('http://localhost:5173/#/@settings');
      await other.fill('input[aria-label="Code d’un autre appareil"]', code);
      await other.click('button:has-text("Relier")');
      await other.waitForSelector('button[aria-pressed="true"]:has-text("Vert traditionnel")', { timeout: 10000 });
      await other.click('button[aria-label="Parler à Neuille"]');
      await other.click('aside button:has-text("Historique")');
      must(await other.locator('aside button:has-text("Montre-moi la menace")').count() === 1, 'conversation on the other device');
      await other.click('button[aria-label="Fermer Neuille"]');
      await other.click('text=Restaurer les réglages par défaut');
      await other.waitForSelector('button[aria-pressed="true"]:has-text("Violet NeuilleChess")');
    }
  }
  // the in-browser model, stood in by a fake library and a fake graphics card
  const ai = await device(browser, { width: 390, height: 844 });
  await ai.addInitScript(() => Object.defineProperty(navigator, 'gpu', { value: { requestAdapter: async () => ({ features: new Set() }) } }));
  await ai.route('https://cdn.jsdelivr.net/**', (r) => r.fulfill({ contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' },
    body: `export async function CreateMLCEngine(id){ return { interruptGenerate(){}, chat:{completions:{ async create(){ return (async function*(){ for (const c of ['<think>x</think>', 'Réponse du modèle ' + id, ' puis Dxa8.']) yield { choices:[{delta:{content:c}}] }; })(); } } } }; }` }));
  await ai.goto('http://localhost:5173/#/tester/games');
  await ai.click('button[aria-label="Parler à Neuille"]');
  await ai.click('aside button:has-text("Standard (conseillé)")');
  await send(ai, 'Explique la fourchette');
  await ai.waitForSelector('text=Réponse du modèle Qwen3.5-2B-q4f32_1-MLC');
  await ai.waitForSelector('text=Non vérifié par Stockfish : Dxa8');
  await ai.screenshot({ path: '/tmp/shots/mobile-v6-ai.png' });
  console.log('V6', errors.length ? errors : 'OK');
  await browser.close();
})().catch((e) => { console.error(e.message.slice(0, 600), errors); process.exit(1); });
