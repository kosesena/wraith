// Halloween dressing shared by the yard and the interior: bats, cobwebs, falling leaves, candles.
import * as THREE from 'three';

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------- bats circling the tower ----------
const batWing = (() => {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(0.08, 0.06, 0.2, 0.08, 0.32, 0.04);
  s.lineTo(0.27, -0.02); s.lineTo(0.22, 0.0); s.lineTo(0.17, -0.04); s.lineTo(0.12, -0.01); s.lineTo(0.06, -0.05);
  s.lineTo(0, -0.03);
  return new THREE.ShapeGeometry(s);
})();

export function addBats(scene, { count = 16, center = new THREE.Vector3(0, 13, -2) } = {}) {
  const mat = new THREE.MeshBasicMaterial({ color: 0x050507, side: THREE.DoubleSide, fog: true });
  const bats = [];
  for (let i = 0; i < count; i++) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), mat);
    body.scale.set(1, 0.8, 1.6);
    const l = new THREE.Mesh(batWing, mat), r = new THREE.Mesh(batWing, mat);
    r.scale.x = -1;
    const wl = new THREE.Group(), wr = new THREE.Group();
    wl.add(l); wr.add(r);
    l.rotation.x = r.rotation.x = -Math.PI / 2;
    g.add(body, wl, wr);
    g.scale.setScalar(1.6 + Math.random() * 1.2);
    scene.add(g);
    bats.push({
      g, wl, wr,
      radius: 3 + Math.random() * 8, height: center.y + (Math.random() - 0.4) * 7,
      speed: (0.35 + Math.random() * 0.4) * (Math.random() < 0.5 ? 1 : -1), phase: Math.random() * Math.PI * 2,
      flap: 14 + Math.random() * 8, bob: Math.random() * 6,
    });
  }
  return (t) => {
    for (const b of bats) {
      const a = b.phase + t * b.speed;
      const wob = Math.sin(t * 0.7 + b.bob) * 1.5;
      b.g.position.set(center.x + Math.cos(a) * (b.radius + wob), b.height + Math.sin(t * 1.3 + b.bob) * 0.8, center.z + Math.sin(a) * (b.radius + wob));
      b.g.rotation.y = -a + (b.speed > 0 ? 0 : Math.PI);
      const f = Math.sin(t * b.flap + b.bob) * 0.9;
      b.wl.rotation.z = f; b.wr.rotation.z = -f;
    }
  };
}

// ---------- cobwebs ----------
export const WEB_TEX = canvasTex(256, 256, (g, w) => {
  // anchored in the top-left corner: spokes fanning out and a sagging spiral
  g.strokeStyle = 'rgba(235,235,240,0.75)';
  g.lineWidth = 1.2;
  const spokes = 9, R = w * 0.95;
  const ang = (i) => (i / (spokes - 1)) * (Math.PI / 2);
  for (let i = 0; i < spokes; i++) { g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(ang(i)) * R, Math.sin(ang(i)) * R); g.stroke(); }
  g.lineWidth = 0.9;
  for (let r = 18; r < R; r += 14 + r * 0.05) {
    g.beginPath();
    for (let i = 0; i < spokes; i++) {
      const p = [Math.cos(ang(i)) * r, Math.sin(ang(i)) * r];
      if (i === 0) g.moveTo(...p);
      else {
        const pm = (ang(i) + ang(i - 1)) / 2, sag = r * 0.88;
        g.quadraticCurveTo(Math.cos(pm) * sag, Math.sin(pm) * sag, ...p);
      }
    }
    g.stroke();
  }
  // a few broken strands hanging loose
  g.strokeStyle = 'rgba(235,235,240,0.45)';
  for (let k = 0; k < 4; k++) { const x = 40 + Math.random() * 160; g.beginPath(); g.moveTo(x, x * 0.6); g.quadraticCurveTo(x + 6, x * 0.6 + 30, x - 4, x * 0.6 + 60); g.stroke(); }
});

const webMat = new THREE.MeshBasicMaterial({ map: WEB_TEX, transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0.55, color: 0xcfd2dc });

// a web stretched across a corner: corner point and the two wall directions running away from it
export function cornerWeb(group, corner, dirA, dirB, size = 1.2, down = 0.0) {
  const g = new THREE.PlaneGeometry(1, 1);
  const p = g.attributes.position;
  // remap the unit quad so its (0,0) sits in the corner and its edges run along both walls (and droop)
  const a = dirA.clone().multiplyScalar(size), b = dirB.clone().multiplyScalar(size);
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) + 0.5, w = 0.5 - p.getY(i);
    v.copy(corner).addScaledVector(a, u).addScaledVector(b, w);
    v.y -= down * u * w * 4 * size;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, webMat);
  group.add(m);
  return m;
}

// ---------- autumn leaves drifting across the yard ----------
const LEAF_TEX = canvasTex(64, 64, (g, w, h) => {
  g.translate(w / 2, h / 2);
  g.fillStyle = '#ffffff';
  g.beginPath();
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
    g.quadraticCurveTo(Math.cos(a - 0.3) * 18, Math.sin(a - 0.3) * 18, Math.cos(a) * 30, Math.sin(a) * 30);
    g.quadraticCurveTo(Math.cos(a + 0.3) * 18, Math.sin(a + 0.3) * 18, 0, 0);
  }
  g.fill();
});

export function addLeaves(scene, { count = 140, area = 20, top = 9 } = {}) {
  const geo = new THREE.PlaneGeometry(0.16, 0.16);
  const mat = new THREE.MeshStandardMaterial({ map: LEAF_TEX, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.9 });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const palette = [0x8a3b12, 0xa8561a, 0x6e2a10, 0x9a7a2a, 0x5a3418].map((c) => new THREE.Color(c));
  const L = [];
  for (let i = 0; i < count; i++) {
    mesh.setColorAt(i, palette[i % palette.length]);
    L.push({ p: new THREE.Vector3((Math.random() - 0.5) * area * 2, Math.random() * top, (Math.random() - 0.5) * area * 2), spin: new THREE.Vector3(Math.random(), Math.random(), Math.random()).multiplyScalar(3), fall: 0.4 + Math.random() * 0.5, sway: Math.random() * 6 });
  }
  scene.add(mesh);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(1, 1, 1);
  return (t, dt) => {
    L.forEach((l, i) => {
      l.p.y -= l.fall * dt;
      l.p.x += Math.sin(t * 0.8 + l.sway) * 0.5 * dt + 0.25 * dt;   // a light breeze
      if (l.p.y < 0.03) { l.p.y = top; l.p.x = (Math.random() - 0.5) * area * 2; l.p.z = (Math.random() - 0.5) * area * 2; }
      e.set(t * l.spin.x, t * l.spin.y, t * l.spin.z);
      m4.compose(l.p, q.setFromEuler(e), s);
      mesh.setMatrixAt(i, m4);
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
}

// ---------- a cluster of candles with one shared light ----------
const FLAME_TEX = canvasTex(32, 64, (g, w, h) => {
  const gr = g.createRadialGradient(w / 2, h * 0.65, 1, w / 2, h * 0.55, h * 0.5);
  gr.addColorStop(0, 'rgba(255,245,200,1)'); gr.addColorStop(0.35, 'rgba(255,170,60,0.9)'); gr.addColorStop(1, 'rgba(255,90,0,0)');
  g.fillStyle = gr;
  g.beginPath(); g.moveTo(w / 2, 2); g.bezierCurveTo(w, h * 0.5, w * 0.85, h, w / 2, h); g.bezierCurveTo(w * 0.15, h, 0, h * 0.5, w / 2, 2); g.fill();
});

export function candleCluster(group, at, n = 5) {
  const wax = new THREE.MeshStandardMaterial({ color: 0xe9e0cc, roughness: 0.7 });
  const flames = [];
  for (let i = 0; i < n; i++) {
    const h = 0.08 + Math.random() * 0.22, r = 0.025 + Math.random() * 0.015;
    const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.05, h, 10), wax);
    const ox = (Math.random() - 0.5) * 0.35, oz = (Math.random() - 0.5) * 0.25;
    c.position.set(at.x + ox, at.y + h / 2, at.z + oz);
    group.add(c);
    const f = new THREE.Sprite(new THREE.SpriteMaterial({ map: FLAME_TEX, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    f.position.set(c.position.x, at.y + h + 0.035, c.position.z);
    f.scale.set(0.04, 0.08, 1);
    group.add(f);
    flames.push(f);
  }
  const l = new THREE.PointLight(0xffa850, 2.2, 4, 1.8);
  l.position.set(at.x, at.y + 0.35, at.z);
  group.add(l);
  return (t) => {
    const k = 0.85 + 0.15 * Math.sin(t * 15 + at.x) * Math.sin(t * 6.3 + at.z);
    l.intensity = 2.2 * k;
    flames.forEach((f, i) => f.scale.set(0.04, 0.07 + 0.02 * Math.sin(t * (11 + i) + i), 1));
  };
}
