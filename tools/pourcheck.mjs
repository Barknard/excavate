// Excavate's pour check (Lane U, row 48): the cement mixer pours a brushed line, then a brushed L, the way a pump truck
// does, and a fresh pour is no-drive until it sets.
//   node tools/pourcheck.mjs [--json]
// Boots the sandbox headless with fixed dice (like check.mjs heavy), brushes each shape on the flattest open ground near
// the mixer, lets it work, then measures: it took the order and finished, how much of what it added landed inside the
// brushed cells, how even the layer is over the cells and along the stroke, sand kept, and that the cells read as fresh
// (no-drive) while it pours and not once SET_TIME has passed. Prints one line a check; exit 1 if any fails or the game
// fails to boot. About 15 s. Needs Node 18+ (the game's modules load with a stand-in for three, as in check.mjs).
import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath, pathToFileURL } from 'url';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const JSONOUT = process.argv.includes('--json');
let seed = +(process.env.SEED || 12345); Math.random = () => { seed = (seed + 0x6d2b79f5) | 0; let r = Math.imul(seed ^ (seed >>> 15), 1 | seed); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
const RUN = fs.mkdtempSync(path.join(os.tmpdir(), 'excavate-pour-'));
let failed = 0;
const check = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) failed++; };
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
globalThis.location = { protocol: 'http:', hostname: 'x', search: '?skip=1' };
globalThis.__t = 0; Object.defineProperty(globalThis, 'performance', { value: { now: () => globalThis.__t }, configurable: true });
let raf = null; globalThis.requestAnimationFrame = (f) => { raf = f; };
await import(pathToFileURL(path.join(RUN, 'src/main.js')).href);
const X = globalThis.excavate;
let t = 0;
const run = (sec) => { for (let i = 0; i < Math.round(sec * 60); i++) { t += 1000 / 60; globalThis.__t = t; raf(t); } };
run(4);
const out = { nan: [] };

  // the mixer pours a brushed line, then a brushed L, each on the flattest open ground near it; for each: how much of
  // the added height is inside the brushed cells, how even it is over the cells and along the stroke
  const { Region } = await import(pathToFileURL(path.join(RUN, 'src/region.js')).href);
  const PF = await import(pathToFileURL(path.join(RUN, 'src/machines/pump.js')).href), seenFresh = new Set();
  const S = X.sand, M = X.fleet.find((m) => m.kind === 'mixer');
  const mass = () => S.totalSand() + X.particles.grains.inFlight() + X.fleet.reduce((s, m) => s + (m.load || 0), 0);
  const lim = S.size / 2 - 4, used = [];
  const brush = (L) => {
    // the stroke goes the way the mixer faces, a few units off its side; tried round it, the flattest open place wins
    let best = null;
    for (let a = 0; a < 12; a++) for (const d of [7, 10]) {
      const h = M.heading + a * Math.PI / 6, fx = Math.sin(h), fz = Math.cos(h), sx = fz, sz = -fx, P = M.root.position;
      const x0 = P.x + Math.sin(M.heading + a * Math.PI / 6 + 1.2) * d, z0 = P.z + Math.cos(M.heading + a * Math.PI / 6 + 1.2) * d;
      const pts = L ? [[x0, z0], [x0 + fx * 7, z0 + fz * 7], [x0 + fx * 7 + sx * 5, z0 + fz * 7 + sz * 5]] : [[x0, z0], [x0 + fx * 9, z0 + fz * 9]];
      if (pts.some(([x, z]) => Math.abs(x) > lim || Math.abs(z) > lim)) continue;
      const reg = new Region(S.size);
      for (let k = 1; k < pts.length; k++) reg.line(pts[k - 1][0], pts[k - 1][1], pts[k][0], pts[k][1], 1.1);
      let bad = 0, g0 = Infinity, g1 = -Infinity;
      for (const c of reg.list) {
        const x = reg.cx(c), z = reg.cz(c), g = S.heightAt(x, z);
        g0 = Math.min(g0, g); g1 = Math.max(g1, g);
        bad += Math.abs(S.heightAt(x + 0.5, z) - S.heightAt(x - 0.5, z)) + Math.abs(S.heightAt(x, z + 0.5) - S.heightAt(x, z - 0.5));
        if (S.w[S.idx(...S.toCell(x, z).map(Math.round))] > 0.01) bad += 5;
        for (const o of X.fleet) if (o !== M && Math.hypot(o.root.position.x - x, o.root.position.z - z) < 4.5) bad += 5;
        for (const u of used) if (u.contains(x, z, 2)) bad += 5;
      }
      const sc = bad / reg.count + (g1 - g0) * 0.2;
      if (!best || sc < best.sc) best = { sc, reg, pts };
    }
    const { reg, pts } = best, [x0, z0] = pts[0], [x1, z1] = pts[1], len = Math.hypot(x1 - x0, z1 - z0);
    reg.stroke = { x: x0, z: z0, base: S.heightAt(x0, z0), dx: (x1 - x0) / len, dz: (z1 - z0) / len };
    used.push(reg);
    return best;
  };
  out.pour = [];
  for (const L of process.env.ONLY === 'line' ? [false] : process.env.ONLY === 'L' ? [true] : [false, true]) {
    const { reg, pts } = brush(L), h0 = S.h.slice(), m0 = mass();
    X.select(M);
    const took = X.input.areaOrder(M, reg);
    const setups = []; let hp = null, job = null; { const f = M.startSetup.bind(M); M.startSetup = (o, P) => { if (!hp) hp = S.h.slice(); job = o.pump; setups.push([+M.root.position.x.toFixed(1), +M.root.position.z.toFixed(1), +(((M.heading - Math.atan2(reg.stroke.dx, reg.stroke.dz)) % Math.PI + Math.PI) % Math.PI).toFixed(2), o.pump.skip.size]); return f(o, P); }; }
    let t1 = 0;
    let mixT = 0; for (; t1 < 240; t1 += 1) { for (let q = 0; q < 10; q++) { run(0.1); if (M.drumSpeed === 3 && M.state === 'working') mixT += 0.1; } if (L && PF.onFresh && t1 % 2 === 0) for (const c of reg.list) if (PF.onFresh(reg.cx(c), reg.cz(c))) seenFresh.add(c); if (t1 > 3 && M.state === 'ready' && !M.orders.length) break; }
    const per = new Map();
    let inS = 0, outS = 0, outP = 0; const spill = [];
    for (let j = 0; j < S.n; j++) for (let i = 0; i < S.n; i++) {
      const k = j * S.n + i, d = S.h[k] - h0[k], [x, z] = S.toWorld(i, j);
      if (reg.contains(x, z)) { inS += d; const c = reg.cellOf(x, z); per.set(c, (per.get(c) || 0) + d); }
      else if (d > 0 && reg.contains(x, z, 3)) { outS += d; spill.push([+x.toFixed(1), +z.toFixed(1), +d.toFixed(3), +reg.dist?.(x, z)?.toFixed?.(2) || 0]); if (hp && S.h[k] - hp[k] > 0) outP += S.h[k] - hp[k]; }
    }
    const cells = [...per.values()].map((v) => v * S.dx * S.dx / 0.25), mean = cells.reduce((a, b) => a + b, 0) / cells.length;
    const sd = Math.sqrt(cells.reduce((a, b) => a + (b - mean) ** 2, 0) / cells.length);
    // along the stroke: the cells in six stretches from where it began, each stretch's average
    const [x0, z0] = pts[0], [xe, ze] = pts[pts.length - 1], st = reg.stroke, bins = [0, 0, 0, 0, 0, 0], bn = [0, 0, 0, 0, 0, 0];
    let u0 = Infinity, u1 = -Infinity;
    for (const c of per.keys()) { const u = (reg.cx(c) - x0) * st.dx + (reg.cz(c) - z0) * st.dz; u0 = Math.min(u0, u); u1 = Math.max(u1, u); }
    for (const [c, v] of per) { const u = (reg.cx(c) - x0) * st.dx + (reg.cz(c) - z0) * st.dz, b = Math.min(5, Math.floor((u - u0) / (u1 - u0 + 1e-6) * 6)); bins[b] += v * S.dx * S.dx / 0.25; bn[b]++; }
    const along = bins.map((b, i) => b / Math.max(1, bn[i]));
    out.pour.push({ shape: L ? 'L' : 'line', took, secs: t1, mixPause: +mixT.toFixed(1), cells: reg.count, inFrac: +(inS / Math.max(1e-6, inS + outS)).toFixed(3), inPark: +(inS / Math.max(1e-6, inS + outP)).toFixed(3), mean: +mean.toFixed(3),
      cv: +(sd / Math.max(1e-6, mean)).toFixed(3), low: +(cells.filter((v) => v < mean * 0.3).length / cells.length).toFixed(3),
      along: +(Math.min(...along) / Math.max(1e-6, Math.max(...along))).toFixed(3), drift: +(mass() - m0).toFixed(3), end: [xe, ze].map((v) => +v.toFixed(1)), setups, bare: [...per].filter(([c, v]) => v * S.dx * S.dx / 0.25 < mean * 0.3).map(([c, v]) => [+reg.cx(c).toFixed(1), +reg.cz(c).toFixed(1), +(v * S.dx * S.dx / 0.25).toFixed(3), job && job.done.has(c) ? 'done' : 'not', job ? +(job.got.get(c) || 0).toFixed(3) : -1]), per: job && job.per, spill: undefined });
  }
  for (const m of X.fleet) if (!Number.isFinite(m.root.position.x)) out.nan.push(m.kind);
  // Eddie: a fresh pour is no-drive until it sets: the last shape's cells read as fresh now, and not once it has set
  { const P = await import(pathToFileURL(path.join(RUN, 'src/machines/pump.js')).href);
    if (P.onFresh) {
      const reg = used[used.length - 1], cs = reg.list.filter((c) => S.inside(reg.cx(c), reg.cz(c)));
      out.freshNow = cs.filter((c) => seenFresh.has(c)).length / cs.length;
      run(P.SET_TIME + 5);
      out.freshLater = cs.filter((c) => P.onFresh(reg.cx(c), reg.cz(c))).length / cs.length;
    } }

for (const r of out.pour) {
  const tag = r.shape;
  if (JSONOUT) console.log(JSON.stringify(r));
  check(r.took, `${tag}: the mixer took the brushed shape`);
  check(r.secs < 240, `${tag}: done pouring within 240 s (${r.secs})`);
  check(r.mean > 0.08, `${tag}: poured something (${r.mean} high on average)`);
  check(r.inFrac >= 0.85, `${tag}: ${Math.round(r.inFrac * 100)}% of the pour inside the brushed cells`);
  check(r.cv <= 0.45 && r.low <= 0.1, `${tag}: even over the cells (spread ${r.cv}, ${Math.round(r.low * 100)}% nearly bare)`);
  check(r.along >= 0.6, `${tag}: even along the stroke (thinnest ${Math.round(r.along * 100)}% of the thickest)`);
  check(Math.abs(r.drift) <= 0.5, `${tag}: sand kept (${r.drift})`);
}
if (out.freshNow !== undefined) {
  if (JSONOUT) console.log(JSON.stringify({ freshNow: out.freshNow, freshLater: out.freshLater }));
  check(out.freshNow >= 0.8, `the fresh pour reads as no-drive (${Math.round(out.freshNow * 100)}% of its cells)`);
  check(out.freshLater === 0, `and not once it has set (${Math.round(out.freshLater * 100)}% still)`);
}
check(!out.nan.length, 'no NaN ' + out.nan.join(' '));

} catch (e) {
  console.log('FAIL the sandbox did not boot or run: ' + (e && e.stack || e));
  failed++;
}
fs.rmSync(RUN, { recursive: true, force: true });
console.log(failed ? failed + ' failed' : 'all passed');
process.exit(failed ? 1 : 0);
