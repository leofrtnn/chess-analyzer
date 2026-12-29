// Browser walkthrough with mocked Chess.com and a fake engine.
// Usage: node scripts/build.mjs, bundle fake-engine.ts into dist/engine/, serve dist on :5173, then run.
const { chromium } = require('playwright');
const now = Math.floor(Date.now() / 1000);
const pgns = [
  '1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0',
  '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0',
  '1. f3 e5 2. g4 Qh4# 0-1',
  '1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 Be7 5. e3 O-O 6. Nf3 h6 7. Bh4 b6 8. cxd5 Nxd5 9. Bxe7 Qxe7 10. Nxd5 exd5 1/2-1/2',
];
const withClocks = (p) => { let t = [180, 180], i = 0; return p.replace(/(\d+\. )?([A-Za-z][\w=+#-]*)/g, (m, n, san) => { const s = i++ % 2; t[s] -= (i % 5) * 4 + 1; return `${n || ''}${san} {[%clk 0:0${Math.floor(Math.max(t[s], 1) / 60)}:${String(Math.max(t[s], 1) % 60).padStart(2, '0')}]}`; }); };
const games = [...pgns, ...pgns, ...pgns].map((p, i) => {
  const meWhite = i % 2 === 0;
  const res = p.endsWith('1/2-1/2') ? ['agreed', 'agreed'] : p.endsWith('1-0') ? ['win', 'checkmated'] : ['checkmated', 'win'];
  // headers as Chess.com writes them: they make each game distinct (the site counts one game per fingerprint)
  const day = new Date((now - (i + 1) * 86400) * 1000).toISOString().slice(0, 10).replace(/-/g, '.');
  const head = `[White "${meWhite ? 'tester' : 'rival' + i}"]\n[Black "${meWhite ? 'rival' + i : 'tester'}"]\n[UTCDate "${day}"]\n[Result "${p.split(' ').at(-1)}"]\n\n`;
  return { url: 'https://www.chess.com/game/live/' + i, pgn: head + withClocks(p), time_control: '180', time_class: 'blitz', end_time: now - (i + 1) * 86400, rated: true, rules: 'chess',
    eco: 'https://www.chess.com/openings/' + ['Philidor-Defense', 'Bishops-Opening', 'Barnes-Opening', 'Queens-Gambit-Declined'][i % 4],
    white: { username: meWhite ? 'tester' : 'rival' + i, rating: 1200 + i * 7, result: res[0] }, black: { username: meWhite ? 'rival' + i : 'tester', rating: 1190, result: res[1] } };
});
(async () => {
  const browser = await chromium.launch();
  const out = process.env.SHOTS || '/tmp/shots';
  require('fs').mkdirSync(out, { recursive: true });
  for (const [name, viewport] of [['desktop', { width: 1280, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
    const page = await browser.newPage({ viewport });
    const errors = [];
    page.on('response', (r) => { if (r.status() >= 400) console.log('HTTP', r.status(), r.url()); });
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.route(/flagcdn\.com|www\.chess\.com\/bundles/, (route) => route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>' }));
    await page.route('https://api.chess.com/**', (route) => {
      const u = route.request().url();
      const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
      if (u.includes('/nobody')) return json({ message: 'not found' }, 404);
      if (u.endsWith('/archives')) return json({ archives: ['https://api.chess.com/pub/player/tester/games/2026/11', 'https://api.chess.com/pub/player/tester/games/2026/12'] });
      if (/games\/\d{4}\/\d\d$/.test(u)) return json({ games: u.endsWith('12') ? games : [] });
      if (u.endsWith('/stats')) return json({ chess_blitz: { last: { rating: 1221 }, record: { win: 10, loss: 8, draw: 2 }, best: { rating: 1301 } } });
      return json({ username: 'tester', url: 'https://www.chess.com/member/Tester' });
    });
    const shot = (s) => page.screenshot({ path: `${out}/${name}-${s}.png` });
    const overflow = async (s) => { const w = await page.evaluate(() => document.documentElement.scrollWidth); if (w > viewport.width) errors.push(`horizontal overflow on ${s}: ${w}`); };
    const full = (n) => page.screenshot({ path: `${out}/${name}-${n}.png`, fullPage: true });
    await page.goto('http://localhost:5173/');
    await page.click('text=Suivant'); await shot('onboarding'); await page.click('text=Passer');
    await shot('home'); await overflow('home');
    await page.fill('input[aria-label="Pseudo Chess.com"]', 'nobody');
    await page.click('text=Voir mes parties');
    await page.waitForSelector('text=introuvable');
    await page.goto('http://localhost:5173/#/tester/games');
    await page.waitForSelector('text=rival0'); await shot('games'); await overflow('games');
    await page.click('text=Sélectionner 10 récentes');
    await page.click('text=Analyser la sélection 10');
    await page.waitForSelector('text=10 partie(s) analysée(s)', { timeout: 90000 });
    await page.click('li button:has-text("Revoir") >> nth=0');
    await page.waitForSelector('text=Prêt ?');
    const sq = async (n) => { const b = await page.locator(`#board [data-square="${n}"] rect`).first().boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
    const must = (cond, msg) => { if (!cond) errors.push('CHECK ' + msg); };
    // free exploration: click-click, then drag and drop, then undo / redo
    await page.locator('#board [data-square="e2"] rect').first().click();
    await page.locator('#board [data-square="e4"] rect').first().click();
    await page.waitForSelector('text=Ta variante');
    // the piece slides to its square (animation), except when it was put down by hand
    must(await page.locator('#board g.slide').count() === 1, `${name}: the moved piece slides`);
    const [fx, fy] = await sq('e7'), [tx, ty] = await sq('e5');
    await page.mouse.move(fx, fy); await page.mouse.down(); await page.mouse.move(fx, fy - 30, { steps: 4 }); await page.mouse.move(tx, ty, { steps: 6 }); await page.mouse.up();
    await page.waitForSelector('button:has-text("e5")');
    must(await page.locator('#board g.slide').count() === 0, `${name}: a dropped piece does not slide again`);
    if (name === 'desktop') {
      // a piece let go on a square it cannot reach slides back to its square
      const [rx, ry] = await sq('a1'), [ax, ay] = await sq('a5');
      await page.mouse.move(rx, ry); await page.mouse.down(); await page.mouse.move(rx, ry - 30, { steps: 3 }); await page.mouse.move(ax, ay, { steps: 5 }); await page.mouse.up();
      must(await page.locator('#board g.slide').count() === 1, 'an illegal drop slides back');
      must(!(await page.locator('button:has-text("Ta5")').count()), 'the illegal move is not played');
      // a knight's arrow is an L
      const [gx, gy] = await sq('g1'), [hx, hy] = await sq('f3');
      await page.mouse.move(gx, gy); await page.mouse.down({ button: 'right' }); await page.mouse.move(hx, hy, { steps: 5 }); await page.mouse.up({ button: 'right' });
      must(await page.locator('#board [data-shape="knight"]').count() === 1, 'knight arrow drawn as an L');
      await page.click('button:has-text("Tout effacer")');
    }
    await page.waitForSelector('text=Meilleur coup :');
    await page.click('button:has-text("Annuler")'); await page.click('button:has-text("Refaire")');
    await shot('explore');
    await page.click('text=Revenir à la partie');
    // stepping through the game: the pieces slide forward and back
    await page.click('button[aria-label="Coup suivant"]');
    must(await page.locator('#board g.slide').count() >= 1, `${name}: next move animated`);
    await page.click('button[aria-label="Coup précédent"]');
    must(await page.locator('#board g.slide').count() >= 1, `${name}: previous move animated too`);
    for (let i = 0; i < 9; i++) await page.keyboard.press('ArrowRight');
    const selected = () => page.locator('ol li button[aria-current]').first().textContent().catch(() => '');
    // the central curve, the board and the move list stay in step, in both directions
    const curve = page.locator('svg[aria-label^="Courbe d’avantage"]');
    const boardLabel = () => page.locator('#board svg[aria-label^="Échiquier"]').first().getAttribute('aria-label');
    const readout = () => page.locator('[data-testid=curve-move]').textContent();
    const caretAt = () => page.locator('.chart-caret').first().evaluate((e) => e.style.transform);
    const sanOf = (t) => (t || '').split(' · ')[0].replace(/^\d+[.…]\s*/, '');
    must(sanOf(await readout()) && (await selected()).startsWith(sanOf(await readout())), 'readout follows the keyboard: ' + (await readout()) + ' / ' + (await selected()));
    await curve.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    let cb = await curve.boundingBox();
    const before = await boardLabel(), caret0 = await caretAt();
    await page.mouse.click(cb.x + cb.width * 0.75, cb.y + cb.height / 2);
    must(before !== (await boardLabel()), 'curve click moves the board');
    must(caret0 !== (await caretAt()), 'curve click moves the caret');
    must((await selected()).startsWith(sanOf(await readout())), 'curve click selects the move in the list: ' + (await readout()) + ' / ' + (await selected()));
    // the explanation follows too
    // navigation from the move list
    if (name === 'mobile') await page.click('[role=tab]:has-text("Coups")');
    const rows = page.locator('ol li button');
    await rows.nth(2).click();
    const listPick = sanOf(await readout());
    must((await rows.nth(2).textContent()).startsWith(listPick), 'list click moves the curve readout: ' + listPick);
    const caret1 = await caretAt();
    await page.keyboard.press('ArrowRight');
    must(caret1 !== (await caretAt()), 'keyboard moves the caret');
    must((await rows.nth(3).textContent()).startsWith(sanOf(await readout())), 'keyboard moves the readout');
    // hovering reads a value without moving the board (mouse only), and leaving brings back the game's move
    if (name === 'desktop') {
      const b0 = await boardLabel(), r0 = await readout();
      cb = await curve.boundingBox();
      await page.mouse.move(cb.x + cb.width * 0.9, cb.y + cb.height / 2);
      must(r0 !== (await readout()) && b0 === (await boardLabel()), 'hover reads without moving the board');
      await page.mouse.move(cb.x + cb.width / 2, cb.y - 80);
      must(r0 === (await readout()), 'leaving the curve shows the game move again');
    }
    // a variation explored on the board does not move the game's position on the curve
    if (name === 'mobile') await page.click('[role=tab]:has-text("Analyse")');
    await page.click('button[aria-label="Début"]');
    const r1 = await readout(), c1 = await caretAt();
    await page.locator('#board [data-square="e2"] rect').first().click();
    await page.locator('#board [data-square="e4"] rect').first().click();
    await page.waitForSelector('text=Ta variante');
    if (await page.locator('text=Variante en cours').count()) {
      must(r1 === (await readout()) && c1 === (await caretAt()), 'a variation leaves the curve on the game move');
      await page.click('text=Revenir à la partie');
      must(r1 === (await readout()), 'back to the game, same move');
    } else errors.push('CHECK no variation could be played to test the curve');
    // zoom: button and drag selection, then reset
    await curve.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    cb = await curve.boundingBox();
    await page.click('button[aria-label="Zoom avant"]'); await page.waitForSelector('text=Reset zoom');
    await page.click('text=Reset zoom');
    await page.mouse.move(cb.x + cb.width * 0.2, cb.y + 60); await page.mouse.down(); await page.mouse.move(cb.x + cb.width * 0.6, cb.y + 60, { steps: 5 }); await page.mouse.up();
    await page.waitForSelector('text=Reset zoom'); await full('curve-zoom'); await page.click('text=Reset zoom');
    // the profile is there, under the report
    if (name === 'mobile') await page.click('[role=tab]:has-text("Résumé")');
    await page.waitForSelector('[aria-label="Profil de la partie"]');
    await page.locator('[aria-label="Profil de la partie"] button').first().click();
    if (name === 'mobile') await page.click('[role=tab]:has-text("Analyse")');
    await page.click('button[aria-label="Erreur suivant"]').catch(() => {});
    await page.click('button:has-text("Pourquoi ?")');
    await page.selectOption('select[aria-label="Niveau d’explication"]', 'expert');
    await full('review'); await overflow('review');
    if (name === 'mobile') { await page.click('[role=tab]:has-text("Résumé")'); await full('review-summary'); await overflow('summary'); await page.click('[role=tab]:has-text("Coups")'); }
    await page.click('button:has-text("Revoir mes erreurs")');
    // the former dashboard address leads to the player profile; detailed statistics stay one click away
    await page.goto('http://localhost:5173/#/tester/dashboard');
    await page.waitForFunction(() => location.hash === '#/tester/profile');
    await page.waitForSelector('h2:has-text("Mon style")'); await full('profile'); await overflow('profile');
    await page.goto('http://localhost:5173/#/tester/stats');
    await page.waitForSelector('text=Neuille connaît ton jeu'); await full('dashboard'); await overflow('dashboard');
    await page.goto('http://localhost:5173/#/tester/progress');
    // the dashboard: answer first, shared filters, every figure leads to games
    const board = page.locator('[aria-label="Tableau de bord de progression"]');
    await board.waitFor();
    await page.waitForSelector('text=Qualité de jeu');
    await full('progress-board'); await overflow('progress-board');
    const counts = () => page.locator('[aria-label="Tableau de bord de progression"] header dl').textContent();
    const allCounts = await counts();
    await page.click('[role=radiogroup][aria-label="Période"] [role=radio]:has-text("7 j")');
    must(allCounts !== (await counts()), 'period filter updates the dashboard');
    await page.click('[role=radiogroup][aria-label="Période"] [role=radio]:has-text("Tout")');
    await page.click('[role=radiogroup][aria-label="Couleur"] [role=radio]:has-text("Noirs")');
    must(allCounts !== (await counts()), 'colour filter updates the dashboard');
    await page.click('[role=radiogroup][aria-label="Couleur"] [role=radio]:has-text("Les deux")');
    await page.click('[role=radiogroup][aria-label="Cadence"] [role=radio]:has-text("Rapide")');
    await page.waitForSelector('text=Aucune partie classée dans cette sélection');
    await page.click('[role=radiogroup][aria-label="Cadence"] [role=radio]:has-text("Toutes")');
    must(allCounts === (await counts()), 'filters back to the start');
    // the rating curve: hover reads a game, a click opens it
    const elo = page.locator('svg[aria-label^="Classement Blitz"]');
    await elo.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    const eb = await elo.boundingBox();
    await page.mouse.move(eb.x + eb.width * 0.6, eb.y + eb.height / 2);
    const tipText = await page.locator('text=/Touchez ou cliquez pour ouvrir le bilan|Pas encore analysée/').first().textContent();
    await page.mouse.click(eb.x + eb.width * 0.6, eb.y + eb.height / 2);
    // an analysed game opens its review, another one is shown in the games list: never an empty page
    if (/bilan/.test(tipText)) { await page.waitForURL(/\/review\//); await page.waitForSelector('svg[aria-label^="Courbe d’avantage"]'); }
    else await page.waitForSelector('text=/Partie du /');
    await page.goBack(); await board.waitFor();
    // a point of a small chart opens the games of that period
    const mini = page.locator('svg[aria-label="Précision moyenne"]');
    await mini.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    const mb = await mini.boundingBox();
    await page.mouse.click(mb.x + mb.width - 10, mb.y + mb.height / 2);
    await page.waitForSelector('text=/Précision moyenne · /');
    must(/\/games/.test(page.url()), 'small chart opens the games list');
    await page.goBack(); await board.waitFor();
    // a day of the calendar
    const dayCell = page.locator('[aria-label="Parties par jour"] button:not([disabled])').last();
    await dayCell.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await dayCell.click();
    await page.waitForSelector('text=/Parties du /');
    await page.goBack(); await board.waitFor();
    must(await page.locator('text=Moi face aux autres joueurs').count() === 1, 'comparison section');
    must(await page.locator('b:text-is("Moyenne mondiale")').count() === 1 && await page.locator('text=/non disponible, aucune source publique/').count() === 1, 'no invented world average');
    // no reference file is published on this branch: the comparison must say "données insuffisantes"
    await page.waitForSelector('[data-testid=reference-status]:has-text("données insuffisantes")');
    // the comparison shows figures or says why not
    must(await page.locator('text=Analysez au moins 5 parties pour comparer').count() === 1 || await page.locator('[aria-label="Moi face à mes adversaires"]').count() === 1, 'comparison or honest message');
    // 10 distinct analysed games: above the minimum of 5, the section gives findings or says that nothing is clear
    must(await page.locator('text=/Il faut au moins 5 parties analysées dans la sélection/').count() === 0, 'enough games for findings');
    must(await page.locator('text=/Ce qui marche|Aucun écart assez net/').count() >= 1, 'findings or an honest message');
    await page.click('[role=tab]:has-text("Courbes")');
    const keys = await page.locator('select[aria-label="Graphique"] option').evaluateAll((o) => o.map((x) => x.value));
    must(keys.length >= 18, 'at least 18 charts, got ' + keys.length);
    for (const k of keys) { await page.selectOption('select[aria-label="Graphique"]', k); }
    await page.selectOption('select[aria-label="Graphique"]', 'accuracy'); await full('charts'); await overflow('charts');
    for (const t of ['Style de jeu', 'Erreurs', 'Performances']) { await page.click(`[role=tab]:has-text("${t}")`); await overflow(t); }
    await page.goto('http://localhost:5173/#/tester/openings'); await page.waitForSelector('text=Ma bibliothèque'); await overflow('openings');
    // training: a wrong move, then hints, then the solution
    await page.goto('http://localhost:5173/#/tester/training');
    await page.waitForSelector('text=Mes résultats');
    if (await page.locator('text=Trouve le meilleur coup').count()) {
      await page.click('button:has-text("Indice")'); await page.click('button:has-text("Autre indice")');
      await page.click('text=Voir la solution'); await page.waitForSelector('text=Le meilleur coup était');
      await full('training'); await overflow('training');
      await page.click('text=Exercice suivant');
      must(await page.evaluate(() => JSON.parse(localStorage.getItem('training|tester') || '[]').length) >= 1, 'attempt recorded');
    } else errors.push('CHECK no training exercise');
    await page.goto('http://localhost:5173/#/tester/compare');
    // as many players as wanted: 1 vs 2 vs 3 vs 4, kept for the next visit, removable
    await page.fill('input[aria-label="Pseudos à comparer"]', 'rival1, rival2 rival3');
    await page.click('form button:has-text("Ajouter")');
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="Comparaison des joueurs"] thead th').length === 5, null, { timeout: 30000 }).catch(() => errors.push('CHECK four players compared'));
    must(await page.locator('[data-player]').count() === 4, 'four players listed');
    await full('compare'); await overflow('compare');
    await page.click('button[aria-label="Retirer rival2"]');
    must(await page.locator('[aria-label="Comparaison des joueurs"] thead th').count() === 4, 'a player can be removed');
    await page.reload();
    await page.waitForFunction(() => document.querySelectorAll('[data-player]').length === 3, null, { timeout: 30000 }).catch(() => errors.push('CHECK compared players kept after reload'));
    await page.click('[role=tab]:has-text("Mes périodes")'); await page.waitForSelector('text=Résultat');
    await page.goto('http://localhost:5173/#/tester/review'); await page.waitForSelector('svg[aria-label^="Courbe d’avantage"]', { state: 'attached', timeout: 120000 });
    await page.reload();
    await page.goto('http://localhost:5173/#/tester/games');
    await page.waitForSelector('li button:has-text("Revoir")');
    // import: two games, one duplicate, one broken
    const tag = (w, b, mv, r) => `[White "${w}"]\n[Black "${b}"]\n[Date "2026.11.0${name === 'mobile' ? 2 : 1}"]\n[Result "${r}"]\n\n${mv} ${r}\n`;
    const one = tag('Zed', 'Yan', '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6', '1-0'), two = tag('Zed', 'Wes', '1. d4 d5 2. c4 e6', '*'), bad = tag('Q', 'R', '1. e4 Ke3', '1-0');
    await page.goto('http://localhost:5173/#/@import');
    await page.fill('textarea[aria-label="PGN"]', [one, two, one, bad].join('\n'));
    await page.fill('input[placeholder^="Pseudo Chess.com ou nom"]', '');
    await page.click('text=Vérifier le PGN');
    await page.waitForSelector('text=2 partie(s) lisible(s) sur 4');
    await page.click('text=Ajouter les 2 parties');
    await page.waitForSelector('text=ajoutée(s)');
    await full('import'); await overflow('import');
    await page.click('text=Ajouter les 2 parties');
    await page.waitForSelector('text=0 partie(s) ajoutée(s), 2 déjà présente(s)');
    // drop a file, then analyze one game straight away
    await page.setInputFiles('input[type=file]', { name: 'g.pgn', mimeType: 'text/plain', buffer: Buffer.from(one) });
    await page.waitForSelector('text=1 partie(s) lisible(s) sur 1');
    await page.selectOption('select[aria-label="Analyser"]', 'standard');
    await page.waitForSelector('text=Analyse complète', { timeout: 30000 });
    // promotion picker
    await page.fill('textarea', '').catch(() => {});
    await page.goto('http://localhost:5173/#/@import');
    await page.fill('textarea[aria-label="PGN"]', '[White "P"]\n[Black "K"]\n[SetUp "1"]\n[FEN "8/P6k/8/8/8/8/8/K7 w - - 0 1"]\n[Result "*"]\n\n1. Kb2 Kg7 *');
    await page.click('text=Vérifier le PGN');
    must(!(await page.locator('select[aria-label="Analyser"] option[value=fast]').count()), 'no fast mode offered');
    await page.selectOption('select[aria-label="Analyser"]', 'standard');
    await page.waitForSelector('text=/Analyse complète|Analyse terminée/', { timeout: 30000 });
    await page.click('button[aria-label="Fin"]');
    await page.locator('#board [data-square="a7"] rect').first().click();
    await page.locator('#board [data-square="a8"] rect').first().click();
    await page.click('button[aria-label="Cavalier"]');
    await page.waitForSelector('button:has-text("a8=C")');
    // the global page (never activated) is gone: its address leads home
    await page.goto('http://localhost:5173/#/@global'); await page.waitForFunction(() => location.hash === '#/'); await shot('home-after-global');
    console.log(name, errors.length ? errors : 'OK');
    await page.close();
  }
  {
    // a computer with a graphics card whose system asks for less motion still sees the pieces move (only the site's
    // own setting turns them off), and the moves make their sound unless sounds are off
    const errors = [];
    for (const prefs of [{}, { animations: false }, { sound: false }]) {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
      await ctx.addInitScript((p) => {
        localStorage.setItem('lite', 'off'); localStorage.setItem('prefs', JSON.stringify(p));
        window.__sounds = [];
        const start = AudioBufferSourceNode.prototype.start;
        AudioBufferSourceNode.prototype.start = function (...args) { if (this.buffer && this.buffer.length > 1) window.__sounds.push(Math.round((1000 * this.buffer.length) / this.buffer.sampleRate)); return start.apply(this, args); };
      }, prefs);
      const page = await ctx.newPage();
      await page.goto('http://localhost:5173/#/@import');
      await page.click('text=Passer').catch(() => {});
      if (await page.evaluate(() => document.documentElement.classList.contains('lite'))) errors.push('CHECK lite display should be off here');
      await page.fill('textarea[aria-label="PGN"]', '[White "A"]\n[Black "B"]\n[Result "*"]\n\n1. e4 d5 2. exd5 *');
      await page.click('text=Vérifier le PGN');
      await page.selectOption('select[aria-label="Analyser"]', 'standard');
      await page.waitForSelector('text=/Analyse complète|Analyse terminée/', { timeout: 30000 });
      await page.click('button[aria-label="Début"]'); await page.waitForTimeout(400);
      await page.evaluate(() => { window.__sounds = []; });
      await page.click('button[aria-label="Coup suivant"]');
      const running = await page.evaluate(() => document.getAnimations().map((a) => a.animationName));
      const animated = prefs.animations !== false;
      if (animated !== running.includes('slide')) errors.push(`CHECK reduced motion ${JSON.stringify(prefs)}: animations ${JSON.stringify(running)}`);
      await page.waitForTimeout(300);
      await page.click('button[aria-label="Fin"]'); await page.waitForTimeout(300);
      await page.click('button[aria-label="Coup précédent"]'); await page.waitForTimeout(300);
      await page.click('button[aria-label="Coup suivant"]'); await page.waitForTimeout(300);
      const sounds = await page.evaluate(() => window.__sounds);
      // e4 (a move: 140 ms), the jump to the end (silent), back (a move), exd5 again (a capture: 180 ms)
      if (prefs.sound === false ? sounds.length : JSON.stringify(sounds) !== JSON.stringify([140, 140, 180])) errors.push(`CHECK sounds ${JSON.stringify(prefs)}: ${JSON.stringify(sounds)}`);
      await ctx.close();
    }
    console.log('reduced motion and sounds', errors.length ? errors : 'OK');
    if (errors.length) process.exitCode = 1;
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
