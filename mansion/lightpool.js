// A fixed pool of point lights shared by a whole scene.
// Three.js shades every pixel against every visible light, so seventy lamps, candles and glows
// cost seventy lights everywhere. Instead the scene's own point lights are hidden and act only as
// descriptions; each frame the pool copies the few that matter most near the viewer. The number of
// visible lights never changes, so shaders are compiled once.
// Lights fade in and out of the pool instead of switching, so walking past them never makes the
// walls flicker: a light that drops out of the nearest set keeps its slot while it dims to nothing.
import * as THREE from 'three';

export function createLightPool(scene, size = 10) {
  const sources = [];
  const pool = Array.from({ length: size }, () => {
    const l = new THREE.PointLight(0xffffff, 0, 1, 2);
    scene.add(l);
    return l;
  });
  const wp = new THREE.Vector3();
  const weight = new Map();     // source -> 0..1, how far it has faded in
  let last = performance.now();

  // hide every point light currently in the scene (except the pool itself) and remember it
  function adopt() {
    scene.traverse((o) => {
      if (!o.isPointLight || pool.includes(o) || o.userData.pooled || o.userData.keep) return;
      o.userData.pooled = true;
      o.visible = false;
      sources.push(o);
    });
  }

  // pick the lights whose reach covers the viewer best, fade them in, fade the rest out. With a
  // storey band [y0, y1], lights on other floors are skipped: there are no shadows, so a lamp just
  // under the floor would otherwise light the room above through it.
  function update(viewer, band) {
    const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (!sources.length) return;
    const scored = [];
    for (const s of sources) {
      if (s.intensity <= 0) continue;
      s.getWorldPosition(wp);
      if (band && (wp.y < band[0] || wp.y > band[1])) continue;
      const d = wp.distanceTo(viewer);
      const reach = s.distance || 12;
      if (d > reach * 1.15) continue;
      scored.push({ s, score: d / reach - Math.min(1, s.intensity / 8) * 0.15 });
    }
    scored.sort((a, b) => a.score - b.score);
    // two slots stay free for lights that are fading out
    const wanted = new Set(scored.slice(0, size - 2).map((x) => x.s));
    const step = dt * 3;   // about a third of a second to fade fully
    for (const s of wanted) weight.set(s, Math.min(1, (weight.get(s) ?? 0) + step));
    for (const [s, w] of weight) {
      if (wanted.has(s)) continue;
      if (w - step <= 0) weight.delete(s); else weight.set(s, w - step);
    }
    const lit = [...weight.entries()].sort((a, b) => b[1] - a[1]).slice(0, size);
    for (let i = 0; i < pool.length; i++) {
      const p = pool[i], hit = lit[i];
      if (!hit) { p.intensity = 0; continue; }
      const [s, w] = hit;
      s.getWorldPosition(wp);
      p.position.copy(wp);
      p.color.copy(s.color);
      p.intensity = s.intensity * w;
      p.distance = s.distance;
      p.decay = s.decay;
    }
  }

  return { adopt, update, get count() { return sources.length; } };
}
