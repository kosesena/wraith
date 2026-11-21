// Interior of the mansion: a floor plan of axis-aligned regions, walls generated from
// region adjacency, one room per requirement, and a third-person ghost the player steers.
import * as THREE from 'three';
import { createGhost, Walker } from './ghost.js';

const STORY = 3.6;
const ROOM_Z = [-5.8, 0];   // rooms span from the corridor wall to the front (window) wall
const DOOR_Z = [-6, -5.8];
const COR_Z = [-9, -6];

// slot order matches the exterior windows (assets/rooms.json)
const ROOMS = [
  { slot: 'F1-1', level: 0, x: [-14, -9] },
  { slot: 'F1-2', level: 0, x: [-8.8, -3.2] },
  { slot: 'F1-3', level: 0, x: [3.2, 8.8] },
  { slot: 'F1-4', level: 0, x: [9, 14] },
  { slot: 'F2-1', level: 1, x: [-14, -9] },
  { slot: 'F2-2', level: 1, x: [-8.8, -3.2] },
  { slot: 'F2-C', level: 1, x: [-3, 3] },
  { slot: 'F2-3', level: 1, x: [3.2, 8.8] },
  { slot: 'F2-4', level: 1, x: [9, 14] },
  { slot: 'G-1', level: 2, x: [-12, -6] },
  { slot: 'T-1', level: 2, x: [-2.5, 2.5] },
  { slot: 'G-2', level: 2, x: [6, 12] },
];

function buildPlan() {
  const R = [];
  const add = (r) => { R.push({ ceil: 3.4, ...r }); return r; };
  // ground floor
  add({ type: 'hall', x: [-3, 3], z: [-6, 0], y: 0, ceil: 4.2 });
  add({ type: 'corridor', x: [-14, 14], z: COR_Z, y: 0 });
  add({ type: 'stair', x: [-1.4, 1.4], z: [-15, -9], y: 0, ramp: { axis: 'z', from: -9, to: -15, y0: 0, y1: STORY }, ceil: 3.4 + STORY });
  // first floor
  add({ type: 'landing', x: [-3, 3], z: [-17, -15], y: STORY });
  add({ type: 'gallery', x: [-3, -1.6], z: [-15, -9], y: STORY });
  add({ type: 'gallery', x: [1.6, 3], z: [-15, -9], y: STORY });
  add({ type: 'corridor', x: [-14, 14], z: COR_Z, y: STORY });
  add({ type: 'landing', x: [4, 5], z: [-11, -9], y: STORY });
  add({ type: 'stair', x: [5, 11], z: [-11, -9], y: STORY, ramp: { axis: 'x', from: 5, to: 11, y0: STORY, y1: 2 * STORY }, ceil: 3.0 + 2 * STORY });
  // attic
  add({ type: 'landing', x: [11, 13], z: [-11, -9], y: 2 * STORY, ceil: 3.0 });
  add({ type: 'corridor', x: [-12, 13], z: COR_Z, y: 2 * STORY, ceil: 3.0 });
  // rooms + their doors
  ROOMS.forEach((rm, i) => {
    const y = rm.level * STORY;
    const ceil = rm.level === 2 ? 3.0 : 3.4;
    add({ type: 'room', index: i, slot: rm.slot, x: rm.x, z: ROOM_Z, y, ceil });
    const cx = (rm.x[0] + rm.x[1]) / 2;
    add({ type: 'door', index: i, x: [cx - 0.65, cx + 0.65], z: DOOR_Z, y, ceil: 2.4 });
  });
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

const MAT = {
  wall: new THREE.MeshStandardMaterial({ map: TEX.wallpaper, roughness: 0.9 }),
  panel: new THREE.MeshStandardMaterial({ map: TEX.panel, roughness: 0.8 }),
  floor: new THREE.MeshStandardMaterial({ map: TEX.wood, roughness: 0.65 }),
  ceiling: new THREE.MeshStandardMaterial({ map: TEX.ceiling, roughness: 1 }),
  darkWood: new THREE.MeshStandardMaterial({ color: 0x2b1a12, roughness: 0.7 }),
  brass: new THREE.MeshStandardMaterial({ color: 0xb08a4a, metalness: 0.8, roughness: 0.35 }),
  gold: new THREE.MeshStandardMaterial({ color: 0xc9a25a, metalness: 0.9, roughness: 0.3 }),
  sheet: new THREE.MeshStandardMaterial({ color: 0xcfcac0, roughness: 1 }),
  night: new THREE.MeshBasicMaterial({ map: TEX.night }),
  flame: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.7, 0.3).multiplyScalar(3), toneMapped: false }),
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

function wallStrip(group, colliders, p0, p1, normal, y0, y1) {
  // p0/p1: endpoints (x,z) of the wall line; normal points into the room
  const len = Math.hypot(p1.x - p0.x, p1.z - p0.z);
  if (len < 0.01 || y1 - y0 < 0.01) return;
  const mid = new THREE.Vector3((p0.x + p1.x) / 2, 0, (p0.z + p1.z) / 2);
  const n = new THREE.Vector3(normal.x, 0, normal.z);
  const pan = Math.min(1.0, y1 - y0);
  if (pan > 0 && y0 < 0.01 + Math.floor(y0 / STORY) * STORY + 0.5) {
    const m = quad(group, MAT.panel, mid.clone().setY(y0 + pan / 2), n, len, pan, 1);
    colliders.push(m);
  }
  const top = y0 + pan;
  if (y1 > top) colliders.push(quad(group, MAT.wall, mid.clone().setY((top + y1) / 2), n, len, y1 - top, 1.4));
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

// ---------- furniture: Poly Haven models (CC0), a cloth-simulated dust sheet, Meshy paintings ----------
const PROPS = ['armchair', 'greenchair', 'rocking', 'sofa', 'gothicchair', 'cabinet', 'table', 'chandelier', 'candle1', 'candle3', 'candelabra', 'clock', 'covered'];
const PAINTINGS = ['p1-inspector', 'p2-lantern-lady', 'p3-mansion', 'p4-vanitas'];

function loadProps(loader) {
  return Promise.all(PROPS.map((n) => loader.loadAsync(`./assets/props/${n}.glb`)
    .then((g) => {
      g.scene.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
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
  const o = src.clone(true);
  o.position.set(x, y, z);
  o.rotation.y = rotY;
  o.scale.setScalar(scale);
  group.add(o);
  return o;
}

// a gilded frame around an oil painting, hung on a wall (rotY: 0 faces +z, PI/2 faces +x, -PI/2 faces -x)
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
}

function furnish(group, r, req, fx, survivors, props, paintings) {
  const [a, b] = r.x, y = r.y, cx = (a + b) / 2, w = b - a;
  const v = req.verdict;
  const ceil = y + r.ceil;
  // rug
  const rug = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.55, 2.6), new THREE.MeshStandardMaterial({ color: v === 'untested' ? 0x2a2622 : 0x4a1e2a, roughness: 1 }));
  rug.rotation.x = -Math.PI / 2; rug.position.set(cx, y + 0.01, -2.9); group.add(rug);

  if (v === 'untested') {
    // everything under dust sheets, one painting left bare and crooked
    place(group, props, 'covered', cx - 0.8, y, -3.3, 0.4);
    place(group, props, 'covered', cx + 1.0, y, -1.9, -2.2, 0.95);
    place(group, props, 'cabinet', a + 0.36, y, -3.4, Math.PI / 2, 0.9);
    hang(group, paintings[(r.index + 1) % 4], b - 0.06, y + 1.8, -3.0, -Math.PI / 2, 0.8);
    const n = 160, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) pos.set([a + Math.random() * w, y + Math.random() * 2.6, -5.6 + Math.random() * 5.4], i * 3);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const dust = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xbfc6e0, size: 0.025, transparent: true, opacity: 0.6 }));
    group.add(dust); fx.dust.push(dust);
    return;
  }

  if (v === 'guarded') {
    place(group, props, 'table', cx, y, -2.9);
    place(group, props, 'candle3', cx, y + 0.75, -2.9, 0.3);
    place(group, props, 'armchair', cx + 1.15, y, -1.9, -2.3);
    place(group, props, 'greenchair', cx - 1.0, y, -2.0, 2.3);
    place(group, props, 'cabinet', a + 0.36, y, -3.4, Math.PI / 2, 0.9);
    place(group, props, 'chandelier', cx, ceil - 0.84, -2.9, 0, 0.8);
    hang(group, paintings[r.index % 4], b - 0.06, y + 1.85, -2.9, -Math.PI / 2, 0.95);
    // flames on the candelabra's three candles
    [[-0.11, 0.38], [0, 0.42], [0.11, 0.38]].forEach(([dx, dy]) => {
      const f = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 6), MAT.flame);
      f.position.set(cx + dx * Math.cos(0.3), y + 0.75 + dy, -2.9 - dx * Math.sin(0.3));
      group.add(f); fx.flames.push(f);
    });
    return;
  }

  // haunted: an empty rocking chair that keeps rocking, a guttered candle, a portrait per surviving mutant
  const rock = place(group, props, 'rocking', cx - 0.9, y, -2.3, 0.6);
  if (rock) fx.rockers.push({ o: rock, phase: Math.random() * 6 });
  place(group, props, 'table', cx + 0.8, y, -3.3);
  place(group, props, 'candle1', cx + 0.8, y + 0.75, -3.3);
  place(group, props, 'sofa', cx, y, -5.3, 0, 0.9);
  const spots = [[b - 0.04, -1.9, -1], [b - 0.04, -4.1, -1], [a + 0.04, -1.6, 1], [a + 0.04, -3.9, 1]];
  survivors.slice(0, 4).forEach((s, k) => {
    const [x, z, dir] = spots[k];
    const p = new THREE.Group();
    const tex = portraitTex(s);
    const art = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 1.25), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.25 }));
    p.add(art);
    const fr = 0.07;
    [[0, 0.66, 1.14, fr], [0, -0.66, 1.14, fr], [0.54, 0, fr, 1.39], [-0.54, 0, fr, 1.39]].forEach(([px, py, sw, sh]) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(sw, sh, 0.06), MAT.gold); m.position.set(px, py, 0.02); p.add(m);
    });
    p.position.set(x, y + 1.75, z);
    p.rotation.y = dir === -1 ? -Math.PI / 2 : Math.PI / 2;
    group.add(p);
  });
}

// ---------- the ghost we play ----------
export function createInterior({ requirements, loader, input, onRoom }) {
  const plan = buildPlan();
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x07060a);
  scene.fog = new THREE.FogExp2(0x0b0910, 0.04);
  scene.add(new THREE.HemisphereLight(0x8a86b0, 0x2a1a10, 0.9));

  const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.05, 80);
  const world = new THREE.Group();
  scene.add(world);
  const colliders = [];
  const fx = { flames: [], dust: [], ghosts: [], roomLights: [], rockers: [] };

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
        if (axis === 'z') box(world, MAT.darkWood, w, h - y0, len, cx, y0, mid);
        else box(world, MAT.darkWood, len, h - y0, d, mid, y0, cz);
      }
    } else {
      quad(world, MAT.floor, new THREE.Vector3(cx, r.y, cz), new THREE.Vector3(0, 1, 0), w, d, 2);
    }
    quad(world, MAT.ceiling, new THREE.Vector3(cx, ceilAt(r), cz), new THREE.Vector3(0, -1, 0), w, d, 2);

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
        if (segs[i].span) wallStrip(world, colliders, e.p(segs[i].s), e.p(segs[j].s1), e.n, segs[i].span[0], segs[i].span[1]);
        i = j + 1;
      }
    }
  }

  // front door in the hall
  const frontDoor = box(world, new THREE.MeshStandardMaterial({ color: 0x24160f, roughness: 0.6 }), 1.6, 2.6, 0.08, 0, 0, -0.06);
  box(world, MAT.brass, 0.08, 0.08, 0.06, 0.55, 1.15, -0.12);
  void frontDoor;
  const hallLamp = new THREE.PointLight(0xffb070, 4, 10, 1.8);
  hallLamp.position.set(0, 3.4, -3);
  scene.add(hallLamp);

  // corridor sconces
  [0, STORY, 2 * STORY].forEach((y, lv) => {
    const xs = lv === 2 ? [-8, 0, 8] : [-10, 0, 10];
    xs.forEach((x) => {
      const l = new THREE.PointLight(0xffa860, 2.2, 7, 1.8);
      l.position.set(x, y + 2.3, -8.7);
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
    // window on the front wall
    const win = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 2.0), MAT.night);
    win.position.set(cx, r.y + 1.7, -0.03); win.rotation.y = Math.PI;
    world.add(win);
    [[0, 1.03, 1.26, 0.08], [0, -1.03, 1.26, 0.08], [0.6, 0, 0.08, 2.1], [-0.6, 0, 0.08, 2.1], [0, 0, 0.05, 2.0], [0, 0.2, 1.1, 0.05]].forEach(([px, py, sw, sh]) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(sw, sh, 0.08), MAT.darkWood);
      m.position.set(cx + px, r.y + 1.7 + py, -0.06); world.add(m);
    });
    // plaque by the door, corridor side, and above the door inside
    const pt = plaqueTex(req);
    const plaque = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.55), new THREE.MeshBasicMaterial({ map: pt }));
    plaque.position.set(cx + 1.25, r.y + 1.75, -5.97 - 0.02); plaque.rotation.y = Math.PI;
    world.add(plaque);
    const inner = plaque.clone(); inner.position.set(cx, r.y + 2.75, -5.77); inner.rotation.y = 0; world.add(inner);

    // light by verdict
    if (req.verdict === 'guarded') {
      const l = new THREE.PointLight(0xffb066, 5, 9, 1.6); l.position.set(cx, r.y + 2.2, -2.4); scene.add(l);
      fx.roomLights.push({ l, base: 5, kind: 'warm', phase: Math.random() * 9 });
    } else if (req.verdict === 'haunted') {
      const l = new THREE.PointLight(0x6dffa8, 4, 8, 1.6); l.position.set(cx, r.y + 1.8, -2.6); scene.add(l);
      fx.roomLights.push({ l, base: 4, kind: 'haunt', phase: Math.random() * 9 });
      const g = new THREE.Sprite(new THREE.SpriteMaterial({ map: ghostTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      g.scale.set(0.9, 1.35, 1);
      g.position.set(cx, r.y + 1.5, -3);
      scene.add(g);
      fx.ghosts.push({ g, r, phase: Math.random() * 9 });
    } else {
      const l = new THREE.PointLight(0x7f93ff, 1.2, 5, 1.8); l.position.set(cx, r.y + 1.8, -0.6); scene.add(l);
    }
  });

  // furniture and paintings arrive asynchronously
  Promise.all([loadProps(loader), loadPaintings()]).then(([props, paintings]) => {
    roomRegions.forEach((r) => { const req = reqOf(r.index); furnish(world, r, req, fx, req.survivors || [], props, paintings); });
    // entrance hall
    place(world, props, 'clock', -2.55, 0, -4.6, Math.PI / 2);
    place(world, props, 'gothicchair', 2.55, 0, -4.4, -Math.PI / 2, 0.8);
    place(world, props, 'chandelier', 0, 4.2 - 1.05, -3);
    place(world, props, 'candelabra', 2.5, 0, -1.2, -Math.PI / 2, 0.9);
    hang(world, paintings[2], -2.94, 2.2, -2.0, Math.PI / 2, 1.5);
    hang(world, paintings[0], 2.94, 2.1, -2.2, -Math.PI / 2, 0.9);
    // corridors: a portrait between the doors on every floor, a chair under some
    [0, STORY, 2 * STORY].forEach((y, lv) => {
      const xs = lv === 2 ? [-9.5, 9.5] : [-11.5, -6.2, 12.5];
      xs.forEach((x, k) => {
        hang(world, paintings[(k + lv) % 4], x, y + 1.85, -8.95, 0, 0.75);
        if (k % 2 === 0) place(world, props, 'greenchair', x, y, -8.55, 0, 0.95);
      });
    });
  });

  // ---------- player ghost ----------
  const ghost = createGhost(loader);
  scene.add(ghost.group);
  const walker = new Walker({
    camera, ghost, input, colliders,
    canStand: (x, z, y) => !!regionAt(plan, x, z, y),
    floorAt: (x, z, y) => { const r = regionAt(plan, x, z, y); return r ? floorAt(r, x, z) : null; },
    ceilAt: (x, z, y) => { const r = regionAt(plan, x, z, y); return r ? ceilAt(r) : null; },
  });
  let room = -1;

  function update(dt, t) {
    walker.update(dt, t);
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
    fx.ghosts.forEach((g) => {
      const { r } = g;
      const cx = (r.x[0] + r.x[1]) / 2, hw = (r.x[1] - r.x[0]) / 2 - 0.8;
      g.g.position.set(cx + Math.sin(t * 0.5 + g.phase) * hw, r.y + 1.5 + Math.sin(t * 1.4 + g.phase) * 0.2, -3 + Math.sin(t * 0.37 + g.phase * 2) * 1.8);
      g.g.material.opacity = 0.55 + 0.35 * Math.sin(t * 2 + g.phase);
    });
    fx.dust.forEach((d) => { d.rotation.y = Math.sin(t * 0.05) * 0.05; });
    fx.rockers.forEach((r) => { r.o.rotation.x = Math.sin(t * 1.6 + r.phase) * 0.09; });
  }

  // i < 0: just inside the front door, facing into the hall
  function placeAt(i) {
    if (i < 0) { walker.place(0, -1.6, 0, 0); return; }
    const r = roomRegions.find((q) => q.index === i);
    if (r) walker.place((r.x[0] + r.x[1]) / 2, -4.4, r.y, Math.PI);
  }

  const atFrontDoor = () => walker.floor < 0.1 && Math.abs(walker.pos.x) < 1.3 && walker.pos.z > -1.3;

  function resize() { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }

  return { scene, camera, update, placeAt, resize, atFrontDoor, walker, get room() { return room; } };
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
