// Water you can watch (Eddie's pick "W2"): white foam flecks carried along by the current, rings that
// spread out where water pours in or a grain plops in, on top of the sparkles and lacy shore foam that the
// water surface draws itself (terrain.js). Splashes come from particles.js.
//
// Public API:
//   new WaterFx(sand)   .group goes in the scene; .uniforms.uScale is set with the zoom, .uniforms.uTint with the light
//   ring(x, z, r0)      a ring that spreads out from x,z
//   update(dt)          returns true while anything is showing
import * as THREE from 'three';
import { BLOCK, WATER_PACE } from './sim.js';

const FLECKS = 420, RINGS = 14;

export class WaterFx {
  constructor(sand) {
    this.sand = sand;
    this.group = new THREE.Group();
    // ---- foam flecks: one draw call of soft white dots that ride the water ----
    this.pos = new Float32Array(FLECKS * 3);
    this.vel = new Float32Array(FLECKS * 2);
    this.size = new Float32Array(FLECKS);
    this.alpha = new Float32Array(FLECKS);
    this.life = new Float32Array(FLECKS);
    this.max = new Float32Array(FLECKS);
    this.nAlive = 0; this.next = 0;
    const geo = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    this.aAlpha = new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.aPos); geo.setAttribute('aSize', this.aSize); geo.setAttribute('aAlpha', this.aAlpha);
    this.uniforms = { uScale: { value: 50 }, uTint: { value: new THREE.Color(1, 1, 1) } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false,
      vertexShader: `
        attribute float aSize; attribute float aAlpha; uniform float uScale; varying float vA;
        void main(){ vA = aAlpha; gl_PointSize = max(1.5, aSize * uScale); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform vec3 uTint; varying float vA;
        void main(){
          vec2 d = gl_PointCoord - 0.5; float r = length(d);
          float a = vA * (1.0 - smoothstep(0.25, 0.5, r));
          if (a < 0.01) discard;
          gl_FragColor = vec4(vec3(0.97, 0.99, 1.0) * uTint, a);
          #include <colorspace_fragment>
        }`,
    });
    this.flecks = new THREE.Points(geo, mat);
    this.flecks.frustumCulled = false;
    this.flecks.renderOrder = 3;
    this.group.add(this.flecks);
    // ---- rings: thin white circles that spread and fade ----
    const rgeo = new THREE.RingGeometry(0.86, 1, 40, 1);
    rgeo.rotateX(-Math.PI / 2);
    this.rings = [];
    for (let k = 0; k < RINGS; k++) {
      const m = new THREE.Mesh(rgeo, new THREE.MeshBasicMaterial({ color: 0xf4fbff, transparent: true, opacity: 0, depthWrite: false, fog: false }));
      m.visible = false; m.renderOrder = 3; m.frustumCulled = false;
      m.userData = { t: 0, life: 1, r0: 0.1, r1: 1, x: 0, z: 0 };
      this.group.add(m);
      this.rings.push(m);
    }
    this.ringNext = 0; this.ringsAlive = 0;
    this.pourClock = 0;
    this.wetList = new Int32Array(sand.nb * sand.nb);
    this.tint = this.uniforms.uTint.value;
  }

  ring(x, z, r0 = 0.15, grow = 1.0, life = 1.1, opacity = 0.6) {
    const m = this.rings[this.ringNext];
    this.ringNext = (this.ringNext + 1) % RINGS;
    if (!m.visible) this.ringsAlive++;
    Object.assign(m.userData, { t: 0, life, r0, r1: r0 + grow, x, z, op: opacity });
    m.visible = true;
    m.position.set(x, this.sand.surfaceAt(x, z) + 0.012, z);
    m.scale.setScalar(r0);
    m.material.opacity = 0;
  }

  clear() {
    this.life.fill(0); this.alpha.fill(0); this.nAlive = 0;
    for (const m of this.rings) m.visible = false;
    this.ringsAlive = 0;
    this.sand.pours.length = 0;
    this.aAlpha.needsUpdate = true;
  }

  addFleck(x, z, vx, vz, life) {
    let i = this.next;
    for (let t = 0; t < FLECKS; t++) { if (this.life[i] <= 0) break; i = (i + 1) % FLECKS; }
    if (this.life[i] > 0) return;
    this.next = (i + 1) % FLECKS;
    this.nAlive++;
    this.pos[i * 3] = x; this.pos[i * 3 + 2] = z; this.pos[i * 3 + 1] = this.sand.surfaceAt(x, z) + 0.01;
    this.vel[i * 2] = vx; this.vel[i * 2 + 1] = vz;
    this.size[i] = 0.05 + Math.random() * 0.06;
    this.life[i] = this.max[i] = life;
    this.alpha[i] = 0;
  }

  update(dt) {
    const s = this.sand, n = s.n, dx = s.dx, H = s.size / 2;
    let busy = false;
    // rings where water is being poured (a new one about every 0.18 s, at the newest pour)
    this.pourClock += dt;
    if (s.pours.length) {
      if (this.pourClock > 0.18) {
        const L = s.pours.length;
        this.ring(s.pours[L - 3], s.pours[L - 2], Math.max(0.12, s.pours[L - 1] * 0.5), 0.9 + Math.random() * 0.3, 1.0 + Math.random() * 0.3, 0.6);
        this.pourClock = 0;
        // fresh foam where the water lands
        for (let k = 0; k < 3; k++) {
          const a = Math.random() * 6.283, sp = 0.15 + Math.random() * 0.25;
          this.addFleck(s.pours[L - 3] + Math.cos(a) * 0.15, s.pours[L - 2] + Math.sin(a) * 0.15, Math.cos(a) * sp, Math.sin(a) * sp, 1 + Math.random() * 0.8);
        }
      }
      s.pours.length = 0;
    }
    // new flecks where the water is running, and a few along the shore
    if (s.waterOn && this.nAlive < FLECKS - 8) {
      const nb = s.nb, list = this.wetList;
      let L = 0;
      for (let b = 0; b < nb * nb; b++) if (s.wetBlock[b] && s.wake[b]) list[L++] = b;
      if (L) {
        let made = 0;
        for (let tries = 0; tries < 30 && made < 4; tries++) {
          const b = list[(Math.random() * L) | 0];
          const i = (b % nb) * BLOCK + ((Math.random() * BLOCK) | 0), j = ((b / nb) | 0) * BLOCK + ((Math.random() * BLOCK) | 0);
          if (i >= n || j >= n) continue;
          const k = j * n + i, w = s.w[k];
          if (w < 0.006) continue;
          const sp = Math.hypot(s.vx[k], s.vz[k]) * WATER_PACE;
          const chance = Math.min(0.9, Math.max(0, (sp - 0.12) * 1.4)) + (w < 0.03 ? 0.06 : 0);
          if (Math.random() >= chance) continue;
          this.addFleck((i + Math.random()) * dx - H + (s.ox || 0), (j + Math.random()) * dx - H + (s.oz || 0), 0, 0, 1.0 + Math.random() * 1.2);
          made++;
        }
      }
    }
    // move the flecks with the current
    if (this.nAlive) {
      busy = true;
      const P = this.pos;
      for (let i = 0; i < FLECKS; i++) {
        if (this.life[i] <= 0) continue;
        let l = (this.life[i] -= dt);
        const i3 = i * 3;
        let x = P[i3], z = P[i3 + 2];
        const w = s.inside(x, z) ? s.sample(s.w, x, z) : 0;
        if (w < 0.004) l = this.life[i] = Math.min(l, 0.15);   // ran aground: fade out quickly
        if (l <= 0) { this.life[i] = 0; this.alpha[i] = 0; this.nAlive--; continue; }
        const ux = s.sample(s.vx, x, z) * WATER_PACE, uz = s.sample(s.vz, x, z) * WATER_PACE;
        // eased toward the local current, with a little wobble of its own
        const e = Math.min(1, dt * 3);
        this.vel[i * 2] += (ux - this.vel[i * 2]) * e; this.vel[i * 2 + 1] += (uz - this.vel[i * 2 + 1]) * e;
        x += this.vel[i * 2] * dt; z += this.vel[i * 2 + 1] * dt;
        P[i3] = x; P[i3 + 2] = z;
        P[i3 + 1] = s.inside(x, z) ? s.surfaceAt(x, z) + 0.01 : P[i3 + 1];
        const age = this.max[i] - l;
        this.alpha[i] = 0.85 * Math.min(1, age * 6) * Math.min(1, l * 2.5);
      }
      this.aPos.needsUpdate = this.aAlpha.needsUpdate = this.aSize.needsUpdate = true;
    }
    // spread and fade the rings
    if (this.ringsAlive) {
      busy = true;
      for (const m of this.rings) {
        if (!m.visible) continue;
        const u = m.userData;
        u.t += dt;
        const k = u.t / u.life;
        if (k >= 1) { m.visible = false; this.ringsAlive--; continue; }
        const ease = 1 - (1 - k) * (1 - k);
        m.scale.setScalar(u.r0 + (u.r1 - u.r0) * ease);
        m.position.y = s.surfaceAt(u.x, u.z) + 0.012;
        m.material.opacity = u.op * Math.min(1, k * 8) * (1 - k);
        m.material.color.setRGB(0.96 * this.tint.r, 0.98 * this.tint.g, this.tint.b);
      }
    }
    return busy;
  }
}
