// Row 66 (audit): the collision audit. Every machine is driven through its work (dig, push, grade, load trucks, tip,
// pour, spray, roll, lift, fell, break, haul, drive in traffic) in three scenes, and every few frames each of its parts
// is checked for going into something solid:
//   self      a moving part (boom, stick, bucket, blade, bed, chute, front frame) in its own machine's body, or in
//             another of its own moving parts that it is not jointed to (a bucket curled into its boom)
//   machine   any part of one machine (its body or its tools) in another machine's body
//   prop      any part in a prop lying on the sand (rocks, logs, sticks, toys) or in the load the crane is carrying
//   tree      any part in a standing tree's trunk (the Nature Preserve)
//   boulder   any part in a standing boulder (the Nature Preserve; the river's banked boulders are part of the ground)
//   ground    a body part under the ground, or a working tool deeper than a cut (CUT) under it
// It edits nothing in the game: it reads the models and positions the game already has.
//
// Bodies and parts. Each machine is split into its body (the hulls: its root, or a part that turns with the body, like an
// excavator's house) and its moving parts (SOLIDS below; the vehicles lane's src/hull.js uses the same split). Solids are
// kept as columns on a grid in the object's own frame (each column from the lowest to the highest bit of the model over
// it; against other machines a body's hollows, like a truck's bed between its walls, are filled up to the lower of the
// walls round them, as src/hull.js does, so a bucket down inside a bed counts; against its own machine they are left
// open, so a loader's arms between its fenders do not count), shrunk by TOL on every side, so a part has to go TOL into a solid before it counts. Parts are points across all their faces.
// Against its own machine a part's points near its own pivot (JOINT) are left out, and any overlap the machine's model
// already has at rest (measured at the start) is taken off, so only what the motion adds is reported.
//
// Usage: node tools/collide.mjs [--secs 60] [--seed 12345] [--only sandbox-work,sandbox-drive,preserve] [--json out.json]
//        (GAME=<dir> to audit another checkout; runs the scenes side by side, a few minutes in all)
// Output: the clips, worst first: "excavator bucket | machine | dumptruck: 0.42 deep, 31 looks, worst at 12.3 s
// (sandbox-work; excavator dig; machine at 3.1, -2.0)", then what each machine was seen doing (the motions covered).
// Exit code 0 always (it is an audit, not a gate); --fail D exits 1 when anything is deeper than D.
import fs from 'fs'; import path from 'path'; import os from 'os';
import { spawn } from 'child_process'; import { pathToFileURL, fileURLToPath } from 'url';

const TOL = 0.1;          // a part must go this far into a machine's body before it counts
const CELL = 0.1;         // grid cell for bodies and parts
const JOINT = 0.35;       // a moving part's points this near its own pivot are left out against its own machine
const CUT = 0.35;         // a working tool may be this far under the ground (a cut) before it counts
const GROUND_TOL = 0.12;  // a body part (wheels, tracks) may sit this far into the ground (soft sand) before it counts
const TREE_TOL = 0.04;    // trunks and boulders: this far in before it counts
const EVERY = 3;          // look every 3rd frame
const NEAR = 16;          // machines further apart than this are not compared

const SOLIDS = {
  excavator: (m) => [[['undercarriage', m.lower], ['house', m.upper]], { boom: m.boom, stick: m.stick, bucket: m.bucket }],
  backhoe: (m) => [[['body', m.root]], { swing: m.swing, boom: m.hboom, stick: m.hstick, bucket: m.hbucket, 'loader arms': m.larms, 'stabiliser L': m.stabs && m.stabs[0], 'stabiliser R': m.stabs && m.stabs[1] }],
  loader: (m) => [[['body', m.root]], { 'front frame': m.front, arms: m.arms, bucket: m.bucket }],
  skidsteer: (m) => [[['body', m.root]], { arms: m.arms, bucket: m.bucket }],
  bulldozer: (m) => [[['body', m.root]], { blade: m.blade }],
  grader: (m) => [[['body', m.root]], { blade: m.blade }],
  rockbreaker: (m) => [[['undercarriage', m.root], ['house', m.upper]], { boom: m.rboom, stick: m.rstick, hammer: m.rham }],
  feller: (m) => [[['undercarriage', m.root], ['house', m.upper]], { boom: m.fboom, stick: m.fstick, head: m.fhang }],
  logtruck: (m) => [[['body', m.root]], { 'crane post': m.kslew, boom: m.kboom, jib: m.kjib, grab: m.kgrab }],
  snowplow: (m) => [[['body', m.root]], { plow: m.plow }],
  mixer: (m) => [[['body', m.root]], { chute: m.chute }],
  dumptruck: (m) => [[['body', m.root]], { bed: m.bed }],
  flatbed: (m) => [[['body', m.root]], { deck: m.deck }],
  roller: (m) => [[['body', m.root]], { 'front frame': m.front }],
  crane: (m) => [[['tower', m.tower]], { jib: m.top, hook: m.block }],
};
// trunk heights: the tree's top (fell.js TREES) times this is bare trunk; a cactus is all trunk
const TREE_TOP = { pine: 3.1, snowpine: 3.0, leafy: 2.6, bigtree: 3.8, palm: 2.9, cactus: 1.7 };
const TRUNK_PART = { pine: 0.35, snowpine: 0.35, leafy: 0.45, bigtree: 0.45, palm: 0.85, cactus: 1 };

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };

// =============================================================================================== runner (the parent)
if (!process.env.COLLIDE_SCENE) {
  const SELF = fileURLToPath(import.meta.url);
  const GAME = path.resolve(process.env.GAME || path.join(path.dirname(SELF), '..'));
  const secs = +arg('secs', 60), seed = arg('seed', '12345'), only = arg('only', 'sandbox-work,sandbox-drive,preserve').split(',');
  const RUN = fs.mkdtempSync(path.join(os.tmpdir(), 'collide-'));
  fs.mkdirSync(path.join(RUN, 'node_modules/three'), { recursive: true });
  fs.writeFileSync(path.join(RUN, 'node_modules/three/package.json'), '{"name":"three","type":"module","main":"index.js"}');
  fs.writeFileSync(path.join(RUN, 'node_modules/three/index.js'), `export * from ${JSON.stringify(pathToFileURL(path.join(GAME, 'vendor/three.min.js')).href)};
export class WebGLRenderer { constructor() { this.shadowMap = {}; this.pr = 1; } setPixelRatio(p) { this.pr = p; } getPixelRatio() { return this.pr; } setSize() {} render(scene) { scene.updateMatrixWorld(); } }\n`);
  fs.cpSync(path.join(GAME, 'src'), path.join(RUN, 'src'), { recursive: true });
  fs.writeFileSync(path.join(RUN, 'package.json'), '{"type":"module"}');
  fs.copyFileSync(path.join(GAME, 'tools/world/boot.mjs'), path.join(RUN, 'boot.mjs'));
  fs.copyFileSync(SELF, path.join(RUN, 'child.mjs'));
  const t0 = Date.now();
  const go = (scene) => new Promise((res) => {
    const out = path.join(RUN, scene + '.json');
    const p = spawn(process.execPath, [path.join(RUN, 'child.mjs')], { cwd: RUN, stdio: ['ignore', 'inherit', 'inherit'],
      env: { ...process.env, COLLIDE_SCENE: scene, COLLIDE_OUT: out, COLLIDE_SECS: String(secs), COLLIDE_SEED: seed } });
    p.on('exit', (code) => { let r = null; try { r = JSON.parse(fs.readFileSync(out, 'utf8')); } catch (e) { r = { scene, err: `exit ${code}`, found: [], seen: {} }; } res(r); });
  });
  const results = await Promise.all(only.map(go));
  fs.rmSync(RUN, { recursive: true, force: true });
  // merge: one line per machine kind, part, kind of clip and what it went into; its worst look kept
  const all = new Map(), seen = {};
  for (const r of results) {
    if (r.err) console.log(`scene ${r.scene} failed: ${r.err}`);
    for (const f of r.found) {
      const k = f.key, a = all.get(k);
      if (!a) all.set(k, { ...f, scenes: [f.scene] });
      else { a.n += f.n; if (!a.scenes.includes(f.scene)) a.scenes.push(f.scene); if (f.depth > a.depth) Object.assign(a, { ...f, n: a.n, scenes: a.scenes }); }
    }
    for (const [k, v] of Object.entries(r.seen || {})) { const s = seen[k] || (seen[k] = { looks: 0, states: {} }); s.looks += v.looks; for (const [st, n] of Object.entries(v.states)) s.states[st] = (s.states[st] || 0) + n; }
  }
  const hollow = (f) => / hollow \|| in hollow$/.test(f.key);
  const list = [...all.values()].sort((a, b) => (hollow(a) - hollow(b)) || b.depth - a.depth);
  console.log(`\nCollision audit: ${list.length} kinds of clip in ${only.join(', ')} (${secs} s a scene, seed ${seed}; ${((Date.now() - t0) / 1000).toFixed(0)} s real)\n`);
  list.forEach((f, i) => (i === list.findIndex(hollow) && console.log('\nInto a hollow only (a part below the walls of a truck bed or between parts, not into the model itself):')) || console.log(`${String(i + 1).padStart(3)}. ${f.key}: ${f.depth.toFixed(2)} deep, ${f.n} looks, worst at ${f.t} s (${f.scene}; ${f.state}; at ${f.at}${f.local ? `, on the machine ${f.local}` : ''})${f.rest ? `, ${f.rest.toFixed(2)} in at rest taken off` : ''}`));
  console.log('\nWhat each machine was seen doing (state: looks):');
  for (const [k, v] of Object.entries(seen).sort()) console.log(`  ${k} (${v.looks} looks): ${Object.entries(v.states).sort((a, b) => b[1] - a[1]).map(([s, n]) => `${s} ${n}`).join(', ')}`);
  if (arg('json')) fs.writeFileSync(arg('json'), JSON.stringify({ secs, seed, scenes: only, found: list, seen }, null, 1));
  const fd = arg('fail');
  process.exit(fd !== undefined && list.some((f) => f.depth > +fd) ? 1 : 0);
}

// =============================================================================================== a scene (the child)
const SCENE = process.env.COLLIDE_SCENE, SECS = +process.env.COLLIDE_SECS, SEED = +process.env.COLLIDE_SEED;
const { boot } = await import(pathToFileURL(path.resolve('boot.mjs')).href);
const PRESERVE = SCENE === 'preserve';
const { X, frame, run } = await boot(PRESERVE ? `?preserve=1&skip=1&seed=${SEED % 1000}` : '?skip=1', { fixedDice: SEED });
const THREE = await import('three');
const { FineMesh } = await import(pathToFileURL(path.resolve('src/detail.js')).href);
const { Region } = await import(pathToFileURL(path.resolve('src/region.js')).href);
const { GROUND: KINDS } = await import(pathToFileURL(path.resolve('src/materials.js')).href);
const kindAt = (x, z) => { const k = S.materialAt ? S.materialAt(x, z) : -1; return (KINDS[k] && KINDS[k].name) || 'ground ' + k; };
if (X.weather && X.weather.set) { X.weather.set('clear', true); X.weather.left = 1e9; }
const S = X.sand, V = X.excavator.root.position.constructor;
const groundAt = (x, z) => S.heightAt(x, z);   // (the sim window, or the preserve's far ground outside it, as the machines read it)
let T = 0;   // seconds into the scene

// ---------------------------------------------------------------- shapes (as src/hull.js on the vehicles lane builds them)
function meshesOf(o, skip) {
  const out = [];
  const walk = (n) => {
    if (n !== o && skip.has(n)) return;
    if (!n.visible || n.name === 'loadMesh' || n.name === 'hload') return;
    if (n.isMesh && !n.isSprite && !(n instanceof FineMesh) && !(n.material && n.material.side === THREE.BackSide) && !(n.name || '').startsWith('merged') && n.geometry && n.geometry.attributes.position) out.push(n);
    for (const c of n.children) walk(c);
  };
  walk(o);
  return out;
}
const _inv = new THREE.Matrix4(), _m = new THREE.Matrix4();
function pointsOf(meshes, frame, step, faces) {
  frame.updateMatrixWorld(true);
  _inv.copy(frame.matrixWorld).invert();
  const out = [];
  let Vb = new Float32Array(0);
  for (const me of meshes) {
    _m.multiplyMatrices(_inv, me.matrixWorld);
    const P = me.geometry.attributes.position, I = me.geometry.index, n = I ? I.count : P.count, e = _m.elements;
    if (Vb.length < P.count * 3) Vb = new Float32Array(P.count * 3);
    for (let v = 0; v < P.count; v++) {
      const x = P.getX(v), y = P.getY(v), z = P.getZ(v);
      Vb[v * 3] = e[0] * x + e[4] * y + e[8] * z + e[12]; Vb[v * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; Vb[v * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
    }
    for (let t = 0; t + 2 < n; t += 3) {
      const a = 3 * (I ? I.getX(t) : t), b = 3 * (I ? I.getX(t + 1) : t + 1), c = 3 * (I ? I.getX(t + 2) : t + 2);
      const L = Math.max(Math.hypot(Vb[a] - Vb[b], Vb[a + 1] - Vb[b + 1], Vb[a + 2] - Vb[b + 2]), Math.hypot(Vb[b] - Vb[c], Vb[b + 1] - Vb[c + 1], Vb[b + 2] - Vb[c + 2]), Math.hypot(Vb[c] - Vb[a], Vb[c + 1] - Vb[a + 1], Vb[c + 2] - Vb[a + 2]));
      const k = L < step ? 1 : Math.ceil(L / step);
      const put = (p, q, r) => out.push(Vb[a] * p + Vb[b] * q + Vb[c] * r, Vb[a + 1] * p + Vb[b + 1] * q + Vb[c + 1] * r, Vb[a + 2] * p + Vb[b + 2] * q + Vb[c + 2] * r);
      if (k === 1) { put(1, 0, 0); put(0, 1, 0); put(0, 0, 1); continue; }
      if (faces) { for (let s = 0; s <= k; s++) for (let u = 0; u <= k - s; u++) put(s / k, u / k, 1 - (s + u) / k); }
      else for (let s = 0; s < k; s++) { const f = s / k; put(1 - f, f, 0); put(0, 1 - f, f); put(f, 0, 1 - f); }
    }
  }
  return out;
}
// one point per `q` cube
function thin(P, q) {
  const seen = new Set(), pts = [], s = 1 / q;
  for (let i = 0; i < P.length; i += 3) {
    const key = Math.round(P[i] * s) + ',' + Math.round(P[i + 1] * s) + ',' + Math.round(P[i + 2] * s);
    if (!seen.has(key)) { seen.add(key); pts.push(P[i], P[i + 1], P[i + 2]); }
  }
  return new Float32Array(pts);
}
// the solid as columns on a grid in its own frame (hollows filled for bodies), shrunk by tol on every side
function solidOf(P, cell, tol, fillHollows) {
  if (!P.length) return null;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < P.length; i += 3) { x0 = Math.min(x0, P[i]); x1 = Math.max(x1, P[i]); z0 = Math.min(z0, P[i + 2]); z1 = Math.max(z1, P[i + 2]); }
  const nx = Math.floor((x1 - x0) / cell) + 1, nz = Math.floor((z1 - z0) / cell) + 1;
  const lo = new Float32Array(nx * nz).fill(Infinity), hi = new Float32Array(nx * nz).fill(-Infinity);
  for (let i = 0; i < P.length; i += 3) {
    const k = Math.floor((P[i + 2] - z0) / cell) * nx + Math.floor((P[i] - x0) / cell);
    if (P[i + 1] < lo[k]) lo[k] = P[i + 1];
    if (P[i + 1] > hi[k]) hi[k] = P[i + 1];
  }
  if (fillHollows) {
    const H = new Float32Array(Math.max(nx, nz)), L = new Float32Array(Math.max(nx, nz));
    const fill = (n, at) => {
      let m = -Infinity, l = Infinity;
      for (let i = 0; i < n; i++) { const k = at(i); m = Math.max(m, hi[k]); l = Math.min(l, lo[k]); H[i] = m; L[i] = l; }
      m = -Infinity; l = Infinity;
      for (let i = n - 1; i >= 0; i--) {
        const k = at(i); m = Math.max(m, hi[k]); l = Math.min(l, lo[k]);
        const top = Math.min(H[i], m);
        if (top > hi[k]) { hi[k] = top; lo[k] = Math.min(lo[k], Math.max(L[i], l)); }
      }
    };
    for (let pass = 0; pass < 2; pass++) {
      for (let j = 0; j < nz; j++) fill(nx, (i) => j * nx + i);
      for (let i = 0; i < nx; i++) fill(nz, (j) => j * nx + i);
    }
  }
  const r = Math.ceil(tol / cell - 1e-6), LO = new Float32Array(nx * nz), HI = new Float32Array(nx * nz);
  let y0 = Infinity, y1 = -Infinity;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    let a = -Infinity, b = Infinity;
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      const ii = i + di, jj = j + dj;
      if (ii < 0 || jj < 0 || ii >= nx || jj >= nz) { a = Infinity; b = -Infinity; continue; }
      const k = jj * nx + ii; a = Math.max(a, lo[k]); b = Math.min(b, hi[k]);
    }
    LO[j * nx + i] = a + tol; HI[j * nx + i] = b - tol;
    if (b - tol > a + tol) { y0 = Math.min(y0, a + tol); y1 = Math.max(y1, b - tol); }
  }
  return { x0, z0, nx, nz, cell, lo: LO, hi: HI, y0, y1, tol };
}
// a set of points: its middle and reach (for a quick "can they meet" test)
function ball(P) {
  let cx = 0, cy = 0, cz = 0; const n = P.length / 3;
  for (let i = 0; i < P.length; i += 3) { cx += P[i]; cy += P[i + 1]; cz += P[i + 2]; }
  cx /= n || 1; cy /= n || 1; cz /= n || 1;
  let r = 0;
  for (let i = 0; i < P.length; i += 3) r = Math.max(r, Math.hypot(P[i] - cx, P[i + 1] - cy, P[i + 2] - cz));
  return { cx, cy, cz, r };
}

// ---------------------------------------------------------------- each machine, split into body and parts (made once)
const INFO = new Map();
function infoOf(m) {
  let I = INFO.get(m);
  if (I) return I;
  const f = SOLIDS[m.kind] || ((q) => [[['body', q.root]], {}]);
  const [hs0, ts0] = f(m);
  const hs = hs0.filter(([, o]) => o), ts = Object.entries(ts0).filter(([, o]) => o);
  const skip = new Set([...hs.map(([, o]) => o), ...ts.map(([, o]) => o)]);
  m.root.updateMatrixWorld(true);
  const mk = (name, obj, tool) => {
    const ms = meshesOf(obj, skip);
    const face = thin(pointsOf(ms, obj, CELL * 0.7, true), 0.04);
    const pts = tool ? face : thin(pointsOf(ms, obj, 0.15, false), 0.08);
    const solid = solidOf(face, CELL, TOL, !tool);
    return { name, obj, tool, pts, b: ball(pts), solid, raw: tool ? solid : solidOf(face, CELL, TOL, false), world: new Float32Array(pts.length), wb: { x: 0, y: 0, z: 0, r: 0 } };
  };
  const parts = [...hs.map(([n, o]) => mk(n, o, false)), ...ts.map(([n, o]) => mk(n, o, true))].filter((p) => p.pts.length);
  // what each moving part hangs from (the nearest part up its chain): jointed pairs are not checked against each other
  for (const p of parts) {
    p.parent = null;
    for (let o = p.obj.parent; o && !p.parent; o = o.parent) p.parent = parts.find((q) => q.obj === o) || null;
    if (p.tool) {   // the points near its own pivot (its origin) are left out against its own machine
      p.free = new Uint8Array(p.pts.length / 3);
      for (let i = 0; i < p.pts.length; i += 3) p.free[i / 3] = Math.hypot(p.pts[i], p.pts[i + 1], p.pts[i + 2]) > JOINT ? 1 : 0;
    }
  }
  I = { parts, body: parts.filter((p) => !p.tool) };
  INFO.set(m, I);
  return I;
}

// every part's points in the world, now
const _e = new THREE.Matrix4();
function toWorld(p) {
  const e = p.obj.matrixWorld.elements, P = p.pts, W = p.world;
  for (let i = 0; i < P.length; i += 3) {
    const x = P[i], y = P[i + 1], z = P[i + 2];
    W[i] = e[0] * x + e[4] * y + e[8] * z + e[12]; W[i + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; W[i + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
  }
  const b = p.b, sc = Math.hypot(e[0], e[1], e[2]);
  p.wb.x = e[0] * b.cx + e[4] * b.cy + e[8] * b.cz + e[12]; p.wb.y = e[1] * b.cx + e[5] * b.cy + e[9] * b.cz + e[13]; p.wb.z = e[2] * b.cx + e[6] * b.cy + e[10] * b.cz + e[14];
  p.wb.r = b.r * sc;
}
// how deep part p's points (world) go into solid G of object obj: { d, x, y, z } (d 0: not in); mask: points to use
const hitAt = { d: 0, x: 0, y: 0, z: 0 };
function depthIn(p, obj, G, mask) {
  hitAt.d = 0;
  if (!G || !(G.y1 > G.y0)) return hitAt;
  _e.copy(obj.matrixWorld).invert();
  const e = _e.elements, sc = 1 / Math.hypot(obj.matrixWorld.elements[0], obj.matrixWorld.elements[1], obj.matrixWorld.elements[2]);
  // the quick test: p's ball against the grid's box
  const b = p.wb, bx = e[0] * b.x + e[4] * b.y + e[8] * b.z + e[12], by = e[1] * b.x + e[5] * b.y + e[9] * b.z + e[13], bz = e[2] * b.x + e[6] * b.y + e[10] * b.z + e[14], br = b.r * sc;
  if (bx + br < G.x0 || bx - br > G.x0 + G.nx * G.cell || bz + br < G.z0 || bz - br > G.z0 + G.nz * G.cell || by + br < G.y0 || by - br > G.y1) return hitAt;
  const W = p.world, cell = G.cell;
  for (let i = 0, n = W.length; i < n; i += 3) {
    if (mask && !mask[i / 3]) continue;
    const X0 = W[i], Y0 = W[i + 1], Z0 = W[i + 2];
    const x = e[0] * X0 + e[4] * Y0 + e[8] * Z0 + e[12];
    const i0 = Math.floor((x - G.x0) / cell);
    if (i0 < 0 || i0 >= G.nx) continue;
    const z = e[2] * X0 + e[6] * Y0 + e[10] * Z0 + e[14];
    const j0 = Math.floor((z - G.z0) / cell);
    if (j0 < 0 || j0 >= G.nz) continue;
    const y = e[1] * X0 + e[5] * Y0 + e[9] * Z0 + e[13], k = j0 * G.nx + i0;
    const dd = Math.min(y - G.lo[k], G.hi[k] - y);
    if (dd > hitAt.d) { hitAt.d = dd; hitAt.x = X0; hitAt.y = Y0; hitAt.z = Z0; }
  }
  if (hitAt.d > 0) hitAt.d = (hitAt.d + G.tol) / sc;
  return hitAt;
}

// ---------------------------------------------------------------- what was found
const FOUND = new Map(), REST = new Map(), SEEN = {};
const what = (m) => {
  const st = m.steps && m.steps[0];
  return `${m.kind} ${m.state || '-'}${st && st.k ? ' ' + st.k : ''}${m.job && m.job.kind ? ' (' + m.job.kind + ')' : ''}`;
};
// the worst point in the machine's own frame (x to its side, y up, z forward), so it can be found on the model
const _lv = new THREE.Vector3();
const local = (m, x, y, z) => { m.root.updateMatrixWorld(); _lv.set(x, y, z); m.root.worldToLocal(_lv); return `${_lv.x.toFixed(2)}, ${_lv.y.toFixed(2)}, ${_lv.z.toFixed(2)}`; };
let PROBE = null;   // { d }: a placement check, nothing noted (see the preserve scene)
function note(key, d, m, x, z, rest = 0, y = null, on = '') {
  if (PROBE) { PROBE.d = Math.max(PROBE.d, d); return; }
  const f = FOUND.get(key);
  if (f) f.n++;
  if (!f || d > f.depth) FOUND.set(key, Object.assign(f || { key, n: 1, scene: SCENE }, { depth: d, t: +T.toFixed(1), state: what(m), at: `${x.toFixed(1)}, ${z.toFixed(1)}${on ? ' on ' + on : ''}`, rest, local: y === null ? null : local(m, x, y, z) }));
}
// self and ground checks report only what goes in beyond the machine's own overlap at rest (the first look, with
// every machine parked: a crane's footing skirt is meant to be under the sand, a loader's frames overlap at the hinge)
let FIRST = true;
function self(key, d, m, x, z, y, on = '') {
  if (PROBE) return;
  if (FIRST) { REST.set(key, Math.max(d, REST.get(key) || 0)); return; }
  const r = REST.get(key) || 0;
  if (d > r + 0.02) note(key, d - r, m, x, z, r, y, on);
}

const propsOf = () => X.fleet.props || (X.crane && X.crane.props) || null;
const propSolid = new WeakMap();
function propPart(t) {
  let P = propSolid.get(t.obj);
  if (P) return P;
  t.obj.updateMatrixWorld(true);
  const ms = meshesOf(t.obj, new Set());
  const face = thin(pointsOf(ms, t.obj, 0.05, true), 0.03);
  let size = 0;
  if (face.length) { let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity; for (let i = 0; i < face.length; i += 3) { a = Math.min(a, face[i]); b = Math.max(b, face[i]); c = Math.min(c, face[i + 2]); d = Math.max(d, face[i + 2]); } size = Math.min(b - a, d - c); }
  const tol = Math.min(TOL, Math.max(0.02, size * 0.2)), cell = Math.min(CELL, Math.max(0.03, size / 6));
  P = { solid: face.length ? solidOf(face, cell, tol, false) : null, pts: thin(pointsOf(ms, t.obj, 0.1, false), 0.06) };
  P.world = new Float32Array(P.pts.length); P.b = ball(P.pts); P.wb = { x: 0, y: 0, z: 0, r: 0 }; P.obj = t.obj;
  propSolid.set(t.obj, P);
  return P;
}

// one look at everything (only: just what machine `only` touches, for a placement check)
function look(only = null) {
  const F = X.fleet.filter((m) => m.root && (FIRST || m.root.visible !== false));   // (the first look takes every machine's rest)
  for (const m of F) {
    if (only) { m.root.updateMatrixWorld(true); for (const p of infoOf(m).parts) toWorld(p); continue; }
    const I = infoOf(m);
    m.root.updateMatrixWorld(true);
    for (const p of I.parts) toWorld(p);
    const s = SEEN[m.kind] || (SEEN[m.kind] = { looks: 0, states: {} });
    const st = what(m).slice(m.kind.length + 1);
    s.looks++; s.states[st] = (s.states[st] || 0) + 1;
  }
  for (const A of F) {
    const IA = infoOf(A), pa = A.root.position;
    if (only) {   // a placement check: other machines and standing trees and boulders only
      for (const B of F) if (B !== A && (A === only || B === only)) for (const q of infoOf(B).body) for (const p of IA.parts) { const h = depthIn(p, q.obj, q.solid); if (h.d > 0) note('', h.d, A, 0, 0); }
      continue;
    }
    // self: each moving part against the body and against the moving parts it is not jointed to
    for (const p of IA.parts) {
      if (!p.tool || !p.obj.visible) continue;
      for (const q of IA.parts) {
        if (q === p || !q.obj.visible) continue;
        if (q.tool && (q.parent === p || p.parent === q || IA.parts.indexOf(q) < IA.parts.indexOf(p))) continue;   // (a body is always checked)   // jointed, or the pair done already
        const h = depthIn(p, q.obj, q.raw, p.free);   // (against its own body: the model's own shape, hollows left open)
        self(`${A.kind} ${p.name} | self | ${q.name}`, h.d, A, h.x, h.z, h.y);
      }
    }
    // other machines' bodies
    for (const B of F) {
      if (B === A) continue;
      const pb = B.root.position;
      if (Math.hypot(pa.x - pb.x, pa.z - pb.z) > NEAR) continue;
      for (const q of infoOf(B).body) for (const p of IA.parts) {
        if (!p.obj.visible || (!p.tool && B.kind < A.kind)) continue;   // (two bodies: the pair once)
        // into the model itself; else into a hollow (a bucket down inside a truck's bed, below its walls)
        let h = depthIn(p, q.obj, q.raw), how = 'machine';
        if (!(h.d > 0)) { h = depthIn(p, q.obj, q.solid); how = 'machine hollow'; }
        if (!(h.d > 0)) continue;
        const key = p.tool ? `${A.kind} ${p.name} | ${how} | ${B.kind} ${q.name}` : `${A.kind} ${p.name} and ${B.kind} ${q.name} | ${how === 'machine' ? 'bodies' : 'body in hollow'}`;
        note(key, h.d, A, h.x, h.z, 0, h.y);
      }
    }
    // the ground: bodies sit on it, tools may cut into it
    for (const p of IA.parts) {
      if (!p.obj.visible) continue;
      const W = p.world, gc = groundAt(p.wb.x, p.wb.z);
      const lim = p.tool ? CUT : GROUND_TOL;
      let d = 0, hx = 0, hy = 0, hz = 0;
      if (p.wb.y - p.wb.r < gc + 0.8) for (let i = 0; i < W.length; i += 3) {
        if (W[i + 1] > gc + 0.8) continue;
        const dd = groundAt(W[i], W[i + 2]) - W[i + 1] - lim;
        if (dd > d) { d = dd; hx = W[i]; hy = W[i + 1]; hz = W[i + 2]; }
      }
      self(`${A.kind} ${p.name} | ground | ${p.tool ? 'deeper than a cut' : 'under the surface'}`, d, A, hx, hz, hy, d > 0 ? kindAt(hx, hz) : '');
    }
  }
  // props lying out, and the crane's load
  const PR = propsOf(), held = X.crane && X.crane.holding ? X.crane.holding() : null;
  if (PR && PR.toys && !only) for (const t of PR.toys) {
    if (!t.obj || !t.obj.visible || (t.st !== 'out' && t !== held)) continue;
    const P = propPart(t);
    if (!P.solid) continue;
    for (const A of F) {
      if (t === held && A === X.crane) continue;
      const pa = A.root.position;
      if (Math.hypot(pa.x - t.obj.position.x, pa.z - t.obj.position.z) > 9) continue;
      for (const p of infoOf(A).parts) {
        if (!p.obj.visible) continue;
        const h = depthIn(p, t.obj, P.solid);
        if (h.d > 0) note(`${A.kind} ${p.name} | prop | ${t === held ? 'crane load ' : ''}${t.k}`, h.d, A, h.x, h.z, 0, h.y);
      }
    }
    if (t === held) {   // the load in the ground
      toWorld(P);
      let d = 0, hx = 0, hz = 0;
      for (let i = 0; i < P.world.length; i += 3) { const dd = groundAt(P.world[i], P.world[i + 2]) - P.world[i + 1] - GROUND_TOL; if (dd > d) { d = dd; hx = P.world[i]; hz = P.world[i + 2]; } }
      if (d > 0) note(`crane load ${t.k} | ground | under the surface`, d, X.crane, hx, hz);
    }
  }
  // standing trees and boulders (the Nature Preserve)
  const fell = PR && PR.fell;
  if (fell && fell.cand) for (const A of F) {
    if (A === X.crane || (only && A !== only)) continue;
    const c = fell.cand(A), pa = A.root.position;
    for (const o of c.big) {
      if (!fell.alive(o) || Math.hypot(o.x - pa.x, o.z - pa.z) > 9) continue;
      const tree = o.tree, base = groundAt(o.x, o.z);
      const discs = tree ? [[o.x, o.z, (o.w[2] - 0.08) / 1.25]] : [[o.w[0], o.w[1], o.w[2]], [o.w[3], o.w[4], o.w[5]]];
      const top = tree ? (TREE_TOP[o.fk] || 3) * o.s * (TRUNK_PART[o.fk] || 0.4) : 0.8 * o.s;
      for (const p of infoOf(A).parts) {
        if (!p.obj.visible) continue;
        const b = p.wb;
        if (!discs.some(([x, z, r]) => Math.hypot(b.x - x, b.z - z) < b.r + r) || b.y - b.r > base + top) continue;
        const W = p.world;
        let d = 0, hx = 0, hy = 0, hz = 0;
        for (let i = 0; i < W.length; i += 3) {
          const y = W[i + 1] - base;
          if (y < 0 || y > top) continue;
          for (const [x, z, r] of discs) {
            const h = Math.hypot(W[i] - x, W[i + 2] - z);
            // a trunk: a post of radius r; a boulder: a dome as high as `top` over a disc of radius r
            const rr = tree ? r : r * Math.sqrt(Math.max(0, 1 - (y / top) * (y / top)));
            const dd = rr - h - TREE_TOL;
            if (dd > d) { d = dd; hx = W[i]; hy = W[i + 1]; hz = W[i + 2]; }
          }
        }
        if (d > 0) note(`${A.kind} ${p.name} | ${tree ? 'tree' : 'boulder'} | ${tree ? o.fk + ' trunk' : 'standing boulder'}`, d, A, hx, hz, 0, hy);
      }
    }
  }
  if (!only) FIRST = false;
}

// ---------------------------------------------------------------- the scenes
const lim = () => S.size / 2 - 3;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function paintAhead(m, near, far, w = 1.2) {
  const p = m.root.position, h = m.heading || 0, fx = Math.sin(h), fz = Math.cos(h), L = lim(), ox = S.ox || 0, oz = S.oz || 0;
  const x0 = clamp(p.x + fx * near, ox - L, ox + L), z0 = clamp(p.z + fz * near, oz - L, oz + L);
  const x1 = clamp(p.x + fx * far, ox - L, ox + L), z1 = clamp(p.z + fz * far, oz - L, oz + L);
  return paintLine(m, x0, z0, x1, z1, w);
}
function paintLine(m, x0, z0, x1, z1, w = 1.2) {
  const reg = new Region(S.size), L = Math.hypot(x1 - x0, z1 - z0) || 1;
  reg.line(x0, z0, x1, z1, w, 0.3);
  reg.stroke = { x: x0, z: z0, base: S.heightAt(x0, z0), dx: (x1 - x0) / L, dz: (z1 - z0) / L };
  X.select(m);
  if (X.input.areaOrder(m, reg)) return true;
  return m.command ? m.command(new V(x1, 0, z1)) : false;
}
function paintSpot(m, x, z, r) {
  const reg = new Region(S.size);
  reg.stamp(x, z, r, 0.3);
  reg.stroke = { x, z, base: S.heightAt(x, z), dx: 1, dz: 0 };
  X.select(m);
  return X.input.areaOrder(m, reg) || (m.command ? m.command(new V(x, 0, z)) : false);
}
// frames, with a look every EVERY frames
let fno = 0;
function play(sec, tick) { for (let i = 0, n = Math.round(sec * 60); i < n; i++) { if (tick) tick(); frame(); T += 1 / 60; if (++fno % EVERY === 0) look(); } }

if (SCENE === 'sandbox-work') {
  // as tools/check.mjs's heavy scene: every machine on a long painted work area, the crane carrying props about, one
  // finger shovelling, dragging, pouring and tipping; every 20 s the idle ones get a new area the other way
  run(2); look();
  for (const m of X.fleet) if (m !== X.crane) paintAhead(m, 3, 12);
  const tools = ['shovel', 'push', 'water', 'bucket', 'shovel', 'water'];
  let ti = 0, ft = 0, pid = 1, ct = 0, leg = 0, rt = 0, turn = 0;
  const ev = (x, y) => ({ pointerId: pid, pointerType: 'touch', clientX: x, clientY: y, width: 1, height: 1, button: 0, preventDefault() {} });
  play(SECS, () => {
    const c = X.crane;
    if (c && (ct += 1 / 60) >= 5) {
      ct = 0;
      const toys = ((propsOf() || {}).toys || []).filter((y) => y.st !== 'gone' && y.obj);
      const d = (y) => Math.hypot(y.obj.position.x - c.root.position.x, y.obj.position.z - c.root.position.z);
      if (leg++ % 2 === 0 && toys.length) c.command(toys.sort((a, b) => d(a) - d(b))[0].obj.position.clone());
      else c.command(new V(c.root.position.x + Math.sin(leg) * 6, 0, c.root.position.z + Math.cos(leg) * 6));
    }
    if ((rt += 1 / 60) >= 20) {
      rt = 0; turn++;
      for (const m of X.fleet) if (m !== X.crane && m !== X.excavator && !(m.steps && m.steps.length) && !m.area) { m.heading = (m.heading || 0) + Math.PI * (0.5 + 0.5 * (turn % 2)); paintAhead(m, 2, 10); }
    }
    const cx = 512 + Math.sin(ti * 1.7) * 220, cy = 400 + Math.cos(ti * 1.3) * 120;
    ft++;
    if (ft === 1) { X.select(tools[ti % tools.length]); pid++; X.input.down(ev(cx, cy)); }
    else if (ft < 70) X.input.move(ev(cx + ft / 70 * 260 * Math.cos(ti), cy + ft / 70 * 140 * Math.sin(ti)));
    else if (ft === 70) X.input.up(ev(cx + 260 * Math.cos(ti), cy + 140 * Math.sin(ti)));
    else if (ft > 80) { ft = 0; ti++; }
  });
} else if (SCENE === 'sandbox-drive') {
  // traffic: every machine sent across the yard through the middle, where the paths cross, then to new spots
  run(2); look();
  let sd = SEED; const rnd = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
  const send = (first) => {
    for (const m of X.fleet) {
      if (m === X.crane || m === X.excavator || !(m.goTo || m.command)) continue;
      const p = m.root.position, L = lim();
      const x = first ? clamp(-p.x * 0.9, -L, L) : (rnd() * 2 - 1) * L, z = first ? clamp(-p.z * 0.9, -L, L) : (rnd() * 2 - 1) * L;
      X.select(m);
      if (m.goTo) m.goTo(new V(x, 0, z)); else m.command(new V(x, 0, z));
    }
  };
  send(true);
  let rt = 0;
  play(SECS, () => { if ((rt += 1 / 60) >= SECS / 3) { rt = 0; send(false); } });
} else if (PRESERVE) {
  // one machine at a time (the sim window follows the machine being watched; machines outside it stand still), set down
  // beside standing trees or a boulder and given work there: the feller buncher cuts trees and the log truck loads the
  // logs, the rock breaker breaks a boulder, the diggers and blades work a strip through a tree or a boulder, and the
  // trucks drive through a stand of trees
  X.weather && X.weather.set && X.weather.set('clear', true);
  run(1); look();
  const G = S.ground, g = {}, kinds = S.ground.flora && S.ground.flora.kinds;
  const near = (kindsWanted, R = 70) => {
    const out = [];
    for (const k of kindsWanted) {
      const it = kinds && kinds[k] && kinds[k].items;
      if (!it) continue;
      for (let i = 0; i < it.n; i++) if (it.alive[i] && Math.hypot(it.x[i], it.z[i]) < R) out.push({ k, x: it.x[i], z: it.z[i] });
    }
    return out;
  };
  const TREES = near(['pine', 'leafy', 'bigtree', 'palm', 'snowpine']), BOULDERS = near(['boulder']);
  let sd = SEED; const rnd = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
  const used = [];
  // a spot `off` from target c where machine m can stand (open, flat enough, dry), facing c
  const standBy = (m, c, off) => {
    for (let k = 0; k < 12; k++) {
      const a = rnd() * Math.PI * 2, sx = c.x - Math.sin(a) * off, sz = c.z - Math.cos(a) * off;
      if (G && G.at) { G.at(sx, sz, g); if (!g.on || g.obstacle || g.slope > 0.35 || g.water > 0.02) continue; }
      return { sx, sz, h: a };
    }
    return null;
  };
  // set down, and checked: it must not already be in a tree, a boulder or another machine (else the clip is the
  // scene's, not the machine's); up to a dozen spots are tried
  const place = (m, c, off) => {
    // no open spot: it goes back where it was (left on the last spot tried, it stood in a tree for the rest of the run)
    const p0 = m.root.position.clone(), h0 = m.heading;
    const back = () => { m.root.position.copy(p0); m.heading = h0; if (m.steps) m.steps.length = 0; frame(); return null; };
    for (let k = 0; k < 12; k++) {
      const at = standBy(m, c, off);
      if (!at) return back();
      m.root.position.set(at.sx, S.heightAt(at.sx, at.sz), at.sz); m.heading = at.h;
      if (m.steps) m.steps.length = 0;
      if (X.preserve && X.preserve.cam) X.preserve.cam.follow = m;
      run(1.5);
      m.root.position.set(at.sx, groundAt(at.sx, at.sz), at.sz); m.heading = at.h;
      if (m.steps) m.steps.length = 0;
      frame();
      PROBE = { d: 0 }; look(m); const d = PROBE.d; PROBE = null;
      if (d === 0) return at;
    }
    return back();
  };
  const pick = (list) => { const L = list.filter((c) => !used.some((u) => Math.hypot(u.x - c.x, u.z - c.z) < 12)); const c = L[Math.floor(rnd() * L.length)] || list[0]; if (c) used.push(c); return c; };
  const byKind = (k) => X.fleet.filter((m) => m.kind === k && m.root);
  const slot = Math.max(10, SECS / 3);
  const jobs = [];
  for (const m of byKind('feller')) jobs.push(() => {
    const c = pick(TREES); if (!c) return;
    if (!place(m, c, 4.5)) return;
    paintSpot(m, c.x, c.z, 2.5); play(slot * 1.5);
    for (const lt of byKind('logtruck')) { if (!place(lt, c, 6.5)) continue; paintSpot(lt, c.x, c.z, 3); play(slot * 1.5); }
  });
  for (const m of byKind('rockbreaker')) jobs.push(() => {
    const c = pick(BOULDERS); if (!c) return;
    if (!place(m, c, 3.5)) return;
    paintSpot(m, c.x, c.z, 1.5); play(slot);
  });
  for (const k of ['excavator', 'bulldozer', 'loader', 'skidsteer', 'backhoe', 'grader', 'snowplow']) {
    byKind(k).slice(0, 1).forEach((m, i) => jobs.push(() => {
      const c = pick(jobs.length % 2 ? BOULDERS : TREES) || pick(TREES); if (!c) return;
      const at = place(m, c, 4); if (!at) return;
      const ux = Math.sin(at.h), uz = Math.cos(at.h);
      paintLine(m, at.sx + ux * 2, at.sz + uz * 2, c.x + ux * 3, c.z + uz * 3, 1.2);
      play(slot);
    }));
  }
  for (const k of ['pickup', 'dumptruck', 'flatbed', 'mixer', 'watertruck', 'roller']) {
    byKind(k).slice(0, 1).forEach((m) => jobs.push(() => {
      const c = pick(TREES); if (!c) return;
      const at = place(m, c, 5); if (!at) return;
      const ux = Math.sin(at.h), uz = Math.cos(at.h);
      X.select(m);
      (m.goTo || m.command).call(m, new V(c.x + ux * 7, 0, c.z + uz * 7));
      play(slot * 0.7);
    }));
  }
  for (const j of jobs) j();
}
fs.writeFileSync(process.env.COLLIDE_OUT, JSON.stringify({ scene: SCENE, found: [...FOUND.values()], seen: SEEN }));
process.exit(0);
