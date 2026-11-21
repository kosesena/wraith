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

// ---------- a witch on her broom crossing the moon now and then ----------
const WITCH_TEX = canvasTex(512, 256, (g) => {
  g.fillStyle = '#040406';
  g.strokeStyle = '#040406';
  g.lineCap = 'round';
  // broom handle
  g.lineWidth = 7;
  g.beginPath(); g.moveTo(60, 170); g.lineTo(430, 150); g.stroke();
  // bristles fanning out behind
  g.lineWidth = 2.5;
  for (let i = 0; i < 26; i++) { g.beginPath(); g.moveTo(80, 168); g.lineTo(8 + Math.random() * 20, 132 + i * 3.2 + Math.random() * 6); g.stroke(); }
  g.beginPath(); g.ellipse(82, 168, 14, 10, 0, 0, Math.PI * 2); g.fill();
  // body leaning forward, cape streaming back
  g.beginPath();
  g.moveTo(300, 150); g.quadraticCurveTo(290, 110, 262, 92); g.quadraticCurveTo(240, 80, 222, 96);
  g.quadraticCurveTo(170, 110, 120, 126); g.quadraticCurveTo(150, 128, 132, 140); g.quadraticCurveTo(190, 136, 230, 150);
  g.closePath(); g.fill();
  // arm reaching to the handle
  g.lineWidth = 9; g.beginPath(); g.moveTo(268, 106); g.quadraticCurveTo(300, 118, 330, 150); g.stroke();
  // leg and pointed boot
  g.lineWidth = 10; g.beginPath(); g.moveTo(245, 150); g.quadraticCurveTo(262, 176, 300, 186); g.stroke();
  g.beginPath(); g.moveTo(296, 180); g.lineTo(326, 186); g.lineTo(296, 192); g.fill();
  // head, crooked nose and chin
  g.beginPath(); g.arc(272, 84, 14, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.moveTo(282, 80); g.lineTo(300, 88); g.lineTo(283, 90); g.fill();
  // hat: wide brim and a bent cone
  g.beginPath(); g.ellipse(266, 72, 30, 6, -0.25, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.moveTo(250, 70); g.quadraticCurveTo(250, 30, 222, 18); g.quadraticCurveTo(250, 34, 284, 64); g.fill();
  // hair trailing
  g.lineWidth = 3;
  for (let i = 0; i < 7; i++) { g.beginPath(); g.moveTo(258, 86); g.quadraticCurveTo(230, 92 + i * 3, 205, 96 + i * 5); g.stroke(); }
});

export function addWitch(scene, { from = new THREE.Vector3(-90, 40, -110), to = new THREE.Vector3(60, 52, -110), every = [22, 40] } = {}) {
  const sprite = new THREE.Mesh(new THREE.PlaneGeometry(9, 4.5), new THREE.MeshBasicMaterial({ map: WITCH_TEX, transparent: true, depthWrite: false, fog: false }));
  sprite.visible = false;
  scene.add(sprite);
  let start = 6 + Math.random() * 6, dur = 9;
  return (t, camera) => {
    const k = (t - start) / dur;
    if (k > 1) { start = t + every[0] + Math.random() * (every[1] - every[0]); sprite.visible = false; return; }
    if (k < 0) { sprite.visible = false; return; }
    sprite.visible = true;
    sprite.position.lerpVectors(from, to, k);
    sprite.position.y += Math.sin(k * Math.PI * 3) * 1.6;      // a swoop or two on the way
    sprite.quaternion.copy(camera.quaternion);                 // always face the viewer
    sprite.rotateZ(Math.sin(k * Math.PI * 3) * 0.12);
  };
}

// ---------- and now and then she swoops low over the ghost, cackling ----------
export function addWitchFlyby(scene, { getTarget, onClosest, every = [28, 50] } = {}) {
  const sprite = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.3), new THREE.MeshBasicMaterial({ map: WITCH_TEX, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  sprite.visible = false;
  scene.add(sprite);
  let start = 14 + Math.random() * 8, dur = 4.2, from = null, to = null, cackled = false;
  return (t, camera, active) => {
    if (!active) { sprite.visible = false; return; }
    if (t > start + dur) { start = t + every[0] + Math.random() * (every[1] - every[0]); sprite.visible = false; from = null; return; }
    if (t < start) { sprite.visible = false; return; }
    if (!from) {
      // a straight pass across the camera's view, 4-5 m above the ghost
      const g = getTarget();
      const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).setY(0).normalize();
      const fwd = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 2).negate().setY(0).normalize();
      const mid = g.clone().addScaledVector(fwd, 3).setY(g.y + 4.2);
      const dir = Math.random() < 0.5 ? 1 : -1;
      from = mid.clone().addScaledVector(right, -26 * dir).add(new THREE.Vector3(0, 4, 0)).addScaledVector(fwd, 6);
      to = mid.clone().addScaledVector(right, 26 * dir).add(new THREE.Vector3(0, 6, 0)).addScaledVector(fwd, -4);
      sprite.userData.dir = dir;
      cackled = false;
    }
    const k = (t - start) / dur;
    const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    sprite.visible = true;
    sprite.position.lerpVectors(from, to, e);
    sprite.position.y -= Math.sin(k * Math.PI) * 4.5;            // dip down over us
    sprite.quaternion.copy(camera.quaternion);
    if (sprite.userData.dir < 0) sprite.rotateY(Math.PI);          // fly the right way round
    sprite.rotateZ(-Math.sin(k * Math.PI * 2) * 0.15);
    if (!cackled && k > 0.42) { cackled = true; onClosest && onClosest(); }
  };
}
