// settings: theme, motion, sound and music keys and buttons, saved across reloads; reduced motion
// by default; Esc and the menu; How to play from the pause menu; Tab stays in dialogs;
// Engineer mode types values; keyboard-only play.
const { browser, page, ready, wait, check, clickCard, cardText, done } = require('./lib.cjs');
(async () => {
  const b = await browser();
  const p = await page(b, { theme: 'dark', motion: 'on', sfx: true, music: true });
  const st = () => p.evaluate(() => ({ theme: document.documentElement.dataset.theme, motion: document.documentElement.dataset.motion, sfx: document.getElementById('bSound').getAttribute('aria-pressed'), music: document.getElementById('bMusic').getAttribute('aria-pressed') }));
  await p.keyboard.press('l'); await p.keyboard.press('m'); await p.keyboard.press('o'); await p.keyboard.down('Shift'); await p.keyboard.press('O'); await p.keyboard.up('Shift'); await wait(100);
  let s = await st();
  check(s.theme === 'light' && s.motion === 'paused' && s.sfx === 'false' && s.music === 'false', `L, M, O and Shift+O switch theme, motion, sound and music (${JSON.stringify(s)})`);
  await p.reload(); await ready(p); s = await st();
  check(s.theme === 'light' && s.motion === 'paused' && s.sfx === 'false' && s.music === 'false', 'the settings are remembered after a reload');
  for (const id of ['bTheme', 'bMotion', 'bSound', 'bMusic']) await p.evaluate((i) => document.getElementById(i).click(), id);
  s = await st();
  check(s.theme === 'dark' && s.motion === 'on' && s.sfx === 'true' && s.music === 'true', 'the HUD buttons switch them back');
  check(await p.evaluate(() => [...document.querySelectorAll('#hud button')].every((x) => x.getAttribute('aria-label') && x.getBoundingClientRect().width >= 44 && x.getBoundingClientRect().height >= 44)), 'HUD buttons are labelled and at least 44 px');
  // reduced motion: paused by default
  const r = await page(b, null, { media: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  check(await r.evaluate(() => document.documentElement.dataset.motion === 'paused'), 'with reduced motion set in the system, motion starts paused');
  // Esc menu, How to play from pause, restart, quit
  await p.evaluate(() => GK.startLevel('3-1')); await wait(200);
  await p.keyboard.press('Escape'); await wait(100);
  check(/Paused/.test(await cardText(p)), 'Esc pauses with a menu');
  await clickCard(p, /How to play/); await wait(50);
  check(/Run traffic/.test(await cardText(p)) && /Fix it and run again/.test(await cardText(p)), 'How to play is reachable from the pause menu');
  await clickCard(p, /Got it/); await wait(50);
  check(/Paused/.test(await cardText(p)), 'and goes back to the pause menu');
  await p.keyboard.press('Escape'); await wait(50);
  check(await p.evaluate(() => document.getElementById('screen').hidden), 'Esc again resumes');
  // Tab stays inside the open dialog
  await p.keyboard.press('Escape'); await wait(50);
  for (let i = 0; i < 12; i++) await p.keyboard.press('Tab');
  check(await p.evaluate(() => document.getElementById('card').contains(document.activeElement)), 'Tab stays inside an open dialog');
  await p.keyboard.press('Escape');
  // keyboard-only: pick a device and set a value with the keyboard
  await p.evaluate(() => GK.startLevel('3-1')); await wait(100);
  await p.evaluate(() => [...document.querySelectorAll('#inspect .dev')].find((b) => b.textContent === 'Clinic PC').focus()); await p.keyboard.press('Enter'); await wait(50);
  check(await p.evaluate(() => !!document.querySelector('#inspect select')), 'Enter on a device in the list opens its settings');
  // Apprentice gives lists; the right answer is not always first
  const firsts = await p.evaluate(() => { GK.startLevel('3-1'); [...document.querySelectorAll('#inspect .dev')].find((b) => b.textContent === 'Clinic PC').click(); return [...document.querySelectorAll('#inspect select')].map((s) => [...s.options].slice(1).map((o) => o.value)); });
  check(firsts.length >= 2 && firsts[0].length >= 4, `Apprentice mode lists values to choose from (${firsts.map((x) => x.length).join(',')} options)`);
  // Engineer: text boxes instead of lists
  const e = await page(b, { mode: 'engineer' });
  const eng = await e.evaluate(() => { GK.startLevel('3-1'); [...document.querySelectorAll('#inspect .dev')].find((b) => b.textContent === 'Clinic PC').click(); return { inputs: document.querySelectorAll('#inspect input[type=text]').length, selects: document.querySelectorAll('#inspect select').length }; });
  check(eng.inputs >= 2 && eng.selects === 0, `Engineer mode asks you to type every value (${JSON.stringify(eng)})`);
  await e.type('#inspect input[type=text]', '10.3.0.20'); await e.keyboard.press('Enter'); await wait(50);
  check(await e.evaluate(() => GK.S.net.nodes.clinic.nic.ip === '10.3.0.20'), 'a typed value is applied');
  check(/nmcli connection modify eth0 ipv4.method manual ipv4.addresses 10.3.0.20\/24/.test(await e.evaluate(() => document.getElementById('inspect').textContent)), 'the inspector shows the same change as an nmcli command');
  // the sound card
  await p.evaluate(() => GK.title()); await clickCard(p, /^Sound$/); await wait(50);
  check(await p.evaluate(() => document.querySelectorAll('#card input[type=range]').length === 2), 'the sound card has music and effects volume');
  // gamepad: Start opens the menu
  const g = await page(b, {});
  await g.evaluate(() => { GK.startLevel('1-1'); const btns = Array.from({ length: 17 }, () => ({ pressed: false })); btns[9] = { pressed: true }; navigator.getGamepads = () => [{ buttons: btns, axes: [0, 0] }]; });
  // the game reads the pad once per animation frame; with the software renderer a frame can take longer than a fixed sleep, so wait for the menu
  await g.waitForFunction(() => !document.getElementById('screen').hidden && /Paused/.test(document.getElementById('card').textContent), { timeout: 5000 }).catch(() => {});
  check(/Paused/.test(await cardText(g)), 'a gamepad’s Start button opens the menu');
  // restarting while a run's packets are still flying: the run stops quietly and the level can run again
  const m = await page(b, { motion: 'on' });
  for (const id of ['7-3', '8-1']) {
    await m.evaluate((i) => { GK.startLevel(i); if (i === '7-3') GK.setOs({ route: 'web', select: 'db', from: 'web', port: '5432' }); else { const L = GK.levelById(i); GK.setFw({ services: L.solution.services.slice(), rich: L.solution.rich.map((x) => ({ ...x })) }); } GK.run(); }, id);
    await wait(400);
    await m.evaluate((i) => GK.startLevel(i), id); await wait(300);
    check(await m.evaluate(() => !GK.busy() && document.getElementById('screen').hidden), `${id}: restarting mid-run leaves the level ready to run (no stray result card)`);
    await m.waitForFunction(() => GK.S.runs === 0, { timeout: 3000 }).catch(() => {});
    const ran = await m.evaluate(async (i) => { if (i === '7-3') GK.setOs({ route: 'web', select: 'db', from: 'web', port: '5432' }); else { const L = GK.levelById(i); GK.setFw({ services: L.solution.services.slice(), rich: L.solution.rich.map((x) => ({ ...x })) }); } await GK.run(); return { runs: GK.S.runs, busy: GK.busy(), card: GK.card() }; }, id);
    check(ran.runs === 1 && !ran.busy, `${id}: the next run after a restart goes through (${JSON.stringify(ran)})`);
  }
  // the finale's retry starts the finale again, with the points it began with
  const fin = await m.evaluate(async () => { GK.newRun('story'); GK.S.score = 5000; GK.startLevel('8-3'); const ids = GK.LEVELS.map((l) => l.id); GK.S.list = ids; GK.S.levelIdx = ids.indexOf('8-3'); GK.S.score = 9000; GK.end('lost'); await new Promise((r) => setTimeout(r, 50));
    const b2 = [...document.querySelectorAll('#card button')].find((x) => /Try the finale again/.test(x.textContent)); if (!b2) return null; b2.click(); await new Promise((r) => setTimeout(r, 50)); return { id: GK.S.level.id, score: GK.S.score }; });
  check(fin && fin.id === '8-3' && fin.score === 5000, `Try the finale again restarts 8-3 with the points it started with (${JSON.stringify(fin)})`);
  // broken saved data: the title still works, without Continue
  const bad = await page(b, { progress: { levelId: 'no-such-level', score: 'x' }, board: 'x', boothBoard: [null, { name: 'A', score: 1, date: '2026-01-01' }], cleared: 'all', vol: { music: 'loud' }, staffPin: 7, missedQueue: [1, 2] });
  const bt = await cardText(bad);
  check(/Start the night shift/.test(bt) && !/Continue/.test(bt), 'malformed saved data is dropped: the title shows, with no Continue');
  await clickCard(bad, /^Leaderboard$/); await wait(50);
  check(/Back/.test(await cardText(bad)), 'the leaderboard opens with a malformed saved board');
  check(![p, r, e, g, m, bad].some((x) => x.errs.length), `no page errors ${[p, r, e, g, m, bad].flatMap((x) => x.errs).join(' | ')}`);
  await b.close(); done();
})().catch((e) => { console.error(e); process.exit(1); });
