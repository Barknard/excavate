// Excavate's airbrush check (Lane U, row 89): with a digger picked, the brush builds levels the longer it stays on a
// spot (src/airbrush.js). Paints with fake touches on the headless game and checks: a quick pass stays at level 1, the
// same pass held 3 s at its end builds up there (and not where it began), a still press on the sand makes a job with
// levels, and the wheel's level is where a quick pass starts (row 35), with holding building on from it. Prints one line a check; exit 1 if any fails. About 15 s.
//   node tools/aircheck.mjs
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { pathToFileURL, fileURLToPath } from 'node:url';
const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const RUN = fs.mkdtempSync(path.join(os.tmpdir(), 'excavate-air-'));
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
const X = globalThis.excavate, I = X.input;
let t = 0; const run = (n) => { for (let i = 0; i < n; i++) { t += 1000 / 60; globalThis.__t = t; raf(t); } };
run(60);

const m = X.fleet.find((q) => q.kind === 'excavator');
const P = X.marker.paint; let last = null; const end0 = P.end.bind(P); P.end = () => { last = end0(); return last; };
const scrOf = (q) => { const v = I.screenOf(m.root.position.clone().set(q.x, X.sand.heightAt(q.x, q.z), q.z)); return { x: v[0], y: v[1] }; };
const ev = (s) => ({ pointerId: 1, pointerType: 'touch', clientX: s.x, clientY: s.y, width: 5, height: 5, button: 0, preventDefault() {} });
const step = (ms) => { t += ms; globalThis.__t = t; raf(t); };
const lv = (reg) => { const h = {}; for (const c of reg.list) { const L = reg.level(c); h[L] = (h[L] || 0) + 1; } return JSON.stringify(h); };
const levelAt = (reg, x, z) => { const i = Math.floor((x + reg.hx) / 0.5), j = Math.floor((z + reg.hz) / 0.5); return reg.level(j * reg.n + i); };
function stroke(path, holdAt, holdS) {
  X.select(m); last = null;
  I.down(ev(scrOf(path[0])));
  for (const q of path.slice(1)) { step(16); I.move(ev(scrOf(q))); }
  if (holdS) { const n = Math.round(holdS * 60); for (let k = 0; k < n; k++) { step(1000 / 60); if (k % 10 === 0) I.move(ev(scrOf(holdAt))); } }
  I.up(ev(scrOf(path.at(-1))));
  return last;
}
let failed = 0; const check = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) failed++; };
const clear = () => { run(30); for (const o of X.fleet) { if (o.orders) o.orders.length = 0; o.area = null; } };
// a quick pass: 6 m drawn in 2 s (3 m/s, an easy drag)
const A = []; for (let k = 0; k <= 12; k++) A.push({ x: -7 + k * 0.5, z: 4 });
const strokeAt = (path, holdAt, holdS, msEach) => {
  X.select(m); last = null;
  I.down(ev(scrOf(path[0])));
  for (const q of path.slice(1)) { const n = Math.max(1, Math.round(msEach / (1000 / 60))); for (let k = 0; k < n; k++) step(1000 / 60); I.move(ev(scrOf(q))); }
  if (holdS) { const n = Math.round(holdS * 60); for (let k = 0; k < n; k++) { step(1000 / 60); if (k % 10 === 0) I.move(ev(scrOf(holdAt))); } }
  I.up(ev(scrOf(path.at(-1))));
  return last;
};
let r = strokeAt(A, null, 0, 2000 / 12);
check(r && r.region.count > 20 && r.region.topLevel() === 1, `a quick pass (6 m in 2 s) stays at level 1 (${r ? r.region.count + ' cells, levels ' + lv(r.region) : 'no stroke'})`);
clear();
const B = []; for (let k = 0; k <= 12; k++) B.push({ x: -7 + k * 0.5, z: -4 });
r = strokeAt(B, B.at(-1), 3, 2000 / 12);
const hold = r && levelAt(r.region, B.at(-1).x, B.at(-1).z), start = r && levelAt(r.region, B[0].x, B[0].z);
check(r && hold >= 4 && start === 1, `the same pass held 3 s at its end builds up there (level ${hold} where it was held, ${start} where it began; levels ${r && lv(r.region)})`);
check(r && (r.region.stroke.deep || 0) > 0, `the held stroke digs deeper than a quick one (${r && r.region.stroke.deep} m more)`);
clear();
let F = null; for (const q of [{ x: 5, z: 6 }, { x: 9, z: -9 }, { x: -9, z: 9 }, { x: 10, z: 10 }, { x: 0, z: 10 }]) { const sc = scrOf(q); if (!I.machineAt(sc.x, sc.y)) { F = q; break; } }
r = strokeAt([F], F, 2, 0);
check(r && r.region.topLevel() >= 2 && !!(m.area || (m.orders && m.orders.length)), `a still press of 2 s on the sand paints a spot with levels and the digger takes it (${r ? lv(r.region) : 'no stroke'})`);
I.setLevel(m, 'dig', 3); clear();
r = strokeAt(A, null, 0, 2000 / 12);
check(r && r.region.count > 20 && levelAt(r.region, A[6].x, A[6].z) === 3 && r.region.topLevel() === 3 && Math.abs((r.region.stroke.deep || 0) - 0.6) < 0.02, `the wheel's level is where a quick pass starts (row 35: wheel at 3, quick pass: levels ${r && lv(r.region)}, ${r && r.region.stroke.deep} m deeper)`);
clear();
r = strokeAt(B, B.at(-1), 3, 2000 / 12);
check(r && levelAt(r.region, B.at(-1).x, B.at(-1).z) === 5 && levelAt(r.region, B[0].x, B[0].z) === 3, `and holding builds on from there to the top (wheel at 3, held 3 s: ${r && levelAt(r.region, B.at(-1).x, B.at(-1).z)} where held, ${r && levelAt(r.region, B[0].x, B[0].z)} where it began)`);
console.log(failed ? `${failed} failed` : 'all passed');
fs.rmSync(RUN, { recursive: true, force: true }); process.exit(failed ? 1 : 0);
