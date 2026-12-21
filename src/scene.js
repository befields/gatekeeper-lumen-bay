// The 3D world: the city map (eight districts around the Gate) and each level's close-up.
// three.js with moonlight shadows and bloom; everything that matters is also in the HTML panels.
import {
  WebGLRenderer, Scene, Color, FogExp2, PerspectiveCamera, HemisphereLight, DirectionalLight, PointLight, Mesh, Group,
  BoxGeometry, CylinderGeometry, SphereGeometry, TorusGeometry, ConeGeometry, CircleGeometry, PlaneGeometry, RingGeometry, TubeGeometry,
  MeshStandardMaterial, MeshBasicMaterial, LineDashedMaterial, PointsMaterial, BufferGeometry, BufferAttribute, Points, Line,
  CanvasTexture, RepeatWrapping, SRGBColorSpace, Vector2, Vector3, CatmullRomCurve3, QuadraticBezierCurve3, Raycaster, Clock,
  ACESFilmicToneMapping, PCFSoftShadowMap, AdditiveBlending, DoubleSide,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const U = 10; // metres per scene unit in a district close-up
let R = null; // renderer state; null when WebGL isn't available
export const gl = () => !!R;
const rnd = (seed) => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const plain = (color, extra = {}) => new MeshStandardMaterial({ color, roughness: 0.85, ...extra });

function windowTextures() {
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = 256; return c; };
  const c = mk(), e = mk(), x = c.getContext('2d'), y = e.getContext('2d'), r = rnd(42);
  x.fillStyle = '#3b4560'; x.fillRect(0, 0, 256, 256); y.fillStyle = '#000'; y.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 8; i++) for (let k = 0; k < 8; k++) {
    const px = k * 32 + 7, py = i * 32 + 8; x.fillStyle = '#121a2b'; x.fillRect(px, py, 18, 16);
    const on = r(); if (on > 0.3) { y.fillStyle = on > 0.85 ? '#ffe7b8' : on > 0.55 ? '#ffc97a' : '#c98a3c'; y.fillRect(px, py, 18, 16); }
  }
  const t = (cv) => { const tx = new CanvasTexture(cv); tx.wrapS = tx.wrapT = RepeatWrapping; tx.colorSpace = SRGBColorSpace; tx.anisotropy = 4; return tx; };
  return { cm: t(c), em: t(e) };
}
function building(w, h, d, mat) {
  const g = new BoxGeometry(w, h, d), uv = g.attributes.uv, faces = [[d, h], [d, h], [0, 0], [0, 0], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) { const i = f * 4 + v, [fw, fh] = faces[f]; if (!fw) { uv.setXY(i, 0.01, 0.01); continue; } uv.setXY(i, uv.getX(i) * fw * 0.22, uv.getY(i) * fh * 0.22); }
  const m = new Mesh(g, mat); m.castShadow = m.receiveShadow = true; m.position.y = h / 2; return m;
}

// ---------------- setup ----------------
export function init(canvas, opts) {
  let renderer;
  try { renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); } catch { return false; }
  if (!renderer.getContext()) return false;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFSoftShadowMap;
  renderer.toneMapping = ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  const scene = new Scene();
  scene.background = new Color(0x050a16); scene.fog = new FogExp2(0x050a16, 0.008);
  const camera = new PerspectiveCamera(40, 1, 0.1, 600);
  camera.position.set(0, 44, 58);
  const controls = new OrbitControls(camera, canvas);
  Object.assign(controls, { enableDamping: true, enablePan: false, minDistance: 10, maxDistance: 140, maxPolarAngle: Math.PI * 0.45, enableZoom: true, zoomSpeed: 0.6 });
  const hemi = new HemisphereLight(0x7f96d9, 0x101828, 0.85); scene.add(hemi);
  const moon = new DirectionalLight(0xb9ccff, 2.2); moon.position.set(-30, 50, -24); moon.castShadow = true; moon.shadow.mapSize.set(2048, 2048);
  Object.assign(moon.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 160 }); moon.shadow.bias = -0.002; moon.shadow.normalBias = 0.06; scene.add(moon);
  // stars and sea
  { const n = 1200, pos = new Float32Array(n * 3), r = rnd(9); for (let i = 0; i < n; i++) { const th = r() * Math.PI * 2, ph = r() * Math.PI * 0.45, rr = 220; pos.set([rr * Math.sin(ph) * Math.cos(th), rr * Math.cos(ph) + 8, rr * Math.sin(ph) * Math.sin(th)], i * 3); }
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(pos, 3)); scene.add(new Points(g, new PointsMaterial({ color: 0xcfd9ff, size: 0.7, fog: false }))); }
  const sea = new Mesh(new CircleGeometry(300, 64), new MeshStandardMaterial({ color: 0x07142a, roughness: 0.55, metalness: 0.25 })); sea.rotation.x = -Math.PI / 2; sea.receiveShadow = true; scene.add(sea);
  const composer = new EffectComposer(renderer); composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new Vector2(1, 1), 0.6, 0.5, 0.74); composer.addPass(bloom); composer.addPass(new OutputPass());
  R = { renderer, scene, camera, controls, composer, bloom, hemi, moon, sea, canvas, clock: new Clock(), TEX: windowTextures(), city: null, view: null, anims: [], packets: [], tags: opts.tags, onPick: opts.onPick, paused: !!opts.paused, light: false, goal: null, dawn: 0, dawnGoal: 0 };
  R.city = buildCity();
  scene.add(R.city.group);
  const ray = new Raycaster(); let down = null;
  canvas.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
  canvas.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) { down = null; return; } down = null;
    const r = canvas.getBoundingClientRect(); const p = new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(p, camera);
    const hits = ray.intersectObjects(scene.children, true);
    for (const h of hits) { let o = h.object; while (o && !o.userData.pick) o = o.parent; if (o && o.visible !== false) { R.onPick(o.userData.pick); return; } }
    R.onPick(null);
  });
  addEventListener('resize', resize); resize();
  requestAnimationFrame(frame);
  return true;
}
export function resize() {
  if (!R) return;
  const w = R.canvas.clientWidth || innerWidth, h = R.canvas.clientHeight || innerHeight;
  R.renderer.setSize(w, h, false); R.composer.setSize(w, h); R.bloom.setSize(w, h);
  R.camera.aspect = w / h; R.camera.updateProjectionMatrix();
}
export function setPaused(p) { if (R) R.paused = p; }
export function setTheme(light) {
  if (!R) return; R.light = light;
  R.hemi.intensity = light ? 1.5 : 0.85; R.moon.intensity = light ? 2.8 : 2.2;
}
function bg() { const night = new Color(R.light ? 0x2b3a63 : 0x050a16), dawn = new Color(0x3a2a50); return night.lerp(dawn, R.dawn); }
export function setDawn(on) { if (R) R.dawnGoal = on ? 1 : 0; }

function frameTo(target, radius, offset = [0, 0.9, 1.1]) {
  const at = new Vector3(...target), d = new Vector3(...offset).normalize().multiplyScalar(radius);
  R.goal = { pos: at.clone().add(d), at };
  if (R.paused) { R.camera.position.copy(R.goal.pos); R.controls.target.copy(at); }
}

// ---------------- the city map ----------------
const DIST = [
  { id: 'harbor', hour: 1 }, { id: 'market', hour: 2 }, { id: 'oldtown', hour: 3 }, { id: 'isles', hour: 4 }, { id: 'stadium', hour: 5 }, { id: 'downtown', hour: 6 }, { id: 'works', hour: 7 },
];
function cityBuilders() {
  const r = rnd(7), rr = (a, b) => a + r() * (b - a);
  return {
    harbor(g, win, glow) { const cols = [0x6b2f22, 0x1f5560, 0x6a5a22, 0x30405a]; for (let i = 0; i < 22; i++) { const c = new Mesh(new BoxGeometry(1.2, 0.55, 0.5), plain(cols[i % 4])); c.position.set(rr(-4.2, 0.6), 1.07 + (i % 3) * 0.55, rr(-3.5, 3.5)); c.castShadow = true; g.add(c); }
      for (const z of [-2.4, 2.2]) { const leg = plain(0xc77a1b), cr = new Group(); for (const [x, zz] of [[-0.5, -0.4], [0.5, -0.4], [-0.5, 0.4], [0.5, 0.4]]) { const l = new Mesh(new BoxGeometry(0.14, 4.2, 0.14), leg); l.position.set(x, 2.9, zz); l.castShadow = true; cr.add(l); }
        const boom = new Mesh(new BoxGeometry(5.8, 0.26, 0.3), leg); boom.position.set(1.6, 5, 0); cr.add(boom); const lamp = new Mesh(new SphereGeometry(0.13, 10, 8), glow); lamp.position.set(4.4, 4.8, 0); cr.add(lamp); cr.position.set(2.6, 0, z); g.add(cr); }
      const shed = building(3, 1.6, 2.2, win); shed.position.set(-1.5, 1.6, -0.2); g.add(shed); },
    market(g, win) { for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2, rad = i % 2 ? 4.3 : 2.4, h = rr(0.9, 1.8), b = building(1.3, h, 1.1, win); b.position.set(Math.cos(a) * rad, 0.8 + h / 2, Math.sin(a) * rad); b.rotation.y = -a; g.add(b); } const hall = building(1.6, 2.4, 1.6, win); hall.position.y += 0.8; g.add(hall); },
    oldtown(g, win) { const roof = plain(0x5a2d26); for (let i = 0; i < 18; i++) { const x = rr(-4.3, 4.3), z = rr(-4, 4); if (Math.hypot(x, z) < 1.4 || Math.hypot(x, z) > 4.8) continue; const h = rr(1, 1.7), b = building(1.2, h, 1.2, win); b.position.set(x, 0.8 + h / 2, z); g.add(b);
        const rf = new Mesh(new ConeGeometry(0.98, 0.8, 4), roof); rf.position.set(x, 0.8 + h + 0.4, z); rf.rotation.y = Math.PI / 4; rf.castShadow = true; g.add(rf); }
      const t = building(0.9, 4.4, 0.9, win); t.position.y += 0.8; g.add(t); const sp = new Mesh(new ConeGeometry(0.7, 1.6, 4), roof); sp.position.y = 6; sp.rotation.y = Math.PI / 4; g.add(sp); },
    isles(g, win) { for (const s of [-1, 1]) for (let i = 0; i < 6; i++) { const h = rr(1.6, 3.6), b = building(rr(0.9, 1.4), h, rr(0.9, 1.4), win); b.position.set(s * rr(1.8, 4.2), 0.8 + h / 2, rr(-3.2, 3.2)); g.add(b); }
      const br = new Mesh(new BoxGeometry(2.6, 0.18, 1), plain(0x6b7280)); br.position.set(0, 1.1, 0); g.add(br); },
    stadium(g, win, glow) { const bowl = new Mesh(new CylinderGeometry(4.4, 3.6, 1.8, 40, 1, true), plain(0x3a4152, { side: DoubleSide })); bowl.position.y = 1.7; bowl.castShadow = true; g.add(bowl);
      const f = new Mesh(new CircleGeometry(3.5, 40), new MeshStandardMaterial({ color: 0x1d5a2c, emissive: 0x2fae4f, emissiveIntensity: 0 })); f.rotation.x = -Math.PI / 2; f.position.y = 0.86; g.add(f); g.userData.field = f;
      for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4, p = new Mesh(new CylinderGeometry(0.07, 0.09, 4.4, 6), plain(0x6b7280)); p.position.set(Math.cos(a) * 4.9, 3, Math.sin(a) * 4.9); const hd = new Mesh(new BoxGeometry(0.8, 0.4, 0.15), glow); hd.position.set(p.position.x, 5.3, p.position.z); hd.lookAt(0, 0, 0); g.add(p, hd); } },
    downtown(g, win, glow) { for (let i = 0; i < 11; i++) { const a = (i / 11) * Math.PI * 2, rad = i % 3 === 0 ? 1.2 : rr(2.4, 4.3), h = rr(3.5, 8.5), w = rr(1, 1.6), b = building(w, h, w, win); b.position.set(Math.cos(a) * rad, 0.8 + h / 2, Math.sin(a) * rad); g.add(b); }
      const tall = building(1.5, 11, 1.5, win); tall.position.y += 0.8; g.add(tall); const tip = new Mesh(new SphereGeometry(0.14, 10, 8), glow); tip.position.y = 13.4; g.add(tip); },
    works(g, win, glow) { for (let i = 0; i < 3; i++) { const s = building(2.6, 1.4, 1.6, win); s.position.set(-2.3, 1.5, -3 + i * 2.1); g.add(s); }
      for (const [x, z] of [[-4, 3.4], [-3.1, 3.8]]) { const ch = new Mesh(new CylinderGeometry(0.22, 0.3, 3.6, 10), plain(0x5b3a32)); ch.position.set(x, 2.6, z); ch.castShadow = true; g.add(ch); }
      const dc = building(3.2, 1.8, 3.6, win); dc.position.set(2.2, 1.7, 0); g.add(dc); for (let r2 = 0; r2 < 5; r2++) for (let k = 0; k < 8; k++) { const led = new Mesh(new BoxGeometry(0.12, 0.12, 0.12), glow); led.position.set(0.5 + k * 0.48, 2.75, -1.6 + r2 * 0.8); g.add(led); } },
  };
}
function buildCity() {
  const group = new Group(), B = cityBuilders(), districts = new Map(), RING = 21;
  DIST.forEach((d, i) => {
    const a = (i / DIST.length) * Math.PI * 2 - Math.PI / 2, g = new Group();
    g.position.set(Math.cos(a) * RING, 0, Math.sin(a) * RING); g.rotation.y = -a + Math.PI / 2;
    const win = new MeshStandardMaterial({ map: R.TEX.cm, emissive: 0xffffff, emissiveMap: R.TEX.em, emissiveIntensity: 0, roughness: 0.7 });
    const glow = new MeshStandardMaterial({ color: 0x222833, emissive: 0xffd89a, emissiveIntensity: 0 });
    const top = new Mesh(new CylinderGeometry(6.2, 6.7, 1.2, 6), plain(0x1b2232)); top.position.y = 0.2; top.receiveShadow = top.castShadow = true; g.add(top);
    const rim = new Mesh(new CylinderGeometry(6.72, 6.72, 0.12, 6, 1, true), new MeshStandardMaterial({ color: 0x0b1020, emissive: 0x3fd7ff, emissiveIntensity: 0, side: DoubleSide })); rim.position.y = 0.82; g.add(rim);
    B[d.id](g, win, glow);
    const hit = new Mesh(new CylinderGeometry(6.6, 6.6, 9, 6), new MeshBasicMaterial({ visible: false })); hit.position.y = 4; g.add(hit);
    g.userData.pick = { type: 'district', id: d.id, hour: d.hour };
    const lamp = new PointLight(0xffc27a, 0, 16, 1.6); lamp.position.set(0, 4, 0); g.add(lamp);
    group.add(g);
    const from = g.position.clone().multiplyScalar(0.72).setY(1), to = g.position.clone().multiplyScalar(0.25).setY(1.2);
    const mid = from.clone().lerp(to, 0.5).setY(0.6);
    const curve = new CatmullRomCurve3([from, mid, to]);
    const cmat = new MeshStandardMaterial({ color: 0x0c1220, emissive: 0x3fd7ff, emissiveIntensity: 0 });
    const tube = new Mesh(new TubeGeometry(curve, 40, 0.09, 8), cmat); group.add(tube);
    const pk = [0, 1, 2, 3].map((k) => { const m = new Mesh(new SphereGeometry(0.2, 12, 8), new MeshBasicMaterial({ color: 0xbff6ff })); m.visible = false; group.add(m); return { m, t: k / 4, dir: k % 2 ? 1 : -1 }; });
    districts.set(d.id, { ...d, g, win, glow, rim, lamp, cmat, curve, pk, angle: a, lit: 0, target: 0 });
  });
  // the Gate in the middle
  const gate = new Group();
  const base = new Mesh(new CylinderGeometry(5, 5.6, 1.4, 8), plain(0x1b2232)); base.position.y = 0.3; base.receiveShadow = base.castShadow = true; gate.add(base);
  const tower = new Mesh(new CylinderGeometry(1.1, 1.6, 9, 8), plain(0x2a3142, { metalness: 0.4, roughness: 0.5 })); tower.position.y = 5.4; tower.castShadow = true; gate.add(tower);
  const gateMat = new MeshStandardMaterial({ color: 0x220a0a, emissive: 0xff3b3b, emissiveIntensity: 1 });
  const rings = [3.2, 4.2].map((r, i) => { const m = new Mesh(new TorusGeometry(r, 0.12, 12, 80), gateMat); m.position.y = 5 + i * 2.4; m.rotation.x = Math.PI / 2; gate.add(m); return m; });
  const beam = new Mesh(new CylinderGeometry(0.35, 0.35, 120, 16, 1, true), new MeshBasicMaterial({ color: 0x7fe9ff, transparent: true, opacity: 0, depthWrite: false, blending: AdditiveBlending })); beam.position.y = 70; gate.add(beam);
  const hit = new Mesh(new CylinderGeometry(5, 5, 12, 8), new MeshBasicMaterial({ visible: false })); hit.position.y = 5; gate.add(hit);
  gate.userData.pick = { type: 'district', id: 'gate', hour: 8 };
  group.add(gate);
  return { group, districts, gate, gateMat, rings, beam, lit: 0, won: false };
}
export function showCity(state) {
  if (!R) return;
  clearView();
  R.city.group.visible = true;
  R.city.districts.forEach((d) => { d.target = state.lit.includes(d.hour) ? 1 : 0; });
  R.city.won = !!state.won;
  setDawn(!!state.won);
  frameTo([0, 2, 0], state.focus ? 40 : 70, [0, 0.75, 1]);
  if (state.focus) { const d = R.city.districts.get(state.focus); if (d) frameTo(d.g.position.toArray(), 26, [Math.cos(d.angle), 0.9, Math.sin(d.angle) + 0.4]); }
  setTags(state.tags || []);
}
export function cityTagPos(id) { if (!R) return null; const d = R.city.districts.get(id); return d ? d.g.position.clone().setY(8) : new Vector3(0, 14, 0); }

// ---------------- a level's close-up ----------------
function clearView() {
  if (R.view) { R.scene.remove(R.view.group); R.view.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) [].concat(o.material).forEach((m) => m.dispose()); }); }
  R.view = null; R.packets.forEach((p) => { R.scene.remove(p.m); p.m.geometry.dispose(); p.m.material.dispose(); p.resolve(); }); R.packets = [];
  // Finish every running animation now: its done() removes its mesh and resolves whoever waits on it
  // (a run in game.js awaits these). Dropping them would leave that run waiting, and busy, for ever.
  const anims = R.anims; R.anims = []; for (const a of anims) a.done && a.done();
  R.city.group.visible = false;
  setTags([]);
}
const HOUR_PLATE = { 1: 0x1d2636, 2: 0x252334, 3: 0x262a2f, 4: 0x1b2a33, 5: 0x1f2b25, 6: 0x232838, 7: 0x2a2622, 8: 0x1b2232 };
export function showDistrict(level, net, hourN) {
  if (!R) return;
  clearView();
  const group = new Group(), view = { group, nodes: new Map(), pads: new Map(), links: new Map(), level, hourN, sel: null, win: null, glow: null };
  R.view = view; R.scene.add(group);
  const pts = [...Object.values(net.nodes).map((n) => n.pos), ...(level.pads || []).map((p) => p.pos)];
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const rad = Math.max(...pts.map((p) => Math.hypot(p[0] - cx, p[1] - cz))) / U + 4;
  view.center = [cx / U, 0, cz / U];
  const plateG = new Mesh(new CylinderGeometry(rad, rad + 0.8, 1.2, 6), plain(HOUR_PLATE[hourN] || 0x1b2232)); plateG.position.set(cx / U, -0.6, cz / U); plateG.receiveShadow = true; group.add(plateG);
  // a few dark background buildings at the edge give the district its character
  const win = new MeshStandardMaterial({ map: R.TEX.cm, emissive: 0xffffff, emissiveMap: R.TEX.em, emissiveIntensity: 1.0, roughness: 0.7 });
  const dim = new MeshStandardMaterial({ map: R.TEX.cm, color: 0x6b7490, emissive: 0xffffff, emissiveMap: R.TEX.em, emissiveIntensity: 0.12, roughness: 0.9 });
  view.win = win;
  const r = rnd(hourN * 31);
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2 + r() * 0.3, d = rad - 0.6 - r() * 0.8, h = 0.6 + r() * (hourN === 6 ? 3 : 1.2), b = building(0.8 + r() * 0.6, h, 0.8 + r() * 0.6, dim); b.castShadow = false; b.position.set(cx / U + Math.cos(a) * d, h / 2, cz / U + Math.sin(a) * d); group.add(b); }
  // a glowing street grid under the district makes the scale readable
  const grid = new Mesh(new RingGeometry(rad * 0.98, rad, 6, 1), new MeshBasicMaterial({ color: 0x3fd7ff, transparent: true, opacity: 0.35, side: DoubleSide })); grid.rotation.x = -Math.PI / 2; grid.rotation.z = Math.PI / 6; grid.position.set(cx / U, 0.02, cz / U); group.add(grid);
  for (const p of level.pads || []) addPad(p);
  for (const n of Object.values(net.nodes)) addNode(n);
  syncLinks(net, {});
  frameTo(view.center, Math.max(28, rad * 2.8), [0.12, 1.25, 1]);
  return view;
}
function nodeMesh(n) {
  const g = new Group(), V = R.view;
  if (n.kind === 'host' && n.wifiOnly) {
    const body = new Mesh(new CylinderGeometry(0.22, 0.28, 0.9, 10), plain(0x3b6ea5)); body.position.y = 0.45; body.castShadow = true;
    const head = new Mesh(new SphereGeometry(0.2, 12, 10), plain(0xd8b08c)); head.position.y = 1.08; head.castShadow = true;
    const tab = new Mesh(new BoxGeometry(0.34, 0.24, 0.04), new MeshStandardMaterial({ color: 0x111827, emissive: 0x6fd3ff, emissiveIntensity: 0.9 })); tab.position.set(0, 0.75, 0.3); tab.rotation.x = -0.6;
    g.add(body, head, tab);
  } else if (n.kind === 'host' || n.kind === 'server') {
    const h = n.kind === 'server' ? 2.6 : 1.5 + ((n.id.charCodeAt(0) * 7) % 10) / 10;
    const b = building(n.kind === 'server' ? 1.8 : 2.0, h, 1.6, V.win); g.add(b);
    if (n.kind === 'server') { for (let i = 0; i < 3; i++) { const s = new Mesh(new BoxGeometry(1.84, 0.06, 1.64), new MeshStandardMaterial({ color: 0x0b1220, emissive: 0x3fd7ff, emissiveIntensity: 0.8 })); s.position.y = 0.5 + i * 0.7; g.add(s); }
      const ant = new Mesh(new CylinderGeometry(0.03, 0.03, 0.9, 6), plain(0x9aa3b2)); ant.position.set(0.5, h + 0.45, 0.4); g.add(ant); }
    else { const roof = new Mesh(new BoxGeometry(2.1, 0.12, 1.7), plain(0x4a3a34)); roof.position.y = h + 0.06; roof.castShadow = true; g.add(roof); }
    const base = new Mesh(new BoxGeometry(n.kind === 'server' ? 2.1 : 2.3, 0.08, 1.9), new MeshStandardMaterial({ color: 0x0b1220, emissive: n.kind === 'server' ? 0x3fd7ff : 0xffc97a, emissiveIntensity: 0.9 })); base.position.y = 0.04; g.add(base);
  } else if (n.kind === 'switch') {
    const cab = new Mesh(new BoxGeometry(1.6, 0.9, 0.9), plain(0x2b3445, { metalness: 0.3, roughness: 0.5 })); cab.position.y = 0.45; cab.castShadow = true; g.add(cab);
    const face = new Mesh(new BoxGeometry(1.4, 0.3, 0.05), plain(0x0d1320)); face.position.set(0, 0.62, 0.46); g.add(face);
    g.userData.leds = []; for (let i = 0; i < 6; i++) { const led = new Mesh(new BoxGeometry(0.1, 0.08, 0.04), new MeshStandardMaterial({ color: 0x111, emissive: 0x58f29a, emissiveIntensity: 0 })); led.position.set(-0.55 + i * 0.22, 0.62, 0.49); g.add(led); g.userData.leds.push(led); }
  } else if (n.kind === 'router') {
    const body = new Mesh(new CylinderGeometry(0.8, 0.9, 0.7, 20), plain(0x30394d, { metalness: 0.4, roughness: 0.45 })); body.position.y = 0.35; body.castShadow = true; g.add(body);
    const band = new Mesh(new TorusGeometry(0.82, 0.05, 8, 32), new MeshStandardMaterial({ color: 0x111, emissive: 0xffc97a, emissiveIntensity: 1.2 })); band.rotation.x = Math.PI / 2; band.position.y = 0.55; g.add(band);
    for (const x of [-0.4, 0.4]) { const a = new Mesh(new CylinderGeometry(0.03, 0.03, 0.7, 6), plain(0x9aa3b2)); a.position.set(x, 1.05, -0.3); g.add(a); }
  } else if (n.kind === 'ap') {
    const pole = new Mesh(new CylinderGeometry(0.06, 0.08, 2.2, 8), plain(0x6b7280)); pole.position.y = 1.1; pole.castShadow = true; g.add(pole);
    const head = new Mesh(new SphereGeometry(0.28, 14, 10), new MeshStandardMaterial({ color: 0xe5e7eb, emissive: 0x6fd3ff, emissiveIntensity: 0.6 })); head.position.y = 2.3; g.add(head);
    g.userData.rings = [0, 1, 2].map((i) => { const m = new Mesh(new RingGeometry(0.4, 0.46, 40), new MeshBasicMaterial({ color: 0x6fd3ff, transparent: true, opacity: 0.5, side: DoubleSide, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.position.y = 2.3; m.userData.k = i / 3; g.add(m); return m; });
  }
  // selection ring
  const sel = new Mesh(new RingGeometry(1.2, 1.35, 40), new MeshBasicMaterial({ color: 0xffc97a, transparent: true, opacity: 0.9, side: DoubleSide })); sel.rotation.x = -Math.PI / 2; sel.position.y = 0.04; sel.visible = false; g.add(sel); g.userData.sel = sel;
  const fail = new Mesh(new TorusGeometry(1.3, 0.08, 8, 40), new MeshBasicMaterial({ color: 0xff5a5a })); fail.rotation.x = Math.PI / 2; fail.position.y = 0.2; fail.visible = false; g.add(fail); g.userData.fail = fail;
  const hit = new Mesh(new CylinderGeometry(1.2, 1.2, 3, 10), new MeshBasicMaterial({ visible: false })); hit.position.y = 1.4; g.add(hit);
  g.userData.pick = { type: 'node', id: n.id };
  g.position.set(n.pos[0] / U, 0, n.pos[1] / U);
  return g;
}
function addNode(n) { const g = nodeMesh(n); R.view.group.add(g); R.view.nodes.set(n.id, g); }
function addPad(p) {
  const g = new Group();
  const ring = new Mesh(new TorusGeometry(1.1, 0.07, 8, 48), new MeshStandardMaterial({ color: 0x111, emissive: 0x5fe6ff, emissiveIntensity: 1.4 })); ring.rotation.x = Math.PI / 2; ring.position.y = 0.06; g.add(ring);
  const disc = new Mesh(new CircleGeometry(1.05, 40), new MeshBasicMaterial({ color: 0x5fe6ff, transparent: true, opacity: 0.12 })); disc.rotation.x = -Math.PI / 2; disc.position.y = 0.05; g.add(disc);
  const plus = new Group(); for (const r of [0, Math.PI / 2]) { const b = new Mesh(new BoxGeometry(0.7, 0.05, 0.12), new MeshBasicMaterial({ color: 0x9ff3ff })); b.rotation.y = r; plus.add(b); } plus.position.y = 0.08; g.add(plus);
  g.userData.pick = { type: 'pad', id: p.id }; g.userData.ring = ring;
  g.position.set(p.pos[0] / U, 0, p.pos[1] / U);
  R.view.group.add(g); R.view.pads.set(p.id, g);
}
const MED = { copper: 0xd07a3a, fiber: 0x4fd8ff, wifi: 0x9fe8ff };
function linkCurve(net, l) {
  const a = net.nodes[l.a], b = net.nodes[l.b];
  const ha = a.kind === 'ap' ? 2.3 : a.kind === 'switch' ? 0.6 : a.kind === 'router' ? 0.5 : a.wifiOnly ? 0.8 : 0.3;
  const hb = b.kind === 'ap' ? 2.3 : b.kind === 'switch' ? 0.6 : b.kind === 'router' ? 0.5 : b.wifiOnly ? 0.8 : 0.3;
  const p = new Vector3(a.pos[0] / U, ha, a.pos[1] / U), q = new Vector3(b.pos[0] / U, hb, b.pos[1] / U);
  const mid = p.clone().lerp(q, 0.5); mid.y = Math.max(ha, hb) + (l.medium === 'wifi' ? 1.2 : 0.15) + p.distanceTo(q) * (l.medium === 'wifi' ? 0.08 : 0.02);
  if (l.stray) mid.y += 1.6;
  return new QuadraticBezierCurve3(p, mid, q);
}
// Rebuild the cables. state: { up: { linkId: { up, why } } } after a run, or {} before.
export function syncLinks(net, linkStates = {}) {
  if (!R || !R.view) return;
  const V = R.view;
  for (const [id, o] of V.links) { V.group.remove(o.g); o.g.traverse((x) => { if (x.geometry) x.geometry.dispose(); if (x.material) [].concat(x.material).forEach((m) => m.dispose()); }); }
  V.links.clear();
  for (const l of net.links) {
    if (!net.nodes[l.a] || !net.nodes[l.b]) continue;
    const g = new Group(), curve = linkCurve(net, l), st = linkStates[l.id];
    const down = l.cut || (st && !st.up);
    if (l.medium === 'wifi') {
      const pts = curve.getPoints(40), geo = new BufferGeometry().setFromPoints(pts);
      const line = new Line(geo, new LineDashedMaterial({ color: down ? 0xff6b6b : MED.wifi, dashSize: 0.25, gapSize: 0.18 })); line.computeLineDistances(); g.add(line);
    } else {
      const mat = new MeshStandardMaterial({ color: down ? 0x3a1414 : l.medium === 'fiber' ? 0x0b2a35 : 0x4a2a14, emissive: down ? 0xff4040 : MED[l.medium], emissiveIntensity: down ? 0.5 : l.medium === 'fiber' ? 1.1 : 0.35, roughness: 0.6 });
      const tube = new Mesh(new TubeGeometry(curve, 40, l.medium === 'fiber' ? 0.07 : 0.09, 8), mat); tube.castShadow = true; g.add(tube);
      if (l.cut) { const x = new Group(); for (const r of [Math.PI / 4, -Math.PI / 4]) { const b = new Mesh(new BoxGeometry(0.7, 0.1, 0.1), new MeshBasicMaterial({ color: 0xff5a5a })); b.rotation.y = r; x.add(b); } x.position.copy(curve.getPoint(0.5)).add(new Vector3(0, 0.25, 0)); g.add(x); }
    }
    // link lights at both ends: on, off, or not known yet
    if (st) for (const t of [0.06, 0.94]) { const led = new Mesh(new SphereGeometry(0.12, 10, 8), new MeshBasicMaterial({ color: st.up ? 0x58f29a : 0xff5a5a })); led.position.copy(curve.getPoint(t)).add(new Vector3(0, 0.18, 0)); g.add(led); }
    const hit = new Mesh(new TubeGeometry(curve, 12, 0.35, 6), new MeshBasicMaterial({ visible: false })); g.add(hit);
    g.userData.pick = { type: 'link', id: l.id };
    V.group.add(g); V.links.set(l.id, { g, curve, l });
  }
  // switch port LEDs
  for (const [id, g] of V.nodes) if (g.userData.leds) { const ls = net.links.filter((l) => l.a === id || l.b === id); g.userData.leds.forEach((led, i) => { const l = ls[i]; const st = l && linkStates[l.id]; led.material.emissiveIntensity = l ? (st ? (st.up ? 2 : 0) : 0.6) : 0; led.material.emissive.set(st && !st.up ? 0xff4040 : 0x58f29a); if (st && !st.up) led.material.emissiveIntensity = 1.5; }); }
}
export function addNodeView(n) { if (R && R.view) { addNode(n); const p = R.view.pads.get(n.id); if (p) p.visible = false; } }
export function removeNodeView(id) { if (!R || !R.view) return; const g = R.view.nodes.get(id); if (g) { R.view.group.remove(g); R.view.nodes.delete(id); } const p = R.view.pads.get(id); if (p) p.visible = true; }
export function select(pick) {
  if (!R || !R.view) return;
  for (const [id, g] of R.view.nodes) g.userData.sel.visible = !!pick && pick.type === 'node' && pick.id === id;
  for (const [id, o] of R.view.links) o.g.children.forEach((c) => { if (c.material && c.material.emissive && !o.l.cut) c.material.emissiveIntensity = pick && pick.type === 'link' && pick.id === id ? 2 : o.l.medium === 'fiber' ? 1.1 : 0.35; });
  for (const [id, g] of R.view.pads) g.userData.ring.material.emissiveIntensity = pick && pick.type === 'pad' && pick.id === id ? 3 : 1.4;
}
export function markFail(id) { if (!R || !R.view) return; for (const [nid, g] of R.view.nodes) g.userData.fail.visible = nid === id; }
export function setLit(level) { if (R && R.view) R.view.win.emissiveIntensity = 0.25 + level * 0.9; }

// ---------------- packets ----------------
const PKT = { req: 0xbff6ff, reply: 0x9dffc8, dns: 0xffe08a, flood: 0x8ab4ff, bad: 0xff5a5a, attack: 0xff5a5a, legit: 0xbff6ff };
function segCurve(net, a, b) {
  const V = R.view; if (!V) return null;
  for (const o of V.links.values()) { if (o.l.a === a && o.l.b === b) return { c: o.curve, rev: false }; if (o.l.a === b && o.l.b === a) return { c: o.curve, rev: true }; }
  const A = net.nodes[a], B = net.nodes[b]; if (!A || !B) return null;
  return { c: new QuadraticBezierCurve3(new Vector3(A.pos[0] / U, 0.8, A.pos[1] / U), new Vector3((A.pos[0] + B.pos[0]) / 2 / U, 2, (A.pos[1] + B.pos[1]) / 2 / U), new Vector3(B.pos[0] / U, 0.8, B.pos[1] / U)), rev: false };
}
// Play one packet along a list of node ids. Resolves when it arrives (or stops).
export function sendPacket(net, hops, kind = 'req', opts = {}) {
  return new Promise((resolve) => {
    if (!R || !R.view || hops.length < 2) { resolve(); return; }
    const segs = []; for (let i = 0; i < hops.length - 1; i++) { const s = segCurve(net, hops[i], hops[i + 1]); if (s) segs.push(s); }
    if (R.paused || !segs.length) { resolve(); return; }
    const m = new Mesh(new SphereGeometry(kind === 'flood' ? 0.16 : 0.24, 12, 8), new MeshBasicMaterial({ color: PKT[kind] || PKT.req, transparent: kind === 'flood', opacity: kind === 'flood' ? 0.7 : 1 }));
    R.scene.add(m);
    const speed = (opts.speed || 1) * 1.6;
    R.packets.push({ m, segs, i: 0, t: 0, speed, resolve, fade: kind === 'flood' });
  });
}
function stepPackets(dt) {
  for (let k = R.packets.length - 1; k >= 0; k--) {
    const p = R.packets[k], s = p.segs[p.i];
    const len = s.c.getLength ? s.c.getLength() : 5;
    p.t += (dt * p.speed * 6) / Math.max(2, len);
    if (p.t >= 1) { p.t = 0; p.i++; }
    if (p.i >= p.segs.length) { R.scene.remove(p.m); p.m.geometry.dispose(); p.m.material.dispose(); R.packets.splice(k, 1); p.resolve(); continue; }
    const cur = p.segs[p.i]; cur.c.getPoint(cur.rev ? 1 - p.t : p.t, p.m.position); p.m.position.y += 0.25;
  }
}
export function burst(id, color = 0xff5a5a) {
  if (!R || !R.view || R.paused) return;
  const g = R.view.nodes.get(id) || R.view.group; const pos = g.position.clone().setY(1.2);
  const m = new Mesh(new SphereGeometry(0.3, 16, 12), new MeshBasicMaterial({ color, transparent: true, opacity: 0.9 })); m.position.copy(pos); R.scene.add(m);
  R.anims.push({ t: 0, dur: 0.6, step: (k) => { m.scale.setScalar(1 + k * 5); m.material.opacity = 0.9 * (1 - k); }, done: () => { R.scene.remove(m); m.geometry.dispose(); m.material.dispose(); } });
}
export function flash(on) { if (R && R.view) R.view.win.emissiveIntensity = on ? 1.4 : 0.25; }

// ---------------- the Gate close-up ----------------
export function showGate() {
  if (!R) return;
  clearView();
  const group = new Group(), view = { group, nodes: new Map(), pads: new Map(), links: new Map(), gate: true };
  R.view = view; R.scene.add(group);
  const plate = new Mesh(new CylinderGeometry(12, 13, 1.2, 8), plain(0x1b2232)); plate.position.y = -0.6; plate.receiveShadow = true; group.add(plate);
  const tower = new Mesh(new CylinderGeometry(1.4, 2, 10, 8), plain(0x2a3142, { metalness: 0.4, roughness: 0.5 })); tower.position.y = 5; tower.castShadow = true; group.add(tower);
  const mat = new MeshStandardMaterial({ color: 0x220a0a, emissive: 0xff3b3b, emissiveIntensity: 1.4 });
  view.ringMat = mat;
  view.rings = [3.6, 4.8].map((r, i) => { const m = new Mesh(new TorusGeometry(r, 0.14, 12, 80), mat); m.position.set(0, 4 + i * 2.2, 0); m.rotation.x = Math.PI / 2; group.add(m); return m; });
  // uplink from the sea (outside world) to the Gate, then trunks into the city
  view.inCurve = new CatmullRomCurve3([new Vector3(0, -0.2, -90), new Vector3(0, 0.3, -30), new Vector3(0, 1.2, -6), new Vector3(0, 4.8, 0)]);
  const up = new Mesh(new TubeGeometry(view.inCurve, 80, 0.14, 8), new MeshStandardMaterial({ color: 0x0b2a35, emissive: 0x7fe9ff, emissiveIntensity: 1.2 })); group.add(up);
  view.outCurves = [-0.7, 0, 0.7].map((a) => new CatmullRomCurve3([new Vector3(0, 4.8, 0), new Vector3(Math.sin(a) * 5, 1, Math.cos(a) * 5), new Vector3(Math.sin(a) * 11, 0.4, Math.cos(a) * 11)]));
  for (const c of view.outCurves) group.add(new Mesh(new TubeGeometry(c, 40, 0.1, 8), new MeshStandardMaterial({ color: 0x0b2a35, emissive: 0x3fd7ff, emissiveIntensity: 0.8 })));
  const win = new MeshStandardMaterial({ map: R.TEX.cm, emissive: 0xffffff, emissiveMap: R.TEX.em, emissiveIntensity: 0.9, roughness: 0.7 }); view.win = win;
  const r = rnd(88); for (let i = 0; i < 18; i++) { const a = Math.PI * 0.15 + (i / 18) * Math.PI * 0.7 + Math.PI / 2 - Math.PI / 2, d = 8 + r() * 3, h = 1.5 + r() * 5; const b = building(1 + r(), h, 1 + r(), win); b.position.set(Math.cos(a + Math.PI / 2 - 0.35) * d * (i % 2 ? 1 : -1) * 0.9, h / 2, 4 + r() * 6); group.add(b); }
  frameTo([0, 3, -2], 38, [0.7, 0.5, 1]);
  return view;
}
export function gatePacket(pass, legit, onDone) {
  if (!R || !R.view || !R.view.gate) { onDone && onDone(); return; }
  if (R.paused) { onDone && onDone(); return; }
  const V = R.view, m = new Mesh(new SphereGeometry(0.3, 12, 8), new MeshBasicMaterial({ color: legit ? PKT.legit : PKT.attack })); R.scene.add(m);
  const out = V.outCurves[Math.floor(Math.random() * 3)];
  R.anims.push({ t: 0, dur: pass ? 2.2 : 1.4, step: (k) => {
    if (!pass) { const u = Math.min(1, k / 0.9); V.inCurve.getPointAt(u * 0.97, m.position); if (k > 0.9) m.scale.setScalar(1 + (k - 0.9) * 30); m.material.transparent = true; m.material.opacity = k > 0.9 ? 1 - (k - 0.9) * 10 : 1; }
    else if (k < 0.6) V.inCurve.getPointAt(k / 0.6, m.position); else out.getPointAt((k - 0.6) / 0.4, m.position);
  }, done: () => { R.scene.remove(m); m.geometry.dispose(); m.material.dispose(); onDone && onDone(); } });
}
export function gateState(mode) { if (R && R.view && R.view.ringMat) { R.view.ringMat.emissive.set(mode === 'safe' ? 0x5fe6ff : 0xff3b3b); } }

// ---------------- 7-2: forty switches in the factory ----------------
export function showRacks(names) {
  if (!R) return;
  clearView();
  const group = new Group(), view = { group, nodes: new Map(), pads: new Map(), links: new Map(), racks: new Map() };
  R.view = view; R.scene.add(group);
  const plate = new Mesh(new BoxGeometry(30, 1, 20), plain(0x2a2622)); plate.position.y = -0.5; plate.receiveShadow = true; group.add(plate);
  const win = new MeshStandardMaterial({ map: R.TEX.cm, emissive: 0xffffff, emissiveMap: R.TEX.em, emissiveIntensity: 0.4 }); view.win = win;
  names.forEach((nm, i) => {
    const g = new Group(), row = Math.floor(i / 10), col = i % 10;
    const cab = new Mesh(new BoxGeometry(1.4, 2.2, 1), plain(0x2b3445, { metalness: 0.3, roughness: 0.5 })); cab.position.y = 1.1; cab.castShadow = true; g.add(cab);
    const led = new Mesh(new BoxGeometry(1.1, 0.18, 0.06), new MeshStandardMaterial({ color: 0x111, emissive: 0x6b7280, emissiveIntensity: 0.6 })); led.position.set(0, 1.8, 0.52); g.add(led);
    g.position.set(-11.7 + col * 2.6, 0, -6 + row * 4);
    g.userData.pick = { type: 'rack', id: nm }; g.userData.led = led;
    group.add(g); view.racks.set(nm, g);
  });
  const ctrl = building(3, 2.4, 2, win); ctrl.position.set(0, 1.2, 9); group.add(ctrl);
  frameTo([0, 0, 0], 32, [0.2, 0.9, 1]);
}
export function rackState(name, st) {
  if (!R || !R.view || !R.view.racks) return; const g = R.view.racks.get(name); if (!g) return;
  const c = { changed: 0xffc97a, ok: 0x58f29a, idle: 0x6b7280, failed: 0xff5a5a }[st] || 0x6b7280;
  g.userData.led.material.emissive.set(c); g.userData.led.material.emissiveIntensity = st === 'idle' ? 0.6 : 2.2;
}

// ---------------- 7-3: the OpenShift cluster ----------------
export function showCluster() {
  if (!R) return;
  clearView();
  const group = new Group(), view = { group, nodes: new Map(), pads: new Map(), links: new Map(), pods: new Map() };
  R.view = view; R.scene.add(group);
  const plate = new Mesh(new CylinderGeometry(13, 14, 1.2, 6), plain(0x232838)); plate.position.y = -0.6; plate.receiveShadow = true; group.add(plate);
  const win = new MeshStandardMaterial({ map: R.TEX.cm, emissive: 0xffffff, emissiveMap: R.TEX.em, emissiveIntensity: 0.4 }); view.win = win;
  const dc = building(14, 0.6, 9, plain(0x2b3445)); dc.position.set(0, 0.3, 0); group.add(dc);
  const pod = (id, x, z, color) => { const g = new Group(); const m = new Mesh(new CylinderGeometry(0.9, 0.9, 1.4, 24), new MeshStandardMaterial({ color: 0x111827, emissive: color, emissiveIntensity: 0.9 })); m.position.y = 1.3; m.castShadow = true; g.add(m); g.position.set(x, 0, z); g.userData.pick = { type: 'pod', id }; group.add(g); view.pods.set(id, g); return g; };
  pod('web', -3, 0, 0x5fe6ff); pod('web2', -3, 2.4, 0x5fe6ff); pod('db', 3.5, 0, 0xffc97a); pod('printer', 3.5, 3.2, 0xb48cff);
  view.edge = new Vector3(-12, 1.5, -8);
  frameTo([0, 0, 0], 26, [0.3, 0.9, 1]);
}
export function clusterPacket(from, to, ok, onDone) {
  if (!R || !R.view || !R.view.pods || R.paused) { onDone && onDone(); return; }
  const V = R.view, a = from === 'internet' ? V.edge : V.pods.get(from).position.clone().setY(1.8), bpos = V.pods.get(to).position.clone().setY(1.8);
  const c = new QuadraticBezierCurve3(a, a.clone().lerp(bpos, 0.5).setY(4), bpos);
  const m = new Mesh(new SphereGeometry(0.28, 12, 8), new MeshBasicMaterial({ color: ok ? PKT.req : PKT.bad })); R.scene.add(m);
  R.anims.push({ t: 0, dur: 1.4, step: (k) => c.getPoint(ok ? k : Math.min(k, 0.85), m.position), done: () => { R.scene.remove(m); m.geometry.dispose(); m.material.dispose(); onDone && onDone(); } });
}

// ---------------- HTML tags that follow 3D things ----------------
let tagList = [];
export function setTags(list) {
  if (!R) return;
  R.tags.replaceChildren(...list.map((t) => t.el));
  tagList = list;
}
export function nodePos(id) { if (!R || !R.view) return null; const g = R.view.nodes.get(id) || R.view.pads.get(id) || (R.view.racks && R.view.racks.get(id)) || (R.view.pods && R.view.pods.get(id)); return g ? g.position.clone().setY(g.userData.pick.type === 'pad' ? 1 : 3.1) : null; }
const tmp = new Vector3();
function placeTags() {
  const w = R.canvas.clientWidth, h = R.canvas.clientHeight;
  for (const t of tagList) {
    const p = t.pos(); if (!p) { t.el.style.opacity = '0'; continue; }
    tmp.copy(p).project(R.camera);
    const vis = tmp.z < 1 && Math.abs(tmp.x) < 1.05 && Math.abs(tmp.y) < 1.05;
    t.el.style.opacity = vis ? '' : '0';
    t.el.style.transform = `translate(-50%,-100%) translate(${Math.round((tmp.x * 0.5 + 0.5) * w)}px,${Math.round((-tmp.y * 0.5 + 0.5) * h)}px)`;
  }
}

// ---------------- the loop ----------------
function frame() {
  requestAnimationFrame(frame);
  if (!R) return;
  const dt = Math.min(R.clock.getDelta(), 0.05), t = R.clock.elapsedTime, k = 1 - Math.pow(0.002, dt);
  if (R.goal) { if (R.paused) { R.camera.position.copy(R.goal.pos); R.controls.target.copy(R.goal.at); R.goal = null; } else { R.camera.position.lerp(R.goal.pos, k); R.controls.target.lerp(R.goal.at, k); if (R.camera.position.distanceTo(R.goal.pos) < 0.05) R.goal = null; } }
  // city
  const C = R.city;
  if (C.group.visible) {
    C.districts.forEach((d) => {
      d.lit += (d.target - d.lit) * (R.paused ? 1 : Math.min(1, dt * 1.6));
      d.win.emissiveIntensity = d.lit * 0.95; d.glow.emissiveIntensity = d.lit * 2.6; d.rim.material.emissiveIntensity = d.lit * 1.1; d.lamp.intensity = d.lit * 9; d.cmat.emissiveIntensity = d.lit * 1.5;
      if (d.g.userData.field) d.g.userData.field.material.emissiveIntensity = d.lit * 0.5;
      d.pk.forEach((p) => { p.m.visible = d.lit > 0.6; if (!p.m.visible) return; if (!R.paused) p.t = (p.t + dt * 0.16) % 1; d.curve.getPointAt(p.dir > 0 ? p.t : 1 - p.t, p.m.position); });
    });
    C.gateMat.emissive.set(C.won ? 0x5fe6ff : 0xff3b3b);
    C.gateMat.emissiveIntensity = C.won ? 2.2 : 0.6 + (R.paused ? 0 : Math.sin(t * 1.5) * 0.2);
    if (!R.paused) { C.rings[0].rotation.z += dt * 0.4; C.rings[1].rotation.z -= dt * 0.25; }
    C.beam.material.opacity += ((C.won ? 0.35 : 0) - C.beam.material.opacity) * Math.min(1, dt * 2);
  }
  R.dawn += (R.dawnGoal - R.dawn) * (R.paused ? 1 : Math.min(1, dt * 0.8));
  R.scene.background.copy(bg()); R.scene.fog.color.copy(R.scene.background);
  if (R.view) {
    if (R.view.rings && !R.paused) { R.view.rings[0].rotation.z += dt * 0.5; R.view.rings[1].rotation.z -= dt * 0.3; }
    if (!R.paused) for (const g of R.view.nodes.values()) if (g.userData.rings) g.userData.rings.forEach((m) => { const u = (t * 0.5 + m.userData.k) % 1; m.scale.setScalar(1 + u * 5); m.material.opacity = 0.5 * (1 - u); });
  }
  stepPackets(R.paused ? 0 : dt);
  if (R.paused) { for (const p of R.packets.splice(0)) { R.scene.remove(p.m); p.resolve(); } }
  for (let i = R.anims.length - 1; i >= 0; i--) { const a = R.anims[i]; a.t += R.paused ? a.dur : dt; const kk = Math.min(1, a.t / a.dur); a.step(kk); if (kk >= 1) { R.anims.splice(i, 1); a.done && a.done(); } }
  R.controls.update();
  R.composer.render();
  placeTags();
}
