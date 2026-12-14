// The rotating amber beacon on top of every machine: a real rotating-mirror light. An amber glass dome with a bulb
// and a parabolic reflector turning inside it, a soft beam that sweeps round, a warm glow that swells each time
// the beam swings toward the camera, and a soft amber pool of light sweeping across the sand around the machine.
//
// Photosensitive safety (hard rule, toddlers): one reflector turning at 1.2 revolutions per second gives 1.2 soft
// pulses per second toward the viewer (well under 3 per second), every change is smooth (no on/off flashing),
// the glow sprite stays small and the ground pool is dim and only a few units across.
//
// API:
//   const b = new Beacon({ dotTexture, scale = 1, drop = 2.0, ground = null })
//     dotTexture  soft round sprite texture (particles.dotTexture)
//     scale       size of the whole lamp (1 = sized for the excavator roof)
//     drop        height of the lamp's base above the ground, in world units (for the light pool)
//     ground      optional (x, z) => ground height, so the light pool sits on the sand under bumps and dips
//   b.group                 Object3D to parent on a roof; origin at the base of the light
//   b.update(dt, time, on)  on 0..1; returns true while the beacon is lit or fading
//   b.setGround(fn), b.drop
// Also exported: mergeColored(list) (merge pieces carrying a per-piece colour into one vertex-coloured geometry).
import * as THREE from 'three';
import { toon, addOutlineNormals, outlineMaterial } from './toon.js';

const SPIN_HZ = 1.2;
const TAU = Math.PI * 2;
const CAM_X = Math.SQRT1_2, CAM_Z = Math.SQRT1_2; // horizontal direction from the scene toward the camera (+x, +z)
const BULB_Y = 0.118;

// ---------- vertex-coloured merging (shared with vehicles.js) ----------
// list: [{ geo, matrix, color (THREE.Color, hex, or 'vertex' to keep the piece's own colour attribute) }]
export function mergeColored(list, withColor = true) {
  let count = 0;
  const prepared = list.map(({ geo, matrix }) => {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    if (matrix) g.applyMatrix4(matrix);
    count += g.attributes.position.count;
    return g;
  });
  const pos = new Float32Array(count * 3), nrm = new Float32Array(count * 3);
  const col = withColor ? new Float32Array(count * 3) : null;
  const uv = new Float32Array(count * 2);
  const c = new THREE.Color();
  let o = 0;
  prepared.forEach((g, n) => {
    const k = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3);
    nrm.set(g.attributes.normal.array, o * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
    if (col) {
      const src = list[n].color;
      if (src === 'vertex' && g.attributes.color) col.set(g.attributes.color.array, o * 3);
      else {
        if (src && src.isColor) c.copy(src); else c.set(src === 'vertex' || src == null ? 0xffffff : src);
        for (let i = 0; i < k; i++) { col[(o + i) * 3] = c.r; col[(o + i) * 3 + 1] = c.g; col[(o + i) * 3 + 2] = c.b; }
      }
    }
    o += k;
    g.dispose();
  });
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (col) out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}

const M = new THREE.Matrix4();
const at = (x = 0, y = 0, z = 0) => M.clone().makeTranslation(x, y, z);

// ---------- shared pieces, built once ----------
let S = null;
function shared() {
  if (S) return S;
  S = {};
  // the foot: a dark round base with a bright chrome ring and a little gasket
  const foot = [
    { geo: new THREE.CylinderGeometry(0.09, 0.1, 0.04, 20), matrix: at(0, 0.02, 0), color: 0x2f3237 },
    { geo: new THREE.CylinderGeometry(0.086, 0.086, 0.016, 20), matrix: at(0, 0.048, 0), color: 0xd7dce3 },
    { geo: new THREE.CylinderGeometry(0.081, 0.084, 0.012, 20), matrix: at(0, 0.062, 0), color: 0x3a3e45 },
  ];
  S.footGeo = mergeColored(foot);
  S.footMat = toon(0xffffff, { vertexColors: true });
  // the amber dome: a straight-sided lens with a rounded top
  const prof = [[0.079, 0.062], [0.079, 0.13], [0.076, 0.158], [0.066, 0.186], [0.049, 0.206], [0.026, 0.218], [0.0, 0.221]]
    .map(([r, y]) => new THREE.Vector2(r, y));
  S.domeGeo = new THREE.LatheGeometry(prof, 22);
  // outline hull of foot + dome, one draw call
  const ol = mergeColored([{ geo: S.footGeo }, { geo: S.domeGeo }], false);
  S.outlineGeo = addOutlineNormals(ol);
  // rotor: chrome parabolic reflector, bulb, and the spindle (vertex colours, unlit)
  const refl = new THREE.SphereGeometry(0.056, 14, 8, 0, TAU, 0, Math.PI / 2).rotateX(-Math.PI / 2).scale(1, 1.05, 0.7);
  S.rotorGeo = mergeColored([
    { geo: refl, matrix: at(0, BULB_Y, 0.004), color: new THREE.Color(1.0, 0.86, 0.55) },
    { geo: new THREE.SphereGeometry(0.021, 10, 8), matrix: at(0, BULB_Y, 0.012), color: new THREE.Color(1.0, 1.0, 0.9) },
    { geo: new THREE.CylinderGeometry(0.008, 0.012, 0.06, 6), matrix: at(0, 0.085, -0.01), color: new THREE.Color(0.35, 0.33, 0.3) },
  ]);
  // the beam: an open cone along +z with a 0..1 coordinate along its length
  const L = 1.35, R0 = 0.035, R1 = 0.36, rs = 18, ls = 8;
  const bp = [], bn = [], bt = [], bi = [];
  for (let j = 0; j <= ls; j++) {
    const t = j / ls, r = R0 + (R1 - R0) * t, z = 0.02 + L * t;
    for (let i = 0; i <= rs; i++) {
      const a = i / rs * TAU, ca = Math.cos(a), sa = Math.sin(a);
      bp.push(ca * r, sa * r, z);
      const k = (R1 - R0) / L; const nl = Math.hypot(1, k);
      bn.push(ca / nl, sa / nl, -k / nl);
      bt.push(t);
    }
  }
  for (let j = 0; j < ls; j++) for (let i = 0; i < rs; i++) {
    const a = j * (rs + 1) + i, b = a + rs + 1;
    bi.push(a, b, a + 1, b, b + 1, a + 1);
  }
  S.beamGeo = new THREE.BufferGeometry();
  S.beamGeo.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3));
  S.beamGeo.setAttribute('normal', new THREE.Float32BufferAttribute(bn, 3));
  S.beamGeo.setAttribute('aT', new THREE.Float32BufferAttribute(bt, 1));
  S.beamGeo.setIndex(bi);
  S.beamGeo.computeBoundingSphere();
  // the light pool on the ground: a flat soft quad
  S.poolGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  return S;
}

const BEAM_VS = `
attribute float aT;
varying float vT;
varying float vEdge;
void main() {
  vT = aT;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vec3 n = normalize(normalMatrix * normal);
  vec3 v = projectionMatrix[2][3] == 0.0 ? vec3(0.0, 0.0, 1.0) : normalize(-mv.xyz);
  vEdge = abs(dot(n, v));
  gl_Position = projectionMatrix * mv;
}`;
const BEAM_FS = `
uniform vec3 uColor;
uniform float uI;
varying float vT;
varying float vEdge;
void main() {
  float along = pow(1.0 - vT, 1.7) * smoothstep(0.0, 0.12, vT);
  float a = uI * along * pow(vEdge, 1.6);
  gl_FragColor = vec4(uColor, a);
}`;

export class Beacon {
  constructor({ dotTexture, scale = 1, drop = 2.0, ground = null } = {}) {
    const s = shared();
    this.drop = drop;
    this.scale = scale;
    this.ground = ground;
    this.level = 0;
    this.angle = Math.random() * TAU;
    this.lit = true; // force the first update to settle the off look
    const g = this.group = new THREE.Group();
    g.scale.setScalar(scale);

    const foot = new THREE.Mesh(s.footGeo, s.footMat);
    foot.castShadow = true;
    g.add(foot);
    const ol = new THREE.Mesh(s.outlineGeo, outlineMaterial(0.012));
    ol.renderOrder = -1;
    g.add(ol);

    this.rotor = new THREE.Group();
    g.add(this.rotor);
    this.rotorMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    this.rotor.add(new THREE.Mesh(s.rotorGeo, this.rotorMat));
    this.beamMat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(1.0, 0.6, 0.16) }, uI: { value: 0 } },
      vertexShader: BEAM_VS, fragmentShader: BEAM_FS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.beam = new THREE.Mesh(s.beamGeo, this.beamMat);
    this.beam.position.y = BULB_Y;
    this.beam.rotation.x = 0.09; // a touch downward, like a real lamp mounted on a roof
    this.beam.renderOrder = 3;
    this.beam.frustumCulled = false;
    this.rotor.add(this.beam);

    this.domeMat = new THREE.MeshBasicMaterial({ color: 0x8a5a1a, transparent: true, opacity: 0.62, depthWrite: false });
    this.dome = new THREE.Mesh(s.domeGeo, this.domeMat);
    this.dome.renderOrder = 2;
    g.add(this.dome);

    this.glowMat = new THREE.SpriteMaterial({ map: dotTexture || null, color: 0xffa531, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    this.glow = new THREE.Sprite(this.glowMat);
    this.glow.position.y = BULB_Y + 0.01;
    this.glow.renderOrder = 4;
    g.add(this.glow);

    this.poolPivot = new THREE.Group();
    g.add(this.poolPivot);
    this.poolMat = new THREE.MeshBasicMaterial({ map: dotTexture || null, color: 0xff9a2e, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.pool = new THREE.Mesh(s.poolGeo, this.poolMat);
    this.pool.renderOrder = 1;
    this.pool.frustumCulled = false;
    this.poolPivot.add(this.pool);
    this.layoutPool();
    this.show(false);
  }

  setGround(fn) { this.ground = fn; }

  layoutPool() {
    const k = 1 / this.scale;
    const dist = Math.max(1.3, Math.min(2.3, this.drop * 0.95));
    this.poolDist = dist;
    this.pool.position.set(0, (-this.drop + 0.05) * k, dist * k);
    this.pool.scale.set(1.7 * k, 1, 2.6 * k);
  }

  show(v) {
    this.beam.visible = v; this.glow.visible = v; this.pool.visible = v;
  }

  update(dt, time, on = 1) {
    on = on > 1 ? 1 : on < 0 ? 0 : on;
    this.level += (on - this.level) * Math.min(1, dt * 4);
    const L = this.level;
    if (L < 0.003 && on <= 0) {
      if (this.lit) {
        this.lit = false;
        this.level = 0;
        this.show(false);
        this.domeMat.color.setRGB(0.54, 0.35, 0.1);
        this.domeMat.opacity = 0.7;
        this.rotorMat.color.setRGB(0.42, 0.4, 0.38);
      }
      return false;
    }
    if (!this.lit) { this.lit = true; this.show(true); }
    // the motor spins up and down with the power
    const spin = Math.min(1, L * 1.4);
    this.angle = (this.angle + dt * TAU * SPIN_HZ * spin) % TAU;
    this.rotor.rotation.y = this.angle;
    this.poolPivot.rotation.y = this.angle;

    // how squarely the beam points at the camera, from the beacon's world orientation (last frame's matrix)
    const e = this.group.matrixWorld.elements;
    const lx = Math.sin(this.angle), lz = Math.cos(this.angle);
    const wx = e[0] * lx + e[8] * lz, wz = e[2] * lx + e[10] * lz;
    const hl = Math.hypot(wx, wz) || 1;
    const f = Math.max(0, (wx * CAM_X + wz * CAM_Z) / hl);
    const f2 = f * f, face = f2 * f2 * f2; // a smooth, rounded swell (no hard edge)

    this.beamMat.uniforms.uI.value = L * (0.5 + 0.2 * face);
    this.glowMat.opacity = L * (0.22 + 0.62 * face);
    const gs = 0.36 + 0.3 * face;
    this.glow.scale.set(gs, gs, 1);
    const d = 0.55 + 0.45 * L, b = 0.1 * face * L;
    this.domeMat.color.setRGB(Math.min(1, d + b), Math.min(1, (0.35 + 0.33 * L) + b * 0.8), 0.1 + 0.1 * L);
    this.domeMat.opacity = 0.7 - 0.12 * L;
    const r = 0.42 + 0.58 * L;
    this.rotorMat.color.setRGB(r, r, r);

    // the light pool: dim, soft and sweeping; kept down on the sand
    this.poolMat.opacity = L * 0.3;
    if (this.ground && e[15] === 1) {
      const sc = Math.hypot(e[4], e[5], e[6]) || 1;
      const px = e[12] + wx / hl * this.poolDist, pz = e[14] + wz / hl * this.poolDist;
      const gy = this.ground(px, pz);
      const y = (gy + 0.05 - e[13]) / sc;
      if (y < 0 && y > -6 / sc) this.pool.position.y = y;
    }
    return true;
  }
}
