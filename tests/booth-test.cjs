// booth: the attract screen and attract mode (the game playing itself), a booth run (four hours), the idle reset, name entry with the
// on-screen keyboard, today's board, the staff menu and its PIN.
const { browser, page, wait, check, clickCard, cardText, SOLVE, LEGIBLE, done, url } = require('./lib.cjs');
(async () => {
  const b = await browser();
  const p = await page(b, {}, { q: '?booth' });
  check(await p.evaluate(() => document.documentElement.dataset.booth === 'on'), '?booth turns booth mode on');
  check(/Tap to start/.test(await cardText(p)), 'the attract screen says how to start');
  await p.mouse.click(30, 300); await wait(200);
  check(/In The Harbor you’ll learn to/.test(await cardText(p)), 'a tap anywhere starts a booth game, which still says what you will learn');
  check(await p.evaluate(() => GK.S.kind === 'booth' && GK.S.list.join() === '1-1,3-1,5-1,8-1'), 'the booth run is four short levels: cables, addresses, ports, the Gate');
  await clickCard(p, /^Go$/); await wait(100);
  // idle: a countdown after 45 s, back to the start after 55 s
  await p.evaluate(() => GK.idle(46));
  await p.waitForFunction(() => !document.getElementById('idle').hidden, { timeout: 5000 }).catch(() => {});
  check(await p.evaluate(() => !document.getElementById('idle').hidden), 'after 45 s idle a countdown appears');
  await p.evaluate(() => GK.idle(56));
  // the idle reset runs on the next animation frame, which a slow software-rendered frame can delay: wait for it
  await p.waitForFunction(() => GK.S === null && /Tap to start|Tonight’s best/.test(document.getElementById('card').textContent), { timeout: 5000 }).catch(() => {});
  check(/Tap to start|Tonight’s best/.test(await cardText(p)) && await p.evaluate(() => GK.S === null), 'after 55 s idle the game goes back to the attract screen');
  // play the booth run through: the lesson survives booth mode
  await p.mouse.click(30, 300); await wait(100); await clickCard(p, /^Go$/);
  for (const id of ['1-1', '3-1', '5-1', '8-1']) {
    await p.evaluate(() => GK.idle(0));
    const res = await p.evaluate(async (id) => {
      const sl = (ms) => new Promise((r) => setTimeout(r, ms));
      const L = GK.levelById(id), i = GK.S.list.indexOf(id);
      if (GK.S.level.id !== id) return 'wrong level ' + GK.S.level.id;
      if (L.kind === 'gate') GK.setFw({ services: L.solution.services.slice(), rich: [] }); else for (const a of L.solution) GK.act(a);
      await GK.run(); await sl(50);
      const end = GK.card();
      document.querySelector('#card .cta').click(); await sl(50);
      const rv = GK.card(); const q = GK.REVIEW[L.review[0]];
      [...document.querySelectorAll('#card .answer')].find((b) => b.textContent.endsWith(q.options[q.answer])).click(); await sl(30);
      document.querySelector('#card .cta').click(); await sl(100);
      return `${end}/${rv}`;
    }, id);
    check(res === 'levelEnd/review', `booth ${id}: finished, then a case review (${res})`);
    if (id !== '8-1') { for (let t = 0; t < 5 && await p.evaluate(() => GK.card() === 'hour' || GK.card() === 'hourDone'); t++) { await p.evaluate(() => document.querySelector('#card .cta').click()); await wait(100); } }
  }
  const end = await cardText(p);
  check(/You can now/.test(end) && /Next step/.test(end), 'the booth end screen teaches: what you can now do, and the next step');
  check(await p.evaluate(() => document.querySelectorAll('#card .qr svg').length === 3 && !document.querySelector('#card a[href]')), 'booth end screen shows QR codes for the docs, and no links that leave the game');
  await clickCard(p, /Add my score/); await wait(100);
  check(await p.evaluate(() => document.querySelectorAll('#card .osk button').length >= 40), 'name entry has an on-screen keyboard');
  await p.evaluate(() => { for (const k of ['A', 'D', 'A']) [...document.querySelectorAll('#card .osk button')].find((b) => b.textContent === k).click(); [...document.querySelectorAll('#card .osk button')].find((b) => b.textContent === 'Done').click(); }); await wait(100);
  const board = await cardText(p);
  check(/Tonight’s best engineers/.test(board) && /ADA/.test(board), 'the score goes on today’s board');
  check(await p.evaluate(() => JSON.parse(localStorage.getItem('gatekeeper-lumen-bay')).boothBoard.length === 1), 'booth scores are kept on this device');
  // staff menu: Ctrl+Alt+S, set a PIN, lock out after three wrong tries
  await p.keyboard.down('Control'); await p.keyboard.down('Alt'); await p.keyboard.press('s'); await p.keyboard.up('Alt'); await p.keyboard.up('Control'); await wait(100);
  check(/Booth settings/.test(await cardText(p)), 'Ctrl+Alt+S opens the staff menu');
  await clickCard(p, /Set a PIN/); for (const d of '4321') await p.keyboard.press(d); await wait(50); for (const d of '4321') await p.keyboard.press(d); await wait(100);
  check(/Booth settings/.test(await cardText(p)) && await p.evaluate(() => !!JSON.parse(localStorage.getItem('gatekeeper-lumen-bay')).staffPin), 'a staff PIN can be set (stored as a salted hash)');
  check(await p.evaluate(() => !localStorage.getItem('gatekeeper-lumen-bay').includes('4321')), 'the PIN itself is never stored');
  // leaving the staff screens any other way (here: Volume, then Esc) locks them again too
  await clickCard(p, /^Volume$/); await wait(50); await p.keyboard.press('Escape'); await wait(100);
  await p.keyboard.down('Control'); await p.keyboard.down('Alt'); await p.keyboard.press('s'); await p.keyboard.up('Alt'); await p.keyboard.up('Control'); await wait(100);
  check(/Staff PIN/.test(await cardText(p)), 'after Esc from a staff screen, the staff menu asks for the PIN again');
  for (const d of '4321') await p.keyboard.press(d); await wait(100);
  check(/Booth settings/.test(await cardText(p)), 'the right PIN opens it again');
  await clickCard(p, /^Close$/); await wait(100);
  await p.keyboard.down('Control'); await p.keyboard.down('Alt'); await p.keyboard.press('s'); await p.keyboard.up('Alt'); await p.keyboard.up('Control'); await wait(100);
  check(/Staff PIN/.test(await cardText(p)), 'with a PIN set, the staff menu asks for it');
  for (let i = 0; i < 3; i++) { for (const d of '0000') await p.keyboard.press(d); await wait(50); }
  check(/Locked for/.test(await cardText(p)), 'three wrong PINs lock the pad for a minute');
  // hold the top-left corner for 3 s
  const q = await page(b, {}, { q: '?booth' });
  await q.mouse.move(20, 20); await q.mouse.down(); await wait(3300); await q.mouse.up(); await wait(100);
  check(/Booth settings/.test(await cardText(q)), 'holding the top-left corner for 3 s opens the staff menu');
  await clickCard(q, /Booth mode: on/); await wait(50);
  check(await q.evaluate(() => document.documentElement.dataset.booth === 'off'), 'staff can turn booth mode off');
  const r = await page(b, { booth: true }, { q: '?booth=off' });
  check(await r.evaluate(() => document.documentElement.dataset.booth === 'off'), '?booth=off turns it off');
  // ----- attract mode: after 20 s idle on the title, or at once with ?demo=1, the game plays itself -----
  const snap = (x) => x.evaluate(() => JSON.stringify({ local: Object.keys(localStorage).sort().map((k) => [k, localStorage.getItem(k)]), session: Object.keys(sessionStorage).length, cookie: document.cookie }));
  // a watcher, installed before the game loads, notes when the title first shows and when the demo starts
  const d = await b.newPage(); d.errs = [];
  d.on('pageerror', (e) => d.errs.push(String(e))); d.on('console', (m) => { if (m.type() === 'error') d.errs.push(m.text()); });
  await d.setViewport({ width: 1366, height: 800 });
  await d.evaluateOnNewDocument(() => { localStorage.setItem('gatekeeper-lumen-bay', JSON.stringify({ music: false, sfx: false, motion: 'on', theme: 'dark' })); window.__seen = {}; const look = () => { if (window.GK) { const t = performance.now(); if (GK.card() === 'title' && !GK.demo() && window.__seen.title == null) window.__seen.title = t; if (GK.demo() && window.__seen.demo == null) window.__seen.demo = t; } requestAnimationFrame(look); }; requestAnimationFrame(look); });
  await d.goto(url('?demo=1')); await d.waitForFunction(() => window.GK, { timeout: 20000 });
  const before = await snap(d);
  await d.waitForFunction(() => GK.demo() && window.__seen.demo != null, { timeout: 10000 }).catch(() => {});
  check(await d.evaluate(() => GK.demo()), '?demo=1 starts the demo within a few seconds');
  const seen = await d.evaluate(() => window.__seen);
  check(seen.title != null && seen.demo - seen.title >= 1500, `?demo=1 shows the title first, for about 2 s (${seen.title != null ? Math.round(seen.demo - seen.title) : '?'} ms)`);
  const links0 = await d.evaluate(() => (GK.S && GK.S.net ? GK.S.net.links.length : 0));
  await d.waitForFunction(() => GK.S && GK.S.level && GK.S.level.id === '1-1' && GK.S.net.links.length >= 3, { timeout: 20000 }).catch(() => {});
  check(await d.evaluate(() => GK.S && GK.S.level.id === '1-1' && GK.S.net.links.length >= 3), `the demo plays the first level through the game: it runs real cables (${links0} → ${await d.evaluate(() => GK.S && GK.S.net ? GK.S.net.links.length : 0)} links)`);
  const tag = await d.evaluate(() => { const t = document.getElementById('demoTag'); const r = t.getBoundingClientRect(); return { shown: !t.hidden && r.width > 0 && r.top >= 0 && r.bottom <= innerHeight, text: t.textContent }; });
  check(tag.shown && /Demo/i.test(tag.text) && /press any key/i.test(tag.text), `the demo shows its label (${tag.text})`);
  const tagBadD = (await d.evaluate(LEGIBLE)).filter((m) => /^(demo|press any key)/i.test(m));
  check(!tagBadD.length, `the label meets WCAG AA contrast in dark mode ${tagBadD.join(' | ')}`);
  await d.waitForFunction(() => GK.S && GK.S.score > 0, { timeout: 30000 }).catch(() => {});
  check(await d.evaluate(() => GK.S && GK.S.score > 0 && GK.S.results && GK.S.results.results.every((r) => r.ok)), 'the demo plays well: every ticket delivered and the level scored');
  await d.waitForFunction(() => GK.S && GK.S.level && GK.S.level.id === '1-2', { timeout: 20000 }).catch(() => {});
  check(await d.evaluate(() => GK.S && GK.S.level.id === '1-2' && GK.S.queue.length === 0), 'it answers the case review right and moves on to the next level');
  // Space presses a focused button on keyup: hold it long enough for the title's start button to take focus
  await d.keyboard.down('Space');
  await d.waitForFunction(() => !GK.demo() && GK.card() === 'title' && document.activeElement && document.activeElement.classList.contains('cta'), { timeout: 5000 }).catch(() => {});
  check(await d.evaluate(() => !GK.demo() && GK.card() === 'title' && document.activeElement && document.activeElement.classList.contains('cta')), 'a key press ends the demo at once; the title is back with its start button focused');
  await d.keyboard.up('Space'); await wait(600);
  check(await d.evaluate(() => !GK.demo() && GK.card() === 'title' && GK.S === null && document.getElementById('demoTag').hidden), 'releasing that key does not press the start button: no game starts');
  // Enter presses a focused button on keydown: a held Enter's repeats must not press the start button either
  await d.evaluate(() => GK.idle(25));
  await d.waitForFunction(() => GK.demo() && GK.S && GK.S.level, { timeout: 15000 }).catch(() => {});
  await d.keyboard.down('Enter');
  await d.waitForFunction(() => !GK.demo() && GK.card() === 'title' && document.activeElement && document.activeElement.classList.contains('cta'), { timeout: 5000 }).catch(() => {});
  await d.keyboard.down('Enter'); await d.keyboard.down('Enter'); await d.keyboard.up('Enter'); await wait(600);
  check(await d.evaluate(() => !GK.demo() && GK.card() === 'title' && GK.S === null), 'holding Enter to end the demo: its repeats do not press the start button');
  check(await snap(d) === before, 'the demo left localStorage, sessionStorage and cookies byte-identical');
  const cta = await d.evaluate(() => { const c = document.querySelector('#card .cta').getBoundingClientRect(); return { x: c.left + c.width / 2, y: c.top + c.height / 2 }; });
  // a click on the spot where the title's start button will be ends a demo and presses nothing
  await d.evaluate(() => GK.idle(25));
  await d.waitForFunction(() => GK.demo() && GK.S && GK.S.level, { timeout: 15000 }).catch(() => {});
  check(await d.evaluate(() => GK.demo()), 'with ?demo=1, the demo comes back after the normal idle once someone has pressed a key');
  await d.mouse.click(cta.x, cta.y); await wait(600);
  check(await d.evaluate(() => !GK.demo() && GK.card() === 'title' && GK.S === null), 'a click ends the demo and does not press the title’s button under it');
  check(await snap(d) === before, 'still nothing saved after a second demo');
  const nl = await page(b, { motion: 'on' }, { q: '?demo=1&label=0' });
  await nl.waitForFunction(() => GK.demo(), { timeout: 8000 }).catch(() => {});
  check(await nl.evaluate(() => GK.demo() && document.getElementById('demoTag').hidden), '?demo=1&label=0 plays the demo without the label');
  // idle on the title: starts after 20 s with motion on; never by itself with Pause motion or reduced motion
  const on = await page(b, { motion: 'on', theme: 'light' });
  await wait(2500);
  check(await on.evaluate(() => !GK.demo()), 'no demo before 20 s idle');
  await on.evaluate(() => GK.idle(21));
  await on.waitForFunction(() => GK.demo(), { timeout: 5000 }).catch(() => {});
  check(await on.evaluate(() => GK.demo() && !document.getElementById('demoTag').hidden), 'after 20 s idle on the title the demo starts, with its label (light theme)');
  const tagBad = async (x) => (await x.evaluate(LEGIBLE)).filter((m) => /^(demo|press any key)/i.test(m));
  check(!(await tagBad(on)).length, `the label meets WCAG AA contrast in light mode ${(await tagBad(on)).join(' | ')}`);
  await on.evaluate(() => { const btns = Array.from({ length: 17 }, () => ({ pressed: false })); btns[0] = { pressed: true }; navigator.getGamepads = () => [{ buttons: btns, axes: [0, 0] }]; });
  await on.waitForFunction(() => !GK.demo(), { timeout: 5000 }).catch(() => {}); await wait(500);
  check(await on.evaluate(() => !GK.demo() && GK.card() === 'title' && GK.S === null), 'a gamepad button ends the demo, and holding it does not start a game');
  const bd = await page(b, { motion: 'on' }, { q: '?booth' });
  await wait(2500); await bd.evaluate(() => GK.idle(21));
  await bd.waitForFunction(() => GK.demo(), { timeout: 8000 }).catch(() => {});
  check(await bd.evaluate(() => GK.demo() && GK.S && GK.S.kind === 'demo'), 'in booth mode the demo plays from the attract screen');
  await bd.keyboard.press('x'); await wait(600);
  check(await bd.evaluate(() => !GK.demo() && GK.S === null && /Tap to start|Tonight’s best/.test(document.getElementById('card').textContent)), 'a key press goes back to the booth attract screen without starting a booth game');
  const paused = await page(b, {});
  await wait(2500); await paused.evaluate(() => GK.idle(30)); await wait(2500);
  check(await paused.evaluate(() => !GK.demo()), 'with Pause motion on, the demo does not start by itself');
  const rm = await page(b, { motion: null }, { media: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await wait(2500); await rm.evaluate(() => GK.idle(30)); await wait(2500);
  check(await rm.evaluate(() => !GK.demo()), 'with prefers-reduced-motion, the demo does not start by itself');
  const rmd = await page(b, { motion: null }, { q: '?demo=1', media: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await rmd.waitForFunction(() => GK.demo(), { timeout: 8000 }).catch(() => {});
  check(await rmd.evaluate(() => GK.demo()), 'with prefers-reduced-motion, ?demo=1 still plays the demo');
  check(![...[p, q, r, d, nl, on, bd, paused, rm, rmd]].some((x) => x.errs.length), `no page errors ${[p, q, r, d, nl, on, bd, paused, rm, rmd].flatMap((x) => x.errs).join(' | ')}`);
  await b.close(); done();
})().catch((e) => { console.error(e); process.exit(1); });
