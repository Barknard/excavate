// Excavate's route check (Lane U, row 70 route-following): how closely and smoothly machines drive the routes they
// plan, on Lane C's drive courses (tools/drivecheck.mjs: ridge, pond, yard, mixed), routing on.
//   node tools/routecheck.mjs [course ...] [--secs N] [--json]        SEEDS=1,2 (default)
// Every frame, for each machine still on its way (all sent across the site at once, as in drivecheck):
//   leg dev   metres off the long route (nav.js groundRoute legs: start, each leg's end, the goal), p95 and worst.
//             Legs are points to pass, so rounding a corner by a metre or two is fair; cutting further is not
//   arc dev   metres off its planned short route (nav.js routeSearch arcs driven by machine.js followRoute), replayed
//             from the pose it was taken at, p95 and worst
//   wobble    the turn rate swinging from one side to the other (above 0.12 rad/s each way) while rolling forward,
//             per 10 m driven
//   zigzag    crossing from one side of the leg line to the other (more than 0.25 m off each way), per 10 m driven
//   bumps     times it was stopped by something in its way (blocked 0.3 s) while driving
// --route on|off|both (default both): on puts nav.js groundRoute legs in front of each long drive here, as drivecheck
// does; off leaves it to the game (machine.js calls legsFor itself once Lane V's hook is in). It prints the totals for each (VERBOSE=1:
// each machine kind's numbers, averaged over seeds and courses). A measuring tool for now, no limits; exit 1 only when
// a run fails.
import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath, pathToFileURL } from 'url';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const SECS = +flag('--secs', 90);
const JSONOUT = args.includes('--json');
const SCENES = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--secs' && args[i - 1] !== '--route');
const MODES = { both: ['off', 'on'], on: ['on'], off: ['off'] }[flag('--route', 'both')];

const RUN = fs.mkdtempSync(path.join(os.tmpdir(), 'excavate-route-'));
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
// ---- the measuring (routecheck) ----
const wrapA = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
// distance from (x, z) to a polyline [x0, z0, x1, z1, ...], signed: + on the right of the nearest segment's way
const offLine = (P, x, z) => {
  let best = Infinity, sg = 0;
  for (let i = 2; i < P.length; i += 2) {
    const ax = P[i - 2], az = P[i - 1], dx = P[i] - ax, dz = P[i + 1] - az, L2 = dx * dx + dz * dz || 1e-9;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
    const ex = x - ax - dx * t, ez = z - az - dz * t, d = Math.hypot(ex, ez);
    if (d < best) { best = d; sg = ex * dz - ez * dx >= 0 ? 1 : -1; }
  }
  return P.length < 4 ? 0 : best * sg;
};
// the planned short route replayed from the pose it was taken at (nav.js advance, as the planner steps it): points every
// 0.1 m
const { advance } = await import('./src/nav.js');
const replay = (x, z, h, rt, pivot) => {
  const P = [x, z];
  for (const mv of rt) {
    const n = Math.max(1, Math.ceil(Math.abs(mv.d) / 0.1)), dd = mv.d / n;
    for (let i = 0; i < n; i++) { [x, z, h] = advance(x, z, h, dd, mv.k, pivot, 2); P.push(x, z); }
  }
  return P;
};
const pct = (a, q) => { if (!a.length) return 0; const b = Float64Array.from(a).sort(); return b[Math.min(b.length - 1, Math.floor(b.length * q))]; };
const W = ms.map((m) => {
  const p = m.root.position, legs = (m.steps || []).filter((s) => s.k === 'drive' && s.leg);
  const P = [p.x, p.z];
  for (const s of legs) P.push(s.x, s.z);
  const g = goals[ms.indexOf(m)]; P.push(g.x, g.z);
  return { m, legP: legs.length ? P : null, legDev: [], arcDev: [], fwd: 0, rate: 0, rs: 0, flips: 0, side: 0, zig: 0, bumps: 0, blk: false, lh: m.heading, lx: p.x, lz: p.z, rt: null, rtP: null, arr: false };
});
if (process.env.TRACK) for (const w of W) if ((w.m.label || '').includes(process.env.TRACK)) console.error('legs', w.legP && w.legP.map((v) => v.toFixed(1)).join(' '));
const DT = 1 / 60, N = Math.round(SECS * 60);
for (let k = 0; k < N; k++) {
  step();
  // as machine.js would on each tick of a drive step: legsFor plans once, when the frame's budget allows
  if (ROUTE) for (const m of ms) {
    const s0 = m.steps && m.steps[0];
    if (!s0 || s0.legsDone) continue;
    const L = legsFor(m, s0);
    if (L) m.steps.splice(0, 0, ...L);
  }
  for (const w of W) {
    const m = w.m, p = m.root.position, g = goals[ms.indexOf(m)];
    if (w.arr) continue;
    if (Math.hypot(p.x - g.x, p.z - g.z) < 1.6) { w.arr = true; continue; }
    const d = Math.hypot(p.x - w.lx, p.z - w.lz), dh = wrapA(m.heading - w.lh);
    const fwd = (p.x - w.lx) * Math.sin(m.heading) + (p.z - w.lz) * Math.cos(m.heading);
    w.lx = p.x; w.lz = p.z; w.lh = m.heading;
    const s = m.steps && m.steps[0], drv = s && s.k === 'drive' && m.state === 'driving';
    // the legs as they are first put in front of the trip (by legsFor here, or by machine.js on the drive's first tick)
    if (!w.legP && m.steps) {
      const legs = m.steps.filter((q) => q.k === 'drive' && q.leg);
      if (legs.length) { w.legP = [p.x, p.z]; for (const q of legs) w.legP.push(q.x, q.z); w.legP.push(g.x, g.z); }
    }
    // the short route: replay it the moment it is taken
    if (drv && s.route && s.route !== w.rt) { w.rt = s.route; w.rtP = s.ri === 0 && s.rd === 0 ? replay(p.x, p.z, m.heading, s.route, (m.spec && m.spec.pivot) || 0) : null; }
    if (!drv || !s.route) w.rt = null;
    if (w.rt && w.rtP) w.arcDev.push(Math.abs(offLine(w.rtP, p.x, p.z)));
    if (w.legP && drv) {
      const o = offLine(w.legP, p.x, p.z);
      w.legDev.push(Math.abs(o));
      const sd = o > 0.25 ? 1 : o < -0.25 ? -1 : 0;
      if (sd && w.side && sd !== w.side) w.zig++;
      if (sd) w.side = sd;
    }
    // heading swings while rolling forward
    if (drv && fwd > 0.3 * DT) {
      w.fwd += fwd;
      w.rs += (dh / DT - w.rs) * Math.min(1, DT / 0.2);
      const sr = w.rs > 0.12 ? 1 : w.rs < -0.12 ? -1 : 0;
      if (sr && w.rate && sr !== w.rate) w.flips++;
      if (sr) w.rate = sr;
    }
    if (process.env.TRACK && (m.label || '').includes(process.env.TRACK) && k % 15 === 0) console.error('t', (k / 60).toFixed(2), p.x.toFixed(2), p.z.toFixed(2), Math.round(m.heading * 57.3), m.state, s ? s.k + (s.leg ? 'L' : '') + (s.route ? 'R' + s.ri + '/' + s.route.length : '') + ' ' + (+s.x).toFixed(1) + ',' + (+s.z).toFixed(1) : '-', w.legP ? offLine(w.legP, p.x, p.z).toFixed(2) : '', w.rs.toFixed(2));
    const b = drv && m.blockT > 0.3;
    if (b && !w.blk) w.bumps++;
    w.blk = b;
  }
}
const kindOf = (m) => (m.label || m.kind) + (m.spec && m.spec.steer === 'wheel' ? '' : ' (tracks)');
const per = W.map((w) => ({ who: kindOf(w.m), arr: w.arr, legP95: +pct(w.legDev, 0.95).toFixed(2), legMax: +Math.max(0, ...w.legDev).toFixed(2), arcP95: +pct(w.arcDev, 0.95).toFixed(2), arcMax: +Math.max(0, ...w.arcDev).toFixed(2), wob: +(w.flips / Math.max(1, w.fwd / 10)).toFixed(2), zig: +(w.zig / Math.max(1, w.fwd / 10)).toFixed(2), bumps: w.bumps, m: +w.fwd.toFixed(1) }));
console.log(JSON.stringify({ course: COURSE, per }));
process.exit(0);
`);

const COURSES = SCENES.length ? SCENES : ['ridge', 'pond', 'yard', 'mixed'];
const SEEDS = (process.env.SEEDS || '1,2').split(',').map(Number);
const { spawn } = await import('child_process');
const one = (c, seed, mode) => new Promise((done) => {
  const ch = spawn(process.execPath, [runner, c, String(SECS), mode === 'on' ? 'route' : 'plain'], { cwd: RUN, env: { ...process.env, SEED: String(seed) } });
  let o = '', e = '';
  ch.stdout.on('data', (b) => { o += b; }); ch.stderr.on('data', (b) => { e += b; });
  ch.on('close', () => { if (process.env.TRACE) console.log(e); try { done(JSON.parse(o.trim().split('\n').pop())); } catch { done({ err: (e || o).slice(-2000) }); } });
});
let failed = 0;
const out = [];
for (const mode of MODES) {
  const jobs = [];
  for (const c of COURSES) for (const sd of SEEDS) jobs.push(one(c, sd, mode).then((r) => ({ c, sd, r })));
  const res = await Promise.all(jobs);
  const kinds = {};
  for (const { c, sd, r } of res) {
    if (r.err) { console.log(`FAIL route ${c} seed ${sd}: ${r.err}`); failed++; continue; }
    for (const q of r.per) (kinds[q.who] || (kinds[q.who] = [])).push(q);
  }
  const avg = (a, k) => +(a.reduce((s, q) => s + q[k], 0) / Math.max(1, a.length)).toFixed(2);
  const mx = (a, k) => +Math.max(0, ...a.map((q) => q[k])).toFixed(2);
  const rows = Object.entries(kinds).map(([who, a]) => ({ who, runs: a.length, arrived: a.filter((q) => q.arr).length, legP95: avg(a, 'legP95'), legMax: mx(a, 'legMax'), arcP95: avg(a, 'arcP95'), arcMax: mx(a, 'arcMax'), wobble: avg(a, 'wob'), zigzag: avg(a, 'zig'), bumps: avg(a, 'bumps') }));
  const all = [].concat(...Object.values(kinds));
  const tot = { mode, legP95: avg(all, 'legP95'), arcP95: avg(all, 'arcP95'), wobble: avg(all, 'wob'), zigzag: avg(all, 'zig'), bumps: avg(all, 'bumps'), arrived: all.filter((q) => q.arr).length, n: all.length };
  out.push({ mode, rows, tot });
  if (JSONOUT) continue;
  if (process.env.VERBOSE) for (const r of rows) console.log(`route ${mode} ${r.who}: arrived ${r.arrived} of ${r.runs}, leg dev p95 ${r.legP95} m (worst ${r.legMax}), arc dev p95 ${r.arcP95} m (worst ${r.arcMax}), wobble ${r.wobble} / 10 m, zigzag ${r.zigzag} / 10 m, bumps ${r.bumps}`);
  console.log(`route ${mode === 'on' ? 'legs put in by the check' : 'as the game drives'}: arrived ${tot.arrived} of ${tot.n}, leg dev p95 ${tot.legP95} m, arc dev p95 ${tot.arcP95} m, wobble ${tot.wobble} / 10 m, zigzag ${tot.zigzag} / 10 m, bumps ${tot.bumps}`);
}
if (JSONOUT) console.log(JSON.stringify(out));
fs.rmSync(RUN, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
