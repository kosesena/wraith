import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { decoratePorch, windowSilhouette, modelShadow } from './porch-decor.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createInterior } from './interior.js';
import { createGhost, Input, Walker } from './ghost.js';
import { startAudio, creak, thunder, cackle, setMuted, isMuted } from './audio.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { addBats, addLeaves, candleCluster, cornerWeb, addWitch, addWitchFlyby } from './halloween.js';
import { createCat } from './companion.js';
import { createLightPool } from './lightpool.js';

// ---------- data ----------
const params = new URLSearchParams(location.search);
// ?live: follow the Crew as it works. The Warden's script cron keeps live/warden.json (its state and
// the last scan) and live/verdicts.json; live/crew.json, when present, carries the other bots' states,
// the meeting and what each bot says. The page polls them and redraws the house when a scan lands.
const LIVE = params.has('live');
const CREW_URL = params.get('crew') || 'http://localhost:5476';   // the Kiro Crew dashboard
const VERDICTS_URL = params.get('verdicts') || (LIVE ? './live/verdicts.json' : './verdicts.json');

// The house has 12 lit windows. A spec with more acceptance criteria than that is shown one room per
// requirement (R1, R2 ...): a room is haunted if any of its criteria is, untested if any is and none
// is haunted, guarded only when all are; its survivors are the union of theirs.
const WINDOWS = 12;
export function groupByRequirement(data) {
  if (!data || !Array.isArray(data.requirements) || data.requirements.length <= WINDOWS) return data;
  const groups = new Map();
  for (const r of data.requirements) {
    const major = String(r.id).split('.')[0];
    if (!groups.has(major)) groups.set(major, []);
    groups.get(major).push(r);
  }
  const rank = { haunted: 2, untested: 1, guarded: 0 };
  const requirements = [...groups.entries()].map(([major, list]) => {
    const worst = list.reduce((w, r) => (rank[r.verdict] > rank[w] ? r.verdict : w), 'guarded');
    const seen = new Set(), survivors = [];
    for (const r of list) for (const sv of r.survivors) { const k = `${sv.file}:${sv.line}:${sv.mutated}`; if (!seen.has(k)) { seen.add(k); survivors.push(sv); } }
    return {
      id: major,
      title: `${list.length} criteria: ${list.map((r) => `R${r.id} ${r.verdict}`).join(' · ')}. ${list[0].title}`,
      verdict: worst,
      tests: [...new Set(list.flatMap((r) => r.tests))],
      mutants: { total: list.reduce((n, r) => n + r.mutants.total, 0), killed: list.reduce((n, r) => n + r.mutants.killed, 0) },
      survivors,
      criteria: list,
    };
  });
  return { ...data, requirements, grouped: true };
}

async function loadVerdicts() {
  try {
    const r = await fetch(VERDICTS_URL, { cache: 'no-store' });
    if (!r.ok) throw new Error(String(r.status));
    return groupByRequirement(await r.json());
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
// the moon never moves and almost everything it lights stands still, so the shadow map (two million
// triangles drawn a second time) is refreshed every few frames instead of every frame
renderer.shadowMap.autoUpdate = false;
let shadowFrame = 0;
document.body.prepend(renderer.domElement);

const NIGHT = new THREE.Color(0x0a0f1f);
const scene = new THREE.Scene();
scene.background = NIGHT.clone();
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

// a big orange harvest moon, mottled with maria and craters, with a warm halo; now and then a
// witch on her broom crosses it, a few bats wheel about it
const moonTex = (() => {
  // painted in code to read like the real thing: a limb-darkened disc, dark maria from layered value
  // noise, bright highlands, and craters with a shadowed wall and a lit rim
  const S = 1024, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), R = S * 0.34, cx = S / 2, cy = S / 2;
  // a faint, wide glow that fades out with no visible edge, like moonlight in a hazy sky
  const halo = g.createRadialGradient(cx, cy, R * 0.98, cx, cy, S / 2);
  halo.addColorStop(0, 'rgba(255,226,180,0.16)'); halo.addColorStop(0.2, 'rgba(255,214,165,0.08)');
  halo.addColorStop(0.5, 'rgba(255,205,155,0.03)'); halo.addColorStop(1, 'rgba(255,200,150,0)');
  g.fillStyle = halo; g.fillRect(0, 0, S, S);
  let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const N = 64, grid = Array.from({ length: N * N }, rnd);
  const lerp = (a, b, t) => a + (b - a) * t, sm = (t) => t * t * (3 - 2 * t);
  const vnoise = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), xf = sm(x - xi), yf = sm(y - yi);
    const v = (i, j) => grid[((j % N + N) % N) * N + ((i % N + N) % N)];
    return lerp(lerp(v(xi, yi), v(xi + 1, yi), xf), lerp(v(xi, yi + 1), v(xi + 1, yi + 1), xf), yf); };
  const fbm = (x, y) => { let a = 0, amp = 0.55, f = 1; for (let o = 0; o < 5; o++) { a += amp * vnoise(x * f, y * f); amp *= 0.5; f *= 2.1; } return a; };
  const img = g.getImageData(0, 0, S, S), d = img.data;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = (x - cx) / R, dy = (y - cy) / R, r2 = dx * dx + dy * dy;
    if (r2 > 1) continue;
    const mu = Math.sqrt(1 - r2);                              // limb darkening
    const sea = fbm(dx * 2.2 + 3, dy * 2.2 + 7);               // maria
    const fine = fbm(dx * 14, dy * 14);                        // regolith grain
    let v = 0.78 + (fine - 0.5) * 0.18;
    if (sea > 0.52) v -= Math.min(0.32, (sea - 0.52) * 1.6);
    v *= 0.55 + 0.45 * Math.pow(mu, 0.5);
    const i = (y * S + x) * 4, edge = Math.min(1, (1 - Math.sqrt(r2)) * R / 2);
    d[i] = 255 * Math.min(1, v * 1.12); d[i + 1] = 255 * Math.min(1, v * 0.74); d[i + 2] = 255 * Math.min(1, v * 0.42); d[i + 3] = 255 * edge;
  }
  g.putImageData(img, 0, 0);
  // halo again over the edge, then craters
  g.save(); g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.clip();
  for (let i = 0; i < 140; i++) {
    const a = rnd() * Math.PI * 2, rr = Math.sqrt(rnd()) * R * 0.95, x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
    const r = (rnd() < 0.08 ? 18 + rnd() * 26 : 2 + rnd() * 9) * (1 - (rr / R) * 0.4);
    const fl = 1 - (rr / R) * 0.5;                              // craters foreshorten towards the limb
    g.save(); g.translate(x, y); g.rotate(a); g.scale(fl, 1);
    g.fillStyle = 'rgba(70,30,8,0.28)'; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,225,170,0.22)'; g.beginPath(); g.arc(r * 0.18, r * 0.18, r * 0.8, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(255,230,180,0.25)'; g.lineWidth = Math.max(1, r * 0.12); g.beginPath(); g.arc(0, 0, r, Math.PI * 0.1, Math.PI * 1.0); g.stroke();
    g.restore();
  }
  // a rayed crater, like Tycho
  const tx = cx + R * 0.15, ty = cy + R * 0.55;
  for (let i = 0; i < 26; i++) { const a = rnd() * Math.PI * 2, L = R * (0.3 + rnd() * 0.6); g.strokeStyle = 'rgba(255,230,190,0.07)'; g.lineWidth = 3 + rnd() * 5; g.beginPath(); g.moveTo(tx, ty); g.lineTo(tx + Math.cos(a) * L, ty + Math.sin(a) * L); g.stroke(); }
  g.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
})();
const moonSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: moonTex, fog: false, depthWrite: false, transparent: true }));
// the real moon: a NASA-derived surface map (three.js examples) on a sphere, tinted to a harvest
// orange and lit from the side, in front of the painted halo
const moonBall = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.22, 1.04, 0.8), fog: false }));
new THREE.TextureLoader().load('./assets/textures/moon.jpg', (t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; moonBall.material.map = t; moonBall.material.needsUpdate = true; });
moonBall.rotation.y = -Math.PI / 2;   // the familiar near side towards the house
scene.add(moonBall);
moonSprite.position.set(-30, 40, -82);
moonSprite.scale.setScalar(60);   // huge, hanging just above the roofs; the whole disc clears the horizon
moonBall.position.copy(moonSprite.position).add(new THREE.Vector3(0, 0, 1)); moonBall.scale.setScalar(60 * 0.34);   // fills the painted disc
scene.add(moonSprite);
const silhouette = (draw, w = 256, h = 128) => {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
  g.fillStyle = '#0b0608'; g.strokeStyle = '#0b0608'; g.lineCap = 'round'; draw(g, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
};
// witch on a broom, flying left to right, cloak streaming behind
const witchTex = silhouette((g, w, h) => {
  g.lineWidth = 5; g.beginPath(); g.moveTo(w * 0.06, h * 0.64); g.lineTo(w * 0.86, h * 0.56); g.stroke();
  g.beginPath(); g.moveTo(w * 0.06, h * 0.64); g.lineTo(w * -0.02, h * 0.52); g.lineTo(w * 0.0, h * 0.78); g.fill();       // bristles
  g.beginPath(); g.moveTo(w * 0.44, h * 0.6); g.quadraticCurveTo(w * 0.5, h * 0.36, w * 0.58, h * 0.34); g.lineTo(w * 0.62, h * 0.58); g.fill();   // body
  g.beginPath(); g.moveTo(w * 0.5, h * 0.4); g.quadraticCurveTo(w * 0.3, h * 0.36, w * 0.18, h * 0.5); g.quadraticCurveTo(w * 0.34, h * 0.48, w * 0.46, h * 0.56); g.fill();   // cloak
  g.beginPath(); g.arc(w * 0.6, h * 0.28, h * 0.07, 0, Math.PI * 2); g.fill();                                               // head
  g.beginPath(); g.moveTo(w * 0.53, h * 0.24); g.lineTo(w * 0.69, h * 0.22); g.lineTo(w * 0.56, h * 0.02); g.fill();      // hat
  g.beginPath(); g.moveTo(w * 0.66, h * 0.29); g.lineTo(w * 0.71, h * 0.32); g.lineTo(w * 0.65, h * 0.33); g.fill();      // nose
  g.lineWidth = 3; g.beginPath(); g.moveTo(w * 0.57, h * 0.44); g.lineTo(w * 0.7, h * 0.55); g.stroke();                   // arm to broom
  g.beginPath(); g.moveTo(w * 0.52, h * 0.58); g.lineTo(w * 0.5, h * 0.78); g.stroke();                                     // leg
});
const flyer = new THREE.Sprite(new THREE.SpriteMaterial({ map: witchTex, fog: false, depthWrite: false, transparent: true }));
flyer.scale.set(10, 5, 1); flyer.renderOrder = 2; flyer.visible = false; scene.add(flyer);
let broomWitch = null;   // the sculpted witch on her broomstick replaces the flat silhouette once loaded
const BROOM_YAW = Math.PI / 2;   // broadside to the camera, flying left to right
const batTex = silhouette((g, w, h) => {
  const x = w / 2, y = h / 2, s = h / 40;
  g.beginPath(); g.moveTo(x, y);
  g.quadraticCurveTo(x - 20 * s, y - 18 * s, x - 46 * s, y - 6 * s); g.quadraticCurveTo(x - 34 * s, y + 2 * s, x - 30 * s, y + 12 * s);
  g.quadraticCurveTo(x - 18 * s, y + 4 * s, x, y + 12 * s);
  g.quadraticCurveTo(x + 18 * s, y + 4 * s, x + 30 * s, y + 12 * s); g.quadraticCurveTo(x + 34 * s, y + 2 * s, x + 46 * s, y - 6 * s);
  g.quadraticCurveTo(x + 20 * s, y - 18 * s, x, y); g.fill();
}, 128, 64);
const moonBats = Array.from({ length: 5 }, (_, i) => {
  const b = new THREE.Sprite(new THREE.SpriteMaterial({ map: batTex, fog: false, depthWrite: false, transparent: true }));
  b.userData = { r: 18 + i * 4.5, sp: 0.18 + i * 0.05, ph: i * 1.7, s: 2.4 + (i % 3) * 0.7 }; scene.add(b); return b;
});
function moonTick(t) {
  const m = moonSprite.position;
  // the witch crosses every 26 s, rising slightly, bobbing on her broom
  const k = (t % 26) / 9;
  const fly = broomWitch || flyer;
  fly.visible = k < 1; if (broomWitch) flyer.visible = false;
  if (fly.visible) fly.position.set(m.x - 48 + k * 96, m.y - 8 + k * 12 + Math.sin(t * 3) * 0.6, m.z + 26);
  if (broomWitch) broomWitch.rotation.z = Math.sin(t * 3) * 0.06;
  moonBats.forEach((b) => {
    const { r, sp, ph, s } = b.userData, a = t * sp + ph;
    b.position.set(m.x + Math.cos(a) * r, m.y + Math.sin(a * 1.3) * r * 0.5, m.z + 24 + (b.userData.ph % 3));
    b.scale.set(s * (0.55 + 0.45 * Math.abs(Math.sin(t * 9 + ph))), s * 0.5, 1);   // wings beat
  });
}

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
const texLoader = new THREE.TextureLoader();
function pbrTiled(name, metres, span, tint = 0xffffff) {
  const load = (k, srgb) => {
    const t = texLoader.load(`./assets/textures/${name}_${k}.jpg`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(span / metres, span / metres);
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return new THREE.MeshStandardMaterial({ color: tint, map: load('diff', true), normalMap: load('nor'), roughnessMap: load('rough') });
}
const ground = new THREE.Mesh(new THREE.CircleGeometry(160, 64), pbrTiled('forest_leaves_04', 1.5, 320, 0x6a6458));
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
  // window glass takes the very colours of the verdict dots in the list (--guarded, --haunted), a
  // little over 1 so the panes glow; brighter than that, guarded amber washed out to cream
  guarded: { glass: new THREE.Color(0xffa24a).multiplyScalar(1.2), light: 0xffa04a, lightI: 9 },
  haunted: { glass: new THREE.Color(0x6dffa8).multiplyScalar(1.1), light: 0x6dffa8, lightI: 5 },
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

const windowCuts = [];
let shadowFigures = [];
const shadowCache = new Map();
function paintCuts() {
  if (!shadowFigures.length) return;
  windowCuts.forEach((cut, i) => {
    const k = i % shadowFigures.length;
    if (!shadowCache.has(k)) { const [m, turn] = shadowFigures[k]; shadowCache.set(k, modelShadow(renderer, m, { turn })); }
    cut.material.map = shadowCache.get(k); cut.material.needsUpdate = true;
  });
}   // the shadows behind the guarded panes; replaced by model shadows once the models load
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
    // guarded panes get a Halloween cut-out (a cat, a witch, a spider, bats); haunted panes already
    // hold their ghost and untested panes are dark
    if (req.verdict === 'guarded') {
      const cut = new THREE.Mesh(new THREE.PlaneGeometry(s.w * 0.92, s.h * 0.92), new THREE.MeshBasicMaterial({ map: windowSilhouette(i), transparent: true, depthWrite: false }));
      cut.position.copy(center); cut.position.z += 0.012;
      scene.add(cut);
      windowCuts.push(cut);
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
    // a plain line for people who have never heard of a mutant: how many promises, how many with a bug
    const t = document.createElement('span'); t.className = 'rt'; t.textContent = plainRoom(req);
    b.append(dot, id, t);
    b.title = req.title;
    b.addEventListener('click', () => (mode === 'overview' ? select(i) : toInside(i)));
    nav.append(b);
  });
}

function plainRoom(req) {
  const list = req.criteria || [req];
  const n = (v) => list.filter((r) => r.verdict === v).length;
  const head = list.length > 1 ? `${list.length} promises` : 'one promise';
  if (n('haunted')) return `${head} · ${n('haunted')} haunted`;
  if (n('untested')) return `${head} · ${n('untested')} nobody checked`;
  return `${head} · all kept`;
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

// picking (overview only)
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
let hover = -1;
function pick(e) {
  ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObjects(pickables)[0];
  return hit ? hit.object.userData.roomIndex : -1;
}
function pickDoor(e) {
  ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  return ray.intersectObject(doorPick).length > 0;
}
let downAt = null;
renderer.domElement.addEventListener('pointerdown', (e) => { downAt = [e.clientX, e.clientY]; });
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5) return;
  if (mode !== 'overview') return;
  if (pickDoor(e)) { toYard(); return; }
  const i = pick(e);
  if (i >= 0) select(i);
});
renderer.domElement.addEventListener('pointermove', (e) => {
  if (mode !== 'overview') { renderer.domElement.style.cursor = 'grab'; return; }
  hover = pick(e);
  renderer.domElement.style.cursor = hover >= 0 || pickDoor(e) ? 'pointer' : '';
});

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  walkCam.aspect = innerWidth / innerHeight;
  walkCam.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  if (interior) interior.resize();
  if (innerComposer) innerComposer.setSize(innerWidth, innerHeight);
});

// ---------- modes: overview (orbit) · yard (ghost outside) · inside ----------
let mode = 'overview';
let interior = null;
let innerComposer = null;
let yard = null;          // Walker outside
let doorZ = 1.6;          // measured from the model after load
let porch = [];           // floor heights along the front path, measured after load
let doorAnim = null;      // { t0, from, to, then }
const hint = $('hint');
const input = new Input(renderer.domElement);
const walkCam = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.05, 400);

const doorPick = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 3.2), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
scene.add(doorPick);

// the front door is ours (the Meshy model's door is part of the facade), hinged on its left edge
const doorHinge = new THREE.Group();
const doorLeaf = new THREE.Mesh(
  new THREE.BoxGeometry(1.24, 2.4, 0.07),
  new THREE.MeshStandardMaterial({ color: 0x1d120c, roughness: 0.55 }),
);
doorLeaf.position.set(0.62, 1.2, 0);
doorHinge.add(doorLeaf);
const knob = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 8), new THREE.MeshStandardMaterial({ color: 0xb08a4a, metalness: 0.8, roughness: 0.3 }));
knob.position.set(1.08, 1.1, 0.06);
doorHinge.add(knob);
scene.add(doorHinge);
const doorGlow = new THREE.Mesh(new THREE.PlaneGeometry(1.24, 2.4), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.6, 0.28).multiplyScalar(1.6), toneMapped: false }));
scene.add(doorGlow);
const doorSpill = new THREE.PointLight(0xffa860, 0, 9, 1.6);
scene.add(doorSpill);

const fade = $('fade');
const fadeTo = (v) => new Promise((res) => { fade.style.opacity = v; setTimeout(res, 550); });

function setHud(m) {
  document.body.classList.toggle('inside', m === 'inside');
  document.body.classList.toggle('yard', m === 'yard');
  $('leaveBtn').textContent = m === 'inside' ? 'Step outside' : 'Overview';
}

function useCamera(cam, sc) { renderPass.scene = sc; renderPass.camera = cam; }

function toOverview() {
  mode = 'overview';
  input.setEnabled(false);
  yardGhost.group.visible = false;
  yardCat.group.visible = false;
  useCamera(camera, scene);
  setHud('overview');
  home();
}

function toYard({ fromInside = false } = {}) {
  startAudio();
  mode = 'yard';
  flight = null;
  controls.enabled = false;
  $('detail').style.display = 'none'; active = -1; markList();
  yardGhost.group.visible = true;
  yardCat.group.visible = true;
  if (fromInside) {
    yard.place(0, doorZ + 1.4, porchAt(doorZ + 1.4), 0);
    yard.facing = Math.PI;
  } else {
    yard.place(0, YARD.zFront - 1.6, 0, 0);   // just inside the gate, facing the house
  }
  yardCat.reset(yard.pos, yard.floor);
  useCamera(walkCam, scene);
  input.setEnabled(true);
  setHud('yard');
}

function toInside(i) {
  startAudio();
  mode = 'inside';
  flight = null;
  controls.enabled = false;
  yardGhost.group.visible = false;
  yardCat.group.visible = false;
  interior.placeAt(i);
  input.setEnabled(true);
  useCamera(interior.camera, interior.scene);
  setHud('inside');
  if (i < 0) { $('detail').style.display = 'none'; active = -1; markList(); }
}

const nearDoor = () => yard && Math.abs(yard.pos.x) < 1.4 && yard.pos.z - doorZ < 2.8 && yard.pos.z > doorZ;

// The front door opens by itself as Kiro floats up the porch and closes again behind it; walking
// through the doorway steps inside with a short blink, and walking back out of the hall steps outside.
let doorOpen = false, passing = false;
function swingDoor(open) {
  if (open === doorOpen) return;
  doorOpen = open;
  if (open) creak();
  doorAnim = { t0: performance.now(), from: doorHinge.rotation.y, to: open ? -1.75 : 0, ms: open ? 1100 : 1500 };
}
const blink = (v) => new Promise((res) => { fade.style.transitionDuration = '0.22s'; fade.style.opacity = v; setTimeout(res, 230); });
async function walkInside() {
  if (passing) return;
  passing = true;
  await blink(1);
  toInside(-1);
  await blink(0);
  fade.style.transitionDuration = '';
  passing = false;
}
async function walkOutside() {
  if (passing) return;
  passing = true;
  await blink(1);
  toYard({ fromInside: true });
  doorHinge.rotation.y = -1.75; doorOpen = true; doorAnim = null;
  await blink(0);
  fade.style.transitionDuration = '';
  passing = false;
}
const openDoorAndEnter = () => { swingDoor(true); };
async function stepOutside() { await walkOutside(); }

addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (mode === 'overview' && k === 'escape') home();
  if (mode === 'yard' && k === 'escape') toOverview();
  if (mode === 'yard' && k === 'e' && nearDoor()) openDoorAndEnter();
  if (mode === 'inside' && k === 'e') {
    if (interior.atFrontDoor()) stepOutside();
    else if (interior.canSit()) interior.toggleSit();
    // feedback goes to the Crew itself: E next to a bot opens its chat in the Kiro Crew dashboard
    else { const bot = interior.nearBot(); if (bot) openTalk(bot); }
  }
});
$('enterBtn').addEventListener('click', () => toYard());
$('leaveBtn').addEventListener('click', () => (mode === 'inside' ? stepOutside() : toOverview()));
$('walkIn').addEventListener('click', () => toInside(active));
const mute = $('muteBtn');
mute.addEventListener('click', () => { setMuted(!isMuted()); mute.textContent = isMuted() ? 'Sound off' : 'Sound on'; });

// floor height of the porch path in front of the door (the ghost floats, so this only needs to be close)
function porchAt(z) {
  if (!porch.length || z < porch[0].z || z > porch[porch.length - 1].z) return 0;
  const i = Math.min(porch.length - 2, Math.floor((z - porch[0].z) / 0.25));
  const a = porch[i], b = porch[i + 1];
  return a.y + (b.y - a.y) * THREE.MathUtils.clamp((z - a.z) / 0.25, 0, 1);
}
const YARD = { x: 21.5, zFront: 19.5, zBack: -15.5 };
const obstacles = [];   // { x, z, r } circles: tree trunks, graves, lamp posts
function yardBlocked(x, z) {
  if (Math.abs(x) > YARD.x || z > YARD.zFront || z < YARD.zBack) return true;
  if (obstacles.some((o) => Math.hypot(x - o.x, z - o.z) < o.r)) return true;
  const lane = Math.abs(x) < 0.95 && z > doorZ + (doorOpen ? 0.1 : 0.3);
  if (lane) return false;
  if (x > -8 && x < 8 && z > -6.2 && z < 2.0) return true;
  if (Math.abs(x) < 2.9 && z >= 2.0 && z < 4.6) return true;
  return false;
}

// ---------- load ----------
const draco = new DRACOLoader().setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/');
const loader = new GLTFLoader().setDRACOLoader(draco);
// the witch on a broomstick who crosses the moon (Meshy community, CC0): an unpainted sculpt, so she is
// drawn as a dark silhouette with a faint rim, like the moon lighting her from behind
loader.loadAsync('./assets/props/broom-witch.glb').then((g) => {
  const w = g.scene, bb = new THREE.Box3().setFromObject(w), sz = bb.getSize(new THREE.Vector3());
  w.scale.setScalar(11 / Math.max(sz.x, sz.z));
  const nb = new THREE.Box3().setFromObject(w), c = nb.getCenter(new THREE.Vector3());
  w.position.sub(c);
  const mat = new THREE.MeshBasicMaterial({ color: 0x0b0812, fog: false });
  w.traverse((o) => { if (o.isMesh) { o.material = mat; o.renderOrder = 2; } });
  const h = new THREE.Group(); h.add(w); h.rotation.y = BROOM_YAW; h.visible = false;
  scene.add(h); broomWitch = h;
}).catch(() => {});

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
gltf.scene.updateMatrixWorld(true);

// measure the door and the porch path once
{
  const r = new THREE.Raycaster(new THREE.Vector3(0, 1.9, 30), new THREE.Vector3(0, 0, -1));
  const hit = r.intersectObject(gltf.scene, true)[0];
  if (hit) doorZ = hit.point.z;
  for (let z = doorZ + 0.2; z <= doorZ + 7; z += 0.25) {
    r.set(new THREE.Vector3(0, 2.2, z), new THREE.Vector3(0, -1, 0));
    const h = r.intersectObject(gltf.scene, true)[0];
    porch.push({ z, y: h ? Math.max(0, h.point.y) : 0 });
  }
  const sill = porchAt(doorZ + 0.3);
  doorHinge.position.set(-0.62, sill, doorZ + 0.04);
  doorGlow.position.set(0, sill + 1.2, doorZ - 0.02);
  doorSpill.position.set(0, sill + 1.6, doorZ + 0.8);
  doorPick.position.set(0, sill + 1.3, doorZ + 0.3);
}

// ---------- the yard: gravel path, iron fence and gate, lamps, dead trees, graves, lightning ----------
async function buildYard() {
  const get = (n) => loader.loadAsync(`./assets/props/${n}.glb`).then((g) => g.scene).catch(() => null);
  const [gate, lamp, tree, graves, stump, pumpkins, skeleton, skullPumpkin, raven, cauldron, scarecrow, arch, reaper, villain, boneHeap, candleMonster] = await Promise.all(['gate', 'streetlamp', 'deadtree', 'graves', 'stump', 'pumpkins', 'skeleton', 'skullpumpkin', 'raven', 'cauldron', 'scarecrow', 'arch', 'reaper', 'pumpkinvillain', 'boneheap', 'candlemonster'].map(get));
  const put = (src, x, z, rot = 0, sc = 1, block = 0) => {
    if (!src) return null;
    const o = cloneSkinned(src);
    o.position.set(x, 0, z); o.rotation.y = rot; o.scale.setScalar(sc);
    o.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    scene.add(o);
    if (block) obstacles.push({ x, z, r: block });
    return o;
  };
  // gravel path from the gate to the porch steps
  const pathLen = YARD.zFront - (doorZ + 4.4);
  const path = new THREE.Mesh(new THREE.PlaneGeometry(2.6, pathLen), pbrTiled('gravel_stones', 2, pathLen, 0x8a8680));
  path.material.map.repeat.set(1.3, pathLen / 2); path.material.normalMap.repeat.copy(path.material.map.repeat); path.material.roughnessMap.repeat.copy(path.material.map.repeat);
  path.rotation.x = -Math.PI / 2; path.position.set(0, 0.012, (YARD.zFront + doorZ + 4.4) / 2);
  path.receiveShadow = true;
  scene.add(path);
  // wrought iron fence: instanced pickets with spear tips and two rails, gap for the gate
  const iron = new THREE.MeshStandardMaterial({ color: 0x15130f, metalness: 0.6, roughness: 0.55 });
  const runs = [
    [[-YARD.x - 0.3, YARD.zFront + 0.3], [-1.5, YARD.zFront + 0.3]], [[1.5, YARD.zFront + 0.3], [YARD.x + 0.3, YARD.zFront + 0.3]],
    [[YARD.x + 0.3, YARD.zFront + 0.3], [YARD.x + 0.3, YARD.zBack - 0.3]], [[YARD.x + 0.3, YARD.zBack - 0.3], [-YARD.x - 0.3, YARD.zBack - 0.3]],
    [[-YARD.x - 0.3, YARD.zBack - 0.3], [-YARD.x - 0.3, YARD.zFront + 0.3]],
  ];
  const posts = [];
  runs.forEach(([a, b]) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.floor(len / 0.16);
    for (let i = 0; i <= n; i++) { const t = i / n; posts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
    [0.25, 1.55].forEach((h) => {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.05, 0.04), iron);
      rail.position.set((a[0] + b[0]) / 2, h, (a[1] + b[1]) / 2);
      rail.rotation.y = -Math.atan2(b[1] - a[1], b[0] - a[0]);
      scene.add(rail);
    });
  });
  const picket = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.014, 0.014, 1.7, 6), iron, posts.length);
  const tip = new THREE.InstancedMesh(new THREE.ConeGeometry(0.035, 0.14, 6), iron, posts.length);
  const m4 = new THREE.Matrix4();
  posts.forEach(([x, z], i) => {
    const lean = (Math.random() - 0.5) * 0.04;   // the old fence is not quite straight
    m4.makeRotationZ(lean).setPosition(x, 0.85, z); picket.setMatrixAt(i, m4);
    m4.makeRotationZ(lean).setPosition(x + lean * 1.7, 1.77, z); tip.setMatrixAt(i, m4);
  });
  picket.castShadow = true;
  scene.add(picket, tip);
  put(gate, 0, YARD.zFront + 0.3, 0, 1.0);
  // street lamps either side of the path, each with a warm pool of light
  [[-2.1, YARD.zFront - 3], [2.1, YARD.zFront - 3], [-2.1, doorZ + 7.5], [2.1, doorZ + 7.5]].forEach(([x, z], i) => {
    put(lamp, x, z, x < 0 ? Math.PI / 2 : -Math.PI / 2, 0.95, 0.35);
    const l = new THREE.PointLight(0xffc27a, 9, 11, 1.8);
    l.position.set(x, 3.45, z);
    scene.add(l);
    yardLamps.push({ l, phase: i * 1.7 });
  });
  // dead trees and a stump
  [[-12, 9, 0.3, 1.25], [13.5, 11, 2.1, 1.4], [-17, -5, 4.0, 1.1], [17.5, -7, 1.0, 1.3], [-7.5, 16.5, 5.2, 0.9], [10, -12.5, 3.3, 1.15], [-19.5, 15.5, 1.7, 1.0],
    [-14.5, -12.5, 2.2, 1.35], [5, -14.5, 0.6, 1.5], [-1.5, -16.5, 3.9, 1.6], [16, -13.5, 5.1, 1.3], [-6.5, -17.5, 1.4, 1.45]]
    .forEach(([x, z, r, s]) => put(tree, x, z, r, s, 0.6 * s));
  put(stump, 6.5, 16, 1.2, 0.8, 0.7);
  // the family plot
  [[-14.5, 3.5, 0.5], [-17.5, 11.5, -0.35], [14.5, 2.5, 2.7], [16.5, 15, 3.4]].forEach(([x, z, r]) => put(graves, x, z, r, 1, 1.3));

  // Halloween: jack-o'-lanterns on the steps, by the gate and among the graves, each lit from inside
  const porchY = porchAt(doorZ + 0.8);
  [[-1.5, doorZ + 5.0, 0.4, 0.8], [1.55, doorZ + 5.1, -0.5, 0.75], [-2.0, YARD.zFront - 1.3, 0.2, 0.85], [2.1, YARD.zFront - 1.1, -0.3, 0.8], [-13.2, 5.4, 0.9, 0.7], [15.6, 4.8, 2.4, 0.65]]
    .forEach(([x, z, r, s]) => {
      const o = put(pumpkins, x, z, r, s, 0.5 * s);
      if (!o) return;
      o.traverse((m) => { if (m.isMesh) { m.material = m.material.clone(); m.material.emissive = new THREE.Color(0xff8a2a); m.material.emissiveMap = m.material.map; m.material.emissiveIntensity = 0.35; } });
      const l = new THREE.PointLight(0xff8a30, 3.5, 5, 1.8);
      l.position.set(x, 0.45 * s + 0.2, z + 0.3);
      scene.add(l);
      yardLamps.push({ l, phase: x * 3.1, base: 3.5, fast: true });
    });
  // shadows behind the guarded windows, rendered from the real figures in this garden
  Promise.all(['witch', 'bat-skeleton'].map((n) => loader.loadAsync(`./assets/props/${n}.glb`).then((g) => g.scene).catch(() => null))).then(([witchM, skelM]) => {
    shadowFigures = [[reaper, 0], [witchM, Math.PI / 2], [villain, 0.25], [skelM, 0], [scarecrow, 0], [witchM, -0.4], [reaper, -0.6]].filter(([m]) => m);
    paintCuts();
  });
  // floating witch hats, a jack-o'-lantern arch over the steps, lanterns and neon skeletons along
  // the path, and a skeleton hand on the front door (porch-decor.js)
  decoratePorch({ scene, loader, doorZ, porchAt, doorHinge, knob, yardZFront: YARD.zFront, yardTicks, yardLamps, obstacles });
  // the garden from the Meshy community (all CC0; see CREDITS.md): a great tree, a mossy stone head,
  // monsters and reapers among the graves, a picnic table with a skeleton passed out on it, a witch cat
  // in her cauldron and a broom by the door, PumpKing rocking on his throne, a ghost breaking out of a
  // window and the Violet Wraith on the roof
  {
    const houseBox = new THREE.Box3().setFromObject(gltf.scene);
    const yardModel = (name, h, x, z, rot = 0, { y = null, block = 0, tick = null, tilt = null, glow = 0.35, tint = null } = {}) => loader.loadAsync(`./assets/props/${name}.glb`).then((g) => {
      const m = g.scene, bb = new THREE.Box3().setFromObject(m), sz = bb.getSize(new THREE.Vector3());
      m.scale.setScalar(h / Math.max(sz.y, 1e-3));
      const nb = new THREE.Box3().setFromObject(m), c = nb.getCenter(new THREE.Vector3());
      m.position.set(-c.x, -nb.min.y, -c.z);
      // the garden is dark: each figure gives off a little of its own colour so it reads at night
      m.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = true; o.receiveShadow = true;
        if (o.material?.map && glow > 0) { o.material.emissive = new THREE.Color(1, 1, 1); o.material.emissiveMap = o.material.map; o.material.emissiveIntensity = glow; o.material.needsUpdate = true; }
        // a moonlit tint: darker and greyer, so a bright daytime model sits in the night
        if (tint && o.material) {
          o.material.color = new THREE.Color(...tint);
          o.material.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114))), diffuseColor.rgb, 0.35);'); };
          o.material.needsUpdate = true;
        }
      });
      const holder = new THREE.Group(); holder.add(m);
      holder.position.set(x, y ?? 0, z); holder.rotation.y = rot;
      if (tilt) holder.rotation.set(tilt[0], rot, tilt[1]);
      holder.userData.noCull = true;
      scene.add(holder);
      if (block) obstacles.push({ x, z, r: block });
      if (tick) yardTicks.push((t) => tick(holder, t));
      return { holder, model: m, gltf: g };
    }).catch(() => null);
    // reapers and monsters slowly turn to watch the ghost while it is near, then look back to the path
    const watch = (x, z, rest, range = 14) => { let f = rest; return (o) => {
      if (!yard) return;
      const dx = yard.pos.x - x, dz = yard.pos.z - z;
      const want = Math.hypot(dx, dz) < range ? Math.atan2(dx, dz) : rest;
      f += Math.atan2(Math.sin(want - f), Math.cos(want - f)) * 0.02;
      o.rotation.y = f;
    }; };
    yardModel('big-tree', 10, -15.5, 6.5, 0.4, { block: 1.4, glow: 0, tint: [0.42, 0.46, 0.55] });
    // a dark wood behind the house: the great tree loaded once and cloned at different sizes, with
    // bare dead trees between them, so the mansion stands against a forest
    yardModel('big-tree', 9, -9, -13, 1.1, { glow: 0, tint: [0.34, 0.38, 0.46] }).then((r) => {
      if (!r) return;
      [[-17, -19, 2.3, 11], [-12.5, -22, 0.4, 13], [-4, -20, 4.1, 12], [3, -23, 1.7, 14], [8.5, -18.5, 5.5, 10],
        [14.5, -21, 2.9, 12.5], [20, -17.5, 0.9, 10], [-21, -14, 3.6, 9.5], [0, -27, 2.0, 15], [-9, -28, 5.0, 14], [11, -28, 1.2, 15]]
        .forEach(([x, z, rot, h]) => {
          const c = r.holder.clone(true);
          c.position.set(x, 0, z); c.rotation.y = rot; c.scale.setScalar(h / 9);
          scene.add(c);
        });
    });
    yardModel('stone-head', 3.2, 15.5, 13.5, -0.6, { block: 1.3, tick: watch(15.5, 13.5, -0.6, 12) });
    yardModel('maw-monster', 2.4, -10.5, 15.5, 0.7, { block: 0.7, tick: watch(-10.5, 15.5, 0.7) });
    yardModel('gelatinous-wraith', 2.6, 13.5, 3.5, -1.0, { block: 0.7, glow: 0.06, tint: [0.4, 0.44, 0.46], tick: ((look) => (o, t) => { o.position.y = 0.15 + Math.sin(t * 0.8) * 0.12; look(o); })(watch(13.5, 3.5, -1.0)) });
    yardModel('reaper', 4.6, 8.5, 17.0, -0.4, { block: 0.9, tick: watch(8.5, 17.0, -0.4) });
    yardModel('harbinger-desolation', 4.2, -6.5, 18.0, 0.3, { block: 0.9, tick: watch(-6.5, 18.0, 0.3) });
    // a coven in the garden: each witch turns to watch the ghost (all Meshy community, CC0)
    [['lantern-witch', 2.4, 3.4, 17.6, -0.3], ['magenta-witch', 2.3, 17.5, 16.0, -2.4], ['hollow-witch', 2.2, 5.2, 11.5, -0.6],
      ['robed-witch', 2.3, -17.0, 13.0, 2.2], ['hooded-cauldron-witch', 2.0, -16.5, 4.0, 1.6], ['three-witches', 2.3, 16.0, -1.5, -1.4],
      ['cat-witch', 2.2, -4.5, 13.8, 0.5], ['harvest-witch', 2.6, 18.6, 3.0, -1.6], ['skull-staff-witch', 2.3, -18.8, 8.5, 1.6],
      ['pumpkin-bearer-witch', 2.3, 9.8, 9.0, -0.9], ['pumpkin-trio', 2.1, -14.5, -9.5, 1.0], ['barovian-witch', 2.3, 11.5, 13.0, -0.8]]
      .forEach(([n, h, x, z, r]) => yardModel(n, h, x, z, r, { block: 0.6, glow: 0.12, tick: watch(x, z, r) }));
    // the bony witch keeps the door, across the porch from the cat
    yardModel('skeleton-witch', 1.9, -1.8, doorZ + 1.5, 0.3, { y: porchAt(doorZ + 1.5), block: 0.4, glow: 0.12 });
    // PumpKing rocks on his throne
    yardModel('pumpking', 2.2, -12.0, 11.0, 0.9, { block: 0.9, tick: (o, t) => { o.rotation.x = Math.sin(t * 1.1) * 0.06; } });
    // a weathered picnic table with a skeleton passed out across it
    yardModel('picnic-table', 0.85, -12.5, 1.0, 0.25, { block: 1.3 }).then((r) => {
      if (!r) return;
      // sitting on the bench, passed out face-down on the table, arms sprawled across it (bones posed
      // by hand: the rigged skeleton has no sitting clip)
      const off = 0.8;
      yardModel('bench-skeleton', 1.75, -12.5 + Math.sin(0.25) * off, 1.0 + Math.cos(0.25) * off, 0.25 + Math.PI, { y: -0.42 }).then((sk) => {
        if (!sk) return;
        const POSE = { LeftUpLeg: [-1.5, 0, 0.1], RightUpLeg: [-1.5, 0, -0.1], LeftLeg: [1.5, 0, 0], RightLeg: [1.5, 0, 0],
          Spine: [0.6, 0, 0], Spine2: [0.5, 0, 0.05], Neck: [0.3, 0, 0], Head: [0.2, 0.5, 0.35],
          LeftArm: [-0.5, 0, -0.9], RightArm: [-0.5, 0, 0.9] };
        sk.model.traverse((o) => {
          const p = o.isBone && POSE[o.name.replace('mixamorig', '')];
          if (p) { o.rotateX(p[0]); o.rotateY(p[1]); o.rotateZ(p[2]); }
        });
      });
    });
    // by the front door, the witch cat in her cauldron; the witch's broom lies by her bubbling cauldron
    // among the graves (the BOO ghost greets visitors in the hall, inside)
    yardModel('cauldron-cat', 0.75, 1.75, doorZ + 1.4, -0.5, { y: porchAt(doorZ + 1.4), block: 0.4 });
    yardModel('broom', 1.6, -9.1, 9.9, 1.2, { tilt: [0.32, 0.0], glow: 0.12 });
    // a ghost breaking out of a first-floor window, and the Violet Wraith keeping watch on the roof
    {
      const rc = new THREE.Raycaster();
      const hitAt = (x, y, z, dir) => { rc.set(new THREE.Vector3(x, y, z), dir); return rc.intersectObject(gltf.scene, true)[0]; };
      const front = hitAt(4.2, 6.2, 30, new THREE.Vector3(0, 0, -1));
      if (front) yardModel('wall-ghost', 1.5, 4.2, front.point.z + 0.15, 0, { y: 5.4 });
      const roof = hitAt(-4.3, houseBox.max.y + 5, (houseBox.min.z + houseBox.max.z) / 2 + 1.5, new THREE.Vector3(0, -1, 0));
      if (roof) yardModel('violet-wraith', 3.2, -4.3, (houseBox.min.z + houseBox.max.z) / 2 + 1.5, 0.2, { y: roof.point.y - 0.1, tick: (o, t) => { o.rotation.y = 0.2 + Math.sin(t * 0.4) * 0.25; } });
      // a green-faced witch reaching out of a window, a ragged ghost lunging out of another, a wraith
      // breaking through the west wall, a frost wraith leaning on the east wall, Emberjack on the roof
      if (front) {
        const fz = front.point.z;
        yardModel('emerald-witch', 2.3, -5.203, fz + 0.5, 0, { y: 5.15, glow: 0.3 });   // window F2-1 (assets/rooms.json)
        yardModel('window-ghost', 2.5, -3.094, fz + 0.35, 0, { y: 1.75, glow: 0.4, tilt: [0.38, 0],
          tick: (o, t) => { const k = Math.max(0, Math.sin(t * 0.7)); o.position.z = fz + 0.35 + k * k * 0.8; o.rotation.x = 0.38 + k * 0.15; } });
      }
      const midZ = (houseBox.min.z + houseBox.max.z) / 2;
      const west = hitAt(-30, 4.5, midZ, new THREE.Vector3(1, 0, 0));
      if (west) yardModel('wall-wraith', 2.0, west.point.x - 0.2, midZ + 1.2, -Math.PI / 2, { y: 3.6, glow: 0.15 });
      const east = hitAt(30, 1.5, midZ - 1.5, new THREE.Vector3(-1, 0, 0));
      // the frost wraith dives head first into the east wall: head and shoulders already through, the rest
      // of it and its trailing rags still outside
      if (east) yardModel('frost-wraith', 2.6, east.point.x + 0.2, midZ - 1.5, 0, { y: 1.3, glow: 0.3 });
      const roofE = hitAt(4.3, houseBox.max.y + 5, midZ + 1.5, new THREE.Vector3(0, -1, 0));
      if (roofE) yardModel('emberjack', 2.4, 4.3, midZ + 1.5, -0.2, { y: roofE.point.y - 0.1, glow: 0.3 });
    }
  }
  // figures: a skeleton rocking on the porch with a pumpkin in its lap, a skull and a lantern by the door,
  // a raven watching the gate and a witch's cauldron bubbling among the graves
  const sk = put(skeleton, 3.5, doorZ + 4.9, -0.7, 1.15, 0.7);
  if (sk) { yardTicks.push((t) => { sk.rotation.x = Math.sin(t * 1.15) * 0.07; }); }
  const sp = put(skullPumpkin, -3.2, doorZ + 4.6, 0.5, 1.2, 0.5);
  if (sp) {
    const l = new THREE.PointLight(0xff8a30, 2.6, 4, 1.8); l.position.set(-2.95, 0.4, doorZ + 4.95); scene.add(l);
    yardLamps.push({ l, phase: 4.2, base: 2.6, fast: true });
  }
  const rv = put(raven, -3.3, YARD.zFront - 2.2, Math.PI / 2, 1.0, 0.4);
  if (rv) {
    let look = 0, next = 0, target = 0;
    yardTicks.push((t) => {
      if (t > next) { next = t + 1.5 + Math.random() * 3.5; target = (Math.random() - 0.5) * 1.6; }
      look += (target - look) * 0.25;                      // birds turn their heads in quick snaps
      rv.rotation.y = Math.PI / 2 + look;
      rv.position.y = Math.max(0, Math.sin(t * 0.7) * 0.0);
    });
  }
  const cx0 = -10.5, cz0 = 9.0;
  const WITCH_OFF = [0, 0, 0];   // the model's offset from the pot, so her cauldron sits where the old one stood
  const cauldronObj = put(cauldron, cx0, cz0, 0.6, 1.0, 1.0);
  if (cauldronObj) {
    const fire = new THREE.PointLight(0xff7a2a, 5, 6, 1.8); fire.position.set(cx0, 0.25, cz0); scene.add(fire);
    const brew = new THREE.PointLight(0x7dff6a, 3, 5, 1.8); brew.position.set(cx0, 1.3, cz0); scene.add(brew);
    yardLamps.push({ l: fire, phase: 1.3, base: 5, fast: true }, { l: brew, phase: 2.9, base: 3, fast: true });
    // the witch who keeps the brew: on the far side of the pot, facing the path, stirring with a
    // long ladle while her other claw hovers over the steam (modelled in Blender for WRAITH)
    // the witch who keeps the brew: a sculpted witch stirring her own black cauldron (Meshy community,
    // CC0; see CREDITS.md). Her cauldron takes the place of the old pot, so the fire, the green light and
    // the rising bubbles still come from it
    loader.loadAsync('./assets/props/cauldron-witch.glb').then((g) => {
      const w = g.scene, box = new THREE.Box3().setFromObject(w);
      w.scale.setScalar(2.3 / (box.max.y - box.min.y));
      const nb = new THREE.Box3().setFromObject(w), c = nb.getCenter(new THREE.Vector3());
      const holder = new THREE.Group(); w.position.set(-c.x, -nb.min.y, -c.z); holder.add(w);
      holder.position.set(cx0 + WITCH_OFF[0], 0, cz0 + WITCH_OFF[1]); holder.rotation.y = WITCH_OFF[2];
      w.traverse((m) => { if (m.isMesh) { m.castShadow = true; if (m.material?.map) { m.material.emissive = new THREE.Color(1, 1, 1); m.material.emissiveMap = m.material.map; m.material.emissiveIntensity = 0.12; } } });
      scene.add(holder); obstacles.push({ x: holder.position.x, z: holder.position.z, r: 0.9 });
      cauldronObj?.traverse((m) => { if (m.isMesh) m.visible = false; });
      yardTicks.push((t) => { holder.rotation.z = Math.sin(t * 1.1) * 0.015; });   // she sways over the pot
      window.__witch = holder;
    }).catch(() => {});
    // green steam curling up out of the pot
    const tex = new THREE.CanvasTexture((() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(160,255,140,0.8)'); gr.addColorStop(1, 'rgba(160,255,140,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return c; })());
    const puffs = Array.from({ length: 22 }, (_, i) => {
      const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      m.userData.phase = i / 22; scene.add(m); return m;
    });
    yardTicks.push((t) => puffs.forEach((m) => {
      const k = (t * 0.25 + m.userData.phase) % 1;
      m.position.set(cx0 + Math.sin(k * 9 + m.userData.phase * 20) * 0.25 * k, 1.05 + k * 2.4, cz0 + Math.cos(k * 7 + m.userData.phase * 13) * 0.25 * k);
      m.scale.setScalar(0.35 + k * 1.1);
      m.material.opacity = (1 - k) * 0.45;
    }));
  }

  // a scarecrow keeping watch over the family plot, creaking in the wind
  const sc = put(scarecrow, -18.0, 6.6, 1.45, 1.0, 0.5);
  if (sc) yardTicks.push((t) => {
    const gust = Math.max(0, Math.sin(t * 0.23)) ** 3;
    sc.rotation.z = Math.sin(t * 0.9) * 0.02 + Math.sin(t * 2.3) * 0.015 * gust;
    sc.rotation.y = 1.45 + Math.sin(t * 0.5) * 0.04 * (0.4 + gust);
  });

  // the twisted-tree arch over the path, its jack-o'-lantern burning, with a hanging sign
  const archZ = YARD.zFront - 3.6;
  const ar = put(arch, 0, archZ, 0, 1.0);
  if (ar) {
    obstacles.push({ x: -1.65, z: archZ, r: 0.5 }, { x: 1.65, z: archZ, r: 0.5 });
    ar.traverse((m) => { if (m.isMesh) { m.material = m.material.clone(); m.material.emissive = new THREE.Color(0xff7a20); m.material.emissiveMap = m.material.map; m.material.emissiveIntensity = 0.18; } });
    const head = new THREE.PointLight(0xff8a30, 10, 9, 1.7); head.position.set(0, 4.3, archZ + 0.9); scene.add(head);
    yardLamps.push({ l: head, phase: 0.7, base: 10, fast: true });
    const c = document.createElement('canvas'); c.width = 512; c.height = 160;
    const g = c.getContext('2d');
    g.fillStyle = '#2a1a10'; g.fillRect(0, 0, 512, 160);
    for (let i = 0; i < 8; i++) { g.fillStyle = `rgba(0,0,0,${0.08 + Math.random() * 0.1})`; g.fillRect(0, i * 20 + Math.random() * 6, 512, 2); }
    g.fillStyle = '#e8c690'; g.font = '700 74px "Cormorant Garamond", serif'; g.textAlign = 'center'; g.fillText('WRAITH', 256, 92);
    g.font = 'italic 26px "Cormorant Garamond", serif'; g.fillText('enter if your tests dare', 256, 136);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.53, 0.05), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 }));
    sign.position.set(0, 3.0, archZ + 0.25);
    scene.add(sign);
    [-0.7, 0.7].forEach((dx) => { const ch = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.55), new THREE.MeshStandardMaterial({ color: 0x222222, metalness: 0.8 })); ch.position.set(dx, 3.52, archZ + 0.25); scene.add(ch); });
    yardTicks.push((t) => { sign.rotation.z = Math.sin(t * 0.8) * 0.03; sign.rotation.x = Math.sin(t * 0.6) * 0.04; });
  }

  // the reaper waits by the eastern graves and slowly turns to watch the ghost go by
  const rp = put(reaper, 11.8, 5.6, -1.2, 1.0, 0.6);
  if (rp) {
    const cold = new THREE.PointLight(0x8fa8ff, 2.2, 6, 1.8); cold.position.set(11.3, 2.6, 6.2); scene.add(cold);
    let facing = -1.2;
    yardTicks.push((t) => {
      const dx = yard.pos.x - 11.8, dz = yard.pos.z - 5.6;
      const want = Math.hypot(dx, dz) < 10 ? Math.atan2(dx, dz) : -1.2;
      facing += Math.atan2(Math.sin(want - facing), Math.cos(want - facing)) * 0.015;
      rp.rotation.y = facing;
      rp.scale.y = 1 + Math.sin(t * 0.8) * 0.006;      // the robe rises and falls, as if breathing
    });
  }

  // community models (CC0, see CREDITS.md):
  // a pumpkin-headed villain in a top hat keeps the front door, on the porch beside it, wisps
  // curling round him; he turns to watch whoever comes up the steps
  const vx = 1.75, vz = doorZ + 2.5, vy = porchAt(vz);
  const vl = put(villain, vx, vz, -0.3, 1.0, 0.6);
  if (vl) {
    vl.position.y = vy;
    const glow = new THREE.PointLight(0xa060ff, 3, 5, 1.8); glow.position.set(vx - 0.3, vy + 1.6, vz + 0.8); scene.add(glow);
    yardLamps.push({ l: glow, phase: 2.2, base: 3 });
    yardTicks.push((t) => {
      const look = yard ? Math.atan2(yard.pos.x - vx, yard.pos.z - vz) : -0.3;
      vl.rotation.y += (THREE.MathUtils.clamp(look, -1.2, 0.6) - vl.rotation.y) * 0.03;
      vl.position.y = vy + Math.sin(t * 1.1) * 0.03;
    });
  }
  // a heap of old bones among the western graves
  put(boneHeap, -15.0, 13.8, 0.8, 1.0, 0.8);
  // a melting candle monster shuffling by the porch path, its wick still burning
  const cm = put(candleMonster, 2.9, doorZ + 6.2, -0.4, 1.0, 0.4);
  if (cm) {
    const wick = new THREE.PointLight(0xffa040, 2.4, 4, 1.8); wick.position.set(2.9, 0.95, doorZ + 6.3); scene.add(wick);
    yardLamps.push({ l: wick, phase: 5.1, base: 2.4, fast: true });
    yardTicks.push((t) => { cm.rotation.z = Math.sin(t * 1.7) * 0.03; });
  }

  // candles on the porch either side of the door
  yardTicks.push(candleCluster(scene, new THREE.Vector3(-1.05, porchY, doorZ + 0.9), 6), candleCluster(scene, new THREE.Vector3(1.05, porchY, doorZ + 0.9), 5));
  // cobwebs strung across the fence corners and the gate posts
  const fy = 1.5;
  [[-YARD.x - 0.3, YARD.zFront + 0.3, 1, -1], [YARD.x + 0.3, YARD.zFront + 0.3, -1, -1], [-YARD.x - 0.3, YARD.zBack - 0.3, 1, 1], [YARD.x + 0.3, YARD.zBack - 0.3, -1, 1]]
    .forEach(([x, z, dx, dz]) => cornerWeb(scene, new THREE.Vector3(x, fy, z), new THREE.Vector3(dx, 0, 0), new THREE.Vector3(0, 0, dz), 1.3, 0.12));
  cornerWeb(scene, new THREE.Vector3(-1.55, 2.6, YARD.zFront + 0.3), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, -1, 0), 0.9, 0.05);
}
const yardTicks = [];
const tickBats = addBats(scene, { count: 18, center: new THREE.Vector3(0, 14, -1) });
const tickLeaves = addLeaves(scene, { count: 160, area: 21, top: 10 });
const tickFlyby = addWitchFlyby(scene, { getTarget: () => (yard ? new THREE.Vector3(yard.pos.x, yard.floor, yard.pos.z) : new THREE.Vector3()), onClosest: () => cackle() });
const tickWitch = addWitch(scene, { from: new THREE.Vector3(-85, 41, -84), to: new THREE.Vector3(45, 52, -84) });
const yardLamps = [];
const lightning = { next: 8 + Math.random() * 10, t: -1 };
buildYard();

const yardGhost = createGhost(loader);
yardGhost.lantern.userData.keep = true;
// the yard's lamps, pumpkins, windows and candles share a pool of the fourteen nearest lights
const yardPool = createLightPool(scene, 14);
const poolViewer = new THREE.Vector3();
let yardPoolAdopted = -1;
yardGhost.group.visible = false;
scene.add(yardGhost.group);
const yardCat = createCat(loader);
yardCat.group.visible = false;
scene.add(yardCat.group);
yard = new Walker({
  camera: walkCam, ghost: yardGhost, input, distance: 4.2,
  canStand: (x, z) => !yardBlocked(x, z),
  floorAt: (x, z) => porchAt(z) * (Math.abs(x) < 1.4 ? 1 : 0),
});

window.__wraith = data;
interior = window.__interior = createInterior({
  requirements: data.requirements, loader, input,
  onRoom: (i) => {
    active = i; markList();
    if (i >= 0) showDetail(data.requirements[i]); else $('detail').style.display = 'none';
  },
});
// interior gets its own post chain: ambient occlusion grounds furniture in corners and under tables
const pmrem = new THREE.PMREMGenerator(renderer);
interior.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
interior.scene.environmentIntensity = 0.12;
innerComposer = new EffectComposer(renderer);
innerComposer.addPass(new RenderPass(interior.scene, interior.camera));
const gtao = new GTAOPass(interior.scene, interior.camera, innerWidth, innerHeight);
gtao.updateGtaoMaterial({ radius: 0.5, distanceExponent: 1.5, thickness: 1.0, scale: 1.2 });
gtao.blendIntensity = 0.9;
innerComposer.addPass(gtao);
// threshold 1.0: the cream Crew hall must not bloom into a haze; lamps, candles and glows still do
innerComposer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.45, 0.45, 1.0));
innerComposer.addPass(new OutputPass());
window.__yard = yard; window.__door = () => doorZ; window.__scene = scene;
$('specName').textContent = data.spec || 'unnamed';
if (data.sample) $('sample').style.display = 'block';
renderTally(data.requirements);
renderList(data.requirements);
buildRooms(slots.rooms, data.requirements);

// a fresh scan landed: take the old panes, ghosts and lights down and light the house again
function rebuildRooms(next) {
  for (const r of rooms) {
    [r.glass, r.light, r.ghost].forEach((o) => { if (o) { scene.remove(o); o.geometry?.dispose?.(); o.material?.dispose?.(); } });
  }
  windowCuts.forEach((c) => { scene.remove(c); c.geometry.dispose(); c.material.dispose(); });
  rooms.length = 0; pickables.length = 0; windowCuts.length = 0;
  data.requirements = next.requirements; data.spec = next.spec;
  $('specName').textContent = next.spec || 'unnamed';
  $('sample').style.display = 'none';
  renderTally(next.requirements); renderList(next.requirements);
  buildRooms(slots.rooms, next.requirements);
  paintCuts();
}

// talk to a Crew bot where it stands: the message goes to the workshop as feedback or a change
// request (serve.py /live/change), which the Butler takes to the crew
let talkWait = null;   // the message waiting for its answer from Kiro Crew (scripts/talk-relay.py)
function openTalk(bot) {
  $('talkBox')?.remove();
  const box = document.createElement('div'); box.id = 'talkBox';
  box.style.cssText = 'position:fixed;left:50%;bottom:72px;transform:translateX(-50%);width:min(520px,92vw);background:rgba(18,12,26,.95);border:1px solid rgba(255,170,90,.4);border-radius:14px;padding:12px 14px;z-index:40;color:#f2e8dc;font:13px/1.45 Inter,system-ui,sans-serif';
  box.innerHTML = `<div style="color:#ffb070;font-weight:700;margin-bottom:6px">Talk to the ${bot.name}</div>
    <div style="display:flex;gap:8px"><input id="talkText" placeholder="Feedback, or a change you want…" style="flex:1;border-radius:8px;border:1px solid rgba(255,255,255,.18);background:rgba(0,0,0,.35);color:#f2e8dc;padding:8px 10px;font:inherit">
    <button id="talkSend" style="border:0;border-radius:8px;background:#ff8a2a;color:#1a0f08;font-weight:700;padding:8px 12px;cursor:pointer">Send</button></div>
    <div style="margin-top:6px;color:#9a8c80;font-size:12px">Your message goes to the ${bot.name} in Kiro Crew; a change request goes on to the Butler. Esc to close.</div>`;
  document.body.append(box);
  const input = $('talkText');
  input.focus();
  input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') $('talkSend').click(); if (e.key === 'Escape') box.remove(); });
  $('talkSend').addEventListener('click', async () => {
    const text = input.value.trim();
    if (!text) return;
    await fetch('./live/talk', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bot: bot.key, text }) }).catch(() => {});
    talkWait = { bot, text, since: Date.now() };
    box.innerHTML = `<div style="color:#ffb070;font-weight:700">You → ${bot.name}</div><div style="margin:4px 0 8px">${text.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))}</div><div id="talkReply" style="color:#cdbfb0">The ${bot.name} is answering in Kiro Crew…</div>`;
  });
}

// under the Play button: the proof page, every delivered version, and a box to ask for a change
function showDelivery(p, open) {
  let box = $('deliveryBox');
  if (!box) {
    box = document.createElement('div'); box.id = 'deliveryBox';
    box.style.cssText = 'position:fixed;left:50%;top:158px;transform:translateX(-50%);width:min(520px,92vw);background:rgba(18,12,26,.92);border:1px solid rgba(255,170,90,.35);border-radius:14px;padding:12px 14px;z-index:20;color:#f2e8dc;font:13px/1.45 Inter,system-ui,sans-serif';
    document.body.append(box);
  }
  const key = JSON.stringify([p.version, p.proof, (p.versions || []).length, open]);
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const vers = (p.versions || []).slice().reverse().map((v) => `<div>v${v.version} · ${esc(v.at)} · ${v.guarded}/${v.total} guarded${v.change ? ` · “${esc(v.change)}”` : ' · first delivery'} · <a href="${esc(v.url)}" target="_blank" style="color:#ffb070">play</a> · <a href="${esc(v.proof)}" target="_blank" style="color:#ffb070">proof</a></div>`).join('');
  box.innerHTML = `${p.proof ? `<a href="${esc(p.proof)}" target="_blank" style="color:#ff9a3c;font-weight:700">View the proof: every requirement and the evidence that guards it</a>` : ''}
    ${vers ? `<div style="margin-top:8px;color:#cdbfb0">${vers}</div>` : ''}
    ${open ? `<div style="display:flex;gap:8px;margin-top:10px"><input id="changeText" placeholder="Ask the Butler for a change…" style="flex:1;border-radius:8px;border:1px solid rgba(255,255,255,.18);background:rgba(0,0,0,.35);color:#f2e8dc;padding:8px 10px;font:inherit">
      <button id="changeSend" style="border:0;border-radius:8px;background:#ff8a2a;color:#1a0f08;font-weight:700;padding:8px 12px;cursor:pointer">Send</button></div>` : ''}`;
  $('changeSend')?.addEventListener('click', async () => {
    const text = $('changeText').value.trim();
    if (!text) return;
    $('changeSend').disabled = true; $('changeSend').textContent = 'Sent';
    await fetch('./live/change', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) }).catch(() => {});
  });
}

function showOptions(opts) {
  if ($('optionsPanel')) return;
  const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const panel = document.createElement('div'); panel.id = 'optionsPanel';
  panel.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:min(980px,94vw);max-height:86vh;overflow:auto;background:rgba(18,12,26,.96);border:1px solid rgba(255,170,90,.4);border-radius:18px;padding:22px 24px;z-index:30;color:#f4e9dc;font-family:Inter,system-ui,sans-serif;box-shadow:0 20px 80px rgba(0,0,0,.6)';
  const cards = opts.options.map((o) => `
    <div style="flex:1 1 260px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.1);border-radius:14px;padding:16px;display:flex;flex-direction:column;gap:10px">
      <div style="display:flex;gap:6px">${(o.palette || []).map((c) => `<span style="width:28px;height:28px;border-radius:8px;background:${esc(c)};border:1px solid rgba(255,255,255,.2)"></span>`).join('')}</div>
      <div style="font-size:18px;font-weight:700">${esc(o.id)} · ${esc(o.title)}</div>
      <div style="font-size:14px;line-height:1.45;color:#e8d9c8">${esc(o.pitch)}</div>
      <div style="font-size:12px;color:#b9a99a;line-height:1.5">${Object.entries(o.settings || {}).map(([k, v]) => `${esc(k)}: <b>${esc(typeof v === 'object' ? JSON.stringify(v) : v)}</b>`).join(' · ')}</div>
      <div style="font-size:12px;color:#d9a46a">${esc(o.tradeoff)}</div>
      <button data-opt="${esc(o.id)}" style="margin-top:auto;padding:10px;border-radius:10px;border:0;background:#ff8a2a;color:#1a0f08;font-weight:700;cursor:pointer">Choose ${esc(o.id)}</button>
    </div>`).join('');
  const qs = (opts.questions || []).map((q) => `<li>${esc(q)}</li>`).join('');
  panel.innerHTML = `
    <div style="font-size:12px;letter-spacing:.12em;color:#ffb070;text-transform:uppercase">Kiro Crew · proposal</div>
    <div style="font-size:24px;font-weight:700;margin:4px 0 14px">Three ways to make it. Which one?</div>
    <div style="display:flex;gap:14px;flex-wrap:wrap">${cards}</div>
    ${qs ? `<div style="margin-top:16px;font-size:13px;color:#cdbfb0"><b>Before we build, please confirm:</b><ul style="margin:6px 0 0 18px;line-height:1.5">${qs}</ul></div>` : ''}
    <textarea id="optNote" placeholder="Anything to change? (optional)" style="margin-top:12px;width:100%;min-height:54px;border-radius:10px;border:1px solid rgba(255,255,255,.15);background:rgba(0,0,0,.3);color:#f4e9dc;padding:10px;font:inherit;font-size:13px"></textarea>`;
  document.body.append(panel);
  panel.querySelectorAll('button[data-opt]').forEach((btn) => btn.addEventListener('click', async () => {
    panel.querySelectorAll('button').forEach((x) => { x.disabled = true; });
    btn.textContent = 'Sent to the Butler…';
    await fetch('./live/choice', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ option: btn.dataset.opt, note: $('optNote').value }) }).catch(() => {});
  }));
}

if (LIVE) {
  const pill = document.createElement('div'); pill.id = 'livePill'; pill.className = 'hud';
  pill.style.cssText = 'position:fixed;left:50%;top:70px;transform:translateX(-50%);padding:8px 16px;border-radius:999px;background:var(--panel);border:1px solid var(--line);font-size:12px;color:var(--muted);z-index:20';
  pill.textContent = 'Kiro Crew · waiting for the Warden';
  document.body.append(pill);
  let stamp = '';
  const getJSON = (u) => fetch(u, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const poll = async () => {
    const [crew, warden] = await Promise.all([getJSON('./live/crew.json'), getJSON('./live/warden.json')]);
    const bots = { ...(warden?.bots || {}), ...(crew?.bots || {}) };
    const directing = document.body.classList.contains('touring');   // the tour directs the crew meanwhile
    if (!directing) for (const [k, st] of Object.entries(bots)) interior.setBotState(k, st);
    if (!directing && crew && 'meeting' in crew) interior.setMeeting(crew.meeting);
    if (crew?.lines) interior.setLines(crew.lines);
    if (talkWait) {
      const rep = await getJSON('./live/talk-reply.json');
      if (rep && !rep.pending && rep.bot === talkWait.bot.key && rep.text === talkWait.text && rep.at * 1000 >= talkWait.since - 2000) {
        interior.botSay(rep.bot, rep.reply);
        const el = $('talkReply');
        if (el) el.innerHTML = `<b style="color:#ffb070">${talkWait.bot.name}:</b> ${rep.reply.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))}${rep.change ? '<div style="margin-top:6px;color:#7dffb0">Taken to the Butler as a change request.</div>' : ''}`;
        talkWait = null;
      }
    }
    const phase = crew?.phase || warden?.phase;
    const say = { scanning: `Warden is scanning ${warden?.project || ''}…`, done: `Warden: ${warden?.tally?.guarded || 0} guarded · ${warden?.tally?.haunted || 0} haunted · gate ${warden?.gatePassed ? 'passed' : 'failed'}`, error: 'Warden: the scan failed' };
    pill.textContent = `Kiro Crew · ${crew?.status || say[phase] || 'idle'}`;
    // the workshop's proposal: three option cards; the customer's pick goes back through serve.py
    if (crew?.options) showOptions(crew.options); else $('optionsPanel')?.remove();
    // the workshop delivered a product: a Play button opens it
    if (crew?.product) {
      let play = $('playBtn');
      if (!play) {
        play = document.createElement('a'); play.id = 'playBtn'; play.target = '_blank'; play.rel = 'noopener';
        play.style.cssText = 'position:fixed;left:50%;top:112px;transform:translateX(-50%);padding:10px 20px;border-radius:999px;background:#ff8a2a;color:#1a0f08;font-weight:700;font-size:14px;text-decoration:none;z-index:20;box-shadow:0 0 24px rgba(255,138,42,.6)';
        document.body.append(play);
      }
      play.href = crew.product.url;
      play.textContent = `▶ Play ${crew.product.title}${crew.product.version ? ` v${crew.product.version}` : ''} · ${crew.product.guarded}/${crew.product.total} requirements guarded`;
      showDelivery(crew.product, crew.phase === 'delivered');
      showTimeline(crew.product.url.replace(/[^/]*$/, 'scans.json'));
    } else { $('playBtn')?.remove(); $('deliveryBox')?.remove(); }
    // the page already shows the last finished scan; redraw when a newer one lands
    const key = warden ? `${warden.phase}:${warden.updatedAt}` : '';
    if (stamp === '') stamp = key || 'none';
    else if (warden?.phase === 'done' && key !== stamp) {
      stamp = key;
      const v = await getJSON('./live/verdicts.json'); if (v) rebuildRooms(groupByRequirement(v));
    } else if (key) stamp = key;
    setTimeout(poll, 3000);
  };
  poll();
}

// the room list only when asked for
$('listBtn').addEventListener('click', () => {
  document.body.classList.toggle('showlist');
  $('listBtn').textContent = document.body.classList.contains('showlist') ? 'Hide rooms' : 'All rooms';
});
// ---------- the first visit: a title screen, then a guided tour ----------
// Like an app opened for the first time: nothing to read at the start, then one scene at a time. The
// camera goes to each thing, one short caption says what it is, and the visitor moves on with Next.
// The counters appear only when the tour explains them.
// the crew in the order it works, introduced in plain words; each bot says its own line in a bubble
const ALL_ASLEEP = { butler: 'sleep', scribe: 'sleep', gardener: 'sleep', warden: 'sleep', bughunter: 'sleep' };
const ALL_IDLE = { butler: 'idle', scribe: 'idle', gardener: 'idle', warden: 'idle', bughunter: 'idle' };
const ALL_MEET = { butler: 'meet', scribe: 'meet', gardener: 'meet', warden: 'meet', bughunter: 'meet', watchman: 'meet' };
const CREW_TOUR = [
  { key: 'butler', name: 'The Butler', room: "The Butler's room", door: '', say: '', line: 'A new order! Everyone to the meeting room.' },
  { key: 'scribe', name: 'Scribe', room: "The Scribe's room", door: 'After the meeting, everyone goes back to work. Let me introduce my crew, one by one. First, the <b>Scribe</b>.',
    say: '"I am the Scribe. I turn the customer\'s words into promises the app must keep. For Moonlit Sweets I wrote 62 of them, like <i>the ghost moves when you press the arrow</i> and <i>a sweet gives ten points</i>. Each promise is one window of this house."', line: 'Sixty-two promises. Every one can be checked.' },
  { key: 'gardener', name: 'Gardener', room: "The Gardener's room", door: 'Next door lives our <b>Gardener</b>.',
    say: '"I am the Gardener. I build the app and write its tests, and every test names the promise it checks. When an order is done, I write down what we learned, so the next app comes out better."', line: 'The game is built. All tests are green.' },
  { key: 'warden', name: 'Wraith Warden', room: "The Wraith Warden's room", door: 'The heart of our house: the <b>Wraith Warden</b>.',
    say: '"I am the Wraith Warden. Green tests are not proof, so I break the app on purpose, in small ways, and watch whether the tests notice. In this game they missed 49 of my bugs. Those windows turned green."', line: 'Green tests are not proof. Four promises are haunted.' },
  { key: 'bughunter', name: 'Bug Hunter', room: "The Bug Hunter's room", door: 'Then our <b>Bug Hunter</b>.',
    say: '"I am the Bug Hunter. The Warden gives me the list of hidden bugs, and I write sharper tests until each one is caught. Three rounds, and not one of the 49 was left."', line: 'Forty-nine hidden bugs. Not one left.' },
  { key: 'watchman', name: 'Night Watchman', room: "The Night Watchman's room", door: 'And last, our <b>Night Watchman</b>. He is rarely in his room: he walks the corridor.',
    say: '"I am the Night Watchman. I guard the gate: nothing leaves this house until every window is warm. When it is, I open the gate, and the customer gets the app with a page that proves every promise."', line: 'Every window is warm. The gate is open.' },
];

const tour = (() => {
  const pick = (v) => rooms.find((r) => r.req.verdict === v);
  const closeUp = (r) => [r.center.clone().add(new THREE.Vector3(0, -0.2, 4.6)), r.center.clone().add(new THREE.Vector3(0, -0.6, 0))];   // close enough that one window fills the frame, above the caption
  // a soft ring around the window the caption talks about, so there is no doubt which one it is
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.92, 1.0, 64), new THREE.MeshBasicMaterial({ color: 0xffb070, transparent: true, depthTest: false, fog: false, toneMapped: false }));
  ring.renderOrder = 999; ring.visible = false; scene.add(ring);
  const pulse = () => {
    if (!ring.visible) return;
    const k = 0.5 + 0.5 * Math.sin(performance.now() / 260);
    ring.material.opacity = 0.45 + 0.5 * k;
    requestAnimationFrame(pulse);
  };
  const mark = (r) => {
    if (!r) { ring.visible = false; return; }
    ring.position.copy(r.center).add(new THREE.Vector3(0, 0, 0.25));
    ring.scale.set(0.75, 1.15, 1);
    void pulse;   // no ring: the camera frames the one window instead (a ring read as clutter)
  };
  const door = () => { const y = porchAt(doorZ + 0.3); return [new THREE.Vector3(2.4, y + 2.6, doorZ + 9), new THREE.Vector3(0, y + 1.6, doorZ)]; };
  const wide = () => [HOME.pos.clone(), HOME.target.clone()];
  const n = (v) => rooms.filter((r) => r.req.verdict === v).length;
  const build = () => [
    { id: 'welcome', title: 'Hi, welcome to our mansion!', say: "I'm Kiro, the little ghost with the lantern. My crew and I build apps for customers, and we write tests that say <i>\"everything works\"</i>. This house is how we check that it really does.", cam: wide },
    pick('guarded') && { id: 'window-kept', title: 'Every window is a promise', say: 'Every window is one promise our app makes, like <i>"the ghost moves when you press the arrow"</i>. <b>Warm light means the promise is kept:</b> we broke the app here on purpose, and a test caught it.', cam: () => closeUp(pick('guarded')), room: () => pick('guarded') },
    pick('haunted') && { id: 'window-haunted', title: 'A haunted promise', say: '<b>Green means haunted.</b> We broke the app here too, and every test still said <i>"all good"</i>. A real bug could hide here, so our tests have to get better.', cam: () => closeUp(pick('haunted')), room: () => pick('haunted') },
    pick('untested') && { id: 'window-dark', title: 'A dark window', say: '<b>Dark means nobody checks this promise.</b> No test looks at it at all.', cam: () => closeUp(pick('untested')), room: () => pick('untested') },
    { id: 'count', title: 'The count', say: `Up here I keep count: <b>${n('guarded')}</b> promises kept, <b>${n('haunted')}</b> haunted, <b>${n('untested')}</b> not checked. We are done only when every window is warm.`, cam: wide, tally: true },
    { id: 'crew-inside', title: 'My crew lives inside', say: "Come in. I'll show you how we work, through one real order.", cam: door },
    { id: 'quiet-night', title: 'A quiet night', say: "When there's no work, my crew sleeps. Each of them has a room, and an armchair to nap in.", inside: ['butler', 'bot'], states: ALL_ASLEEP },
    { id: 'order', title: 'An order arrives', say: 'Then an order comes in. <b>Moonlit Sweets</b>, a sweet shop, wants a Halloween game for its website. The <b>Butler</b> wakes up first: he takes our orders.', inside: ['butler', 'bot'], states: { ...ALL_ASLEEP, butler: 'idle' }, line: 'A new order! Everyone to the meeting room.' },
    { id: 'meeting', title: 'The crew meets', say: 'We all meet round this table. The Butler reads the order, and everyone knows their part before work starts. Look around: the board shows every promise, and there is always coffee.', inside: ['meeting'], meeting: true, states: ALL_MEET, lines: { butler: 'Moonlit Sweets wants a game. Scribe, the promises first.', scribe: 'Every promise, written so it can be checked.' } },
    ...CREW_TOUR.filter((c) => c.key !== 'butler').flatMap((c) => [
      { id: `plate-${c.key}`, title: c.room, say: c.door, inside: [c.key, 'plate'], states: { ...ALL_IDLE, watchman: null, [c.key]: 'work' }, home: c.key === 'scribe' },
      { id: `meet-${c.key}`, title: `Meet the Kiro Crew: ${c.name}`, say: c.say, speaker: c.name, inside: [c.key, 'bot'], states: { ...ALL_IDLE, watchman: null, [c.key]: 'work' }, line: c.line },
    ]),
    { id: 'delivered', title: 'Delivered', say: 'Every window is warm, so the Night Watchman opens the gate. Moonlit Sweets gets the game, with a page that proves every promise. We meet once more, then go back to sleep until the next order.', inside: ['meeting'], meeting: true, states: ALL_MEET, lines: { butler: 'Delivered. Thank you, everyone.', watchman: 'Every promise proven.' } },
    { id: 'your-turn', title: "Now it's your turn", say: 'Walk around, click any window to read its promise, or come inside and press <b>E</b> next to any of us to talk. The <b>Tour</b> button brings me back.', cam: wide },
  ].filter(Boolean);
  let steps = [], at = 0, busy = false;
  // every step is spoken: Kiro narrates, each crew member speaks for itself (ElevenLabs voices, made
  // once by scripts/voice-tour.py into assets/voice/tour/<id>.mp3)
  const voice = new Audio(); voice.preload = 'auto';
  const speak = (id) => { voice.pause(); if (!id) return; voice.src = `./assets/voice/tour/${id}.mp3`; voice.currentTime = 0; voice.play().catch(() => {}); };
  // subtitles: the caption shows one sentence at a time, moving on as the voice reaches it (each
  // sentence gets a share of the clip in proportion to its length). Without sound, the whole text shows
  let subRaf = 0;
  const subtitles = (html) => {
    cancelAnimationFrame(subRaf); voice.pause();   // the last step's voice must not drive this step's lines
    const el = $('tourSay');
    const parts = html.split(/(?<=[.!?:])\s+(?=[A-Z<"])/);
    const lens = parts.map((p) => p.replace(/<[^>]+>/g, '').length), total = lens.reduce((a, b) => a + b, 0);
    const t0 = performance.now();
    let shown = -2;
    const put = (k) => { if (k === shown) return; shown = k; el.innerHTML = k < 0 ? html : `<span class="line">${parts[k]}</span>`; };
    put(parts.length > 1 ? 0 : -1);
    if (parts.length < 2) return;
    const tick = () => {
      const playing = !voice.paused && isFinite(voice.duration) && voice.duration > 0;
      if (playing) {
        const f = (voice.currentTime / voice.duration) * total;
        let acc = 0, k = 0;
        while (k < parts.length - 1 && acc + lens[k] <= f) { acc += lens[k]; k += 1; }
        put(k);
      } else if (voice.ended) put(parts.length - 1);
      else if (performance.now() - t0 > 2500) { put(-1); return; }   // no voice: read it all at once
      subRaf = requestAnimationFrame(tick);
    };
    subRaf = requestAnimationFrame(tick);
  };
  const woken = new Set();   // bots the tour woke up; they go back to their own rhythm afterwards
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // through a short fade to black: from the garden into the house, or back out
  const cut = async (fn) => { fade.style.opacity = 1; await sleep(520); fn(); await sleep(120); fade.style.opacity = 0; };
  const goInside = () => { toInside(-1); input.setEnabled(false); };
  const goOutside = () => { interior.tourEnd(); interior.setMeeting(null); woken.forEach((k) => interior.setBotState(k, null)); woken.clear(); toOverview(); };
  const show = async (i) => {
    if (busy) return;
    busy = true;
    at = i;
    const st = steps[i];
    const card = $('tourCard');
    card.classList.remove('in'); void card.offsetWidth;   // replay the entrance animation
    $('tourStep').textContent = `${st.speaker || 'Kiro'} · ${i + 1} of ${steps.length}`;
    $('tourTitle').textContent = st.title;
    subtitles(st.say);
    $('tourBack').disabled = i === 0;
    $('tourNext').textContent = i === steps.length - 1 ? 'Explore' : 'Next';
    document.body.classList.toggle('show-tally', !!st.tally);
    if (st.inside) {
      mark(null);
      if (mode !== 'inside') await cut(goInside);
      // the tour directs the crew: who sleeps, who works, whether they meet
      const direct = () => {
        interior.setMeeting(!!st.meeting);
        for (const [k, v] of Object.entries(st.states || {})) { interior.setBotState(k, v); woken.add(k); }
      };
      // after the meeting: a short cut, and everyone is back in their room
      if (st.home) await cut(() => { direct(); interior.snapHome(['butler', 'scribe', 'gardener', 'warden', 'bughunter', 'watchman']); });
      else direct();
      interior.tourShot(...st.inside);
      const [key, part] = st.inside;
      if (part === 'bot' && st.line) setTimeout(() => at === i && interior.botSay(key, st.line, 14), 1800);
      if (st.lines) Object.entries(st.lines).forEach(([k, line], n) => setTimeout(() => at === i && interior.botSay(k, line, 12), 2600 + n * 2600));
    } else {
      if (mode === 'inside') await cut(goOutside);
      mark(st.room ? st.room() : null);
      const [pos, target] = st.cam();
      flyTo(pos, target, 1800);
    }
    card.classList.add('in');
    speak(st.id);
    busy = false;
  };
  const end = async () => {
    speak(null); cancelAnimationFrame(subRaf);
    $('tourCard').hidden = true; $('intro').hidden = true;
    if (mode === 'inside') await cut(goOutside);
    document.body.classList.remove('touring', 'show-tally');
    mark(null);
    try { localStorage.setItem('wraith-toured', '1'); } catch { /* fine */ }
    flyTo(HOME.pos.clone(), HOME.target.clone(), 1400);
  };
  const start = () => {
    if (mode !== 'overview') toOverview();
    steps = build();
    document.body.classList.add('touring');
    $('intro').hidden = true; $('tourCard').hidden = false;
    show(0);
  };
  $('introGo').addEventListener('click', start);
  $('introSkip').addEventListener('click', end);
  $('tourSkip').addEventListener('click', end);
  $('tourBack').addEventListener('click', () => at > 0 && show(at - 1));
  $('tourNext').addEventListener('click', () => (at >= steps.length - 1 ? end() : show(at + 1)));
  return {
    open() { document.body.classList.add('touring'); $('intro').hidden = false; },
    start,
  };
})();
{
  let seen = false;
  try { seen = localStorage.getItem('wraith-toured') === '1'; } catch { /* storage blocked: show the tour */ }
  if (params.has('tour') || (!seen && !params.has('nowelcome'))) tour.open();
  const again = document.createElement('button'); again.id = 'tourBtn'; again.type = 'button'; again.textContent = 'Tour';
  again.className = 'tallyBtn'; again.addEventListener('click', () => tour.start());
  $('listBtn').before(again);
}

// the story: every scan of a delivered product, told step by step for someone who has never heard of
// mutation testing. Each step says who did what, which promise was broken and by what hidden bug, and
// the camera goes to that window. The presenter moves on with Next; nothing advances by itself.
let timelineKey = '';
async function showTimeline(manifestUrl, fromStart = false) {
  if (timelineKey === manifestUrl) return;
  const doc = await fetch(manifestUrl, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const steps = Array.isArray(doc) ? doc : doc?.steps;
  if (!Array.isArray(steps) || steps.length < 2) return;
  timelineKey = manifestUrl;
  const base = manifestUrl.slice(0, manifestUrl.lastIndexOf('/') + 1);
  const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const tell = (st, i) => {
    const prev = steps[i - 1];
    let title, body;
    if (st.scan === 1 && st.version === 1) {
      title = 'The first check';
      body = `A shop ordered a Halloween game. Kiro's agents built it, and wrote tests that all said <i>"everything works"</i>. `
        + `Then WRAITH broke the game on purpose, in small ways, to see whether the tests would notice. `
        + (st.bugs ? `<b>${plural(st.bugs, 'time', 'times')} they did not.</b> ${plural(st.hauntedRooms, 'window turns', 'windows turn')} green: those promises are haunted.`
          : '<b>The tests caught every one.</b>');
    } else if (st.scan === 1) {
      title = `Version ${st.version}: the customer asks for a change`;
      body = `The customer said: <i>"${esc(st.change || 'a change')}"</i> The Scribe wrote it down as new promises and the Builder made it. `
        + `Then WRAITH broke it again to test the tests. `
        + (st.bugs ? `<b>${plural(st.bugs, 'bug', 'bugs')} slipped past.</b>` : `<b>Not one bug slipped past</b>${st.lessonsBefore ? `: this time the crew wrote its tests with the ${plural(st.lessonsBefore, 'lesson', 'lessons')} it learned before` : ''}.`);
    } else {
      const caught = prev ? prev.bugs - st.bugs : 0;
      title = `The Bug Hunter, round ${st.scan - 1}`;
      body = `The Bug Hunter, a Kiro agent, read the list of hidden bugs and wrote sharper tests. `
        + (caught > 0 ? `<b>It caught ${caught}.</b> ` : '<b>This round caught none.</b> ')
        + (st.bugs ? `${plural(st.bugs, 'bug is', 'bugs are')} still hiding.` : 'No bug is hiding any more: every window is warm.');
    }
    if (st.last && !st.bugs) body += ` The Night Watchman opened the gate: <b>version ${st.version} delivered</b>, with a proof page for the customer.`;
    let more = '';
    if (st.example) {
      const e = st.example;
      more = `<div class="ex"><div class="exh">Haunted promise: ${esc(e.name || `room ${e.room}`)}</div>`
        + (e.story ? `<div>${esc(e.story)}</div>` : '')
        + `<div class="exc">WRAITH changed <code>${esc(e.original)}</code> to <code>${esc(e.mutated)}</code> in ${esc(e.file)}, line ${e.line}. The game was now wrong, and every test still passed.</div></div>`;
    }
    if (st.lessonsAfter?.length) {
      more += `<div class="ex"><div class="exh">The Gardener wrote ${plural(st.lessonsAfter.length, 'lesson', 'lessons')} for next time</div><div class="exc">${esc(st.lessonsAfter[0])}</div></div>`;
    }
    return { title, body, more };
  };
  let bar = $('timeline');
  if (!bar) { bar = document.createElement('div'); bar.id = 'timeline'; bar.className = 'hud'; document.body.append(bar); }
  bar.innerHTML = `<div class="top"><span class="kick">The story</span><span class="dots" id="tlDots">${steps.map((_, k) => `<button type="button" data-k="${k}" aria-label="Step ${k + 1}"></button>`).join('')}</span></div>
    <div class="t" id="tlTitle"></div><div class="say" id="tlSay"></div><div id="tlMore"></div>
    <div class="row"><button id="tlBack" type="button">Back</button><button id="tlNext" type="button" class="go">Next</button></div>`;
  let at = -1;
  const go = async (i) => {
    at = i;
    const { title, body, more } = tell(steps[i], i);
    $('tlTitle').textContent = `${i + 1}. ${title}`;
    $('tlSay').innerHTML = body;
    $('tlMore').innerHTML = more;
    [...$('tlDots').children].forEach((d, k) => d.classList.toggle('on', k === i));
    $('tlBack').disabled = i === 0;
    $('tlNext').textContent = i === steps.length - 1 ? 'Start again' : 'Next';
    const v = await fetch(base + steps[i].file.replace(/^\.\//, ''), { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
    if (!v || at !== i) return;
    rebuildRooms(groupByRequirement(v));
    // the camera goes to the window the step talks about, and back to the whole house when all is well
    const room = steps[i].example && rooms.find((r) => String(r.req.id) === String(steps[i].example.room));
    if (mode === 'overview') {
      if (room) flyTo(room.center.clone().add(new THREE.Vector3(1.2, 0.3, 7)), room.center.clone().add(new THREE.Vector3(0.6, -1.2, 0)));
      else flyTo(HOME.pos.clone(), HOME.target.clone());
    }
  };
  $('tlBack').addEventListener('click', () => at > 0 && go(at - 1));
  $('tlNext').addEventListener('click', () => go(at >= steps.length - 1 ? 0 : at + 1));
  $('tlDots').addEventListener('click', (e) => { const k = e.target?.dataset?.k; if (k !== undefined) go(Number(k)); });
  if (fromStart) go(0);
  else {
    at = steps.length - 1;
    const { title, body } = tell(steps[at], at);
    $('tlTitle').textContent = `${at + 1}. ${title}`; $('tlSay').innerHTML = body;
    [...$('tlDots').children].forEach((d, k) => d.classList.toggle('on', k === at));
    $('tlNext').textContent = 'Start again'; $('tlBack').disabled = false;
  }
}
if (params.get('scans')) showTimeline(params.get('scans'), true);   // a replay link starts at the first check

$('loading').style.opacity = 0;
setTimeout(() => $('loading').remove(), 900);
flyTo(HOME.pos.clone(), HOME.target.clone(), 3200);

// ---------- loop ----------
const clock = new THREE.Clock();
let last = 0;
// adaptive resolution: if frames run slow for two seconds, render fewer pixels (down to 1x);
// if they run comfortably fast, take some back (up to the starting ratio)
const quality = { ratio: Math.min(devicePixelRatio, 1.5), max: Math.min(devicePixelRatio, 1.5), acc: 0, n: 0 };
renderer.setPixelRatio(quality.ratio);
function applyRatio(r) {
  quality.ratio = r;
  renderer.setPixelRatio(r);
  composer.setPixelRatio(r);
  if (innerComposer) innerComposer.setPixelRatio(r);
}
applyRatio(quality.ratio);
function adapt(frame) {
  quality.acc += frame; quality.n++;
  if (quality.acc < 2) return;
  const avg = quality.acc / quality.n;
  quality.acc = 0; quality.n = 0;
  // first trade pixels, then (indoors) the ambient-occlusion pass, which draws the scene a second time;
  // give them back in the opposite order once frames are comfortably fast
  // ambient occlusion switches at most once every 20 s: flipping it back and forth makes walls flicker
  const aoMay = performance.now() - (quality.aoAt || 0) > 20000;
  // the pixel ratio too: every change resizes the render targets (a visible hitch and a sharp/soft
  // pop), so it drops at most every 4 s and climbs back only after 45 s without a drop
  const now = performance.now();
  const mayDrop = now - (quality.ratioAt || 0) > 4000, mayRise = now - (quality.downAt || -1e9) > 45000 && now - (quality.ratioAt || 0) > 4000;
  if (avg > 1 / 40) {
    if (quality.ratio > 1) { if (mayDrop) { applyRatio(Math.max(1, quality.ratio - 0.25)); quality.ratioAt = quality.downAt = now; } }
    else if (mode === 'inside' && gtao.enabled && aoMay) { gtao.enabled = false; quality.aoOffAt = avg; quality.aoAt = performance.now(); }
  } else if (avg < 1 / 58) {
    if (mode === 'inside' && !gtao.enabled && aoMay && avg < (quality.aoOffAt || 1) * 0.45) { gtao.enabled = true; quality.aoAt = performance.now(); }
    else if (quality.ratio < quality.max && mayRise) { applyRatio(Math.min(quality.max, quality.ratio + 0.25)); quality.ratioAt = now; }
  }
}
window.__quality = quality; window.__renderer = renderer; window.__inner = () => innerComposer; window.__composer = composer; window.__modes = { toYard, toInside, toOverview, get mode() { return mode; } };

renderer.setAnimationLoop(() => {
  const t = clock.getElapsedTime();
  const frame = t - last;
  const dt = Math.min(0.05, frame); last = t;
  adapt(Math.min(frame, 0.2));
  if (mode === 'inside') {
    interior.update(dt, t);
    // floating back out through the front door steps outside
    const w = interior.walker;
    if (!passing && w.floor < 0.1 && Math.abs(w.pos.x) < 1.2 && w.pos.z > -0.45) walkOutside();
    hint.classList.toggle('door', interior.atFrontDoor());
    hint.classList.toggle('sit', interior.canSit());
    const near = interior.nearBot(); hint.classList.toggle('talk', !!near && !interior.canSit()); if (near) $('talkName').textContent = near.name;
    hint.classList.toggle('seated', !!interior.walker.seat);
    innerComposer.render();
    return;
  }

  if (doorAnim) {
    const k = Math.min(1, (performance.now() - doorAnim.t0) / doorAnim.ms);
    const e = 1 - Math.pow(1 - k, 3);
    doorHinge.rotation.y = doorAnim.from + (doorAnim.to - doorAnim.from) * e;
    if (k >= 1) doorAnim = null;
  }
  if (mode === 'yard' && yard) {
    const dx = Math.abs(yard.pos.x), dz = yard.pos.z - doorZ;
    if (dx < 2.2 && dz < 3.6) swingDoor(true);
    else if (dx > 3 || dz > 5) swingDoor(false);
    // through the doorway once the door stands open
    if (doorOpen && !doorAnim && dx < 0.95 && dz < 0.5) walkInside();
  }

  const open = Math.min(1, Math.abs(doorHinge.rotation.y) / 1.2);
  doorSpill.intensity = open * 6;

  if (mode === 'yard') {
    yard.update(dt, t);
    yardCat.update(dt, t, yard.pos, yard.floor);
    hint.classList.toggle('door', nearDoor());
  } else {
    if (flight) {
      const k = Math.min(1, (performance.now() - flight.t0) / flight.ms);
      const e = ease(k);
      camera.position.lerpVectors(flight.from, flight.to, e);
      controls.target.lerpVectors(flight.fromT, flight.toT, e);
      if (k >= 1) flight = null;
    }
    controls.enabled = !flight;
    controls.update();
  }

  rooms.forEach((r, i) => {
    const boost = i === hover && mode === 'overview' ? 1.3 : 1;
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

  yardLamps.forEach(({ l, phase, base = 9, fast }) => { l.intensity = base * (fast ? 0.8 + 0.2 * Math.sin(t * 13 + phase) * Math.sin(t * 7.1 + phase) : 0.93 + 0.07 * Math.sin(t * 17 + phase) * Math.sin(t * 5.3 + phase)); });
  tickBats(t);
  tickWitch(t, mode === 'yard' ? walkCam : camera);
  tickFlyby(t, walkCam, mode === 'yard');
  tickLeaves(t, dt);
  yardTicks.forEach((f) => f(t));
  // lightning: a double flash every 10-25 s, thunder a moment later
  if (t > lightning.next) { lightning.t = t; lightning.next = t + 10 + Math.random() * 15; setTimeout(() => thunder(), 600 + Math.random() * 900); }
  const lt = t - lightning.t;
  const flash = lt >= 0 && lt < 0.6 ? Math.max(0, 1 - lt / 0.12) + (lt > 0.22 ? Math.max(0, 0.7 - (lt - 0.22) / 0.2) : 0) : 0;
  moon.intensity = 1.6 + flash * 9;
  moonTick(t);
  scene.background.copy(NIGHT).lerp(new THREE.Color(0x6a7aa8), Math.min(1, flash * 0.6));
  scene.fog.color.copy(scene.background);
  mists.forEach((m) => {
    m.position.x += Math.sin(t * 0.1 + m.userData.phase) * m.userData.speed * 0.02;
    m.material.opacity = 0.25 + 0.1 * Math.sin(t * 0.3 + m.userData.phase);
  });

  if (t - yardPoolAdopted > 0.5) { yardPoolAdopted = t; yardPool.adopt(); }
  yardPool.update(mode === 'yard' ? poolViewer.set(yard.pos.x, yard.floor + 1.2, yard.pos.z) : controls.target);
  if (shadowFrame++ % (mode === 'yard' ? 3 : 12) === 0) renderer.shadowMap.needsUpdate = true;
  composer.render();
});
