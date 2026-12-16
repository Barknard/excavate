// Excavate's depot check (Lane C, row 62): the supply depot loop, with a stand-in depot of three piles (sand, gravel,
// soil) in the sandbox's corners.
//   node tools/depotcheck.mjs
//   dump     an excavator digs a painted patch of sand; its trucks tip the sand on the sand pile
//   take     a dump truck is sent to bring sand; its friend fills it from the sand pile
//   restock  the sand pile is nearly empty; the foreman sends a digger to dig sand and the trucks bring it back
// Exit 1 when one of them fails.
import fs from 'fs';
import path from 'path';
import os from 'os';
import { spawnSync } from 'child_process';
import { fileURLToPath, pathToFileURL } from 'url';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const SECS = +flag('--secs', 180);
const JSONOUT = args.includes('--json');
const SCENES = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--secs');
const scenes = SCENES.length ? SCENES : ['lake', 'quarry'];

const RUN = fs.mkdtempSync(path.join(os.tmpdir(), 'excavate-depot-'));
fs.mkdirSync(path.join(RUN, 'node_modules/three'), { recursive: true });
fs.writeFileSync(path.join(RUN, 'node_modules/three/package.json'), '{"name":"three","type":"module","main":"index.js"}');
fs.writeFileSync(path.join(RUN, 'node_modules/three/index.js'), `export * from ${JSON.stringify(pathToFileURL(path.join(GAME, 'vendor/three.min.js')).href)};
export class WebGLRenderer { constructor() { this.shadowMap = {}; this.pr = 1; } setPixelRatio(p) { this.pr = p; } getPixelRatio() { return this.pr; } setSize() {} render(scene) { scene.updateMatrixWorld(); } }\n`);
fs.cpSync(path.join(GAME, 'src'), path.join(RUN, 'src'), { recursive: true });
fs.writeFileSync(path.join(RUN, 'package.json'), '{"type":"module"}');
const runner = path.join(RUN, 'run.mjs');
fs.writeFileSync(runner, `
const ctx2d = new Proxy({}, { get: (t, k) => k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern' ? () => ({ addColorStop() {} }) : k === 'getImageData' ? () => ({ data: new Uint8ClampedArray(4) }) : k === 'createImageData' ? (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : k === 'measureText' ? () => ({ width: 10 }) : (typeof k === 'string' && /^[a-z]/.test(k) ? (() => {}) : undefined), set: () => true });
const mkEl = () => ({ width: 0, height: 0, style: { setProperty() {} }, setAttribute() {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, getContext: () => ctx2d, addEventListener() {}, removeEventListener() {}, appendChild() {}, remove() {}, querySelectorAll: () => [], querySelector: () => ({ dataset: {} }), getBoundingClientRect: () => ({ left: 0, top: 0, width: 1024, height: 768, bottom: 768 }), setPointerCapture() {} });
const canvas = mkEl();
globalThis.document = { createElement: mkEl, createElementNS: mkEl, getElementById: () => canvas, head: mkEl(), body: mkEl(), addEventListener() {}, hidden: false };
globalThis.cancelAnimationFrame = () => {};
globalThis.window = globalThis; Object.defineProperty(globalThis, 'navigator', { value: { vibrate() {} }, configurable: true });
globalThis.innerWidth = 1024; globalThis.innerHeight = 768; globalThis.devicePixelRatio = 2; globalThis.addEventListener = () => {};
const store = {}; globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
globalThis.location = { protocol: 'http:', hostname: 'x', search: '?newmachines=1' };
globalThis.__t = 0; Object.defineProperty(globalThis, 'performance', { value: { now: () => globalThis.__t }, configurable: true });
let raf = null; globalThis.requestAnimationFrame = (f) => { raf = f; };
let seed = +(process.env.SEED || 1) * 7919 + 12345; Math.random = () => { seed = (seed + 0x6d2b79f5) | 0; let r = Math.imul(seed ^ (seed >>> 15), 1 | seed); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
await import('./src/main.js');
const { isFree } = await import('./src/team.js');
const X = globalThis.excavate;
const CASE = process.argv[2];
let t = 0; const step = () => { t += 1000 / 60; globalThis.__t = t; raf(t); };
for (let i = 0; i < 120; i++) step();


const S = X.sand, cellW = S.size / S.n;
// the stand-in depot (the world lane's real one has the same shape: team.js depotOf)
const piles = [], base = new Map();
const cellsOf = (P) => { const out = []; for (let z = P.z - P.r; z <= P.z + P.r; z += cellW) for (let x = P.x - P.r; x <= P.x + P.r; x += cellW) { if (Math.hypot(x - P.x, z - P.z) > P.r) continue; const k = S.cellAt(x, z); if (k >= 0 && !out.includes(k)) out.push(k); } return out; };
const L = S.size / 2 - 9;
const add = (id, kind, mat, x, z, vol) => {
  const P = { id, kind, x, z, r: 3.2 };
  const cs = cellsOf(P); base.set(P, new Map(cs.map((k) => [k, S.h[k]])));
  if (vol > 0) S.addMound(x, z, 2.4, vol, 0, mat, true);
  piles.push(P);
  return P;
};
const vol = CASE === 'restock' ? 5 : 400;
const sandP = add('sand', 'sand', 0, -L, -L, vol), gravP = add('gravel', 'gravel', 2, L, -L, 400), soilP = add('soil', 'soil', 1, -L, L, 400);
const DEP = { piles, amount: (P) => { let a = 0; for (const [k, h0] of base.get(P)) a += Math.max(0, S.h[k] - h0); return a; }, pileFor: (kind) => piles.find((p) => p.kind === kind) || null };
if (!process.env.NODEPOT) X.fleet.depot = DEP;
for (let i = 0; i < 300; i++) step();   // the heaps settle
const D = DEP, a0 = piles.map((P) => D.amount(P));
const kinds = (k) => X.fleet.filter((m) => m.kind === k);
const run = (sec) => { for (let i = 0; i < sec * 60; i++) step(); };
const V = X.excavator.root.position.constructor;
const out = { case: CASE };
if (CASE === 'dump') {
  // an excavator digs a painted patch of sand: its trucks take the sand to the sand pile, not to a spot nearby
  const ex = kinds('excavator')[0], h = 2.2, c = { x: 6, z: 6 };
  out.ok0 = ex.workArea([{ x: c.x - h, z: c.z - h }, { x: c.x + h, z: c.z - h }, { x: c.x + h, z: c.z + h }, { x: c.x - h, z: c.z + h }]);
  run(150);
} else if (CASE === 'take') {
  // a dump truck sent to bring sand somewhere: its friend fills it from the sand pile
  const tr = kinds('dumptruck')[0];
  out.ok0 = tr.command(new V(4, 0, 10));
  out.onPile = 0;
  for (let q = 0; q < 12; q++) { run(10); const j = tr.job; if (j && j.src && Math.hypot(j.src.x - sandP.x, j.src.z - sandP.z) < sandP.r + 1) out.onPile++; if (process.env.TRACE) console.error('t', q * 10, tr.state, tr.load.toFixed(0), j && j.kind, j && j.mate && j.mate.kind, j && j.mate && j.mate.state, j && j.src && j.src.x.toFixed(1) + ',' + j.src.z.toFixed(1), j && j.mate && j.mate.root.position.x.toFixed(1) + ',' + j.mate.root.position.z.toFixed(1), tr.root.position.x.toFixed(1) + ',' + tr.root.position.z.toFixed(1), 'mateload', j && j.mate && j.mate.load.toFixed(0), 'tgt', j && j.mate && j.mate.target && [j.mate.target.x.toFixed(1), j.mate.target.z.toFixed(1), j.mate.target.help && 'help'].join(','), 'pileH', S.heightAt(sandP.x, sandP.z).toFixed(2), S.heightAt(sandP.x + 4, sandP.z + 4).toFixed(2), 'anchor', j && j.anchor && j.anchor.x.toFixed(1) + ',' + j.anchor.z.toFixed(1)); }
} else if (CASE === 'restock') {
  // the sand pile is nearly empty: the foreman sends a digger to dig more sand and the trucks bring it to the pile
  run(180);
  out.restocks = (X.fleet.foreman.stats.restocks || 0);
}
out.before = a0.map((v) => +v.toFixed(0)); out.after = piles.map((P) => +D.amount(P).toFixed(0));
out.low = piles.map((P) => !!P.low);
console.log(JSON.stringify(out));
process.exit(0);
`);

const { spawnSync: sp } = await import('child_process');
let bad = 0;
const want = {
  dump: (o) => o.ok0 && o.after[0] - o.before[0] > 40 && Math.abs(o.after[1] - o.before[1]) < 20 && Math.abs(o.after[2] - o.before[2]) < 20,
  take: (o) => o.ok0 && o.onPile >= 6 && o.before[0] - o.after[0] >= 3,   // the friend digs at the pile (a backhoe fills a truck slowly)
  restock: (o) => o.restocks >= 1 && o.after[0] - o.before[0] > 30,
};
for (const c of Object.keys(want)) {
  if (process.argv[2] && process.argv[2] !== c) continue;
  const r = sp(process.execPath, [runner, c], { cwd: RUN, encoding: 'utf8', timeout: 600000 });
  if (process.env.TRACE) console.log(r.stderr);
  let o; try { o = JSON.parse(r.stdout.trim().split('\n').pop()); } catch { console.log(`FAIL depot ${c}: did not run\n${(r.stderr || r.stdout).slice(-2000)}`); bad++; continue; }
  const pass = want[c](o);
  if (!pass) bad++;
  console.log(`${pass ? 'ok  ' : 'FAIL'} depot ${c}: piles sand/gravel/soil ${o.before.join('/')} -> ${o.after.join('/')}${o.restocks !== undefined ? ', restocks ' + o.restocks : ''}${o.onPile !== undefined ? ', friend at the pile ' + o.onPile + ' of 12 looks' : ''}`);
}
fs.rmSync(RUN, { recursive: true, force: true });
process.exit(bad ? 1 : 0);
