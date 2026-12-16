// Excavate's load variety check (row 78, Eddie Dec 16: "each bucket scoop looks identical to the last ... even each dump
// truck load should look different"). Diggers fill a dump truck on several ground kinds, with and without ?grains=mpm,
// and every bucketful, truck load and dumped pile is measured and compared with the others of its kind.
//   node tools/loadcheck.mjs [--json] [--only mpm|off] [--secs N]        SEEDS=1 (default; a list like 1,2 runs more)
//   JSONFILE=path with --json writes the JSON there (RAW=1 adds every scoop, load and pile)
// What is measured (none of it knows how the game draws the sand, so it keeps working as row 78 changes the drawing):
//   the heap   rays down the bucket's or bed's own up axis (at the last moment it is carried, just before it tips;
//              in its own frame, so a scoop carried at another angle measures the same) hit whatever is drawn there: the machine's own meshes and the drawn sand (grains, material points,
//              their skin). Meshes already showing when the bucket or bed was empty count as steel; anything else
//              above the steel is the heap, so each ray gives a thickness: a heap map.
//   its shape  the heap map stretched over its own footprint and divided by its own top: two heaps that are the same
//              shape blown up or shrunk (one ball scaled, as before row 78) give the same shape.
//   fill       how full: the load carried just before the pour / capacity for a bucketful (what spilt on the way
//              up is gone by then), load at tipping for a truck.
//   spill      for a bucketful poured over the truck, the share that never got into the bed (3 s for sand in flight).
//   the pile   where a truck tips, the ground before and 6 s after, in the truck's frame: how much it rose and the
//              shape of the rise (stretched and divided the same way).
// Two of a kind are twins when their shapes are within TWIN of each other (root mean square over the shape grid, 0
// to 1) and their fills within 3 % of capacity: a child would see the same scoop twice.
// Pass mark, per kind (bucketful, truck load, pile): at least 3 of them, twins in at most 1 % of the pairs, and fills
// that vary (coefficient of variation at least 0.08 for bucketfuls, 0.05 for truck loads). Prints one line a check; exit 1 if any fails, or 0 with
// --report (measuring only). Each scene runs in its own process, four at a time. About 3 to 5 minutes.
// Pictures: tools/loadshots.cjs (a real browser) saves side-by-side pictures of the same moments.
import fs from 'fs';
import path from 'path';
import os from 'os';
import { spawn } from 'child_process';
import { fileURLToPath, pathToFileURL } from 'url';

const ME = fileURLToPath(import.meta.url);
const GAME = process.env.GAME ? path.resolve(process.env.GAME) : path.resolve(path.dirname(ME), '..');
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const JSONOUT = argv.includes('--json'), REPORT = argv.includes('--report');
const SECS = +opt('--secs', 260);
const TWIN = 0.06, TWIN_SHARE = 0.01, FILL_CV = { bucket: 0.08, bed: 0.05 }, FILL_SAME = 0.03;
// digger, ground kind (materials.js GROUND index: 0 sand, 1 soil, 2 gravel, 3 clay), wetness 0..1
const BASE = [
  { name: 'excavator, dry sand', kind: 'excavator', g: 0, wet: 0.05 },
  { name: 'excavator, wet sand', kind: 'excavator', g: 0, wet: 0.6 },
  { name: 'excavator, clay', kind: 'excavator', g: 3, wet: 0.35 },
  { name: 'excavator, gravel', kind: 'excavator', g: 2, wet: 0.1 },
  { name: 'wheel loader, soil', kind: 'loader', g: 1, wet: 0.2 },
  { name: 'wheel loader, wet sand', kind: 'loader', g: 0, wet: 0.6 },
  { name: 'skid steer, sand', kind: 'skidsteer', g: 0, wet: 0.1 },
  { name: 'backhoe, soil', kind: 'backhoe', g: 1, wet: 0.2 },
];
const MODES = opt('--only', '') ? [opt('--only')] : ['off', 'mpm'];
const SEEDS = (process.env.SEEDS || '1').split(',').map(Number);
const SCENES = [];
for (const mode of MODES) for (const seed of SEEDS) BASE.forEach((b, si) => SCENES.push({ ...b, mode, seed, si }));

// ------------------------------------------------------------------------------------------------- shape maths
// a heap map: { n, c (cell size), t: Float32Array thickness } on a square grid centred on the holder, heading frame
function shapeOf(H) {
  // footprint: cells thicker than 1 cm; stretched to a G x G grid over its bounding box, divided by the top
  const { n, t } = H; let i0 = n, i1 = -1, j0 = n, j1 = -1, top = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const v = t[j * n + i]; if (v > 0.01) { i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j); top = Math.max(top, v); } }
  if (i1 < 0) return null;
  const G = 12, s = new Float32Array(G * G);
  const at = (x, y) => { const a = Math.floor(x), b = Math.floor(y), fx = x - a, fy = y - b, g = (p, q) => t[Math.min(n - 1, Math.max(0, q)) * n + Math.min(n - 1, Math.max(0, p))];
    return (g(a, b) * (1 - fx) + g(a + 1, b) * fx) * (1 - fy) + (g(a, b + 1) * (1 - fx) + g(a + 1, b + 1) * fx) * fy; };
  for (let v = 0; v < G; v++) for (let u = 0; u < G; u++) s[v * G + u] = at(i0 - 0.5 + (i1 - i0 + 1) * (u + 0.5) / G, j0 - 0.5 + (j1 - j0 + 1) * (v + 0.5) / G) / top;
  return { s, top, w: (i1 - i0 + 1) * H.c, l: (j1 - j0 + 1) * H.c };
}
const dist = (a, b) => { let q = 0; for (let k = 0; k < a.length; k++) q += (a[k] - b[k]) ** 2; return Math.sqrt(q / a.length); };
const cv = (xs) => { const m = xs.reduce((p, x) => p + x, 0) / xs.length; return m > 0 ? Math.sqrt(xs.reduce((p, x) => p + (x - m) ** 2, 0) / xs.length) / m : 0; };

if (process.env.LSCENE === undefined) {
  // ------------------------------------------------------------------------------------------- the parent
  let failed = 0;
  const lines = [];
  const check = (c, msg) => { lines.push((c ? 'ok   ' : 'FAIL ') + msg); if (!c) failed++; };
  const res = new Array(SCENES.length);
  let next = 0;
  const one = (i) => new Promise((done) => {
    const ch = spawn(process.execPath, [ME, ...argv], { env: { ...process.env, LSCENE: String(i) }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    ch.stdout.on('data', (d) => { out += d; }); ch.stderr.on('data', (d) => { err += d; });
    const kill = setTimeout(() => ch.kill('SIGKILL'), 1200000);
    ch.on('close', () => { clearTimeout(kill); const m = out.match(/^LRESULT (.*)$/m); res[i] = m ? JSON.parse(m[1]) : { error: (err || out).slice(-800) }; done(); });
  });
  const worker = async () => { while (next < SCENES.length) await one(next++); };
  await Promise.all(Array.from({ length: Math.min(+(process.env.JOBS || 4), SCENES.length) }, worker));
  const out = { scenes: [], kinds: {} };
  for (const mode of MODES) {
    const all = { bucket: [], bed: [], pile: [] };
    res.forEach((r, i) => {
      const S = SCENES[i]; if (S.mode !== mode) return;
      if (r.error) { check(false, `${mode}: ${S.name} ran (${r.error.replace(/\s+/g, ' ').slice(-300)})`); return; }
      out.scenes.push({ mode, name: S.name, seed: S.seed, scoops: r.scoops.length, loads: r.loads.length, piles: r.piles.length, nan: r.nan });
      for (const e of r.scoops) all.bucket.push({ ...e, from: S.name });
      for (const e of r.loads) all.bed.push({ ...e, from: S.name });
      for (const e of r.piles) all.pile.push({ ...e, from: S.name });
      if (r.nan) check(false, `${mode}: ${S.name}: no NaN`);
    });
    const label = { bucket: 'bucketfuls', bed: 'truck loads', pile: 'dumped piles' };
    for (const k of ['bucket', 'bed', 'pile']) {
      const L = all[k].filter((e) => e.shape);
      const fills = L.map((e) => e.fill);
      // twins are counted within one digger kind for bucketfuls (an excavator's scoop and a skid steer's are different
      // buckets), across everything for beds and piles
      let pairs = 0, twins = 0, near = Infinity, nearPair = null;
      for (let a = 0; a < L.length; a++) for (let b = a + 1; b < L.length; b++) {
        if (k === 'bucket' && L[a].digger !== L[b].digger) continue;
        pairs++;
        const d = dist(L[a].shape, L[b].shape);
        if (d < near) { near = d; nearPair = [L[a].from, L[b].from]; }
        if (d < TWIN && (k === 'pile' || Math.abs(L[a].fill - L[b].fill) < FILL_SAME)) twins++;
      }
      const sum = { n: L.length, missed: all[k].length - L.length, pairs, twins, nearest: Number.isFinite(near) ? +near.toFixed(3) : null, nearPair, fillCV: fills.length ? +cv(fills).toFixed(3) : 0,
        fill: fills.length ? [+Math.min(...fills).toFixed(2), +Math.max(...fills).toFixed(2)] : null };
      if (k === 'bucket') { const sp = L.map((e) => e.spill).filter((x) => x != null); sum.spill = sp.length ? [+Math.min(...sp).toFixed(2), +Math.max(...sp).toFixed(2)] : null; sum.spillCV = sp.length ? +cv(sp.map((x) => x + 0.01)).toFixed(3) : 0; }
      if (k === 'pile') { const r = L.map((e) => e.rise); sum.rise = r.length ? [+Math.min(...r).toFixed(2), +Math.max(...r).toFixed(2)] : null; }
      out.kinds[mode + ' ' + k] = sum;
      const name = `${mode === 'mpm' ? 'particle sand' : 'grains off'}: ${label[k]}`;
      check(L.length >= 3, `${name}: measured ${L.length} (at least 3${sum.missed ? `, ${sum.missed} with nothing drawn` : ''})`);
      if (L.length >= 2) check(twins <= TWIN_SHARE * pairs, `${name}: no two look the same (${twins} twin pairs of ${pairs}, ${(100 * twins / Math.max(1, pairs)).toFixed(1)} %, at most ${100 * TWIN_SHARE} %; nearest shapes ${sum.nearest}, twins under ${TWIN})`);
      if (k !== 'pile' && L.length >= 2) check(sum.fillCV >= FILL_CV[k], `${name}: fills vary (${sum.fill[0]} to ${sum.fill[1]} full, variation ${sum.fillCV}, at least ${FILL_CV[k]})`);
      if (k === 'bucket' && sum.spill) lines.push(`     ${name}: spill over the truck ${sum.spill[0]} to ${sum.spill[1]} of a bucketful (variation ${sum.spillCV})`);
      if (k === 'pile' && sum.rise) lines.push(`     ${name}: piles rise ${sum.rise[0]} to ${sum.rise[1]} m`);
    }
  }
  for (const l of lines) console.log(l);
  if (JSONOUT) {   // JSONFILE=path writes it there; on a pipe, write it all out (a piped console.log is cut at 64 KB on exit)
    const buf = Buffer.from(JSON.stringify({ ...out, raw: process.env.RAW ? res : undefined }) + '\n');
    if (process.env.JSONFILE) fs.writeFileSync(process.env.JSONFILE, buf);
    else for (let o = 0; o < buf.length;) { try { o += fs.writeSync(1, buf, o); } catch (e) { if (e.code !== 'EAGAIN') throw e; } }
  }
  console.log(failed ? `${failed} failed${REPORT ? ' (report only)' : ''}` : 'all passed');
  process.exit(failed && !REPORT ? 1 : 0);
}

// ------------------------------------------------------------------------------------------------- one scene (child)
const S = SCENES[+process.env.LSCENE];
let seed = S.seed * 7919 + 13 + S.si * 104729;   // each scene its own dice (else dry and wet sand bucketfuls come out alike)
 Math.random = () => { seed = (seed + 0x6d2b79f5) | 0; let r = Math.imul(seed ^ (seed >>> 15), 1 | seed); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
const RUN = fs.mkdtempSync(path.join(os.tmpdir(), 'excavate-load-'));
try {
  fs.mkdirSync(path.join(RUN, 'node_modules/three'), { recursive: true });
  fs.writeFileSync(path.join(RUN, 'node_modules/three/package.json'), '{"name":"three","type":"module","main":"index.js"}');
  fs.writeFileSync(path.join(RUN, 'node_modules/three/index.js'), `export * from ${JSON.stringify(pathToFileURL(path.join(GAME, 'vendor/three.min.js')).href)};
export class WebGLRenderer { constructor() { this.shadowMap = {}; this.pr = 1; } setPixelRatio(p) { this.pr = p; } getPixelRatio() { return this.pr; } setSize() {} render(scene) { scene.updateMatrixWorld(); } }\n`);
  fs.cpSync(path.join(GAME, 'src'), path.join(RUN, 'src'), { recursive: true });
  fs.writeFileSync(path.join(RUN, 'package.json'), '{"type":"module"}');
  const ctx2d = new Proxy({}, { get: (t, k) => k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern' ? () => ({ addColorStop() {} }) : k === 'getImageData' ? () => ({ data: new Uint8ClampedArray(4) }) : k === 'createImageData' ? (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : k === 'measureText' ? () => ({ width: 10 }) : (typeof k === 'string' && /^[a-z]/.test(k) ? (() => {}) : undefined), set: () => true });
  const mkEl = () => ({ width: 0, height: 0, style: { setProperty() {} }, setAttribute() {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, getContext: () => ctx2d, addEventListener() {}, removeEventListener() {}, appendChild() {}, remove() {}, querySelectorAll: () => [], querySelector: () => ({ dataset: {} }), getBoundingClientRect: () => ({ left: 0, top: 0, width: 1024, height: 768, bottom: 768, right: 1024 }), setPointerCapture() {} });
  const canvas = mkEl();
  globalThis.document = { createElement: mkEl, createElementNS: mkEl, getElementById: () => canvas, head: mkEl(), body: mkEl(), addEventListener() {}, hidden: false };
  globalThis.cancelAnimationFrame = () => {};
  globalThis.window = globalThis; Object.defineProperty(globalThis, 'navigator', { value: { vibrate() {} }, configurable: true });
  globalThis.innerWidth = 1024; globalThis.innerHeight = 768; globalThis.devicePixelRatio = 2; globalThis.addEventListener = () => {};
  const store = {}; globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
  globalThis.location = { protocol: 'http:', hostname: 'x', search: '?newmachines=1&skip=1&season=summer' + (S.mode === 'mpm' ? '&grains=mpm' : '') };
  globalThis.__t = 0; Object.defineProperty(globalThis, 'performance', { value: { now: () => globalThis.__t }, configurable: true });
  let raf = null; globalThis.requestAnimationFrame = (f) => { raf = f; };
  const THREE = await import(pathToFileURL(path.join(RUN, 'node_modules/three/index.js')).href);
  await import(pathToFileURL(path.join(RUN, 'src/main.js')).href);
  const X = globalThis.excavate, SD = X.sand;
  let t = 0;
  const run = (sec, each) => { for (let i = 0, n = Math.round(sec * 60); i < n; i++) { t += 1000 / 60; globalThis.__t = t; raf(t); if (each) each(i); } };
  if (X.weather && X.weather.set) X.weather.set('sunny', true);   // the same air every run (the season is pinned to summer above)
  run(2);
  const { Region } = await import(pathToFileURL(path.join(RUN, 'src/region.js')).href);
  const m = X.fleet.find((q) => q.kind === S.kind), T = X.fleet.find((q) => q.kind === 'dumptruck');
  if (!m || !T) throw new Error('no ' + (m ? 'dump truck' : S.kind));
  X.fleet.forEach((o, i) => { if (o !== m && o !== T) { o.root.position.set(-27 + (i % 10) * 5.5, 0, 27 - Math.floor(i / 10) * 5); if (o.orders) o.orders.length = 0; if (o.steps) o.steps.length = 0; } });
  let k = 0;
  for (const toy of X.extras.toys) {
    if (toy.st !== 'out' || Math.abs(toy.x) > 18 || Math.abs(toy.z) > 18) continue;
    toy.x = -29 + (k % 6) * 0.9; toy.z = 29 - Math.floor(k / 6) * 0.9; toy.y = SD.heightAt(toy.x, toy.z); k++;
    X.extras.placeToy(toy);
  }
  m.root.position.set(0, 0, -6); m.heading = 0; m.placeOnGround(1);
  const p = m.root.position;
  // the ground kind and wetness round the dig, a 7 m disc ahead of the digger
  const gx = p.x, gz = p.z + 5;
  for (let j = 0; j < SD.n; j++) for (let i = 0; i < SD.n; i++) {
    const [x, z] = SD.toWorld(i, j); if (Math.hypot(x - gx, z - gz) > 7) continue;
    const c = SD.idx(i, j); SD.mat[c] = S.g; if (SD.m) SD.m[c] = S.wet; if (SD.w) SD.w[c] = 0;
  }
  if (SD.wakeCells) SD.wakeCells(0, 0, SD.n - 1, SD.n - 1);
  if (SD.markDirtyCells) SD.markDirtyCells(0, 0, SD.n - 1, SD.n - 1);
  const reg = new Region(SD.size);
  if (S.kind === 'loader' || S.kind === 'skidsteer') {
    const x0 = p.x, z0 = p.z + 4, x1 = p.x, z1 = p.z + 8;
    reg.line(x0, z0, x1, z1, 1.5, 0.3);
    reg.stroke = { x: x0, z: z0, base: SD.heightAt(x0, z0), dx: 0, dz: 1 };
    T.root.position.set(p.x - 5, T.root.position.y, p.z - 2); T.heading = 0;
  } else {
    // a patch ahead (excavator) or a trench line ahead (backhoe), the truck to the left
    if (S.kind === 'backhoe') { reg.line(p.x, p.z + 4, p.x, p.z + 9, 1.0, 0.3); reg.stroke = { x: p.x, z: p.z + 4, base: SD.heightAt(p.x, p.z + 4), dx: 0, dz: 1 }; }
    else reg.line(p.x - 1.5, p.z + 4.5, p.x + 1.5, p.z + 4.5, 1.6, 0.3);
    T.root.position.set(p.x - 6, T.root.position.y, p.z + 1); T.heading = 0;
  }
  X.fleet.forEach((o) => o.placeOnGround && o.placeOnGround(1));
  X.select(m); X.input.areaOrder(m, reg); X.select(null);

  // --- what draws the sand outside the machines: grains, material points and their skin
  const drawn = new Set();
  const look = (o, depth) => { if (!o || depth > 2 || typeof o !== 'object') return; for (const v of Object.values(o)) { if (v && v.isObject3D && (v.isMesh || v.isInstancedMesh)) drawn.add(v); else if (v && typeof v === 'object' && !v.isObject3D && !Array.isArray(v) && !ArrayBuffer.isView(v) && depth < 2 && v !== X) look(v, depth + 1); } };
  // looked for again at every measure: a drawing may make new meshes as it grows (more points than it had room for)
  const relook = () => { drawn.clear(); look(X.particles, 0); if (X.particles.grains) look(X.particles.grains, 1); };
  relook();
  const shown = (o) => { for (let q = o; q; q = q.parent) if (!q.visible) return false; return true; };
  // a holder: the part a load sits in (the parent of its load mesh, else the bucket or bed); its steel is what shows
  // while it is empty
  const holderOf = (o) => { const lm = (o.part && (o.part('loadMesh') || o.part('hload'))) || null; return (lm && lm.parent) || o.bed || o.bucket || o.hbucket; };
  const steelOf = (h) => { const s = new Set(); h.traverse((q) => { if (q.isMesh && shown(q)) s.add(q); }); return s; };
  const mH = holderOf(m), tH = holderOf(T);
  if (!mH || !tH) throw new Error('no bucket or bed');
  X.scene ? X.scene.updateMatrixWorld() : m.root.updateMatrixWorld(true);
  m.root.updateMatrixWorld(true); T.root.updateMatrixWorld(true);
  const mSteel = steelOf(mH), tSteel = steelOf(tH);
  // the holder's own frame: its steel's box (holder coordinates); rays run down its local y, so the heap is measured
  // the same however the bucket is tipped while carried
  const boxOf = (h, steel) => { h.updateMatrixWorld(true); const inv = new THREE.Matrix4().copy(h.matrixWorld).invert(), b = new THREE.Box3(), mm = new THREE.Matrix4();
    for (const q of steel) { if (!q.geometry.boundingBox) q.geometry.computeBoundingBox(); b.union(q.geometry.boundingBox.clone().applyMatrix4(mm.multiplyMatrices(inv, q.matrixWorld))); }
    return b; };
  const mBox = boxOf(mH, mSteel), tBox = boxOf(tH, tSteel);
  const ray = new THREE.Raycaster(), o3 = new THREE.Vector3(), dir = new THREE.Vector3();
  // the heap map over a holder: n x n rays along one of the holder's own axes (ax 0 x, 1 y, 2 z; sg the side they come
  // from) over its box (a margin round it): thickness of whatever is not steel down to the steel under it. The axis
  // is the bucket's open side: found once, on the first load, as the side that shows the most heap (a bed's is up)
  const heapMap = (h, steel, mach, B, n, ax = 1, sg = 1) => {
    mach.root.updateMatrixWorld(true);
    relook();
    for (const d of drawn) d.updateMatrixWorld(true);
    const targets = [h, ...drawn], M = h.matrixWorld;
    const ua = (ax + 1) % 3, va = (ax + 2) % 3, key = ['x', 'y', 'z'], mg = 0.25;
    const u0 = B.min[key[ua]] - mg, v0 = B.min[key[va]] - mg, su = (B.max[key[ua]] - B.min[key[ua]] + 2 * mg) / n, sv = (B.max[key[va]] - B.min[key[va]] + 2 * mg) / n;
    const a0 = sg > 0 ? B.max[key[ax]] + 1.6 : B.min[key[ax]] - 1.6, far = B.max[key[ax]] - B.min[key[ax]] + 3.2;
    const loc = [0, 0, 0]; loc[ax] = -sg; dir.set(loc[0], loc[1], loc[2]).transformDirection(M);
    const tt = new Float32Array(n * n); let any = false, sum = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      loc[ax] = a0; loc[ua] = u0 + (i + 0.5) * su; loc[va] = v0 + (j + 0.5) * sv;
      o3.set(loc[0], loc[1], loc[2]).applyMatrix4(M);
      ray.set(o3, dir); ray.far = far;
      const hits = ray.intersectObjects(targets, true).filter((q) => shown(q.object));
      let top = null, floor = null;
      for (const q of hits) { if (steel.has(q.object)) { if (top !== null) { floor = q.distance; break; } } else if (top === null) top = q.distance; }
      if (top === null || floor === null) continue;
      const th = Math.max(0, floor - top); tt[j * n + i] = th; sum += th; if (th > 0.01) any = true;
    }
    return any ? { n, c: Math.max(su, sv), t: tt, sum } : null;
  };
  const sides = new Map();   // holder -> [ax, sg]
  const heapOf = (h, steel, mach, B, n) => {
    let s = sides.get(h);
    if (!s) {
      let bestS = null, bestSum = 0;
      for (const ax of [0, 1, 2]) for (const sg of [1, -1]) { const H = heapMap(h, steel, mach, B, 12, ax, sg); if (H && H.sum > bestSum) { bestSum = H.sum; bestS = [ax, sg]; } }
      if (!bestS) return null;
      sides.set(h, s = bestS);
    }
    return heapMap(h, steel, mach, B, n, s[0], s[1]);
  };
  const cap = m.capacity || 46;
  const out = { scoops: [], loads: [], piles: [], nan: false };
  // bucketfuls: the last moment it is carried before it pours (a sample every 20 frames while it holds a load; a
  // load that spills on the way up is measured as it is carried, not as it was dug)
  let peak = 0, held = 0, best = null, sinceS = 99, pouring = false;
  // top: most the bucket held since this carry was sampled; tlTop: the truck's load the last frame the bucket was still
  // at its top (within 3%), i.e. just before the pour starts, so grains already in the bed don't count as this pour's
  let top = 0, tlTop = 0;
  // truck loads: the last map while level and loaded; scooped into this load (for spill)
  let tBest = null, wasTip = false, pile = null, tipT = 0, sp = null;   // sp: the bucketful being poured, for its spill
  const pileGrid = (cx, cz, hd) => { const n = 36, size = 12, c = size / n, g = new Float32Array(n * n), ca = Math.cos(hd), sa = Math.sin(hd);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const u = (i + 0.5) * c - size / 2, v = (j + 0.5) * c - size / 2; g[j * n + i] = SD.heightAt(cx + u * ca + v * sa, cz - u * sa + v * ca); }
    return { n, c, g }; };
  run(SECS, (f) => {
    if (!Number.isFinite(p.x + p.z) || !Number.isFinite(T.root.position.x)) out.nan = true;
    // the digger
    const L = m.load || 0;
    sinceS++;
    if (pouring) { if (L < 0.12 * cap) { pouring = false; peak = L; held = 0; if (sp) sp.end = t; } }
    else if (L > peak) peak = L;
    if (!pouring) { if (L > top) top = L; if (L >= 0.97 * top) tlTop = T.load || 0; }
    if (!pouring && L > 0.12 * cap && sinceS >= 20) { sinceS = 0; held = L; const H = heapOf(mH, mSteel, m, mBox, 28); if (H) best = { H, load: L }; }
    if (!pouring && held > 0.12 * cap && L < 0.5 * held) {
      const sh = best && shapeOf(best.H);
      if (process.env.DUMPMAP && best && !globalThis.__dumped) { globalThis.__dumped = 1; const H = best.H; console.error('box', JSON.stringify(mBox), 'n', H.n); for (let j = 0; j < H.n; j++) console.error(Array.from(H.t.slice(j * H.n, j * H.n + H.n), (v) => v > 0.01 ? Math.min(9, Math.round(v * 10)) : '.').join('')); }
      out.scoops.push({ digger: S.kind, fill: +(held / cap).toFixed(3), dug: +(peak / cap).toFixed(3), shape: sh ? Array.from(sh.s, (x) => +x.toFixed(3)) : null, top: sh ? +sh.top.toFixed(3) : 0, w: sh ? +sh.w.toFixed(2) : 0, l: sh ? +sh.l.toFixed(2) : 0, t: +(t / 1000).toFixed(1) });
      sp = { e: out.scoops[out.scoops.length - 1], peak: held, tl0: Math.min(tlTop, T.load || 0), most: T.load || 0, end: null };
      peak = 0; held = 0; best = null; pouring = true; top = 0;
    }
    // spill: what of a bucketful poured over the truck never got into its bed (grains in flight get 3 s to land)
    if (sp) {
      sp.most = Math.max(sp.most, T.load || 0);
      if ((T.tilt || 0) > 0.05) sp = null;
      else if (sp.end != null && t - sp.end > 3000) { const got = sp.most - sp.tl0; if (got > 0.05 * sp.peak) sp.e.spill = +Math.max(0, 1 - got / sp.peak).toFixed(3); sp = null; }
    }
    // the truck
    const tl = T.load || 0, tip = (T.tilt || 0) > 0.05;
    if (!tip && tl > 0.05 * T.capacity && f % 30 === 0) { const H = heapMap(tH, tSteel, T, tBox, 24, 1, 1); if (H) tBest = { H, load: tl }; }
    if (tip && !wasTip && tl > 0.05 * T.capacity) {
      const sh = tBest && shapeOf(tBest.H);
      out.loads.push({ fill: +(tl / T.capacity).toFixed(3), shape: sh ? Array.from(sh.s, (x) => +x.toFixed(3)) : null, top: sh ? +sh.top.toFixed(3) : 0, w: sh ? +sh.w.toFixed(2) : 0, l: sh ? +sh.l.toFixed(2) : 0, t: +(t / 1000).toFixed(1) });
      tBest = null;
      // the pile: a 12 m square centred 3 m behind the truck, in its frame (wide enough for a pile by the drop flag)
      const hd = T.heading, q = T.root.position, cx = q.x - Math.sin(hd) * 3.2, cz = q.z - Math.cos(hd) * 3.2;
      pile = { cx, cz, hd, before: pileGrid(cx, cz, hd), load: tl }; tipT = 0;
    }
    if (pile) {
      tipT += 1 / 60;
      if (!tip && tipT > 4 && (pile.after = (pile.after || 0) + 1 / 60) > 6) {
        const a = pileGrid(pile.cx, pile.cz, pile.hd), n = a.n, d = new Float32Array(n * n);
        let rise = 0; for (let k = 0; k < d.length; k++) { d[k] = Math.max(0, a.g[k] - pile.before.g[k]); rise = Math.max(rise, d[k]); }
        const sh = shapeOf({ n, c: a.c, t: d });
        out.piles.push({ fill: +(pile.load / T.capacity).toFixed(3), rise: +rise.toFixed(3), shape: sh ? Array.from(sh.s, (x) => +x.toFixed(3)) : null, w: sh ? +sh.w.toFixed(2) : 0, l: sh ? +sh.l.toFixed(2) : 0, t: +(t / 1000).toFixed(1) });
        pile = null;
      }
    }
    wasTip = tip;
  });
  console.log('LRESULT ' + JSON.stringify(out));
} finally { fs.rmSync(RUN, { recursive: true, force: true }); }
process.exit(0);
