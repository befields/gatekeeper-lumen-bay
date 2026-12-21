// Gatekeeper: Lumen Bay. The game's screens, the level loop and the inputs.
import * as scene from './scene.js';
import { HOURS, LEVELS, REVIEW, BOOTH_RUN, levelById, levelsOfHour, SERVICES } from './levels.js';
import { makeNet, apply, choices, findLink, remaining, serviceKeys } from './actions.js';
import { run, linksOf, other, dist, linkCost, DEVICE_COST, LIMITS, cidr } from './sim.js';
import { checkPlaybook, openshiftRun, gateEvaluate, firewallFrom, liveTimeline, HIT, VLAN_NAMES } from './modes.js';
import { gateVerdict } from './sim.js';
import { FACTS, NEXT, NAMES, EDITION } from './facts.js';
import { store, save, today, setDemoActive } from './store.js';
import { sfx, music, setAudio, audioState, vol } from './audio.js';
import { qrSvg, QR } from './qr.js';

// ================= helpers =================
const $ = (id) => document.getElementById(id);
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on')) e[k] = v; else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  // command blocks wrap only between words, never inside one like --add-service=http
  if (tag === 'pre' && /\bcmd\b/.test(props && props.class || '') && props.text != null) e.replaceChildren(...String(props.text).split(/( +|\n)/).map((t) => (t && !/^( +|\n)$/.test(t) ? h('span', { class: 'w', text: t }) : document.createTextNode(t))));
  return e;
}
const btn = (text, onclick, cls = 'sec', extra = {}) => h('button', { type: 'button', class: cls, onclick: (e) => { sfx.click(); onclick(e); }, ...extra }, text);
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const say = (t) => { const l = $('live'); l.textContent = ''; setTimeout(() => { l.textContent = t; }, 30); };
const sleep = (ms) => new Promise((r) => setTimeout(r, motionPaused ? Math.min(ms, 30) : ms));
const hash = (s) => { let x = 2166136261; for (const c of s) { x ^= c.charCodeAt(0); x = Math.imul(x, 16777619) >>> 0; } return x; };
// A seeded shuffle, so choice lists keep their order between visits but the right answer isn't always first.
function shuffled(list, seed) { const a = list.slice(); let s = hash(String(seed)) || 1; for (let i = a.length - 1; i > 0; i--) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; const j = s % (i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const LAYER = { pb: 'Automation', os: 'Platform', 0: 'Isolation', 1: 'Layer 1 · Physical', 2: 'Layer 2 · Data link', 3: 'Layer 3 · Network', 4: 'Layer 4 · Transport', 7: 'Layer 7 · Application' };
const CHECK = {
  pb: 'Read the play line by line: which hosts it targets, which module it uses, the VLANs it lists, and what its state does to VLANs it doesn’t list.',
  os: 'Who must reach whom? A Route lets the outside in to one Service; once a NetworkPolicy selects a pod, only what it allows gets in.',
  0: 'This traffic has to be stopped. Something joins two networks that must stay apart: look at VLANs, open ports or rules.',
  1: 'Start at the cable: is there one, is it the right kind, and is it short enough? Copper Ethernet stops at 100 m.',
  2: 'Look at the switches: which VLAN is each port in, and is there a loop between them?',
  3: 'Look at addresses and masks, gateways and routes. Are the two ends on the same network, or is there a router that knows the way?',
  4: 'The network worked: the server answered. Look at which ports it listens on.',
  7: 'Look at names: the client’s DNS server, the DNS records, and the name in the certificate.',
};
const LAYER_FACT = { pb: 'ansible', os: 'netpol', 1: 'wire', 2: 'vlan', 3: 'route', 4: 'ports', 7: 'dns', 0: 'vlan' };
const KIND = { host: 'Building', server: 'Server', switch: 'Switch', router: 'Router', ap: 'Access point', cloud: 'Uplink' };
const MEDIUM = (m) => (m === 'wifi' ? 'Wi-Fi' : m === 'fiber' ? 'Fiber' : m === 'copper' ? 'Copper' : String(m));
// Documentation MACs (RFC 9542), one per device and never shared within a level: a clash steps to the next free value.
const MAC = (id) => {
  const net = S && S.net; if (!net) return '00:00:5E:00:53:00';
  if (!net.macs) { net.macs = {}; for (const k of Object.keys(net.nodes).sort()) MAC(k); }
  if (!net.macs[id]) { const used = new Set(Object.values(net.macs)); let i = (hash(id) % 200) + 16; while (used.has(i)) i = i >= 255 ? 16 : i + 1; net.macs[id] = i; }
  return `00:00:5E:00:53:${net.macs[id].toString(16).toUpperCase().padStart(2, '0')}`;
};

// ================= saved data =================
// localStorage can hold anything (an old version, a hand edit): keep only values of the right shape.
{
  const obj = (x) => !!x && typeof x === 'object' && !Array.isArray(x), num = (x) => typeof x === 'number' && Number.isFinite(x), str = (x) => typeof x === 'string';
  const keep = (k, ok) => { if (store[k] != null && !ok(store[k])) delete store[k]; };
  for (const k of ['booth', 'won', 'music', 'sfx', 'boothMusic', 'allHours']) keep(k, (x) => typeof x === 'boolean');
  keep('theme', (x) => x === 'dark' || x === 'light'); keep('motion', (x) => x === 'paused' || x === 'on'); keep('mode', (x) => x === 'engineer' || x === 'apprentice');
  keep('lastName', (x) => str(x) && x.length <= 16); keep('pinLock', num); keep('staffPin', (x) => obj(x) && str(x.salt) && str(x.hash));
  keep('vol', (x) => obj(x) && Object.values(x).every((v) => num(v)));
  keep('cleared', (x) => Array.isArray(x) && x.every((n) => Number.isInteger(n) && n >= 1 && n <= 8));
  keep('missedQueue', (x) => Array.isArray(x) && x.every((id) => str(id) && REVIEW[id]));
  const entry = (e) => obj(e) && str(e.name) && num(e.score) && str(e.date);
  for (const k of ['board', 'boothBoard']) { keep(k, Array.isArray); if (store[k]) store[k] = store[k].filter(entry); }
  keep('progress', (p) => obj(p) && str(p.levelId) && LEVELS.some((l) => l.id === p.levelId) && (p.score == null || num(p.score)) && (p.static == null || num(p.static))
    && (p.misses == null || Array.isArray(p.misses) && p.misses.every((m) => obj(m) && REVIEW[m.id])) && ['hours', 'done'].every((k) => p[k] == null || Array.isArray(p[k]) && p[k].every(Number.isInteger)));
}

// ================= settings =================
const params = new URLSearchParams(location.search);
// ?booth turns booth mode on; ?booth=off leaves it only when no staff PIN guards it (the staff menu does that)
if (params.has('booth') && (params.get('booth') !== 'off' || !store.staffPin)) { store.booth = params.get('booth') !== 'off'; save(); }
let booth = !!store.booth;
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
let theme = store.theme || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
let motionPaused = store.motion === 'paused' || (store.motion == null && reduce);
let sfxOn = store.sfx !== false, musicOn = booth ? store.boothMusic === true : store.music !== false;
const engineer = () => !booth && store.mode === 'engineer';
setAudio({ sfx: sfxOn, music: musicOn, booth });
function setTheme(t) { theme = t; document.documentElement.dataset.theme = t; store.theme = t; save(); scene.setTheme(t === 'light'); hud(); }
function setMotion(p) { motionPaused = p; document.documentElement.dataset.motion = p ? 'paused' : 'on'; store.motion = p ? 'paused' : 'on'; save(); scene.setPaused(p); hud(); say(p ? 'Motion paused' : 'Motion on'); }
document.documentElement.dataset.theme = theme;
document.documentElement.dataset.motion = motionPaused ? 'paused' : 'on';
document.documentElement.dataset.booth = booth ? 'on' : 'off';
document.documentElement.dataset.edition = EDITION.name;

// ================= game state =================
// S.kind: 'story' | 'booth' | 'practice' | 'shift'
let S = null;
let cardKind = null, cardSince = 0, lastCard = null;
function newRun(kind) {
  S = { kind, levelIdx: 0, list: kind === 'booth' ? BOOTH_RUN.slice() : LEVELS.map((l) => l.id), score: 0, static: 20, misses: [], hoursTouched: new Set(), hoursDone: new Set(), queue: (store.missedQueue || []).slice(), level: null, net: null, mode: 'card', runs: 0, fails: 0, twist: 0, sel: null, last: null, results: null, strikes: 0, streak: 0 };
  return S;
}

// ================= HUD =================
function hud() {
  const p = (id, on) => { const b = $(id); if (b) b.setAttribute('aria-pressed', String(on)); };
  p('bSound', sfxOn); p('bMusic', musicOn); p('bMotion', !motionPaused); p('bTheme', theme === 'light');
  $('bTheme').textContent = theme === 'light' ? '☀' : '☾';
  const L = S && S.level, hr = L ? HOURS[L.hour - 1] : null;
  $('hClock').textContent = hr ? hr.time : S && S.won ? '6 a.m.' : '10 p.m.';
  $('hPlace').textContent = hr ? `${hr.name} · ${L.step}` : 'Lumen Bay';
  $('hScore').textContent = S ? S.score.toLocaleString() : '0';
  const st = S ? Math.max(0, Math.min(100, S.static)) : 0;
  $('hStatic').style.setProperty('--v', st + '%');
  $('hStaticTxt').textContent = `${Math.round(st)}%`;
  $('hStaticWrap').hidden = !S || S.kind === 'practice';
  const showBudget = L && L.tools && L.tools.length && !L.kind;
  $('hBudgetWrap').hidden = !showBudget;
  if (showBudget) $('hBudget').textContent = `${remaining(S.net, L)} left of ${L.budget}`;
}

// ================= cards (modal dialogs) =================
function showCard(build, kind = 'card', focus = true) {
  const scr = $('screen'), c = $('card');
  c.replaceChildren(); c.className = 'card';
  build(c);
  scr.hidden = false; cardKind = kind; cardSince = performance.now(); lastCard = build;
  if (kind !== 'staff' && kind !== 'pin') staffOpen = false;
  if (focus) { const f = c.querySelector('.cta') || c.querySelector('button, input, select'); if (f) setTimeout(() => f.focus({ preventScroll: true }), 30); }
  c.scrollTop = 0;
}
function hideCard() { $('screen').hidden = true; cardKind = null; staffOpen = false; }
const kicker = (t) => h('div', { class: 'kicker', text: t });
const title2 = (t) => h('h2', { id: 'cardTitle', text: t });
function docLink(label, url) {
  if (booth) return h('span', { class: 'doc' }, label);
  return h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, label);
}
function factBox(key) {
  const f = FACTS[key]; if (!f) return null;
  return h('div', { class: 'fact' }, h('b', { text: f.t }), h('p', { text: f.b }), h('p', { class: 'src' }, 'Source: ', ...f.src.flatMap(([l, u], i) => [i ? ' · ' : '', docLink(l, u)])));
}

// ================= title, how to play, field guide =================
function logoHtml(cls) {
  const L = EDITION.logo; if (!L) return null;
  const s = h('span', { class: 'logo ' + cls });
  s.append(h('img', { class: 'lg-d', src: L[0], alt: 'Red Hat' }), h('img', { class: 'lg-l', src: L[1], alt: 'Red Hat' }));
  return s;
}
function title() {
  S = null; music.stop(); $('idle').hidden = true;
  setView('city'); scene.showCity({ lit: progressHours(), won: !!store.won }); cityTags();
  if (booth) return boothTitle();
  const prog = store.progress;
  showCard((c) => {
    c.classList.add('title');
    c.append(kicker('A night shift in a city that has gone dark'), h('h1', { id: 'cardTitle', class: 'gk' }, 'GATEKEEPER', h('span', { text: 'Lumen Bay' })),
      h('p', { class: 'lede', text: `A storm took Lumen Bay offline at 10 p.m. You’re the network engineer on the night shift. Bring the city back district by district, find what the storm didn’t break, and hold the Gate until sunrise.` }),
      h('h3', { text: 'What you’ll learn' }),
      h('ol', { class: 'hours' }, ...HOURS.map((hr) => h('li', {}, h('b', { text: hr.name }), ` · ${hr.topic} `, h('small', { text: hr.layer })))),
      h('div', { class: 'btns' },
        prog && levelById(prog.levelId) ? btn(`Continue: ${HOURS[levelById(prog.levelId).hour - 1].name}`, () => continueRun(), 'cta') : null,
        btn(prog ? 'New night shift' : 'Start the night shift', () => startStory(), prog ? 'sec' : 'cta'),
        btn('How to play', () => howTo(title)), btn('City map', () => cityMap()), btn('Field guide', () => fieldGuide(title)),
        store.cleared && store.cleared.includes(4) || store.allHours ? btn('Night Shift (endless)', () => startShift()) : null,
        btn('Leaderboard', () => board(null, title)), btn('Sound', () => soundCard(title))),
      h('div', { class: 'modes', role: 'group', 'aria-label': 'Difficulty' },
        h('span', { text: 'Mode:' }),
        btn('Apprentice: pick values from lists', () => { store.mode = 'apprentice'; save(); title(); }, store.mode !== 'engineer' ? 'chip on' : 'chip', { 'aria-pressed': String(store.mode !== 'engineer') }),
        btn('Engineer: type every value', () => { store.mode = 'engineer'; save(); title(); }, store.mode === 'engineer' ? 'chip on' : 'chip', { 'aria-pressed': String(store.mode === 'engineer') })),
      h('p', { class: 'keys', text: 'Esc menu · R run traffic · L light · M motion · O sound · Shift+O music' }));
  }, 'title');
}
function howTo(back) {
  showCard((c) => c.append(kicker('How to play'), title2('Bring the city back'),
    h('ol', { class: 'steps' },
      h('li', {}, h('b', { text: 'Read the radio. ' }), 'Marlo, the day-shift engineer, tells you what’s broken. The goal says what to do.'),
      h('li', {}, h('b', { text: 'Pick something. ' }), 'Click a building, a device, a cable or a glowing pad in the city, or choose it from the device list on the right.'),
      h('li', {}, h('b', { text: 'Build and set. ' }), 'Place switches, routers and access points on pads, run cables, and set addresses, VLANs, routes, ports and records. Everything costs budget; under par earns a star.'),
      h('li', {}, h('b', { text: 'Run traffic. ' }), 'Each ticket is something the city needs to do. Packets travel through your network. A ticket that fails stops at the device where it broke, with the reason.'),
      h('li', {}, h('b', { text: 'Fix it and run again. ' }), 'Each failed run gives Static, the botnet in the storm, more of a foothold. Finish a level to push it back. If Static reaches 100%, it takes the city.'),
      h('li', {}, h('b', { text: 'Answer the case review. ' }), 'After each level, a question checks you understood. Ones you miss come back later.'),
      h('li', {}, h('b', { text: 'Hold the Gate. ' }), 'At 5 a.m. the uplink comes back, and Static attacks. Hold until sunrise to win.')),
    h('p', { class: 'keys', text: 'Keyboard: Tab moves between controls, Enter or Space presses, Esc opens the menu, R runs traffic. Drag the city to turn it, pinch or scroll to zoom. Gamepad: A presses, Start opens the menu, the d-pad moves.' }),
    h('div', { class: 'btns' }, btn('Got it', back, 'cta'))));
}
function fieldGuide(back, only) {
  const keys = only || Object.keys(FACTS);
  showCard((c) => { c.append(kicker('Field guide'), title2(only ? 'Tonight’s facts' : 'Everything the game teaches'));
    if (!only) c.append(h('p', { text: 'Each fact comes from the official standard or documentation linked under it.' }));
    for (const hr of HOURS) { const ks = hr.facts.filter((k) => keys.includes(k)); if (!ks.length) continue; c.append(h('h3', { text: `${hr.time} · ${hr.name}` }), ...ks.map(factBox)); }
    c.append(h('div', { class: 'btns' }, btn('Back', back, 'cta'))); }, 'guide');
}
function soundCard(back) {
  showCard((c) => {
    const slider = (k, label) => { const i = h('input', { type: 'range', min: 0, max: 100, value: Math.round(vol(k) * 100), 'aria-label': label });
      i.oninput = () => { store.vol = { ...(store.vol || {}), [k]: +i.value }; save(); music.setVol(); if (k === 'sfx') sfx.click(); };
      return h('label', { class: 'slider' }, h('span', { text: label }), i); };
    c.append(kicker('Sound'), title2('Sound'), slider('music', 'Music volume'), slider('sfx', 'Effects volume'),
      h('div', { class: 'btns' }, btn(`Music: ${musicOn ? 'on' : 'off'}`, () => { toggleMusic(); soundCard(back); }), btn(`Effects: ${sfxOn ? 'on' : 'off'}`, () => { toggleSfx(); soundCard(back); }), btn('Done', back, 'cta')));
  }, back === staff ? 'staff' : 'card');
}

// ================= the city map =================
const progressHours = () => store.cleared || [];
function cityTags() {
  scene.setTags(HOURS.map((hr) => { const done = progressHours().includes(hr.n); const el = h('div', { class: 'tag city' + (done ? ' on' : '') }, h('b', { text: hr.name }), h('span', { text: done ? 'online' : hr.time })); return { el, pos: () => scene.cityTagPos(hr.id) }; }));
}
function cityMap(focusHour) {
  setView('city'); scene.showCity({ lit: progressHours(), won: !!store.won, focus: focusHour ? HOURS[focusHour - 1].id : null }); cityTags();
  const cleared = progressHours(), next = Math.min(8, Math.max(0, ...cleared) + 1);
  showCard((c) => { c.classList.add('side');
    c.append(kicker('Lumen Bay'), title2('The city map'), h('p', { text: 'Districts light up as you bring them back. Pick one you’ve reached to practise its hour again (practice scores don’t count).' }),
      h('ul', { class: 'hourlist' }, ...HOURS.map((hr) => { const done = cleared.includes(hr.n), open = done || hr.n <= next || store.allHours;
        return h('li', {}, btn(`${hr.time} · ${hr.name} · ${done ? 'online ✓' : open ? 'reached' : 'still dark'}`, () => { if (!open) return say(`${hr.name} is still dark`); startPractice(hr.n); }, done ? 'sec ok' : 'sec', { disabled: !open, 'aria-label': `${hr.name}, ${hr.topic}, ${done ? 'online' : open ? 'reached' : 'still dark'}` })); })),
      h('div', { class: 'btns' }, btn('Back', title, 'cta')));
  }, 'map');
}

// ================= starting runs =================
function startStory() { newRun('story'); store.progress = null; save(); hourIntro(1, () => startLevel(0)); }
function continueRun() {
  const p = store.progress; newRun('story'); S.score = p.score || 0; S.static = p.static ?? 20; S.misses = p.misses || []; (p.hours || []).forEach((n) => S.hoursTouched.add(n)); (p.done || []).forEach((n) => S.hoursDone.add(n));
  const i = S.list.indexOf(p.levelId); hourIntro(levelById(p.levelId).hour, () => startLevel(Math.max(0, i)));
}
function startPractice(n) { newRun('practice'); S.list = levelsOfHour(n).map((l) => l.id); hourIntro(n, () => startLevel(0)); }
function startBooth() { newRun('booth'); S.static = 0; hourIntro(1, () => startLevel(0)); }

function hourIntro(n, go) {
  const hr = HOURS[n - 1]; setView('city'); scene.showCity({ lit: progressHours(), won: false, focus: hr.id }); cityTags();
  music.retune(n);
  const first = (S.kind === 'booth' ? S.list.map(levelById).find((l) => l.hour === n) : levelsOfHour(n)[0]);
  showCard((c) => { c.classList.add('side');
    c.append(kicker(`${hr.time} · Hour ${n} of 8 · ${hr.layer}`), title2(hr.name), h('p', { class: 'lede', text: hr.topic }),
      first ? h('blockquote', { class: 'radio' }, h('b', { text: 'Marlo, on the radio: ' }), first.radio) : null,
      h('h3', { text: `In ${hr.name} you’ll learn to:` }), h('ul', {}, ...hr.learn.map((t) => h('li', { text: t }))),
      h('div', { class: 'btns' }, btn('Go', go, 'cta'), btn('Field guide', () => fieldGuide(() => hourIntro(n, go), hr.facts))));
  }, 'hour');
}

// ================= views =================
// Cards on narrow screens open below the top bar (index.html), so its menu stays in reach: track its height.
if (window.ResizeObserver) new ResizeObserver(() => document.documentElement.style.setProperty('--hud-h', $('hud').offsetHeight + 'px')).observe($('hud'));
function setView(v) { document.body.dataset.view = v; $('play').hidden = v !== 'level'; requestAnimationFrame(() => scene.resize()); }

// ================= a level =================
function startLevel(i) {
  S.levelIdx = i;
  const L = levelById(S.list[i]); S.level = L;
  // A run still animating on the level being left stops quietly (see runGuard), so the new level can run at once.
  S.levelRun = (S.levelRun || 0) + 1; busy = false; $('bRun').disabled = false;
  // Where a retry starts from: the points when this level, and this hour, began.
  S.levelStart = { score: S.score };
  if (!S.hourStart || S.hourStart.hour !== L.hour) S.hourStart = { hour: L.hour, score: S.score };
  S.net = makeNet(L); S.runs = 0; S.fails = 0; S.twist = 0; S.sel = null; S.last = null; S.results = null; S.events = [];
  S.play = L.kind === 'playbook' ? { hosts: '', module: '', vlans: [{ vlan_id: '', name: '' }, { vlan_id: '', name: '' }], state: '', stage: 0 } : null;
  S.os = L.kind === 'openshift' ? { route: '', select: '', from: '', port: '' } : null;
  S.fw = L.kind === 'gate' ? { services: [...((L.preset || {}).services || [])], rich: ((L.preset || {}).rich || []).map((r) => ({ ...r })) } : null;
  S.eda = L.live ? { condition: '', action: '', on: false } : null; S.liveState = null; S.liveOn = false;
  S.hoursTouched.add(L.hour);
  if (S.kind === 'story') { store.progress = { levelId: L.id, score: S.score, static: S.static, misses: S.misses, hours: [...S.hoursTouched], done: [...S.hoursDone] }; save(); }
  hideCard(); setView('level');
  if (L.kind === 'playbook') scene.showRacks(Object.keys(L.inventory()).filter((k) => k.startsWith('sw-')));
  else if (L.kind === 'openshift') scene.showCluster();
  else if (L.kind === 'gate') scene.showGate();
  else scene.showDistrict(L, S.net, L.hour);
  music.retune(L.hour); if (!music.on()) music.start(L.hour);
  renderLevel(); hud(); levelTags();
  say(`${L.name}. ${L.goal}`);
}
function levelTags() {
  const L = S.level; if (L.kind) { scene.setTags([]); return; }
  const P = S.results ? S.results.P : null;
  const list = [];
  for (const n of Object.values(S.net.nodes)) {
    const ip = P ? (P.cards.find((c) => c.node === n.id) || {}).ip : (n.nic && n.nic.ip);
    const bad = S.results && S.results.results.some((r) => !r.ok && r.fail && r.fail.where === n.id);
    const el = h('div', { class: 'tag' + (bad ? ' bad' : '') + (S.sel && S.sel.id === n.id ? ' sel' : '') }, h('b', { text: n.name }), ip ? h('span', { text: ip }) : null);
    list.push({ el, pos: () => scene.nodePos(n.id) });
  }
  for (const p of L.pads || []) if (!S.net.nodes[p.id]) list.push({ el: h('div', { class: 'tag pad' }, h('b', { text: 'Empty pad' }), h('span', { text: p.kinds.map((k) => KIND[k]).join(' / ') })), pos: () => scene.nodePos(p.id) });
  scene.setTags(list);
}
function renderLevel() {
  const L = S.level;
  $('lvlKicker').textContent = `${HOURS[L.hour - 1].time} · ${HOURS[L.hour - 1].name} · ${L.step}`;
  $('lvlName').textContent = L.name;
  $('radio').replaceChildren(h('b', { text: 'Marlo: ' }), S.twist === 1 ? L.twist.radio : L.radio);
  $('goal').textContent = S.twist === 1 ? 'Find what broke and fix it, then run traffic again.' : L.goal;
  $('bRun').textContent = L.kind === 'playbook' ? 'Run the playbook ▶' : L.kind === 'openshift' ? 'Apply and test ▶' : L.kind === 'gate' ? (L.live ? 'Start the next wave ▶' : 'Open the uplink ▶') : 'Run traffic ▶';
  $('bRun').hidden = !!(L.live && S.liveOn);
  renderTickets(); renderEvents(); renderRight(); hud();
}
function renderTickets() {
  const L = S.level, ul = $('tickets'); ul.replaceChildren();
  $('ticketsHead').textContent = L.kind === 'gate' ? (L.live ? 'The Gate' : 'Traffic at the Gate') : L.kind === 'playbook' ? 'Playbook run' : 'Traffic to deliver';
  if (L.kind === 'playbook') { ul.append(...playRecapItems()); return; }
  if (L.kind === 'gate') { ul.append(...gateItems()); return; }
  const tickets = L.kind === 'openshift' ? openshiftRun({}).results.map((r) => ({ id: r.id, text: r.text, expect: r.expect })) : L.tickets;
  for (const t of tickets) {
    const r = S.results && S.results.results.find((x) => x.id === t.id);
    const st = !r ? 'wait' : r.ok ? 'ok' : 'bad';
    const label = !r ? 'not run yet' : r.ok ? (t.expect === 'blocked' ? 'stopped, as it should be' : 'delivered') : (t.expect === 'blocked' ? 'got through' : 'failed');
    ul.append(h('li', { class: 'tk ' + st }, h('span', { class: 'st', text: !r ? '○' : r.ok ? '✓' : '✗', 'aria-hidden': 'true' }), h('span', { class: 'tt' }, t.text, t.proto ? h('small', { text: ` · ${t.proto.toUpperCase()} ${t.port}` }) : null), h('span', { class: 'sr', text: `: ${label}` }),
      r && !r.ok && r.fail ? h('button', { type: 'button', class: 'whyb', onclick: () => whyCard(r, t) }, 'Why?') : null));
  }
}
function renderEvents() {
  const box = $('events'); box.replaceChildren();
  const ev = S.events || [];
  $('eventsWrap').hidden = !ev.length;
  for (const e of ev.slice(-10)) box.append(h('li', { class: e.cls || '' }, e.text));
}

// ----- the right-hand panel: toolbox, device list, inspector -----
function renderRight() {
  const L = S.level, box = $('inspect'); box.replaceChildren();
  if (L.kind === 'playbook') return playbookPanel(box);
  if (L.kind === 'openshift') return openshiftPanel(box);
  if (L.kind === 'gate') return L.live ? livePanel(box) : gatePanel(box);
  const sel = S.sel;
  if (sel && sel.type === 'node' && S.net.nodes[sel.id]) nodeInspector(box, S.net.nodes[sel.id]);
  else if (sel && sel.type === 'pad') padInspector(box, sel.id);
  else if (sel && sel.type === 'link' && S.net.links.find((l) => l.id === sel.id)) linkInspector(box, S.net.links.find((l) => l.id === sel.id));
  else { S.sel = null; deviceList(box); }
  scene.select(S.sel);
}
function deviceList(box) {
  const L = S.level;
  box.append(h('h3', { text: 'Devices' }), h('p', { class: 'hint', text: 'Pick one here or in the city to see and change it.' }));
  const ul = h('ul', { class: 'devs' });
  const editable = (id) => (L.edit && L.edit[id]) || (L.tools && L.tools.length);
  for (const n of Object.values(S.net.nodes)) {
    const cables = linksOf(S.net, n.id).length;
    ul.append(h('li', {}, btn(`${n.name}`, () => pick({ type: 'node', id: n.id }, true), 'dev' + (L.edit && L.edit[n.id] ? ' edit' : ''), { 'aria-label': `${n.name}, ${KIND[n.kind]}, ${cables} cable${cables === 1 ? '' : 's'}${L.edit && L.edit[n.id] ? ', has settings to change' : ''}` }, ), h('small', { text: `${KIND[n.kind]} · ${cables} cable${cables === 1 ? '' : 's'}${L.edit && L.edit[n.id] ? ' · settings' : ''}` })));
  }
  for (const p of L.pads || []) if (!S.net.nodes[p.id]) ul.append(h('li', {}, btn('Empty pad', () => pick({ type: 'pad', id: p.id }), 'dev pad', { 'aria-label': `Empty pad for ${p.kinds.map((k) => KIND[k]).join(' or ')}` }), h('small', { text: `for ${p.kinds.map((k) => KIND[k].toLowerCase()).join(' or ')}` })));
  box.append(ul);
  if (L.tools && L.tools.length) box.append(h('p', { class: 'hint', text: `Toolbox: ${L.tools.map((t) => ({ copper: 'copper cable', fiber: 'fiber cable', ap: 'access point and Wi-Fi', switch: 'switch', router: 'router' })[t]).join(', ')}. Pick a building to run a cable from it; pick a pad to place a device.` }));
}
function back() { return btn('← All devices', () => pick(null), 'link'); }
function pick(p, fromList = false) {
  if (!fromList && S && S.level && !S.level.kind && p && p.type === 'node' && S.sel && S.sel.type === 'node' && S.sel.id !== p.id && canCable()) { S.target = p.id; renderRight(); return; }
  if (p && p.type === 'district') return;
  S.sel = p; S.target = null; renderRight(); levelTags();
}
const canCable = () => (S.level.tools || []).some((t) => ['copper', 'fiber', 'ap'].includes(t));
function act(a, okMsg) {
  const err = apply(S.net, S.level, a);
  if (err) { say(cap(err)); flashMsg(cap(err)); sfx.fail(); return false; }
  if (a[0] === 'place') { scene.addNodeView(S.net.nodes[a[1]]); sfx.place(); }
  if (a[0] === 'remove') { scene.removeNodeView(a[1]); sfx.cut(); }
  if (a[0] === 'link') sfx.cable();
  if (a[0] === 'unlink') sfx.cut();
  if (a[0] === 'link' || a[0] === 'unlink' || a[0] === 'remove' || a[0] === 'place') scene.syncLinks(S.net, {});
  S.results = null; renderTickets(); hud(); levelTags();
  if (okMsg) say(okMsg);
  return true;
}
function flashMsg(t) { const m = $('msg'); m.textContent = t; m.hidden = false; clearTimeout(flashMsg.t); flashMsg.t = setTimeout(() => { m.hidden = true; }, 4000); }

function padInspector(box, id) {
  const L = S.level, pad = L.pads.find((p) => p.id === id);
  box.append(back(), h('h3', { text: 'Empty pad' }), h('p', { text: `Room for ${pad.kinds.map((k) => KIND[k].toLowerCase()).join(' or ')}.` }));
  const kinds = pad.kinds.filter((k) => (L.tools || []).includes(k));
  for (const k of kinds) box.append(btn(`Place ${KIND[k].toLowerCase()} · ${DEVICE_COST[k]}`, () => { if (act(['place', id, k], `${KIND[k]} placed`)) pick({ type: 'node', id }); }, 'cta wide'));
  if (pad.kinds.includes('ap')) box.append(h('p', { class: 'hint', text: `An access point reaches ${LIMITS.wifi} m in this game. Place it near the people who use it.` }));
}
function linkInspector(box, l) {
  const A = S.net.nodes[l.a], B = S.net.nodes[l.b], d = dist(S.net, l.a, l.b), st = S.results ? S.results.P.up[l.id] : null;
  box.append(back(), h('h3', { text: `${MEDIUM(l.medium)} link` }), h('p', { text: `${A.name} ↔ ${B.name} · ${d} m` }),
    h('p', { class: st ? (st.up ? 'okt' : 'badt') : '' , text: st ? (st.up ? 'Link light: on' : `Link light: off. ${cap(st.why)}`) : l.cut ? `Damaged: ${l.cutWhy}` : 'Link light: run traffic to check' }));
  if (l.stray) box.append(h('p', { class: 'hint', text: 'Nobody planned this cable.' }));
  if (l.placed || l.cut || l.stray) box.append(btn('Remove this cable', () => { if (act(['unlink', l.id], 'Cable removed')) pick(null); }, 'sec danger'));
  else box.append(h('p', { class: 'hint', text: 'This cable belongs to the city.' }));
}
function nodeInspector(box, n) {
  const L = S.level, fields = (L.edit && L.edit[n.id]) || [];
  box.append(back(), h('h3', { text: n.name }), h('p', { class: 'sub', text: `${KIND[n.kind]}${n.wifiOnly ? ' · joins by Wi-Fi only' : ''} · MAC ${MAC(n.id)}` }));
  // addresses (read-only summary)
  const P = S.results && S.results.P;
  const cards = P ? P.cards.filter((c) => c.node === n.id) : [];
  if (cards.length) box.append(h('p', { class: 'sub', text: `Address${cards.length > 1 ? 'es' : ''}: ${cards.map((c) => `${c.ip}/${c.prefix}`).join(', ')}${P.leases[n.id] ? ' (from DHCP)' : ''}` }));
  else if (n.nic && !fields.includes('ip')) box.append(h('p', { class: 'sub', text: n.nic.mode === 'dhcp' ? 'Address: asks DHCP' : `Address: ${n.nic.ip || 'none'}${n.nic.ip ? '/' + n.nic.prefix : ''}${n.nic.gw ? ` · gateway ${n.nic.gw}` : ''}${n.nic.dns ? ` · DNS ${n.nic.dns}` : ''}` }));
  if (n.services && n.services.length && !fields.includes('services')) box.append(h('p', { class: 'sub', text: `Listening: ${n.services.map((s) => `${s.proto}/${s.port} ${s.name}`).join(', ')}` }));
  if (n.cert) box.append(h('p', { class: 'sub', text: `TLS certificate for: ${n.cert}` }));
  if (n.dns && !fields.includes('dns') && Object.keys(n.dns).length) box.append(h('p', { class: 'sub', text: `DNS records: ${Object.entries(n.dns).map(([k, v]) => `${k} → ${v}`).join(', ')}` }));
  for (const f of fields) fieldEditor(box, n, f);
  if (L.showMac && n.kind === 'switch') macTable(box, n);
  cablesEditor(box, n);
  if (n.placed) box.append(btn(`Remove this ${KIND[n.kind].toLowerCase()}`, () => { if (act(['remove', n.id], 'Removed')) pick(null); }, 'sec danger'));
}
function macTable(box, n) {
  const t = S.results && S.results.P.mac[n.id];
  box.append(h('h4', { text: 'MAC address table' }));
  if (!t || !Object.keys(t).length) { box.append(h('p', { class: 'hint', text: 'Empty. The switch learns an address when a frame from it arrives. Run traffic and watch it fill.' })); return; }
  box.append(h('table', { class: 'mac' }, h('thead', {}, h('tr', {}, h('th', { text: 'MAC address' }), h('th', { text: 'Port to' }))),
    h('tbody', {}, ...Object.entries(t).map(([node, port]) => h('tr', {}, h('td', {}, MAC(node), h('small', { text: ` ${S.net.nodes[node].name}` })), h('td', { text: S.net.nodes[port] ? S.net.nodes[port].name : port }))))));
}
function cablesEditor(box, n) {
  const L = S.level, ls = linksOf(S.net, n.id);
  if (ls.length) box.append(h('h4', { text: 'Cables' }), h('ul', { class: 'cables' }, ...ls.map((l) => { const o = S.net.nodes[other(l, n.id)], st = S.results && S.results.P.up[l.id];
    return h('li', {}, btn(`${MEDIUM(l.medium)} to ${o.name} · ${dist(S.net, l.a, l.b)} m`, () => pick({ type: 'link', id: l.id }), 'link'), st ? h('span', { class: st.up ? 'okt' : 'badt', text: st.up ? ' light on' : ' light off' }) : l.cut ? h('span', { class: 'badt', text: ' damaged' }) : null); })));
  if (!canCable() || n.kind === 'cloud') return;
  const others = Object.values(S.net.nodes).filter((o) => o.id !== n.id && !findLink(S.net, n.id, o.id));
  if (!others.length) return;
  box.append(h('h4', { text: 'Run a new cable' }));
  const sel = h('select', { 'aria-label': `Connect ${n.name} to` }, h('option', { value: '', text: 'Connect to…' }), ...others.map((o) => h('option', { value: o.id, text: `${o.name} · ${dist(S.net, n.id, o.id)} m`, selected: S.target === o.id })));
  const media = h('div', { class: 'btns media' });
  const draw = () => {
    media.replaceChildren(); const t = sel.value; if (!t) return;
    const meds = [];
    if ((L.tools || []).includes('copper')) meds.push('copper');
    if ((L.tools || []).includes('fiber')) meds.push('fiber');
    if ((L.tools || []).includes('ap') && (n.kind === 'ap' || S.net.nodes[t].kind === 'ap')) meds.push('wifi');
    for (const m of meds) media.append(btn(`${MEDIUM(m)} · ${linkCost(S.net, n.id, t, m)}`, () => { if (act(['link', n.id, t, m], m === 'wifi' ? 'Wi-Fi link made' : `${MEDIUM(m)} cable run`)) { S.target = null; renderRight(); } }, 'chip'));
  };
  sel.onchange = draw; box.append(sel, media); draw();
}
// One editable setting, as a list (Apprentice) or a text box (Engineer).
function valueInput(label, value, opts, onSet, kind = 'text') {
  const id = 'f' + Math.random().toString(36).slice(2, 8);
  if (engineer() || !opts || !opts.length) {
    const i = h('input', { id, type: 'text', value: value ?? '', inputmode: kind === 'num' ? 'numeric' : 'decimal', autocomplete: 'off', spellcheck: 'false' });
    i.onchange = () => onSet(i.value.trim()); i.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); i.blur(); } };
    return h('label', { class: 'field', for: id }, h('span', { text: label }), i);
  }
  const list = opts.map(String); if (value !== '' && value != null && !list.includes(String(value))) list.push(String(value));
  const s = h('select', { id }, h('option', { value: '', text: '— choose —' }), ...list.map((o) => h('option', { value: o, text: o, selected: String(value) === o })));
  s.onchange = () => onSet(s.value);
  return h('label', { class: 'field', for: id }, h('span', { text: label }), s);
}
const opts = (field, seed) => shuffled(choices(S.level, field), `${S.level.id}:${field}:${seed || ''}`);
function setVal(id, path, value) { const ok = act(['set', id, path, value]); if (ok) { sfx.click(); renderRight(); } }
function fieldEditor(box, n, f) {
  const L = S.level;
  const cmd = (t) => box.append(h('pre', { class: 'cmd', 'aria-label': 'The same change on Linux', text: t }));
  if (f === 'ip' || f === 'prefix' || f === 'gw' || f === 'dnsServer') {
    if (box.querySelector('[data-nic]')) return;
    const g = h('div', { class: 'group', 'data-nic': '1' }, h('h4', { text: 'Network card' }));
    const fs = L.edit[n.id];
    if (fs.includes('ip')) g.append(valueInput('IP address', n.nic.ip, opts('ip', n.id), (v) => setVal(n.id, 'nic.ip', v)));
    if (fs.includes('prefix')) g.append(valueInput('Prefix (mask)', n.nic.prefix, opts('prefix', n.id), (v) => setVal(n.id, 'nic.prefix', v), 'num'));
    if (fs.includes('gw')) g.append(valueInput('Default gateway', n.nic.gw, opts('gw', n.id), (v) => setVal(n.id, 'nic.gw', v)));
    if (fs.includes('dnsServer')) g.append(valueInput('DNS server', n.nic.dns, opts('dnsServer', n.id), (v) => setVal(n.id, 'nic.dns', v)));
    box.append(g);
    const parts = [];
    if (n.nic.ip) parts.push(`ipv4.method manual ipv4.addresses ${n.nic.ip}/${n.nic.prefix}`);
    if (n.nic.gw) parts.push(`ipv4.gateway ${n.nic.gw}`);
    if (n.nic.dns) parts.push(`ipv4.dns ${n.nic.dns}`);
    if (parts.length) cmd(`nmcli connection modify eth0 ${parts.join(' ')}`);
    return;
  }
  if (f === 'dhcp') {
    const d = n.dhcp || {};
    box.append(h('div', { class: 'group' }, h('h4', { text: 'DHCP pool' }), h('p', { class: 'hint', text: `Hands out addresses on ${cidr(n.nic.ip, d.prefix || 24)}, one per device.` }),
      valueInput('First address', d.start, opts('pool', 'start'), (v) => setVal(n.id, 'dhcp.start', v)), valueInput('Last address', d.end, opts('pool', 'end'), (v) => setVal(n.id, 'dhcp.end', v))));
    if (d.start && d.end) cmd(`# DHCP server pool\nrange ${d.start} – ${d.end}  netmask /${d.prefix || 24}`);
    return;
  }
  if (f === 'vlans') {
    const g = h('div', { class: 'group' }, h('h4', { text: 'VLAN on each port' }));
    const lines = [];
    linksOf(S.net, n.id).forEach((l, i) => {
      const o = S.net.nodes[other(l, n.id)], cur = (n.vlans || {})[l.id];
      const trunkable = o.kind === 'switch' || o.kind === 'ap';
      const vals = (L.vlanChoices || [1, 10, 20, 30]).map(String);
      const label = `Port ${i + 1} to ${o.name}`;
      if (trunkable) {
        const s = h('select', {}, h('option', { value: 'trunk', text: 'Trunk: all VLANs, tagged' }), ...vals.map((v) => h('option', { value: v, text: `VLAN ${v} only`, selected: String(cur) === v })));
        s.onchange = () => setVal(n.id, 'vlans#' + l.id, s.value);
        g.append(h('label', { class: 'field' }, h('span', { text: label }), s));
      } else g.append(valueInput(label, cur ?? 1, shuffled(vals, L.id + n.id + l.id), (v) => setVal(n.id, 'vlans#' + l.id, v || 1), 'num'));
      if (cur != null) lines.push(`bridge vlan add dev port${i + 1} vid ${cur} pvid untagged`);
    });
    box.append(g); if (lines.length) cmd(lines.join('\n'));
    return;
  }
  if (f === 'stp') {
    const b = btn(`Spanning tree (STP): ${n.stp ? 'on' : 'off'}`, () => setVal(n.id, 'stp', !n.stp), n.stp ? 'chip on' : 'chip', { 'aria-pressed': String(!!n.stp) });
    box.append(h('div', { class: 'group' }, h('h4', { text: 'Loop protection' }), b)); cmd(`ip link set br0 type bridge stp_state ${n.stp ? 1 : 0}`);
    return;
  }
  if (f === 'ifs') {
    const g = h('div', { class: 'group' }, h('h4', { text: 'Interface addresses' }));
    const lines = [];
    linksOf(S.net, n.id).forEach((l, i) => {
      const o = S.net.nodes[other(l, n.id)], cur = (n.ifs || {})[l.id] || { ip: '', prefix: 24 };
      g.append(h('div', { class: 'row2' }, valueInput(`Port to ${o.name}`, cur.ip, opts('ip', n.id + l.id), (v) => setVal(n.id, 'ifs#' + l.id, { ip: v, prefix: cur.prefix || 24 })),
        valueInput('Prefix', cur.prefix, shuffled([8, 16, 24, 30], l.id), (v) => setVal(n.id, 'ifs#' + l.id, { ip: cur.ip, prefix: v || 24 }), 'num')));
      if (cur.ip) lines.push(`nmcli connection modify eth${i} ipv4.method manual ipv4.addresses ${cur.ip}/${cur.prefix}`);
    });
    box.append(g); if (lines.length) cmd(lines.join('\n'));
    if (!linksOf(S.net, n.id).length) g.append(h('p', { class: 'hint', text: 'Cable the router first: each cable is an interface.' }));
    return;
  }
  if (f === 'routes') {
    const rs = (n.routes || []).map((r) => ({ ...r }));
    const g = h('div', { class: 'group' }, h('h4', { text: 'Static routes' }), h('p', { class: 'hint', text: 'Connected networks are known already. Add a route for each network further away; 0.0.0.0/0 is the default route.' }));
    const commit = () => setVal(n.id, 'routes', rs.filter((r) => r.net || r.via));
    rs.forEach((r, i) => g.append(h('div', { class: 'route' },
      valueInput('Network', r.net, opts('net', n.id + i), (v) => { r.net = v; commit(); }), valueInput('Prefix', r.prefix, opts('prefix', 'r' + n.id + i).length ? opts('prefix', 'r' + n.id + i) : [0, 8, 16, 24], (v) => { r.prefix = v === '' ? '' : +v; commit(); }, 'num'),
      valueInput('Next hop (via)', r.via, opts('via', n.id + i), (v) => { r.via = v; commit(); }),
      btn('Remove', () => { rs.splice(i, 1); commit(); }, 'link', { 'aria-label': `Remove route ${i + 1}` }))));
    if (rs.length < 3) g.append(btn('+ Add a route', () => { rs.push({ net: '', prefix: '', via: '' }); n.routes = rs; renderRight(); }, 'chip'));
    box.append(g);
    const ok = rs.filter((r) => r.net && r.via && r.prefix !== '');
    if (ok.length) cmd(ok.map((r) => `nmcli connection modify eth1 +ipv4.routes "${r.net}/${r.prefix} ${r.via}"`).join('\n'));
    return;
  }
  if (f === 'services') {
    const have = new Set(serviceKeys(n));
    const g = h('fieldset', { class: 'group' }, h('legend', { text: 'Open ports (services listening)' }));
    for (const k of shuffled(L.serviceChoices || Object.keys(SERVICES), L.id + n.id)) {
      const s = SERVICES[k], id = 'sv' + n.id + k;
      const cb = h('input', { type: 'checkbox', id, checked: have.has(k) });
      cb.onchange = () => { const next = new Set(serviceKeys(n)); if (cb.checked) next.add(k); else next.delete(k); setVal(n.id, 'services', [...next]); };
      g.append(h('label', { class: 'check', for: id }, cb, engineer() ? `${s.name}` : `${s.name} · ${s.proto.toUpperCase()} ${s.port}`));
    }
    box.append(g);
    if (engineer()) box.append(h('p', { class: 'hint', text: 'Engineer mode: you need to know each service’s protocol and port.' }));
    return;
  }
  if (f === 'syncookies') {
    box.append(h('div', { class: 'group' }, h('h4', { text: 'Kernel setting' }), valueInput('net.ipv4.tcp_syncookies', n.syncookies, ['0', '1', '2'], (v) => setVal(n.id, 'syncookies', v), 'num')));
    cmd(`sysctl -w net.ipv4.tcp_syncookies=${n.syncookies}`);
    return;
  }
  if (f === 'dns') {
    const g = h('div', { class: 'group' }, h('h4', { text: 'DNS records (A)' }));
    const lines = [];
    for (const name of L.names || []) { const cur = (n.dns || {})[name] || ''; g.append(valueInput(name, cur, opts('ip', name), (v) => setVal(n.id, 'dns.' + name, v))); if (cur) lines.push(`${name}.  IN  A  ${cur}`); }
    box.append(g); if (lines.length) cmd(`; lumenbay.example zone\n${lines.join('\n')}`);
  }
}

// ================= running traffic =================
let busy = false;
// True once the player has left the level a run started on (a restart, another level, the title).
const runGuard = () => { const S0 = S, r0 = S.levelRun; return () => S !== S0 || !S || S.levelRun !== r0; };
async function runTraffic(auto = false) {
  if (busy || !S || !S.level || !$('screen').hidden) return;
  const L = S.level;
  if (L.kind === 'playbook') return runPlaybookUI();
  if (L.kind === 'openshift') return runOpenshiftUI();
  if (L.kind === 'gate') return L.live ? startWave() : runGateUI();
  busy = true; $('bRun').disabled = true;
  const res = run(S.net, L.tickets); S.results = res;
  // the run belongs to this level: if the player leaves it while packets fly (the title, a restart), stop quietly
  const S0 = S, net0 = S.net, gone = () => S !== S0 || !S || S.net !== net0;
  scene.syncLinks(S.net, res.P.up); scene.markFail(null);
  S.events = [];
  if (res.storms.length) { S.events.push({ text: 'A broadcast storm: frames are looping between switches and flooding every port.', cls: 'bad' }); scene.flash(true); sfx.alarm(); }
  renderTickets(); renderEvents();
  if (!auto) S.runs++;
  // animate every ticket, a little apart
  await Promise.all(L.tickets.map(async (t, i) => {
    await sleep(i * 260);
    const r = res.results.find((x) => x.id === t.id);
    for (const seg of r.trace || []) {
      if (gone()) return;
      describe(seg, t);
      floods(seg);
      sfx.packet();
      await scene.sendPacket(S.net, seg.hops, seg.kind);
    }
    if (!gone() && !r.ok && r.fail && r.fail.where && !r.fail.leak) scene.burst(r.fail.where);
  }));
  scene.flash(false);
  if (gone()) return;
  busy = false; $('bRun').disabled = false;
  const failed = res.results.filter((r) => !r.ok);
  renderTickets(); renderEvents(); levelTags(); renderRight();
  if (failed.length) {
    sfx.fail(); scene.markFail(failed[0].fail && failed[0].fail.where);
    if (!auto) { S.fails++; addStatic(6); }
    const t = L.tickets.find((x) => x.id === failed[0].id);
    say(`${failed.length} of ${L.tickets.length} tickets failed.`);
    whyCard(failed[0], t, auto);
    return;
  }
  sfx.ok(); say('Every ticket delivered.');
  if (L.twist && S.twist === 0) return twistHits();
  levelDone();
}
function describe(seg, t) {
  const N = (id) => (S.net.nodes[id] ? S.net.nodes[id].name : id);
  if (seg.kind === 'dns') S.events.push({ text: `${N(t.from)} asked its DNS server for ${t.name}.` });
  for (const e of seg.events || []) {
    if (e.kind === 'flood') S.events.push({ text: `${N(e.at)} flooded the frame out of every port: it hasn’t learned where ${N(e.mac)} is yet.` });
    else if (e.kind === 'forward') S.events.push({ text: `${N(e.at)} sent the frame only to ${N(e.mac)}’s port: it learned that address earlier.`, cls: 'ok' });
    else if (e.kind === 'route') S.events.push({ text: `${N(e.at)} matched ${e.net} and passed it on to ${e.via} (TTL ${e.ttl}).` });
  }
  if (S.events.length > 40) S.events = S.events.slice(-40);
  renderEvents();
}
function floods(seg) {
  for (const e of seg.events || []) if (e.kind === 'flood') {
    const i = seg.hops.indexOf(e.at), prev = seg.hops[i - 1], nxt = seg.hops[i + 1];
    for (const l of linksOf(S.net, e.at)) { const o = other(l, e.at); if (o !== prev && o !== nxt) scene.sendPacket(S.net, [e.at, o], 'flood'); }
  }
}
function addStatic(n) {
  if (!S || S.kind === 'practice') return;
  S.static = Math.max(0, Math.min(100, S.static + n)); hud();
}
// The why card: held until the player closes it.
function whyCard(r, t, auto = false) {
  const f = r.fail || {}, where = S.net && S.net.nodes[f.where];
  const after = () => { hideCard(); if (S.static >= 100 && S.kind !== 'booth') return endScreen('lost'); $('bRun').focus(); };
  showCard((c) => { c.classList.add('why');
    c.append(kicker(auto ? 'The twist' : `Run ${S.runs} · ${LAYER[f.layer] || 'What happened'}`), title2(t ? `✗ ${t.text}` : 'That didn’t work'),
      h('p', { class: 'big', text: cap(f.why || 'it failed') + '.' }),
      where ? h('p', { text: `Where it stopped: ${where.name}.` }) : null,
      h('div', { class: 'tocheck' }, h('b', { text: 'What to check: ' }), CHECK[f.layer] || CHECK[3]),
      factBox(f.impostor ? 'tls' : f.storm ? 'stp' : f.loop ? 'ttl' : f.dup ? 'dhcp' : LAYER_FACT[f.layer]),
      !auto && S.kind !== 'practice' ? h('p', { class: 'static', text: `Static gained a foothold: ${Math.round(S.static)}%.` }) : null,
      h('div', { class: 'btns' }, btn('Fix it', after, 'cta')));
  }, 'why');
}
function twistHits() {
  S.twist = 1; sfx.alarm();
  showCard((c) => { c.classList.add('why'); c.append(kicker('Marlo, on the radio'), title2('Something just broke'), h('blockquote', { class: 'radio', text: S.level.twist.radio }),
    h('div', { class: 'btns' }, btn('Look', () => { hideCard(); S.level.twist.apply(S.net); scene.syncLinks(S.net, {}); renderLevel(); levelTags(); runTraffic(true); }, 'cta'))); }, 'twist');
}

// ================= level end, stars, case review =================
function levelDone() {
  const L = S.level; S.twist = 2;
  const stars = 1 + ((!L.budget || L.kind || S.net.spent <= L.par) ? 1 : 0) + (S.fails <= 1 ? 1 : 0);
  const gained = Math.round((300 + stars * 200) * (engineer() ? 1.5 : 1));
  if (S.kind !== 'practice') { S.score += gained; S.static = Math.max(0, S.static - 12); }
  sfx.win(); hud();
  const lastOfHour = S.list[S.levelIdx + 1] == null || levelById(S.list[S.levelIdx + 1]).hour !== L.hour;
  if (lastOfHour) S.hoursDone.add(L.hour);
  showCard((c) => { c.classList.add('side');
    c.append(kicker(`${L.name} · done`), title2(stars === 3 ? 'Perfect run' : 'Done'),
      h('p', { class: 'stars', 'aria-label': `${stars} of 3 stars` }, ...[0, 1, 2].map((i) => h('span', { class: i < stars ? 'on' : '', text: '★', 'aria-hidden': 'true' }))),
      h('ul', { class: 'starlist' }, h('li', { text: '★ Every ticket delivered' }), h('li', { class: stars >= 2 && (!L.budget || L.kind || S.net.spent <= L.par) ? '' : 'off', text: L.budget && !L.kind && L.tools.length ? `★ Spent ${S.net.spent}, par ${L.par}` : '★ No waste' }), h('li', { class: S.fails <= 1 ? '' : 'off', text: `★ At most one failed run (you had ${S.fails})` })),
      S.kind !== 'practice' ? h('p', { class: 'big', text: `+${gained.toLocaleString()} points${engineer() ? ' (Engineer ×1.5)' : ''}. Static pushed back to ${Math.round(S.static)}%.` }) : null,
      h('div', { class: 'btns' }, btn('Case review', () => review(L), 'cta')));
  }, 'levelEnd');
}
function review(L) {
  const qs = [L.review[0]];
  const back = S.queue.find((id) => id !== qs[0]);
  if (back && S.kind !== 'booth') qs.unshift(back);
  let i = 0;
  const ask = () => {
    if (i >= qs.length) return nextLevel();
    const id = qs[i], q = REVIEW[id], order = shuffled(q.options.map((_, k) => k), id + S.runs + i);
    const again = S.queue.includes(id);
    showCard((c) => { c.classList.add('side');
      c.append(kicker(`Case review${again ? ' · one you missed earlier' : ''} · ${i + 1} of ${qs.length}`), title2(q.q),
        h('div', { class: 'answers' }, ...order.map((k, j) => btn(`${'ABC'[j]}. ${q.options[k]}`, () => answer(id, k), 'answer'))));
    }, 'review');
  };
  const answer = (id, k) => {
    const q = REVIEW[id], right = k === q.answer;
    if (right) { S.queue = S.queue.filter((x) => x !== id); if (S.kind !== 'practice') S.score += 100; sfx.ok(); }
    else { if (!S.queue.includes(id)) S.queue.push(id); if (!S.misses.some((m) => m.id === id)) S.misses.push({ id }); addStatic(5); sfx.fail(); }
    store.missedQueue = S.queue.slice(-8); save(); hud();
    showCard((c) => { c.classList.add('side', right ? 'right' : 'wrong');
      c.append(kicker(right ? 'Right' : 'Not quite'), title2(right ? '✓ ' + q.options[q.answer] : `The answer: ${q.options[q.answer]}`),
        !right ? h('p', { class: 'sub', text: `You picked: ${q.options[k]}` }) : null, h('p', { class: 'big', text: q.why }),
        !right ? h('p', { class: 'hint', text: 'This question will come back later.' }) : null,
        h('div', { class: 'btns' }, btn('Next', () => { i++; ask(); }, 'cta')));
    }, 'review');
  };
  ask();
}
function nextLevel() {
  const L = S.level, ni = S.levelIdx + 1, nextL = levelById(S.list[ni]);
  if (S.kind === 'story' && S.hoursDone.has(L.hour)) { store.cleared = [...new Set([...(store.cleared || []), L.hour])]; save(); }
  if (S.static >= 100 && S.kind === 'story') return endScreen('lost');
  if (!nextL) return endScreen(S.kind === 'booth' || S.kind === 'practice' ? 'done' : 'won');
  if (nextL.hour !== L.hour) return hourCleared(L.hour, () => hourIntro(nextL.hour, () => startLevel(ni)));
  startLevel(ni);
}
function hourCleared(n, go) {
  const hr = HOURS[n - 1];
  setView('city'); scene.showCity({ lit: [...new Set([...progressHours(), ...S.hoursDone])], won: false, focus: hr.id }); cityTags();
  showCard((c) => { c.classList.add('side'); c.append(kicker(`${hr.time} · Hour ${n} cleared`), title2(`${hr.name} is back online`), h('h3', { text: 'You can now:' }), h('ul', {}, ...hr.canNow.map((t) => h('li', { text: t }))),
    h('div', { class: 'btns' }, btn('Next hour', go, 'cta'))); }, 'hourDone');
}

// ================= 7-2: the playbook =================
function playYaml(p) {
  const rows = p.vlans.filter((v) => v.vlan_id !== '' || v.name);
  const mod = (S.level.play.module.find(([k]) => k === p.module) || [, '<module>'])[1];
  return `- name: Factory VLANs\n  hosts: ${p.hosts || '<hosts>'}\n  gather_facts: false\n  tasks:\n    - name: Set the VLANs\n      ${mod}:\n        config:\n${rows.map((v) => `          - vlan_id: ${v.vlan_id || '<id>'}\n            name: ${v.name || '<name>'}`).join('\n') || '          []'}\n        state: ${p.state || '<state>'}`;
}
function playbookPanel(box) {
  const L = S.level, p = S.play, sp = (k, v) => { p[k] = v; renderRight(); };
  box.append(h('h3', { text: 'Playbook: factory-vlans.yml' }), h('p', { class: 'hint', text: `${NAMES.aap} runs this against the inventory: 40 switches in the group factory_switches, 2 routers in routers.` }));
  const g = h('div', { class: 'group' });
  g.append(valueInput('hosts', p.hosts, shuffled(L.play.hosts, 'h'), (v) => sp('hosts', v)));
  const ms = h('select', { id: 'pbmod' }, h('option', { value: '', text: '— choose —' }), ...shuffled(L.play.module, 'm').map(([k, name]) => h('option', { value: k, text: name, selected: p.module === k })));
  ms.onchange = () => sp('module', ms.value);
  g.append(h('label', { class: 'field', for: 'pbmod' }, h('span', { text: 'Module' }), ms));
  p.vlans.forEach((v, i) => g.append(h('div', { class: 'row2 idname' }, valueInput(`VLAN ${i + 1} id`, v.vlan_id, ['1', '20', '30', '99'], (x) => { v.vlan_id = x === '' ? '' : +x; renderRight(); }, 'num'), valueInput('name', v.name, shuffled(VLAN_NAMES, 'n' + i), (x) => { v.name = x; renderRight(); }))));
  g.append(valueInput('state', p.state, shuffled(L.play.state, 's'), (v) => sp('state', v)));
  box.append(g, h('pre', { class: 'cmd yaml', 'aria-label': 'The playbook', text: playYaml(p) }));
}
function playRecapItems() {
  const p = S.play, out = [];
  const stage = ['Write the playbook and run it.', 'Run it again.', 'Someone changed a switch by hand. Run it once more.'];
  for (let i = 0; i < 3; i++) out.push(h('li', { class: 'tk ' + (p.stage > i ? 'ok' : 'wait') }, h('span', { class: 'st', text: p.stage > i ? '✓' : '○', 'aria-hidden': 'true' }), h('span', { class: 'tt' }, `Run ${i + 1}: ${stage[i]}`, p.recaps && p.recaps[i] ? h('small', { text: ` · ${p.recaps[i]}` }) : null)));
  return out;
}
async function racks(recap) {
  const names = Object.keys(recap).filter((k) => k.startsWith('sw-'));
  for (const n of names) scene.rackState(n, 'idle');
  for (const n of names) { scene.rackState(n, recap[n]); if (!motionPaused) await sleep(30); }
}
async function runPlaybookUI() {
  const L = S.level, p = S.play; busy = true;
  const gone = runGuard();
  const play = { hosts: p.hosts, module: p.module, vlans: p.vlans.filter((v) => v.vlan_id !== '').map((v) => ({ vlan_id: +v.vlan_id, name: v.name })), state: p.state };
  const res = checkPlaybook(L, play, { drift: L.drift });
  const recapTxt = (r) => { const v = Object.values(r.recap); return `ok=${v.filter((x) => x === 'ok').length} changed=${v.filter((x) => x === 'changed').length}`; };
  p.recaps = p.recaps || [];
  if (p.stage === 0) {
    S.runs++;
    if (res.first.recap) await racks(res.first.recap);
    if (gone()) return;
    busy = false;
    if (!res.ok) { S.fails++; addStatic(6); p.recaps[0] = res.first.errors.length ? 'failed' : recapTxt(res.first); renderTickets(); sfx.fail(); return whyCard({ fail: { why: res.why, layer: 'pb' } }, { text: 'The playbook didn’t do the job' }); }
    p.ok = play; p.recaps[0] = recapTxt(res.first); p.stage = 1; renderTickets(); sfx.ok();
    return predict('You run the same playbook again, unchanged. What will the recap say?', ['ok=40 changed=0: the switches already match', 'ok=0 changed=40: it sets them again', 'failed=40: the VLANs already exist'], 'r7b', () => { racks(res.second.recap); p.recaps[1] = recapTxt(res.second); p.stage = 2; renderTickets(); S.events = [{ text: 'Second run: nothing to change. That’s idempotence.', cls: 'ok' }]; renderEvents(); });
  }
  busy = false;
  if (p.stage === 2) return predict(`Overnight someone renamed VLAN 30 on ${L.drift} by hand. You run the playbook again. What does the recap show?`, [`changed on ${L.drift} only: it puts back what drifted`, 'changed on all 40', 'ok on all 40: Ansible doesn’t notice'], 'r7b', () => { racks(res.third.recap); p.recaps[2] = recapTxt(res.third); p.stage = 3; renderTickets(); S.events.push({ text: `${L.drift} showed changed: the playbook found the drift and fixed it.`, cls: 'ok' }); renderEvents(); setTimeout(levelDone, motionPaused ? 50 : 1400); });
}
function predict(q, options, rid, then) {
  const order = shuffled([0, 1, 2], q);
  showCard((c) => { c.classList.add('side'); c.append(kicker('Predict'), title2(q), h('div', { class: 'answers' }, ...order.map((k, j) => btn(`${'ABC'[j]}. ${options[k]}`, () => {
    const right = k === 0; if (!right) { addStatic(5); if (!S.misses.some((m) => m.id === rid)) S.misses.push({ id: rid }); sfx.fail(); } else sfx.ok();
    showCard((d) => { d.classList.add('side', right ? 'right' : 'wrong'); d.append(kicker(right ? 'Right' : 'Not quite'), title2(options[0]), h('p', { class: 'big', text: REVIEW[rid].why }), h('div', { class: 'btns' }, btn('Run it', () => { hideCard(); then(); }, 'cta'))); }, 'review');
  }, 'answer')))); }, 'review');
}

// ================= 7-3: OpenShift =================
function osCfg() { const o = S.os; return { route: o.route || undefined, policy: o.select && o.select !== 'none' ? { select: o.select, from: o.from, port: +o.port } : undefined }; }
function openshiftPanel(box) {
  const o = S.os, so = (k, v) => { o[k] = v; renderRight(); };
  box.append(h('h3', { text: `${NAMES.ocpShort}: project city-app` }), h('p', { class: 'hint', text: 'Pods: web (app=web, port 8080), db (app=db, PostgreSQL on 5432), printer (app=printer). Services web and db front them.' }));
  const g = h('div', { class: 'group' }, h('h4', { text: 'Route' }));
  g.append(valueInput('Route to Service', o.route, shuffled(['web', 'db'], 'r'), (v) => so('route', v)));
  const p = h('div', { class: 'group' }, h('h4', { text: 'NetworkPolicy' }));
  p.append(valueInput('Selects pods', o.select, shuffled(['db', 'web', 'all', 'none'], 's'), (v) => so('select', v)), valueInput('Allow ingress from pods', o.from, shuffled(['web', 'printer', 'any'], 'f'), (v) => so('from', v)), valueInput('On TCP port', o.port, shuffled(['5432', '8080', '443'], 'p'), (v) => so('port', v), 'num'));
  box.append(g, p);
  const lbl = (x) => (x === 'all' ? '{}' : `\n      matchLabels:\n        app: ${x}`);
  const yaml = `${o.route ? `apiVersion: route.openshift.io/v1\nkind: Route\nmetadata:\n  name: city\nspec:\n  host: city.lumenbay.example\n  to:\n    kind: Service\n    name: ${o.route}\n  tls:\n    termination: edge\n---\n` : ''}${o.select && o.select !== 'none' ? `apiVersion: networking.k8s.io/v1\nkind: NetworkPolicy\nmetadata:\n  name: db-access\nspec:\n  podSelector:${o.select === 'all' ? ' {}' : `\n    matchLabels:\n      app: ${o.select}`}\n  ingress:\n  - from:\n    - podSelector:${o.from === 'any' ? ' {}' : lbl(o.from || '<app>').replace(/\n {6}/g, '\n        ')}\n    ports:\n    - protocol: TCP\n      port: ${o.port || '<port>'}` : '# no NetworkPolicy yet'}`;
  box.append(h('pre', { class: 'cmd yaml', 'aria-label': 'The YAML you’re applying', text: yaml }));
}
async function runOpenshiftUI() {
  busy = true; S.runs++;
  const gone = runGuard();
  const res = openshiftRun(osCfg());
  S.results = { results: res.results.map((r) => ({ id: r.id, ok: r.ok, fail: r.ok ? null : { why: r.expect === 'blocked' ? `${r.text.replace(' must NOT', '')} got through: ${r.why}` : r.why, layer: 'os' } })) };
  const from = { o1: 'internet', o2: 'web', o3: 'printer', o4: 'internet' }, to = { o1: 'web', o2: 'db', o3: 'db', o4: 'db' };
  await Promise.all(res.results.map((r, i) => new Promise((done) => setTimeout(() => (gone() ? done() : scene.clusterPacket(from[r.id], to[r.id], r.reached, done)), motionPaused ? 0 : i * 300))));
  if (gone()) return;
  busy = false; renderTickets();
  const bad = S.results.results.find((r) => !r.ok);
  if (bad) { S.fails++; addStatic(6); sfx.fail(); return whyCard(bad, { text: res.results.find((r) => r.id === bad.id).text }); }
  sfx.ok(); levelDone();
}

// ================= the Gate: 8-1 and 8-2 =================
function fwCmds(fw) {
  const L = [];
  for (const k of fw.services) L.push(k === 'rtp' ? 'firewall-cmd --zone=public --add-port=5004/udp' : `firewall-cmd --zone=public --add-service=${k}`);
  for (const r of fw.rich) if (r.source && r.action) L.push(`firewall-cmd --zone=public --add-rich-rule='rule family="ipv4" source address="${r.source}"${r.service && r.service !== 'any' ? ` service name="${r.service}"` : ''} ${r.action}'`);
  return L.join('\n') || '# the zone allows nothing yet';
}
function gatePanel(box) {
  const L = S.level, fw = S.fw;
  box.append(h('h3', { text: 'The Gate · zone public' }));
  const g = h('fieldset', { class: 'group' }, h('legend', { text: 'Services the zone allows' }));
  for (const k of shuffled(L.serviceChoices, L.id)) {
    const s = SERVICES[k], id = 'gs' + k, cb = h('input', { type: 'checkbox', id, checked: fw.services.includes(k) });
    cb.onchange = () => { fw.services = cb.checked ? [...new Set([...fw.services, k])] : fw.services.filter((x) => x !== k); S.results = null; renderRight(); renderTickets(); };
    g.append(h('label', { class: 'check', for: id }, cb, engineer() ? s.name : `${s.name} · ${s.proto.toUpperCase()} ${s.port}`));
  }
  box.append(g);
  if (L.richChoices) {
    const r = h('div', { class: 'group' }, h('h4', { text: 'Rich rules' }));
    fw.rich.forEach((rule, i) => r.append(h('div', { class: 'route' },
      valueInput('Source', rule.source, shuffled(L.richChoices.source, 'src' + i), (v) => { rule.source = v; renderRight(); }),
      valueInput('Service', rule.service, shuffled(L.richChoices.service, 'svc' + i), (v) => { rule.service = v; renderRight(); }),
      valueInput('Action', rule.action, shuffled(L.richChoices.action, 'act' + i), (v) => { rule.action = v; renderRight(); }),
      btn('Remove', () => { fw.rich.splice(i, 1); renderRight(); }, 'link', { 'aria-label': `Remove rule ${i + 1}` }))));
    if (fw.rich.length < 4) r.append(btn('+ Add a rich rule', () => { fw.rich.push({ source: '', service: '', action: '' }); renderRight(); }, 'chip'));
    box.append(r);
  }
  box.append(h('pre', { class: 'cmd', 'aria-label': 'The same rules as firewall-cmd commands', text: fwCmds(fw) }));
}
function gateItems() {
  const L = S.level, out = [];
  if (L.live) {
    const lv = S.liveState;
    out.push(h('li', { class: 'health' }, h('span', { text: `Gate health ${lv ? Math.max(0, Math.round(lv.health)) : 100}%` }), h('span', { class: 'bar', style: `--v:${lv ? Math.max(0, lv.health) : 100}%` })));
    out.push(h('li', { class: 'tk wait' }, h('span', { class: 'tt', text: lv ? `Wave ${Math.min(lv.wi + 1, 3)} of 3${S.liveOn ? ' · under attack' : ''}` : 'Three waves until sunrise' })));
    return out;
  }
  const need = L.id === '8-1' ? ['Customers reach the city website (http and https)', 'People look up lumenbay.example names (public DNS)', 'Fans watch the stadium stream', 'Every other kind of traffic is rejected'] : ['The public services keep working', 'The night crew logs in with ssh from 198.51.100.0/24', 'Nobody else gets ssh', '203.0.113.66 is dropped, even on the website'];
  const r = S.results;
  for (const t of need) out.push(h('li', { class: 'tk ' + (!r ? 'wait' : r.ok ? 'ok' : 'wait') }, h('span', { class: 'st', text: !r ? '○' : r.ok ? '✓' : '○', 'aria-hidden': 'true' }), h('span', { class: 'tt', text: t })));
  if (r && !r.ok) out.push(h('li', { class: 'tk bad' }, h('span', { class: 'st', text: '✗', 'aria-hidden': 'true' }), h('span', { class: 'tt', text: `${r.bad.length} packet${r.bad.length === 1 ? '' : 's'} handled wrong` }), h('button', { type: 'button', class: 'whyb', onclick: () => gateWhy(r) }, 'Why?')));
  return out;
}
const fwCfg = () => ({ services: S.fw.services, rich: S.fw.rich.filter((r) => r.source && r.action && r.service) });
async function runGateUI() {
  const L = S.level; busy = true; S.runs++;
  const gone = runGuard();
  const res = gateEvaluate(L, fwCfg()); S.results = res;
  S.events = [];
  const shown = res.all.slice(0, 28);
  await Promise.all(shown.map((p, i) => new Promise((done) => setTimeout(() => {
    if (gone()) return done();
    S.events.push({ text: `${p.src} → ${p.proto.toUpperCase()} ${p.port}, ${p.label}: ${p.v.pass ? 'accepted' : 'stopped'} (${p.v.by})`, cls: p.v.pass === p.legit ? (p.v.pass ? 'ok' : '') : 'bad' }); renderEvents();
    scene.gatePacket(p.v.pass, p.legit, done);
  }, motionPaused ? 0 : i * 160))));
  if (gone()) return;
  busy = false; renderTickets();
  if (!res.ok) { S.fails++; addStatic(6); sfx.fail(); return gateWhy(res); }
  scene.gateState('safe'); sfx.ok(); levelDone();
}
function gateWhy(res) {
  const kinds = []; for (const p of res.bad) if (!kinds.some((k) => k.kind === p.kind)) kinds.push(p);
  const first = kinds[0];
  const line = (p) => p.legit ? `${cap(p.label)} (${p.proto.toUpperCase()} ${p.port} from ${p.src}) was stopped: ${p.v.by}. The city needs this traffic.` : `${cap(p.label)} (${p.proto.toUpperCase()} ${p.port} from ${p.src}) got in: ${p.v.by}. It must be stopped.`;
  showCard((c) => { c.classList.add('why');
    c.append(kicker(`Run ${S.runs} · The Gate`), title2(first.legit ? '✗ Real customers were turned away' : '✗ Hostile traffic got in'),
      h('ul', { class: 'big' }, ...kinds.slice(0, 3).map((p) => h('li', { text: line(p) }))),
      h('div', { class: 'tocheck' }, h('b', { text: 'What to check: ' }), first.legit ? 'Which service and port does this traffic use? Allow it in the zone.' : first.v.by.startsWith('rich') ? 'Drop rules are checked before accept rules; an accept for a whole network lets every address in it through.' : 'Every service you allow is open to the whole internet. Allow only what the city serves; use a rich rule to allow one network.'),
      factBox(S.level.id === '8-2' ? 'rich' : 'firewalld'), h('p', { class: 'static', text: `Static gained a foothold: ${Math.round(S.static)}%.` }),
      h('div', { class: 'btns' }, btn('Fix it', () => { hideCard(); if (S.static >= 100) endScreen('lost'); }, 'cta')));
  }, 'why');
}

// ================= 8-3: the live finale =================
function edaYaml(e) {
  const C = Object.fromEntries(S.level.edaChoices.condition), A = Object.fromEntries(S.level.edaChoices.action);
  return `- name: Gate defence\n  hosts: all\n  sources:\n    - name: Gate firewall log\n      ansible.eda.webhook:\n        port: 5000\n  rules:\n    - name: React at the Gate\n      condition: ${e.condition ? C[e.condition] : '<condition>'}\n      action:\n        ${e.action ? A[e.action].replace(': ', ':\n          name: ') : '<action>'}`;
}
function livePanel(box) {
  const L = S.level, e = S.eda;
  box.append(h('h3', { text: `${NAMES.eda} rulebook` }), h('p', { class: 'hint', text: 'The Gate’s log sends an event for each source that scans three closed ports (type port_scan, with its src). A rule can act on it.' }));
  const g = h('div', { class: 'group' });
  const sel = (k, list, label) => { const s = h('select', { id: 'eda' + k }, h('option', { value: '', text: '— choose —' }), ...shuffled(list, k).map(([v, t]) => h('option', { value: v, text: t, selected: e[k] === v }))); s.onchange = () => { e[k] = s.value; renderRight(); }; return h('label', { class: 'field', for: 'eda' + k }, h('span', { text: label }), s); };
  g.append(sel('condition', L.edaChoices.condition, 'Condition'), sel('action', L.edaChoices.action, 'Action'),
    btn(`Rulebook: ${e.on ? 'running' : 'off'}`, () => { if (!e.on && !(e.condition && e.action)) return flashMsg('Choose a condition and an action first.'); e.on = !e.on; say(e.on ? 'Rulebook running' : 'Rulebook off'); renderRight(); }, e.on ? 'chip on' : 'chip', { 'aria-pressed': String(e.on) }));
  box.append(g, h('pre', { class: 'cmd yaml', 'aria-label': 'The rulebook', text: edaYaml(e) }));
  const lv = S.liveState;
  const scans = lv ? lv.alerts.filter((a) => !a.blocked).slice(-6).reverse() : [];
  box.append(h('h4', { text: 'Scanners seen (block by hand)' }));
  if (!scans.length) box.append(h('p', { class: 'hint', text: S.liveOn ? 'None waiting.' : 'Start a wave. Each scan shows here with a Block button; a hand block takes a second, and you need two seconds between blocks.' }));
  else box.append(h('ul', { class: 'scans' }, ...scans.map((a) => h('li', {}, h('span', { text: `${a.src} scanned` }), btn('Block', () => manualBlock(a), 'chip danger', { 'aria-label': `Block ${a.src}` })))));
}
function startWave() {
  if (S.liveOn) return;
  const L = S.level;
  if (!S.liveState) S.liveState = { wi: 0, health: 100, alerts: [] };
  const lv = S.liveState;
  if (lv.wi >= L.waves.length) return;
  const events = liveTimeline(L, lv.wi);
  Object.assign(lv, { t: 0, idx: 0, events, fw: firewallFrom(fwCfgLive()), pending: [], scans: {}, lastManual: -9, alerts: [], end: events[events.length - 1].t + 1.5 });
  S.liveOn = true; S.runs++; music.retune(8); sfx.alarm(); say(`Wave ${lv.wi + 1} of 3`);
  S.events = [{ text: `Wave ${lv.wi + 1}: here they come.`, cls: 'bad' }];
  renderLevel(); liveLoop.last = performance.now(); requestAnimationFrame(liveLoop);
}
const fwCfgLive = () => ({ services: S.level.preset.services, rich: S.level.preset.rich });
function manualBlock(a) {
  const lv = S.liveState; if (!lv || !S.liveOn) return;
  if (lv.t - lv.lastManual < 2) { flashMsg(`Still blocking the last one: ${Math.ceil(2 - (lv.t - lv.lastManual))} s.`); return; }
  lv.lastManual = lv.t; a.blocked = true; lv.pending.push({ at: lv.t + 1, src: a.src }); lv.pending.sort((x, y) => x.at - y.at); sfx.block();
  S.events.push({ text: `You blocked ${a.src} by hand.` }); renderEvents(); renderRight();
}
function liveLoop(now) {
  if (!S || !S.liveOn) return;
  const lv = S.liveState, L = S.level;
  const paused = !$('screen').hidden;
  const dt = Math.min(0.1, (now - liveLoop.last) / 1000); liveLoop.last = now;
  if (!paused) {
    lv.t += dt;
    let changed = false;
    while (lv.idx < lv.events.length && lv.events[lv.idx].t <= lv.t) {
      const p = lv.events[lv.idx++];
      while (lv.pending.length && lv.pending[0].at <= p.t) { const b = lv.pending.shift().src; if (!lv.fw.blocked.includes(b)) { lv.fw.blocked.push(b); S.events.push({ text: `${b} is blocked at the Gate.`, cls: 'ok' }); } }
      const v = gateVerdict(lv.fw, p), e = S.eda.on ? S.eda : null;
      if (p.scan && !v.pass) { lv.scans[p.src] = (lv.scans[p.src] || 0) + 1; if (lv.scans[p.src] === 3) {
        lv.alerts.push({ src: p.src, t: p.t }); S.events.push({ text: `Event: port_scan from ${p.src}.`, cls: 'bad' }); changed = true;
        if (e && e.condition === 'scan' && e.action === 'block') { lv.pending.push({ at: p.t + 0.5, src: p.src }); lv.alerts[lv.alerts.length - 1].blocked = true; S.events.push({ text: `Rulebook matched: blocking ${p.src}.`, cls: 'ok' }); }
        else if (e && e.condition === 'scan' && e.action === 'restart') S.events.push({ text: 'Rulebook matched: restarting the web server. The scanner is still out there.' });
        else if (e && e.condition === 'scan' && e.action === 'debug') S.events.push({ text: 'Rulebook matched: printed the event. Nothing was blocked.' }); } }
      if (e && e.action === 'block' && e.condition === 'https' && p.port === 443 && v.pass) lv.pending.push({ at: p.t + 0.5, src: p.src });
      if (e && e.action === 'block' && e.condition === 'one' && p.src === '203.0.113.9') lv.pending.push({ at: p.t + 0.5, src: p.src });
      lv.pending.sort((a, b) => a.at - b.at);
      if (v.pass && !p.legit) { lv.health -= p.attack ? HIT.attack : HIT.hostile; sfx.hit(); S.events.push({ text: `${p.src} got through on ${p.proto.toUpperCase()} ${p.port}: ${p.label}.`, cls: 'bad' }); changed = true; }
      if (!v.pass && p.legit) { lv.health -= HIT.legitBlocked; S.events.push({ text: `A customer from ${p.src} was blocked: ${p.label}.`, cls: 'bad' }); changed = true; }
      if (!p.scan && (Math.random() < 0.5 || p.attack)) scene.gatePacket(v.pass, p.legit);
    }
    if (changed) { renderTickets(); renderEvents(); renderRight(); }
    if (lv.health <= 0) { S.liveOn = false; renderLevel(); return endScreen('lost'); }
    if (lv.idx >= lv.events.length && lv.t >= lv.end) {
      S.liveOn = false; lv.wi++;
      if (lv.wi >= L.waves.length) { S.score += Math.round(lv.health * 10); scene.gateState('safe'); renderLevel(); return levelDone(); }
      renderLevel();
      return showCard((c) => { c.classList.add('side'); c.append(kicker(`Wave ${lv.wi} held`), title2(`Gate health ${Math.round(lv.health)}%`),
        h('blockquote', { class: 'radio', text: lv.wi === 1 ? 'Marlo: One scanner, and you got it. The next wave has three. Then it’s every address they’ve got: no one blocks that fast by hand. Look at the rulebook.' : 'Marlo: This is it. Fourteen scanners, one after another. If a rule isn’t blocking them for you, it’s over.' }),
        h('div', { class: 'btns' }, btn('Ready', () => hideCard(), 'cta'))); }, 'wave');
    }
  }
  requestAnimationFrame(liveLoop);
}

// ================= Night Shift (endless) =================
const SHIFT = LEVELS.filter((l) => l.twist && !l.kind);
function startShift() { newRun('shift'); S.static = 0; S.list = []; shiftNext(); }
function shiftNext() {
  const L = SHIFT[Math.floor(Math.random() * SHIFT.length)];
  S.list.push(L.id); startLevel(S.list.length - 1);
  for (const a of L.solution) apply(S.net, L, a);
  L.twist.apply(S.net); S.twist = 1;
  scene.showDistrict(L, S.net, L.hour); scene.syncLinks(S.net, {}); renderLevel(); levelTags();
  S.shiftEnds = performance.now() + 120000;
  say(`Incident ${S.list.length}: ${L.twist.radio}`);
}

// ================= the end screen =================
function endScreen(how) {
  busy = false; S.liveOn = false; music.stop();
  const won = how === 'won', lost = how === 'lost';
  if (won) { store.won = true; S.won = true; }
  if (S.kind === 'story' && (won || lost)) { store.progress = won ? null : store.progress; save(); }
  setView('city'); scene.showCity({ lit: [...new Set([...progressHours(), ...S.hoursDone])], won }); cityTags();
  if (won) sfx.win();
  const learned = HOURS.filter((hr) => S.hoursDone.has(hr.n) || (won && hr.n === 8));
  const touched = HOURS.filter((hr) => S.hoursTouched.has(hr.n) && !learned.includes(hr));
  const nextHour = HOURS.find((hr) => !S.hoursDone.has(hr.n));
  const head = won ? 'Sunrise over Lumen Bay' : lost ? (S.level && S.level.live ? 'The Gate fell' : 'Static took the city') : how === 'quit' ? 'Shift ended early' : 'Shift complete';
  const lead = won ? 'The Gate held. The city is lit, the uplink is safe, and the rulebook keeps watch while you sleep.' : lost ? (S.level && S.level.live ? 'Static got through faster than the Gate could block it. Hand blocks can’t keep up with hundreds of addresses: a rule that reacts to each scan can.' : 'Too many failed runs let Static dig in. Every failure card says where it broke and why: that’s the way back.') : how === 'done' ? 'You brought the district back.' : 'Here’s what you covered tonight.';
  const scoreable = S.kind !== 'practice' && S.score > 0;
  showCard((c) => { c.classList.add('end');
    c.append(kicker(`${won ? '6 a.m.' : HOURS[(S.level ? S.level.hour : 1) - 1].time} · ${S.score.toLocaleString()} points`), title2(head), h('p', { class: 'lede', text: lead }));
    if (learned.length) c.append(h('h3', { text: 'You can now:' }), h('ul', {}, ...learned.flatMap((hr) => hr.canNow.map((t) => h('li', { text: t })))));
    if (touched.length) c.append(h('h3', { text: 'You started on:' }), h('ul', {}, ...touched.map((hr) => h('li', { text: `${hr.name}: ${hr.learn[0]}` }))));
    if (!learned.length && !touched.length) c.append(h('p', { text: `Tonight you’d learn to ${HOURS[0].learn[0]}, and more.` }));
    if (S.misses.length) c.append(h('h3', { text: 'Worth another look' }), h('ul', { class: 'misses' }, ...S.misses.map((m) => { const q = REVIEW[m.id]; return h('li', {}, h('b', { text: q.q }), h('span', { text: ` Answer: ${q.options[q.answer]}. ` }), q.why); })));
    c.append(h('h3', { text: 'Next step' }), h('p', { text: won ? (engineer() ? 'Try Night Shift: endless incidents, two minutes each.' : 'Play again in Engineer mode, where you type every value.') : nextHour ? `Next: ${nextHour.name}: ${nextHour.topic}.` : 'Replay any hour from the city map.' }));
    const docs = h('ul', { class: 'docs' }, ...NEXT.map(([l, u]) => h('li', {}, docLink(l, u), booth ? h('span', { class: 'qr' }, qrSvg(u)) : null)));
    c.append(docs);
    const btns = h('div', { class: 'btns' });
    if (scoreable && !S.saved) btns.append(btn('Add my score', () => nameEntry(how), 'cta'));
    if (lost && S.kind === 'story' && S.level) btns.append(btn(S.level.live ? 'Try the finale again' : 'Try this hour again', () => { const live = S.level.live, i = live ? S.levelIdx : S.list.indexOf(levelsOfHour(S.level.hour)[0].id), from = live ? S.levelStart : S.hourStart; if (from) S.score = from.score; S.saved = false; S.static = 50; S.liveState = null; startLevel(Math.max(0, i)); }, scoreable && !S.saved ? 'sec' : 'cta'));
    btns.append(btn('Main menu', title, scoreable && !S.saved || lost ? 'sec' : 'cta'), btn('Field guide', () => fieldGuide(() => endScreen(how))));
    c.append(btns);
  }, 'end');
}
function nameEntry(how) {
  showCard((c) => {
    const inp = h('input', { type: 'text', maxlength: 16, 'aria-label': 'Your name or initials', autocomplete: 'off', value: booth ? '' : (store.lastName || '') });
    inp.oninput = () => { const v = inp.value.replace(/[^\p{L}\p{N} ._'-]/gu, ''); if (v !== inp.value) inp.value = v; };
    const done = () => { const name = inp.value.replace(/[^\p{L}\p{N} ._'-]/gu, '').trim().slice(0, 16) || 'Engineer'; if (!booth) store.lastName = name; const e = { id: Date.now().toString(36), name, score: S.score, date: today(), won: how === 'won', hour: S.level ? S.level.hour : 1, mode: engineer() ? 'Engineer' : 'Apprentice' };
      if (S.kind === 'booth') store.boothBoard = [...(store.boothBoard || []), e].slice(-2000); else store.board = [...(store.board || []), e].sort((x, y) => y.score - x.score).slice(0, 100);
      S.saved = true; save(); board(e.id, () => endScreen(how)); };
    inp.onkeydown = (e) => { if (e.key === 'Enter') done(); };
    c.append(kicker(`${S.score.toLocaleString()} points`), title2('Your name for the board'), h('p', { class: 'hint', text: 'Use initials or a nickname: no real names needed. Scores stay on this device.' }), inp);
    if (booth) c.append(keyboard(inp, done));
    c.append(h('div', { class: 'btns' }, btn('Save', done, 'cta'), btn('Skip', () => endScreen(how))));
  }, 'name');
}
function keyboard(inp, done) {
  const k = h('div', { class: 'osk', role: 'group', 'aria-label': 'On-screen keyboard' });
  const put = (ch) => { if (inp.value.length < 16) inp.value += ch; };
  for (const ch of '1234567890QWERTYUIOPASDFGHJKL-ZXCVBNM._') k.append(btn(ch, () => put(ch), 'key'));
  k.append(btn('Space', () => put(' '), 'key wide'), btn('⌫', () => { inp.value = inp.value.slice(0, -1); }, 'key', { 'aria-label': 'Delete' }), btn('Done', done, 'key wide'));
  return k;
}
function boardTable(list, highlight, withDate) {
  if (!list.length) return h('p', { text: 'No scores yet. Play a shift and add yours.' });
  return h('table', { class: 'board' }, h('thead', {}, h('tr', {}, ...['#', 'Name', 'Score', 'Reached', ...(withDate ? ['Date'] : [])].map((t) => h('th', { text: t })))),
    h('tbody', {}, ...list.map((e, i) => h('tr', { class: e.id === highlight ? 'me' : '' }, h('td', { text: String(i + 1) }), h('td', { text: e.name }), h('td', { class: 'n', text: e.score.toLocaleString() }), h('td', { text: `${e.won ? 'Sunrise ✓' : HOURS[(e.hour || 1) - 1].name}${e.mode === 'Engineer' ? ' · Eng.' : ''}` }), ...(withDate ? [h('td', { text: e.date })] : [])))));
}
const todayList = () => (store.boothBoard || []).filter((e) => e.date === today()).sort((a, b) => b.score - a.score).slice(0, 10);
function board(highlight, back) {
  showCard((c) => {
    if (booth) { c.append(kicker(`Today · ${today()}`), title2('Tonight’s best engineers'), boardTable(todayList(), highlight, false), h('div', { class: 'btns' }, btn('Done', back || title, 'cta'))); return; }
    const list = (store.board || []).slice().sort((a, b) => b.score - a.score).slice(0, 20);
    c.append(kicker('Leaderboard'), title2('Best night shifts'), boardTable(list, highlight, true), h('p', { class: 'hint', text: 'Saved in this browser only.' }),
      h('div', { class: 'btns' }, btn('Back', back || title, 'cta'), (store.board || []).length ? btn('Export scores', () => exportScores()) : null));
  }, 'board');
}
function exportScores(scores = store.board || [], name = 'gatekeeper-scores.json') {
  const blob = new Blob([JSON.stringify({ game: 'gatekeeper-lumen-bay', exported: new Date().toISOString(), booth, scores }, null, 2)], { type: 'application/json' });
  const a = h('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove();
}

// ================= menu, quit =================
function escape() {
  if (!$('screen').hidden) {
    if (cardKind === 'menu') return hideCard();
    if (cardKind === 'why') return $('card').querySelector('.cta').click();
    if (['title', 'end', 'name'].includes(cardKind)) return;
    if (cardKind === 'staff' || cardKind === 'pin') return staffClose();
    if (!S) return title();
    if (['guide', 'board', 'card', 'map'].includes(cardKind)) return S && S.level && !['end'].includes(cardKind) ? hideCard() : title();
    return;
  }
  if (S && S.level) return menu();
}
function menu() {
  showCard((c) => c.append(title2('Paused'),
    h('div', { class: 'btns col' }, btn('Resume', hideCard, 'cta'), btn('How to play', () => howTo(menu)), btn('Field guide', () => fieldGuide(menu, HOURS[S.level.hour - 1].facts)), btn('Sound', () => soundCard(menu)),
      btn('Restart this level', () => { const i = S.levelIdx; S.liveState = null; S.liveOn = false; startLevel(i); }), btn('Quit to main menu', () => quitAsk())),
    h('p', { class: 'keys', text: 'Esc resume · R run traffic · L light · M motion · O sound · Shift+O music' })), 'menu');
}
function quitAsk() {
  showCard((c) => c.append(title2('End this shift?'), h('p', { text: S.kind === 'story' ? 'Your progress is saved at the start of this level: Continue picks it up.' : 'This run ends.' }),
    h('div', { class: 'btns' }, btn('End the shift', () => endScreen('quit'), 'cta'), btn('Keep playing', menu))), 'menu');
}

// ================= booth mode and staff menu =================
function boothTitle() {
  showCard((c) => { c.classList.add('title', 'attract');
    c.append(logoHtml('big'), h('h1', { id: 'cardTitle', class: 'gk' }, 'GATEKEEPER', h('span', { text: 'Lumen Bay' })),
      h('p', { class: 'lede', text: 'The city is dark. Bring its network back and hold the Gate. Four quick hours: cables, addresses, ports and the firewall.' }),
      h('div', { class: 'btns' }, btn('Tap to start', startBooth, 'cta big')), h('p', { class: 'hint', text: 'About 6 minutes. Learn real networking as you play.' }));
  }, 'title');
}
function boothBoardCard() { showCard((c) => { c.classList.add('title', 'attract'); c.append(kicker(`Today · ${today()}`), title2('Tonight’s best engineers'), boardTable(todayList(), null, false), h('div', { class: 'btns' }, btn('Tap to start', startBooth, 'cta big'))); }, 'title'); }
let staffOpen = false, pinFails = 0, clearArmed = false, pinBuf = '', pinCtx = null;
const pinHash = (pin, salt) => { let x = 2166136261; for (let r = 0; r < 2000; r++) for (const ch of salt + pin + r) { x ^= ch.charCodeAt(0); x = Math.imul(x, 16777619) >>> 0; } return x.toString(16); };
function pinPad(head, help, onEnter, onCancel, err = '') {
  pinBuf = ''; pinCtx = { head, help, onEnter, onCancel };
  showCard((c) => { c.classList.add('staff');
    const locked = (store.pinLock || 0) > Date.now();
    c.append(kicker('Staff only'), title2(head), h('p', { text: help }), h('div', { class: 'pindots', role: 'img', 'aria-label': '0 of 4 digits' }, ...[0, 1, 2, 3].map(() => h('span'))),
      h('p', { class: 'err', role: 'alert', text: locked ? `Too many tries. Locked for ${Math.ceil((store.pinLock - Date.now()) / 1000)} seconds.` : err }),
      h('div', { class: 'pinpad' }, ...['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Clear', '0', '⌫'].map((k) => btn(k, () => pinKey(k), 'key', { disabled: locked, 'aria-label': k === '⌫' ? 'Delete' : null }))),
      h('div', { class: 'btns' }, btn('Cancel', onCancel)));
  }, 'pin');
}
function pinKey(k) {
  if (cardKind !== 'pin' || !pinCtx || (store.pinLock || 0) > Date.now()) return;
  if (k === '⌫' || k === 'Backspace') pinBuf = pinBuf.slice(0, -1); else if (k === 'Clear') pinBuf = ''; else if (/^[0-9]$/.test(k) && pinBuf.length < 4) pinBuf += k;
  document.querySelectorAll('.pindots span').forEach((d, i) => d.classList.toggle('on', i < pinBuf.length));
  document.querySelector('.pindots')?.setAttribute('aria-label', `${pinBuf.length} of 4 digits`);
  if (pinBuf.length === 4) { const ctx = pinCtx, p = pinBuf; pinBuf = ''; if (ctx.onEnter(p) === false) pinPad(ctx.head, ctx.help, ctx.onEnter, ctx.onCancel, (store.pinLock || 0) > Date.now() ? '' : `Wrong PIN. ${3 - pinFails} ${3 - pinFails === 1 ? 'try' : 'tries'} left.`); }
}
function staffClose() { clearArmed = false; staffOpen = false; hideCard(); if (!S || !S.level || !$('play').offsetParent) title(); }
function setPin(err = '') {
  pinPad('Choose a PIN', 'Pick 4 digits for the booth settings, and write them down: without the PIN, the only way back in is clearing this browser’s data for the game.', (p1) => {
    pinPad('Enter it again', 'Type the same 4 digits again.', (p2) => { if (p1 !== p2) { setPin('Those didn’t match. Try again.'); return true; } const salt = [...crypto.getRandomValues(new Uint8Array(8))].map((x) => x.toString(16).padStart(2, '0')).join(''); store.staffPin = { salt, hash: pinHash(p2, salt) }; save(); say('Staff PIN set'); staff(); return true; }, staff);
    return true; }, staff, err);
}
function staff() {
  if (store.staffPin && !staffOpen) return pinPad('Staff PIN', 'Enter the staff PIN to open the booth settings.', (pin) => {
    if (pinHash(pin, store.staffPin.salt) === store.staffPin.hash) { pinFails = 0; staffOpen = true; staff(); return true; }
    pinFails++; if (pinFails >= 3) { store.pinLock = Date.now() + 60000; save(); pinFails = 0; } return false; }, staffClose);
  staffOpen = true;
  const onoff = (v) => (v ? 'on' : 'off'), redo = () => staff();
  const all = store.boothBoard || [], todays = all.filter((e) => e.date === today());
  showCard((c) => { c.classList.add('staff'); c.append(kicker('Staff only'), title2('Booth settings'),
    h('h3', { text: 'Mode' }), h('div', { class: 'btns' }, btn(`Booth mode: ${onoff(booth)}`, () => { setBooth(!booth); redo(); }, booth ? 'cta' : 'sec')),
    h('h3', { text: 'Sound and look' }), h('div', { class: 'btns' }, btn(`Music: ${onoff(musicOn)}`, () => { toggleMusic(); redo(); }), btn(`Sound effects: ${onoff(sfxOn)}`, () => { toggleSfx(); redo(); }),
      btn(`Theme: ${theme}`, () => { setTheme(theme === 'dark' ? 'light' : 'dark'); redo(); }), btn(`Pause motion: ${onoff(motionPaused)}`, () => { setMotion(!motionPaused); redo(); }), btn('Volume', () => soundCard(staff))),
    h('h3', { text: 'Staff PIN' }), h('div', { class: 'btns' }, btn(store.staffPin ? 'Change the PIN' : 'Set a PIN', () => setPin()), store.staffPin ? btn('Remove the PIN', () => { delete store.staffPin; save(); say('Staff PIN removed'); redo(); }) : null),
    h('h3', { text: 'Hours' }), h('div', { class: 'btns' }, btn(`All hours unlocked: ${onoff(!!store.allHours)}`, () => { store.allHours = !store.allHours; save(); redo(); })),
    h('h3', { text: `Scores · ${todays.length} today, ${all.length} at this booth` }), h('div', { class: 'btns' },
      btn('Export today', () => exportScores(todays, `gatekeeper-booth-${today()}.json`)), btn('Export all', () => exportScores(all, 'gatekeeper-booth-all.json')),
      btn(clearArmed ? 'Press again to clear today' : 'Clear today’s board', () => { if (!clearArmed) { clearArmed = true; return redo(); } clearArmed = false; store.boothBoard = all.filter((e) => e.date !== today()); save(); redo(); })),
    h('div', { class: 'btns' }, btn('Close', staffClose, 'cta'))); }, 'staff');
}
function setBooth(on) { booth = on; store.booth = on; document.documentElement.dataset.booth = on ? 'on' : 'off'; musicOn = on ? store.boothMusic === true : store.music !== false; setAudio({ music: musicOn, booth: on }); save(); hud(); }
function toggleMusic() { musicOn = !musicOn; if (booth) store.boothMusic = musicOn; else store.music = musicOn; save(); setAudio({ music: musicOn }); if (musicOn && S && S.level) music.start(S.level.hour); hud(); say(`Music ${musicOn ? 'on' : 'off'}`); }
function toggleSfx() { sfxOn = !sfxOn; store.sfx = sfxOn; save(); setAudio({ sfx: sfxOn }); hud(); sfx.click(); say(`Sound effects ${sfxOn ? 'on' : 'off'}`); }

// ================= attract mode: the game plays itself =================
// After 20 s on the title with no input, a demo plays the first two Harbor levels the way a good player would:
// it picks each building, runs the right cable through the real controls, runs traffic and answers the case
// review, then goes back to the title. Any key, click, tap or gamepad button ends it at once, and that press
// does nothing else. While it runs nothing is saved (store.js) and it makes no sound.
// ?demo=1 starts it straight away and loops it (2 s of title between runs), for recording; &label=0 hides the label.
// After a real input with ?demo=1, looping resumes after the normal 20 s idle.
// With reduced motion or Pause motion on, it never starts by itself; ?demo=1 still works.
const DEMO_IDLE = 20000, DEMO_STOP = { demoStopped: true };
const demoLoop = params.get('demo') === '1', demoLabel = params.get('label') !== '0';
let demo = null, demoTouched = false, demoSwallow = 0;
function demoCanStart(now) {
  if (demo || S || cardKind !== 'title' || $('screen').hidden || document.hidden || staffOpen || now - cardSince < 2000) return false;
  if (demoLoop) return !demoTouched || now - lastInput > DEMO_IDLE;
  return !motionPaused && !reduce && now - lastInput > DEMO_IDLE;
}
async function startDemo() {
  const id = {};
  demo = { id, snap: JSON.stringify(store), audio: audioState() };
  setDemoActive(true); setAudio({ sfx: false, music: false });
  document.documentElement.dataset.demo = 'on'; $('demoTag').hidden = !demoLabel;
  try { await demoScript(id); } catch (e) { if (e !== DEMO_STOP) console.error(e); } finally { if (demo && demo.id === id) endDemo(); }
}
function endDemo() {
  const d = demo; if (!d) return;
  demo = null;
  // put back anything the run changed in memory (it wrote nothing to storage)
  for (const k of Object.keys(store)) delete store[k];
  Object.assign(store, JSON.parse(d.snap));
  setDemoActive(false); setAudio(d.audio);
  delete document.documentElement.dataset.demo; $('demoTag').hidden = true;
  lastInput = performance.now();
  title();
}
// one step of the script: wait, then stop if the demo was ended meanwhile
const demoWait = async (id, ms) => { await new Promise((r) => setTimeout(r, ms)); if (!demo || demo.id !== id) throw DEMO_STOP; };
async function demoUntil(id, ok, ms) { for (let t = 0; t < ms; t += 100) { if (ok()) return; await demoWait(id, 100); } throw DEMO_STOP; }
// press a control the way a player would: it lights up, then it's clicked
async function demoPress(id, el, ms = 500) {
  if (!el) throw DEMO_STOP;
  el.classList.add('demo-press'); el.focus({ preventScroll: true }); el.scrollIntoView({ block: 'nearest' });
  await demoWait(id, ms); el.classList.remove('demo-press'); el.click();
}
const demoCardBtn = (re) => [...$('card').querySelectorAll('button')].find((b) => re.test(b.textContent));
const demoInspectBtn = (sel, re) => [...$('inspect').querySelectorAll(sel)].find((b) => re.test(b.textContent));
async function demoCable(id, from, to, medium) {
  const toAll = demoInspectBtn('button.link', /All devices/); if (toAll) { await demoPress(id, toAll, 350); await demoWait(id, 250); }
  await demoPress(id, demoInspectBtn('button.dev', new RegExp(`^${S.net.nodes[from].name}$`)));
  await demoWait(id, 600);
  const sel = $('inspect').querySelector('select[aria-label^="Connect"]'); if (!sel) throw DEMO_STOP;
  sel.classList.add('demo-press'); sel.focus({ preventScroll: true }); await demoWait(id, 500);
  sel.value = to; sel.dispatchEvent(new Event('change')); sel.classList.remove('demo-press');
  await demoWait(id, 500);
  await demoPress(id, demoInspectBtn('.media button', medium));
  await demoWait(id, 600);
}
async function demoReview(id) {
  await demoWait(id, 2200); await demoPress(id, demoCardBtn(/Case review/));
  const q = REVIEW[S.level.review[0]], right = q.options[q.answer];
  await demoWait(id, 1800); await demoPress(id, [...$('card').querySelectorAll('.answer')].find((b) => b.textContent.endsWith(right)), 700);
  await demoWait(id, 2200);
}
async function demoScript(id) {
  newRun('demo'); S.queue = []; S.list = ['1-1', '1-2'];
  hourIntro(1, () => startLevel(0));
  await demoWait(id, 2400); await demoPress(id, demoCardBtn(/^Go$/));
  await demoWait(id, 1000);
  // 1-1: copper from the Customs gate and the Pier office to the Harbor switch
  await demoCable(id, 'customs', 'SW', /Copper/); await demoCable(id, 'pier', 'SW', /Copper/);
  await demoPress(id, $('bRun')); await demoUntil(id, () => !busy && cardKind === 'levelEnd', 20000);
  await demoReview(id);
  await demoPress(id, demoCardBtn(/^Next$/)); await demoUntil(id, () => S.level && S.level.id === '1-2' && $('screen').hidden, 3000);
  await demoWait(id, 1000);
  // 1-2: the crane room is past copper's 100 m, so fiber; the warehouse is close, so cheap copper
  await demoCable(id, 'crane', 'SW', /Fiber/); await demoCable(id, 'ware', 'SW', /Copper/);
  await demoPress(id, $('bRun')); await demoUntil(id, () => !busy && cardKind === 'levelEnd', 20000);
  await demoReview(id);
}
// The input that ends a demo is swallowed, and so is the rest of that press, so it never starts a game or
// presses a button on the title: a key until it is released (its repeats too), a click or tap for a second
// (its mouseup, touchend and click).
let demoKey = null;
function demoInput(e) {
  if (!e.isTrusted) return;
  const key = e.type === 'keydown' || e.type === 'keyup', down = ['keydown', 'pointerdown', 'mousedown', 'touchstart', 'wheel'].includes(e.type);
  const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
  if (demo && down) { stop(); demoTouched = true; if (key) demoKey = e.code; else demoSwallow = performance.now() + 1000; endDemo(); return; }
  if (key && demoKey) { if (e.code === demoKey) { stop(); if (e.type === 'keyup') demoKey = null; return; } }
  else if (!key && demoSwallow > performance.now()) { stop(); if (e.type === 'click') demoSwallow = 0; return; }
  if (down) demoTouched = true;
}
for (const ev of ['keydown', 'keyup', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'click', 'contextmenu', 'wheel']) addEventListener(ev, demoInput, { capture: true, passive: false });

// ================= inputs =================
$('bMenu').onclick = () => { sfx.click(); if (S && S.level && $('screen').hidden) menu(); else escape(); };
$('bTheme').onclick = () => setTheme(theme === 'dark' ? 'light' : 'dark');
$('bSound').onclick = toggleSfx; $('bMusic').onclick = toggleMusic; $('bMotion').onclick = () => setMotion(!motionPaused);
$('bRun').onclick = () => runTraffic();
addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.altKey && e.key.toLowerCase() === 's') { e.preventDefault(); staff(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key, lk = k.toLowerCase();
  if (cardKind === 'pin' && !$('screen').hidden && (/^[0-9]$/.test(k) || k === 'Backspace')) { e.preventDefault(); pinKey(k); return; }
  const typing = e.target && (e.target.tagName === 'INPUT' && e.target.type !== 'checkbox' && e.target.type !== 'range' || e.target.tagName === 'SELECT' && k !== 'Escape');
  if (k === 'Escape') { e.preventDefault(); escape(); return; }
  if (typing) return;
  if (booth && cardKind === 'title' && !$('screen').hidden && !['Tab', 'Enter', ' '].includes(k)) { e.preventDefault(); startBooth(); return; }
  if (!booth && lk === 'l') return setTheme(theme === 'dark' ? 'light' : 'dark');
  if (!booth && lk === 'm') return setMotion(!motionPaused);
  if (!booth && lk === 'o') return e.shiftKey ? toggleMusic() : toggleSfx();
  if (lk === 'r' && $('screen').hidden && S && S.level) { e.preventDefault(); runTraffic(); }
});
// Tab and Shift+Tab stay inside an open card (it's a modal dialog)
addEventListener('keydown', (e) => {
  if (e.key !== 'Tab' || $('screen').hidden) return;
  const f = [...$('card').querySelectorAll('button:not([disabled]), input, select, a[href]')].filter((x) => x.offsetParent !== null);
  if (!f.length) return;
  const i = f.indexOf(document.activeElement), first = f[0], last = f[f.length - 1];
  if (i < 0) { e.preventDefault(); (e.shiftKey ? last : first).focus(); } else if (e.shiftKey && i === 0) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); first.focus(); }
}, true);
$('screen').addEventListener('click', (e) => { if (booth && cardKind === 'title' && !e.target.closest('button')) startBooth(); });
let holdT = null;
addEventListener('pointerdown', (e) => { clearTimeout(holdT); if (e.clientX < 110 && e.clientY < 70) holdT = setTimeout(staff, 3000); }, { capture: true });
for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, () => clearTimeout(holdT), { capture: true });
let lastInput = performance.now();
const poke = () => { lastInput = performance.now(); if (!$('idle').hidden) $('idle').hidden = true; };
for (const ev of ['keydown', 'pointerdown', 'wheel']) addEventListener(ev, poke, { capture: true, passive: true });
function boothTick(now) {
  if (!booth || demo) return;
  if (cardKind === 'title' && !S) { if (now - cardSince > 12000) { if ($('card').querySelector('table, .board') || ($('cardTitle') && $('cardTitle').textContent === 'Tonight’s best engineers')) boothTitle(); else boothBoardCard(); } return; }
  if (cardKind === 'staff' || cardKind === 'pin') return;
  const idle = (now - lastInput) / 1000;
  if (idle > 55) { $('idle').hidden = true; lastInput = now; title(); return; }
  if (idle > 45) { $('idle').hidden = false; const t = `Going back to the start in ${Math.ceil(55 - idle)}`; if ($('idleTxt').textContent !== t) $('idleTxt').textContent = t; }
}
let padPrev = {};
function pollPad() {
  let pads = []; try { pads = navigator.getGamepads ? navigator.getGamepads() : []; } catch {}
  const p = pads && [...pads].find(Boolean); if (!p) return;
  const now = { l: p.buttons[14]?.pressed || p.axes[0] < -0.6, r: p.buttons[15]?.pressed || p.axes[0] > 0.6, d: p.buttons[13]?.pressed || p.axes[1] > 0.6, u: p.buttons[12]?.pressed || p.axes[1] < -0.6, a: p.buttons[0]?.pressed, y: p.buttons[3]?.pressed, start: p.buttons[9]?.pressed };
  if (demo) { const fresh = Object.keys(now).some((k) => now[k] && !padPrev[k]); padPrev = now; if (fresh) { demoTouched = true; endDemo(); } return; }
  const move = (dir) => { const root = $('screen').hidden ? document.body : $('card'); const f = [...root.querySelectorAll('button:not([disabled]), select, input')].filter((x) => x.offsetParent !== null); if (!f.length) return; const i = f.indexOf(document.activeElement); f[(i + dir + f.length) % f.length].focus(); };
  if ((now.d || now.r) && !(padPrev.d || padPrev.r)) move(1);
  if ((now.u || now.l) && !(padPrev.u || padPrev.l)) move(-1);
  if (now.a && !padPrev.a) { if (booth && cardKind === 'title' && !S) startBooth(); else if (document.activeElement && document.activeElement !== document.body) document.activeElement.click(); else ($('card').querySelector('.cta'))?.click(); }
  if (now.y && !padPrev.y && $('screen').hidden) runTraffic();
  if (now.start && !padPrev.start) escape();
  if (Object.values(now).some(Boolean)) poke();
  padPrev = now;
}
document.addEventListener('visibilitychange', () => { if (document.hidden && demo) return endDemo(); if (document.hidden && S && S.level && $('screen').hidden && !booth) menu(); });
function tick(now) {
  boothTick(now); pollPad();
  if (demoCanStart(now)) startDemo();
  if (S && S.kind === 'shift' && S.shiftEnds && $('screen').hidden) {
    const left = Math.max(0, Math.ceil((S.shiftEnds - now) / 1000)); $('hPlace').textContent = `Incident ${S.list.length} · ${left} s`;
    if (left <= 0) { S.shiftEnds = null; endScreen('done'); }
  }
  requestAnimationFrame(tick);
}

// Night Shift: a finished incident moves on to the next, failures are strikes.
const baseLevelDone = levelDone;
levelDone = function () {
  if (S && S.kind === 'shift') { S.streak++; S.score += 400 + S.streak * 100; hud(); sfx.win(); flashMsg(`Fixed. Streak ${S.streak}.`); return shiftNext(); }
  return baseLevelDone();
};
const baseAdd = addStatic;
addStatic = function (n) {
  if (S && S.kind === 'shift') { S.strikes++; if (S.strikes >= 3) setTimeout(() => endScreen('done'), 50); return; }
  return baseAdd(n);
};

// ================= start =================
const ok3d = scene.init($('scene'), { tags: $('tags'), onPick: (p) => { if (!S || !S.level) { if (p && p.type === 'district' && !S && cardKind !== 'title') return; return; } pick(p); }, paused: motionPaused });
if (!ok3d) document.body.classList.add('no3d');
scene.setTheme(theme === 'light');
const lg = logoHtml('hud'); if (lg) $('hudLogo').append(lg);
if (window.ResizeObserver) new ResizeObserver(() => scene.resize()).observe($('sceneWrap'));
hud(); title(); requestAnimationFrame(tick);

// For the automated tests: read-only views of the game, plus the same actions a player takes.
// Only a browser driven by automation (navigator.webdriver) gets them, so a player can't use them from the console.
if (navigator.webdriver) window.GK = {
  get S() { return S; }, LEVELS, HOURS, REVIEW, levelById,
  act: (a) => { const ok = act(a); if (ok) renderRight(); return ok; }, run: () => runTraffic(), startLevel: (id) => { if (!S) newRun('practice'); S.list = [id]; startLevel(0); },
  setPlay: (p) => { Object.assign(S.play, p); renderRight(); }, setOs: (o) => { Object.assign(S.os, o); renderRight(); }, setFw: (f) => { Object.assign(S.fw, f); renderRight(); }, setEda: (e) => { Object.assign(S.eda, e); renderRight(); },
  card: () => cardKind, busy: () => busy, gl: ok3d, QR, qrSvg, FACTS, NEXT,
  idle: (secs) => { lastInput = performance.now() - secs * 1000; }, demo: () => !!demo, setBooth, end: (how) => endScreen(how), title: () => title(), newRun: (k) => newRun(k),
};
