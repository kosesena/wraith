// A fixed pool of point lights shared by a whole scene.
// Three.js shades every pixel against every visible light, so seventy lamps, candles and glows
// cost seventy lights everywhere. Instead the scene's own point lights are hidden and act only as
// descriptions; each frame the pool copies the few that matter most near the viewer. The number of
// visible lights never changes, so shaders are compiled once.
import * as THREE from 'three';

export function createLightPool(scene, size = 10) {
  const sources = [];
  const pool = Array.from({ length: size }, () => {
    const l = new THREE.PointLight(0xffffff, 0, 1, 2);
    scene.add(l);
    return l;
  });
  const wp = new THREE.Vector3();

  // hide every point light currently in the scene (except the pool itself) and remember it
  function adopt() {
    scene.traverse((o) => {
      if (!o.isPointLight || pool.includes(o) || o.userData.pooled || o.userData.keep) return;
      o.userData.pooled = true;
      o.visible = false;
      sources.push(o);
    });
  }

  // pick the lights whose reach covers the viewer best and copy them into the pool
  function update(viewer) {
    if (!sources.length) return;
    const scored = [];
    for (const s of sources) {
      if (s.intensity <= 0) continue;
      s.getWorldPosition(wp);
      const d = wp.distanceTo(viewer);
      const reach = s.distance || 12;
      if (d > reach * 1.15) continue;
      scored.push({ s, score: d / reach - Math.min(1, s.intensity / 8) * 0.15, x: wp.x, y: wp.y, z: wp.z });
    }
    scored.sort((a, b) => a.score - b.score);
    for (let i = 0; i < pool.length; i++) {
      const p = pool[i], hit = scored[i];
      if (!hit) { p.intensity = 0; continue; }
      p.position.set(hit.x, hit.y, hit.z);
      p.color.copy(hit.s.color);
      p.intensity = hit.s.intensity;
      p.distance = hit.s.distance;
      p.decay = hit.s.decay;
    }
  }

  return { adopt, update, get count() { return sources.length; } };
}
