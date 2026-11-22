// The black cat that keeps the ghost company. It follows the path we floated (so it goes round
// corners and up stairs instead of through walls) and plays real skeletal animations: the Meshy cat
// was rigged in Blender for this project (spine, neck, head, four-bone tail, IK legs) and given
// four clips, baked into assets/props/cat-rig.glb:
//   walk  lateral-sequence walk, 1 s a cycle, ~0.18 m a cycle at this size
//   trot  diagonal trot, 0.58 s a cycle, ~0.33 m a cycle
//   idle  standing: breathing, a slow look round, a lazy tail
//   sit   haunches down, tail wrapped round, the tip flicking
// The clips run at the speed of the ground covered, so the paws do not skate, and cross-fade as
// the cat speeds up, slows down, stands and sits; sitting, it turns its head to watch the ghost.
import * as THREE from 'three';

const WALK_M = 0.18, TROT_M = 0.33, TROT_S = 14 / 24;   // metres a cycle, trot cycle length in s

function prepare(scene, height) {
  const box = new THREE.Box3().setFromObject(scene);
  scene.scale.setScalar(height / (box.max.y - box.min.y));
  box.setFromObject(scene);
  scene.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
  const holder = new THREE.Group();
  holder.add(scene);
  return holder;
}

export function createCat(loader, groundAt = null) {
  const group = new THREE.Group();
  let mixer = null, clips = {}, current = null, neck = null, lookYaw = 0;
  loader.loadAsync('./assets/props/cat-rig.glb').then((g) => {
    g.scene.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } if (o.isBone && o.name === 'neck') neck = o; });
    group.add(prepare(g.scene, 0.34));
    mixer = new THREE.AnimationMixer(g.scene);
    for (const c of g.animations) clips[c.name] = mixer.clipAction(c);
    play('idle', 0);
  }).catch((e) => console.error('cat could not load', e));
  // cross-fade to another clip; the same clip only changes speed
  function play(name, fade = 0.35) {
    const a = clips[name];
    if (!a || a === current) return;
    a.reset().setEffectiveWeight(1).play();
    if (current) current.crossFadeTo(a, fade, false); else a.fadeIn(fade);
    current = a;
  }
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
      const moving = speed > 0.12;
      idle = moving ? 0 : idle + dt;
      // pick the clip from the pace, and run it at the speed of the ground covered
      const v = moved / Math.max(dt, 1e-4);
      if (moving && v > 0.45) { play('trot', 0.25); if (current) current.timeScale = THREE.MathUtils.clamp(v * TROT_S / TROT_M, 0.8, 3.6); }
      else if (moving) { play('walk', 0.3); if (current) current.timeScale = THREE.MathUtils.clamp(v / WALK_M, 0.6, 2.4); }
      else if (idle < 1.2) { play('idle', 0.4); if (current) current.timeScale = 1; }
      else { play('sit', 0.6); if (current) current.timeScale = 1; }
      if (mixer) mixer.update(dt);
      // standing or sitting, the cat turns its head to keep an eye on the ghost
      if (neck) {
        const toGhost = Math.atan2(ghostPos.x - pos.x, ghostPos.z - pos.z);
        const want = moving ? 0 : THREE.MathUtils.clamp(Math.atan2(Math.sin(toGhost - facing), Math.cos(toGhost - facing)), -0.9, 0.9);
        lookYaw += (want - lookYaw) * Math.min(1, dt * 3);
        neck.rotateZ(lookYaw * 0.7);
      }
      group.position.copy(pos);
      group.rotation.y = facing;
    },
  };
}
