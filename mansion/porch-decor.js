// Halloween dressing for the front of the house:
// - witch hats floating over the garden path, each with a candle bobbing under its brim
// - an arch of carved jack-o'-lanterns over the porch steps, their faces lit from inside
// - glowing jack-o'-lanterns along the garden path and neon bat-winged skeletons on stakes
// - a skeleton hand for the front door handle
// Everything is drawn in code (one instanced mesh per kind) except the hand, the CC0 bone hand that
// already lies on the hall table inside.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

// a pointed hat: a lathe cone whose upper third bends over, a wide wavy brim and a band
function hatGeometry() {
  const pts = [];
  for (let i = 0; i <= 24; i++) { const t = i / 24; pts.push(new THREE.Vector2(0.24 * Math.pow(1 - t, 1.15) + 0.004, t * 0.62)); }
  const cone = new THREE.LatheGeometry(pts, 28);
  const p = cone.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    if (y > 0.3) { const k = (y - 0.3) / 0.32; p.setX(i, p.getX(i) + 0.22 * k * k); p.setY(i, y - 0.08 * k * k); }
  }
  cone.computeVertexNormals();
  const brim = new THREE.CylinderGeometry(0.5, 0.5, 0.018, 40, 1);
  const b = brim.attributes.position;
  for (let i = 0; i < b.count; i++) { const a = Math.atan2(b.getZ(i), b.getX(i)), r = Math.hypot(b.getX(i), b.getZ(i)); b.setY(i, b.getY(i) + (r / 0.5) * 0.03 * Math.sin(a * 3)); }
  brim.computeVertexNormals();
  return { cone, brim, band: new THREE.CylinderGeometry(0.235, 0.24, 0.07, 28, 1, true) };
}

// a ribbed pumpkin with a carved face: the face is an emissive map, so it glows and blooms
function pumpkinParts() {
  const pts = [];
  for (let i = 0; i <= 20; i++) { const a = -Math.PI / 2 + (i / 20) * Math.PI; pts.push(new THREE.Vector2(Math.cos(a) * 0.5 + 0.001, Math.sin(a) * 0.4)); }
  const g = new THREE.LatheGeometry(pts, 36);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), a = Math.atan2(z, x), r = Math.hypot(x, z);
    const k = 1 - 0.07 * Math.pow(Math.abs(Math.cos(a * 5)), 0.6);   // ten ribs
    p.setX(i, Math.cos(a) * r * k); p.setZ(i, Math.sin(a) * r * k);
  }
  g.computeVertexNormals();
  const skin = canvasTex(512, 256, (c, w, h) => {
    const grd = c.createLinearGradient(0, 0, 0, h); grd.addColorStop(0, '#b4500f'); grd.addColorStop(0.5, '#e8761c'); grd.addColorStop(1, '#a8470d');
    c.fillStyle = grd; c.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += w / 10) { c.fillStyle = 'rgba(90,35,5,0.25)'; c.fillRect(x - 3, 0, 6, h); }
  });
  // the face sits round u = 0.25 of the lathe, which faces +z
  const face = canvasTex(512, 256, (c, w, h) => {
    c.fillStyle = '#000'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#ffcf55';
    const cx = w * 0.25, cy = h * 0.5;
    const tri = (x, y, s, up = true) => { c.beginPath(); c.moveTo(x - s, y + (up ? s * 0.7 : -s * 0.7)); c.lineTo(x + s, y + (up ? s * 0.7 : -s * 0.7)); c.lineTo(x, y - (up ? s * 0.8 : -s * 0.8)); c.fill(); };
    tri(cx - 34, cy - 26, 18); tri(cx + 34, cy - 26, 18); tri(cx, cy + 2, 9);
    c.beginPath(); c.moveTo(cx - 62, cy + 26);
    for (let i = 0; i <= 8; i++) c.lineTo(cx - 62 + i * 15.5, cy + 26 + (i % 2 ? 14 : 0) + Math.sin((i / 8) * Math.PI) * 26);
    for (let i = 8; i >= 0; i--) c.lineTo(cx - 62 + i * 15.5, cy + 30 + Math.sin((i / 8) * Math.PI) * 10);
    c.fill();
  });
  const mat = new THREE.MeshStandardMaterial({ map: skin, emissive: 0xff9a2a, emissiveMap: face, emissiveIntensity: 2.4, roughness: 0.6 });
  const stem = new THREE.CylinderGeometry(0.035, 0.06, 0.16, 8); stem.translate(0, 0.44, 0);
  return { body: g, stem, mat };
}

// shadows behind the lit glass, the way a haunted house should look from the garden: a tall
// figure watching with red eyes, clawed hands pressed against the pane, a horned thing peering in
// from the side, a skull at the glass. Black shapes, eyes that glow.
export function windowSilhouette(k) {
  return canvasTex(256, 384, (c, w, h) => {
    c.clearRect(0, 0, w, h); c.fillStyle = '#070405'; c.strokeStyle = '#070405'; c.lineCap = 'round'; c.lineJoin = 'round';
    const eyes = (pts, r) => { c.fillStyle = '#ff2a1a'; c.shadowColor = '#ff2a1a'; c.shadowBlur = 12; pts.forEach(([x, y]) => { c.beginPath(); c.ellipse(x, y, r, r * 0.6, 0, 0, Math.PI * 2); c.fill(); }); c.shadowBlur = 0; c.fillStyle = '#070405'; };
    const kind = k % 4;
    if (kind === 0) {   // the watcher: tall, thin, arms down to its knees
      c.beginPath(); c.ellipse(w * 0.5, h * 0.24, 30, 38, 0, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.moveTo(w * 0.5 - 22, h * 0.3); c.quadraticCurveTo(w * 0.5 - 60, h * 0.36, w * 0.5 - 52, h); c.lineTo(w * 0.5 + 52, h); c.quadraticCurveTo(w * 0.5 + 60, h * 0.36, w * 0.5 + 22, h * 0.3); c.fill();
      c.lineWidth = 12; [-1, 1].forEach((s) => { c.beginPath(); c.moveTo(w * 0.5 + s * 52, h * 0.38); c.quadraticCurveTo(w * 0.5 + s * 78, h * 0.62, w * 0.5 + s * 70, h * 0.86); c.stroke();
        for (let i = -1; i <= 1; i++) { c.lineWidth = 4; c.beginPath(); c.moveTo(w * 0.5 + s * 70, h * 0.86); c.lineTo(w * 0.5 + s * (70 + i * 7), h * 0.93); c.stroke(); } c.lineWidth = 12; });
      eyes([[w * 0.5 - 11, h * 0.235], [w * 0.5 + 11, h * 0.235]], 5);
    } else if (kind === 1) {   // two clawed hands pressed against the glass, dragging down
      [[0.3, 0.42, -0.15], [0.7, 0.52, 0.12]].forEach(([fx, fy, rot]) => {
        c.save(); c.translate(w * fx, h * fy); c.rotate(rot);
        c.beginPath(); c.ellipse(0, 20, 30, 36, 0, 0, Math.PI * 2); c.fill();
        [[-26, -70, -0.25], [-9, -88, -0.08], [9, -90, 0.06], [25, -76, 0.22], [-38, -10, -1.1]].forEach(([dx, dy, a]) => {
          c.lineWidth = 9; c.beginPath(); c.moveTo(dx * 0.6, 0); c.lineTo(dx, dy); c.stroke();
          c.beginPath(); c.moveTo(dx - 4, dy + 4); c.lineTo(dx + Math.sin(a) * 18, dy - 22); c.lineTo(dx + 5, dy + 2); c.fill();
        });
        c.lineWidth = 3; for (let i = 0; i < 4; i++) { c.beginPath(); c.moveTo(-22 + i * 15, 58); c.lineTo(-24 + i * 15, 58 + 40 + i * 9); c.stroke(); }   // the smears it leaves
        c.restore();
      });
    } else if (kind === 2) {   // a horned thing peering in from the edge of the frame
      c.beginPath(); c.moveTo(w, h * 0.3); c.quadraticCurveTo(w * 0.42, h * 0.3, w * 0.4, h * 0.5); c.quadraticCurveTo(w * 0.42, h * 0.68, w * 0.62, h * 0.72); c.lineTo(w * 0.7, h); c.lineTo(w, h); c.fill();
      c.beginPath(); c.moveTo(w * 0.62, h * 0.32); c.quadraticCurveTo(w * 0.5, h * 0.18, w * 0.36, h * 0.1); c.quadraticCurveTo(w * 0.55, h * 0.2, w * 0.72, h * 0.31); c.fill();
      c.beginPath(); c.moveTo(w * 0.86, h * 0.3); c.quadraticCurveTo(w * 0.86, h * 0.15, w * 0.78, h * 0.06); c.quadraticCurveTo(w * 0.95, h * 0.16, w * 0.95, h * 0.3); c.fill();
      c.lineWidth = 7; for (let i = 0; i < 3; i++) { c.beginPath(); c.moveTo(w * 0.45, h * (0.8 + i * 0.05)); c.lineTo(w * 0.28, h * (0.78 + i * 0.07)); c.stroke(); }
      eyes([[w * 0.5, h * 0.47], [w * 0.62, h * 0.46]], 7);
      c.fillStyle = '#ff2a1a'; c.globalAlpha = 0.75; c.beginPath(); c.moveTo(w * 0.47, h * 0.58); for (let i = 0; i <= 6; i++) c.lineTo(w * (0.47 + i * 0.025), h * (0.58 + (i % 2 ? 0.025 : 0))); c.lineTo(w * 0.62, h * 0.6); c.fill(); c.globalAlpha = 1;
    } else {   // a skull leaning on the glass
      c.beginPath(); c.ellipse(w * 0.5, h * 0.42, 74, 84, 0, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.moveTo(w * 0.5 - 50, h * 0.5); c.lineTo(w * 0.5 - 42, h * 0.66); c.lineTo(w * 0.5 + 42, h * 0.66); c.lineTo(w * 0.5 + 50, h * 0.5); c.fill();
      c.globalCompositeOperation = 'destination-out';
      [[-28, -2], [28, -2]].forEach(([dx, dy]) => { c.beginPath(); c.ellipse(w * 0.5 + dx, h * 0.42 + dy, 20, 24, 0, 0, Math.PI * 2); c.fill(); });
      c.beginPath(); c.moveTo(w * 0.5, h * 0.48); c.lineTo(w * 0.5 - 9, h * 0.53); c.lineTo(w * 0.5 + 9, h * 0.53); c.fill();
      for (let i = -3; i <= 3; i++) c.fillRect(w * 0.5 + i * 11 - 2, h * 0.58, 4, 26);
      c.globalCompositeOperation = 'source-over';
      eyes([[w * 0.5 - 28, h * 0.42], [w * 0.5 + 28, h * 0.42]], 5);
    }
  });
}

export function decoratePorch({ scene, loader, doorZ, porchAt, doorHinge, knob, yardZFront, yardTicks, yardLamps, obstacles }) {
  // ---- floating witch hats down both sides of the path ----
  const { cone, brim, band } = hatGeometry();
  const hatMat = new THREE.MeshStandardMaterial({ color: 0x1b1222, roughness: 0.75, metalness: 0.05 });
  const bandMat = new THREE.MeshStandardMaterial({ color: 0x6b2bd0, roughness: 0.5 });
  const waxMat = new THREE.MeshStandardMaterial({ color: 0xf1e6cf, roughness: 0.8 });
  const flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.62, 0.22).multiplyScalar(3), toneMapped: false });
  const z0 = doorZ + 6.2, z1 = yardZFront - 1.6;
  const spots = [];
  for (let i = 0; i < 4; i++) { const z = z0 + ((z1 - z0) * (i + 0.5)) / 4; spots.push([-1.9, z], [1.9, z + 1.1]); }
  const N = spots.length;
  const mk = (geo, m) => { const im = new THREE.InstancedMesh(geo, m, N); im.castShadow = true; im.frustumCulled = false; scene.add(im); return im; };
  const hatCone = mk(cone, hatMat), hatBrim = mk(brim, hatMat), hatBand = mk(band, bandMat);
  const wax = mk(new THREE.CylinderGeometry(0.035, 0.035, 0.16, 10), waxMat);
  const flame = mk(new THREE.SphereGeometry(0.028, 10, 8).scale(1, 1.9, 1), flameMat);
  [wax, flame].forEach((m) => { m.castShadow = false; });
  const hats = spots.map(([x, z], i) => ({ x, z, y: 2.55 + (i % 3) * 0.22, phase: i * 1.37, spin: (i % 2 ? 1 : -1) * (0.18 + 0.05 * (i % 3)), tilt: 0.12 + 0.05 * (i % 2) }));
  // two warm lights shared by all the candles: hats on the left and on the right
  [-1.9, 1.9].forEach((x, k) => {
    const l = new THREE.PointLight(0xffa24a, 2.2, 9, 1.6); l.position.set(x, 2.2, (z0 + z1) / 2 + k * 1.1); scene.add(l);
    yardLamps.push({ l, phase: k * 2.3, base: 2.2, fast: true });
  });
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1), hatSize = new THREE.Vector3(0.72, 0.72, 0.72), v = new THREE.Vector3();
  yardTicks.push((t) => {
    hats.forEach((h, i) => {
      const y = h.y + Math.sin(t * 0.9 + h.phase) * 0.12;
      e.set(Math.sin(t * 0.6 + h.phase) * h.tilt, t * h.spin + h.phase, Math.cos(t * 0.5 + h.phase) * h.tilt * 0.7);
      q.setFromEuler(e);
      m4.compose(v.set(h.x, y, h.z), q, hatSize);
      hatCone.setMatrixAt(i, m4); hatBrim.setMatrixAt(i, m4);
      m4.compose(v.set(h.x, y + 0.025, h.z), q, hatSize); hatBand.setMatrixAt(i, m4);
      const cy = y - 0.42 + Math.sin(t * 1.3 + h.phase * 2) * 0.05;
      m4.compose(v.set(h.x, cy, h.z), q.identity(), one); wax.setMatrixAt(i, m4);
      const fl = 0.85 + 0.25 * Math.sin(t * 14 + i) * Math.sin(t * 6.3 + i * 2);
      m4.compose(v.set(h.x, cy + 0.11, h.z), q, v.clone().set(fl, fl * 1.1, fl)); flame.setMatrixAt(i, m4);
    });
    [hatCone, hatBrim, hatBand, wax, flame].forEach((m) => { m.instanceMatrix.needsUpdate = true; });
  });

  // ---- an arch of jack-o'-lanterns over the porch steps ----
  const { body, stem, mat } = pumpkinParts();
  const stemMat = new THREE.MeshStandardMaterial({ color: 0x4a5a22, roughness: 0.9 });
  const archZ = doorZ + 4.75, base = porchAt(archZ), W = 2.15, H = 3.25;
  const placed = [];
  const arc = (r0, n, scale, dz) => {
    for (let i = 0; i < n; i++) {
      const a = Math.PI * (i / (n - 1));                     // 0 right foot .. pi left foot
      const jx = Math.sin(i * 12.9898) * 0.08, jy = Math.cos(i * 4.1414) * 0.07;
      const x = Math.cos(a) * (W + r0) + jx, y = Math.max(0.18, Math.sin(a) * (H + r0)) + jy;
      placed.push({ x, y: base + y, z: archZ + dz + Math.sin(i * 7.7) * 0.06, s: scale * (0.82 + 0.3 * Math.abs(Math.sin(i * 3.3))), r: Math.sin(i * 5.1) * 0.35 });
    }
  };
  arc(0.0, 26, 0.34, 0); arc(0.38, 30, 0.27, -0.12); arc(-0.32, 20, 0.24, 0.1);
  // a pile at each foot
  [[-W - 0.2, 0.55], [W + 0.2, 0.55]].forEach(([x], k) => { for (let i = 0; i < 4; i++) placed.push({ x: x + (i % 2 ? 0.3 : -0.25) * (k ? -1 : 1), y: base + 0.17 + (i > 1 ? 0.3 : 0), z: archZ + 0.25 - i * 0.12, s: 0.42 - i * 0.04, r: i * 0.7 }); });
  const pumpkins = new THREE.InstancedMesh(body, mat, placed.length), stems = new THREE.InstancedMesh(stem, stemMat, placed.length);
  placed.forEach((p, i) => {
    q.setFromEuler(e.set(0, -Math.PI / 2 + p.r, 0));
    m4.compose(v.set(p.x, p.y, p.z), q, new THREE.Vector3(p.s, p.s, p.s));
    pumpkins.setMatrixAt(i, m4); stems.setMatrixAt(i, m4);
  });
  pumpkins.castShadow = true; scene.add(pumpkins, stems);
  [[-W, 1.2], [W, 1.2], [0, H]].forEach(([x, y], k) => {
    const l = new THREE.PointLight(0xff8a30, 2.6, 5, 1.8); l.position.set(x, base + y, archZ + 0.6); scene.add(l);
    yardLamps.push({ l, phase: 3.3 + k, base: 2.6, fast: true });
  });
  obstacles.push({ x: -W - 0.15, z: archZ, r: 0.55 }, { x: W + 0.15, z: archZ, r: 0.55 });
  // the faces flicker as if the candles inside them gutter
  yardTicks.push((t) => { mat.emissiveIntensity = 2.2 + 0.35 * Math.sin(t * 11) * Math.sin(t * 4.3); });

  // ---- the garden path: lanterns along both edges, neon bat-winged skeletons on stakes ----
  const lanterns = [];
  for (let z = doorZ + 6.0; z < yardZFront - 0.8; z += 1.35) [-1.45, 1.45].forEach((x, k) => lanterns.push({ x: x + Math.sin(z * 3.1 + k) * 0.08, z: z + k * 0.6, s: 0.26 + 0.06 * Math.abs(Math.sin(z * 1.7 + k)), r: Math.sin(z * 2.3 + k) * 0.5 + (k ? Math.PI : 0) }));
  const pathPumps = new THREE.InstancedMesh(body, mat, lanterns.length), pathStems = new THREE.InstancedMesh(stem, stemMat, lanterns.length);
  lanterns.forEach((p, i) => {
    // turn each face toward the path
    q.setFromEuler(e.set(0, (p.x < 0 ? 0 : Math.PI) + p.r * 0.3, 0));
    m4.compose(v.set(p.x, p.s * 0.4, p.z), q, new THREE.Vector3(p.s, p.s, p.s));
    pathPumps.setMatrixAt(i, m4); pathStems.setMatrixAt(i, m4);
  });
  scene.add(pathPumps, pathStems);
  // a neon outline figure: skull, spine, ribs, raised arms, bat wings, legs, on a stake
  const tubes = [];
  const line = (pts, r = 0.011) => tubes.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(([x, y]) => new THREE.Vector3(x, y, 0))), Math.max(8, pts.length * 6), r, 5, false));
  const ring = (cx, cy, rx, ry, n = 20) => line(Array.from({ length: n + 1 }, (_, i) => [cx + Math.cos((i / n) * Math.PI * 2) * rx, cy + Math.sin((i / n) * Math.PI * 2) * ry]));
  ring(0, 1.62, 0.11, 0.13); ring(-0.04, 1.64, 0.025, 0.03, 10); ring(0.04, 1.64, 0.025, 0.03, 10);
  line([[0, 1.49], [0, 0.95]]);
  for (let i = 0; i < 4; i++) { const y = 1.4 - i * 0.09, w = 0.15 - i * 0.015; line([[-w, y - 0.03], [-w * 0.6, y + 0.02], [0, y], [w * 0.6, y + 0.02], [w, y - 0.03]]); }
  ring(0, 0.93, 0.13, 0.06, 16);
  [-1, 1].forEach((sx) => {
    line([[sx * 0.15, 1.42], [sx * 0.33, 1.6], [sx * 0.42, 1.85]]);                                        // raised arm
    line([[sx * 0.42, 1.85], [sx * 0.8, 1.72], [sx * 0.98, 1.45], [sx * 0.8, 1.48], [sx * 0.68, 1.3], [sx * 0.52, 1.4], [sx * 0.33, 1.2], [sx * 0.15, 1.38]], 0.009);   // bat wing
    line([[sx * 0.42, 1.85], [sx * 0.68, 1.3]], 0.006); line([[sx * 0.8, 1.72], [sx * 0.52, 1.4]], 0.006);
    line([[sx * 0.09, 0.9], [sx * 0.13, 0.55], [sx * 0.1, 0.2]]);                                           // leg
  });
  line([[0, 0.2], [0, -0.05]], 0.014);                                                                      // stake
  const neonGeo = mergeGeometries(tubes);
  const neonMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.7, 0.3, 1.0).multiplyScalar(2.2), toneMapped: false });
  const figs = [];
  for (let z = doorZ + 7.0; z < yardZFront - 1.5; z += 3.2) figs.push([-2.35, z], [2.35, z + 1.6]);
  const neon = new THREE.InstancedMesh(neonGeo, neonMat, figs.length);
  figs.forEach(([x, z], i) => { q.setFromEuler(e.set(0, x < 0 ? 0.5 : -0.5, 0)); m4.compose(v.set(x, 0.05, z), q, new THREE.Vector3(0.95, 0.95, 0.95)); neon.setMatrixAt(i, m4); obstacles.push({ x, z, r: 0.35 }); });
  neon.frustumCulled = false; scene.add(neon);
  const purple = new THREE.PointLight(0xa45cff, 3, 10, 1.6); purple.position.set(0, 1.6, (doorZ + 7 + yardZFront) / 2); scene.add(purple);
  yardTicks.push((t) => { neonMat.color.setRGB(0.7, 0.3, 1.0).multiplyScalar(2.0 + 0.35 * Math.sin(t * 2.1)); });

  // ---- a skeleton hand for the door handle ----
  loader.loadAsync('./assets/props/bonehand.glb').then((g) => {
    const hand = g.scene;
    const box = new THREE.Box3().setFromObject(hand), size = box.getSize(new THREE.Vector3());
    hand.scale.setScalar(0.26 / Math.max(size.x, size.y, size.z));
    box.setFromObject(hand); const c = box.getCenter(new THREE.Vector3());
    const holder = new THREE.Group(); hand.position.sub(c); holder.add(hand);
    // fingers hanging down, palm against the door, as if gripping it from outside
    holder.rotation.set(0, 0, 0); holder.position.set(1.02, 1.1, 0.085);
    hand.traverse((m) => { if (m.isMesh) m.castShadow = true; });
    doorHinge.add(holder);
    if (knob) knob.visible = false;
  }).catch(() => {});
}
