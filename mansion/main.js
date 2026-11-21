import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createInterior } from './interior.js';

// ---------- data ----------
const params = new URLSearchParams(location.search);
const VERDICTS_URL = params.get('verdicts') || './verdicts.json';

async function loadVerdicts() {
  try {
    const r = await fetch(VERDICTS_URL, { cache: 'no-store' });
    if (!r.ok) throw new Error(String(r.status));
    return await r.json();
  } catch {
    const r = await fetch('./sample/verdicts.sample.json');
    const data = await r.json();
    data.sample = true;
    return data;
  }
}

// Blender (Z-up, front = -Y) -> three.js (Y-up, front = +Z)
const fromBlender = (x, y, z) => new THREE.Vector3(x, z, -y);
// per-slot depth tweaks made in Blender after the room scan
const SLOT_DEPTH = { 'F2-C': -0.11 };

// ---------- renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.prepend(renderer.domElement);

const NIGHT = new THREE.Color(0x0a0f1f);
const scene = new THREE.Scene();
scene.background = NIGHT;
scene.fog = new THREE.FogExp2(NIGHT, 0.022);

const camera = new THREE.PerspectiveCamera(38, innerWidth / innerHeight, 0.1, 400);
const HOME = { pos: new THREE.Vector3(10, 6.5, 34), target: new THREE.Vector3(0, 7.2, 0) };
camera.position.set(22, 3, 70);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.copy(HOME.target);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.minDistance = 3;
controls.maxDistance = 60;
controls.maxPolarAngle = 1.48;
controls.minAzimuthAngle = -1.05;
controls.maxAzimuthAngle = 1.05;
controls.enablePan = false;

// lights: moon + sky
scene.add(new THREE.HemisphereLight(0x4a5a8f, 0x0a0c10, 0.55));
const moon = new THREE.DirectionalLight(0xa8bcff, 1.6);
moon.position.set(-14, 22, 20);
moon.castShadow = true;
moon.shadow.mapSize.set(2048, 2048);
Object.assign(moon.shadow.camera, { left: -16, right: 16, top: 20, bottom: -4, near: 1, far: 80 });
moon.shadow.bias = -0.0005;
scene.add(moon);

function radialTexture(stops, size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  stops.forEach(([o, col]) => grad.addColorStop(o, col));
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// moon disc
const moonSprite = new THREE.Sprite(new THREE.SpriteMaterial({
  map: radialTexture([[0, 'rgba(235,240,255,1)'], [0.32, 'rgba(220,228,255,0.95)'], [0.36, 'rgba(160,180,255,0.25)'], [1, 'rgba(120,140,255,0)']]),
  fog: false, depthWrite: false, transparent: true,
}));
moonSprite.position.set(-48, 46, -90);
moonSprite.scale.setScalar(22);
scene.add(moonSprite);

// stars
{
  const n = 900, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const th = Math.random() * Math.PI * 2, ph = Math.random() * 0.45 * Math.PI;
    const r = 180;
    pos.set([r * Math.cos(th) * Math.cos(ph), r * Math.sin(ph) + 10, r * Math.sin(th) * Math.cos(ph)], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0xb8c4ff, size: 0.6, fog: false, transparent: true, opacity: 0.7 })));
}

// ground
const ground = new THREE.Mesh(new THREE.CircleGeometry(160, 64), new THREE.MeshStandardMaterial({ color: 0x0d140f, roughness: 1 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

// low ground mist
const mistTex = radialTexture([[0, 'rgba(170,185,230,0.35)'], [1, 'rgba(170,185,230,0)']]);
const mists = [];
for (let i = 0; i < 26; i++) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: mistTex, transparent: true, depthWrite: false, opacity: 0.35 }));
  const a = Math.random() * Math.PI * 2, r = 9 + Math.random() * 22;
  s.position.set(Math.cos(a) * r, 0.6 + Math.random() * 0.8, Math.sin(a) * r * 0.8 + 4);
  s.scale.set(14 + Math.random() * 10, 3 + Math.random() * 2, 1);
  s.userData.speed = 0.05 + Math.random() * 0.08;
  s.userData.phase = Math.random() * 10;
  mists.push(s);
  scene.add(s);
}

// post
const composer = new EffectComposer(renderer);
const renderPass = new RenderPass(scene, camera);
composer.addPass(renderPass);
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.7, 0.5, 0.85);
composer.addPass(bloom);
composer.addPass(new OutputPass());

// ---------- rooms ----------
const VERDICT_STYLE = {
  guarded: { glass: new THREE.Color(1.0, 0.56, 0.22).multiplyScalar(1.45), light: 0xffa04a, lightI: 9 },
  haunted: { glass: new THREE.Color(0.32, 1.0, 0.6).multiplyScalar(1.2), light: 0x6dffa8, lightI: 5 },
  untested: { glass: new THREE.Color(0x05060b), light: null, lightI: 0 },
};

const ghostTex = (() => {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 192;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 70, 4, 64, 90, 90);
  grad.addColorStop(0, 'rgba(225,255,238,0.95)');
  grad.addColorStop(0.45, 'rgba(140,255,190,0.55)');
  grad.addColorStop(1, 'rgba(110,255,170,0)');
  g.fillStyle = grad;
  g.beginPath();
  g.moveTo(24, 180);
  g.bezierCurveTo(10, 120, 14, 30, 64, 22);
  g.bezierCurveTo(114, 30, 118, 120, 104, 180);
  g.quadraticCurveTo(94, 160, 84, 178);
  g.quadraticCurveTo(74, 158, 64, 178);
  g.quadraticCurveTo(54, 158, 44, 178);
  g.quadraticCurveTo(34, 160, 24, 180);
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
})();

const rooms = [];        // { req, slot, center, glass, light, ghost }
const pickables = [];

function buildRooms(slots, requirements) {
  requirements.slice(0, slots.length).forEach((req, i) => {
    const s = slots[i];
    const center = fromBlender(s.x, s.y, s.z);
    center.z += 0.02 + (SLOT_DEPTH[s.slot] || 0);
    const style = VERDICT_STYLE[req.verdict] || VERDICT_STYLE.untested;
    const mat = new THREE.MeshBasicMaterial({ color: style.glass.clone(), toneMapped: false });
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.h), mat);
    glass.position.copy(center);
    glass.userData.roomIndex = i;
    scene.add(glass);
    pickables.push(glass);

    let light = null;
    if (style.light) {
      light = new THREE.PointLight(style.light, style.lightI, 7, 1.6);
      light.position.copy(center).add(new THREE.Vector3(0, 0, 1.1));
      scene.add(light);
    }
    let ghost = null;
    if (req.verdict === 'haunted') {
      ghost = new THREE.Sprite(new THREE.SpriteMaterial({ map: ghostTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      ghost.scale.set(0.9, 1.35, 1);
      ghost.position.copy(center).add(new THREE.Vector3(0.15, 0.1, 0.35));
      ghost.userData.phase = Math.random() * 6;
      scene.add(ghost);
    }
    rooms.push({ req, slot: s, center, glass, light, ghost, base: style.glass.clone() });
  });
}

// ---------- UI ----------
const $ = (id) => document.getElementById(id);
let active = -1;

function renderList(reqs) {
  const nav = $('rooms');
  nav.replaceChildren();
  reqs.forEach((req, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    const dot = document.createElement('span'); dot.className = `dot ${req.verdict}`;
    const id = document.createElement('span'); id.className = 'rid'; id.textContent = `R${req.id}`;
    const t = document.createElement('span'); t.className = 'rt'; t.textContent = req.title;
    b.append(dot, id, t);
    b.title = req.title;
    b.addEventListener('click', () => (mode === 'inside' ? interior.placeAt(i) : select(i)));
    nav.append(b);
  });
}

function renderTally(reqs) {
  const n = (v) => reqs.filter((r) => r.verdict === v).length;
  $('nGuarded').textContent = n('guarded');
  $('nHaunted').textContent = n('haunted');
  $('nUntested').textContent = n('untested');
}

function showDetail(req) {
  $('dId').textContent = `Requirement ${req.id}`;
  const v = $('dVerdict');
  v.textContent = req.verdict;
  v.className = `verdict ${req.verdict}`;
  $('dTitle').textContent = req.title;
  const m = req.mutants || { total: 0, killed: 0 };
  $('dMeta').textContent =
    req.verdict === 'untested' ? 'No test claims to validate this requirement.'
    : req.verdict === 'guarded' ? `All ${m.total} mutants in its code were caught by its tests.`
    : `${m.total - m.killed} of ${m.total} mutants survived while every citing test stayed green.`;
  const ul = $('dSurvivors');
  ul.replaceChildren();
  (req.survivors || []).forEach((s) => {
    const li = document.createElement('li');
    const loc = document.createElement('div'); loc.className = 'loc'; loc.textContent = `${s.file}:${s.line}`;
    const d = document.createElement('del'); d.textContent = `- ${s.original}`;
    const a = document.createElement('ins'); a.textContent = `+ ${s.mutated || '(removed)'}`;
    li.append(loc, d, document.createElement('br'), a);
    ul.append(li);
  });
  $('dTests').textContent = req.tests && req.tests.length ? `Citing tests: ${req.tests.join(' · ')}` : '';
  $('detail').style.display = 'block';
}

// ---------- camera moves ----------
let flight = null;
function flyTo(pos, target, ms = 1400) {
  flight = { from: camera.position.clone(), fromT: controls.target.clone(), to: pos, toT: target, t0: performance.now(), ms };
}
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function select(i) {
  if (i < 0 || i >= rooms.length) {
    // requirement without a window (more requirements than rooms): list + detail only
    const reqs = window.__wraith.requirements;
    if (reqs[i]) { active = i; markList(); showDetail(reqs[i]); }
    return;
  }
  active = i;
  markList();
  const r = rooms[i];
  showDetail(r.req);
  flyTo(r.center.clone().add(new THREE.Vector3(1.6, 0.4, 10)), r.center.clone().add(new THREE.Vector3(0.9, -1.4, 0)));
}

function home() {
  active = -1;
  markList();
  $('detail').style.display = 'none';
  flyTo(HOME.pos.clone(), HOME.target.clone());
}

function markList() {
  [...$('rooms').children].forEach((b, i) => b.classList.toggle('active', i === active));
}

$('back').addEventListener('click', home);
addEventListener('keydown', (e) => {
  if (mode === 'outside' && e.key === 'Escape') home();
  if (mode === 'inside' && e.key.toLowerCase() === 'e' && interior.atFrontDoor()) leave();
});

// picking
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
let hover = -1;
function pick(e) {
  ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObjects(pickables)[0];
  return hit ? hit.object.userData.roomIndex : -1;
}
let downAt = null;
renderer.domElement.addEventListener('pointerdown', (e) => { downAt = [e.clientX, e.clientY]; });
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5) return;
  if (mode !== 'outside') return;
  if (pickDoor(e)) { enter(-1); return; }
  const i = pick(e);
  if (i >= 0) select(i);
});
renderer.domElement.addEventListener('pointermove', (e) => {
  if (mode !== 'outside') { renderer.domElement.style.cursor = 'grab'; return; }
  hover = pick(e);
  renderer.domElement.style.cursor = hover >= 0 || pickDoor(e) ? 'pointer' : '';
});

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  if (interior) interior.resize();
});

// ---------- inside / outside ----------
let mode = 'outside';
let interior = null;
const hint = $('hint');
const doorPick = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 3.2), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
doorPick.position.set(0, 2.1, 1.6);
scene.add(doorPick);
function pickDoor(e) {
  ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  return ray.intersectObject(doorPick).length > 0;
}
function enter(i) {
  mode = 'inside';
  flight = null;
  controls.enabled = false;
  interior.placeAt(i);
  interior.setActive(true);
  renderPass.scene = interior.scene;
  renderPass.camera = interior.camera;
  document.body.classList.add('inside');
  if (i < 0) { $('detail').style.display = 'none'; active = -1; markList(); }
}
function leave() {
  mode = 'outside';
  interior.setActive(false);
  renderPass.scene = scene;
  renderPass.camera = camera;
  document.body.classList.remove('inside');
  home();
}
$('enterBtn').addEventListener('click', () => enter(-1));
$('leaveBtn').addEventListener('click', leave);
$('walkIn').addEventListener('click', () => enter(active));

// ---------- load ----------
const draco = new DRACOLoader().setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/');
const loader = new GLTFLoader().setDRACOLoader(draco);

const [gltf, slots, data] = await Promise.all([
  loader.loadAsync('./assets/mansion.glb'),
  fetch('./assets/rooms.json').then((r) => r.json()),
  loadVerdicts(),
]);

gltf.scene.traverse((o) => {
  if (o.isMesh) {
    o.castShadow = true;
    o.receiveShadow = true;
    o.material.metalness = 0;
  }
});
scene.add(gltf.scene);

window.__wraith = data;
interior = window.__interior = createInterior({
  requirements: data.requirements, renderer, loader,
  onRoom: (i) => {
    active = i; markList();
    if (i >= 0) showDetail(data.requirements[i]); else $('detail').style.display = 'none';
  },
});
$('specName').textContent = data.spec || 'unnamed';
if (data.sample) $('sample').style.display = 'block';
renderTally(data.requirements);
renderList(data.requirements);
buildRooms(slots.rooms, data.requirements);

$('loading').style.opacity = 0;
setTimeout(() => $('loading').remove(), 900);
flyTo(HOME.pos.clone(), HOME.target.clone(), 3200);

// ---------- loop ----------
const clock = new THREE.Clock();
let last = 0;
renderer.setAnimationLoop(() => {
  const t = clock.getElapsedTime();
  const dt = Math.min(0.05, t - last); last = t;
  if (mode === 'inside') {
    interior.update(dt, t);
    hint.classList.toggle('door', interior.atFrontDoor());
    composer.render();
    return;
  }

  if (flight) {
    const k = Math.min(1, (performance.now() - flight.t0) / flight.ms);
    const e = ease(k);
    camera.position.lerpVectors(flight.from, flight.to, e);
    controls.target.lerpVectors(flight.fromT, flight.toT, e);
    if (k >= 1) flight = null;
  }
  controls.enabled = !flight;
  controls.update();

  rooms.forEach((r, i) => {
    const boost = i === hover ? 1.3 : 1;
    if (r.req.verdict === 'haunted') {
      const flicker = 0.75 + 0.25 * Math.sin(t * 7.3 + i) * Math.sin(t * 2.1 + i * 3);
      r.glass.material.color.copy(r.base).multiplyScalar(flicker * boost);
      if (r.light) r.light.intensity = VERDICT_STYLE.haunted.lightI * flicker;
      const g = r.ghost;
      g.position.y = r.center.y + 0.1 + Math.sin(t * 1.3 + g.userData.phase) * 0.18;
      g.position.x = r.center.x + 0.15 + Math.sin(t * 0.7 + g.userData.phase) * 0.12;
      g.material.opacity = 0.55 + 0.35 * Math.sin(t * 2 + g.userData.phase);
    } else {
      r.glass.material.color.copy(r.base).multiplyScalar(boost);
    }
  });

  mists.forEach((m) => {
    m.position.x += Math.sin(t * 0.1 + m.userData.phase) * m.userData.speed * 0.02;
    m.material.opacity = 0.25 + 0.1 * Math.sin(t * 0.3 + m.userData.phase);
  });

  composer.render();
});
