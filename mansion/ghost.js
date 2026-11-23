// The ghost the player steers (same model inside and outside), its input and its
// third-person walker.
import * as THREE from 'three';

// Bends the lower cloak in the vertex shader: waves run down the cloth, the tails trail
// behind while gliding and swing sideways on turns. The hood stays still.
// A hold point (in the mesh's own space) stays rigid: the lantern in Kiro's hand must not wave.
function clothify(mesh, uniforms, hold = null) {
  const g = mesh.geometry;
  g.computeBoundingBox();
  const { min, max } = g.boundingBox;
  mesh.material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, {
      uTop: { value: max.y }, uBottom: { value: min.y }, uHeight: { value: max.y - min.y },
      uHold: { value: hold ? hold.p : new THREE.Vector3(1e6, 1e6, 1e6) }, uHoldR: { value: hold ? hold.r : 1 },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uTime, uSpeed, uTurn, uTop, uBottom, uHeight, uHoldR;
        uniform vec3 uHold;
        varying float vCloth;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float h = clamp((uTop - transformed.y) / (uTop - uBottom), 0.0, 1.0);
        float w = smoothstep(0.22, 1.0, h) * smoothstep(uHoldR * 0.6, uHoldR * 2.6, distance(transformed, uHold));   // a wide, soft hand-off: a narrow one tore the cloth by the lantern
        float w2 = w * w;
        vCloth = w;
        float A = uHeight;
        float phase = uTime * (2.4 + uSpeed * 3.5) - h * 7.0;
        float ripple = sin(phase + transformed.x / A * 6.0) * (0.055 + 0.05 * uSpeed)
                     + sin(phase * 0.63 + transformed.z / A * 9.0 + 1.3) * (0.03 + 0.03 * uSpeed);
        transformed.x += A * (ripple * w * (1.0 + uSpeed) + uTurn * 0.09 * w2);
        transformed.z += A * (cos(phase * 0.8 + transformed.x / A * 5.0) * 0.045 * w
                              - uSpeed * 0.34 * w2);
        transformed.y += A * (uSpeed * 0.10 * w2 + sin(phase * 1.3) * 0.015 * w);
      `);
    // the inside of the shell, seen where the hem lifts, is plain cloth: the outer texture stretched
    // across it read as stripes
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying float vCloth;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float clothFix = 0.0;
        if (!gl_FrontFacing) diffuseColor.rgb = vec3(0.80, 0.78, 0.82);
        // the texture is a patchwork atlas with black gaps between the islands; where the cloth moves,
        // those gaps bled through its edges as dark scribbles, so dark texels there become plain cloth
        else if (vCloth > 0.02) {
          vec3 c = diffuseColor.rgb;
          float lum = dot(c, vec3(0.299, 0.587, 0.114));
          // black gaps, and the brown hem patches (red and green above blue); purple (blue above
          // green) is the scarf and the hat, and stays
          float gap = smoothstep(0.08, 0.03, lum);
          float brown = smoothstep(0.02, 0.08, min(c.r, c.g) - c.b) * smoothstep(0.85, 0.6, lum);
          clothFix = max(gap, brown) * smoothstep(0.02, 0.2, vCloth);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.83, 0.87), clothFix);
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (!gl_FrontFacing) totalEmissiveRadiance = vec3(0.05);
        else totalEmissiveRadiance = mix(totalEmissiveRadiance, emissive * vec3(0.86, 0.83, 0.87), clothFix);`);
  };
  mesh.material.needsUpdate = true;
}

export function createGhost(loader, { height = 1.35 } = {}) {
  const group = new THREE.Group();
  const cloth = { uTime: { value: 0 }, uSpeed: { value: 0 }, uTurn: { value: 0 } };
  let body = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.7, 6, 16), new THREE.MeshStandardMaterial({ color: 0xe9e2d4, roughness: 0.9 }));
  body.position.y = 0.7;
  group.add(body);
  // the player is Kiro's own ghost in a witch's hat; its brass lantern burns violet
  const lantern = new THREE.PointLight(0xd2b0ff, 3.4, 7, 1.6);
  lantern.position.set(-0.27, 0.3, 0.39);   // inside the brass lantern Kiro holds (measured from the model)
  group.add(lantern);

  loader.loadAsync('./assets/kiro.glb').then((gltf) => {
    const m = gltf.scene;
    const bb = new THREE.Box3().setFromObject(m);
    m.scale.setScalar(height / (bb.max.y - bb.min.y));
    bb.setFromObject(m);
    m.position.y -= bb.min.y;
    m.position.x -= (bb.min.x + bb.max.x) / 2;
    m.position.z -= (bb.min.z + bb.max.z) / 2;
    m.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.material.metalness = 0;
      o.material.roughness = 0.85;
      o.material.emissive = new THREE.Color(0xffffff);
      o.material.emissiveMap = o.material.map;
      o.material.emissiveIntensity = 0.12;
      // the model is a hollow shell: when the hem lifts, draw its inside too instead of a hole
      o.material.side = THREE.DoubleSide;
      // the lantern hangs where the light sits; find that point in this mesh's own space
      m.updateMatrixWorld(true);
      const inv = new THREE.Matrix4().copy(o.matrixWorld).invert();
      const hold = lantern.position.clone().applyMatrix4(inv);
      const scale = new THREE.Vector3().setFromMatrixScale(o.matrixWorld).x;
      clothify(o, cloth, { p: hold, r: 0.3 / scale });
    });
    group.remove(body);
    body = m;
    group.add(body);
  }).catch(() => {});

  return {
    group, cloth, lantern,
    update(t, speed, turn) {
      cloth.uTime.value = t;
      cloth.uSpeed.value = speed;
      cloth.uTurn.value = turn;
      body.rotation.z = Math.sin(t * 1.7) * 0.015 - turn * 0.02;
      body.rotation.x = speed * 0.06;
      lantern.intensity = lantern.userData.base ?? 3.0;
      lantern.intensity += Math.sin(t * 13) * 0.15 + Math.sin(t * 7.1) * 0.2;
    },
  };
}

// Keyboard + drag-to-look, shared by every walker. Only the active walker reads it.
export class Input {
  constructor(el) {
    this.keys = new Set();
    this.look = [0, 0];
    this.enabled = false;
    const keyNames = ['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift'];
    addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      if (this.enabled && keyNames.includes(k)) { this.keys.add(k); e.preventDefault(); }
    });
    addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    addEventListener('blur', () => this.keys.clear());
    let drag = null;
    el.addEventListener('pointerdown', (e) => { if (this.enabled) drag = [e.clientX, e.clientY]; });
    addEventListener('pointerup', () => { drag = null; });
    addEventListener('pointermove', (e) => {
      if (!this.enabled || !drag) return;
      this.look[0] += e.clientX - drag[0];
      this.look[1] += e.clientY - drag[1];
      drag = [e.clientX, e.clientY];
    });
  }
  has(...k) { return k.some((x) => this.keys.has(x)); }
  takeLook() { const l = this.look; this.look = [0, 0]; return l; }
  setEnabled(v) { this.enabled = v; if (!v) this.keys.clear(); }
}

const RADIUS = 0.28;

export class Walker {
  // canStand(x, z, y) -> bool; floorAt(x, z, y) -> floor height there; ceilAt(x, z, y) -> number | null
  constructor({ camera, ghost, input, canStand, floorAt, ceilAt = () => null, colliders = [], distance = 3.2, hover = 0.28 }) {
    Object.assign(this, { camera, ghost, input, canStand, floorAt, ceilAt, colliders, distance, hover });
    this.pos = new THREE.Vector3();
    this.floor = 0;
    this.yaw = 0;
    this.pitch = 0.2;
    this.facing = 0;
    this.speed = 0;
    this.turn = 0;
    this.ray = new THREE.Raycaster();
    this.seat = null;      // { x, z, y, facing } while sitting
  }

  // sit on a chair: the ghost settles onto the seat facing the table; any move key stands it up
  // again where it stood before
  sit(seat) { this.seat = seat; this.standAt = this.pos.clone(); this.speed = 0; }
  stand() { if (!this.seat) return; this.pos.copy(this.standAt); this.seat = null; }

  place(x, z, floor, yaw) {
    this.pos.set(x, 0, z);
    this.floor = floor;
    this.yaw = yaw;
    this.facing = yaw;
    this.speed = 0;
    const back = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    this.camera.position.set(x, floor + 2.1, z).addScaledVector(back, this.distance);
    this.snap = true;
  }

  fits(x, z) {
    for (const [dx, dz] of [[RADIUS, 0], [-RADIUS, 0], [0, RADIUS], [0, -RADIUS], [0, 0]]) {
      if (!this.canStand(x + dx, z + dz, this.floor)) return false;
    }
    return true;
  }

  update(dt, t) {
    const inp = this.input;
    const [lx, ly] = inp.takeLook();
    this.yaw -= lx * 0.005;
    this.pitch = THREE.MathUtils.clamp(this.pitch + ly * 0.004, -0.35, 0.9);

    let f = (inp.has('w', 'arrowup') ? 1 : 0) - (inp.has('s', 'arrowdown') ? 1 : 0);
    let s = (inp.has('d', 'arrowright') ? 1 : 0) - (inp.has('a', 'arrowleft') ? 1 : 0);
    if (this.seat) {
      if (f || s) { this.stand(); f = s = 0; }
      else {
        this.pos.x = this.seat.x; this.pos.z = this.seat.z;
        const dA = Math.atan2(Math.sin(this.seat.facing - this.facing), Math.cos(this.seat.facing - this.facing));
        this.facing += dA * Math.min(1, dt * 8);
      }
    }
    if (f || s) {
      const step = (inp.has('shift') ? 5.5 : 2.8) * dt;
      const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
      const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
      const mv = fwd.multiplyScalar(f).add(right.multiplyScalar(s)).normalize().multiplyScalar(step);
      const nx = this.pos.x + mv.x, nz = this.pos.z + mv.z;
      // if the ghost already stands somewhere it does not fit (an edge, a lagging floor on a ramp),
      // let it move anywhere that can hold its centre, so it can never get wedged
      const wedged = !this.fits(this.pos.x, this.pos.z);
      if (this.fits(nx, nz) || (wedged && this.canStand(nx, nz, this.floor))) { this.pos.x = nx; this.pos.z = nz; }
      else if (this.fits(nx, this.pos.z)) this.pos.x = nx;
      else if (this.fits(this.pos.x, nz)) this.pos.z = nz;
      const target = Math.atan2(-mv.x, -mv.z);
      const dA = Math.atan2(Math.sin(target - this.facing), Math.cos(target - this.facing));
      this.facing += dA * Math.min(1, dt * 10);
    }
    const moving = f || s ? (inp.has('shift') ? 1 : 0.6) : 0;
    this.speed += (moving - this.speed) * Math.min(1, dt * 4);
    const prev = this.prevFacing ?? this.facing;
    const turnRate = Math.atan2(Math.sin(this.facing - prev), Math.cos(this.facing - prev)) / Math.max(dt, 1e-3);
    this.prevFacing = this.facing;
    this.turn += (THREE.MathUtils.clamp(turnRate, -4, 4) - this.turn) * Math.min(1, dt * 6);

    const fy = this.floorAt(this.pos.x, this.pos.z, this.floor);
    if (fy != null) this.floor += (fy - this.floor) * Math.min(1, dt * 12);

    const g = this.ghost;
    this.lift = this.lift ?? this.hover;
    this.lift += ((this.seat ? this.seat.y : this.hover) - this.lift) * Math.min(1, dt * 8);   // ease down onto the seat
    g.group.position.set(this.pos.x, this.floor + this.lift + Math.sin(t * 2.2) * (this.seat ? 0.015 : 0.06), this.pos.z);
    g.group.rotation.y = this.facing + Math.PI;
    g.update(t, this.speed, this.turn);

    // third-person camera that slides in front of walls instead of through them
    const head = new THREE.Vector3(this.pos.x, this.floor + 1.35, this.pos.z);
    const back = new THREE.Vector3(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
    let dist = this.distance;
    if (this.colliders.length) {
      this.ray.set(head, back);
      this.ray.far = dist;
      const hit = this.ray.intersectObjects(this.colliders, false)[0];
      if (hit) dist = Math.max(0.6, hit.distance - 0.25);
    }
    const camPos = head.clone().addScaledVector(back, dist);
    const ceil = this.ceilAt(this.pos.x, this.pos.z, this.floor);
    if (ceil != null) camPos.y = Math.min(camPos.y, ceil - 0.2);
    camPos.y = Math.max(camPos.y, this.floor + 0.3);
    this.camera.position.lerp(camPos, this.snap ? 1 : 1 - Math.pow(0.0005, dt));
    this.snap = false;
    this.camera.lookAt(head);
  }
}
