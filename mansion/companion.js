// The black cat that keeps the ghost company: it sits while we stand still and trots after us
// along the path we floated (so it goes round corners and up stairs instead of through walls).
// Meshy can only rig two-legged characters, so the trot is done in the vertex shader:
// diagonal leg pairs swing in turn, paws lift, the body bobs.
import * as THREE from 'three';

function gait(mesh, uniforms) {
  const g = mesh.geometry;
  g.computeBoundingBox();
  const { min, max } = g.boundingBox;
  const H = max.y - min.y, L = max.z - min.z;
  mesh.material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, {
      uMin: { value: min }, uMax: { value: max }, uH: { value: H }, uL: { value: L },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uPhase, uSpeed; uniform vec3 uMin, uMax; uniform float uH, uL;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float hy = (transformed.y - uMin.y) / uH;               // 0 paws .. 1 ears
        float legTop = 0.46;
        float inLeg = 1.0 - smoothstep(legTop - 0.08, legTop, hy);
        float fromHip = clamp((legTop - hy) / legTop, 0.0, 1.0);
        float front = step((uMin.z + uMax.z) * 0.5, transformed.z);
        float left = step(0.0, transformed.x);
        // diagonal pairs: front-left with back-right, front-right with back-left
        float pair = abs(front - left);
        float ph = uPhase + pair * 3.14159;
        // a longer stride, and the paw lifts only while it swings forward
        transformed.z += inLeg * fromHip * sin(ph) * uL * 0.2 * uSpeed;
        transformed.y += inLeg * fromHip * max(0.0, cos(ph)) * uH * 0.1 * uSpeed;
        // a little roll of the spine and a bob through the whole body
        transformed.y += (1.0 - inLeg) * abs(sin(uPhase)) * uH * 0.035 * uSpeed;
        transformed.x += (1.0 - inLeg) * sin(uPhase) * uH * 0.015 * uSpeed;   // the weight shifts side to side
      `);
  };
  mesh.material.needsUpdate = true;
}

function prepare(scene, height) {
  const box = new THREE.Box3().setFromObject(scene);
  scene.scale.setScalar(height / (box.max.y - box.min.y));
  box.setFromObject(scene);
  scene.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
  const holder = new THREE.Group();
  holder.add(scene);
  return holder;
}

// groundAt(x, z, y) -> the height a paw stands on there (stair treads, not the smooth ramp the ghost
// floats along), or null to follow the ghost's floor
export function createCat(loader, groundAt = null) {
  const group = new THREE.Group();
  const uniforms = { uPhase: { value: 0 }, uSpeed: { value: 0 } };
  let sitting = null, walking = null;
  loader.loadAsync('./assets/props/cat-sit.glb').then((g) => { sitting = prepare(g.scene, 0.42); group.add(sitting); }).catch(() => {});
  loader.loadAsync('./assets/props/cat-walk.glb').then((g) => {
    walking = prepare(g.scene, 0.34);
    walking.traverse((o) => { if (o.isMesh) gait(o, uniforms); });
    walking.visible = false;
    group.add(walking);
  }).catch(() => {});
  // green eye-shine so the cat reads in the dark
  const eyes = new THREE.PointLight(0x9dff7a, 0.25, 1.2, 2);
  eyes.position.set(0, 0.32, 0.18);
  group.add(eyes);

  const trail = [];        // breadcrumbs of where the ghost has been
  const pos = new THREE.Vector3();
  let speed = 0, idle = 0, facing = 0, placed = false;

  return {
    group,
    // jump straight to the ghost's side (entering a room, coming through the door)
    reset(at, floor) {
      trail.length = 0;
      pos.set(at.x - 0.8, floor, at.z + 0.6);
      placed = true;
    },
    update(dt, t, ghostPos, floor) {
      if (!placed) { this.reset(ghostPos, floor); }
      const last = trail[trail.length - 1];
      if (!last || last.distanceTo(ghostPos) > 0.25) trail.push(new THREE.Vector3(ghostPos.x, floor, ghostPos.z));
      if (trail.length > 200) trail.shift();
      // aim for the breadcrumb about 1.3 m behind the ghost along its path
      let target = trail[0] || pos, acc = 0;
      for (let i = trail.length - 1; i > 0; i--) {
        acc += trail[i].distanceTo(trail[i - 1]);
        if (acc > 1.0) { target = trail[i - 1]; break; }
      }
      // walk a little to the ghost's left so we never hide behind its cloak
      const along = new THREE.Vector3(ghostPos.x - target.x, 0, ghostPos.z - target.z);
      const side = along.lengthSq() > 1e-4 ? new THREE.Vector3(-along.z, 0, along.x).normalize().multiplyScalar(0.65) : new THREE.Vector3(-0.65, 0, 0);
      const goal = new THREE.Vector3(target.x, 0, target.z).add(side);
      const to = new THREE.Vector3(goal.x - pos.x, 0, goal.z - pos.z);
      const dist = to.length();
      const want = dist > 0.15 ? Math.min(4.2, dist * 2.2) : 0;
      speed += (want - speed) * Math.min(1, dt * 5);
      let moved = 0;
      if (speed > 0.02 && dist > 1e-4) {
        moved = Math.min(dist, speed * dt);
        pos.addScaledVector(to.normalize(), moved);
        const heading = Math.atan2(to.x, to.z);
        facing += Math.atan2(Math.sin(heading - facing), Math.cos(heading - facing)) * Math.min(1, dt * 8);
      }
      // on stairs the paws land on each tread: a quick hop up or down to the next step, never sunk
      // into the step edges as on the ghost's smooth ramp
      const g = groundAt ? groundAt(pos.x, pos.z, pos.y) : null;
      if (g != null) pos.y += (g - pos.y) * Math.min(1, dt * 16);
      else pos.y += (target.y - pos.y) * Math.min(1, dt * 6);
      // drop the breadcrumbs we have already passed
      while (trail.length > 2 && trail[0].distanceTo(pos) < 0.3) trail.shift();
      const moving = speed > 0.25;
      idle = moving ? 0 : idle + dt;
      if (walking) walking.visible = moving || idle < 0.6;
      if (sitting) sitting.visible = !(walking && walking.visible);
      uniforms.uSpeed.value = Math.min(1, speed / 2.5);
      // the legs cycle with the ground covered, so the paws never skate: one stride per 0.32 m
      uniforms.uPhase.value += (moved / 0.32) * Math.PI;
      group.position.copy(pos);
      group.rotation.y = facing;
    },
  };
}
