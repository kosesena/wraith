// Interior of the mansion: a floor plan of axis-aligned regions, walls generated from
// region adjacency, one room per requirement, and a third-person ghost the player steers.
import * as THREE from 'three';
import { createGhost, Walker } from './ghost.js';
import { cornerWeb, candleCluster } from './halloween.js';
import { createCat } from './companion.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createLightPool } from './lightpool.js';
import { DecalGeometry } from 'three/addons/geometries/DecalGeometry.js';
import { premiumTable, PREMIUM_CHAIRS, PREMIUM_TOP } from './premium-table.js';
import { stepCreak, cackle } from './audio.js';

const STORY = 4.0;
const ROOM_Z = [-8.3, 0];   // rooms span from the corridor wall to the front (window) wall
const DOOR_Z = [-8.5, -8.3];
const COR_Z = [-11.5, -8.5];
const ZC = ROOM_Z[0] / 2;   // depth of a room's centre

// slot order matches the exterior windows (assets/rooms.json)
const ROOMS = [
  { slot: 'F1-1', level: 0, x: [-21, -12.2] },
  { slot: 'F1-2', level: 0, x: [-12, -3.2] },
  { slot: 'F1-3', level: 0, x: [3.2, 12] },
  { slot: 'F1-4', level: 0, x: [12.2, 21] },
  { slot: 'F2-1', level: 1, x: [-21, -12.2] },
  { slot: 'F2-2', level: 1, x: [-12, -3.2] },
  { slot: 'F2-C', level: 1, x: [-3, 3] },
  { slot: 'F2-3', level: 1, x: [3.2, 12] },
  { slot: 'F2-4', level: 1, x: [12.2, 21] },
  { slot: 'G-1', level: 2, x: [-16, -6] },
  { slot: 'T-1', level: 2, x: [-3.5, 3.5] },
  { slot: 'G-2', level: 2, x: [6, 16] },
];

// The Crew wing: across the ground-floor corridor, one room per Kiro Crew bot.
// A bot without a model yet sleeps behind a boarded door.
const CREW_Z = [COR_Z[0] - 0.2 - 8.3, COR_Z[0] - 0.2];
const CREW_DOOR_Z = [COR_Z[0] - 0.2, COR_Z[0]];
const CREW = [
  { key: 'gardener', name: 'Gardener', role: 'tends the steering rules', color: 0xff8a30, x: [-21, -14.6], model: 'gardener', light: [0, 1.0, 0.3] },
  { key: 'watchman', name: 'Night Watchman', role: 'keeps CI reliable', color: 0x60ff70, x: [-14.4, -8.0], model: 'watchman', light: [0.35, 0.55, 0.2], patrol: [-15, -3.5] },
  { key: 'butler', name: 'Butler', role: 'conducts the worker sessions', color: 0xffa040, x: [-7.8, -1.8], model: 'butler', light: [0, 1.3, 0.3], flicker: true },
  { key: 'warden', name: 'Wraith Warden', role: 'proves the tests guard the spec', color: 0xa070ff, x: [1.8, 7.8], model: 'warden', light: [0, 0.85, 0.35] },
  { key: 'bughunter', name: 'Bug Hunter', role: 'hunts the bugs that survive', color: 0x7dff5a, x: [8.0, 14.4], model: 'bughunter', light: [0, 0.7, 0.3] },
  { key: 'scribe', name: 'Scribe', role: 'keeps the specs and the docs', color: 0xe8e0d0, x: [14.6, 21], model: 'scribe', light: [0, 0.9, 0.3] },
];

// The Crew room: where the bots meet, on the first floor above the Crew wing. A short entrance from
// the first-floor corridor opens into a wide hall that runs behind the attic stair. The table runs
// east-west in the hall; three bots sit along each side, facing across it.
const MEET = { x: [3.2, 7.8], cx: 5.5 };                         // the entrance
const HALL = { x: [3.2, 14.6], z: [-20.0, -13.7] };              // the hall
const HX = (HALL.x[0] + HALL.x[1]) / 2, HZ = (HALL.z[0] + HALL.z[1]) / 2;
// the bots sit at SAPi's premium team table (premium-table.js), centred in the hall along x: three
// along the north side, three along the south, two chairs left free
const seatAt = (i) => ({ x: HX + PREMIUM_CHAIRS[i].x, z: HZ + PREMIUM_CHAIRS[i].z, rotY: PREMIUM_CHAIRS[i].rotY });
const MEET_SEATS = {
  gardener: seatAt(0), warden: seatAt(1), watchman: seatAt(2),
  butler: seatAt(5), bughunter: seatAt(6), scribe: seatAt(7),
};

function buildPlan() {
  const R = [];
  const add = (r) => { R.push({ ceil: 3.8, ...r }); return r; };
  const [c0, c1] = COR_Z;
  // ground floor
  add({ type: 'hall', x: [-3, 3], z: [ROOM_Z[0] - 0.2, 0], y: 0 });
  add({ type: 'corridor', x: [-21, 21], z: COR_Z, y: 0 });
  add({ type: 'stair', x: [-1.4, 1.4], z: [c0 - 8, c0], y: 0, ramp: { axis: 'z', from: c0, to: c0 - 8, y0: 0, y1: STORY }, ceil: 3.8 + STORY });
  // first floor
  add({ type: 'landing', x: [-3, 3], z: [c0 - 10, c0 - 8], y: STORY });
  add({ type: 'gallery', x: [-3, -1.6], z: [c0 - 8, c0], y: STORY });
  add({ type: 'gallery', x: [1.6, 3], z: [c0 - 8, c0], y: STORY });
  add({ type: 'corridor', x: [-21, 21], z: COR_Z, y: STORY });
  add({ type: 'landing', x: [8, 9], z: [c0 - 2, c0], y: STORY });
  add({ type: 'stair', x: [9, 16], z: [c0 - 2, c0], y: STORY, ramp: { axis: 'x', from: 9, to: 16, y0: STORY, y1: 2 * STORY }, ceil: 3.2 + 2 * STORY });
  // attic
  add({ type: 'landing', x: [16, 18], z: [c0 - 2, c0], y: 2 * STORY, ceil: 3.2 });
  add({ type: 'corridor', x: [-16, 18], z: COR_Z, y: 2 * STORY, ceil: 3.2 });
  void c1;
  // rooms + their doors
  ROOMS.forEach((rm, i) => {
    const y = rm.level * STORY;
    const ceil = rm.level === 2 ? 3.2 : 3.8;
    add({ type: 'room', index: i, slot: rm.slot, x: rm.x, z: ROOM_Z, y, ceil });
    const cx = (rm.x[0] + rm.x[1]) / 2;
    add({ type: 'door', index: i, x: [cx - 0.65, cx + 0.65], z: DOOR_Z, y, ceil: 2.4 });
  });
  // the Crew wing; sleeping bots' doors are boarded up, so no doorway region for them
  CREW.forEach((b) => {
    add({ type: 'crew', bot: b.key, x: b.x, z: CREW_Z, y: 0 });
    const cx = (b.x[0] + b.x[1]) / 2;
    if (b.model) add({ type: 'crewdoor', bot: b.key, x: [cx - 0.65, cx + 0.65], z: CREW_DOOR_Z, y: 0, ceil: 2.4 });
  });
  add({ type: 'crew', bot: 'meeting', x: MEET.x, z: [HALL.z[1], CREW_Z[1]], y: STORY });
  add({ type: 'crew', bot: 'meeting', x: HALL.x, z: HALL.z, y: STORY });
  add({ type: 'crewdoor', bot: 'meeting', x: [MEET.cx - 0.65, MEET.cx + 0.65], z: CREW_DOOR_Z, y: STORY, ceil: 2.4 });
  return R;
}

const floorAt = (r, x, z) => {
  if (!r.ramp) return r.y;
  const { axis, from, to, y0, y1 } = r.ramp;
  const t = THREE.MathUtils.clamp(((axis === 'x' ? x : z) - from) / (to - from), 0, 1);
  return y0 + (y1 - y0) * t;
};
const inside = (r, x, z) => x >= r.x[0] - 1e-6 && x <= r.x[1] + 1e-6 && z >= r.z[0] - 1e-6 && z <= r.z[1] + 1e-6;
const ceilAt = (r) => (r.ramp ? r.ramp.y1 : r.y) + r.ceil;

function regionAt(plan, x, z, y) {
  let best = null, bestD = 0.5;
  for (const r of plan) {
    if (!inside(r, x, z)) continue;
    const d = Math.abs(floorAt(r, x, z) - y);
    if (d < bestD) { best = r; bestD = d; }
  }
  return best;
}

// ---------- textures ----------
function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  return t;
}

const TEX = {
  wallpaper: canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#3a2b47'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(190,160,220,0.13)'; g.lineWidth = 3;
    for (const [cx, cy] of [[64, 64], [192, 192], [192, 64], [64, 192]]) {
      g.beginPath(); g.ellipse(cx, cy, 26, 40, 0, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.moveTo(cx, cy - 52); g.lineTo(cx, cy + 52); g.stroke();
    }
    g.fillStyle = 'rgba(0,0,0,0.18)';
    for (let x = 0; x < w; x += 32) g.fillRect(x, 0, 2, h);
  }, true),
  wood: canvasTex(256, 256, (g, w, h) => {
    for (let y = 0; y < h; y += 32) {
      const l = 22 + Math.random() * 10;
      g.fillStyle = `hsl(25, 35%, ${l}%)`; g.fillRect(0, y, w, 32);
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, y, w, 2);
      g.fillRect(((y / 32) % 2) * 128 + 40, y, 2, 32);
      g.strokeStyle = 'rgba(0,0,0,0.12)';
      for (let k = 0; k < 4; k++) { g.beginPath(); g.moveTo(0, y + 6 + k * 6); g.bezierCurveTo(80, y + 2 + k * 7, 160, y + 12 + k * 5, w, y + 6 + k * 6); g.stroke(); }
    }
  }, true),
  panel: canvasTex(256, 128, (g, w, h) => {
    g.fillStyle = '#1e140f'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,220,180,0.08)'; g.lineWidth = 4;
    for (let x = 8; x < w; x += 64) g.strokeRect(x, 14, 48, h - 28);
  }, true),
  ceiling: canvasTex(64, 64, (g, w, h) => { g.fillStyle = '#16131b'; g.fillRect(0, 0, w, h); }, true),
  night: canvasTex(256, 384, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#0b1230'); gr.addColorStop(1, '#1d2a55');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(220,230,255,0.9)';
    for (let i = 0; i < 40; i++) g.fillRect(Math.random() * w, Math.random() * h * 0.7, 1.5, 1.5);
    g.fillStyle = '#0a0e1a';
    g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w; x += 16) g.lineTo(x, h - 40 - Math.random() * 50); g.lineTo(w, h); g.fill();
  }),
};

// Poly Haven PBR sets (CC0): colour, OpenGL normal and roughness maps, tiled at their real-world size
const texLoader = new THREE.TextureLoader();
function pbr(name, { tint = 0xffffff, normalScale = 1, rough = 1 } = {}) {
  const load = (suffix, srgb) => {
    const t = texLoader.load(`./assets/textures/${name}_${suffix}.jpg`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return new THREE.MeshStandardMaterial({
    color: tint, map: load('diff', true), normalMap: load('nor'), roughnessMap: load('rough'),
    roughness: rough, normalScale: new THREE.Vector2(normalScale, normalScale),
  });
}
// real-world tile size of each set in metres (Poly Haven listing)
const TILE = { wallpaper: 2.5, planks: 2, parquet: 2.25, plaster: 2, damask: 0.38, curtain: 0.28 };

const FIRE_TEX = canvasTex(64, 128, (g, w, h) => {
  const gr = g.createRadialGradient(w / 2, h * 0.72, 2, w / 2, h * 0.6, h * 0.55);
  gr.addColorStop(0, 'rgba(255,240,180,1)'); gr.addColorStop(0.3, 'rgba(255,150,40,0.9)'); gr.addColorStop(1, 'rgba(255,60,0,0)');
  g.fillStyle = gr;
  g.beginPath(); g.moveTo(w / 2, 4); g.bezierCurveTo(w, h * 0.5, w * 0.9, h, w / 2, h); g.bezierCurveTo(w * 0.1, h, 0, h * 0.5, w / 2, 4); g.fill();
});

const MAT = {
  wall: pbr('decrepit_wallpaper', { tint: 0xc9b8a6 }),
  panel: pbr('dark_wooden_planks', { tint: 0x8a6a55, normalScale: 0.8 }),
  floor: pbr('rectangular_parquet', { tint: 0xb08a6a, rough: 0.9 }),
  boards: pbr('dark_wooden_planks', { tint: 0x9a7a62 }),
  ceiling: pbr('painted_plaster_wall', { tint: 0x9a948c }),
  curtain: pbr('quatrefoil_jacquard_fabric', { tint: 0xa05060, normalScale: 1.2 }),
  trim: new THREE.MeshStandardMaterial({ color: 0x24160f, roughness: 0.45 }),
  darkWood: new THREE.MeshStandardMaterial({ color: 0x2b1a12, roughness: 0.7 }),
  brass: new THREE.MeshStandardMaterial({ color: 0xb08a4a, metalness: 0.8, roughness: 0.35 }),
  gold: new THREE.MeshStandardMaterial({ color: 0xc9a25a, metalness: 0.9, roughness: 0.3 }),
  sheet: new THREE.MeshStandardMaterial({ color: 0xcfcac0, roughness: 1 }),
  night: new THREE.MeshBasicMaterial({ map: TEX.night }),
  flame: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.7, 0.3).multiplyScalar(3), toneMapped: false }),
  // the Crew wing is the one bright, cosy corner of the house: warm white walls, painted
  // wainscoting, pale oak boards and a white ceiling
  cosyWall: new THREE.MeshStandardMaterial({
    roughness: 0.95,
    map: canvasTex(256, 256, (g, w, h) => {
      // warm white paper with faint blush stripes and a few lavender stars
      g.fillStyle = '#fbf4ec'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#f5e7da';
      for (let x = 0; x < w; x += 64) g.fillRect(x, 0, 24, h);
      g.fillStyle = 'rgba(184,150,230,0.45)';
      for (const [sx, sy] of [[44, 40], [108, 168], [172, 72], [236, 200]]) {
        g.beginPath();
        for (let k = 0; k < 10; k++) { const rr = k % 2 ? 3 : 7, a = (k / 10) * Math.PI * 2 - Math.PI / 2; g.lineTo(sx + Math.cos(a) * rr, sy + Math.sin(a) * rr); }
        g.fill();
      }
    }, true),
  }),
  cosyPanel: new THREE.MeshStandardMaterial({
    roughness: 0.7,
    map: canvasTex(256, 128, (g, w, h) => {
      // painted cream wainscoting with raised panels
      g.fillStyle = '#eee2d0'; g.fillRect(0, 0, w, h);
      for (let x = 8; x < w; x += 64) {
        g.fillStyle = '#f6ecdf'; g.fillRect(x, 16, 48, h - 32);
        g.strokeStyle = 'rgba(150,120,90,0.25)'; g.lineWidth = 2; g.strokeRect(x, 16, 48, h - 32);
      }
    }, true),
  }),
  cosyFloor: new THREE.MeshStandardMaterial({
    roughness: 0.65,
    map: canvasTex(512, 512, (g, w, h) => {
      // pale oak boards, each a slightly different shade, with soft grain
      for (let y = 0; y < h; y += 32) {
        const off = ((y / 32) % 3) * 170;
        for (let x = -off; x < w; x += 512) {
          const l = 74 + Math.random() * 8;
          g.fillStyle = `hsl(33, 42%, ${l}%)`; g.fillRect(x, y, 512, 32);
        }
        g.fillStyle = 'rgba(120,85,50,0.25)'; g.fillRect(0, y, w, 1.5);
        g.fillRect(((y / 32) * 173) % w, y, 1.5, 32);
        g.strokeStyle = 'rgba(140,100,60,0.08)';
        for (let k = 0; k < 4; k++) { g.beginPath(); g.moveTo(0, y + 6 + k * 6); g.bezierCurveTo(160, y + 3 + k * 7, 320, y + 10 + k * 5, w, y + 6 + k * 6); g.stroke(); }
      }
    }, true),
  }),
  cosyTrim: new THREE.MeshStandardMaterial({ color: 0xf3ebe0, roughness: 0.5 }),
  cosyCeiling: new THREE.MeshStandardMaterial({ color: 0xf8f2ea, roughness: 1 }),
};

// ---------- geometry helpers ----------
function quad(group, mat, center, normal, width, height, uvScale = 1) {
  const g = new THREE.PlaneGeometry(width, height);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * width / uvScale, uv.getY(i) * height / uvScale);
  const m = new THREE.Mesh(g, mat);
  m.position.copy(center);
  m.lookAt(center.clone().add(normal));
  group.add(m);
  return m;
}

function box(group, mat, w, h, d, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y + h / 2, z);
  group.add(m);
  return m;
}

// each Crew room gets its own wallpaper: warm white with stripes in a whisper of the bot's colour
const COSY_WALLS = {};
function cosyWallFor(key) {
  if (COSY_WALLS[key]) return COSY_WALLS[key];
  const bot = CREW.find((b) => b.key === key);
  const stripe = `#${pastel(bot ? bot.color : 0xf0d8c0, 0.84).getHexString()}`;
  const star = `#${pastel(bot ? bot.color : 0xb896e6, 0.45).getHexString()}`;
  const pattern = ['stripes', 'dots', 'stripes', 'diamonds', 'dots', 'stripes'][Math.max(0, CREW.indexOf(bot)) % 6];
  COSY_WALLS[key] = new THREE.MeshStandardMaterial({
    roughness: 0.95,
    map: canvasTex(256, 256, (g, w, h) => {
      g.fillStyle = '#fbf5ee'; g.fillRect(0, 0, w, h);
      g.fillStyle = stripe;
      if (pattern === 'stripes') for (let x = 0; x < w; x += 64) g.fillRect(x, 0, 24, h);
      if (pattern === 'dots') for (let y = 16; y < h; y += 32) for (let x = (y / 32) % 2 ? 32 : 16; x < w; x += 32) { g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fill(); }
      if (pattern === 'diamonds') { g.strokeStyle = stripe; g.lineWidth = 3; for (let k = -w; k < w * 2; k += 48) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + h, h); g.stroke(); g.beginPath(); g.moveTo(k + h, 0); g.lineTo(k, h); g.stroke(); } }
      g.fillStyle = star;
      for (const [sx, sy] of [[44, 40], [172, 72], [108, 168], [236, 200]]) {
        g.beginPath();
        for (let k = 0; k < 10; k++) { const rr = k % 2 ? 3 : 7, a = (k / 10) * Math.PI * 2 - Math.PI / 2; g.lineTo(sx + Math.cos(a) * rr, sy + Math.sin(a) * rr); }
        g.fill();
      }
    }, true),
  });
  return COSY_WALLS[key];
}

function wallStrip(group, colliders, p0, p1, normal, y0, y1, cosy = false) {
  // p0/p1: endpoints (x,z) of the wall line; normal points into the room
  const len = Math.hypot(p1.x - p0.x, p1.z - p0.z);
  if (len < 0.01 || y1 - y0 < 0.01) return;
  const mid = new THREE.Vector3((p0.x + p1.x) / 2, 0, (p0.z + p1.z) / 2);
  const n = new THREE.Vector3(normal.x, 0, normal.z);
  const atFloor = y0 < 0.01 + Math.floor(y0 / STORY + 1e-6) * STORY + 0.5;
  const pan = atFloor ? Math.min(1.0, y1 - y0) : 0;
  if (pan > 0) colliders.push(quad(group, cosy ? MAT.cosyPanel : MAT.panel, mid.clone().setY(y0 + pan / 2), n, len, pan, TILE.planks));
  const top = y0 + pan;
  if (y1 > top) colliders.push(quad(group, cosy ? cosyWallFor(cosy) : MAT.wall, mid.clone().setY((top + y1) / 2), n, len, y1 - top, cosy ? 1.2 : TILE.wallpaper));
  // mouldings: skirting board, dado rail on top of the panelling, crown under the ceiling
  const strip = (h, d, y) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(len, h, d), cosy ? MAT.cosyTrim : MAT.trim);
    m.position.copy(mid).setY(y).addScaledVector(n, d / 2);
    m.rotation.y = Math.atan2(n.x, n.z);
    group.add(m);
  };
  if (atFloor) { strip(0.16, 0.035, y0 + 0.08); if (pan > 0.9) strip(0.06, 0.05, y0 + pan); }
  if (y1 - y0 > 2.6) strip(0.14, 0.08, y1 - 0.07);
}

// ---------- text panels ----------
const VERDICT_COLOR = { guarded: '#ffa24a', haunted: '#6dffa8', untested: '#8b93ad' };

function plaqueTex(req) {
  return canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = '#140e0b'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#c9a25a'; g.lineWidth = 6; g.strokeRect(10, 10, w - 20, h - 20);
    g.fillStyle = '#efe6d2'; g.font = '600 76px "Cormorant Garamond", serif'; g.textAlign = 'center';
    g.fillText(`R${req.id}`, w / 2, 104);
    g.fillStyle = VERDICT_COLOR[req.verdict] || '#fff'; g.font = '600 30px Inter, sans-serif';
    g.fillText(req.verdict.toUpperCase(), w / 2, 150);
    g.fillStyle = 'rgba(239,230,210,0.75)'; g.font = '22px Inter, sans-serif';
    wrap(g, req.title, w / 2, 190, w - 70, 26, 2);
  });
}

const hex = (c) => `#${c.toString(16).padStart(6, '0')}`;

// a soft pastel of a bot's colour, for the bright rooms
const pastel = (c, k = 0.55) => new THREE.Color(c).lerp(new THREE.Color(0xfff6ec), k);
// a darker shade of a bot's colour, readable on cream paper
const ink = (c) => `#${new THREE.Color(c).lerp(new THREE.Color(0x3a2a20), 0.35).getHexString()}`;

// a round woven rug in a pastel of the bot's colour, with a cream border and a ring of little stars
function rugTex(color) {
  return canvasTex(512, 512, (g, w, h) => {
    const c = `#${pastel(color).getHexString()}`;
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#fbf3e8'; g.beginPath(); g.arc(w / 2, h / 2, 250, 0, Math.PI * 2); g.fill();
    g.fillStyle = c; g.beginPath(); g.arc(w / 2, h / 2, 226, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.25)'; g.beginPath(); g.arc(w / 2, h / 2, 150, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(80,50,30,0.12)'; g.lineWidth = 2;
    for (let r = 20; r < 226; r += 9) { g.beginPath(); g.arc(w / 2, h / 2, r, 0, Math.PI * 2); g.stroke(); }
    g.fillStyle = '#efe0c8';
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2, x = w / 2 + Math.cos(a) * 190, y = h / 2 + Math.sin(a) * 190;
      g.beginPath();
      for (let k = 0; k < 10; k++) { const rr = k % 2 ? 5 : 12, aa = a + (k / 10) * Math.PI * 2; g.lineTo(x + Math.cos(aa) * rr, y + Math.sin(aa) * rr); }
      g.fill();
    }
  });
}

// brass-framed name plate beside a Crew bot's door
function crewPlateTex(b) {
  return canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = '#140e0b'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#c9a25a'; g.lineWidth = 6; g.strokeRect(10, 10, w - 20, h - 20);
    g.textAlign = 'center';
    g.fillStyle = 'rgba(239,230,210,0.6)'; g.font = '600 22px Inter, sans-serif';
    g.fillText('KIRO CREW', w / 2, 58);
    g.fillStyle = '#efe6d2'; g.font = '600 58px "Cormorant Garamond", serif';
    g.fillText(b.name, w / 2, 122);
    g.fillStyle = 'rgba(239,230,210,0.75)'; g.font = '24px Inter, sans-serif';
    g.fillText(b.role, w / 2, 168);
    if (!b.model) { g.fillStyle = '#8b93ad'; g.font = '600 24px Inter, sans-serif'; g.fillText('○ SLEEPING', w / 2, 214); }
    // a bot's live status is drawn on its own strip (plateStatus), so it can change and pulse
  });
}

// the live status line on a crew plate: what the bot is doing right now, with a pulsing light
const PLATE_STATUS = {
  work: { text: 'WORKING', color: '#5dff8a', rate: 7 },
  idle: { text: 'AWAKE', color: '#ffb35a', rate: 2.2 },
  sleep: { text: 'ASLEEP', color: '#8fa3ff', rate: 0.9 },
  meet: { text: 'AT THE MEETING', color: '#ff8a2a', rate: 3.5 },
  patrol: { text: 'ON PATROL', color: '#9cff6a', rate: 2.6 },
};
function plateStatusTex(st) {
  const s = PLATE_STATUS[st] || PLATE_STATUS.idle;
  return canvasTex(512, 52, (g, w, h) => {
    g.fillStyle = '#140e0b'; g.fillRect(0, 0, w, h);
    g.fillStyle = s.color; g.font = '700 26px Inter, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle';
    g.fillText(s.text, 200, h / 2 + 1);
  });
}

// the bot's dashboard on the back wall of its room, filled from the verdicts
function dashTex(b, reqs) {
  const all = reqs.length ? reqs : [];
  const n = (v) => all.filter((r) => r.verdict === v).length;
  const mutants = all.reduce((s, r) => s + (r.mutants?.total || 0), 0);
  const killed = all.reduce((s, r) => s + (r.mutants?.killed || 0), 0);
  const survivors = all.flatMap((r) => (r.survivors || []).map((s) => ({ ...s, id: r.id })));
  return canvasTex(1024, 640, (g, w, h) => {
    g.fillStyle = '#fbf5ec'; g.fillRect(0, 0, w, h);   // cream paper, to suit the bright room
    const c = ink(b.color);
    const VC = { guarded: '#c9741f', haunted: '#1d9a5a', untested: '#7a819a' };
    g.fillStyle = c; g.font = '600 20px Inter, sans-serif'; g.textAlign = 'left';
    g.fillText(`KIRO CREW · ${b.role.toUpperCase()}`, 48, 62);
    g.fillStyle = '#3a2c22'; g.font = '600 64px "Cormorant Garamond", serif';
    g.fillText(b.name, 48, 128);
    // heartbeat trace
    g.strokeStyle = c; g.lineWidth = 3; g.beginPath();
    const y0 = 168;
    g.moveTo(48, y0);
    for (let x = 48; x < w - 48; x += 4) {
      const k = (x - 48) % 220;
      const y = k > 100 && k < 112 ? y0 - 26 : k >= 112 && k < 120 ? y0 + 14 : k > 130 && k < 138 ? y0 - 12 : y0;
      g.lineTo(x, y);
    }
    g.stroke();
    g.fillStyle = 'rgba(58,44,34,0.55)'; g.font = '18px Inter, sans-serif'; g.textAlign = 'right';
    g.fillText('heartbeat', w - 48, y0 - 14);
    g.textAlign = 'left';
    const rows = [];
    if (b.key === 'warden') {
      all.forEach((r) => rows.push([`R${r.id}`, r.verdict.toUpperCase(), r.title, VC[r.verdict]]));
      rows.push(['', '', `${n('guarded')} guarded · ${n('haunted')} haunted · ${n('untested')} untested`, '#3a2c22']);
    } else if (b.key === 'butler') {
      rows.push(['worker 1', 'DONE', `mutate the code: ${mutants} mutants planted`, c]);
      rows.push(['worker 2', 'DONE', `trace tests to requirements: ${all.filter((r) => (r.tests || []).length).length} of ${all.length} cited`, c]);
      rows.push(['worker 3', 'DONE', `judge each requirement: ${all.length} verdicts`, c]);
    } else if (b.key === 'watchman') {
      rows.push(['run', 'GREEN', 'every test passes on the real code', c]);
      rows.push(['mutants', `${killed}/${mutants}`, `caught by the tests (${mutants ? Math.round(100 * killed / mutants) : 0}%)`, c]);
      rows.push(['doors', `${n('guarded')}`, 'rooms locked and guarded tonight', c]);
      rows.push(['alarms', `${n('haunted')}`, 'rooms where a mutant got through', VC.haunted]);
    } else if (b.key === 'scribe') {
      // the spec, requirement by requirement, and whether any test cites it
      all.forEach((r) => rows.push([`R${r.id}`, (r.tests || []).length ? `${r.tests.length} cited` : 'uncited', r.title, (r.tests || []).length ? c : VC.untested]));
    } else if (b.key === 'gardener') {
      // the steering rules every change has to grow along
      rows.push(['rule 1', 'STEER', 'every test names the requirement it proves, e.g. [R1.2]', c]);
      rows.push(['rule 2', 'STEER', 'no test that passes whatever the code does', c]);
      rows.push(['rule 3', 'STEER', 'no requirement is done until a mutant has been caught', c]);
      rows.push(['weeds', `${n('untested')}`, 'requirements no test has reached yet', VC.untested]);
    } else if (b.key === 'bughunter') {
      survivors.slice(0, 9).forEach((s) => rows.push([`R${s.id}`, `${s.file.split('/').pop()}:${s.line}`, `${s.original}  →  ${s.mutated || '(removed)'}`, VC.haunted]));
      rows.push(['', '', `${survivors.length} bugs still loose`, '#3a2c22']);
    }
    const lh = rows.length > 8 ? 30 : 44;
    rows.forEach(([a, bb, t, col], i) => {
      const y = 228 + i * lh;
      g.font = `600 ${lh > 40 ? 22 : 18}px "JetBrains Mono", monospace`;
      g.fillStyle = 'rgba(58,44,34,0.85)'; g.fillText(a, 48, y);
      g.fillStyle = col; g.fillText(bb, 170, y);
      g.fillStyle = 'rgba(58,44,34,0.8)'; g.font = `${lh > 40 ? 22 : 18}px Inter, sans-serif`;
      // one line each, cut with an ellipsis
      const tx = b.key === 'bughunter' ? 400 : 330, maxW = w - tx - 48;
      let s = String(t);
      if (g.measureText(s).width > maxW) { while (s.length > 3 && g.measureText(`${s}…`).width > maxW) s = s.slice(0, -1); s += '…'; }
      g.fillText(s, tx, y);
    });
  });
}

function portraitTex(s) {
  return canvasTex(400, 500, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h * 0.45, 20, w / 2, h / 2, w * 0.8);
    gr.addColorStop(0, '#1f2a24'); gr.addColorStop(1, '#070908');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(109,255,168,0.85)'; g.font = '600 22px Inter, sans-serif'; g.textAlign = 'center';
    g.fillText('A MUTANT SURVIVED', w / 2, 56);
    g.fillStyle = '#9aa3b8'; g.font = '20px "JetBrains Mono", monospace';
    g.fillText(`${s.file}:${s.line}`, w / 2, 100);
    g.textAlign = 'left'; g.font = '22px "JetBrains Mono", monospace';
    g.fillStyle = '#ff8a8a'; wrap(g, `- ${s.original}`, 30, 190, w - 60, 30, 4);
    g.fillStyle = '#6dffa8'; wrap(g, `+ ${s.mutated || '(removed)'}`, 30, 330, w - 60, 30, 4);
    g.fillStyle = 'rgba(154,163,184,0.8)'; g.font = '16px Inter, sans-serif'; g.textAlign = 'center';
    g.fillText('…and every test stayed green.', w / 2, h - 36);
  });
}

function wrap(g, text, x, y, maxW, lh, maxLines) {
  const words = String(text).split(/\s+/);
  let line = '', n = 0;
  for (const word of words) {
    const t = line ? `${line} ${word}` : word;
    if (g.measureText(t).width > maxW && line) {
      g.fillText(line, x, y + n * lh); n++; line = word;
      if (n >= maxLines - 1) { line = words.slice(words.indexOf(word)).join(' '); break; }
    } else line = t;
  }
  if (line) {
    while (g.measureText(line).width > maxW && line.length > 3) line = line.slice(0, -2);
    if (n === maxLines - 1 && words.join(' ') !== line) line = line.replace(/.{0,2}$/, '…');
    g.fillText(line, x, y + n * lh);
  }
}

// heavy pleated drapes either side of a window, tied back, with a pelmet on top
function drapes(group, wx, y, top) {
  const H = top - y - 0.15;
  const panel = (sx) => {
    const g = new THREE.PlaneGeometry(0.7, H, 28, 12);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) / 0.7 + 0.5, v = p.getY(i) / H + 0.5;   // v: 0 bottom, 1 top
      const gather = 0.55 + 0.45 * Math.abs(v - 0.38) / 0.62;     // pinched at the tie-back
      p.setX(i, (u - 0.5) * 0.7 * gather);
      p.setZ(i, Math.sin(u * Math.PI * 7) * 0.045 * (0.6 + 0.4 * gather) + (v < 0.02 ? 0.02 : 0));
    }
    g.computeVertexNormals();
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.7 / TILE.curtain, uv.getY(i) * H / TILE.curtain);
    const m = new THREE.Mesh(g, MAT.curtain);
    m.material.side = THREE.DoubleSide;
    m.position.set(wx + sx, y + H / 2 + 0.02, -0.16);
    m.rotation.y = Math.PI;
    group.add(m);
  };
  panel(-0.92); panel(0.92);
  const pel = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.32, 0.14), MAT.trim);
  pel.position.set(wx, top - 0.2, -0.1);
  group.add(pel);
}

// ---------- bright furniture for the Crew wing, drawn in code ----------
const PAINT = new THREE.MeshStandardMaterial({ color: 0xf4efe6, roughness: 0.55 });
const OAK = new THREE.MeshStandardMaterial({ color: 0xe3c79f, roughness: 0.6 });
const BOOK_COLS = [0xf2b8a2, 0xb9d7c3, 0xc9b8e8, 0xf5d79a, 0xa9c9e8, 0xe8a9c0, 0xd9c2a5];

// book titles for the spines: Kiro's world, written plainly (no logos)
const BOOK_TITLES = ['KIRO', 'AWS', 'Amazon', 'Specs', 'Steering', 'Hooks', 'MCP', 'Kiro Crew', 'EARS', 'Agents'];
function spineTex(title, col) {
  return canvasTex(64, 340, (g, w, h) => {
    g.fillStyle = `#${new THREE.Color(col).getHexString()}`; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,0.55)'; g.fillRect(0, 18, w, 4); g.fillRect(0, h - 22, w, 4);
    g.save(); g.translate(w / 2 + 9, h / 2); g.rotate(-Math.PI / 2);
    g.fillStyle = '#3a2c22'; g.font = '700 28px Inter, sans-serif'; g.textAlign = 'center';
    g.fillText(title, 0, 0); g.restore();
  });
}

// a white painted bookcase full of pastel books, a little plant and a jar in the bot's colour;
// built facing +z, then turned to face into the room
// A built-in library: floor to ceiling across most of the wall, joined to the ceiling with a crown
// and to the floor with a plinth so it reads as part of the wall. Closed cabinets below, open bays of
// shelves above, divided by pilasters. Built facing +z, centred on x along its width.
function builtInShelves(group, x, z, rotY, width, height, color) {
  const g = new THREE.Group();
  let titleIx = Math.floor(Math.random() * BOOK_TITLES.length);
  const D = 0.36, P = 0.07, BASE = 0.86, bays = Math.max(2, Math.round(width / 1.05));
  const bayW = (width - P * (bays + 1)) / bays;
  const slab = (w, h, d, px, py, pz, m = PAINT) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(px, py, pz); g.add(o); return o; };
  const back = new THREE.MeshStandardMaterial({ color: pastel(color, 0.82), roughness: 0.9 });
  slab(width, height, 0.02, 0, height / 2, -D / 2 + 0.01, back);                       // tinted back panel
  slab(width + 0.12, 0.1, D + 0.06, 0, height - 0.05, 0.02);                           // crown at the ceiling
  slab(width + 0.06, 0.12, D + 0.04, 0, 0.06, 0.01);                                   // plinth
  slab(width, 0.04, D, 0, BASE, 0.0);                                                  // counter over the cabinets
  for (let i = 0; i <= bays; i++) slab(P, height, D + 0.02, -width / 2 + P / 2 + i * (bayW + P), height / 2, 0.01);
  const knob = mat(0xc9a27a, 0.4);
  const shelfYs = []; for (let y = BASE + 0.42; y < height - 0.3; y += 0.4) shelfYs.push(y);
  for (let i = 0; i < bays; i++) {
    const cx = -width / 2 + P + bayW / 2 + i * (bayW + P);
    // cabinet doors with a recessed panel and a knob
    for (const side of [-1, 1]) {
      const dx = cx + side * bayW / 4;
      slab(bayW / 2 - 0.01, BASE - 0.16, 0.025, dx, 0.12 + (BASE - 0.16) / 2, D / 2 - 0.01);
      slab(bayW / 2 - 0.12, BASE - 0.34, 0.012, dx, 0.12 + (BASE - 0.16) / 2, D / 2 + 0.006, back);
      const k = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 8), knob); k.position.set(cx + side * 0.05, BASE - 0.2, D / 2 + 0.01); g.add(k);
    }
    shelfYs.forEach((y) => slab(bayW, 0.03, D - 0.02, cx, y, 0));
    // books on the counter and on every shelf, with a gap here and there for a pot or a jar
    [BASE + 0.02, ...shelfYs.map((y) => y + 0.015)].forEach((y, si) => {
      if (y > height - 0.35) return;
      let bx = cx - bayW / 2 + 0.02;
      const end = cx + bayW / 2 - ((si + i) % 3 === 0 ? 0.3 : 0.02);
      while (bx < end - 0.04) {
        const titled = Math.random() < 0.08;
        const bw = titled ? 0.06 : 0.03 + Math.random() * 0.035, bh = titled ? 0.32 : 0.22 + Math.random() * 0.12;
        if (bx + bw > end) break;
        const col = BOOK_COLS[Math.floor(Math.random() * BOOK_COLS.length)];
        const plain = new THREE.MeshStandardMaterial({ color: col, roughness: 0.8 });
        const book = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, 0.22),
          titled ? [plain, plain, plain, plain, new THREE.MeshStandardMaterial({ map: spineTex(BOOK_TITLES[(titleIx++) % BOOK_TITLES.length], col), roughness: 0.7 }), plain] : plain);
        book.position.set(bx + bw / 2, y + bh / 2, 0.02);
        if (!titled && Math.random() < 0.06) { book.rotation.z = 0.2; book.position.x += 0.03; }
        g.add(book); bx += bw + 0.004;
      }
      if ((si + i) % 3 === 0) {   // a little pot or a glowing jar in the gap
        const deco = (si + i) % 2
          ? new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.055, 0.12, 14), new THREE.MeshStandardMaterial({ color: 0xd98c6a, roughness: 0.8 }))
          : new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.18, 14), new THREE.MeshStandardMaterial({ color: pastel(color, 0.2), emissive: new THREE.Color(color), emissiveIntensity: 0.3, transparent: true, opacity: 0.85, roughness: 0.2 }));
        deco.position.set(cx + bayW / 2 - 0.15, y + 0.08, 0.02); g.add(deco);
      }
    });
  }
  g.position.set(x, 0, z); g.rotation.y = rotY;
  group.add(g);
}

function brightBookcase(group, x, z, rotY, color) {
  const g = new THREE.Group();
  let titleIx = Math.floor(Math.random() * BOOK_TITLES.length);
  const W = 1.6, H = 2.1, D = 0.38, t = 0.04;
  const slab = (w, h, d, px, py, pz) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), PAINT); m.position.set(px, py, pz); g.add(m); };
  slab(t, H, D, -W / 2 + t / 2, H / 2, 0); slab(t, H, D, W / 2 - t / 2, H / 2, 0);
  slab(W, t, D, 0, H - t / 2, 0); slab(W + 0.06, 0.08, D + 0.04, 0, H + 0.04, 0);   // top and a little cornice
  slab(W, 0.1, D, 0, 0.05, 0); slab(W, H, 0.02, 0, H / 2, -D / 2 + 0.01);
  const shelves = [0.1, 0.55, 1.0, 1.45];
  shelves.slice(1).forEach((y) => slab(W - 2 * t, t, D - 0.02, 0, y, 0.01));
  shelves.forEach((y, si) => {
    let bx = -W / 2 + t + 0.03;
    const end = W / 2 - t - (si === 1 ? 0.42 : si === 3 ? 0.36 : 0.05);
    while (bx < end - 0.04) {
      const bw = 0.035 + Math.random() * 0.035, bh = 0.25 + Math.random() * 0.13;
      if (bx + bw > end) break;
      const col = BOOK_COLS[Math.floor(Math.random() * BOOK_COLS.length)];
      const plain = new THREE.MeshStandardMaterial({ color: col, roughness: 0.8 });
      // every few books, a wider one with a title on its spine
      const titled = Math.random() < 0.3 && bx + 0.07 < end;
      const bwT = titled ? 0.065 : bw, bhT = titled ? 0.34 : bh;
      const book = new THREE.Mesh(new THREE.BoxGeometry(bwT, bhT, 0.24),
        titled ? [plain, plain, plain, plain, new THREE.MeshStandardMaterial({ map: spineTex(BOOK_TITLES[(titleIx++) % BOOK_TITLES.length], col), roughness: 0.7 }), plain] : plain);
      book.position.set(bx + bwT / 2, y + t / 2 + bhT / 2, 0.02);
      if (!titled && Math.random() < 0.08) { book.rotation.z = 0.18; book.position.x += 0.03; }
      g.add(book);
      bx += bwT + 0.004;
    }
  });
  // a potted plant on the second shelf and a glowing jar on the top shelf
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.07, 0.14, 16), new THREE.MeshStandardMaterial({ color: 0xd98c6a, roughness: 0.8 }));
  pot.position.set(W / 2 - 0.25, 0.55 + 0.09, 0.02); g.add(pot);
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x8fbf7a, roughness: 0.7 });
  for (let i = 0; i < 7; i++) {
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), leafMat);
    const a = (i / 7) * Math.PI * 2;
    leaf.scale.set(1, 1.6, 0.5);
    leaf.position.set(W / 2 - 0.25 + Math.cos(a) * 0.06, 0.55 + 0.24 + (i % 2) * 0.05, 0.02 + Math.sin(a) * 0.04);
    leaf.rotation.z = Math.cos(a) * 0.5; g.add(leaf);
  }
  const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.2, 16),
    new THREE.MeshStandardMaterial({ color: pastel(color, 0.2), emissive: new THREE.Color(color), emissiveIntensity: 0.35, transparent: true, opacity: 0.85, roughness: 0.15 }));
  jar.position.set(W / 2 - 0.22, 1.45 + 0.12, 0.02); g.add(jar);
  // wall-mounted: it floats clear of the floor on two hidden cleats, with a soft shadow line beneath
  const LIFT = 0.42;
  const under = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.92, 0.1), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.08, depthWrite: false }));
  under.position.set(0, -LIFT + 0.02, -D / 2 + 0.06); under.rotation.x = -Math.PI / 2; g.add(under);
  g.position.set(x, LIFT, z); g.rotation.y = rotY;
  group.add(g);
}

// a round pale-oak table on a single turned pedestal
function roundTable(group, x, z) {
  const g = new THREE.Group();
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.045, 40), OAK); top.position.y = 0.73; g.add(top);
  const lip = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.012, 8, 48), OAK); lip.rotation.x = Math.PI / 2; lip.position.y = 0.73; g.add(lip);
  const leg = new THREE.Mesh(new THREE.LatheGeometry([[0.07, 0], [0.05, 0.1], [0.06, 0.3], [0.04, 0.5], [0.05, 0.62], [0.08, 0.71]].map(([r, y]) => new THREE.Vector2(r, y)), 20), PAINT);
  g.add(leg);
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.04, 28), PAINT); foot.position.y = 0.02; g.add(foot);
  g.position.set(x, 0, z);
  group.add(g);
}

// the crew photo every desk carries
const CREW_PHOTO = (() => { const t = new THREE.TextureLoader().load('./assets/paintings/crew-photo-framed.jpg'); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; })();

// the lines a bot's monitor types out, built from the verdicts (no invented numbers)
function screenLines(b, reqs) {
  const all = reqs || [];
  const mutants = all.reduce((s, r) => s + (r.mutants?.total || 0), 0);
  const killed = all.reduce((s, r) => s + (r.mutants?.killed || 0), 0);
  const survivors = all.flatMap((r) => (r.survivors || []).map((s) => ({ ...s, id: r.id })));
  const L = [];
  if (b.key === 'warden') {
    L.push('$ wraith judge');
    all.forEach((r) => L.push(`R${r.id.padEnd(4)} ${r.verdict.padEnd(9)} ${r.mutants?.killed || 0}/${r.mutants?.total || 0}`));
  } else if (b.key === 'bughunter') {
    L.push('$ wraith ghosts');
    survivors.forEach((s) => L.push(`${s.file.split('/').pop()}:${s.line}  SURVIVED`, `  ${s.original} -> ${s.mutated || '(removed)'}`));
  } else if (b.key === 'watchman') {
    L.push('$ npx stryker run');
    all.forEach((r) => { if (r.mutants?.total) L.push(`R${r.id}  killed ${r.mutants.killed}/${r.mutants.total}`); });
    L.push(`score ${mutants ? Math.round(100 * killed / mutants) : 0}%`);
  } else if (b.key === 'scribe') {
    L.push('$ cat .kiro/specs/*/requirements.md');
    all.forEach((r) => L.push(`R${r.id} ${r.title.slice(0, 30)}…`));
  } else if (b.key === 'gardener') {
    L.push('$ ls .kiro/steering');
    L.push('tests-cite-requirements.md', 'no-fake-tests.md', 'evidence-before-done.md');
    all.filter((r) => r.verdict === 'untested').forEach((r) => L.push(`weed: R${r.id} has no test`));
  } else {
    L.push('$ wraith run');
    L.push(`worker 1: ${mutants} mutants planted`, `worker 2: ${all.filter((r) => (r.tests || []).length).length}/${all.length} cited`, `worker 3: ${all.length} verdicts`);
  }
  return L;
}

// a work corner: oak desk with a drawer, monitor typing the bot's terminal, keyboard, mouse, mug,
// a desk lamp and a cushioned chair. Built facing +z (the sitter on the +z side), then turned.
function workDesk(group, x, z, rotY, b, reqs, fx) {
  const g = new THREE.Group();
  const add = (geo, mat, px, py, pz) => { const m = new THREE.Mesh(geo, mat); m.position.set(px, py, pz); g.add(m); return m; };
  add(new THREE.BoxGeometry(1.5, 0.05, 0.7), OAK, 0, 0.75, 0);
  [[-0.7, -0.3], [-0.7, 0.3]].forEach(([lx, lz]) => add(new THREE.BoxGeometry(0.05, 0.73, 0.05), PAINT, lx, 0.365, lz));
  add(new THREE.BoxGeometry(0.42, 0.72, 0.64), PAINT, 0.52, 0.37, 0);                    // drawer unit
  [0.2, 0.45].forEach((y) => add(new THREE.BoxGeometry(0.16, 0.025, 0.02), OAK, 0.52, y, 0.33));
  // monitor
  const screenH = 0.4, screenW = 0.66;
  add(new THREE.BoxGeometry(screenW + 0.05, screenH + 0.05, 0.03), PAINT, 0, 1.12, -0.2);
  add(new THREE.CylinderGeometry(0.02, 0.02, 0.18, 10), PAINT, 0, 0.86, -0.22);
  add(new THREE.BoxGeometry(0.22, 0.015, 0.14), PAINT, 0, 0.78, -0.22);
  const c = document.createElement('canvas'); c.width = 512; c.height = 310;
  const ctx = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const screen = add(new THREE.PlaneGeometry(screenW, screenH), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }), 0, 1.12, -0.183);
  void screen;
  const lines = screenLines(b, reqs);
  const accent = ink(b.color);
  let shown = -1;
  const draw = (n) => {
    ctx.fillStyle = '#fdf8f1'; ctx.fillRect(0, 0, 512, 310);
    ctx.fillStyle = `#${pastel(b.color, 0.3).getHexString()}`; ctx.fillRect(0, 0, 512, 26);
    ctx.fillStyle = '#3a2c22'; ctx.font = '600 15px Inter, sans-serif'; ctx.fillText(`${b.name} · terminal`, 12, 18);
    ctx.font = '15px "JetBrains Mono", monospace';
    const view = lines.slice(Math.max(0, n - 13), n + 1);
    view.forEach((ln, i) => { ctx.fillStyle = ln.startsWith('$') ? accent : /SURVIVED|weed|haunted/.test(ln) ? '#1d9a5a' : '#3a2c22'; ctx.fillText(ln, 12, 48 + i * 19); });
    if (Math.floor(performance.now() / 500) % 2) { ctx.fillStyle = accent; ctx.fillRect(12, 48 + view.length * 19 - 13, 9, 15); }
    tex.needsUpdate = true;
  };
  draw(0);
  fx.ticks.push((t) => {
    const n = Math.floor(t * 1.6) % (lines.length + 6);           // types a line every ~0.6 s, pauses, starts over
    const step = Math.min(n, lines.length - 1) * 2 + (Math.floor(t * 2) % 2);
    if (step !== shown) { shown = step; draw(Math.min(n, lines.length - 1)); }
  });
  // a little framed photo of the whole crew with Kiro, standing by the monitor
  if (CREW_PHOTO) {
    const fr = new THREE.Group();
    // the picture already carries its carved wooden frame
    const ph = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.21), new THREE.MeshStandardMaterial({ map: CREW_PHOTO, roughness: 0.5 }));
    ph.position.z = 0.011; fr.add(ph);
    fr.add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.21, 0.02), new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 0.6 })));
    fr.position.set(0.5, 0.9, -0.12); fr.rotation.set(-0.15, -0.35, 0);
    g.add(fr);
  }
  // keyboard, mouse, mug
  add(new THREE.BoxGeometry(0.44, 0.02, 0.14), PAINT, -0.05, 0.785, 0.12);
  add(new THREE.BoxGeometry(0.06, 0.02, 0.09), PAINT, 0.28, 0.785, 0.13);
  const mugMat = new THREE.MeshStandardMaterial({ color: pastel(b.color, 0.35), roughness: 0.4 });
  add(new THREE.CylinderGeometry(0.045, 0.04, 0.1, 16), mugMat, -0.52, 0.825, 0.12);
  const handle = add(new THREE.TorusGeometry(0.03, 0.008, 6, 12, Math.PI), mugMat, -0.565, 0.83, 0.12); handle.rotation.z = Math.PI / 2;
  // desk lamp with a warm pool of light
  add(new THREE.CylinderGeometry(0.07, 0.08, 0.02, 16), PAINT, -0.55, 0.785, -0.2);
  const arm = add(new THREE.CylinderGeometry(0.012, 0.012, 0.4, 8), PAINT, -0.55, 0.98, -0.2); arm.rotation.z = 0.2;
  const shade = add(new THREE.ConeGeometry(0.09, 0.12, 16, 1, true), new THREE.MeshStandardMaterial({ color: pastel(b.color, 0.25), side: THREE.DoubleSide, roughness: 0.5 }), -0.5, 1.16, -0.15);
  shade.rotation.x = 0.5;
  const bulb = new THREE.PointLight(0xffd9a0, 1.2, 2.5, 1.6); bulb.position.set(-0.5, 1.08, -0.1); g.add(bulb);
  // chair
  const cushion = new THREE.MeshStandardMaterial({ color: pastel(b.color, 0.45), roughness: 0.9 });
  add(new THREE.BoxGeometry(0.46, 0.05, 0.44), PAINT, 0, 0.46, 0.55);
  add(new THREE.BoxGeometry(0.42, 0.05, 0.4), cushion, 0, 0.5, 0.55);
  [[-0.2, 0.36], [0.2, 0.36], [-0.2, 0.74], [0.2, 0.74]].forEach(([lx, lz]) => add(new THREE.BoxGeometry(0.035, 0.46, 0.035), PAINT, lx, 0.23, lz));
  add(new THREE.BoxGeometry(0.46, 0.45, 0.04), PAINT, 0, 0.72, 0.76);
  g.position.set(x, 0, z); g.rotation.y = rotY;
  group.add(g);
  return g;
}

// ---------- soft seats for the Crew wing: plump, rounded, pastel, with Kiro-violet cushions ----------
const KIRO_VIOLET = 0x9046ff;
const soft = (color, k) => new THREE.MeshStandardMaterial({ color: pastel(color, k), roughness: 0.95 });
const rbox = (w, h, d, r = 0.06) => new RoundedBoxGeometry(w, h, d, 4, Math.min(r, w / 2, h / 2, d / 2));

// a little pillow, slightly squashed and tilted
function pillow(g, color, k, x, y, z, tilt) {
  const m = new THREE.Mesh(rbox(0.36, 0.32, 0.12, 0.06), soft(color, k));
  m.scale.set(1, 1, 0.9); m.position.set(x, y, z); m.rotation.set(-0.25, 0, tilt);
  g.add(m);
}

// a knitted throw with violet polka dots, draped over an arm
function throwTex(color) {
  return canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = `#${pastel(color, 0.65).getHexString()}`; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(144,70,255,0.55)';
    for (let y = 8; y < h; y += 24) for (let x = (y / 24) % 2 ? 20 : 8; x < w; x += 24) { g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.fill(); }
  }, true);
}

// a two-seat sofa, built facing +z
function cosySofa(group, x, z, rotY, color) {
  const g = new THREE.Group();
  const body = soft(color, 0.45);
  const add = (geo, mat, px, py, pz) => { const m = new THREE.Mesh(geo, mat); m.position.set(px, py, pz); g.add(m); return m; };
  add(rbox(1.5, 0.22, 0.75, 0.08), body, 0, 0.27, 0);                       // base
  [-0.36, 0.36].forEach((sx) => add(rbox(0.7, 0.14, 0.62, 0.07), soft(color, 0.55), sx, 0.45, 0.04));   // seat cushions
  add(rbox(1.5, 0.5, 0.2, 0.09), body, 0, 0.6, -0.3);                       // back
  [-0.7, 0.7].forEach((sx) => add(rbox(0.16, 0.42, 0.75, 0.08), body, sx, 0.4, 0));   // arms
  [[-0.65, -0.3], [0.65, -0.3], [-0.65, 0.3], [0.65, 0.3]].forEach(([lx, lz]) => add(new THREE.CylinderGeometry(0.03, 0.022, 0.16, 10), OAK, lx, 0.08, lz));
  pillow(g, color, 0.25, -0.42, 0.66, -0.12, 0.25);
  pillow(g, KIRO_VIOLET, 0.35, 0.42, 0.66, -0.12, -0.2);
  pillow(g, KIRO_VIOLET, 0.55, 0.05, 0.62, -0.1, 0.05);
  // a folded throw laid flat on the right-hand seat cushion
  const throwMat = new THREE.MeshStandardMaterial({ map: throwTex(color), roughness: 1 });
  add(rbox(0.5, 0.03, 0.42, 0.01), throwMat, 0.36, 0.535, 0.1);
  add(rbox(0.5, 0.03, 0.42, 0.01), throwMat, 0.37, 0.565, 0.12).rotation.y = 0.06;
  g.position.set(x, 0, z); g.rotation.y = rotY;
  group.add(g);
}

// a plump armchair, built facing +z
function cosyArmchair(group, x, z, rotY, color) {
  const g = new THREE.Group();
  const body = soft(KIRO_VIOLET, 0.6);
  const add = (geo, mat, px, py, pz) => { const m = new THREE.Mesh(geo, mat); m.position.set(px, py, pz); g.add(m); return m; };
  add(rbox(0.8, 0.22, 0.75, 0.09), body, 0, 0.27, 0);
  add(rbox(0.6, 0.14, 0.6, 0.07), soft(KIRO_VIOLET, 0.7), 0, 0.45, 0.05);
  add(rbox(0.8, 0.55, 0.2, 0.1), body, 0, 0.62, -0.3);
  [-0.36, 0.36].forEach((sx) => add(rbox(0.14, 0.4, 0.72, 0.07), body, sx, 0.4, 0));
  [[-0.32, -0.3], [0.32, -0.3], [-0.32, 0.3], [0.32, 0.3]].forEach(([lx, lz]) => add(new THREE.CylinderGeometry(0.03, 0.022, 0.16, 10), OAK, lx, 0.08, lz));
  pillow(g, color, 0.3, 0, 0.68, -0.13, 0.12);
  g.position.set(x, 0, z); g.rotation.y = rotY;
  group.add(g);
}

// a round knitted pouf
function pouf(group, x, z, color) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.28, 0.36, 28), new THREE.MeshStandardMaterial({ map: throwTex(color), roughness: 1 }));
  m.position.set(x, 0.18, z); group.add(m);
  const top = new THREE.Mesh(new THREE.SphereGeometry(0.26, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), soft(KIRO_VIOLET, 0.55));
  top.scale.y = 0.25; top.position.set(x, 0.36, z); group.add(top);
}

// ---------- flowers and pets for the Crew wing, drawn in code ----------
const FLOWER_COLS = [0xf7a8c4, 0xffffff, 0xc9a8f0, 0xffd27a, 0xff9aa2, 0xb48cff];
const mat = (c, r = 0.8) => new THREE.MeshStandardMaterial({ color: c, roughness: r });

// a little bunch of flowers: stems, leaves and five-petal blooms in a vase
function flowerVase(group, x, y, z, color, n = 7, h = 0.32) {
  const g = new THREE.Group();
  const vase = new THREE.Mesh(new THREE.LatheGeometry([[0.0, 0], [0.06, 0], [0.075, 0.05], [0.06, 0.13], [0.04, 0.17], [0.05, 0.19]].map(([r, yy]) => new THREE.Vector2(r, yy)), 20), mat(pastel(color, 0.35), 0.35));
  g.add(vase);
  const stem = mat(0x7fae6a);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + Math.random() * 0.4, lean = 0.12 + Math.random() * 0.15, len = h * (0.8 + Math.random() * 0.35);
    const tip = new THREE.Vector3(Math.cos(a) * lean * len, 0.17 + len, Math.sin(a) * lean * len);
    const st = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, len, 5), stem);
    st.position.set(tip.x / 2, 0.17 + len / 2, tip.z / 2); st.lookAt(tip.x, tip.y + 1, tip.z); st.rotateX(Math.PI / 2);
    g.add(st);
    const petal = mat(FLOWER_COLS[(i + Math.floor(Math.random() * 6)) % FLOWER_COLS.length], 0.7);
    for (let k = 0; k < 5; k++) {
      const pa = (k / 5) * Math.PI * 2;
      const p = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), petal);
      p.scale.set(1, 0.4, 0.7); p.position.set(tip.x + Math.cos(pa) * 0.022, tip.y, tip.z + Math.sin(pa) * 0.022); g.add(p);
    }
    const heart = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), mat(0xffc94d)); heart.position.copy(tip).setY(tip.y + 0.008); g.add(heart);
  }
  g.position.set(x, y, z);
  group.add(g);
  return g;
}

// a tall potted plant with a few flowers, for a corner of the floor
function floorPlant(group, x, z, color) {
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.15, 0.38, 20), mat(pastel(color, 0.4), 0.6));
  pot.position.set(x, 0.19, z); group.add(pot);
  const leaf = mat(0x86b874, 0.7);
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2, r = 0.08 + Math.random() * 0.1;
    const l = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), leaf);
    l.scale.set(0.6, 1.8, 0.35); l.position.set(x + Math.cos(a) * r, 0.55 + Math.random() * 0.35, z + Math.sin(a) * r);
    l.rotation.set(Math.sin(a) * 0.5, a, Math.cos(a) * 0.5); group.add(l);
  }
  flowerVase(group, x, 0.38, z, color, 5, 0.55).children[0].visible = false;   // blooms rising out of the leaves
}

// a round little dog, lying down with its head up; the tail wags. Built facing +z.
// a round pet bed: a plump rim around a soft cushion, in the room's pastel
function petBed(group, x, z, color, r = 0.34) {
  const g = new THREE.Group();
  const cushion = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.86, r * 0.9, 0.07, 28), soft(color, 0.7)); cushion.position.y = 0.035; g.add(cushion);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(r, 0.075, 12, 32), soft(color, 0.45)); rim.rotation.x = Math.PI / 2; rim.position.y = 0.075; g.add(rim);
  g.position.set(x, 0, z); group.add(g);
  return g;
}

function dog(group, x, z, rotY, fur, patch, fx) {
  const g = new THREE.Group();
  const F = mat(fur, 0.95), P = mat(patch, 0.95), dark = mat(0x2a201a, 0.4);
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.2, 20, 16), F); body.scale.set(0.85, 0.62, 1.35); body.position.set(0, 0.14, 0); g.add(body);
  const spot = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 10), P); spot.scale.set(1, 0.5, 1.2); spot.position.set(0.06, 0.24, -0.05); g.add(spot);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 20, 16), F); head.position.set(0, 0.3, 0.28); g.add(head);
  const snout = new THREE.Mesh(new THREE.SphereGeometry(0.065, 14, 10), mat(0xf6efe6, 0.9)); snout.scale.set(1, 0.8, 1.1); snout.position.set(0, 0.26, 0.39); g.add(snout);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), dark); nose.position.set(0, 0.285, 0.455); g.add(nose);
  [-0.05, 0.05].forEach((ex) => { const e = new THREE.Mesh(new THREE.SphereGeometry(0.017, 10, 8), dark); e.position.set(ex, 0.335, 0.385); g.add(e); });
  [-1, 1].forEach((sd) => { const ear = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 10), P); ear.scale.set(0.45, 1.2, 0.8); ear.position.set(sd * 0.12, 0.27, 0.26); ear.rotation.z = sd * 0.3; g.add(ear); });
  [[-0.09, 0.27], [0.09, 0.27], [-0.11, -0.2], [0.11, -0.2]].forEach(([px, pz]) => { const paw = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), F); paw.scale.set(1, 0.6, 1.5); paw.position.set(px, 0.03, pz); g.add(paw); });
  const tail = new THREE.Group(); tail.position.set(0, 0.2, -0.26); g.add(tail);
  const tm = new THREE.Mesh(new THREE.CapsuleGeometry(0.025, 0.14, 4, 8), F); tm.position.y = 0.08; tm.rotation.x = -0.5; tail.add(tm);
  fx.ticks.push((t) => { tail.rotation.z = Math.sin(t * 9) * 0.5; body.scale.y = 0.62 + Math.sin(t * 2) * 0.01; });
  g.position.set(x, 0, z); g.rotation.y = rotY; group.add(g);
}

// a cat: 'sit' upright, or 'curl' asleep in a ball; it breathes. Built facing +z.
function petCat(group, x, y, z, rotY, fur, pose, fx) {
  const g = new THREE.Group();
  const F = mat(fur, 0.95), eye = mat(0xb7e36a, 0.3), pink = mat(0xf4a7b0, 0.6);
  const ears = (hx, hy, hz) => [-1, 1].forEach((sd) => { const e = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.07, 8), F); e.position.set(hx + sd * 0.055, hy + 0.08, hz); e.rotation.z = -sd * 0.25; g.add(e); });
  let body;
  if (pose === 'curl') {
    body = new THREE.Mesh(new THREE.SphereGeometry(0.15, 20, 14), F); body.scale.set(1.15, 0.55, 1); body.position.y = 0.08; g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 12), F); head.position.set(0.09, 0.1, 0.1); g.add(head);
    ears(0.09, 0.1, 0.1);
    const tail = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.025, 8, 24, Math.PI * 1.2), F); tail.rotation.x = Math.PI / 2; tail.position.y = 0.05; g.add(tail);
  } else {
    body = new THREE.Mesh(new THREE.SphereGeometry(0.11, 18, 14), F); body.scale.set(0.9, 1.25, 0.95); body.position.y = 0.13; g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.08, 18, 14), F); head.position.set(0, 0.3, 0.03); g.add(head);
    ears(0, 0.3, 0.03);
    [-0.03, 0.03].forEach((ex) => { const e = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), eye); e.position.set(ex, 0.31, 0.1); g.add(e); });
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 6), pink); nose.position.set(0, 0.29, 0.11); g.add(nose);
    const tail = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.018, 8, 20, Math.PI), F); tail.position.set(0.06, 0.02, -0.02); tail.rotation.set(Math.PI / 2, 0, 0.3); g.add(tail);
  }
  fx.ticks.push((t) => { body.scale.x = (pose === 'curl' ? 1.15 : 0.9) * (1 + Math.sin(t * 1.6) * 0.02); });
  g.position.set(x, y, z); g.rotation.y = rotY; group.add(g);
  return g;
}

// a budgie that bobs its head; optionally in a white cage on a stand. Built facing +z.
function budgie(group, x, y, z, rotY, belly, back, caged, fx) {
  const g = new THREE.Group();
  const bird = new THREE.Group(); g.add(bird);
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.045, 14, 12), mat(belly, 0.7)); body.scale.set(0.9, 1.2, 1); body.position.y = 0.06; bird.add(body);
  const wing = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 10), mat(back, 0.7)); wing.scale.set(1.05, 1, 1.1); wing.position.set(0, 0.07, -0.012); bird.add(wing);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.032, 14, 12), mat(0xfff3b0, 0.7)); head.position.set(0, 0.125, 0.01); bird.add(head);
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.009, 0.02, 8), mat(0xf2b45a, 0.5)); beak.rotation.x = Math.PI / 2 + 0.6; beak.position.set(0, 0.118, 0.04); bird.add(beak);
  [-0.018, 0.018].forEach((ex) => { const e = new THREE.Mesh(new THREE.SphereGeometry(0.006, 8, 6), mat(0x1a1410, 0.3)); e.position.set(ex, 0.13, 0.03); bird.add(e); });
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.09, 6), mat(back, 0.7)); tail.position.set(0, 0.025, -0.05); tail.rotation.x = -1.1; bird.add(tail);
  if (caged) {
    const white = mat(0xf7f2ea, 0.4);
    const ring = (yy, r) => { const m = new THREE.Mesh(new THREE.TorusGeometry(r, 0.006, 6, 32), white); m.rotation.x = Math.PI / 2; m.position.y = yy; g.add(m); };
    ring(-0.02, 0.16); ring(0.3, 0.16);
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.32, 4), white); bar.position.set(Math.cos(a) * 0.16, 0.14, Math.sin(a) * 0.16); g.add(bar); }
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xf7f2ea, wireframe: true })); dome.position.y = 0.3; g.add(dome);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.03, 24), white); base.position.y = -0.035; g.add(base);
    const perch = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.26, 6), mat(0xc9a27a)); perch.rotation.z = Math.PI / 2; perch.position.y = 0.0; g.add(perch);
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, y, 8), white); stand.position.y = -y / 2 - 0.05; g.add(stand);
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 0.03, 20), white); foot.position.y = -y - 0.035; g.add(foot);
    const hook = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.005, 6, 12), white); hook.position.y = 0.48; g.add(hook);
  }
  fx.ticks.push((t) => { const k = Math.sin(t * 3.1 + x); head.position.z = 0.01 + Math.max(0, k) * 0.015; bird.rotation.y = Math.sin(t * 0.7 + z) * 0.6; });
  g.position.set(x, y, z); g.rotation.y = rotY; group.add(g);
}

// ---------- each bot's own things, so no two rooms are alike ----------
const SILVER = new THREE.MeshStandardMaterial({ color: 0xdedbe4, metalness: 0.7, roughness: 0.25 });
const GLASS = (c) => new THREE.MeshStandardMaterial({ color: c, transparent: true, opacity: 0.35, roughness: 0.05 });
const lathe = (pts, m, seg = 20) => new THREE.Mesh(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg), m);

function teaCart(g) {           // Butler: a two-tier cart with a silver teapot and cups
  [0.25, 0.7].forEach((y) => { const t = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.03, 0.45), PAINT); t.position.y = y; g.add(t); });
  [[-0.33, -0.2], [0.33, -0.2], [-0.33, 0.2], [0.33, 0.2]].forEach(([x, z]) => { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.72, 8), SILVER); l.position.set(x, 0.36, z); g.add(l); });
  const pot = lathe([[0, 0], [0.07, 0], [0.09, 0.06], [0.08, 0.12], [0.03, 0.15], [0.02, 0.18]], SILVER); pot.position.set(-0.15, 0.715, 0); g.add(pot);
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.014, 0.1, 8), SILVER); spout.position.set(-0.04, 0.79, 0); spout.rotation.z = -0.9; g.add(spout);
  [[0.08, -0.08], [0.22, 0.06], [0.1, 0.12]].forEach(([x, z]) => { const c = lathe([[0, 0], [0.025, 0], [0.035, 0.045]], new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide, roughness: 0.3 }), 14); c.position.set(x, 0.715, z); g.add(c); });
  const cake = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.07, 20), mat(0xf7c6d0, 0.7)); cake.position.set(0, 0.3, 0); g.add(cake);
}

function keyBoard(g, color) {    // Night Watchman: a board of hooks and old keys
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.45, 0.03), OAK); g.add(board);
  const brass = new THREE.MeshStandardMaterial({ color: 0xc9a25a, metalness: 0.8, roughness: 0.35 });
  for (let i = 0; i < 6; i++) {
    const x = -0.27 + i * 0.108, y = 0.1 - (i % 2) * 0.16;
    const hook = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.04, 6), brass); hook.rotation.x = Math.PI / 2; hook.position.set(x, y, 0.03); g.add(hook);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.004, 6, 14), brass); ring.position.set(x, y - 0.025, 0.04); g.add(ring);
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.08, 0.006), brass); shaft.position.set(x, y - 0.08, 0.04); g.add(shaft);
    const bit = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.012, 0.006), brass); bit.position.set(x + 0.01, y - 0.11, 0.04); g.add(bit);
  }
  const tag = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.01), mat(pastel(color, 0.4))); tag.position.set(0, 0.19, 0.02); g.add(tag);
}

function lanternRow(g, fx) {     // Night Watchman: spare lanterns lined up on the floor, glowing green
  for (let i = 0; i < 3; i++) {
    const L = new THREE.Group(); L.position.x = (i - 1) * 0.3;
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.16, 12), new THREE.MeshStandardMaterial({ color: 0xbfffb0, emissive: 0x7dff6a, emissiveIntensity: 0.9, transparent: true, opacity: 0.8 }));
    glass.position.y = 0.12; L.add(glass);
    [0.035, 0.215].forEach((y) => { const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.03, 12), mat(0x6c6a72, 0.5)); cap.position.y = y; L.add(cap); });
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.005, 6, 12, Math.PI), mat(0x6c6a72, 0.5)); handle.position.y = 0.23; L.add(handle);
    g.add(L);
  }
  const glow = new THREE.PointLight(0x8dff7a, 0.8, 2.2, 1.8); glow.position.y = 0.3; g.add(glow);
  fx.ticks.push((t) => { glow.intensity = 0.7 + 0.2 * Math.sin(t * 2.3); });
}

function specimenTex(color, seed) {
  return canvasTex(160, 200, (g, w, h) => {
    g.fillStyle = '#fbf6ec'; g.fillRect(0, 0, w, h);
    g.save(); g.translate(w / 2, h / 2 - 6); g.rotate((seed - 1) * 0.3);
    g.strokeStyle = '#3a2c22'; g.lineWidth = 3;
    for (let k = -1; k <= 1; k++) [-1, 1].forEach((sd) => { g.beginPath(); g.moveTo(0, k * 16); g.lineTo(sd * 34, k * 22 - 10); g.lineTo(sd * 40, k * 26); g.stroke(); });
    g.fillStyle = ['#3f7fcf', '#5aa86a', '#9046ff'][seed % 3]; g.beginPath(); g.ellipse(0, 6, 20, 32, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.beginPath(); g.ellipse(-6, -2, 5, 14, 0.2, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#3a2c22'; g.beginPath(); g.arc(0, -30, 11, 0, Math.PI * 2); g.fill();
    g.restore();
    g.fillStyle = '#7a6a5a'; g.font = 'italic 13px serif'; g.textAlign = 'center'; g.fillText(['Mutans fugax', 'Spectra viridis', 'Kiro beetle'][seed % 3], w / 2, h - 14);
  });
}
function specimenWall(g, color) {   // Bug Hunter: three framed beetles
  [-0.36, 0, 0.36].forEach((x, i) => {
    const fr = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.37, 0.025), OAK); fr.position.set(x, (i % 2) * 0.08, 0); g.add(fr);
    const pic = new THREE.Mesh(new THREE.PlaneGeometry(0.25, 0.31), new THREE.MeshStandardMaterial({ map: specimenTex(color, i), roughness: 0.6 })); pic.position.set(x, (i % 2) * 0.08, 0.014); g.add(pic);
  });
}
function bugJars(g, fx) {           // Bug Hunter: a low shelf of jars, each with a little beetle crawling inside
  const shelf = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.04, 0.3), PAINT); shelf.position.y = 0.45; g.add(shelf);
  [[-0.4, 0.22], [0.4, 0.22]].forEach(([x]) => { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.45, 0.28), PAINT); leg.position.set(x, 0.225, 0); g.add(leg); });
  [-0.3, -0.05, 0.2].forEach((x, i) => {
    const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.2, 16), GLASS(0xe8fff0)); jar.position.set(x, 0.57, 0); g.add(jar);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.074, 0.074, 0.025, 16), mat(0xc9b8e8, 0.5)); lid.position.set(x, 0.68, 0); g.add(lid);
    const bug = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), mat([0x3f7fcf, 0x5aa86a, 0x9046ff][i], 0.3)); bug.scale.set(1, 0.5, 1.4); g.add(bug);
    bug.userData.dynamic = true;
    fx.ticks.push((t) => { const a = t * (0.8 + i * 0.3) + i; bug.position.set(x + Math.cos(a) * 0.035, 0.48 + 0.005, Math.sin(a) * 0.035); bug.rotation.y = -a; });
  });
  const lens = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.008, 8, 20), mat(0xc9a25a, 0.3)); lens.position.set(0.38, 0.5, 0.04); lens.rotation.x = -1.2; g.add(lens);
}

function lectern(g) {             // Scribe: a slanted writing desk with an open book and a quill
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 1.0, 12), OAK); post.position.y = 0.5; g.add(post);
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 0.04, 20), OAK); foot.position.y = 0.02; g.add(foot);
  const top = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.03, 0.38), OAK); top.position.y = 1.05; top.rotation.x = 0.35; g.add(top);
  const book = new THREE.Group(); book.position.set(0, 1.08, 0.01); book.rotation.x = 0.35; g.add(book);
  [-1, 1].forEach((sd) => { const pg = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.025, 0.28), mat(0xfbf3e2, 0.9)); pg.position.x = sd * 0.1; pg.rotation.z = sd * -0.08; book.add(pg); });
  const quill = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.28, 6), mat(0x2b2b33, 0.6)); quill.scale.set(1, 1, 0.25); quill.position.set(0.18, 0.12, 0.02); quill.rotation.z = -0.6; book.add(quill);
}
function scrollBasket(g) {        // Scribe: a basket of rolled-up scrolls
  const basket = lathe([[0, 0], [0.16, 0], [0.19, 0.25], [0.2, 0.27]], new THREE.MeshStandardMaterial({ color: 0xd9b98a, side: THREE.DoubleSide, roughness: 0.9 }), 24); g.add(basket);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const sc = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.42, 12), mat(0xf3e6c8, 0.9));
    sc.position.set(Math.cos(a) * 0.08, 0.3, Math.sin(a) * 0.08); sc.rotation.set(Math.sin(a) * 0.25, 0, Math.cos(a) * 0.25); g.add(sc);
    const tie = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.005, 6, 12), mat(i % 2 ? 0x9046ff : 0xc94a4a, 0.6)); tie.rotation.x = Math.PI / 2; tie.position.copy(sc.position); g.add(tie);
  }
}

function plantShelf(g, color) {   // Gardener: a three-tier shelf crowded with little pots
  [0.3, 0.75, 1.2].forEach((y, ti) => {
    const t = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.03, 0.3), OAK); t.position.y = y; g.add(t);
    for (let i = 0; i < 4; i++) {
      const x = -0.32 + i * 0.21;
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.045, 0.09, 14), mat([0xd98c6a, pastel(color, 0.4), 0xc9b8e8, 0xf3e6d2][(i + ti) % 4], 0.7)); pot.position.set(x, y + 0.06, 0); g.add(pot);
      const leaves = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 8), mat([0x86b874, 0x6fa35f, 0x9cc98a][(i + ti) % 3], 0.8)); leaves.scale.y = 1.2 + ((i * 7 + ti) % 3) * 0.3; leaves.position.set(x, y + 0.16, 0); g.add(leaves);
      if ((i + ti) % 3 === 0) { const fl = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), mat(FLOWER_COLS[(i * 3 + ti) % FLOWER_COLS.length])); fl.position.set(x + 0.03, y + 0.24, 0.03); g.add(fl); }
    }
  });
  [-0.44, 0.44].forEach((x) => { const side = new THREE.Mesh(new THREE.BoxGeometry(0.03, 1.25, 0.3), OAK); side.position.set(x, 0.625, 0); g.add(side); });
}
function wateringCan(g, color) {  // Gardener: a pastel watering can
  const can = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.22, 20), mat(pastel(color, 0.3), 0.4)); can.position.y = 0.11; g.add(can);
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.02, 0.3, 8), mat(pastel(color, 0.3), 0.4)); spout.position.set(0.18, 0.2, 0); spout.rotation.z = -0.9; g.add(spout);
  const rose = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.015, 0.03, 12), mat(pastel(color, 0.3), 0.4)); rose.position.set(0.29, 0.29, 0); rose.rotation.z = -0.9; g.add(rose);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.012, 8, 16, Math.PI), mat(pastel(color, 0.3), 0.4)); handle.position.y = 0.22; g.add(handle);
}

function bigHourglass(g, fx) {    // Wraith Warden: a tall hourglass whose violet sand runs and turns over
  const wood = OAK;
  [0.02, 0.92].forEach((y) => { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.05, 24), wood); p.position.y = y; g.add(p); });
  for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; const r = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.9, 8), wood); r.position.set(Math.cos(a) * 0.2, 0.47, Math.sin(a) * 0.2); g.add(r); }
  const glass = lathe([[0.01, 0.05], [0.16, 0.12], [0.17, 0.3], [0.03, 0.47], [0.17, 0.64], [0.16, 0.82], [0.01, 0.89]], GLASS(0xf2ecff), 24); g.add(glass);
  const sandMat = new THREE.MeshStandardMaterial({ color: 0xb48cff, emissive: 0x9046ff, emissiveIntensity: 0.25, roughness: 0.9 });
  const top = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.16, 20), sandMat); top.rotation.x = Math.PI; g.add(top);
  const bottom = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.16, 20), sandMat); g.add(bottom);
  const stream = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.3, 6), sandMat); stream.position.y = 0.36; g.add(stream);
  top.userData.dynamic = bottom.userData.dynamic = true;
  fx.ticks.push((t) => {
    const k = (t % 30) / 30;                      // thirty seconds to run through
    top.scale.setScalar(Math.max(0.05, 1 - k)); top.position.y = 0.6 + 0.08 * (1 - k);
    bottom.scale.setScalar(Math.max(0.05, k)); bottom.position.y = 0.06 + 0.08 * k;
  });
}
function lockedChest(g) {         // Wraith Warden: a chest with a brass lock, where proofs are kept
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.36, 0.42), mat(pastel(KIRO_VIOLET, 0.55), 0.6)); body.position.y = 0.18; g.add(body);
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.7, 20, 1, false, 0, Math.PI), mat(pastel(KIRO_VIOLET, 0.45), 0.6)); lid.rotation.z = Math.PI / 2; lid.position.y = 0.36; g.add(lid);
  const brass = new THREE.MeshStandardMaterial({ color: 0xc9a25a, metalness: 0.8, roughness: 0.3 });
  [-0.28, 0.28].forEach((x) => { const band = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.38, 0.44), brass); band.position.set(x, 0.19, 0); g.add(band); });
  const lock = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.09, 0.03), brass); lock.position.set(0, 0.33, 0.22); g.add(lock);
}

// ---------- a bed for each bot, each in its own style; built with the head at -z, foot towards +z ----------
function quiltTex(color, kind) {
  return canvasTex(256, 256, (g, w, h) => {
    const base = `#${pastel(color, 0.55).getHexString()}`, line = `#${pastel(color, 0.2).getHexString()}`;
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    if (kind === 'plaid') { g.globalAlpha = 0.35; g.fillStyle = line; for (let k = 0; k < w; k += 64) { g.fillRect(k, 0, 18, h); g.fillRect(0, k, w, 18); } g.globalAlpha = 1; }
    if (kind === 'leaves') { g.fillStyle = 'rgba(110,160,90,0.5)'; for (let i = 0; i < 26; i++) { g.save(); g.translate((i * 97) % w, (i * 57) % h); g.rotate(i); g.beginPath(); g.ellipse(0, 0, 6, 14, 0, 0, Math.PI * 2); g.fill(); g.restore(); } }
    if (kind === 'stars') { g.fillStyle = 'rgba(255,235,170,0.9)'; for (let i = 0; i < 18; i++) { const x = (i * 83) % w, y = (i * 47) % h; g.beginPath(); for (let k = 0; k < 10; k++) { const rr = k % 2 ? 3 : 7, a = (k / 10) * Math.PI * 2; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } g.fill(); } }
    if (kind === 'patch') { for (let y = 0; y < h; y += 64) for (let x = 0; x < w; x += 64) { g.fillStyle = [base, line, '#fbf3e8', `#${pastel(KIRO_VIOLET, 0.6).getHexString()}`][((x + y) / 64) % 4]; g.fillRect(x, y, 64, 64); } }
  }, true);
}
function mattressWithQuilt(g, color, kind, w = 1.0, l = 1.9, y = 0.35) {
  const add = (geo, m, px, py, pz) => { const o = new THREE.Mesh(geo, m); o.position.set(px, py, pz); g.add(o); return o; };
  add(rbox(w, 0.2, l, 0.06), mat(0xfbf7f0, 0.9), 0, y, 0);
  add(rbox(w + 0.04, 0.06, l * 0.68, 0.03), new THREE.MeshStandardMaterial({ map: quiltTex(color, kind), roughness: 1 }), 0, y + 0.12, l * 0.15);
  plumpPillow(g, -w * 0.22, y + 0.1, -l / 2 + 0.27, 0xffffff, 0.04);
  plumpPillow(g, w * 0.22, y + 0.1, -l / 2 + 0.27, KIRO_VIOLET, -0.05);
}
// Each bot naps in a deep lounge armchair with a footstool (Blender: assets/props/chair.glb,
// footstool.glb), in the back corner by the east wall, turned toward the room and the door.
const BED_QUILT = { butler: 'plaid', watchman: 'stars', bughunter: 'patch', scribe: 'stars', gardener: 'leaves', warden: 'stars' };
const chairSpot = (b) => ({ x: b.x[1] - 0.75, z: CREW_Z[0] + 1.15, rotY: -0.93 });
function chairFor(group, b) {
  const c = b.key === 'warden' ? KIRO_VIOLET : b.color, at = chairSpot(b);
  const paint = (m) => m.traverse((o) => {
    if (!o.isMesh) return;
    const n = (o.material && o.material.name) || '';
    o.material = n === 'frame' ? soft(c, 0.55) : n === 'cushion' ? soft(c, 0.3) : mat(0xc9a27a, 0.6);
  });
  const chair = new THREE.Group(); chair.position.set(at.x, 0, at.z); chair.rotation.y = at.rotY; group.add(chair);
  const stool = new THREE.Group(); stool.position.set(at.x + Math.sin(at.rotY) * 0.95, 0, at.z + Math.cos(at.rotY) * 0.95); stool.rotation.y = at.rotY; group.add(stool);
  // the realistic cream armchair (Meshy community, CC0), sized to the old lounge chair's footprint so the
  // bot's sleep pose still sinks into its seat; the old chair stays as a fallback if it fails to load
  Promise.all([propModel('chair.glb'), propModel('cream-armchair.glb')]).then(([old, cream]) => {
    const ob = new THREE.Box3().setFromObject(old), os = ob.getSize(new THREE.Vector3());
    const m = cream.clone(true), cb = new THREE.Box3().setFromObject(m), cs = cb.getSize(new THREE.Vector3());
    m.scale.setScalar(Math.min(os.x / cs.x, os.y / cs.y) * 1.3);   // a deep armchair, sized to the new desks
    const nb = new THREE.Box3().setFromObject(m), nc = nb.getCenter(new THREE.Vector3()), oc = ob.getCenter(new THREE.Vector3());
    m.position.set(oc.x - nc.x, ob.min.y - nb.min.y, oc.z - nc.z);
    m.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    chair.add(m);
  }).catch(() => propModel('chair.glb').then((src) => { const m = src.clone(true); paint(m); chair.add(m); }).catch(() => {}));
  propModel('footstool.glb').then((src) => { const m = src.clone(true); paint(m); stool.add(m); }).catch(() => {});
  // a pile of folded waffle blankets on the footstool (Meshy community, CC0)
  propModel('folded-blankets.glb').then((src) => {
    const m = src.clone(true), bb = new THREE.Box3().setFromObject(m), sz = bb.getSize(new THREE.Vector3());
    m.scale.setScalar(0.46 / Math.max(sz.x, sz.z));
    const nb = new THREE.Box3().setFromObject(m), c = nb.getCenter(new THREE.Vector3());
    m.position.set(-c.x, 0.43 - nb.min.y, -c.z); m.rotation.y = 0.3;
    stool.add(m);
  }).catch(() => {});
  // a small cushion tucked in the corner of the seat
  plumpPillow(chair, 0.33, 0.37, 0.12, KIRO_VIOLET, -0.5, 1.2);
}

// place each bot's things in its room: spot A by the back wall, spot B in the corner by the door,
// and wall decor on the east wall near the door
function characterProps(world, b, fx) {
  const cx = (b.x[0] + b.x[1]) / 2;
  const at = (fn, x, y, z, rotY = 0) => { const g = new THREE.Group(); fn(g); g.position.set(x, y, z); g.rotation.y = rotY; world.add(g); return g; };
  const A = [cx - 1.15, CREW_Z[0] + 0.4], B = [b.x[1] - 0.4, CREW_Z[1] - 0.6], wallE = [b.x[1] - 0.02, CREW_Z[1] - 1.0];
  if (b.key === 'butler') at(teaCart, B[0], 0, B[1], -Math.PI / 2);
  if (b.key === 'watchman') { at((g) => keyBoard(g, b.color), wallE[0], 1.55, wallE[1], -Math.PI / 2); at((g) => lanternRow(g, fx), A[0], 0, A[1]); }
  if (b.key === 'bughunter') { at((g) => specimenWall(g, b.color), wallE[0], 1.75, wallE[1], -Math.PI / 2); at((g) => bugJars(g, fx), A[0], 0, A[1]); }
  if (b.key === 'scribe') { at(lectern, A[0], 0, A[1] + 0.2, 0.3); at(scrollBasket, B[0], 0, B[1]); }
  if (b.key === 'gardener') { at((g) => plantShelf(g, b.color), A[0], 0, A[1]); at((g) => wateringCan(g, b.color), B[0], 0, B[1], -0.8); }
  if (b.key === 'warden') { at((g) => bigHourglass(g, fx), A[0], 0, A[1] + 0.1); at(lockedChest, B[0], 0, B[1] - 0.1, -Math.PI / 2); }
}

// ---------- baking: merge a group's plain, still meshes into one vertex-coloured mesh ----------
// Thousands of little books, petals and legs are thousands of draw calls. Anything that is plain
// (no texture, opaque, not metallic, not glowing, front-sided) and not marked dynamic is folded
// into a single mesh; textured, glowing or animated parts stay as they are.
const BAKED_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
function bakeStatic(group) {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const parts = [], gone = [];
  const isDynamic = (o) => { for (let p = o; p && p !== group; p = p.parent) if (p.userData.dynamic) return true; return false; };
  group.traverse((o) => {
    if (!o.isMesh || isDynamic(o)) return;
    const m = o.material;
    if (Array.isArray(m) || m.map || m.transparent || m.wireframe || m.side !== THREE.FrontSide || (m.metalness || 0) > 0.3) return;
    if (m.emissive && (m.emissive.r + m.emissive.g + m.emissive.b) > 0.001 && (m.emissiveIntensity || 0) > 0) return;
    if (!m.color) return;
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    const n = g.attributes.position.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = m.color.r; col[i * 3 + 1] = m.color.g; col[i * 3 + 2] = m.color.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    parts.push(g); gone.push(o);
  });
  if (parts.length < 2) return 0;
  const merged = mergeGeometries(parts, false);
  if (!merged) return 0;
  gone.forEach((o) => o.parent.remove(o));
  group.add(new THREE.Mesh(merged, BAKED_MAT));
  return gone.length;
}

// merge every still mesh that shares one of the given materials into one mesh per material
// (walls, floors, ceilings, mouldings, panelling, code-drawn furniture). Hundreds of quads become a
// handful of draw calls. Camera colliders keep pointing at the original quads, which stay valid
// for raycasting after they leave the scene.
function bakeByMaterial(root, allow, keyOf = () => '') {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const groups = new Map();
  const isDynamic = (o) => { for (let p = o; p && p !== root; p = p.parent) if (p.userData.dynamic) return true; return false; };
  root.traverse((o) => {
    if (!o.isMesh || o.isSkinnedMesh || Array.isArray(o.material) || !allow.has(o.material) || isDynamic(o)) return;
    const k = o.material.uuid + '|' + keyOf(o);
    if (!groups.has(k)) groups.set(k, { material: o.material, meshes: [] });
    groups.get(k).meshes.push(o);
  });
  let removed = 0;
  for (const { material, meshes } of groups.values()) {
    if (meshes.length < 2) continue;
    const geos = meshes.map((o) => {
      const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
      return g;
    });
    const keep = ['position', 'normal', 'uv', 'color'].filter((k) => geos.every((g) => g.attributes[k]));
    geos.forEach((g) => { for (const k of Object.keys(g.attributes)) if (!keep.includes(k)) g.deleteAttribute(k); g.morphAttributes = {}; g.clearGroups(); });
    const merged = mergeGeometries(geos, false);
    if (!merged) continue;
    meshes.forEach((o) => o.parent && o.parent.remove(o));
    root.add(new THREE.Mesh(merged, material));
    removed += meshes.length - 1;
  }
  return removed;
}

// ---------- culling: draw only the regions the viewer can actually see ----------
// Every room is furnished, so drawing the whole house each frame means millions of triangles behind
// walls. Each furniture mesh is filed under the floor-plan region that holds its centre; each frame
// only the viewer's region and the regions two steps away (room -> doorway -> corridor) are drawn,
// and a two-step region only when it is close. The shell (walls, floors, ceilings) stays one mesh
// per material and is always drawn, so nothing ever opens a hole in a wall.
const yRange = (r) => (r.ramp ? [Math.min(r.ramp.y0, r.ramp.y1), Math.max(r.ramp.y0, r.ramp.y1)] : [r.y, r.y]);
const OPEN_WELL = new Set(['stair', 'gallery', 'landing']);
function regionLinks(plan) {
  const links = plan.map(() => new Set());
  plan.forEach((a, i) => plan.forEach((b, j) => {
    if (j <= i) return;
    const eps = OPEN_WELL.has(a.type) || OPEN_WELL.has(b.type) ? 0.3 : 0.05;
    const touch = a.x[0] <= b.x[1] + eps && b.x[0] <= a.x[1] + eps && a.z[0] <= b.z[1] + eps && b.z[0] <= a.z[1] + eps;
    const [ay0, ay1] = yRange(a), [by0, by1] = yRange(b);
    if (touch && ay0 <= by1 + 0.5 && by0 <= ay1 + 0.5) { links[i].add(j); links[j].add(i); }
  }));
  return links;
}
function regionHolding(plan, p) {
  for (let i = 0; i < plan.length; i++) {
    const r = plan[i];
    if (!inside(r, p.x, p.z)) continue;
    const [y0, y1] = yRange(r);
    if (p.y >= y0 - 0.3 && p.y <= y1 + r.ceil + 0.3) return i;
  }
  return -1;
}
function createCuller(plan, world, shell) {
  const links = regionLinks(plan);
  const cells = plan.map(() => []);
  const box = new THREE.Box3(), c = new THREE.Vector3(), sz = new THREE.Vector3();
  world.updateMatrixWorld(true);
  let filed = 0;
  world.traverse((o) => {
    if (!o.isMesh || shell.has(o.material)) return;
    for (let a = o; a; a = a.parent) if (a.userData.roam || a.userData.noCull) return;   // the bots walk between rooms; floor-level rugs would file into the room below
    box.setFromObject(o); box.getCenter(c); box.getSize(sz);
    if (sz.x > 10 || sz.z > 10) return;          // spans several regions: always drawn
    const i = regionHolding(plan, c);
    if (i < 0) return;
    cells[i].push(o); filed++;
  });
  const dist = (r, x, z) => Math.hypot(Math.max(r.x[0] - x, 0, x - r.x[1]), Math.max(r.z[0] - z, 0, z - r.z[1]));
  let last = '';
  function update(viewer, camPos) {
    // visibility spreads from where the ghost is; the third-person camera may hang back through a
    // doorway, so its own region is drawn too, but nothing is opened up from it
    const h = regionHolding(plan, viewer), cam = regionHolding(plan, camPos);
    if (h < 0) return;
    const show = new Set([h]);
    if (cam >= 0) show.add(cam);
    links[h].forEach((n) => {
      show.add(n);
      links[n].forEach((m) => { if (dist(plan[m], viewer.x, viewer.z) < 9) show.add(m); });
    });
    const key = [...show].sort((a, b) => a - b).join(',');
    if (key === last) return;
    last = key;
    cells.forEach((list, i) => { const v = show.has(i); for (const o of list) o.visible = v; });
  }
  return { update, filed, regionOf: (p) => regionHolding(plan, p) };
}

// ---------- furniture: Poly Haven models (CC0), a cloth-simulated dust sheet, Meshy paintings ----------
const PROPS = ['armchair', 'greenchair', 'rocking', 'sofa', 'gothicchair', 'cabinet', 'table', 'chandelier', 'candle1', 'candle3', 'candelabra', 'clock', 'covered', 'bookcase', 'mantelclock', 'fireplace', 'bookstack', 'bones', 'skullpumpkin', 'pumpkins', 'bonehand', 'grimtome'];
const PAINTINGS = ['p1-inspector', 'p2-lantern-lady', 'p3-mansion', 'p4-vanitas', 'g1-clerk', 'g2-lady', 'g3-gentleman'];

function loadProps(loader) {
  return Promise.all(PROPS.map((n) => loader.loadAsync(`./assets/props/${n}.glb`)
    .then((g) => {
      g.scene.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = false; o.receiveShadow = false;
        // glass with transmission makes three.js render the whole scene a second time every frame;
        // plain transparency looks the same on chandelier crystals at this size
        const m = o.material;
        if (m && m.transmission > 0) { m.transmission = 0; m.transparent = true; m.opacity = 0.45; m.depthWrite = false; }
      });
      return [n, g.scene];
    })
    .catch(() => [n, null])))
    .then((pairs) => Object.fromEntries(pairs));
}

function loadPaintings() {
  const tl = new THREE.TextureLoader();
  return Promise.all(PAINTINGS.map((n) => tl.loadAsync(`./assets/paintings/${n}.jpg`).then((t) => {
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }).catch(() => null)));
}

function place(group, props, name, x, y, z, rotY = 0, scale = 1) {
  const src = props[name];
  if (!src) return null;
  const o = cloneSkinned(src);   // keeps skinned parts (clock hands) bound to their own bones
  o.position.set(x, y, z);
  o.rotation.y = rotY;
  o.scale.setScalar(scale);
  group.add(o);
  return o;
}

// a gilded frame around an oil painting, hung on a wall (rotY: 0 faces +z, PI/2 faces +x, -PI/2 faces -x)
// The stair is haunted: every step Kiro takes flashes its riser blood red, poison green or violet,
// and at the same moment a backlit shadow rears up on the landing wall ahead (a clawed hand, a
// witch, a giant spider, the reaper), a different one for each quarter of the flight.
function stairScare(world, fx, getWalker) {
  const c0 = COR_Z[0], steps = 16, run = 8, rise = STORY, depth = run / steps, h = rise / steps;
  const COLORS = [new THREE.Color(1.0, 0.08, 0.06), new THREE.Color(0.35, 1.0, 0.25), new THREE.Color(0.65, 0.2, 1.0)];
  const risers = [];
  for (let i = 0; i < steps; i++) {
    const m = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, toneMapped: false, depthWrite: false, blending: THREE.AdditiveBlending });
    const r = new THREE.Mesh(new THREE.PlaneGeometry(2.7, h * 0.92), m);
    r.position.set(0, i * h + h / 2, c0 - i * depth + 0.006);
    world.add(r); risers.push({ m, glow: 0, color: COLORS[i % 3] });
  }
  const shape = (draw) => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 512; const g = c.getContext('2d');
    const rg = g.createRadialGradient(256, 270, 20, 256, 270, 250);
    rg.addColorStop(0, 'rgba(255,255,255,0.95)'); rg.addColorStop(0.55, 'rgba(255,255,255,0.45)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = rg; g.fillRect(0, 0, 512, 512);
    g.fillStyle = '#000'; g.strokeStyle = '#000'; g.lineCap = 'round'; g.lineJoin = 'round';
    draw(g);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  };
  const shadows = [
    shape((g) => {   // a clawed hand reaching up
      g.beginPath(); g.moveTo(200, 512); g.lineTo(215, 330); g.quadraticCurveTo(256, 300, 300, 330); g.lineTo(318, 512); g.fill();
      [[-60, -150, -0.35], [-22, -190, -0.12], [18, -200, 0.08], [56, -175, 0.3], [-80, -60, -0.9]].forEach(([dx, dy, a]) => {
        g.lineWidth = 22; g.beginPath(); g.moveTo(258 + dx * 0.4, 330); g.quadraticCurveTo(258 + dx, 330 + dy * 0.6, 258 + dx + Math.sin(a) * 30, 330 + dy); g.stroke();
        g.beginPath(); g.moveTo(258 + dx + Math.sin(a) * 30 - 8, 330 + dy + 6); g.lineTo(258 + dx + Math.sin(a) * 30 + 14, 330 + dy - 34); g.lineTo(258 + dx + Math.sin(a) * 30 + 10, 330 + dy + 4); g.fill();
      });
    }),
    shape((g) => {   // a witch in profile, hooked nose and hat
      g.beginPath(); g.moveTo(150, 512); g.quadraticCurveTo(170, 330, 250, 300); g.quadraticCurveTo(330, 320, 360, 512); g.fill();
      g.beginPath(); g.arc(255, 255, 58, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.moveTo(300, 250); g.lineTo(352, 278); g.lineTo(300, 272); g.fill();
      g.beginPath(); g.moveTo(296, 292); g.lineTo(322, 300); g.lineTo(296, 304); g.fill();
      g.beginPath(); g.ellipse(250, 205, 118, 18, -0.08, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.moveTo(190, 205); g.quadraticCurveTo(230, 120, 220, 40); g.quadraticCurveTo(268, 110, 305, 200); g.fill();
      g.lineWidth = 16; g.beginPath(); g.moveTo(190, 380); g.quadraticCurveTo(140, 300, 120, 250); g.stroke();
      [[118, 250, 90, 230], [118, 250, 100, 215], [118, 250, 122, 210]].forEach(([a, b, c2, d]) => { g.lineWidth = 9; g.beginPath(); g.moveTo(a, b); g.lineTo(c2, d); g.stroke(); });
    }),
    shape((g) => {   // a giant spider dropping on its thread
      g.lineWidth = 5; g.beginPath(); g.moveTo(256, 0); g.lineTo(256, 200); g.stroke();
      g.beginPath(); g.ellipse(256, 270, 62, 78, 0, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(256, 190, 36, 0, Math.PI * 2); g.fill();
      g.lineWidth = 14;
      for (const sx of [-1, 1]) for (let i = 0; i < 4; i++) {
        const y = 215 + i * 22;
        g.beginPath(); g.moveTo(256, y); g.quadraticCurveTo(256 + sx * (120 + i * 10), y - 90 + i * 20, 256 + sx * (180 + i * 12), y + 60 + i * 40); g.stroke();
      }
    }),
    shape((g) => {   // the reaper: hood, robe and scythe
      g.beginPath(); g.moveTo(170, 512); g.quadraticCurveTo(180, 330, 205, 240); g.quadraticCurveTo(256, 140, 310, 240); g.quadraticCurveTo(335, 330, 345, 512); g.fill();
      g.lineWidth = 12; g.beginPath(); g.moveTo(380, 500); g.lineTo(350, 90); g.stroke();
      g.beginPath(); g.moveTo(350, 92); g.quadraticCurveTo(250, 40, 170, 120); g.quadraticCurveTo(250, 80, 345, 120); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.0)';
    }),
  ];
  const tint = [new THREE.Color(1.0, 0.25, 0.15), new THREE.Color(0.4, 1.0, 0.35), new THREE.Color(0.75, 0.35, 1.0), new THREE.Color(1.0, 0.25, 0.15)];
  const wallMat = new THREE.MeshBasicMaterial({ map: shadows[0], transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 3.0), wallMat);
  wall.position.set(0, STORY + 1.75, c0 - run - 2 + 0.03);
  wall.userData.noCull = true;
  world.add(wall);
  let lastStep = -1, scare = 0, band = -1, lastCackle = -10;
  fx.ticks.push((t) => {
    const w = getWalker && getWalker();
    if (!w) return;
    const on = Math.abs(w.pos.x) < 1.4 && w.pos.z < c0 && w.pos.z > c0 - run && w.floor < rise + 0.1;
    const step = on ? Math.min(steps - 1, Math.floor((c0 - w.pos.z) / depth)) : -1;
    if (step >= 0 && step !== lastStep) {
      risers[step].glow = 1;
      stepCreak(step);                                    // every tread groans
      const b = Math.min(3, Math.floor(step / 4));
      if (b !== band) { band = b; wallMat.map = shadows[b]; wallMat.needsUpdate = true; }
      // a witch's cackle with each new shadow, at most every 4 s
      if (lastStep >= 0 && step % 4 === 0 && t - lastCackle > 4) { cackle(); lastCackle = t; }
      scare = 1;
    }
    lastStep = step;
    for (const r of risers) {
      if (r.glow <= 0) continue;
      r.glow = Math.max(0, r.glow - 0.016 * 1.4);
      r.m.opacity = r.glow; r.m.color.copy(r.color).multiplyScalar(1.6 * r.glow);
    }
    scare = Math.max(0, scare - 0.016 * 0.9);
    const k = Math.min(1, scare * 1.6);
    wallMat.opacity = k * (0.85 + 0.15 * Math.sin(t * 23));
    if (band >= 0) wallMat.color.copy(tint[band]).multiplyScalar(1.4);
    wall.scale.setScalar(0.9 + 0.15 * (1 - scare));
  });
}

// Halloween on the main stair: a garland of warm and violet bulbs swagged along both walls at
// handrail height, with little glowing ghosts and jack-o'-lanterns hanging from it
function stairGarland(world) {
  const c0 = COR_Z[0], run = 8, rise = STORY;
  const yAt = (z) => THREE.MathUtils.clamp((c0 - z) / run, 0, 1) * rise;
  const bulbs = [], charms = [];
  // kept a little in from the side walls and the foot of the flight, so no bulb shows past a wall edge
  [-1.2, 1.2].forEach((x, side) => {
    for (let z = c0 - 0.7; z > c0 - run + 0.2; z -= 0.12) {
      const seg = ((c0 - z) % 1.0) / 1.0;                       // a swag every metre
      bulbs.push([x, yAt(z) + 1.05 - Math.sin(seg * Math.PI) * 0.18, z, bulbs.length % 3 === 2]);
    }
    for (let z = c0 - 1.2, k = 0; z > c0 - run + 0.4; z -= 1.0, k++) charms.push([x, yAt(z) + 0.82, z, (k + side) % 2 === 0]);
  });
  const warm = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.6, 0.2).multiplyScalar(2.2), toneMapped: false });
  const violet = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.65, 0.3, 1.0).multiplyScalar(2.2), toneMapped: false });
  const bulbGeo = new THREE.SphereGeometry(0.022, 8, 6);
  const m = new THREE.Matrix4();
  [false, true].forEach((v) => {
    const list = bulbs.filter((b) => b[3] === v);
    const im = new THREE.InstancedMesh(bulbGeo, v ? violet : warm, list.length);
    list.forEach(([x, y, z], i) => { m.makeTranslation(x, y, z); im.setMatrixAt(i, m); });
    world.add(im);
  });
  // the wire between the bulbs
  [-1.2, 1.2].forEach((x) => {
    const pts = bulbs.filter((b) => b[0] === x).map(([bx, by, bz]) => new THREE.Vector3(bx, by + 0.02, bz));
    world.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 2, 0.004, 4), new THREE.MeshStandardMaterial({ color: 0x1a1612 })));
  });
  // charms: a glowing sheet ghost or a little jack-o'-lantern on a short string
  const ghostMat = new THREE.MeshStandardMaterial({ color: 0xfff6e8, emissive: 0xfff1d8, emissiveIntensity: 0.9, roughness: 0.6 });
  const pumpMat = new THREE.MeshStandardMaterial({ color: 0xe8761c, emissive: 0xff8a2a, emissiveIntensity: 1.1, roughness: 0.6 });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x120c10 });
  charms.forEach(([x, y, z, ghost]) => {
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2;
    const string = new THREE.Mesh(new THREE.CylinderGeometry(0.002, 0.002, 0.16, 4), eyeMat); string.position.y = 0.1; g.add(string);
    if (ghost) {
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.06, 14, 10), ghostMat); g.add(head);
      const sheet = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.13, 14, 1, true), ghostMat); sheet.position.y = -0.07; g.add(sheet);
      [-0.022, 0.022].forEach((ex) => { const e = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 6), eyeMat); e.position.set(ex, 0.008, 0.055); g.add(e); });
    } else {
      const p = new THREE.Mesh(new THREE.SphereGeometry(0.06, 14, 10), pumpMat); p.scale.y = 0.82; g.add(p);
      [-0.022, 0.022].forEach((ex) => { const e = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.02, 3), eyeMat); e.position.set(ex, 0.012, 0.053); e.rotation.x = Math.PI / 2; g.add(e); });
    }
    world.add(g);
  });
  // two warm lights keep the garland from being only dots
  [c0 - 2.5, c0 - 6].forEach((z) => { const l = new THREE.PointLight(0xffa860, 1.6, 4.5, 1.8); l.position.set(0, yAt(z) + 1.4, z); world.add(l); });
}

function hang(group, tex, x, y, z, rotY, width = 0.9) {
  if (!tex) return;
  const aspect = tex.image.height / tex.image.width;
  const w = width, h = width * aspect;
  const g = new THREE.Group();
  const art = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55 }));
  art.position.z = 0.03;
  g.add(art);
  const t = 0.09, d = 0.07;
  [[0, h / 2 + t / 2, w + 2 * t, t], [0, -h / 2 - t / 2, w + 2 * t, t], [w / 2 + t / 2, 0, t, h], [-w / 2 - t / 2, 0, t, h]].forEach(([px, py, sw, sh]) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sw, sh, d), MAT.gold);
    m.position.set(px, py, d / 2);
    g.add(m);
  });
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  group.add(g);
  return { g, art, h };
}

// engraved brass plate under a haunted portrait: where the mutant lives and what it changed
function brassPlateTex(s) {
  return canvasTex(768, 256, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, w, h);
    gr.addColorStop(0, '#8a6a32'); gr.addColorStop(0.45, '#d4b06a'); gr.addColorStop(0.55, '#b8924a'); gr.addColorStop(1, '#6e5226');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(40,25,8,0.6)'; g.lineWidth = 4; g.strokeRect(12, 12, w - 24, h - 24);
    for (const [cx, cy] of [[30, 30], [w - 30, 30], [30, h - 30], [w - 30, h - 30]]) { g.fillStyle = '#5a4220'; g.beginPath(); g.arc(cx, cy, 6, 0, 7); g.fill(); }
    g.textAlign = 'center';
    g.fillStyle = 'rgba(30,18,6,0.92)';
    g.font = '600 30px "Cormorant Garamond", serif';
    g.fillText(`${s.file} · line ${s.line}`, w / 2, 70);
    g.font = '26px "JetBrains Mono", monospace';
    const fit = (t) => { let x = t; while (g.measureText(x).width > w - 80 && x.length > 4) x = x.slice(0, -2); return x === t ? t : x + '…'; };
    g.fillText(fit(`was   ${s.original}`), w / 2, 136);
    g.fillText(fit(`now   ${s.mutated || '(removed)'}`), w / 2, 180);
    g.font = 'italic 20px "Cormorant Garamond", serif';
    g.fillText('and every test stayed green', w / 2, 222);
  });
}

// a marble fireplace against the right-hand wall; lit ones get a flickering fire and a mantel clock
function hearth(group, props, fx, wallX, y, z, lit) {
  const fp = place(group, props, 'fireplace', wallX - 0.02, y, z, -Math.PI / 2);
  if (!fp) return;
  // sooty iron back behind the firebox so the wall never shows through the opening
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.8, 0.9), new THREE.MeshStandardMaterial({ color: 0x0b0908, roughness: 0.9 }));
  back.position.set(wallX - 0.12, y + 0.4, z);
  group.add(back);
  place(group, props, 'mantelclock', wallX - 0.2, y + 1.12, z, -Math.PI / 2, 1.1);
  if (!lit) return;
  const fire = new THREE.PointLight(0xff7a2a, 6, 7, 1.7);
  fire.position.set(wallX - 0.75, y + 0.4, z);
  group.add(fire);
  const flames = [];
  for (let i = 0; i < 5; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: FIRE_TEX, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    sp.position.set(wallX - 0.3, y + 0.3, z - 0.24 + i * 0.12);
    sp.scale.set(0.28, 0.42, 1);
    group.add(sp);
    flames.push(sp);
  }
  fx.fires.push({ fire, flames, phase: Math.random() * 6, y });
}

// a Halloween still life on a round table: a stack of old books with a candle cluster on top,
// a skull beside a lit jack-o'-lantern, scattered bones, and cobwebs hanging off the edge
function dressTable(group, props, fx, x, y, z) {
  const top = y + 0.75;
  place(group, props, 'bookstack', x - 0.16, top, z - 0.12, 0.4);
  fx.ticks.push(candleCluster(group, new THREE.Vector3(x - 0.16, top + 0.165, z - 0.12), 3));
  const sp = place(group, props, 'skullpumpkin', x + 0.08, top, z + 0.06, -0.5, 0.55);
  if (sp) sp.traverse((m) => { if (m.isMesh) { m.material = m.material.clone(); m.material.emissive = new THREE.Color(0xff7a20); m.material.emissiveMap = m.material.map; m.material.emissiveIntensity = 0.25; } });
  place(group, props, 'bones', x + 0.12, top, z + 0.28, 2.2, 0.5);
  cornerWeb(group, new THREE.Vector3(x - 0.38, top, z + 0.12), new THREE.Vector3(0.6, 0, 0.8).normalize(), new THREE.Vector3(0, -1, 0), 0.55, 0.05);
  cornerWeb(group, new THREE.Vector3(x + 0.3, top, z - 0.27), new THREE.Vector3(-0.7, 0, 0.7).normalize(), new THREE.Vector3(0, -1, 0), 0.45, 0.05);
}

function furnish(group, r, req, fx, survivors, props, paintings) {
  const [a, b] = r.x, y = r.y, cx = (a + b) / 2, w = b - a;
  const v = req.verdict;
  const ceil = y + r.ceil;
  // rug
  const rug = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.5, 3.8), new THREE.MeshStandardMaterial({ color: v === 'untested' ? 0x2a2622 : 0x4a1e2a, roughness: 1 }));
  rug.rotation.x = -Math.PI / 2; rug.position.set(cx, y + 0.01, ZC); group.add(rug);

  if (v === 'untested') {
    // everything under dust sheets, one painting left bare and crooked
    place(group, props, 'covered', cx - 0.8, y, ZC - 0.4, 0.4);
    place(group, props, 'covered', cx + 1.2, y, ZC + 1.2, -2.2, 0.95);
    place(group, props, 'covered', cx - 1.6, y, ROOM_Z[0] + 0.9, 3.1, 1.15);
    place(group, props, 'cabinet', a + 0.36, y, ZC - 0.5, Math.PI / 2, 0.9);
    hang(group, paintings[(r.index + 1) % 4], b - 0.06, y + 1.8, ZC, -Math.PI / 2, 0.8);
    const n = 160, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) pos.set([a + Math.random() * w, y + Math.random() * 2.6, ROOM_Z[0] + 0.2 + Math.random() * (-ROOM_Z[0] - 0.4)], i * 3);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const dust = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xbfc6e0, size: 0.025, transparent: true, opacity: 0.6 }));
    group.add(dust); fx.dust.push(dust);
    return;
  }

  if (v === 'guarded') {
    place(group, props, 'table', cx, y, ZC);
    place(group, props, 'candle3', cx, y + 0.75, ZC, 0.3);
    place(group, props, 'armchair', cx + 1.15, y, ZC + 1.0, -2.3);
    place(group, props, 'greenchair', cx - 1.0, y, ZC + 0.9, 2.3);
    place(group, props, 'sofa', cx, y, ROOM_Z[0] + 0.55, 0, 1.0);
    place(group, props, 'cabinet', a + 0.36, y, ZC - 0.6, Math.PI / 2, 0.9);
    place(group, props, 'chandelier', cx, ceil - 0.84, ZC, 0, 0.8);
    hearth(group, props, fx, b, y, ZC, true);
    hang(group, paintings[r.index % 4], b - 0.06, y + 2.2, ZC, -Math.PI / 2, 0.8);
    place(group, props, 'bookcase', a + 0.32, y, -2.1, Math.PI / 2);
    // flames on the candelabra's three candles
    [[-0.11, 0.38], [0, 0.42], [0.11, 0.38]].forEach(([dx, dy]) => {
      const f = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 6), MAT.flame);
      f.position.set(cx + dx * Math.cos(0.3), y + 0.75 + dy, ZC - dx * Math.sin(0.3));
      group.add(f); fx.flames.push(f);
    });
    return;
  }

  // haunted: an empty rocking chair that keeps rocking, a guttered candle, a portrait per surviving mutant
  const rock = place(group, props, 'rocking', cx - 0.9, y, ZC + 0.6, 0.6);
  if (rock) fx.rockers.push({ o: rock, phase: Math.random() * 6 });
  place(group, props, 'table', cx + 0.8, y, ZC - 0.4);
  dressTable(group, props, fx, cx + 0.8, y, ZC - 0.4);
  place(group, props, 'sofa', cx, y, ROOM_Z[0] + 0.55, 0, 1.0);
  hearth(group, props, fx, b, y, ZC - 0.1, false);
  place(group, props, 'bookcase', a + 0.32, y, -2.0, Math.PI / 2 + 0.05);
  const spots = [[b - 0.04, ZC + 2.2, -1], [b - 0.04, ZC - 2.3, -1], [a + 0.04, ZC - 1.2, 1], [a + 0.04, ZC - 3.0, 1]];
  survivors.slice(0, 4).forEach((sv, k) => {
    const [x, z, dir] = spots[k];
    const rot = dir === -1 ? -Math.PI / 2 : Math.PI / 2;
    const ghostIdx = 4 + ((r.index + k) % 3);
    const hung = hang(group, paintings[ghostIdx], x, y + 2.05, z, rot, 0.95);
    if (hung) {
      hung.art.material = hung.art.material.clone();
      hung.art.material.emissive = new THREE.Color(0x6dffa8);
      hung.art.material.emissiveMap = paintings[ghostIdx];
      fx.portraits.push({ m: hung.art.material, phase: Math.random() * 6 });
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.3), new THREE.MeshStandardMaterial({ map: brassPlateTex(sv), metalness: 0.7, roughness: 0.35 }));
      plate.position.set(0, -hung.h / 2 - 0.3, 0.04);
      hung.g.add(plate);
    }
  });
}

// ---------- the mutants' ghosts: a Meshy-made Victorian clerk rendered as light, not paint ----------
const SPECTER_UNIFORMS = { uTime: { value: 0 } };

function makeSpecter(scene) {
  const holder = new THREE.Group();
  const box = new THREE.Box3().setFromObject(scene);
  const h = box.max.y - box.min.y;
  scene.scale.setScalar(1.75 / h);
  box.setFromObject(scene);
  scene.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
  scene.traverse((o) => {
    if (!o.isMesh) return;
    o.geometry.computeBoundingBox();
    const bb = o.geometry.boundingBox;
    o.material = new THREE.ShaderMaterial({
      uniforms: { ...SPECTER_UNIFORMS, map: { value: o.material.map }, uTop: { value: bb.max.y }, uBottom: { value: bb.min.y } },
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: `
        uniform float uTime, uTop, uBottom;
        varying vec3 vN; varying vec3 vV; varying vec2 vUv; varying float vH;
        void main() {
          vUv = uv;
          vec3 p = position;
          float hgt = (p.y - uBottom) / (uTop - uBottom);           // 0 feet .. 1 head
          float loose = pow(1.0 - hgt, 2.0);
          float A = uTop - uBottom;
          p.x += A * loose * 0.06 * sin(uTime * 1.7 - hgt * 9.0 + p.z / A * 6.0);
          p.z += A * loose * 0.05 * cos(uTime * 1.3 - hgt * 7.0 + p.x / A * 5.0);
          vH = hgt;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          vV = -mv.xyz;
          vN = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform sampler2D map; uniform float uTime;
        varying vec3 vN; varying vec3 vV; varying vec2 vUv; varying float vH;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
        void main() {
          float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.4);
          float lum = dot(texture2D(map, vUv).rgb, vec3(0.3, 0.59, 0.11));
          float n = noise(vUv * 14.0 + vec2(0.0, uTime * 0.6));
          float dissolve = smoothstep(0.02, 0.55, vH + (n - 0.5) * 0.35);   // feet melt into mist
          float flicker = 0.85 + 0.15 * sin(uTime * 23.0 + vH * 5.0) * sin(uTime * 3.1);
          vec3 body = mix(vec3(0.10, 0.28, 0.20), vec3(0.62, 0.95, 0.78), lum);
          vec3 rim = vec3(0.45, 1.0, 0.70) * fres * 1.6;
          float a = (0.16 + 0.6 * lum + 0.75 * fres) * dissolve * flicker;
          gl_FragColor = vec4((body * 0.85 + rim) * a, a);
        }`,
    });
  });
  holder.add(scene);
  return holder;
}

// a thin trail of cold mist the ghost leaves behind
function makeMist() {
  const N = 90;
  const pos = new Float32Array(N * 3), life = new Float32Array(N);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const points = new THREE.Points(geo, new THREE.PointsMaterial({
    map: MIST_TEX, size: 0.45, color: 0x9fffd0, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  points.frustumCulled = false;
  let k = 0, acc = 0;
  return {
    points,
    update(dt, at) {
      acc += dt;
      while (acc > 0.035) {
        acc -= 0.035;
        pos[k * 3] = at.x + (Math.random() - 0.5) * 0.5;
        pos[k * 3 + 1] = at.y + 0.1 + Math.random() * 0.6;
        pos[k * 3 + 2] = at.z + (Math.random() - 0.5) * 0.5;
        life[k] = 1;
        k = (k + 1) % N;
      }
      for (let i = 0; i < N; i++) {
        if (life[i] <= 0) { pos[i * 3 + 1] = -999; continue; }
        life[i] -= dt * 0.45;
        pos[i * 3 + 1] += dt * 0.12;
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}

const MIST_TEX = canvasTex(64, 64, (g, w, h) => {
  const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
});

// ---------- the ghost we play ----------
// When the Crew meets: forced by Kiro Crew when connected (setMeeting), else one sample stand-up
// of a minute every two minutes and forty seconds.
let meetingForced = null;
const meetingOn = (t) => (meetingForced ?? ((t % 160) > 100));

// Speech bubbles over the bots' heads, drawn in HTML so the words stay crisp.
function createSpeech(camera) {
  const css = document.createElement('style');
  css.textContent = `.crew-speech{position:fixed;left:0;top:0;transform:translate(-50%,-100%);max-width:240px;padding:8px 12px;border-radius:14px;
    background:#fffaf3;color:#3a2c22;font:500 13px/1.35 Inter,system-ui,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.18);pointer-events:none;
    border:2px solid var(--c);opacity:0;transition:opacity .25s;z-index:6}
    .crew-speech b{display:block;font-size:11px;letter-spacing:.04em;text-transform:uppercase;color:var(--c);margin-bottom:2px}
    .crew-speech:after{content:'';position:absolute;left:50%;bottom:-8px;margin-left:-7px;border:7px solid transparent;border-top-color:var(--c);border-bottom:0}`;
  document.head.appendChild(css);
  const divs = new Map(); const shown = new Set(); let lastEnd = 0;
  const v = new THREE.Vector3();
  setInterval(() => { if (performance.now() - lastEnd > 300) divs.forEach((d) => { d.style.opacity = '0'; }); }, 250);
  return {
    begin() { shown.clear(); },
    say(key, name, color, world, text) {
      let d = divs.get(key);
      if (!d) { d = document.createElement('div'); d.className = 'crew-speech'; document.body.appendChild(d); divs.set(key, d); }
      v.copy(world).project(camera);
      if (v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1) return;
      d.style.setProperty('--c', `#${new THREE.Color(color).getHexString()}`);
      if (d.dataset.text !== text) { d.innerHTML = `<b>${name}</b>${text}`; d.dataset.text = text; }
      d.style.left = `${(v.x + 1) / 2 * innerWidth}px`; d.style.top = `${(1 - v.y) / 2 * innerHeight}px`;
      d.style.opacity = '1'; shown.add(key);
    },
    end() { lastEnd = performance.now(); divs.forEach((d, k) => { if (!shown.has(k)) d.style.opacity = '0'; }); },
  };
}

// what each Crew bot is doing: 'sleep' | 'work' | 'idle'; empty means use the sample rhythm
const botStates = {};
const deskFrontX = {};   // x where a bot stands to work, in front of its own desk once that desk has loaded
const Z_AXIS = new THREE.Vector3(0, 0, 1), X_AXIS = new THREE.Vector3(1, 0, 0), Y_AXIS = new THREE.Vector3(0, 1, 0);

// where each bot's painted eyes sit, in the bot's own space (found by rendering each model
// head-on and locating its two dark eye ovals): [left x, right x, y, front z]
const BOT_EYES = {
  gardener: [-0.109, 0.016, 0.927, 0.068], watchman: [-0.084, 0.055, 0.846, 0.118],
  butler: [-0.1, 0.031, 0.79, 0.12], scribe: [-0.06, 0.085, 0.857, 0.095],
  warden: [-0.073, 0.048, 0.88, 0.129], bughunter: [0.017, 0.151, 0.798, 0.154],
};
// Closed eyes: over each painted eye a decal that hugs the face, a lid in the skin's own colour with
// a lashed, downward-curving line drawn on it. The eye is found by casting a ray at it (BOT_EYES, bot
// space); the skin colour is read from the texture just below it. Built on a copy of the model at
// the origin, so the decals live in the bot's own space.
function closedEyes(model, key) {
  const e = BOT_EYES[key]; if (!e) return null;
  const root = model.clone(true); root.position.set(0, 0, 0); root.rotation.set(0, 0, 0); root.updateMatrixWorld(true);
  let mesh = null; root.traverse((o) => { if (o.isMesh && !mesh) mesh = o; });
  if (!mesh || !mesh.material.map || !mesh.material.map.image) return null;
  const ray = new THREE.Raycaster();
  const cast = (x, y, z) => {
    ray.set(new THREE.Vector3(x, y, z + 0.4), new THREE.Vector3(0, 0, -1));
    const side = mesh.material.side; mesh.material.side = THREE.DoubleSide;
    const h = ray.intersectObject(mesh, false)[0]; mesh.material.side = side; return h;
  };
  // skin colour: the brightest of several samples around the eyes (shadowed texels read as a ring)
  let skin = '#f1ede6', best = -1;
  const im = mesh.material.map.image, px1 = document.createElement('canvas'); px1.width = px1.height = 1; const pg = px1.getContext('2d');
  const mid = (e[0] + e[1]) / 2;
  for (const [sx, sy] of [[mid, e[2] - 0.075], [mid, e[2] + 0.07], [e[0] - 0.06, e[2]], [e[1] + 0.06, e[2]], [mid, e[2]]]) {
    const h = cast(sx, sy, e[3]); if (!h || !h.uv) continue;
    pg.drawImage(im, h.uv.x * im.width, h.uv.y * im.height, 1, 1, 0, 0, 1, 1);
    const d = pg.getImageData(0, 0, 1, 1).data, l = d[0] + d[1] + d[2];
    if (l > best) { best = l; skin = `rgb(${d[0]},${d[1]},${d[2]})`; }
  }
  const W = 128, H = 160, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const grad = g.createRadialGradient(W / 2, H / 2, 10, W / 2, H / 2, W * 0.5);
  const clear = skin.replace('rgb(', 'rgba(').replace(')', ',0)');   // fade to the same colour, not to black
  grad.addColorStop(0, skin); grad.addColorStop(0.62, skin); grad.addColorStop(1, clear);
  g.fillStyle = grad; g.save(); g.translate(W / 2, H / 2); g.scale(1, H / W); g.translate(-W / 2, -H / 2);
  g.beginPath(); g.arc(W / 2, H / 2, W * 0.5, 0, Math.PI * 2); g.fill(); g.restore();
  // the shut lid: a soft curve dipping in the middle, three lashes beneath it
  g.strokeStyle = '#2b2430'; g.lineCap = 'round'; g.lineWidth = 9;
  const arc = (t, r) => [W / 2 - Math.cos(t) * W * 0.3 * r, H * 0.5 + Math.sin(t) * H * 0.13 * r];
  g.beginPath(); for (let i = 0; i <= 24; i++) { const [x, y] = arc(i / 24 * Math.PI, 1); i ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke();
  g.lineWidth = 5;
  for (const t of [0.28, 0.5, 0.72]) { const [x0, y0] = arc(t * Math.PI, 1), [x1, y1] = arc(t * Math.PI, 1.75); g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const lidMat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, roughness: 0.9 });
  const group = new THREE.Group(); const aim = new THREE.Object3D();
  for (const ex of [e[0], e[1]]) {
    const h = cast(ex, e[2], e[3]); if (!h) continue;
    // the face just around the eye: if the eye itself is a hole the ray falls through to the back
    const rim = [[0, 0.07], [0, -0.07], [-0.055, 0], [0.055, 0]].map(([dx, dy]) => cast(ex + dx, e[2] + dy, e[3])).filter(Boolean);
    const front = rim.length ? Math.max(...rim.map((r) => r.point.z)) : h.point.z;
    if (h.point.z < front - 0.05) {
      // a hole: cover it with a lid set just in front of the face around it
      const lid = new THREE.Mesh(new THREE.PlaneGeometry(0.085, 0.11), lidMat);
      lid.position.set(ex, e[2], front + 0.035); group.add(lid);
      continue;
    }
    const n = h.face.normal.clone().transformDirection(mesh.matrixWorld);
    if (n.z < 0) n.negate();
    aim.position.copy(h.point); aim.lookAt(h.point.clone().add(n));
    const geo = new DecalGeometry(mesh, h.point, aim.rotation.clone(), new THREE.Vector3(0.08, 0.108, 0.12));
    group.add(new THREE.Mesh(geo, lidMat));
  }
  group.visible = false;
  return group.children.length ? group : null;
}

// a sleep mask (Blender model: padded cups, piping, stitched closed eyes, elastic strap) in the bot's colour
function sleepMask(key, color) {
  const e = BOT_EYES[key]; if (!e) return null;
  const [xl, xr, y, z] = e;
  // the scribe's mask goes over its spectacles
  const g = new THREE.Group(); g.position.set((xl + xr) / 2, y + 0.006, z + (key === 'scribe' ? 0.06 : 0.022));
  g.scale.setScalar((xr - xl) * 2.45); g.visible = false;
  propModel('sleepmask.glb').then((src) => {
    const m = src.clone(true);
    m.traverse((o) => {
      if (!o.isMesh) return;
      const n = (o.material && o.material.name) || '';
      o.material = n === 'mask' ? new THREE.MeshStandardMaterial({ color: pastel(color, 0.2), roughness: 0.35, metalness: 0.05 })
        : n === 'strap' ? mat(new THREE.Color(color).multiplyScalar(0.6), 0.8)
        : mat(0xfbf6ee, 0.6);
    });
    g.add(m);
  }).catch(() => {});
  return g;
}

// Blender-modelled soft furnishings (assets/props): loaded once, cloned per use
let LOADER = null;
const modelCache = {};
const propModel = (file) => modelCache[file] || (modelCache[file] = LOADER.loadAsync(`./assets/props/${file}`).then((g) => g.scene));
// a plump pillow with a sewn seam, ~0.46 x 0.15 x 0.3 m, its underside resting at y
// tilt > 0 stands it up, leaning back against the headboard (toward -z). A dentable pillow gets its
// own copy of the geometry and a dent(k) that sinks its top where a head rests (k: 0 plump, 1 slept on).
function plumpPillow(g, x, y, z, color, rotY = 0, tilt = 0, dentable = false, scale = [0.48, 0.74, 0.5]) {
  const holder = new THREE.Group(); holder.scale.set(...scale); g.add(holder);
  holder.userData.place = (px, pz, prY, pTilt) => {
    holder.position.set(px, y + 0.1 + Math.sin(pTilt) * 0.12, pz); holder.rotation.set(-pTilt, prY, 0, 'YXZ');
  };
  holder.userData.place(x, z, rotY, tilt);
  holder.userData.dent = () => {};
  if (!LOADER) return holder;
  propModel('pillow.glb').then((src) => {
    const m = src.clone(true);
    m.traverse((o) => {
      if (!o.isMesh) return;
      const seam = /seam/i.test(o.name + (o.material && o.material.name));
      o.material = seam ? mat(0xf3ece2, 0.8) : soft(color, 0.15);
      if (dentable && !seam) {
        o.geometry = o.geometry.clone();
        const pos = o.geometry.attributes.position, base = pos.array.slice();
        let last = -1;
        holder.userData.dent = (k) => {
          if (Math.abs(k - last) < 0.01) return;
          last = k;
          for (let i = 0; i < pos.count; i++) {
            const bx = base[i * 3], by = base[i * 3 + 1], bz = base[i * 3 + 2];
            const f = by > 0 ? Math.exp(-(bx * bx / 0.035 + bz * bz / 0.05)) : 0;
            pos.array[i * 3 + 1] = by - k * 0.17 * f;
          }
          pos.needsUpdate = true; o.geometry.computeVertexNormals();
        };
      }
    });
    holder.add(m);
  }).catch(() => {});
  return holder;
}

// the sleep bubble: a soap-film bubble at the tip of the nose that swells on each breath out and
// shrinks on the breath in, popping now and then and starting again
function sleepBubbles(bot, key) {
  const e = BOT_EYES[key] || [-0.06, 0.06, 0.85, 0.12];
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xdff4ff, transparent: true, opacity: 0.38, roughness: 0.05, metalness: 0,
    iridescence: 1, iridescenceIOR: 1.3, iridescenceThicknessRange: [120, 480], depthWrite: false,
  });
  const bubble = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), mat);
  const shine = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false }));
  shine.position.set(-0.35, 0.4, 0.75); bubble.add(shine);
  const nose = new THREE.Vector3((e[0] + e[1]) / 2 + 0.03, e[2] - 0.1, e[3] + 0.03);
  bubble.position.copy(nose); bubble.visible = false; bot.add(bubble);
  return {
    update(t, on) {
      bubble.visible = on;
      if (!on) return;
      const cycle = (t * 0.32) % 1;                       // one slow breath cycle
      const swell = Math.sin(cycle * Math.PI) ** 1.5;
      const pop = (t * 0.32) % 5 > 4.97;                  // every few breaths it pops
      const r = pop ? 0.001 : 0.012 + 0.05 * swell;
      bubble.scale.setScalar(r);
      bubble.position.set(nose.x + r * 0.6, nose.y - r * 0.2, nose.z + r * 0.9);
    },
  };
}

// ---------- the Crew room: a big table, the bots' poufs and mugs, food, the WRAITH board, wall
// sconces, flower pendants, LED lines along the walls and a café corner. Built at floor level; placed at STORY.
function meetingRoom(world, requirements, fx) {
  const M = new THREE.Group(); M.position.y = STORY; world.add(M);
  const TOP = PREMIUM_TOP;   // SAPi's premium team table top
  const wood = mat(0xc9a27a, 0.55), darkWood = mat(0x8a6446, 0.6), cream = mat(0xfbf6ee, 0.6), brass = new THREE.MeshStandardMaterial({ color: 0xd6b26a, metalness: 0.7, roughness: 0.35 });
  const add = (geo, m, x, y, z, parent = M) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); parent.add(o); return o; };

  // SAPi's premium team table, as it is in the virtual office
  const table = premiumTable(M, () => propModel('sapi-leather-chair.glb'));
  table.group.position.set(HX, 0, HZ);
  fx.premiumLid = table;
  // food on the oval things-areas at the two ends of the top
  const plate = (x, z) => add(new THREE.CylinderGeometry(0.17, 0.14, 0.015, 32), cream, x, TOP + 0.01, z);
  const E = HX + 2.85, W = HX - 2.85;
  add(new THREE.CylinderGeometry(0.24, 0.24, 0.02, 32), cream, E, TOP + 0.012, HZ);
  add(new THREE.CylinderGeometry(0.19, 0.19, 0.12, 32), mat(0xfbeee2, 0.7), E, TOP + 0.082, HZ);
  add(new THREE.CylinderGeometry(0.13, 0.13, 0.1, 32), soft(KIRO_VIOLET, 0.55), E, TOP + 0.192, HZ);
  add(new THREE.TorusGeometry(0.19, 0.012, 6, 40), mat(0xf7a8c4, 0.5), E, TOP + 0.142, HZ).rotation.x = Math.PI / 2;
  add(new THREE.CapsuleGeometry(0.035, 0.04, 4, 10), mat(0xffffff, 0.6), E, TOP + 0.287, HZ);
  plate(E - 0.35, HZ + 0.55);
  [[-0.07, 0.03], [0.07, 0.03], [0, -0.07]].forEach(([dx, dz], i) => {
    add(new THREE.TorusGeometry(0.045, 0.024, 10, 20), mat(0xd9a066, 0.7), E - 0.35 + dx, TOP + 0.04, HZ + 0.55 + dz).rotation.x = Math.PI / 2;
    const icing = add(new THREE.TorusGeometry(0.045, 0.018, 8, 20), mat([0xf7a8c4, 0xc9a8f0, 0xfbf6ee][i], 0.5), E - 0.35 + dx, TOP + 0.054, HZ + 0.55 + dz); icing.rotation.x = Math.PI / 2; icing.scale.z = 0.6;
  });
  const bowl = add(new THREE.SphereGeometry(0.15, 24, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), mat(0xfbf6ee, 0.4), E - 0.35, TOP + 0.15, HZ - 0.55);
  bowl.material.side = THREE.DoubleSide;
  [[0, 0, 0xe2445c], [0.07, 0.03, 0xffa040], [-0.06, 0.04, 0x8fbf5a], [0.02, -0.07, 0xffd27a], [-0.03, -0.03, 0xe2445c]].forEach(([dx, dz, col], i) =>
    add(new THREE.SphereGeometry(0.042, 14, 10), mat(col, 0.5), E - 0.35 + dx, TOP + 0.08 + (i > 2 ? 0.04 : 0), HZ - 0.55 + dz));
  plate(W, HZ);
  CREW.slice(0, 4).forEach((b, i) => {
    const dx = i % 2 ? 0.065 : -0.065, dz = i < 2 ? -0.065 : 0.065;
    add(new THREE.CylinderGeometry(0.038, 0.03, 0.05, 14), soft(b.color, 0.4), W + dx, TOP + 0.043, HZ + dz);
    add(new THREE.SphereGeometry(0.043, 14, 10), mat(0xfff3f6, 0.6), W + dx, TOP + 0.078, HZ + dz).scale.y = 0.8;
    add(new THREE.SphereGeometry(0.011, 8, 6), mat(0xe2445c, 0.5), W + dx, TOP + 0.116, HZ + dz);
  });
  plate(W + 0.35, HZ + 0.55);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; add(new THREE.CylinderGeometry(0.04, 0.04, 0.012, 16), mat(0xc98a4b, 0.8), W + 0.35 + Math.cos(a) * 0.075, TOP + 0.026 + (i % 2) * 0.012, HZ + 0.55 + Math.sin(a) * 0.075); }
  const pot = add(new THREE.SphereGeometry(0.09, 20, 14), soft(KIRO_VIOLET, 0.6), W + 0.35, TOP + 0.08, HZ - 0.55); pot.scale.y = 0.85;
  add(new THREE.CylinderGeometry(0.012, 0.02, 0.12, 8), soft(KIRO_VIOLET, 0.6), W + 0.45, TOP + 0.09, HZ - 0.55).rotation.z = -0.9;

  // a mug, a notebook and a name card at each bot's place, in its own colour
  for (const b of CREW) {
    const st = MEET_SEATS[b.key]; if (!st) continue;
    const c = b.key === 'warden' ? KIRO_VIOLET : b.color, side = st.z < HZ ? 1 : -1;   // +1 sits on the north side
    const mz = HZ - side * 0.62, mx = st.x + 0.22;
    add(new THREE.CylinderGeometry(0.045, 0.04, 0.1, 20), soft(c, 0.1), mx, TOP + 0.05, mz);
    add(new THREE.CylinderGeometry(0.04, 0.04, 0.005, 20), mat(0x5a3a26, 0.3), mx, TOP + 0.097, mz);
    add(new THREE.TorusGeometry(0.025, 0.007, 6, 16), soft(c, 0.1), mx + 0.05, TOP + 0.05, mz);
    const book = add(rbox(0.22, 0.02, 0.16, 0.008), soft(c, 0.5), st.x - 0.14, TOP + 0.01, HZ - side * 0.62); book.rotation.y = 0.12 * side;
    const card = add(new THREE.PlaneGeometry(0.2, 0.07), new THREE.MeshStandardMaterial({ map: canvasTex(256, 90, (g, w, h) => {
      g.fillStyle = '#fbf6ee'; g.fillRect(0, 0, w, h); g.fillStyle = `#${new THREE.Color(c).getHexString()}`; g.fillRect(0, h - 10, w, 10);
      g.fillStyle = '#3a2c22'; g.font = '600 38px Inter, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(b.name, w / 2, h / 2 - 4);
    }), roughness: 0.8 }), st.x, TOP + 0.04, HZ - side * 0.84);
    card.rotation.y = side > 0 ? 0 : Math.PI;
  }

  // the WRAITH board, centred on the back wall of the hall
  const VC = { guarded: '#e8902e', haunted: '#3fbf77', untested: '#8a8fa3' };
  const tally = (v) => requirements.filter((r) => r.verdict === v).length;
  const board = add(new THREE.PlaneGeometry(3.6, 2.0), new THREE.MeshStandardMaterial({ map: canvasTex(1440, 800, (g, w, h) => {
    g.fillStyle = '#fbf6ee'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#3a2c22'; g.font = '700 60px "Cormorant Garamond", Georgia, serif'; g.fillText('WRAITH  ·  Crew stand-up', 64, 100);
    g.font = '500 28px Inter, sans-serif'; g.fillStyle = 'rgba(58,44,34,0.6)'; g.fillText('one verdict per requirement, proven by mutation testing', 66, 146);
    [['guarded', 64], ['haunted', 344], ['untested', 624]].forEach(([v, x]) => {
      g.fillStyle = VC[v]; g.beginPath(); g.arc(x + 14, 204, 12, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#3a2c22'; g.font = '700 44px Inter, sans-serif'; g.fillText(`${tally(v)} ${v}`, x + 40, 220);
    });
    requirements.slice(0, 16).forEach((r, i) => {
      const col = i < 8 ? 0 : 1, row = i % 8, x = 64 + col * 680, y = 312 + row * 58;
      g.fillStyle = VC[r.verdict] || '#888'; g.beginPath(); g.arc(x + 10, y - 10, 10, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#3a2c22'; g.font = '600 28px "JetBrains Mono", monospace'; g.fillText(`R${r.id}`, x + 34, y);
      g.font = '26px Inter, sans-serif'; g.fillStyle = 'rgba(58,44,34,0.8)';
      let t = r.title || ''; while (t.length > 3 && g.measureText(`${t}…`).width > 500) t = t.slice(0, -1);
      g.fillText(t.length < (r.title || '').length ? `${t}…` : t, x + 120, y);
    });
  }), roughness: 0.6, emissive: new THREE.Color(0xffffff), emissiveIntensity: 0.12 }), HX, 2.0, HALL.z[0] + 0.088);
  board.material.emissiveMap = board.material.map;
  add(new THREE.BoxGeometry(3.72, 2.12, 0.03), brass, HX, 2.0, HALL.z[0] + 0.058);

  // premium finish: a herringbone oak floor, fluted oak slats across the whole back wall, a soft
  // greige damask above the panelling elsewhere, and framed pictures with brass picture lights
  // wide oak planks with staggered joints (a seamless tile: every row wraps round the edge)
  const herring = canvasTex(1024, 1024, (g, w, h) => {
    const tones = ['#d6b58c', '#d3b288', '#d9b990', '#d4b38a'];   // one calm oak, barely varied
    g.fillStyle = '#d5b48b'; g.fillRect(0, 0, w, h);
    const rowH = 80;
    for (let y = 0; y < h; y += rowH) {
      let x = -Math.floor(Math.random() * 300);
      while (x < w) {
        const len = 420 + Math.floor(Math.random() * 300);
        g.fillStyle = tones[Math.floor(Math.random() * tones.length)];
        g.fillRect(x, y, len, rowH);
        if (x + len > w) { g.fillRect(x - w, y, len, rowH); }   // wrap so the tile repeats seamlessly
        // a little grain along the plank
        g.fillStyle = 'rgba(110,75,45,0.1)'; g.fillRect(x + len - 1, y, 1, rowH);
        x += len;
      }
      g.fillStyle = 'rgba(110,75,45,0.08)'; g.fillRect(0, y, w, 1);
    }
  }, true);
  herring.repeat.set(3.2, 1.9);
  const floorMat = new THREE.MeshStandardMaterial({ map: herring, roughness: 0.45 });
  for (const [x0, x1, z0, z1] of [[HALL.x[0], HALL.x[1], HALL.z[0], HALL.z[1]], [MEET.x[0], MEET.x[1], HALL.z[1], CREW_Z[1]]]) {
    const f = add(new THREE.PlaneGeometry(x1 - x0, z1 - z0), floorMat, (x0 + x1) / 2, 0.003, (z0 + z1) / 2); f.rotation.x = -Math.PI / 2;
    if (z1 - z0 < 3) { f.material = floorMat.clone(); f.material.map = herring.clone(); f.material.map.repeat.set(1.3, 0.6); f.material.map.needsUpdate = true; }
  }
  // fluted oak: one instanced slat repeated across the back wall above the skirting
  const slatGeo = new THREE.BoxGeometry(0.06, 3.6, 0.035), slats = Math.floor((HALL.x[1] - HALL.x[0] - 0.1) / 0.085);
  const flutes = new THREE.InstancedMesh(slatGeo, mat(0xb88a5c, 0.5), slats);
  const dm = new THREE.Object3D();
  for (let i = 0; i < slats; i++) { dm.position.set(HALL.x[0] + 0.08 + i * 0.085, 1.98, HALL.z[0] + 0.02); dm.updateMatrix(); flutes.setMatrixAt(i, dm.matrix); }
  M.add(flutes);
  const damask = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#e7ddd0'; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,0.35)';
    for (const [cx0, cy0] of [[64, 64], [192, 192]]) {
      g.beginPath();
      for (let k = 0; k <= 48; k++) { const a = (k / 48) * Math.PI * 2, r = 34 + 12 * Math.cos(a * 4); g.lineTo(cx0 + Math.cos(a) * r * 0.7, cy0 + Math.sin(a) * r); }
      g.fill();
      g.fillStyle = 'rgba(201,164,92,0.18)'; g.beginPath(); g.arc(cx0, cy0, 8, 0, Math.PI * 2); g.fill(); g.fillStyle = 'rgba(255,255,255,0.35)';
    }
  }, true);
  const skin = (x0, z0, x1, z1, nx, nz) => {
    const len = Math.hypot(x1 - x0, z1 - z0), t = damask.clone(); t.needsUpdate = true; t.repeat.set(len / 0.9, 3.1);
    const p = add(new THREE.PlaneGeometry(len, 2.7), new THREE.MeshStandardMaterial({ map: t, roughness: 0.9 }), (x0 + x1) / 2 + nx * 0.012, 1.07 + 1.35, (z0 + z1) / 2 + nz * 0.012);
    p.rotation.y = Math.atan2(nx, nz);
  };
  skin(HALL.x[1], HALL.z[0], HALL.x[1], HALL.z[1], -1, 0);
  skin(MEET.x[1], HALL.z[1], HALL.x[1], HALL.z[1], 0, -1);
  skin(MEET.x[1], HALL.z[1], MEET.x[1], CREW_Z[1], -1, 0);
  skin(HALL.x[0], HALL.z[0], HALL.x[0], CREW_Z[1], 1, 0);
  skin(MEET.x[0], CREW_Z[1], MEET.cx - 0.66, CREW_Z[1], 0, -1);
  skin(MEET.cx + 0.66, CREW_Z[1], MEET.x[1], CREW_Z[1], 0, -1);
  // two framed pictures on the front wall of the hall, each under a brass picture light
  Promise.all(['crew-photo.jpg', 'p3-mansion.jpg'].map((f) => texLoader.loadAsync(`./assets/paintings/${f}`).catch(() => null))).then(([photo, house]) => {
    [[HX + 1.0, photo], [HX + 3.9, house]].forEach(([x, tex]) => {
      if (tex) tex.colorSpace = THREE.SRGBColorSpace;
      const art = add(new THREE.PlaneGeometry(1.1, 0.78), new THREE.MeshStandardMaterial({ map: tex || throwTex(KIRO_VIOLET), roughness: 0.6 }), x, 2.05, HALL.z[1] - 0.048);   // 1.3 cm proud of the frame's face: coplanar, they flickered
      art.rotation.y = Math.PI;
      add(new THREE.BoxGeometry(1.2, 0.88, 0.03), brass, x, 2.05, HALL.z[1] - 0.02);
      add(new THREE.CylinderGeometry(0.018, 0.018, 0.5, 12), brass, x, 2.58, HALL.z[1] - 0.1).rotation.z = Math.PI / 2;
      add(new THREE.BoxGeometry(0.46, 0.012, 0.03), new THREE.MeshStandardMaterial({ color: 0xfff1d6, emissive: 0xffe0b0, emissiveIntensity: 2 }), x, 2.56, HALL.z[1] - 0.1);
    });
  });

  // wall sconces: brass plate and arm, a frosted glass shade, a warm glow; on the back and front walls
  const glass = new THREE.MeshStandardMaterial({ color: 0xfff6e8, emissive: 0xffd9a0, emissiveIntensity: 1.1, roughness: 0.3, transparent: true, opacity: 0.92, side: THREE.DoubleSide });
  const sconce = (x, z, nx, nz, lit = false) => {
    const S = new THREE.Group(); S.position.set(x, 0, z); S.rotation.y = Math.atan2(nx, nz); M.add(S);
    add(new THREE.CylinderGeometry(0.055, 0.055, 0.02, 20), brass, 0, 2.05, 0.01, S).rotation.x = Math.PI / 2;
    add(new THREE.CylinderGeometry(0.01, 0.01, 0.18, 8), brass, 0, 2.1, 0.09, S).rotation.x = Math.PI / 2 - 0.5;
    add(new THREE.CylinderGeometry(0.055, 0.085, 0.16, 24, 1, true), glass, 0, 2.18, 0.17, S);
    add(new THREE.SphereGeometry(0.03, 10, 8), glass, 0, 2.15, 0.17, S);
    if (lit) { const l = new THREE.PointLight(0xffd29a, 1.4, 4.5, 2); l.position.set(x + nx * 0.2, STORY + 2.1, z + nz * 0.2); world.add(l); }
  };
  [HX - 3.6, HX + 3.6].forEach((x) => sconce(x, HALL.z[0] + 0.04, 0, 1, true));
  [HX - 0.4, HX + 3.6].forEach((x) => sconce(x, HALL.z[1], 0, -1));
  sconce(HALL.x[0], HZ, 1, 0);

  // the ring chandelier from SAPi (Blender: an oak ring wound with greenery and trailing shoots, an
  // opal LED band), stretched into an oval along the table; its cables reach the ceiling
  const ring = new THREE.Group(); ring.position.set(HX, 3.8 - 1.62, HZ); ring.scale.set(1.9, 1, 0.85); M.add(ring);
  propModel('ring-chandelier.glb').then((src) => {
    const m = src.clone(true);
    m.traverse((o) => {
      if (!o.isMesh) return;
      o.material = o.material.clone();
      if (/Led/.test(o.material.name)) { o.scale.y *= 2; o.material.toneMapped = false; o.material.color.set('#fff6e5'); o.material.emissive.set('#fff1d6'); o.material.emissiveIntensity = 2.5; }
    });
    ring.add(m);
  }).catch(() => {});
  for (const dx of [-1.6, 1.6]) { const l = new THREE.PointLight(0xffe0b8, 2.7, 14, 1.2); l.position.set(HX + dx, STORY + 2.0, HZ); world.add(l); }

  { const l = new THREE.PointLight(0xffe0b8, 2.4, 12, 1.2); l.position.set(HALL.x[1] - 1.6, STORY + 3.2, HZ); world.add(l); }
  { const l = new THREE.PointLight(0xffe0b8, 1.8, 10, 1.2); l.position.set(MEET.cx, STORY + 3.2, -12.8); world.add(l); }

  // straight LED lines where the walls meet the ceiling and the floor, round the hall and the entrance
  const led = new THREE.MeshStandardMaterial({ color: 0xfff3e0, emissive: 0xffdcb0, emissiveIntensity: 3, toneMapped: false });
  const wash = new THREE.MeshBasicMaterial({ map: canvasTex(8, 128, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(255,214,160,0.75)'); gr.addColorStop(0.35, 'rgba(255,214,160,0.25)'); gr.addColorStop(1, 'rgba(255,214,160,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  }), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const Tk = 0.03, IN = 0.03;
  const run = (xa, za, xb, zb, y, n = null) => {
    const len = Math.hypot(xb - xa, zb - za);
    add(xa === xb ? new THREE.BoxGeometry(Tk, Tk, len) : new THREE.BoxGeometry(len, Tk, Tk), led, (xa + xb) / 2, y, (za + zb) / 2);
    if (y > 1) {   // the cove light washes down the wall from the ceiling
      const nx = n ? n[0] : xa === xb ? (xa < HX ? 1 : -1) : 0, nz = n ? n[1] : xa === xb ? 0 : (za < HZ ? 1 : -1);
      const p = add(new THREE.PlaneGeometry(len, 0.9), wash, (xa + xb) / 2 + nx * 0.02, y - 0.45, (za + zb) / 2 + nz * 0.02);
      p.rotation.y = Math.atan2(nx, nz);
    }
  };
  const [ex0, ex1] = MEET.x, ez1 = CREW_Z[1], [hx0, hx1] = HALL.x, [hz0, hz1] = HALL.z;
  for (const y of [3.8 - 0.06, 0.13]) {
    run(hx0, hz0 + IN, hx1, hz0 + IN, y);                       // hall, back wall
    run(hx1 - IN, hz0, hx1 - IN, hz1, y);                       // hall, east wall
    run(ex1, hz1 - IN, hx1, hz1 - IN, y);                       // hall, front wall east of the entrance
    run(ex1 - IN, hz1, ex1 - IN, ez1, y, [-1, 0]);              // entrance, east wall (faces west)
    run(hx0 + IN, hz0, hx0 + IN, ez1, y);                       // west wall, hall and entrance
    if (y > 1) run(ex0, ez1 - IN, ex1, ez1 - IN, y);            // entrance front wall, ceiling line
    else { run(ex0, ez1 - IN, MEET.cx - 0.65, ez1 - IN, y); run(MEET.cx + 0.65, ez1 - IN, ex1, ez1 - IN, y); }
  }

  // the café corner along the east wall: green lacquer cabinets with brass pulls, a veined marble top
  // and splashback, walnut open shelves on brass brackets, a twin-group espresso machine, a grinder,
  // jars of beans, the bots' cups, syrups on a brass tray, a cake under a cloche, two opal globe pendants
  const C = new THREE.Group(); C.position.set(HALL.x[1] - 0.33, 0, HZ); C.rotation.y = -Math.PI / 2; M.add(C);
  const BW = 2.6;
  const marble = canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = '#f4f1ec'; g.fillRect(0, 0, w, h);
    for (let k = 0; k < 9; k++) {
      g.strokeStyle = `rgba(120,120,130,${0.12 + Math.random() * 0.18})`; g.lineWidth = 0.6 + Math.random() * 1.8; g.beginPath();
      let x = Math.random() * w, y = 0; g.moveTo(x, y);
      while (y < h) { x += (Math.random() - 0.45) * 40; y += 12 + Math.random() * 20; g.lineTo(x, y); }
      g.stroke();
    }
  });
  const marbleMat = new THREE.MeshStandardMaterial({ map: marble, roughness: 0.12, metalness: 0.0 });
  const lacquer = new THREE.MeshStandardMaterial({ color: 0x2f4a3e, roughness: 0.22, metalness: 0.05 });
  add(rbox(BW, 0.84, 0.6, 0.02), lacquer, 0, 0.44, 0, C);
  add(rbox(BW - 0.04, 0.08, 0.56, 0.01), mat(0x22362d, 0.4), 0, 0.04, 0.0, C);
  for (let i = 0; i < 4; i++) {
    const dx = -BW / 2 + BW / 8 + i * (BW / 4);
    add(rbox(BW / 4 - 0.06, 0.62, 0.012, 0.01), mat(0x35554a, 0.25), dx, 0.47, 0.303, C);
    add(new THREE.CylinderGeometry(0.008, 0.008, 0.18, 10), brass, dx + (i % 2 ? -0.22 : 0.22), 0.55, 0.325, C);
  }
  add(rbox(BW + 0.06, 0.045, 0.66, 0.01), marbleMat, 0, 0.885, 0.01, C);
  const splash = add(new THREE.PlaneGeometry(BW, 0.62), marbleMat, 0, 1.22, -0.295, C); void splash;
  // walnut shelves on brass brackets
  for (const y of [1.72, 2.12]) {
    add(rbox(BW, 0.04, 0.26, 0.01), mat(0x6b4a33, 0.4), 0, y, -0.18, C);
    for (const dx of [-BW / 2 + 0.2, 0, BW / 2 - 0.2]) add(new THREE.BoxGeometry(0.02, 0.12, 0.2), brass, dx, y - 0.08, -0.2, C);
  }
  CREW.forEach((b, i) => {
    const x = -BW / 2 + 0.25 + i * 0.16;
    add(new THREE.CylinderGeometry(0.045, 0.038, 0.09, 18), soft(b.key === 'warden' ? KIRO_VIOLET : b.color, 0.15), x, 1.785, -0.18, C);
  });
  for (let i = 0; i < 4; i++) {
    const x = 0.35 + i * 0.22;
    add(new THREE.CylinderGeometry(0.06, 0.06, 0.2, 18), new THREE.MeshPhysicalMaterial({ color: 0xffffff, transmission: 0, transparent: true, opacity: 0.35, roughness: 0.05 }), x, 2.24, -0.18, C);
    add(new THREE.CylinderGeometry(0.055, 0.055, 0.12 + (i % 2) * 0.04, 16), mat([0x4a2c1a, 0x6b3e22, 0x3a2416, 0x8a5a3a][i], 0.7), x, 2.2, -0.18, C);
    add(new THREE.CylinderGeometry(0.062, 0.062, 0.025, 18), brass, x, 2.35, -0.18, C);
  }
  // the espresso machine: polished body, two group heads with walnut-handled portafilters, a gauge, a steam wand
  const chrome = new THREE.MeshStandardMaterial({ color: 0xd9dde2, metalness: 0.95, roughness: 0.15 });
  add(rbox(0.62, 0.42, 0.42, 0.04), chrome, -0.55, 1.12, -0.06, C);
  add(rbox(0.6, 0.02, 0.4, 0.01), mat(0x2b2b2b, 0.4), -0.55, 1.34, -0.06, C);
  for (const dx of [-0.15, 0.15]) {
    add(new THREE.CylinderGeometry(0.045, 0.05, 0.06, 18), chrome, -0.55 + dx, 0.99, 0.12, C);
    const pf = add(new THREE.CylinderGeometry(0.012, 0.014, 0.16, 10), mat(0x5c3d2a, 0.35), -0.55 + dx, 0.97, 0.22, C); pf.rotation.x = Math.PI / 2;
    add(new THREE.CylinderGeometry(0.035, 0.03, 0.07, 16), cream, -0.55 + dx, 0.945, 0.14, C);
  }
  const gauge = add(new THREE.CircleGeometry(0.04, 24), new THREE.MeshStandardMaterial({ color: 0xfffaf0, emissive: 0xfff1d6, emissiveIntensity: 0.3 }), -0.55, 1.22, 0.152, C); void gauge;
  add(new THREE.TorusGeometry(0.042, 0.006, 6, 24), brass, -0.55, 1.22, 0.152, C);
  add(new THREE.CylinderGeometry(0.006, 0.006, 0.22, 8), chrome, -0.22, 1.0, 0.1, C).rotation.z = 0.25;
  // the grinder: black body, clear hopper of beans
  add(rbox(0.16, 0.3, 0.18, 0.03), mat(0x1f1f22, 0.3), 0.0, 1.06, -0.08, C);
  add(new THREE.CylinderGeometry(0.09, 0.05, 0.16, 18), new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.3, roughness: 0.05 }), 0.0, 1.29, -0.08, C);
  add(new THREE.CylinderGeometry(0.07, 0.045, 0.1, 16), mat(0x4a2c1a, 0.7), 0.0, 1.26, -0.08, C);
  // syrups on a brass tray, the cake under a cloche
  add(rbox(0.36, 0.015, 0.14, 0.005), brass, 0.42, 0.915, -0.14, C);
  [0xc98a4b, 0xe2445c, 0x8fbf5a, 0xc9a8f0].forEach((col, i) => {
    add(new THREE.CylinderGeometry(0.025, 0.025, 0.2, 14), new THREE.MeshStandardMaterial({ color: col, transparent: true, opacity: 0.8, roughness: 0.1 }), 0.3 + i * 0.08, 1.02, -0.14, C);
    add(new THREE.CylinderGeometry(0.009, 0.009, 0.05, 8), brass, 0.3 + i * 0.08, 1.145, -0.14, C);
  });
  add(new THREE.CylinderGeometry(0.17, 0.17, 0.012, 32), brass, 0.95, 0.92, 0.08, C);
  add(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 28), mat(0xf7c6d9, 0.6), 0.95, 0.966, 0.08, C);
  add(new THREE.SphereGeometry(0.16, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, roughness: 0.03, depthWrite: false }), 0.95, 0.926, 0.08, C);
  // the menu, brass-framed
  add(new THREE.PlaneGeometry(1.1, 0.64), new THREE.MeshStandardMaterial({ map: canvasTex(600, 350, (g, w, h) => {
    g.fillStyle = '#26332d'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#f3efe6'; g.textAlign = 'center'; g.font = '700 46px "Cormorant Garamond", Georgia, serif'; g.fillText('Crew Café', w / 2, 66);
    g.font = '24px Inter, sans-serif';
    [['Spec-presso', '2.0'], ['Kiro latte', '3.5'], ['Steering tea', '2.5'], ['Hot chocolate (guarded)', '3.0']].forEach(([n, pr], i) => {
      g.textAlign = 'left'; g.fillText(n, 50, 130 + i * 50); g.textAlign = 'right'; g.fillText(pr, w - 50, 130 + i * 50);
    });
  }), roughness: 0.9 }), -0.55, 2.55, -0.28, C);
  add(new THREE.BoxGeometry(1.16, 0.7, 0.02), brass, -0.55, 2.55, -0.295, C);
  // two opal globe pendants over the counter
  for (const dx of [-0.6, 0.6]) {
    add(new THREE.CylinderGeometry(0.004, 0.004, 1.1, 6), mat(0x2b2b2b, 0.5), dx, 3.25, 0.15, C);
    add(new THREE.CylinderGeometry(0.03, 0.03, 0.04, 14), brass, dx, 2.7, 0.15, C);
    add(new THREE.SphereGeometry(0.12, 24, 18), new THREE.MeshStandardMaterial({ color: 0xfff8ec, emissive: 0xffe6c0, emissiveIntensity: 1.4 }), dx, 2.56, 0.15, C);
  }
  // two high stools with velvet seats
  for (const dx of [-0.6, 0.6]) {
    add(new THREE.CylinderGeometry(0.2, 0.18, 0.07, 28), new THREE.MeshPhysicalMaterial({ color: 0x35554a, roughness: 0.85, sheen: 1, sheenColor: new THREE.Color(0xffffff) }), dx, 0.72, 0.68, C);
    add(new THREE.CylinderGeometry(0.025, 0.03, 0.68, 12), brass, dx, 0.35, 0.68, C);
    add(new THREE.TorusGeometry(0.15, 0.01, 8, 28), brass, dx, 0.28, 0.68, C).rotation.x = Math.PI / 2;
    add(new THREE.CylinderGeometry(0.18, 0.2, 0.02, 28), brass, dx, 0.01, 0.68, C);
  }
  { const l = new THREE.PointLight(0xffe2b8, 1.8, 5, 1.6); l.position.set(HALL.x[1] - 0.9, STORY + 2.4, HZ); world.add(l); }

  // plants in the corners and by the entrance
  floorPlant(M, hx0 + 0.4, hz0 + 0.4, 0xc9a8f0);
  floorPlant(M, hx1 - 0.4, hz0 + 0.4, 0x8fbf5a);
  floorPlant(M, hx1 - 0.4, hz1 - 0.4, 0xf7c6d9);
  floorPlant(M, ex0 + 0.35, ez1 - 0.45, 0x8fbf5a);
  void fx;
  return M;
}

export function createInterior({ requirements, loader, input, onRoom }) {
  LOADER = loader;
  const plan = buildPlan();
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x07060a);
  scene.fog = new THREE.FogExp2(0x0b0910, 0.04);
  scene.add(new THREE.HemisphereLight(0x8a86b0, 0x2a1a10, 0.9));

  const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.05, 80);
  const world = new THREE.Group();
  scene.add(world);
  const colliders = [];
  let culler = null;
  const speech = createSpeech(camera);
  // what each bot says at the stand-up, about the first haunted requirement of the spec
  const ghostReq = requirements.find((r) => r.verdict === 'haunted');
  const gid = ghostReq ? ghostReq.id : '1.3', gn = ghostReq && ghostReq.survivors ? ghostReq.survivors.length : 2;
  const LINES = {
    warden: `Nightly scan is in: R${gid} is haunted. ${gn} planted bugs got past its tests.`,
    butler: `Bug Hunter, take R${gid}. Scribe, keep the spec and the tests in step.`,
    bughunter: `On it. I'll write the test that catches every one of them.`,
    scribe: `I'll cite [R${gid}] in the new test and update the task list.`,
    watchman: `CI is green, but the gate stays red until R${gid} is guarded.`,
    gardener: `New steering rule: every boundary in a requirement gets its own test.`,
  };
  const ORDER = ['warden', 'butler', 'bughunter', 'scribe', 'watchman', 'gardener'];   // set once the furniture has loaded and been baked
  const fx = { flames: [], dust: [], ghosts: [], roomLights: [], rockers: [], windows: [], portraits: [], clockHands: [], fires: [], ticks: [] };

  // floors, ceilings, walls
  for (const r of plan) {
    const w = r.x[1] - r.x[0], d = r.z[1] - r.z[0];
    const cx = (r.x[0] + r.x[1]) / 2, cz = (r.z[0] + r.z[1]) / 2;
    if (r.type === 'stair') {
      const steps = 16;
      for (let i = 0; i < steps; i++) {
        const t = i / steps, t1 = (i + 1) / steps;
        const { axis, from, to, y0, y1 } = r.ramp;
        const h = y0 + (y1 - y0) * t1;
        const a0 = from + (to - from) * t, a1 = from + (to - from) * t1;
        const len = Math.abs(a1 - a0);
        const mid = (a0 + a1) / 2;
        if (axis === 'z') box(world, MAT.boards, w, h - y0, len, cx, y0, mid);
        else box(world, MAT.boards, len, h - y0, d, mid, y0, cz);
      }
    } else {
      const fm = r.type === 'crew' ? MAT.cosyFloor : r.type === 'room' || r.type === 'hall' ? MAT.floor : MAT.boards;
      quad(world, fm, new THREE.Vector3(cx, r.y, cz), new THREE.Vector3(0, 1, 0), w, d, fm === MAT.cosyFloor ? 2.4 : fm === MAT.floor ? TILE.parquet : TILE.planks);
    }
    quad(world, r.type === 'crew' ? MAT.cosyCeiling : MAT.ceiling, new THREE.Vector3(cx, ceilAt(r), cz), new THREE.Vector3(0, -1, 0), w, d, TILE.plaster);

    // walls: walk each edge, keep segments where the neighbour is not walkable at this height
    const edges = [
      { p: (s) => ({ x: r.x[0] + s, z: r.z[0] }), len: w, n: { x: 0, z: 1 }, out: { x: 0, z: -1 } },
      { p: (s) => ({ x: r.x[0] + s, z: r.z[1] }), len: w, n: { x: 0, z: -1 }, out: { x: 0, z: 1 } },
      { p: (s) => ({ x: r.x[0], z: r.z[0] + s }), len: d, n: { x: 1, z: 0 }, out: { x: -1, z: 0 } },
      { p: (s) => ({ x: r.x[1], z: r.z[0] + s }), len: d, n: { x: -1, z: 0 }, out: { x: 1, z: 0 } },
    ];
    const myCeil = ceilAt(r);
    for (const e of edges) {
      const step = 0.25;
      const segs = [];
      for (let s = 0; s < e.len - 1e-6; s += step) {
        const s1 = Math.min(e.len, s + step);
        const m = e.p((s + s1) / 2);
        const fy = floorAt(r, m.x, m.z);
        const ox = m.x + e.out.x * 0.1, oz = m.z + e.out.z * 0.1;
        const nb = regionAt(plan.filter((q) => q !== r), ox, oz, fy);
        const lo = r.ramp ? Math.min(r.ramp.y0, r.ramp.y1) : r.y;
        let span;
        if (!nb) span = [lo, myCeil];
        else if (ceilAt(nb) < myCeil - 0.05) span = [ceilAt(nb), myCeil];
        else span = null;
        segs.push({ s, s1, span });
      }
      // merge runs with identical spans
      let i = 0;
      while (i < segs.length) {
        let j = i;
        const key = segs[i].span ? segs[i].span.join() : '-';
        while (j + 1 < segs.length && (segs[j + 1].span ? segs[j + 1].span.join() : '-') === key) j++;
        if (segs[i].span) wallStrip(world, colliders, e.p(segs[i].s), e.p(segs[j].s1), e.n, segs[i].span[0], segs[i].span[1], r.type === 'crew' ? r.bot : false);
        i = j + 1;
      }
    }
  }

  // front door in the hall
  const frontDoor = box(world, new THREE.MeshStandardMaterial({ color: 0x24160f, roughness: 0.6 }), 1.6, 2.6, 0.08, 0, 0, -0.06);
  box(world, MAT.brass, 0.08, 0.08, 0.06, 0.55, 1.15, -0.12);
  void frontDoor;
  const hallLamp = new THREE.PointLight(0xffb070, 4, 10, 1.8);
  hallLamp.position.set(0, 3.4, ZC);
  scene.add(hallLamp);

  // the stairwell is open to the first-floor galleries above, but at ground level its sides back onto
  // the Crew rooms: close them with solid walls up to the gallery floor so those rooms never show through
  // kept 2 cm clear of the Crew room walls so no two faces share a plane (that flickers)
  [-1, 1].forEach((side) => box(world, MAT.wall, 0.34, STORY - 0.02, 8.16, side * 1.6, 0, COR_Z[0] - 4.1));
  // corridor sconces
  [0, STORY, 2 * STORY].forEach((y, lv) => {
    // ground floor: between the Crew wing's doors
    const xs = lv === 2 ? [-10, 0, 10] : lv === 0 ? [-13.2, -6.6, 6.6, 13.2] : [-15, -5, 5, 15];
    xs.forEach((x) => {
      const l = new THREE.PointLight(0xffa860, 2.2, 7, 1.8);
      l.position.set(x, y + 2.5, COR_Z[0] + 0.3);
      scene.add(l);
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), MAT.flame);
      s.position.copy(l.position);
      scene.add(s);
      fx.flames.push(s);
    });
  });

  // rooms
  const roomRegions = plan.filter((r) => r.type === 'room');
  const reqOf = (i) => requirements[i] || { id: '—', title: 'Empty room', verdict: 'untested', survivors: [] };
  const ghostTex = makeGhostTex();
  roomRegions.forEach((r) => {
    const req = reqOf(r.index);
    const cx = (r.x[0] + r.x[1]) / 2;
    // windows on the front wall: two in the wide rooms
    const rw = r.x[1] - r.x[0];
    const winXs = rw > 7 ? [cx - rw * 0.24, cx + rw * 0.24] : [cx];
    winXs.forEach((wx) => {
      const win = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 2.3), MAT.night);
      win.position.set(wx, r.y + 1.95, -0.03); win.rotation.y = Math.PI;
      world.add(win);
      [[0, 1.18, 1.38, 0.1], [0, -1.18, 1.5, 0.12], [0.66, 0, 0.1, 2.4], [-0.66, 0, 0.1, 2.4], [0, 0, 0.05, 2.3], [0, 0.35, 1.2, 0.05], [0, -0.4, 1.2, 0.05]].forEach(([px, py, sw, sh]) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(sw, sh, 0.1), MAT.darkWood);
        m.position.set(wx + px, r.y + 1.95 + py, -0.07); world.add(m);
      });
      drapes(world, wx, r.y, r.y + r.ceil);
      fx.windows.push({ x: wx, y: r.y, room: r });
    });
    // plaque by the door, corridor side, and above the door inside
    const pt = plaqueTex(req);
    const plaque = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.55), new THREE.MeshBasicMaterial({ map: pt }));
    plaque.position.set(cx + 1.25, r.y + 1.75, DOOR_Z[0] - 0.03); plaque.rotation.y = Math.PI;
    world.add(plaque);
    const inner = plaque.clone(); inner.position.set(cx, r.y + 2.95, ROOM_Z[0] + 0.03); inner.rotation.y = 0; world.add(inner);
    // architraves on both faces of the doorway and a panelled door left ajar into the room
    [DOOR_Z[0] - 0.02, DOOR_Z[1] + 0.02].forEach((z) => {
      [[-0.74, 1.2, 0.16, 2.48], [0.74, 1.2, 0.16, 2.48], [0, 2.47, 1.64, 0.18]].forEach(([dx, yy, sw, sh]) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(sw, sh, 0.05), MAT.trim);
        m.position.set(cx + dx, r.y + yy, z); world.add(m);
      });
    });
    const hinge = new THREE.Group();
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(1.28, 2.36, 0.05), MAT.trim);
    leaf.position.set(0.64, 1.18, 0); hinge.add(leaf);
    [[0.64, 1.7], [0.64, 0.6]].forEach(([px, py]) => {
      const inset = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.8, 0.07), MAT.panel);
      inset.position.set(px, py, 0); hinge.add(inset);
    });
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), MAT.brass);
    knob.position.set(1.15, 1.05, 0.05); hinge.add(knob);
    hinge.position.set(cx - 0.65, r.y, DOOR_Z[1]);
    hinge.rotation.y = -2.75 - Math.random() * 0.15;   // swung back almost to the wall
    world.add(hinge);

    // light by verdict
    if (req.verdict === 'guarded') {
      const l = new THREE.PointLight(0xffb066, 7, 13, 1.5); l.position.set(cx, r.y + 2.4, ZC + 0.5); scene.add(l);
      fx.roomLights.push({ l, base: 5, kind: 'warm', phase: Math.random() * 9 });
    } else if (req.verdict === 'haunted') {
      const l = new THREE.PointLight(0x6dffa8, 4, 8, 1.6); l.position.set(cx, r.y + 1.8, ZC); scene.add(l);
      fx.roomLights.push({ l, base: 4, kind: 'haunt', phase: Math.random() * 9 });
      const g = new THREE.Group();
      g.position.set(cx, r.y, ZC);
      scene.add(g);
      const mist = makeMist();
      scene.add(mist.points);
      fx.ghosts.push({ g, r, phase: Math.random() * 9, mist, last: g.position.clone() });
    } else {
      const l = new THREE.PointLight(0x7f93ff, 1.2, 5, 1.8); l.position.set(cx, r.y + 1.8, -0.6); scene.add(l);
    }
  });

  // the Crew wing: name plates, doors, a heartbeat light and a dashboard per bot
  const crewCZ = (CREW_Z[0] + CREW_Z[1]) / 2;
  // in the hall, just past the front door: the BOO ghost holding up its sign to every visitor (Meshy, CC0)
  propModel('boo-sign.glb').then((src) => {
    const m = src.clone(true), bb = new THREE.Box3().setFromObject(m), sz = bb.getSize(new THREE.Vector3());
    m.scale.setScalar(0.95 / Math.max(sz.y, 1e-3));
    const nb = new THREE.Box3().setFromObject(m), c = nb.getCenter(new THREE.Vector3());
    m.position.set(-c.x, -nb.min.y, -c.z);
    const g = new THREE.Group(); g.add(m); g.position.set(-1.15, 0, -3.2); g.rotation.y = 0.35; g.userData.noCull = true;
    m.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    world.add(g);
  }).catch(() => {});
  // across the hall from it, a tall sheet ghost with glowing eyes keeps it company (Meshy, CC0)
  propModel('sheet-ghost.glb').then((src) => {
    const m = src.clone(true), bb = new THREE.Box3().setFromObject(m), sz = bb.getSize(new THREE.Vector3());
    m.scale.setScalar(1.45 / Math.max(sz.y, 1e-3));
    const nb = new THREE.Box3().setFromObject(m), c = nb.getCenter(new THREE.Vector3());
    m.position.set(-c.x, -nb.min.y, -c.z);
    const g = new THREE.Group(); g.add(m); g.position.set(1.2, 0, -3.3); g.rotation.y = -0.35; g.userData.noCull = true;
    m.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    world.add(g);
  }).catch(() => {});
  const plateStatus = [];
  const crewDash = [];
  CREW.forEach((b, k) => {
    const cx = (b.x[0] + b.x[1]) / 2;
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.55), new THREE.MeshBasicMaterial({ map: crewPlateTex(b) }));
    plate.position.set(cx + 1.25, 1.75, COR_Z[0] + 0.03);
    world.add(plate);
    if (b.model) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.1), new THREE.MeshBasicMaterial({ map: plateStatusTex('idle'), toneMapped: false }));
      strip.position.set(cx + 1.25, 1.75 - 0.185, COR_Z[0] + 0.036); world.add(strip);
      const dot = new THREE.Mesh(new THREE.CircleGeometry(0.024, 24), new THREE.MeshBasicMaterial({ color: 0xffb35a, transparent: true, toneMapped: false }));
      dot.position.set(cx + 1.25 - 0.2, 1.75 - 0.185, COR_Z[0] + 0.04); world.add(dot);
      const halo = new THREE.Mesh(new THREE.CircleGeometry(0.038, 24), new THREE.MeshBasicMaterial({ color: 0xffb35a, transparent: true, opacity: 0.3, depthWrite: false, toneMapped: false }));
      halo.position.copy(dot.position).add(new THREE.Vector3(0, 0, -0.002)); world.add(halo);
      plateStatus.push({ key: b.key, patrol: !!b.patrol, strip, dot, halo, state: 'idle' });
    }
    if (!b.model) {
      // boarded up: a shut door flush with the wall and two planks nailed across it
      const shut = new THREE.Mesh(new THREE.BoxGeometry(1.3, 2.4, 0.05), MAT.trim);
      shut.position.set(cx, 1.2, COR_Z[0] + 0.03); world.add(shut);
      [0.5, -0.5].forEach((a) => {
        const plank = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.16, 0.05), MAT.darkWood);
        plank.position.set(cx, 1.25, COR_Z[0] + 0.08); plank.rotation.z = a; world.add(plank);
      });
      return;
    }
    [CREW_DOOR_Z[1] + 0.02, CREW_DOOR_Z[0] - 0.02].forEach((z) => {
      [[-0.74, 1.2, 0.16, 2.48], [0.74, 1.2, 0.16, 2.48], [0, 2.47, 1.64, 0.18]].forEach(([dx, yy, sw, sh]) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(sw, sh, 0.05), MAT.trim);
        m.position.set(cx + dx, yy, z); world.add(m);
      });
    });
    const hinge = new THREE.Group();
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(1.28, 2.36, 0.05), MAT.trim);
    leaf.position.set(0.64, 1.18, 0); hinge.add(leaf);
    hinge.position.set(cx - 0.65, 0, CREW_DOOR_Z[0]);
    hinge.rotation.y = 2.8;   // swung into the room, back against the wall
    world.add(hinge);
    // the plate again above the door inside
    const inner = plate.clone(); inner.position.set(cx, 2.95, CREW_Z[1] - 0.03); inner.rotation.y = Math.PI; world.add(inner);
    // the dashboard on the back wall glows in the bot's colour
    const dash = dashTex(b, requirements);
    crewDash.push({ b, cx, dash });
    // heartbeat: the room light gives a double pulse every few seconds
    const l = new THREE.PointLight(b.color, 3, 10, 1.6);
    l.position.set(cx, 2.8, crewCZ);
    scene.add(l);
    // bright, warm lamps front and back, so the room reads light and cosy
    [[crewCZ + 2.2, 9], [crewCZ - 2.0, 7]].forEach(([lz, p]) => {
      const warm = new THREE.PointLight(0xffe0b8, p, 14, 1.2);
      warm.position.set(cx, 3.3, lz);
      scene.add(warm);
    });
    // cosy touches: a round rug, fairy lights sagging along both side walls, bunting over the dashboard
    const rug = new THREE.Mesh(new THREE.CircleGeometry(1.7, 48), new THREE.MeshStandardMaterial({ map: rugTex(b.color), transparent: true, roughness: 1 }));
    rug.rotation.x = -Math.PI / 2; rug.position.set(cx, 0.012, crewCZ + 0.8); world.add(rug);
    const bulbGeo = new THREE.SphereGeometry(0.035, 8, 6);
    const bulbA = new THREE.MeshBasicMaterial({ color: new THREE.Color(b.color).multiplyScalar(2.2), toneMapped: false });
    const bulbB = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.75, 0.4).multiplyScalar(2.2), toneMapped: false });
    [b.x[0] + 0.08, b.x[1] - 0.08].forEach((wx) => {
      for (let i = 0; i <= 24; i++) {
        const u = i / 24, z = CREW_Z[1] - 0.3 + (CREW_Z[0] - CREW_Z[1] + 0.6) * u;
        const sag = Math.sin(((u * 3) % 1) * Math.PI) * 0.22;   // three swags per wall
        const bulb = new THREE.Mesh(bulbGeo, i % 2 ? bulbA : bulbB);
        bulb.position.set(wx, 3.45 - sag, z); world.add(bulb);
      }
    });
    const flagCols = [pastel(b.color, 0.3), new THREE.Color(0xfbf3e8), pastel(0xffb070, 0.3)];
    for (let i = 0; i < 13; i++) {
      const fx0 = cx - 1.8 + i * 0.3, sag = Math.sin((i / 12) * Math.PI) * 0.18;
      const flag = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.22, 3), new THREE.MeshStandardMaterial({ color: flagCols[i % 3], roughness: 0.9 }));
      flag.rotation.x = Math.PI; flag.position.set(fx0, 3.4 - sag, CREW_Z[0] + 0.12); world.add(flag);
    }
    const off = k * 0.9;
    fx.ticks.push((t) => {
      const p = (t + off) % 4;
      const bump = (c) => Math.exp(-(((p - c) / 0.09) ** 2));
      l.intensity = 0.6 + 3 * bump(0.2) + 2 * bump(0.5);
    });
  });

  // furniture and paintings arrive asynchronously
  loader.loadAsync('./assets/specter.glb').then((gl) => {
    const src = makeSpecter(gl.scene);
    fx.ghosts.forEach((g) => g.g.add(cloneSkinned(src)));
  }).catch(() => {});
  // the Kiro Crew bots live in their rooms as ghosts, facing the door, each with its own light;
  // the Night Watchman is out on his rounds in the corridor
  const seatTakers = [];
  const snapHome = new Set();   // bots the tour sends straight back to their rooms (behind a fade)
  const liveState = {};   // what each room bot is doing right now: 'sleep' | 'work' | 'idle'
  const replies = {}, replyAt = new THREE.Vector3();   // botSay: what each bot is saying back to a visitor   // the bots' groups: a chair with a bot on it is taken
  const BOTS = CREW.filter((b) => b.model).map((b, k) => {
    const cx = (b.x[0] + b.x[1]) / 2;
    // soft glows: the rooms are bright now, so a strong coloured light would tint the white bodies
    const power = b.key === 'butler' ? 0.5 : b.key === 'watchman' ? 1.6 : 0.6;
    return {
      key: b.key, k, room: b,
      name: b.model, phase: k * 1.7, flicker: b.flicker, patrol: b.patrol,
      at: b.patrol ? [(b.patrol[0] + b.patrol[1]) / 2, 0.3, COR_Z[0] + 0.9] : [cx, 0.3, crewCZ + 1.2],
      rotY: b.patrol ? Math.PI / 2 : 0,
      light: [b.color, power, b.light],
    };
  });
  BOTS.forEach((b) => loader.loadAsync(`./assets/bots/${b.name}.glb`).then((g) => {
    const bot = new THREE.Group();
    bot.add(g.scene);
    bot.position.set(...b.at);
    bot.rotation.y = b.rotY;
    const [color, power, lp] = b.light;
    const glow = new THREE.PointLight(color, power, 3.5, 2);
    glow.position.set(...lp);
    bot.add(glow);
    bot.userData.roam = true;   // walks between rooms: never culled with one of them
    seatTakers.push(bot); bot.userData.crew = { key: b.key, name: (b.room && b.room.name) || b.name, color: (b.room && b.room.color) || b.color };
    world.add(bot);
    // the way to the Crew room: out of its own room, along the ground corridor, up the stairs, along
    // the gallery and the first-floor corridor, in at the Crew room door, to its pouf
    const V = (x, y, z) => new THREE.Vector3(x, y + 0.3, z);
    const cxr = (b.room.x[0] + b.room.x[1]) / 2;
    const north = MEET_SEATS[b.key].z < HZ;
    const UP = [V(0, 0, -10.4), V(0, 0, -11.2), V(0, STORY, -20.1), V(2.3, STORY, -19.3), V(2.3, STORY, -11.9), V(2.3, STORY, -10.0), V(MEET.cx, STORY, -10.4), V(MEET.cx, STORY, -12.6),
      V(4.6, STORY, HZ), V(4.6, STORY, north ? HZ - 2.3 : HZ + 2.3), V(MEET_SEATS[b.key].x, STORY, north ? HZ - 2.3 : HZ + 2.3)];
    const OUT = b.patrol ? [] : [V(cxr, 0, -12.6), V(cxr, 0, -10.6)];
    const ms = MEET_SEATS[b.key];
    const seatP = new THREE.Vector3(ms.x, STORY + 0.5, ms.z), seatQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.05, ms.rotY, 0, 'YXZ'));
    let route = [], meet = 'away', mlast = null, patrolShift = 0;
    const rp = new THREE.Vector3(), headAt = new THREE.Vector3(), faceQ = new THREE.Quaternion();
    // returns true while the meeting owns this bot this frame
    const meetTick = (t) => {
      const dt = mlast === null ? 0.016 : Math.min(0.05, Math.max(0, t - mlast)); mlast = t;
      const forced = botStates[b.key];
      if (snapHome.has(b.key) && b.poses) {
        // the tour cut away: the bot is back in its room, as if it had walked there
        snapHome.delete(b.key);
        if (meet !== 'away' && !b.patrol) {
          meet = 'away'; route = [];
          const home = b.poses[forced] || b.poses.idle;
          pose.p.copy(home.p); pose.q.copy(home.q); state = null;
          bot.position.copy(pose.p); bot.quaternion.copy(pose.q);
          return false;
        }
        if (meet !== 'away' && b.patrol) { meet = 'away'; route = []; bot.position.set(b.at[0], b.at[1], b.at[2]); return false; }
      }
      const want = forced ? forced === 'meet' : meetingOn(t);
      if (want && meet === 'away') {
        rp.copy(bot.position); rp.y -= Math.sin(t * 1.3 + b.phase) * 0.06;
        const inRoom = rp.z < CREW_Z[1] - 0.1 && rp.y < 2;
        route = [...(inRoom ? OUT : []), ...UP, seatP.clone()]; meet = 'going';
      } else if (!want && (meet === 'going' || meet === 'seated')) {
        route = [...UP.slice().reverse(), ...(b.patrol ? [V(b.patrol[1], 0, -10.6)] : OUT.slice().reverse())]; meet = 'leaving';
      }
      if (meet === 'away') return false;
      if (route.length) {
        const next = route[0], d = rp.distanceTo(next), stepLen = 1.7 * dt;
        if (d <= stepLen) { rp.copy(next); route.shift(); }
        else {
          const dir = next.clone().sub(rp).normalize(); rp.addScaledVector(dir, stepLen);
          if (Math.abs(dir.x) + Math.abs(dir.z) > 0.2) faceQ.setFromEuler(new THREE.Euler(0, Math.atan2(dir.x, dir.z), 0));
          bot.quaternion.slerp(faceQ, Math.min(1, dt * 6));
        }
        bot.position.copy(rp); bot.position.y += Math.sin(t * 1.3 + b.phase) * 0.06;
        bot.scale.setScalar(1);
        if (!route.length && meet === 'going') meet = 'seated';
        if (!route.length && meet === 'leaving') {
          meet = 'away';
          if (b.patrol) { const len = b.patrol[1] - b.patrol[0], sp = b.speed || 0.7; patrolShift = len - ((t * sp) % (2 * len)); }
          else { pose.p.copy(rp); pose.q.copy(bot.quaternion); state = null; }
        }
      } else if (meet === 'seated') {
        bot.position.copy(seatP); bot.position.y += Math.sin(t * 1.1 + b.phase) * 0.02;
        bot.quaternion.slerp(seatQ, Math.min(1, dt * 4)); bot.scale.setScalar(1);
        // the stand-up: each bot speaks in turn, when someone is in the room to hear it
        const w = walker;
        const listening = w.floor > STORY - 0.5 && w.pos.x > HALL.x[0] - 0.5 && w.pos.x < HALL.x[1] + 0.5 && w.pos.z < CREW_Z[1] + 1.2;
        if (listening && ORDER[Math.floor(t / 4.5) % ORDER.length] === b.key) {
          speech.say(b.key, b.room.name, b.room.key === 'warden' ? KIRO_VIOLET : b.room.color, bot.localToWorld(headAt.set(0, 1.5, 0)), LINES[b.key]);
        }
      }
      return true;
    };
    // room bots live a day: asleep in bed, at the desk while working, or idle in the middle
    // of the room. The state comes from Kiro Crew when connected (setBotState), otherwise from
    // a slow sample rhythm so the house never looks frozen.
    let pose = null, from = null, to = null, moveT0 = 0, state = null, quilt = null, cover = 0, eyes = null, blanketH = 0.5, fit = 1;
    const zzz = b.patrol ? null : sleepBubbles(bot, b.key);
    if (!b.patrol) {
      const box = new THREE.Box3().setFromObject(g.scene), size = box.getSize(new THREE.Vector3());
      const r = b.room, chair = chairSpot(r);
      const deskX = r.x[1] - 1.2, deskZ = crewCZ - 0.7;
      const P = (x, y, z, rx, ry) => ({ p: new THREE.Vector3(x, y, z), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, 0, 'YXZ')) });
      // asleep in the armchair: sunk into the seat cushion, leaning back, head dropped to one side
      const seat = new THREE.Vector3(0, 0, 0.12).applyAxisAngle(Y_AXIS, chair.rotY).add(new THREE.Vector3(chair.x, 0.5, chair.z));
      b.poses = {
        sleep: { p: seat, q: new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.14, chair.rotY, 0.16, 'YXZ')) },
        work: P(deskX, 0.3, deskZ, 0, Math.PI / 2),
        idle: P(...b.at, 0, b.rotY),
      };
      pose = { p: b.poses.idle.p.clone(), q: b.poses.idle.q.clone() };
      // eyes shut while asleep: swap in a copy of the texture with the eyes painted closed
      eyes = closedEyes(g.scene, b.key); if (eyes) bot.add(eyes);
      // a knitted throw tucked round its lap (Blender: assets/props/lapblanket.glb, wraps a unit
      // radius from the front); it rises over the bot once it has settled
      // it hangs from the chest right down to the floor in front of the chair
      quilt = new THREE.Group(); quilt.scale.set(size.x * 0.58, 0.001, size.z * 0.62); quilt.position.y = -0.4; quilt.visible = false; bot.add(quilt);
      propModel('lapblanket.glb').then((src) => {
        const m = src.clone(true);
        m.traverse((o) => {
          if (!o.isMesh) return;
          if ((o.material && o.material.name) === 'throwedge') { o.material = soft(r.color, 0.25); return; }
          const map = quiltTex(r.color, BED_QUILT[b.key] || 'stars'); map.wrapS = map.wrapT = THREE.RepeatWrapping;
          o.material = new THREE.MeshStandardMaterial({ map, roughness: 1, side: THREE.DoubleSide });
        });
        quilt.add(m);
      }).catch(() => {});
      blanketH = size.y * 0.42 + 0.4;
      fit = Math.min(1, 0.68 / size.x);   // the seat between the arms is ~0.71 m wide
    }
    const sampleState = (t) => {
      const u = (t + b.k * 17) % 96;
      return u < 34 ? 'work' : u < 44 ? 'idle' : u < 84 ? 'sleep' : 'idle';
    };
    const tmpQ = new THREE.Quaternion();
    fx.ticks.push((t) => {
      if (meetTick(t)) {
        if (zzz) zzz.update(t, false);
        if (quilt) { cover = 0; quilt.visible = false; }
        if (eyes) eyes.visible = false;
        glow.intensity = power;
        return;
      }
      if (b.patrol) {
        // there and back at a slow float, turning round at each end
        const [x0, x1] = b.patrol, len = x1 - x0, speed = b.speed || 0.7;
        const u = (t * speed + patrolShift) % (2 * len), out = u < len;
        bot.position.x = out ? x0 + u : x1 - (u - len);
        const want = out ? Math.PI / 2 : -Math.PI / 2;
        // read the heading back from the quaternion (the meeting walk sets it there): as an XYZ Euler a
        // turned-round bot can come out as x = π, which left the Watchman upside down on his rounds
        const yaw = new THREE.Euler().setFromQuaternion(bot.quaternion, 'YXZ').y;
        bot.rotation.set(0, yaw + Math.atan2(Math.sin(want - yaw), Math.cos(want - yaw)) * 0.08, Math.sin(t * 0.9 + b.phase) * 0.04);
        bot.position.y = b.at[1] + Math.sin(t * 1.3 + b.phase) * 0.06;
      } else {
        const want = botStates[b.key] || sampleState(t);
        if (want !== state) {
          if (deskFrontX[b.key] !== undefined) b.poses.work.p.x = deskFrontX[b.key];
          state = want; from = { p: pose.p.clone(), q: pose.q.clone() }; to = b.poses[state] || b.poses.idle; moveT0 = t;
        }
        liveState[b.key] = state;
        // glide there along a low arc, turning on the way
        const k = Math.min(1, (t - moveT0) / 2.8), e = k * k * (3 - 2 * k);
        pose.p.lerpVectors(from.p, to.p, e); pose.p.y += Math.sin(Math.PI * k) * 0.45;
        pose.q.slerpQuaternions(from.q, to.q, e);
        bot.position.copy(pose.p);
        bot.quaternion.copy(pose.q);
        const asleep = state === 'sleep' && k >= 1;
        const sit = 1 + (fit - 1) * (state === 'sleep' ? e : 1 - e) * (state === 'sleep' || from.p.distanceTo(b.poses.sleep.p) < 0.01 ? 1 : 0);
        if (asleep) {
          const breath = 1 + Math.sin(t * 1.4 + b.phase) * 0.025;   // slow breathing
          bot.scale.set(fit, fit * breath, fit);
        } else {
          bot.scale.setScalar(sit);
          bot.position.y += Math.sin(t * 1.3 + b.phase) * 0.06;
          tmpQ.setFromAxisAngle(Z_AXIS, Math.sin(t * 0.9 + b.phase) * 0.04); bot.quaternion.multiply(tmpQ);
        }
        zzz.update(t, asleep);
        cover += ((asleep ? 1 : 0) - cover) * 0.06;
        quilt.visible = cover > 0.02;
        quilt.scale.y = Math.max(0.001, cover * blanketH);
        if (eyes) eyes.visible = cover > 0.5;
      }
      const dim = state === 'sleep' ? 0.25 : 1;
      glow.intensity = dim * (b.flicker
        ? power * (0.85 + 0.15 * Math.sin(t * 11 + b.phase) * Math.sin(t * 7.3))
        : power + 0.4 * Math.sin(t * 2.1 + b.phase));
    });
  }).catch(() => {}));

  Promise.all([loadProps(loader), loadPaintings()]).then(([props, paintings]) => {
    roomRegions.forEach((r) => { const req = reqOf(r.index); furnish(world, r, req, fx, req.survivors || [], props, paintings); });
    // cobwebs: thick in untested rooms, a couple in haunted ones, none where someone still keeps house
    roomRegions.forEach((r) => {
      const v = reqOf(r.index).verdict;
      if (v === 'guarded') return;
      const top = r.y + r.ceil - 0.04, [a, b] = r.x, z0 = ROOM_Z[0];
      const corners = [[a, z0, 1, 1], [b, z0, -1, 1], [a, 0, 1, -1], [b, 0, -1, -1]];
      (v === 'untested' ? corners : corners.slice(0, 2)).forEach(([x, z, dx, dz]) =>
        cornerWeb(world, new THREE.Vector3(x, top, z), new THREE.Vector3(dx, 0, 0), new THREE.Vector3(0, 0, dz), v === 'untested' ? 1.6 : 1.1, 0.1));
    });
    // and in the far ends of every corridor
    [0, STORY, 2 * STORY].forEach((y, lv) => {
      const xEnd = lv === 2 ? [-16, 18] : [-21, 21], top = y + (lv === 2 ? 3.2 : 3.8) - 0.04;
      cornerWeb(world, new THREE.Vector3(xEnd[0], top, COR_Z[0]), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1), 1.3, 0.1);
      cornerWeb(world, new THREE.Vector3(xEnd[1], top, COR_Z[1]), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, -1), 1.3, 0.1);
    });
    // entrance hall
    const clock = place(world, props, 'clock', -2.55, 0, ZC - 2.4, Math.PI / 2);
    if (clock) {
      // the hands are skinned: turn their bones about the dial's normal
      clock.updateMatrixWorld(true);
      const dialNormal = new THREE.Vector3(0, 0, 1).applyQuaternion(clock.getWorldQuaternion(new THREE.Quaternion()));
      clock.traverse((o) => {
        const kind = o.name === 'def_minutes' ? 'min' : o.name === 'def_hour' ? 'hour' : null;
        if (!kind || !o.isBone) return;
        const parentQ = o.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
        fx.clockHands.push({ o, kind, base: o.quaternion.clone(), axis: dialNormal.clone().applyQuaternion(parentQ).normalize() });
      });
    }
    place(world, props, 'gothicchair', 2.55, 0, ZC - 2.2, -Math.PI / 2, 0.8);
    place(world, props, 'chandelier', 0, 3.8 - 0.84, ZC, 0, 0.8);
    place(world, props, 'candelabra', 2.5, 0, -1.2, -Math.PI / 2, 0.9);
    place(world, props, 'table', -1.9, 0, -2.4);
    dressTable(world, props, fx, -1.9, 0, -2.4);
    // a skeletal hand laid on the hall table, as if reaching for the visitor (community model, CC0)
    const hand = place(world, props, 'bonehand', -1.72, 0.78, -2.12, 0.6, 1.4);
    if (hand) hand.rotation.x = -Math.PI / 2;
    // the lich of the first haunted room, reading by the window (community model, CC0)
    const lichRoom = roomRegions.find((r) => reqOf(r.index).verdict === 'haunted');
    if (lichRoom) {
      place(world, props, 'grimtome', lichRoom.x[1] - 1.4, lichRoom.y, -1.4, Math.PI + 0.45);
      const l = new THREE.PointLight(0x9dffb0, 2, 4, 1.8); l.position.set(lichRoom.x[1] - 1.6, lichRoom.y + 1.2, -2.0); scene.add(l);
    }
    place(world, props, 'pumpkins', 2.2, 0, -7.6, -0.6, 0.7);
    const hp = new THREE.PointLight(0xff8a30, 2.5, 4, 1.8); hp.position.set(2.2, 0.5, -7.3); scene.add(hp);
    stairGarland(world);
    stairScare(world, fx, () => walker);
    hang(world, paintings[2], -2.94, 2.2, ZC + 0.8, Math.PI / 2, 1.6);
    hang(world, paintings[0], 2.94, 2.1, ZC + 0.6, -Math.PI / 2, 0.95);
    // Crew wing: the dashboard on the back wall, a white bookcase of memories, an oak table with glowing memory jars
    crewDash.forEach(({ b, cx, dash }) => { try {
      // static furniture goes into its own group and is baked into one mesh at the end; pets stay live
      const W = new THREE.Group(); world.add(W);
      const d = hang(world, dash, cx, 1.95, CREW_Z[0] + 0.05, 0, 3.0);
      if (d) { d.art.material.emissive = new THREE.Color(0xffffff); d.art.material.emissiveMap = dash; d.art.material.emissiveIntensity = 0.2; }
      builtInShelves(W, b.x[0] + 0.19, crewCZ + 0.45, Math.PI / 2, 5.0, 3.8, b.color);   // the west wall, floor to ceiling
      // an armchair by the bookcase for visitors, a pair of grinning pumpkins, the bot's own portrait
      // somewhere soft to sit: a pastel sofa in the back corner, a violet armchair by the door, a pouf by the rug
      cosySofa(W, b.x[0] + 0.45, CREW_Z[0] + 1.3, Math.PI / 2, b.color);
      // and a big copy of the crew photo hanging above the sofa
      const big = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.98), new THREE.MeshStandardMaterial({ map: CREW_PHOTO, roughness: 0.5 }));
      big.position.set(b.x[0] + 0.03, 1.75, CREW_Z[0] + 1.3); big.rotation.y = Math.PI / 2; W.add(big);
      cosyArmchair(W, b.x[0] + 1.2, CREW_Z[1] - 1.3, 2.3, b.color);
      pouf(W, (b.x[0] + b.x[1]) / 2 - 1.5, crewCZ + 2.0, b.color);
      // flowers: a vase on the round table and a flowering plant in the back corner
      flowerVase(W, b.x[1] - 0.6, 0.755, crewCZ + 0.62, b.color);
      floorPlant(W, (b.x[0] + b.x[1]) / 2 + 1.15, CREW_Z[0] + 0.4, b.color);
      // the bot's bed in the back-right corner, head against the back wall
      chairFor(W, b);
      // the bot's own things
      characterProps(W, b, fx);
      // pets, scattered so that no two rooms are alike
      const cxr = (b.x[0] + b.x[1]) / 2;
      if (b.key === 'watchman') { petBed(W, cxr + 1.2, crewCZ + 2.4, b.color, 0.42); dog(world, cxr + 1.2, crewCZ + 2.4, -2.2, 0xf3e6d2, 0xc98a4b, fx); }           // the night watchman's beagle
      if (b.key === 'warden') { petBed(W, b.x[0] + 1.3, CREW_Z[0] + 1.4, b.color, 0.42); dog(world, b.x[0] + 1.3, CREW_Z[0] + 1.4, 1.2, 0xe9e6ef, 0x8f8aa3, fx); }      // a sleepy grey pup at the sofa
      if (b.key === 'butler') { petBed(W, b.x[0] + 0.6, CREW_Z[0] + 2.55, b.color, 0.3); petCat(world, b.x[0] + 0.6, 0.05, CREW_Z[0] + 2.55, Math.PI / 2, 0x26222a, 'sit', fx); }   // a black cat on the sofa
      if (b.key === 'gardener') { petBed(W, cxr + 0.2, crewCZ + 1.2, b.color, 0.45); petCat(world, cxr + 0.2, 0.06, crewCZ + 1.2, 0.6, 0xf0a052, 'curl', fx).scale.setScalar(1.6); }       // a big ginger cat asleep in its bed, in plain view of the door
      if (b.key === 'scribe') budgie(world, b.x[1] - 0.55, 1.25, CREW_Z[1] - 0.7, -2.2, 0x9fdc7a, 0x5e9e4a, true, fx);   // a green budgie in its cage
      if (b.key === 'bughunter') budgie(world, b.x[0] + 0.25, 2.12, crewCZ + 0.45, Math.PI / 2, 0x8cc8ff, 0x3f7fcf, false, fx);   // a blue budgie on the bookcase
      place(W, props, 'pumpkins', b.x[1] - 1.45, 0, CREW_Z[0] + 2.45, -0.5, 0.5);
      texLoader.loadAsync(`./assets/paintings/bot-${b.key}.jpg`).then((pt) => {
        pt.colorSpace = THREE.SRGBColorSpace;
        hang(world, pt, b.x[1] - 0.06, 2.05, crewCZ - 1.6, -Math.PI / 2, 1.0);
      }).catch(() => {});
      // the bot's work corner against the east wall, under its portrait
      // every bot has its own desk (Meshy community, CC0), so no two rooms look alike; the old oak desk
      // with its terminal is the fallback if a model fails to load
      // each bot's own desk (Meshy community, CC0): [model, add a work chair, height of the whole model].
      // Sized by height, so a plain desk is desk-high and one with a monitor stands taller, and pushed
      // back until its rear edge meets the wall instead of a fixed distance that let deep desks into it
      const DESKS = { butler: ['desk-butler.glb', true, 1.1], scribe: ['desk-scribe.glb', true, 1.32], warden: ['desk-warden.glb', false, 1.3],
        bughunter: ['desk-bughunter.glb', false, 1.42], watchman: ['desk-watchman.glb', true, 1.32] };
      const own = DESKS[b.key];
      const deskReady = own ? propModel(own[0]).then((src) => {
        const m = src.clone(true), bb = new THREE.Box3().setFromObject(m), sz = bb.getSize(new THREE.Vector3());
        m.scale.setScalar(own[2] / Math.max(sz.y, 1e-3));
        const nb = new THREE.Box3().setFromObject(m), c = nb.getCenter(new THREE.Vector3()), dsz = nb.getSize(new THREE.Vector3());
        m.position.set(-c.x, -nb.min.y, -c.z);
        m.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        const d = new THREE.Group(); d.add(m); d.position.set(b.x[1] - 0.08 - dsz.z / 2, 0, crewCZ - 0.7); d.rotation.y = -Math.PI / 2; W.add(d);
        if (own[1]) propModel('work-chair.glb').then((cs) => {
          const ch = cs.clone(true), cb = new THREE.Box3().setFromObject(ch), csz = cb.getSize(new THREE.Vector3());
          ch.scale.setScalar(1.0 / Math.max(csz.y, 1e-3));
          const nb2 = new THREE.Box3().setFromObject(ch), c2 = nb2.getCenter(new THREE.Vector3());
          ch.position.set(-c2.x, -nb2.min.y, -c2.z);
          const cg = new THREE.Group(); cg.add(ch); cg.position.set(0, 0, dsz.z / 2 + 0.3); cg.rotation.y = Math.PI; d.add(cg);
        }).catch(() => {});
        deskFrontX[b.key] = d.position.x - dsz.z / 2 - 0.45;
        return { d, depth: dsz.z, width: dsz.x };
      }).catch(() => { workDesk(W, b.x[1] - 0.42, crewCZ - 0.7, -Math.PI / 2, b, requirements, fx); return null; }) : Promise.resolve(null);
      if (!own) workDesk(W, b.x[1] - 0.42, crewCZ - 0.7, -Math.PI / 2, b, requirements, fx);
      // the height of the desk's top at a point in front of the bot's seat, found by casting down onto it
      const deskTopAt = (r, lx, lz) => {
        r.d.updateMatrixWorld(true);
        const from = new THREE.Vector3(lx, 3, lz).applyMatrix4(r.d.matrixWorld);
        const hit = new THREE.Raycaster(from, new THREE.Vector3(0, -1, 0)).intersectObject(r.d, true)[0];
        return hit ? hit.point : null;
      };
      // a figurine on each bot's desk, and a few bigger pieces (all Meshy community, CC0; see CREDITS.md)
      const deskProp = (name, h, lx = -0.52, lz = -0.1, ry = 0.55) => propModel(name).then((src) => {
        const m = src.clone(true), bb = new THREE.Box3().setFromObject(m), sz = bb.getSize(new THREE.Vector3());
        m.scale.setScalar(h / Math.max(sz.y, 1e-3));
        const nb = new THREE.Box3().setFromObject(m), c = nb.getCenter(new THREE.Vector3());
        m.position.set(-c.x, -nb.min.y, -c.z);
        const holder = new THREE.Group(), top = new THREE.Group();
        top.position.set(b.x[1] - 0.42, 0, crewCZ - 0.7); top.rotation.y = -Math.PI / 2;
        holder.position.set(lx, 0.775, lz); holder.rotation.y = ry; holder.add(m); top.add(holder); W.add(top);
      }).catch(() => {});
      const roomProp = (name, h, x, z, ry, y = 0) => propModel(name).then((src) => {
        const m = src.clone(true), bb = new THREE.Box3().setFromObject(m), sz = bb.getSize(new THREE.Vector3());
        m.scale.setScalar(h / Math.max(sz.y, 1e-3));
        const nb = new THREE.Box3().setFromObject(m), c = nb.getCenter(new THREE.Vector3());
        const g = new THREE.Group(); m.position.set(-c.x, -nb.min.y, -c.z); g.add(m);
        g.position.set(x, y, z); g.rotation.y = ry;
        g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        W.add(g); return g;
      }).catch(() => {});
      const figurine = { butler: 'ghostie.glb', scribe: 'pumpkin-ghost.glb', bughunter: 'whimsy-boo.glb', watchman: 'witchy-ghost.glb' }[b.key];
      if (figurine) roomProp(figurine, 0.24, b.x[1] - 0.42, crewCZ + 0.75, -Math.PI / 2 + 0.4, 0.755);   // on the round table, by the vase
      // and a witch or ghost of its own on the other side of the table
      const witchFig = { butler: ['fig-granny-witch.glb', 0.4], scribe: ['fig-witch-cat.glb', 0.42], gardener: ['fig-pumpkin-patch.glb', 0.36],
        warden: ['fig-witchy-grin.glb', 0.38], bughunter: ['fig-hat-ghost.glb', 0.36] }[b.key];
      if (witchFig) roomProp(witchFig[0], witchFig[1], b.x[1] - 0.55, crewCZ + 1.0, 0.5, 0.755);   // at the table's front edge, facing the door
      if (b.key === 'scribe') roomProp('old-bookshelf.glb', 1.85, cx + 0.95, CREW_Z[0] + 0.32, 0);
      if (b.key === 'gardener') {
        // the Gardener writes its lessons at a flowered writing desk, a blue ghost keeping it company
        roomProp('floral-desk.glb', 0.82, cx + 0.7, CREW_Z[0] + 0.45, 0).then((g) => {
          if (!g) return;
          const top = new THREE.Box3().setFromObject(g).max.y;
          roomProp('blue-ghost.glb', 0.24, cx + 0.45, CREW_Z[0] + 0.42, 0.4, top - 0.01);
        });
      }
      if (b.key === 'warden') {
        // on the Warden's desk: a colour-coded anatomy skull, every bone its own colour, the way WRAITH
        // takes an app apart into requirements (CC0, by szgdgergo on Meshy; see CREDITS.md)
        Promise.all([loader.loadAsync('./assets/props/anatomy-skull.glb'), deskReady]).then(([gl, r]) => {
          const sk = gl.scene, box = new THREE.Box3().setFromObject(sk), size = box.getSize(new THREE.Vector3());
          sk.scale.setScalar(0.24 / Math.max(size.y, 1e-3));
          const b2 = new THREE.Box3().setFromObject(sk), c = b2.getCenter(new THREE.Vector3());
          sk.position.set(-c.x, -b2.min.y, -c.z);
          sk.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
          const top = r && (deskTopAt(r, -r.width * 0.3, r.depth * 0.2) || deskTopAt(r, 0, r.depth * 0.25));
          const holder = new THREE.Group(); holder.add(sk);
          if (top) holder.position.copy(top); else holder.position.set(b.x[1] - 0.42, 0.775, crewCZ - 0.2);
          holder.rotation.y = -Math.PI / 2 + 0.55; W.add(holder);
        }).catch(() => {});
      }
      const tx = b.x[1] - 0.6, tz = crewCZ + 0.9;
      roundTable(W, tx, tz);
      place(W, props, 'candle3', tx - 0.25, 0.75, tz, 0.3);
      const jarMat = new THREE.MeshStandardMaterial({ color: b.color, emissive: b.color, emissiveIntensity: 0.5, transparent: true, opacity: 0.85, roughness: 0.2 });
      [[0.12, -0.12, 0.2], [0.3, 0.1, 0.15], [0.05, 0.16, 0.12]].forEach(([dx, dz, hgt]) => {
        const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, hgt, 14), jarMat);
        jar.position.set(tx + dx, 0.75 + hgt / 2, tz + dz); W.add(jar);
        const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.025, 14), MAT.brass);
        lid.position.set(tx + dx, 0.75 + hgt + 0.012, tz + dz); W.add(lid);
      });
      bakeStatic(W);
    } catch (e) { console.error(`Crew room ${b.key} could not be furnished:`, e); } });   // one broken room must not empty the others
    // the Crew room upstairs, where the bots meet
    try { meetingRoom(world, requirements, fx); } catch (e) { console.error('Crew room could not be furnished:', e); }
    // corridors: a portrait between the doors on every floor, a chair under some
    [0, STORY, 2 * STORY].forEach((y, lv) => {
      // first floor: the Crew room's door opens at x 4.85..6.15 and the attic stair from x 8, so that
      // portrait hangs on the wall between them, with no chair in front of the doorway
      const xs = lv === 2 ? [-12, -4, 6] : lv === 0 ? [-14.6, -8.0, 8.0, 14.6] : [-17, -8, 7.05, 18];
      xs.forEach((x, k) => {
        hang(world, paintings[(k + lv) % 4], x, y + 1.85, COR_Z[0] + 0.05, 0, 0.8);
        if (k % 2 === 0 && !(lv === 1 && k === 2)) place(world, props, 'greenchair', x, y, COR_Z[0] + 0.45, 0, 0.95);
      });
    });
    // fold the still architecture and code-drawn furniture into a few draw calls
    const shell = new Set([MAT.wall, MAT.panel, MAT.floor, MAT.boards, MAT.ceiling, MAT.trim,
      MAT.cosyPanel, MAT.cosyFloor, MAT.cosyTrim, MAT.cosyCeiling, ...Object.values(COSY_WALLS)]);
    const furniture = new Set([MAT.darkWood, MAT.curtain, BAKED_MAT, PAINT, OAK]);
    const c = new THREE.Vector3(), bb = new THREE.Box3();
    const cellOf = (o) => { bb.setFromObject(o).getCenter(c); return regionHolding(plan, c); };
    const merged = bakeByMaterial(world, shell) + bakeByMaterial(world, furniture, cellOf);
    culler = createCuller(plan, world, shell);
    console.info(`baked ${merged} meshes into shared draw calls; ${culler.filed} meshes culled by region`);
  });

  // ---------- player ghost ----------
  const ghost = createGhost(loader);
  // the player's own lantern stays a real light; every other lamp, candle and glow goes through a
  // pool of the ten that matter most near the player (see lightpool.js)
  ghost.lantern.userData.keep = true;
  const lightPool = createLightPool(scene, 10);
  const viewer = new THREE.Vector3();
  let poolAdopted = -1;
  scene.add(ghost.group);
  const walker = new Walker({
    camera, ghost, input, colliders,
    canStand: (x, z, y) => !!regionAt(plan, x, z, y),
    floorAt: (x, z, y) => { const r = regionAt(plan, x, z, y); return r ? floorAt(r, x, z) : null; },
    ceilAt: (x, z, y) => { const r = regionAt(plan, x, z, y); return r ? ceilAt(r) : null; },
  });
  // the cat walks the stair treads as drawn (16 steps per flight), not the ramp
  const treadAt = (x, z, y) => {
    const r = regionAt(plan, x, z, y);
    if (!r) return null;
    if (!r.ramp) return r.y;
    const { axis, from, to, y0, y1 } = r.ramp;
    const t = THREE.MathUtils.clamp(((axis === 'x' ? x : z) - from) / (to - from), 0, 1);
    return y0 + (y1 - y0) * Math.min(16, Math.floor(t * 16) + 1) / 16;
  };
  const cat = createCat(loader, treadAt);
  scene.add(cat.group);
  let room = -1;

  // the tour's cinema camera: while a shot is set, the camera glides to it (and drifts a little, so
  // the picture breathes) instead of following Kiro; a ring pulses round what the caption names
  let cinema = null;
  const tourRing = new THREE.Mesh(new THREE.RingGeometry(0.92, 1.0, 64), new THREE.MeshBasicMaterial({ color: 0xffb070, transparent: true, depthTest: false, toneMapped: false }));
  tourRing.renderOrder = 999; tourRing.visible = false; scene.add(tourRing);
  const crewBot = (key) => seatTakers.find((g) => g.userData.crew?.key === key);
  function tourShot(key, part) {
    // the tour's camera frames the crew: Kiro is the narrator, so its own ghost stays out of the shot
    ghost.group.visible = false;
    if (key === 'meeting') {   // the meeting room on the first floor: the crew round the table
      for (const k of Object.keys(replies)) delete replies[k];
      // the hall runs x 3.2..14.6, z -20..-13.7: stand inside it, in a corner, looking across the table
      walker.place(HALL.x[1] - 1.2, HALL.z[1] - 0.9, STORY, Math.PI * 0.75);
      const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
      const wide = [V3(HALL.x[1] - 1.0, STORY + 2.2, HALL.z[1] - 0.7), V3(HX - 0.5, STORY + 0.6, HZ)];
      // while the crew walks up from their rooms, the camera looks round the room: the board with the
      // verdicts, the treats on the table, the café corner with the bots' cups, then the crew seated
      const path = [
        wide,
        [V3(HX, STORY + 1.9, HALL.z[0] + 3.4), V3(HX, STORY + 1.9, HALL.z[0])],
        [V3(HX + 1.9, STORY + 1.55, HZ + 1.5), V3(HX + 0.9, STORY + 0.8, HZ + 0.2)],
        [V3(HALL.x[1] - 2.7, STORY + 1.65, HZ + 1.1), V3(HALL.x[1] - 0.3, STORY + 1.15, HZ)],
        [V3(HX - 3.5, STORY + 1.7, HALL.z[1] - 0.6), V3(HX + 0.5, STORY + 0.7, HZ)],
      ];
      cinema = { pos: wide[0], target: wide[1], cur: wide[0].clone().add(V3(1.2, 0.8, 1.2)), look: wide[1].clone(), t0: performance.now(), path, every: 4.8 };
      tourRing.visible = false;
      return { name: 'meeting' };
    }
    const b = CREW.find((c) => c.key === key);
    if (!b) return null;
    const cx = (b.x[0] + b.x[1]) / 2;
    let pos, target, ring = null;
    if (part === 'plate') {
      const px = cx + 1.25, pz = COR_Z[0] + 0.03;
      walker.place(px, pz + 2.6, 0, Math.PI);
      pos = new THREE.Vector3(px - 0.25, 1.68, pz + 1.5); target = new THREE.Vector3(px, 1.66, pz);
      ring = { p: new THREE.Vector3(px, 1.75, pz + 0.05), sx: 0.7, sy: 0.42 };
    } else {
      // the bots move about (desk, armchair, the corridor): the camera follows the bot itself
      const bot = crewBot(key);
      const at = bot ? bot.position.clone() : new THREE.Vector3(cx, 0.3, crewCZ + 1.2);
      walker.place(at.x, Math.min(at.z + 3.2, CREW_Z[1] - 0.4), 0, Math.PI);
      const shot = (p, age = 0) => {
        // close, at the bot's eye level, aimed low so the bot stands above the caption; the camera
        // swings slowly round the bot so the picture never sits still
        // always from the open side of the room (toward its middle and the door), never from a wall
        const a = Math.sin(age * 0.28) * 0.45;
        let dx = (b.patrol ? 0.4 : cx - p.x), dz = (b.patrol ? 1 : (crewCZ + 2.0) - p.z);
        const len = Math.hypot(dx, dz) || 1; dx /= len; dz /= len;
        const rx = dx * Math.cos(a) - dz * Math.sin(a), rz = dx * Math.sin(a) + dz * Math.cos(a);
        const x = b.patrol ? p.x + rx * 2.3 : THREE.MathUtils.clamp(p.x + rx * 2.3, b.x[0] + 0.9, b.x[1] - 0.9);
        const z = b.patrol ? p.z + rz * 2.3 : THREE.MathUtils.clamp(p.z + rz * 2.3, CREW_Z[0] + 0.9, CREW_Z[1] - 0.3);
        return [new THREE.Vector3(x, 1.45, z), p.clone().add(new THREE.Vector3(0, 0.45, 0))];
      };
      [pos, target] = shot(at);
      for (const k of Object.keys(replies)) delete replies[k];
      const from = cinema ? cinema.cur.clone() : camera.position.clone();
      const look = cinema ? cinema.look.clone() : target.clone();
      cinema = { pos, target, cur: from, look, t0: performance.now(), follow: bot, shot };
      tourRing.visible = false;
      return { name: b.name, role: b.role };
    }
    for (const k of Object.keys(replies)) delete replies[k];
    const from = cinema ? cinema.cur.clone() : camera.position.clone();
    const look = cinema ? cinema.look.clone() : target.clone();
    cinema = { pos, target, cur: from, look, t0: performance.now() };
    void ring; tourRing.visible = false;   // the camera frames the plate; a ring read as clutter
    return { name: b.name, role: b.role };
  }
  function tourEnd() { cinema = null; tourRing.visible = false; ghost.group.visible = true; }

  function update(dt, t) {
    walker.update(dt, t);
    // each plate shows what its bot is doing now, its light pulsing faster the busier the bot is
    for (const ps of plateStatus) {
      const forced = botStates[ps.key];
      const st = forced === 'meet' ? 'meet' : ps.patrol ? 'patrol' : (forced || liveState[ps.key] || 'idle');   // what it was told to do shows at once, even while it walks there
      if (st !== ps.state) {
        ps.state = st;
        ps.strip.material.map.dispose(); ps.strip.material.map = plateStatusTex(st); ps.strip.material.needsUpdate = true;
        const c = new THREE.Color((PLATE_STATUS[st] || PLATE_STATUS.idle).color);
        ps.dot.material.color.copy(c); ps.halo.material.color.copy(c);
      }
      const rate = (PLATE_STATUS[ps.state] || PLATE_STATUS.idle).rate, k = 0.5 + 0.5 * Math.sin(t * rate);
      ps.dot.material.opacity = 0.55 + 0.45 * k;
      ps.halo.scale.setScalar(0.8 + 0.7 * k); ps.halo.material.opacity = 0.35 * (1 - k * 0.6);
    }
    if (cinema) {
      const age0 = (performance.now() - cinema.t0) / 1000;
      if (cinema.follow) { [cinema.pos, cinema.target] = cinema.shot(cinema.follow.position, age0); }
      if (cinema.path) { [cinema.pos, cinema.target] = cinema.path[Math.floor(age0 / cinema.every) % cinema.path.length]; }
      const k = 1 - Math.exp(-dt * (cinema.path ? 1.3 : 2.4));
      cinema.cur.lerp(cinema.pos, k); cinema.look.lerp(cinema.target, k);
      const age = (performance.now() - cinema.t0) / 1000;
      camera.position.copy(cinema.cur).add(new THREE.Vector3(Math.sin(age * 0.35) * 0.18, Math.sin(age * 0.5) * 0.05, -Math.min(age, 8) * 0.03));
      camera.lookAt(cinema.look);
      if (tourRing.visible) { tourRing.material.opacity = 0.5 + 0.45 * Math.sin(t * 4); tourRing.quaternion.identity(); }
    }
    if (culler) culler.update(viewer.set(walker.pos.x, walker.floor + 1.0, walker.pos.z), camera.position);
    if (t - poolAdopted > 0.5) { poolAdopted = t; lightPool.adopt(); }   // lamps that loaded late join the pool
    lightPool.update(viewer.set(walker.pos.x, walker.floor + 1.2, walker.pos.z), [walker.floor - 0.05, walker.floor + STORY - 0.05]);
    cat.update(dt, t, walker.pos, walker.floor);
    void dt;
    const reg = regionAt(plan, walker.pos.x, walker.pos.z, walker.floor);
    const roomIdx = reg && reg.type === 'room' ? reg.index : -1;
    if (roomIdx !== room) { room = roomIdx; onRoom(roomIdx); }

    // ambience
    fx.flames.forEach((fl, i) => { fl.scale.setScalar(0.85 + 0.25 * Math.sin(t * 11 + i * 1.7)); fl.scale.y *= 1.8; });
    fx.roomLights.forEach((r) => {
      r.l.intensity = r.kind === 'warm'
        ? r.base * (0.92 + 0.08 * Math.sin(t * 9 + r.phase))
        : r.base * (0.6 + 0.4 * Math.abs(Math.sin(t * 5.3 + r.phase) * Math.sin(t * 1.9 + r.phase)));
    });
    SPECTER_UNIFORMS.uTime.value = t;
    fx.ghosts.forEach((g) => {
      const { r } = g;
      const cx = (r.x[0] + r.x[1]) / 2, hw = (r.x[1] - r.x[0]) / 2 - 1.2;
      const ph = g.phase, slow = t * 0.32;
      g.g.position.set(cx + Math.sin(slow + ph) * hw, r.y + 0.25 + Math.sin(t * 1.1 + ph) * 0.08, ZC + Math.sin(slow * 0.73 + ph * 2) * 2.6);
      const v = g.g.position.clone().sub(g.last);
      if (v.lengthSq() > 1e-7) {
        const target = Math.atan2(v.x, v.z);
        const dA = Math.atan2(Math.sin(target - g.g.rotation.y), Math.cos(target - g.g.rotation.y));
        g.g.rotation.y += dA * Math.min(1, dt * 2);
      }
      g.g.rotation.z = Math.sin(t * 0.9 + ph) * 0.05;
      g.last.copy(g.g.position);
      g.mist.update(dt, g.g.position);
    });
    fx.dust.forEach((d) => { d.rotation.y = Math.sin(t * 0.05) * 0.05; });
    fx.rockers.forEach((r) => { r.o.rotation.x = Math.sin(t * 1.6 + r.phase) * 0.09; });
    speech.begin();
    fx.ticks.forEach((f) => f(t));
    // a bot answering a visitor (botSay): its reply floats over its head for a while
    for (const b of seatTakers) {
      const r = replies[b.userData.crew.key];
      if (!r) continue;
      if (performance.now() > r.until) { delete replies[b.userData.crew.key]; continue; }
      speech.say(`reply-${b.userData.crew.key}`, b.userData.crew.name, b.userData.crew.key === 'warden' ? KIRO_VIOLET : b.userData.crew.color, b.localToWorld(replyAt.set(0, 1.6, 0)), r.text);
      // talking, not standing still: a lively bob and sway, and it turns a little toward the camera
      const talk = Math.min(1, (r.until - performance.now()) / 800);
      b.position.y += (Math.abs(Math.sin(t * 7.5)) * 0.06 + Math.sin(t * 2.1) * 0.03) * talk;
      b.rotation.z += Math.sin(t * 3.3) * 0.07 * talk;
      b.rotation.x += Math.sin(t * 5.1 + 1) * 0.03 * talk;
      const toCam = Math.atan2(camera.position.x - b.position.x, camera.position.z - b.position.z);
      const dA = Math.atan2(Math.sin(toCam - b.rotation.y), Math.cos(toCam - b.rotation.y));
      b.rotation.y += dA * 0.35 * talk + Math.sin(t * 1.7) * 0.05 * talk;
    }
    speech.end();
    fx.fires.forEach((f) => {
      const k = 0.75 + 0.25 * Math.sin(t * 13 + f.phase) * Math.sin(t * 7.7 + f.phase * 2);
      f.fire.intensity = 6 * k;
      f.flames.forEach((sp, i) => {
        const n = Math.sin(t * (9 + i) + f.phase + i);
        sp.scale.set(0.24 + 0.05 * n, 0.36 + 0.12 * Math.abs(Math.sin(t * (6 + i) + i)), 1);
        sp.position.y = f.y + 0.3 + 0.03 * n;
        sp.material.opacity = 0.75 + 0.25 * n;
      });
    });
    fx.portraits.forEach((p) => { p.m.emissiveIntensity = 0.12 + 0.1 * Math.max(0, Math.sin(t * 1.1 + p.phase)) ** 3; });
    // the hall clock keeps real time
    if (fx.clockHands.length) {
      const now = new Date();
      const min = now.getMinutes() + now.getSeconds() / 60, hr = (now.getHours() % 12) + min / 60;
      const q = new THREE.Quaternion();
      fx.clockHands.forEach(({ o, kind, base, axis }) => {
        q.setFromAxisAngle(axis, -(kind === 'min' ? min / 60 : hr / 12) * Math.PI * 2);
        o.quaternion.copy(q).multiply(base);
      });
    }
  }

  // i < 0: just inside the front door, facing into the hall
  function placeAt(i) {
    if (i < 0) { walker.place(0, -1.6, 0, 0); cat.reset(walker.pos, 0); return; }
    const r = roomRegions.find((q) => q.index === i);
    if (r) { walker.place((r.x[0] + r.x[1]) / 2, ROOM_Z[0] + 1.6, r.y, Math.PI); cat.reset(walker.pos, r.y); }
  }

  const atFrontDoor = () => walker.floor < 0.1 && Math.abs(walker.pos.x) < 1.3 && walker.pos.z > -1.3;
  // Kiro can take any free chair at the meeting table: walk up to it and press E; walk to stand up
  const TABLE_SEATS = PREMIUM_CHAIRS.map((c) => ({ x: HX + c.x, z: HZ + c.z, y: 0.42, facing: c.rotY + Math.PI }));
  const freeSeatNear = () => {
    if (walker.seat || Math.abs(walker.floor - STORY) > 0.1) return null;
    let best = null, bd = 1.1;
    for (const st of TABLE_SEATS) {
      const d = Math.hypot(walker.pos.x - st.x, walker.pos.z - st.z);
      if (d >= bd) continue;
      if (seatTakers.some((b) => Math.hypot(b.position.x - st.x, b.position.z - st.z) < 0.45)) continue;
      best = st; bd = d;
    }
    return best;
  };
  // the Crew bot within arm's reach of Kiro, if any: { key, name }
  const nearBot = () => {
    let best = null, bd = 1.6;
    for (const b of seatTakers) {
      if (Math.abs(b.position.y - (walker.floor + 0.3)) > 1.2) continue;
      const d = Math.hypot(b.position.x - walker.pos.x, b.position.z - walker.pos.z);
      if (d < bd) { bd = d; best = b.userData.crew; }
    }
    return best;
  };
  const toggleSit = () => {
    if (walker.seat) { walker.stand(); return true; }
    const st = freeSeatNear();
    if (st) { walker.sit(st); return true; }
    return false;
  };

  function resize() { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }

  return { scene, camera, update, placeAt, tourShot, tourEnd, snapHome: (keys) => keys.forEach((k) => snapHome.add(k)), botState: (key) => liveState[key], resize, atFrontDoor, toggleSit, nearBot, botSay: (key, text, secs = 14) => { replies[key] = { text, until: performance.now() + secs * 1000 }; }, canSit: () => !!freeSeatNear() || !!walker.seat, walker, get room() { return room; }, get culler() { return culler; }, setBotState: (key, st) => { if (st) botStates[key] = st; else delete botStates[key]; }, setMeeting: (on) => { meetingForced = on; }, setLines: (m) => { Object.assign(LINES, m); } };
}

function makeGhostTex() {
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
  g.fillStyle = 'rgba(10,30,20,0.85)';
  g.beginPath(); g.ellipse(50, 80, 7, 10, 0, 0, Math.PI * 2); g.ellipse(78, 80, 7, 10, 0, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
