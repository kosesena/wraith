// The premium team table from SAPi (Sena's virtual office, ekip-premium-masa.js), ported as it is:
// a 6.7 m oval oak top with an oval "things" area at each end, a cable trough down the middle with
// twelve sockets under a hinged oak lid (click to open or close), a terracotta oval rug, and eight
// tan leather tufted chairs (Blender: assets/props/sapi-leather-chair.glb). Built along x.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const PREMIUM_TOP = 0.795;
// chair spots in the table's own space: four a side, facing the table
export const PREMIUM_CHAIRS = [-1, 1].flatMap((side) => [0, 1, 2, 3].map((i) => ({ x: -1.95 + i * 1.3, z: side * 1.43, rotY: side === 1 ? Math.PI : 0 })));

export function premiumTable(parent, loadChair) {
  const g = new THREE.Group(); parent.add(g);
  const wood = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.4, clearcoat: 0.35 });
  const canvas = document.createElement('canvas'); canvas.width = 1024; canvas.height = 256;
  const ctx = canvas.getContext('2d'); ctx.fillStyle = '#bb8a4e'; ctx.fillRect(0, 0, 1024, 256);
  for (let j = 0; j < 650; j++) {
    const y = (j * 0.61803398875 % 1) * 256;
    ctx.strokeStyle = j % 3 ? 'rgba(76,43,18,.12)' : 'rgba(247,213,153,.22)'; ctx.lineWidth = 0.4 + (j % 4) * 0.2; ctx.beginPath();
    for (let x = 0; x <= 1024; x += 8) { const yy = y + 1.8 * Math.sin(x * 0.012 + j) + 0.5 * Math.sin(x * 0.047 + j); if (x === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy); }
    ctx.stroke();
  }
  const grain = new THREE.CanvasTexture(canvas); grain.colorSpace = THREE.SRGBColorSpace; grain.wrapS = grain.wrapT = THREE.RepeatWrapping; grain.repeat.set(0.35, 0.8); grain.anisotropy = 4;
  wood.map = grain; wood.bumpMap = grain; wood.bumpScale = 0.008;
  const rug = new THREE.Mesh(new THREE.CircleGeometry(1, 64), new THREE.MeshStandardMaterial({ color: '#a5502f', roughness: 0.98 }));
  rug.rotation.x = -Math.PI / 2; rug.scale.set(3.8, 2.15, 1); rug.position.y = 0.009; rug.userData.noCull = true; g.add(rug);
  const metal = new THREE.MeshStandardMaterial({ color: '#252626', metalness: 0.75, roughness: 0.3 });
  const add = (geo, mat, p, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); p.add(m); return m; };
  const box = (p, w, h, d, mat, x, y, z, r = 0.025) => add(new RoundedBoxGeometry(w, h, d, 3, r), mat, p, x, y, z);
  // the top: four seats a side, with an oval things-area at each end, all one piece
  const shape = new THREE.Shape(), shoulder = 2.55, tip = 3.35, d = 0.92;
  shape.moveTo(-shoulder, -d); shape.lineTo(shoulder, -d);
  shape.bezierCurveTo(2.98, -d, tip, -0.48, tip, 0);
  shape.bezierCurveTo(tip, 0.48, 2.98, d, shoulder, d);
  shape.lineTo(-shoulder, d);
  shape.bezierCurveTo(-2.98, d, -tip, 0.48, -tip, 0);
  shape.bezierCurveTo(-tip, -0.48, -2.98, -d, -shoulder, -d);
  const hole = new THREE.Path(); hole.moveTo(-1.7, -0.18); hole.lineTo(-1.7, 0.18); hole.lineTo(1.7, 0.18); hole.lineTo(1.7, -0.18); hole.closePath(); shape.holes.push(hole);
  const top = add(new THREE.ExtrudeGeometry(shape, { depth: 0.075, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.008, bevelSegments: 3, steps: 1 }), wood, g, 0, 0.72, 0);
  top.rotation.x = -Math.PI / 2;
  for (const x of [-1.9, 1.9]) { box(g, 0.1, 0.7, 1.3, metal, x, 0.35, 0); box(g, 0.75, 0.06, 1.55, metal, x, 0.03, 0); }
  // the cable trough under the opening; the sockets sit below the top surface
  box(g, 3.44, 0.04, 0.4, metal, 0, 0.61, 0);
  for (const z of [-0.2, 0.2]) box(g, 3.44, 0.13, 0.025, metal, 0, 0.68, z);
  for (const x of [-1.72, 1.72]) box(g, 0.025, 0.13, 0.4, metal, x, 0.68, 0);
  const socketMat = new THREE.MeshStandardMaterial({ color: '#e3dfd4', roughness: 0.5 });
  for (const x of Array.from({ length: 12 }, (_, i) => -1.54 + i * 0.28)) {
    add(new THREE.CylinderGeometry(0.082, 0.082, 0.014, 24), socketMat, g, x, 0.645, 0);
    for (const dx of [-0.026, 0.026]) add(new THREE.CylinderGeometry(0.011, 0.011, 0.017, 12), metal, g, x + dx, 0.655, 0);
  }
  const lid = new THREE.Group(); lid.position.set(0, 0.793, -0.18); g.add(lid);
  const lidMesh = box(lid, 3.37, 0.028, 0.345, wood, 0, 0, 0.175, 0.008);
  box(lid, 0.24, 0.009, 0.035, metal, 0, 0.018, 0.31, 0.006);
  for (const x of [-1.35, 1.35]) { const hinge = add(new THREE.CylinderGeometry(0.025, 0.025, 0.14, 16), metal, g, x, 0.79, -0.18); hinge.rotation.z = Math.PI / 2; }
  let open = true; lid.rotation.x = -1.15;
  const targets = [lidMesh];
  const toggle = () => { open = !open; lid.rotation.x = open ? -1.15 : 0; };
  // eight leather chairs
  loadChair().then((chair) => {
    for (const c of PREMIUM_CHAIRS) { const k = chair.clone(true); k.position.set(c.x, 0, c.z); k.rotation.y = c.rotY; g.add(k);
      // loaded after the room culler filed the meshes: the chairs show whenever the top does
      Object.defineProperty(k, 'visible', { get: () => top.visible, set() {} });
    }
  }).catch(() => {});
  return { group: g, targets, toggle };
}
