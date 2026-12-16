// The rotating amber beacon on top of every machine: a real rotating-mirror light. An amber glass dome with a bulb
// and a parabolic reflector turning inside it, a soft beam that sweeps round, a warm glow that swells each time
// the beam swings toward the camera, and a soft amber pool of light sweeping across the sand around the machine.
//
// Photosensitive safety (hard rule, toddlers): one reflector turning at 0.8 revolutions per second gives 0.8 soft
// pulses per second toward the viewer (well under 3 per second), every change is smooth (no on/off flashing),
// the glow sprite stays small and the ground pool is dim and only a few units across.
//
// Never through solid things: the glow and the beam are only drawn while the lamp itself can be seen. Each lit beacon
// asks the GPU, every few frames, whether a small disc just in front of its bulb passes the depth test against
// everything already drawn (a WebGL2 occlusion query wrapped round one tiny draw that writes no colour and no
// depth): the machine's own bed, cab guard or raised bucket, another machine, the crane, a hill. The answer comes a
// frame or two later and the glow and beam fade out or in over about a tenth of a second, so a lamp that goes behind
// something dims away instead of shining through it. Cost: one tiny draw every few frames per lit beacon and no
// waiting on the GPU (a result is only read once it is ready). Without WebGL2 queries the lamp counts as always seen.
// The pool of light on the sand also fades where the machine's own body stands between the lamp and the ground
// (the shade option: the machine's footprint), so it never sweeps out from under the cab or the bed.
//
// API:
//   const b = new Beacon({ dotTexture, scale = 1, drop = 2.0, ground = null })
//     dotTexture  soft round sprite texture (particles.dotTexture)
//     scale       size of the whole lamp (1 = sized for the excavator roof)
//     drop        height of the lamp's base above the ground, in world units (for the light pool)
//     ground      optional (x, z) => ground height, so the light pool sits on the sand under bumps and dips
//     shade       optional (x, z) => 0..1, how much of the light reaches that spot of ground (0: under the machine
//                 itself); the pool fades there
//   b.group                 Object3D to parent on a roof; origin at the base of the light
//   b.update(dt, time, on)  on 0..1; returns true while the beacon is lit or fading
//   b.setGround(fn), b.drop
// Also exported: mergeColored(list) (merge pieces carrying a per-piece colour into one vertex-coloured geometry).
import * as THREE from 'three';
import { toon, addOutlineNormals, outlineMaterial } from './toon.js';

// 0.8 turns a second: each soft swell toward the viewer lasts half as long again as it did at 1.2 (Eddie: "make that
// effect longer by 50%")
const SPIN_HZ = 0.8;
const TAU = Math.PI * 2;
const BULB_Y = 0.118;
// horizontal direction from the scene toward the camera; starts at the game's corner view (+x, +z) and follows the real
// camera, read from it whenever a beacon's probe is drawn
const VIEW = { x: Math.SQRT1_2, z: Math.SQRT1_2 };

// ---------- can the lamp be seen? (occlusion queries) ----------
// One small disc, facing the camera, a little in front of the bulb (so the lamp's own dome and reflector never count
// as being in the way). It writes no colour and no depth; it only asks whether any of its pixels pass the depth test.
const PROBE_VS = `
uniform float uR;
uniform float uPull;
void main() {
  vec4 c = modelViewMatrix * vec4(0.0, ${BULB_Y.toFixed(3)}, 0.0, 1.0);
  float s = length(modelViewMatrix[0].xyz);
  c.xy += position.xy * uR * s;
  c.z += uPull * s;
  gl_Position = projectionMatrix * c;
}`;
const PROBE_FS = 'void main() { gl_FragColor = vec4(0.0); }';
let GL = null, QUERIES = null;   // the WebGL2 context (learnt on the first probe draw); false when queries are missing
function queriesOn(renderer) {
  if (QUERIES !== null) return QUERIES;
  const gl = renderer && renderer.getContext ? renderer.getContext() : null;
  QUERIES = !!(gl && typeof gl.createQuery === 'function' && typeof gl.beginQuery === 'function' && gl.ANY_SAMPLES_PASSED_CONSERVATIVE !== undefined);
  if (QUERIES) GL = gl;
  return QUERIES;
}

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
  // the visibility probe: a little disc (8 sides), drawn after everything solid, writing nothing
  S.probeGeo = new THREE.CircleGeometry(1, 8);
  S.probeMat = new THREE.ShaderMaterial({
    uniforms: { uR: { value: 0.045 }, uPull: { value: 0.12 } },
    vertexShader: PROBE_VS, fragmentShader: PROBE_FS,
    // (one-sided on purpose: a two-sided see-through mesh is drawn twice; this disc is built facing the camera anyway)
    transparent: true, depthWrite: false, depthTest: true, colorWrite: false, fog: false,
  });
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
  constructor({ dotTexture, scale = 1, drop = 2.0, ground = null, shade = null } = {}) {
    const s = shared();
    this.drop = drop;
    this.scale = scale;
    this.ground = ground;
    this.shade = shade;
    this.seen = 1;      // 0..1, eased: how much of the lamp the camera sees (the glow and the beam are scaled by it)
    this.seenWant = 1;  // the latest answer from the GPU
    this.query = null; this.asking = false; this.waiting = false;
    this.tick = (Math.random() * 3) | 0;   // its own frame count (a random start spreads the beacons' probes over frames)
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

    // the visibility probe (see the top of this file): shown only on the frames it asks
    this.probe = new THREE.Mesh(s.probeGeo, s.probeMat);
    this.probe.frustumCulled = false;
    this.probe.renderOrder = -5;   // first among the see-through things: only solid things are in the depth buffer yet
    this.probe.visible = false;
    this.probe.onBeforeRender = (renderer, scene, camera) => this.probeBegin(renderer, camera);
    this.probe.onAfterRender = () => this.probeEnd();
    g.add(this.probe);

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
    if (!v) this.probe.visible = false;
  }

  // the probe's draw is wrapped in an occlusion query (one at a time per beacon; the answer is read in update)
  probeBegin(renderer, camera) {
    const e = camera.matrixWorld.elements, hl = Math.hypot(e[8], e[10]);
    if (hl > 1e-3) { VIEW.x = e[8] / hl; VIEW.z = e[10] / hl; }
    if (this.waiting || !queriesOn(renderer)) return;
    if (!this.query) this.query = GL.createQuery();
    GL.beginQuery(GL.ANY_SAMPLES_PASSED_CONSERVATIVE, this.query);
    this.asking = true;
  }
  probeEnd() {
    this.probe.visible = false;
    if (!this.asking) return;
    GL.endQuery(GL.ANY_SAMPLES_PASSED_CONSERVATIVE);
    this.asking = false; this.waiting = true;
  }
  // read the answer once the GPU has it (never waits for it), and ask again every third frame or so
  look(dt) {
    if (this.waiting) {
      if (GL.getQueryParameter(this.query, GL.QUERY_RESULT_AVAILABLE)) {
        this.seenWant = GL.getQueryParameter(this.query, GL.QUERY_RESULT) ? 1 : 0;
        this.waiting = false;
      }
    } else if (QUERIES !== false && ++this.tick % 3 === 0) this.probe.visible = true;
    this.seen += (this.seenWant - this.seen) * Math.min(1, dt * 10);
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
        this.seen = this.seenWant = 1;   // asks afresh when it next lights up
      }
      return false;
    }
    if (!this.lit) { this.lit = true; this.show(true); }
    this.look(dt);
    const seen = this.seen;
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
    const f = Math.max(0, (wx * VIEW.x + wz * VIEW.z) / hl);
    const f2 = f * f, face = f2 * f2 * f2; // a smooth, rounded swell (no hard edge)

    this.beamMat.uniforms.uI.value = L * (0.5 + 0.2 * face) * seen;
    this.glowMat.opacity = L * (0.22 + 0.62 * face) * seen;
    this.beam.visible = this.glow.visible = seen > 0.01;
    const gs = 0.36 + 0.3 * face;
    this.glow.scale.set(gs, gs, 1);
    const d = 0.55 + 0.45 * L, b = 0.1 * face * L;
    this.domeMat.color.setRGB(Math.min(1, d + b), Math.min(1, (0.35 + 0.33 * L) + b * 0.8), 0.1 + 0.1 * L);
    this.domeMat.opacity = 0.7 - 0.12 * L;
    const r = 0.42 + 0.58 * L;
    this.rotorMat.color.setRGB(r, r, r);

    // the light pool: dim, soft and sweeping; kept down on the sand, and faded where the machine itself stands between
    // the lamp and the ground
    let lit = 1;
    if (e[15] === 1 && (this.ground || this.shade)) {
      const px = e[12] + wx / hl * this.poolDist, pz = e[14] + wz / hl * this.poolDist;
      if (this.shade) lit = this.shade(px, pz);
      if (this.ground) {
        const sc = Math.hypot(e[4], e[5], e[6]) || 1;
        const gy = this.ground(px, pz);
        const y = (gy + 0.05 - e[13]) / sc;
        if (y < 0 && y > -6 / sc) this.pool.position.y = y;
      }
    }
    this.poolLit = this.poolLit === undefined ? lit : this.poolLit + (lit - this.poolLit) * Math.min(1, dt * 8);
    this.poolMat.opacity = L * 0.3 * this.poolLit;
    return true;
  }
}

// ---------- the site manager's light bar (row 50) ----------
// A full-width amber bar across the pickup's roof in place of the round beacon: N amber lens segments under a clear
// cover, dark end caps. Two bright spots sweep out from the middle to both ends and back on a smooth cosine curve
// over a soft base glow (2.4 s round trip, so each segment brightens about once a second at most: well under the
// 3-a-second photosensitive limit, and no hard on/off). A soft amber pool on the ground under the front follows the
// level. Same API as Beacon (group, drop, update, layoutPool, setGround), so the machine base uses either.
// Never through solid things: the glows use the same occlusion probe as the beacon; the lenses and cover are ordinary
// depth-tested meshes (the cover writes no depth, the lenses do). Cheap: the segments are one instanced mesh with a
// colour each (one draw), the caps one mesh, the cover one, two glow sprites.
const BAR_PERIOD = 2.4;
let BS = null;
function barShared() {
  if (BS) return BS;
  BS = { seg: new THREE.BoxGeometry(1, 1, 1) };
  return BS;
}
export class LightBar {
  constructor({ dotTexture, width = 1.4, n = 8, drop = 2.0, ground = null, shade = null } = {}) {
    const s = shared(), bs = barShared();
    this.drop = drop; this.scale = 1; this.ground = ground; this.shade = shade;
    this.n = n; this.width = width;
    this.seen = 1; this.seenWant = 1; this.query = null; this.asking = false; this.waiting = false;
    this.tick = (Math.random() * 3) | 0;
    this.level = 0; this.phase = Math.random(); this.lit = true;
    const g = this.group = new THREE.Group();
    const sw = width / n;
    // the lens segments: one instanced mesh, a colour per segment
    this.segMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.segs = new THREE.InstancedMesh(bs.seg, this.segMat, n);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(sw * 0.84, 0.07, 0.17), p = new THREE.Vector3();
    for (let k = 0; k < n; k++) { p.set(-width / 2 + sw * (k + 0.5), 0.045, 0); m4.compose(p, q, sc); this.segs.setMatrixAt(k, m4); this.segs.setColorAt(k, new THREE.Color(0.45, 0.28, 0.08)); }
    this.segs.frustumCulled = false;
    g.add(this.segs);
    // the dark base and end caps under and round the lenses (one merged mesh)
    const parts = [{ geo: new THREE.BoxGeometry(width + 0.04, 0.025, 0.22), matrix: at(0, 0.0125, 0), color: 0x2a2d31 }];
    for (const sx of [-1, 1]) parts.push({ geo: new THREE.BoxGeometry(0.05, 0.1, 0.22), matrix: at(sx * (width / 2 + 0.03), 0.05, 0), color: 0x2a2d31 });
    const base = new THREE.Mesh(mergeColored(parts), toon(0xffffff, { vertexColors: true }));
    base.castShadow = true;
    g.add(base);
    // the clear cover
    this.coverMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.14, depthWrite: false });
    const cover = new THREE.Mesh(bs.seg, this.coverMat);
    cover.scale.set(width + 0.02, 0.09, 0.21); cover.position.y = 0.05; cover.renderOrder = 2;
    g.add(cover);
    // the two sweeping glows
    this.glows = [0, 1].map(() => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTexture || null, color: 0xffa531, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
      sp.scale.setScalar(0.42); sp.position.y = 0.06; sp.renderOrder = 4; sp.visible = false;
      g.add(sp);
      return sp;
    });
    // the visibility probe, as the beacon's
    this.probe = new THREE.Mesh(s.probeGeo, s.probeMat);
    this.probe.frustumCulled = false; this.probe.renderOrder = -5; this.probe.visible = false;
    this.probe.onBeforeRender = (renderer, scene, camera) => this.probeBegin(renderer, camera);
    this.probe.onAfterRender = () => this.probeEnd();
    this.probe.position.y = 0.06 - BULB_Y;
    g.add(this.probe);
    // a soft amber pool on the ground in front
    this.poolMat = new THREE.MeshBasicMaterial({ map: dotTexture || null, color: 0xff9a2e, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.pool = new THREE.Mesh(s.poolGeo, this.poolMat);
    this.pool.renderOrder = 1; this.pool.frustumCulled = false; this.pool.visible = false;
    g.add(this.pool);
    this.layoutPool();
  }
  setGround(fn) { this.ground = fn; }
  layoutPool() {
    this.poolDist = Math.max(1.6, Math.min(2.6, this.drop * 1.05));
    this.pool.position.set(0, -this.drop + 0.05, this.poolDist);
    this.pool.scale.set(2.6, 1, 2.2);
  }
  update(dt, time, on = 1) {
    on = on > 1 ? 1 : on < 0 ? 0 : on;
    this.level += (on - this.level) * Math.min(1, dt * 4);
    const L = this.level, n = this.n, c = _barC;
    if (L < 0.003 && on <= 0) {
      if (this.lit) {
        this.lit = false; this.level = 0;
        c.setRGB(0.45, 0.28, 0.08);
        for (let k = 0; k < n; k++) this.segs.setColorAt(k, c);
        this.segs.instanceColor.needsUpdate = true;
        for (const sp of this.glows) sp.visible = false;
        this.pool.visible = false; this.probe.visible = false;
        this.seen = this.seenWant = 1;
      }
      return false;
    }
    this.lit = true;
    this.look(dt);
    const seen = this.seen;
    this.phase = (this.phase + dt / BAR_PERIOD) % 1;
    const half = (n - 1) / 2, d = half * (0.5 - 0.5 * Math.cos(this.phase * TAU));
    for (let k = 0; k < n; k++) {
      const u = Math.abs(k - half) - d, b = Math.exp(-u * u / 0.7), v = L * (0.25 + 0.75 * b);
      c.setRGB(Math.min(1, 0.45 + 0.55 * v), 0.27 + 0.38 * v + 0.12 * v * b, 0.07 + 0.08 * v * b);
      this.segs.setColorAt(k, c);
    }
    this.segs.instanceColor.needsUpdate = true;
    const sw = this.width / n;
    this.glows[0].position.x = -d * sw; this.glows[1].position.x = d * sw;
    const op = L * 0.5 * seen;
    for (const sp of this.glows) { sp.visible = op > 0.01; sp.material.opacity = op; }
    // the pool: kept on the sand, faded under the machine's own body
    const e = this.group.matrixWorld.elements;
    let lit = 1;
    if (e[15] === 1 && (this.ground || this.shade)) {
      const hl = Math.hypot(e[8], e[10]) || 1, px = e[12] + e[8] / hl * this.poolDist, pz = e[14] + e[10] / hl * this.poolDist;
      if (this.shade) lit = this.shade(px, pz);
      if (this.ground) { const sc = Math.hypot(e[4], e[5], e[6]) || 1, y = (this.ground(px, pz) + 0.05 - e[13]) / sc; if (y < 0 && y > -6 / sc) this.pool.position.y = y; }
    }
    this.poolLit = this.poolLit === undefined ? lit : this.poolLit + (lit - this.poolLit) * Math.min(1, dt * 8);
    this.poolMat.opacity = L * 0.26 * this.poolLit;
    this.pool.visible = this.poolMat.opacity > 0.005;
    return true;
  }
}
const _barC = new THREE.Color();
LightBar.prototype.probeBegin = Beacon.prototype.probeBegin;
LightBar.prototype.probeEnd = Beacon.prototype.probeEnd;
LightBar.prototype.look = Beacon.prototype.look;
