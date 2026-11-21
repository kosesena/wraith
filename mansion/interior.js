// Interior of the mansion: a floor plan of axis-aligned regions, walls generated from
// region adjacency, one room per requirement, and a third-person ghost the player steers.
import * as THREE from 'three';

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

// ---------- furniture (placeholders until Meshy props arrive) ----------
function candle(group, x, y, z, flames) {
  box(group, MAT.brass, 0.08, 0.32, 0.08, x, y, z);
  box(group, new THREE.MeshStandardMaterial({ color: 0xeee6d0 }), 0.05, 0.14, 0.05, x, y + 0.32, z);
  const f = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), MAT.flame);
  f.scale.y = 1.8; f.position.set(x, y + 0.5, z);
  group.add(f);
  flames.push(f);
}

function furnish(group, r, req, fx, survivors) {
  const [a, b] = r.x, y = r.y, cx = (a + b) / 2, w = b - a;
  const v = req.verdict;
  // rug
  const rug = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.55, 2.6), new THREE.MeshStandardMaterial({ color: v === 'untested' ? 0x2a2622 : 0x4a1e2a, roughness: 1 }));
  rug.rotation.x = -Math.PI / 2; rug.position.set(cx, y + 0.01, -2.9); group.add(rug);

  if (v === 'untested') {
    // furniture under dust sheets
    const shapes = [[cx - 0.6, -2.6, 1.3, 0.8, 0.9], [a + 0.6, -3.6, 0.6, 1.9, 1.5], [cx + 1.0, -1.6, 0.8, 0.9, 0.8]];
    shapes.forEach(([x, z, sx, sy, sz]) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.5, 18, 12), MAT.sheet);
      m.scale.set(sx * 2, sy * 2, sz * 2); m.position.set(x, y + sy * 0.55, z);
      group.add(m);
    });
    // dust motes
    const n = 160, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) pos.set([a + Math.random() * w, y + Math.random() * 2.6, -5.6 + Math.random() * 5.4], i * 3);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const dust = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xbfc6e0, size: 0.025, transparent: true, opacity: 0.6 }));
    group.add(dust); fx.dust.push(dust);
    return;
  }

  // table, chair, bookshelf
  box(group, MAT.darkWood, 1.5, 0.06, 0.8, cx, y + 0.74, -2.7);
  [[-0.65, -0.32], [0.65, -0.32], [-0.65, 0.32], [0.65, 0.32]].forEach(([dx, dz]) => box(group, MAT.darkWood, 0.07, 0.74, 0.07, cx + dx, y, -2.7 + dz));
  const chair = new THREE.Group();
  box(chair, MAT.darkWood, 0.5, 0.06, 0.5, 0, 0.45, 0);
  box(chair, MAT.darkWood, 0.5, 0.6, 0.06, 0, 0.5, -0.22);
  [[-0.21, -0.21], [0.21, -0.21], [-0.21, 0.21], [0.21, 0.21]].forEach(([dx, dz]) => box(chair, MAT.darkWood, 0.05, 0.45, 0.05, dx, 0, dz));
  chair.position.set(cx + 0.2, y, -1.9);
  if (v === 'haunted') { chair.rotation.z = Math.PI / 2; chair.position.set(cx + 1.4, y + 0.25, -1.6); }
  group.add(chair);
  const shelf = box(group, MAT.darkWood, 0.4, 2.2, 1.6, a + 0.25, y, -3.6);
  for (let s = 0; s < 4; s++) for (let k = 0; k < 7; k++) {
    const hue = [0x5a2430, 0x23394f, 0x3c4a2a, 0x6b5530][(s + k) % 4];
    box(group, new THREE.MeshStandardMaterial({ color: hue, roughness: 0.8 }), 0.26, 0.38 + Math.random() * 0.08, 0.16, a + 0.3, y + 0.15 + s * 0.52, -4.25 + k * 0.2);
  }
  void shelf;
  // candelabra
  [[-0.18, 0], [0, 0], [0.18, 0]].forEach(([dx, dz]) => candle(group, cx + dx, y + 0.8, -2.7 + dz, fx.flames));

  if (v === 'haunted') {
    // one portrait per surviving mutant, on the side walls
    const spots = [[b - 0.04, -1.9, -1], [b - 0.04, -4.1, -1], [a + 0.04, -1.6, 1], [cx, -0.04, 0]];
    survivors.slice(0, 3).forEach((s, k) => {
      const [x, z, dir] = spots[k];
      const p = new THREE.Group();
      const art = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 1.25), new THREE.MeshStandardMaterial({ map: portraitTex(s), roughness: 0.6, emissive: 0xffffff, emissiveMap: portraitTex(s), emissiveIntensity: 0.25 }));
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
}

// ---------- the ghost we play ----------
function fallbackGhost() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.7, 6, 16), new THREE.MeshStandardMaterial({ color: 0xe9e2d4, roughness: 0.9 }));
  body.position.y = 0.7; g.add(body);
  return g;
}

export function createInterior({ requirements, renderer, loader, onRoom }) {
  const plan = buildPlan();
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x07060a);
  scene.fog = new THREE.FogExp2(0x0b0910, 0.04);
  scene.add(new THREE.HemisphereLight(0x8a86b0, 0x2a1a10, 0.9));

  const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.05, 80);
  const world = new THREE.Group();
  scene.add(world);
  const colliders = [];
  const fx = { flames: [], dust: [], ghosts: [], roomLights: [] };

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
      const l = new THREE.PointLight(0xffb066, 7, 9, 1.6); l.position.set(cx, r.y + 1.6, -2.7); scene.add(l);
      fx.roomLights.push({ l, base: 7, kind: 'warm', phase: Math.random() * 9 });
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
    furnish(world, r, req, fx, req.survivors || []);
  });

  // ---------- player ghost ----------
  const cloth = { uTime: { value: 0 }, uSpeed: { value: 0 }, uTurn: { value: 0 } };
  const player = new THREE.Group();
  scene.add(player);
  let body = fallbackGhost();
  player.add(body);
  const lantern = new THREE.PointLight(0xffa85a, 3.2, 7, 1.6);
  lantern.position.set(-0.35, 0.75, 0.25);
  player.add(lantern);
  loader.loadAsync('./assets/ghost.glb').then((gltf) => {
    const m = gltf.scene;
    const bb = new THREE.Box3().setFromObject(m);
    const s = 1.35 / (bb.max.y - bb.min.y);
    m.scale.setScalar(s);
    bb.setFromObject(m);
    m.position.y -= bb.min.y;
    m.position.x -= (bb.min.x + bb.max.x) / 2;
    m.position.z -= (bb.min.z + bb.max.z) / 2;
    m.traverse((o) => {
      if (!o.isMesh) return;
      o.material.metalness = 0;
      o.material.roughness = 0.85;
      // soft inner glow so the cloak reads as a ghost, not cloth in the dark
      o.material.emissive = new THREE.Color(0xffffff);
      o.material.emissiveMap = o.material.map;
      o.material.emissiveIntensity = 0.12;
      clothify(o, cloth);
    });
    player.remove(body);
    body = m;
    player.add(body);
  }).catch(() => {});

  const state = {
    pos: new THREE.Vector3(0, 0, -3.5), floor: 0, yaw: Math.PI, pitch: 0.18, facing: Math.PI,
    keys: new Set(), room: -1, locked: false, speed: 0, turn: 0,
  };

  // ---------- input ----------
  const el = renderer.domElement;
  const onKey = (down) => (e) => {
    if (!active) return;
    const k = e.key.toLowerCase();
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift'].includes(k)) {
      down ? state.keys.add(k) : state.keys.delete(k);
      e.preventDefault();
    }
  };
  addEventListener('keydown', onKey(true));
  addEventListener('keyup', onKey(false));
  let dragging = null;
  el.addEventListener('pointerdown', (e) => { if (active) dragging = [e.clientX, e.clientY]; });
  addEventListener('pointerup', () => { dragging = null; });
  addEventListener('pointermove', (e) => {
    if (!active || !dragging) return;
    const dx = e.clientX - dragging[0], dy = e.clientY - dragging[1];
    dragging = [e.clientX, e.clientY];
    state.yaw -= dx * 0.005;
    state.pitch = THREE.MathUtils.clamp(state.pitch + dy * 0.004, -0.35, 0.9);
  });

  // ---------- movement ----------
  const RADIUS = 0.28;
  const canStand = (x, z, y) => {
    for (const [dx, dz] of [[RADIUS, 0], [-RADIUS, 0], [0, RADIUS], [0, -RADIUS], [0, 0]]) {
      if (!regionAt(plan, x + dx, z + dz, y)) return false;
    }
    return true;
  };
  const ray = new THREE.Raycaster();
  let active = false;

  function update(dt, t) {
    // move
    const f = (state.keys.has('w') || state.keys.has('arrowup') ? 1 : 0) - (state.keys.has('s') || state.keys.has('arrowdown') ? 1 : 0);
    const s = (state.keys.has('d') || state.keys.has('arrowright') ? 1 : 0) - (state.keys.has('a') || state.keys.has('arrowleft') ? 1 : 0);
    if (f || s) {
      const speed = (state.keys.has('shift') ? 5.5 : 2.8) * dt;
      const fwd = new THREE.Vector3(-Math.sin(state.yaw), 0, -Math.cos(state.yaw));
      const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
      const mv = fwd.multiplyScalar(f).add(right.multiplyScalar(s)).normalize().multiplyScalar(speed);
      const nx = state.pos.x + mv.x, nz = state.pos.z + mv.z;
      if (canStand(nx, nz, state.floor)) { state.pos.x = nx; state.pos.z = nz; }
      else if (canStand(nx, state.pos.z, state.floor)) state.pos.x = nx;
      else if (canStand(state.pos.x, nz, state.floor)) state.pos.z = nz;
      const target = Math.atan2(-mv.x, -mv.z);
      let dA = target - state.facing;
      dA = Math.atan2(Math.sin(dA), Math.cos(dA));
      state.facing += dA * Math.min(1, dt * 10);
    }
    // smoothed speed (0..1) and turn rate drive the cloak
    const moving = f || s ? (state.keys.has('shift') ? 1 : 0.6) : 0;
    state.speed += (moving - state.speed) * Math.min(1, dt * 4);
    const turn = Math.atan2(Math.sin(state.facing - (state.lastFacing ?? state.facing)), Math.cos(state.facing - (state.lastFacing ?? state.facing))) / Math.max(dt, 1e-3);
    state.lastFacing = state.facing;
    state.turn += (THREE.MathUtils.clamp(turn, -4, 4) - state.turn) * Math.min(1, dt * 6);
    cloth.uTime.value = t;
    cloth.uSpeed.value = state.speed;
    cloth.uTurn.value = state.turn;
    const reg = regionAt(plan, state.pos.x, state.pos.z, state.floor);
    if (reg) state.floor = floorAt(reg, state.pos.x, state.pos.z);

    // which room are we in?
    const roomIdx = reg && reg.type === 'room' ? reg.index : -1;
    if (roomIdx !== state.room) { state.room = roomIdx; onRoom(roomIdx); }

    // ghost body: float and sway
    player.position.set(state.pos.x, state.floor + 0.28 + Math.sin(t * 2.2) * 0.06, state.pos.z);
    player.rotation.y = state.facing + Math.PI;
    body.rotation.z = Math.sin(t * 1.7) * 0.04 - state.turn * 0.04;
    body.rotation.x = state.speed * 0.16;   // lean into the glide
    lantern.intensity = 3.0 + Math.sin(t * 13) * 0.15 + Math.sin(t * 7.1) * 0.2;

    // third-person camera with wall avoidance
    const head = new THREE.Vector3(state.pos.x, state.floor + 1.35, state.pos.z);
    const back = new THREE.Vector3(Math.sin(state.yaw) * Math.cos(state.pitch), Math.sin(state.pitch), Math.cos(state.yaw) * Math.cos(state.pitch));
    let dist = 3.2;
    ray.set(head, back); ray.far = dist;
    const hit = ray.intersectObjects(colliders, false)[0];
    if (hit) dist = Math.max(0.6, hit.distance - 0.25);
    const camPos = head.clone().addScaledVector(back, dist);
    const ceil = reg ? ceilAt(reg) - 0.2 : camPos.y;
    camPos.y = Math.min(camPos.y, ceil);
    camera.position.lerp(camPos, 1 - Math.pow(0.0005, dt));
    camera.lookAt(head);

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
  }

  function placeAt(i) {
    if (i < 0) { state.pos.set(0, 0, -3.6); state.floor = 0; state.yaw = 0; state.facing = 0; camera.position.set(0, 2, -0.6); return; }
    const r = roomRegions.find((q) => q.index === i);
    if (!r) return;
    state.pos.set((r.x[0] + r.x[1]) / 2, 0, -4.6);
    state.floor = r.y;
    state.yaw = Math.PI;   // camera behind, ghost faces the window
    state.facing = Math.PI;
    camera.position.set(state.pos.x, r.y + 2, state.pos.z - 3);
  }

  const atFrontDoor = () => state.floor < 0.1 && Math.abs(state.pos.x) < 1.2 && state.pos.z > -1.0;

  function resize() { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }

  return {
    scene, camera, update, placeAt, resize, atFrontDoor,
    setActive(v) { active = v; if (!v) state.keys.clear(); },
    get room() { return state.room; },
    debug: state,
    cloth,
  };
}

// Bends the lower cloak in the vertex shader: idle ripple, trailing tails while gliding,
// and a sideways swing when turning. The hood (top of the mesh) stays still.
function clothify(mesh, uniforms) {
  const g = mesh.geometry;
  g.computeBoundingBox();
  const { min, max } = g.boundingBox;
  const top = max.y, bottom = min.y, height = max.y - min.y;
  mesh.material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, {
      uTop: { value: top }, uBottom: { value: bottom }, uHeight: { value: height },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uTime, uSpeed, uTurn, uTop, uBottom, uHeight;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float h = clamp((uTop - transformed.y) / (uTop - uBottom), 0.0, 1.0);
        float w = smoothstep(0.22, 1.0, h);          // 0 at the hood, 1 at the tails
        float w2 = w * w;
        float A = uHeight;
        // travelling waves run down the cloak, faster and wider while gliding
        float phase = uTime * (2.4 + uSpeed * 2.0) - h * 7.0;
        float ripple = sin(phase + transformed.x / A * 6.0) * 0.055
                     + sin(phase * 0.63 + transformed.z / A * 9.0 + 1.3) * 0.03;
        transformed.x += A * (ripple * w * (1.0 + uSpeed) + uTurn * 0.09 * w2);
        transformed.z += A * (cos(phase * 0.8 + transformed.x / A * 5.0) * 0.045 * w
                              - uSpeed * 0.30 * w2);  // tails trail behind
        transformed.y += A * (uSpeed * 0.10 * w2 + sin(phase * 1.3) * 0.015 * w);
      `);
  };
  mesh.material.needsUpdate = true;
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
