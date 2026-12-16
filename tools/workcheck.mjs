// Excavate's work check (Lane U, row 40): with the tree cutter (feller buncher) or the rock breaker picked, a tap on a
// tree or a rock sends it there and it works that very one; a tap on open ground is still a move.
//   node tools/workcheck.mjs [--json]
// Boots the Nature Preserve headless with fixed dice, and for each machine: points the camera at the nearest thing it
// works, taps it on screen (a tree at its crown, a rock on top) through the canvas's own pointer handlers, and runs
// until it is done: the tree is down, the rock is broken. The rock breaker also breaks the nearest standing boulder
// (sent straight to it with workOn: the camera cannot reach every one). Then a tap on open ground: no work. Prints one
// line a check; exit 1 if any fails or the game fails to boot. About 30 s. Needs Node 18+.
import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath, pathToFileURL } from 'url';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const JSONOUT = process.argv.includes('--json');
let seed = +(process.env.SEED || 12345); Math.random = () => { seed = (seed + 0x6d2b79f5) | 0; let r = Math.imul(seed ^ (seed >>> 15), 1 | seed); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
const RUN = fs.mkdtempSync(path.join(os.tmpdir(), 'excavate-work-'));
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
const canvas = mkEl(), listeners = {};
canvas.addEventListener = (ty, f) => { (listeners[ty] = listeners[ty] || []).push(f); };
globalThis.document = { createElement: mkEl, createElementNS: mkEl, getElementById: () => canvas, head: mkEl(), body: mkEl(), addEventListener() {}, hidden: false };
globalThis.cancelAnimationFrame = () => {};
globalThis.window = globalThis; Object.defineProperty(globalThis, 'navigator', { value: { vibrate() {} }, configurable: true });
globalThis.innerWidth = 1024; globalThis.innerHeight = 768; globalThis.devicePixelRatio = 2; globalThis.addEventListener = () => {};
const store = {}; globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
globalThis.location = { protocol: 'http:', hostname: 'x', search: '?preserve=1&skip=1&seed=1297437921' };
globalThis.__t = 0; Object.defineProperty(globalThis, 'performance', { value: { now: () => globalThis.__t }, configurable: true });
let raf = null; globalThis.requestAnimationFrame = (f) => { raf = f; };
await import(pathToFileURL(path.join(RUN, 'src/main.js')).href);
const X = globalThis.excavate;
let t = 0;
const run = (sec) => { for (let i = 0; i < Math.round(sec * 60); i++) { t += 1000 / 60; globalThis.__t = t; raf(t); } };
run(4);
const I = X.input, S = X.sand, V = X.excavator.root.position.constructor;
const { propsOf } = await import(pathToFileURL(path.join(RUN, 'src/machines/kit.js')).href);
const sc = (x, y, z) => I.screenOf(new V(x, y, z));
const seen = ([a, b]) => a > 90 && a < 930 && b > 90 && b < 670;
let pid = 900;
const fire = (type, o) => { for (const f of listeners[type] || []) f({ preventDefault() {}, pointerType: 'touch', button: 0, width: 1, height: 1, deltaMode: 0, ...o }); };
const tap = ([x, y]) => { const id = pid++; fire('pointerdown', { pointerId: id, clientX: x, clientY: y }); run(0.05); fire('pointerup', { pointerId: id, clientX: x, clientY: y }); run(0.05); };
const lookAt = (x, z) => { for (let q = 0; q < 4; q++) { const c = I.worldAt(512, 384); if (!c) break; X.cam.target.x += x - c.x; X.cam.target.z += z - c.z; run(0.5); } };
const free = (x, z) => S.inside(x, z, 2) && !X.fleet.some((q) => Math.hypot(q.root.position.x - x, q.root.position.z - z) < 4.5);
const out = [];
for (const kind of ['feller', 'rockbreaker']) {
  const m = X.fleet.find((q) => q.kind === kind);
  check(!!(m && m.tapTargets && m.workOn), `${kind}: in the preserve, with tapTargets and workOn`);
  if (!(m && m.tapTargets && m.workOn)) continue;
  X.select(m); run(0.3);
  const calls = [], f0 = m.workOn.bind(m); m.workOn = (t) => { calls.push(t); return f0(t); };
  const want = (t) => (kind === 'feller' ? !!t.tree : !!t.rock);
  // the nearest one, on screen, not under a machine
  const c = m.root.position, all = m.tapTargets(c.x, c.z, 60, 'fell').filter(want);
  all.sort((a, b) => Math.hypot(a.x - c.x, a.z - c.z) - Math.hypot(b.x - c.x, b.z - c.z));
  let tgt = null;
  for (const t of all.slice(0, 8)) {
    lookAt(t.x, t.z);
    const p = sc(t.x, t.y + t.h * 0.7, t.z);
    if (seen(p) && !I.machineAt(...p) && !X.fleet.some((q) => q !== m && Math.hypot(q.root.position.x - t.x, q.root.position.z - t.z) < 2.5)) { tgt = t; break; }
  }
  check(!!tgt, `${kind}: a ${kind === 'feller' ? 'tree' : 'rock'} near it, on screen`);
  if (!tgt) continue;
  tap(sc(tgt.x, tgt.y + tgt.h * 0.7, tgt.z));
  const p0 = m.root.position.clone(), d0 = Math.hypot(p0.x - tgt.x, p0.z - tgt.z);
  const done = () => (tgt.tree ? !m.alive(tgt.tree) : tgt.rock.st !== 'out');
  let secs = 0, near = Infinity, worked = false;
  for (; secs < 120 && !worked; secs++) { run(1); near = Math.min(near, Math.hypot(m.root.position.x - tgt.x, m.root.position.z - tgt.z)); worked = done(); }
  const got = calls[0];
  check(!!got && Math.hypot(got.x - tgt.x, got.z - tgt.z) < 0.01, `${kind}: the tap on the ${tgt.tree ? 'tree' : 'rock'} sends it to work that one`);
  check(worked, `${kind}: it drove there and ${tgt.tree ? 'cut the tree down' : 'broke the rock'} (${secs} s, it started ${d0.toFixed(1)} away and came within ${near.toFixed(1)})`);
  out.push({ kind, what: tgt.tree ? 'tree' : 'rock', d0: +d0.toFixed(1), near: +near.toFixed(1), secs, worked });
  // the rock breaker and a standing boulder (it is made a loose rock first, then broken where it stands)
  if (kind === 'rockbreaker') {
    const q = m.root.position, B = m.tapTargets(q.x, q.z, 80).filter((t) => t.boulder !== undefined).sort((a, b) => Math.hypot(a.x - q.x, a.z - q.z) - Math.hypot(b.x - q.x, b.z - q.z))[0];
    check(!!B, 'rockbreaker: a standing boulder in the preserve');
    if (B) {
      const P = propsOf(m), K = P.fell.flora.kinds.boulder.items, b0 = Math.hypot(q.x - B.x, q.z - B.z);
      const ok = m.workOn(B);
      let prom = null, s = 0, nb = Infinity;
      for (; s < 150; s++) {
        run(1); nb = Math.min(nb, Math.hypot(m.root.position.x - B.x, m.root.position.z - B.z));
        if (!prom && !K.alive[B.boulder]) prom = P.toys.find((y) => y.k === 'boulder' && Math.hypot(y.x - B.x, y.z - B.z) < 1.5) || null;
        if (prom && prom.st !== 'out') break;
      }
      check(ok && !!prom && prom.st !== 'out', `rockbreaker: it drove to the standing boulder and broke it (${s} s, it started ${b0.toFixed(1)} away and came within ${nb.toFixed(1)})`);
      out.push({ kind, what: 'boulder', d0: +b0.toFixed(1), near: +nb.toFixed(1), secs: s, worked: !!prom && prom.st !== 'out' });
    }
  }
  // open ground well away from anything it works: a move, not work
  calls.length = 0;
  lookAt(m.root.position.x, m.root.position.z);
  let open = null;
  const C = I.worldAt(512, 384);
  for (let k = 0; k < 80 && !open; k++) {
    const x = C.x + ((k * 7) % 13 - 6) * 2, z = C.z + ((k * 5) % 11 - 5) * 2;
    if (!free(x, z) || m.tapTargets(x, z, 3, 'fell').length) continue;
    const p = sc(x, S.heightAt(x, z), z); if (seen(p) && !I.machineAt(...p)) open = p;
  }
  check(!!open, `${kind}: open ground on screen`);
  if (open) { tap(open); run(0.5); check(calls.length === 0, `${kind}: a tap on open ground is a move, not work`); }
  X.select(null);
}
if (JSONOUT) console.log(JSON.stringify(out));
for (const m of X.fleet) if (!Number.isFinite(m.root.position.x)) check(false, 'NaN in ' + m.kind);
} catch (e) {
  console.log('FAIL the sandbox did not boot or run: ' + (e && e.stack || e));
  failed++;
}
fs.rmSync(RUN, { recursive: true, force: true });
console.log(failed ? failed + ' failed' : 'all passed');
process.exit(failed ? 1 : 0);
