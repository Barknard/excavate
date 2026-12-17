// Excavate's drive check (Lane C, row 70): how well the machines get across a site, before and after a change to routing.
//   node tools/drivecheck.mjs [course ...] [--secs N] [--json] [--route both|on|off]
// Each course is the sandbox with things in the way; every machine (but the crane) starts on the west side and is sent
// to its own spot on the east side, all at once, as a child would send them. Sampled four times a second:
//   arrived     reached its spot (within 1.6 m) before the time ran out, and how long that took
//   path        metres driven over the straight-line distance (1.00 = dead straight)
//   stuck       seconds with a drive to do that went nowhere for 4 s or more (wedged, waiting, boxed in)
//   bad ground  seconds a wheeled machine spent on ground it goes badly on (foreman.goes under 0.6: mud, snow, soft,
//               steep, water) and a tracked one on ground too steep for it
//   plans       long-route plans made, and their legs (nav.js groundRoute; 0 with routing off)
// Courses: ridge (a long steep ridge across the middle with a gap at one end), pond (a pond and a mud patch in the
// way), yard (the crane, a ring of toys and parked machines in the middle), mixed (all three). Runs each course with
// routing off and on (--route both, the default) and prints both lines.
import fs from 'fs';
import path from 'path';
import os from 'os';
import { spawnSync } from 'child_process';
import { fileURLToPath, pathToFileURL } from 'url';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const SECS = +flag('--secs', 120);
const JSONOUT = args.includes('--json');
const SCENES = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--secs' && args[i - 1] !== '--route');
const scenes = SCENES.length ? SCENES : ['lake', 'quarry'];

const RUN = fs.mkdtempSync(path.join(os.tmpdir(), 'excavate-drive-'));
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
const COURSE = process.argv[2], SECS = +process.argv[3], ROUTE = process.argv[4] === 'route';
let t = 0; const step = () => { t += 1000 / 60; globalThis.__t = t; raf(t); };
for (let i = 0; i < 120; i++) step();


const { legsFor, routeStats } = await import('./src/nav.js');
const S = X.sand, V = X.excavator.root.position.constructor, F = X.fleet.foreman;
const MUD = 5;
const L = 22;
// --- the course ---
// cell-height units: a cell is 1/8 m across, so a 2 m high cone of radius 2.6 holds about 2800
const ridge = () => { for (let z = -24; z <= 10; z += 1) S.addMound(0, z, 2.6, 1500, 0, 3, true); };   // clay, too steep for wheels
const pond = () => {
  S.cutBelow(0, 14, 5.5, S.heightAt(0, 14) - 1.2, 1e9);
  S.addWater(0, 14, 5, 2500);
  for (let z = -10; z <= 4; z += 0.25) for (let x = -5; x <= 5; x += 0.25) { if (Math.hypot(x, z + 3) > 6) continue; const k = S.cellAt(x, z); if (k >= 0) S.setGround(k, MUD); }
};
const yard = () => {
  // the parked machines stand in a row across the middle (asleep: they are in the way, not driving)
};
if (COURSE === 'ridge' || COURSE === 'mixed') ridge();
if (COURSE === 'pond' || COURSE === 'mixed') pond();
if (process.env.TRACE) console.error('ridge h', S.heightAt(0, -10).toFixed(2), S.heightAt(1, -10).toFixed(2), S.heightAt(2, -10).toFixed(2), S.heightAt(5, -10).toFixed(2), 'pond', S.heightAt(0, 14).toFixed(2), S.sample(S.w, 0, 14).toFixed(2), 'mud', S.materialAt(0, -3));
const ms = X.fleet.filter((m) => m.root && m.kind !== 'crane' && m.kind !== 'worker' && m.goTo);
// line up on the west side, two columns, facing east; the far side spots mirror them
const slots = [];
for (let q = 0; q < ms.length; q++) { const col = q % 2, row = Math.floor(q / 2); slots.push({ x: -L - col * 5, z: -26 + row * (52 / Math.max(1, Math.ceil(ms.length / 2) - 1)) }); }
let parked = [];
if (COURSE === 'yard' || COURSE === 'mixed') parked = ms.splice(ms.length - 4, 4);
ms.forEach((m, q) => { const s = slots[q]; m.root.position.set(s.x, S.heightAt(s.x, s.z), s.z); m.heading = Math.PI / 2; });
parked.forEach((m, q) => { const z = -12 + q * 7, x = 6; m.root.position.set(x, S.heightAt(x, z), z); m.heading = 0; });
for (let i = 0; i < 240; i++) step();
for (const m of parked) if (m.sleep) m.sleep();
for (const m of ms) if (m.state === 'asleep' || m.state === 'sleeping') m.wake && m.wake();
for (let i = 0; i < 180; i++) step();
const goals = ms.map((m, q) => ({ x: L + 4 - (q % 2) * 5, z: slots[q].z }));
const rec = ms.map((m) => ({ m, x: m.root.position.x, z: m.root.position.z, d0: 0, len: 0, arr: -1, stuck: 0, bad: 0, still: 0, lx: m.root.position.x, lz: m.root.position.z }));
ms.forEach((m, q) => {
  const g = goals[q];
  rec[q].d0 = Math.hypot(g.x - m.root.position.x, g.z - m.root.position.z);
  m.goTo(new V(g.x, 0, g.z));
});
const planNs = [];
// plans after every machine has its trip, so each sees the others as on the move (as a crew sent off together does)
ms.forEach((m, q) => {
  const g = goals[q];
  // as machine.js would on starting the drive step: legsFor puts the legs in front of it
  const s0 = ROUTE && m.steps && m.steps[0];
  const t0 = process.hrtime.bigint();
  const L = s0 && legsFor(m, s0);
  if (s0 && s0.legsDone) planNs.push(Number(process.hrtime.bigint() - t0));
  if (L) m.steps.splice(0, 0, ...L);
  if (process.env.TRACK && (m.label || '').includes(process.env.TRACK)) console.error('legs', JSON.stringify((m.steps || []).map((t) => [t.k, +(+t.x).toFixed(1), +(+t.z).toFixed(1)])));
});
const DT = 0.25, N = Math.round(SECS / DT);
const wheel = (m) => m.spec && m.spec.steer === 'wheel';
for (let k = 0; k < N; k++) {
  for (let i = 0; i < 15; i++) {
    step();
    // as machine.js would on each tick of a drive step: legsFor plans once, when the frame's budget allows
    if (ROUTE) for (const m of ms) {
      const s0 = m.steps && m.steps[0];
      if (!s0 || s0.legsDone) continue;
      const t0 = process.hrtime.bigint();
      const L = legsFor(m, s0);
      if (s0.legsDone) planNs.push(Number(process.hrtime.bigint() - t0));
      if (L) m.steps.splice(0, 0, ...L);
      if (s0.legsDone && process.env.TRACK && (m.label || '').includes(process.env.TRACK)) console.error('planned', JSON.stringify((m.steps || []).map((t) => [+(+t.x).toFixed(1), +(+t.z).toFixed(1)])));
    }
  }
  const now = (k + 1) * DT;
  ms.forEach((m, q) => {
    const R = rec[q], p = m.root.position, g = goals[q];
    if (R.arr >= 0) return;
    if (process.env.TRACK && (m.label || '').includes(process.env.TRACK) && k % 8 === 0) console.error('t', now, m.state, p.x.toFixed(1), p.z.toFixed(1), 'step', m.steps && m.steps[0] ? [m.steps[0].k, (+m.steps[0].x).toFixed(1), (+m.steps[0].z).toFixed(1)].join(' ') : '-', 'n', m.steps ? m.steps.length : 0, 'blk', m.blocker ? (m.blocker.label || m.blocker.kind) : '-', 'wait', m.waitFor ? (m.waitFor.label || m.waitFor.kind) : '-', 'row', m._row && m._row.for ? (m._row.for.label || m._row.for.kind) : '-', 'ahead', m._ahead ? (m._ahead.who.label || m._ahead.who.kind || (m._ahead.who.tree ? 'tree' : 'prop')) + '@' + m._ahead.dist : '-', 'go', F ? F.goes(m, p.x, p.z).toFixed(2) : '-', 'grip', (m.grip ?? 1).toFixed(2), 'h', (m.heading || 0).toFixed(2), 'route', m.steps[0] && m.steps[0].route ? m.steps[0].route.length + '@' + (m.steps[0].ri || 0) : '-', 'esc', m.esc ? 'y' : '-', 'blkT', (m.blockT || 0).toFixed(1), 'w', S.w ? S.sample(S.w, p.x, p.z).toFixed(2) : '-', 'spd', (m._spd || 0).toFixed(2), 'stk', m._stk ? [m._stk.t.toFixed(1), m._stk.tries, m._stk.step === (m.steps && m.steps[0]) ? 'y' : 'n'].join('/') : '-', 'sflags', m.steps && m.steps[0] ? ['hold','work','backout','giveWay','aside','search','leg','noRoute','routeDone'].filter((f) => m.steps[0][f]).join(',') : '');
    R.len += Math.hypot(p.x - R.x, p.z - R.z); R.x = p.x; R.z = p.z;
    if (Math.hypot(p.x - g.x, p.z - g.z) < 1.6) { R.arr = now; return; }
    // no progress: within 0.5 m of where it was 4 s ago
    if (Math.hypot(p.x - R.lx, p.z - R.lz) > 0.5) { R.lx = p.x; R.lz = p.z; R.still = now; }
    else if (now - R.still >= 4) R.stuck += DT;
    const go = F ? F.goes(m, p.x, p.z) : 1;
    const w = S.w ? S.sample(S.w, p.x, p.z) : 0;
    if ((wheel(m) && (go < 0.6 || w > 0.1)) || (!wheel(m) && go < 0.6)) R.bad += DT;
  });
}
const arrived = rec.filter((r) => r.arr >= 0);
const out = {
  course: COURSE, route: ROUTE, n: rec.length, arrived: arrived.length,
  time: arrived.length ? +(arrived.reduce((s, r) => s + r.arr, 0) / arrived.length).toFixed(1) : 0,
  path: arrived.length ? +(arrived.reduce((s, r) => s + r.len / r.d0, 0) / arrived.length).toFixed(2) : 0,
  stuck: +rec.reduce((s, r) => s + r.stuck, 0).toFixed(1), bad: +rec.reduce((s, r) => s + r.bad, 0).toFixed(1),
  plans: routeStats.plans, legs: routeStats.legs, planMs: +(planNs.reduce((a, b) => a + b, 0) / 1e6 / Math.max(1, routeStats.plans)).toFixed(2), planMax: +(Math.max(0, ...planNs) / 1e6).toFixed(2),
  per: process.env.VERBOSE ? rec.map((r) => (r.m.label || r.m.kind) + (wheel(r.m) ? '(w)' : '(t)') + ' arr ' + r.arr + ' stuck ' + r.stuck + ' len ' + (r.len / r.d0).toFixed(2)) : [],
  late: rec.filter((r) => r.arr < 0).map((r) => (r.m.label || r.m.kind) + ' ' + r.m.state + ' at ' + r.m.root.position.x.toFixed(0) + ',' + r.m.root.position.z.toFixed(0)),
};
console.log(JSON.stringify(out));
process.exit(0);
`);

const COURSES = (SCENES.length ? SCENES : ['ridge', 'pond', 'yard', 'mixed']);
const MODE = flag('--route', 'both');
const modes = MODE === 'both' ? ['off', 'on'] : [MODE];
const SEEDS = (process.env.SEEDS || '1,2').split(',').map(Number);
const { spawn } = await import('child_process');
const one = (c, mode, seed) => new Promise((done) => {
  const ch = spawn(process.execPath, [runner, c, String(SECS), mode === 'on' ? 'route' : 'plain'], { cwd: RUN, env: { ...process.env, SEED: String(seed) } });
  let o = '', e = '';
  ch.stdout.on('data', (b) => { o += b; }); ch.stderr.on('data', (b) => { e += b; });
  ch.on('close', () => { if (process.env.TRACE) console.log(e); try { done(JSON.parse(o.trim().split('\n').pop())); } catch { done({ err: (e || o).slice(-2000) }); } });
});
const all = [];
let bad = 0;
for (const c of COURSES) for (const mode of modes) {
  const runs = await Promise.all(SEEDS.map((sd) => one(c, mode, sd)));
  const er = runs.find((r) => r.err);
  if (er) { console.log(`FAIL drive ${c} ${mode}: ${er.err}`); bad++; continue; }
  const avg = (k) => +(runs.reduce((s, r) => s + r[k], 0) / runs.length).toFixed(2);
  const r = { course: c, route: mode, arrived: avg('arrived'), n: runs[0].n, time: avg('time'), path: avg('path'), stuck: avg('stuck'), bad: avg('bad'), plans: avg('plans'), legs: avg('legs'), planMs: avg('planMs'), planMax: Math.max(...runs.map((x) => x.planMax || 0)), late: runs.flatMap((x) => x.late) };
  all.push(r);
  if (!JSONOUT) console.log(`drive ${c} routing ${mode}: arrived ${r.arrived} of ${r.n} in ${r.time} s avg, path ${r.path}x straight, stuck ${r.stuck} s, bad ground ${r.bad} s, plans ${r.plans} (${r.legs} legs, ${r.planMs} ms each, ${r.planMax} ms at most)${process.env.VERBOSE && r.late.length ? '\n    late: ' + r.late.join('; ') : ''}${process.env.VERBOSE ? '\n    ' + runs.map((x) => x.per.join('\n    ')).join('\n    --\n    ') : ''}`);
}
if (JSONOUT) console.log(JSON.stringify(all));
fs.rmSync(RUN, { recursive: true, force: true });
process.exit(bad ? 1 : 0);
