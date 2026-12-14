// Account flow in a real browser: local account server (FAKE_CHESSCOM=1) on :8788, site on :5173 with accountApi pointing to it.
const { chromium } = require('playwright');
const API = 'http://localhost:8788';
(async () => {
  const browser = await chromium.launch();
  const out = process.env.SHOTS || '/tmp/shots-account';
  require('fs').mkdirSync(out, { recursive: true });
  const errors = [];
  const must = (c, m) => { if (!c) errors.push('CHECK ' + m); };
  const prepare = async (page, { accountApi = API } = {}) => {
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/config.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ apiUrl: '', accountApi }) }));
    await page.route(/flagcdn\.com|www\.chess\.com\/bundles/, (r) => r.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>' }));
    // the browser's own Chess.com requests: a profile with no games, so that every game shown comes from the account server
    await page.route('https://api.chess.com/**', (r) => {
      const u = r.request().url(), json = (b) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
      if (u.endsWith('/archives')) return json({ archives: [] });
      if (u.endsWith('/stats')) return json({});
      return json({ username: 'x', url: 'https://www.chess.com/member/x' });
    });
    await page.addInitScript(() => { try { localStorage.setItem('onboarded', '1'); } catch {} });
  };
  const fakeLocation = (username, location) => fetch(`${API}/__fake/profile`, { method: 'POST', body: JSON.stringify({ username, location }) });

  for (const [name, viewport, user] of [['desktop', { width: 1280, height: 900 }, 'tester'], ['mobile', { width: 390, height: 844 }, 'mobiletester']]) {
    const ctx = await browser.newContext({ viewport });
    const page = await ctx.newPage();
    await prepare(page);
    await page.goto('http://localhost:5173/#/@account');
    await page.click('text=Passer').catch(() => {});
    await page.waitForSelector('text=Associer mon profil Chess.com');
    await page.screenshot({ path: `${out}/${name}-1-associer.png` });
    // an unknown profile is refused
    await page.fill('input[aria-label="Pseudo Chess.com"]', 'nobody');
    await page.click('button:has-text("C’est mon profil")');
    await page.waitForSelector('text=Aucun profil Chess.com');
    // proof of ownership
    await page.fill('input[aria-label="Pseudo Chess.com"]', user);
    await page.click('button:has-text("C’est mon profil")');
    const code = (await page.locator('[data-testid=proof-code]').textContent()).trim();
    must(/^NEUILLE-[A-Z0-9]{6}$/.test(code), 'code format ' + code);
    await page.screenshot({ path: `${out}/${name}-2-preuve.png` });
    await page.click('button:has-text("Vérifier")');
    await page.waitForSelector('text=/Code absent du profil/');
    await fakeLocation(user, `Lyon ${code}`);
    await page.click('button:has-text("Vérifier")');
    await page.waitForSelector('[data-testid=status-verified]');
    must(await page.locator('[data-testid=status-followed]').count() === 0, 'verified is not shown as followed');
    // same site: the session is an HttpOnly cookie, out of reach of page scripts
    const stored = await page.evaluate(() => ({ token: localStorage.getItem('neuille-session'), cookie: document.cookie }));
    must(stored.token === null && !/neuille_session/.test(stored.cookie), 'session not readable by scripts ' + JSON.stringify(stored));
    // synchronisation by the server
    await page.click('button:has-text("Synchroniser")');
    await page.waitForSelector('text=/4 nouvelle\\(s\\) partie\\(s\\)/');
    await page.reload();
    await page.waitForSelector('[data-testid=sync-state]:has-text("Synchronisé")');
    await page.screenshot({ path: `${out}/${name}-3-verifie.png`, fullPage: true });
    // a followed profile looks different
    await page.fill('input[aria-label="Pseudo Chess.com"]', 'someone');
    await page.click('button:has-text("Seulement le suivre")');
    await page.waitForSelector('[data-testid=link-someone] [data-testid=status-followed]');
    // the association survives a closed browser: home opens the profile by itself, the server's games are there
    await page.goto('http://localhost:5173/#/');
    await page.waitForURL(new RegExp(`#/${user}`), { timeout: 15000 });
    await page.goto(`http://localhost:5173/#/${user}/games`);
    await page.waitForSelector('text=rival1', { timeout: 20000 });
    await page.screenshot({ path: `${out}/${name}-4-profil-ouvert.png` });
    // another device: a one-time code
    await page.goto('http://localhost:5173/#/@account');
    await page.click('button:has-text("Connecter un autre appareil")');
    const transfer = (await page.locator('[data-testid=transfer-code] code').textContent()).trim();
    const other = await (await browser.newContext({ viewport })).newPage();
    await prepare(other);
    await other.goto('http://localhost:5173/#/@account');
    await other.click('text=Passer').catch(() => {});
    await other.click('button:has-text("J’ai déjà un compte")');
    await other.fill('input[aria-label="Code de connexion"]', transfer);
    await other.click('button:has-text("Se connecter")');
    await other.waitForSelector(`[data-testid=link-${user}] [data-testid=status-verified]`);
    // the code works once
    const third = await (await browser.newContext({ viewport })).newPage();
    await prepare(third);
    await third.goto('http://localhost:5173/#/@account');
    await third.click('text=Passer').catch(() => {});
    await third.click('button:has-text("J’ai déjà un compte")');
    await third.fill('input[aria-label="Code de connexion"]', transfer);
    await third.click('button:has-text("Se connecter")');
    await third.waitForSelector('text=déjà servi');
    // unlink from the second device
    await other.click(`[data-testid=link-someone] button:has-text("Dissocier")`);
    await other.click(`[data-testid=link-someone] button:has-text("Confirmer la dissociation")`);
    await other.waitForSelector('[data-testid=link-someone]', { state: 'detached' });
    const w = await page.evaluate(() => document.documentElement.scrollWidth);
    if (w > viewport.width) errors.push(`${name}: horizontal overflow ${w}`);
    await ctx.close();
  }
  // without a server, the page says so instead of pretending
  const off = await (await browser.newContext()).newPage();
  await prepare(off, { accountApi: '' });
  await off.goto('http://localhost:5173/#/@account');
  await off.click('text=Passer').catch(() => {});
  await off.waitForSelector('text=pas encore activés');
  await off.screenshot({ path: `${out}/desktop-0-desactive.png` });
  console.log('account', errors.length ? errors : 'OK');
  await browser.close();
  process.exit(errors.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
