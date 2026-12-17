// Excavate's loader cycle check (Lane U, row 49): a wheel loader and a skid steer dig a painted strip and load a dump
// truck the site way: scoop going straight in, back out of the pile, drive forward to the truck, tip, back off it and go
// in again. No circling round, no spinning on the spot, no long loops. A skid steer does the Y: it backs out on a curve
// that swings its nose round to the truck, so it turns as it backs (before row 49 it backed straight and spun round on
// the spot). A wheel loader's route planner already plans its backing and turning, so its scenes guard against loops.
//   node tools/ycyclecheck.mjs [--json]
// Each scene runs in its own process (side by side). The drive is cut into legs (forward or backing, between gear
// changes) and checked: the truck gets loads, each load has a back-out from the pile and one from the truck (a backing
// leg of at least a metre), no leg turns the machine round more than 160 degrees, the machine turns less than 5.6 rad a
// load (loader, now 3.3 to 5.1) or 5.4 (skid steer, before 10.5), and a skid steer turns 25 degrees or more a back-out
// (the Y) and spins on the spot less than 120 degrees a load (before: 550; the 45 degree scene has its own limits). Prints one line a check; exit 1 if any
// fails or the game fails to boot. Each scene works its own flat patch of plain sand (the same every seed), on three seeds:
// the load is judged on the middle one, the other checks on the first. About 50 s on 4 cores.
import fs from 'fs';
import path from 'path';
import os from 'os';
import { spawn } from 'child_process';
import { fileURLToPath, pathToFileURL } from 'url';

const ME = fileURLToPath(import.meta.url);
const GAME = path.resolve(path.dirname(ME), '..');
const JSONOUT = process.argv.includes('--json');
// kind, truck heading off the loader's (TA), or a truck that comes by itself from (TX, TZ) facing TH; seconds
const SCENES = [
  { name: 'loader, truck alongside', kind: 'loader', ta: 0, sec: 100 },
  { name: 'loader, truck at 45 degrees', kind: 'loader', ta: 0.8, sec: 100 },
  { name: 'loader, truck comes to it', kind: 'loader', come: [-12, -6, 1.2], sec: 110 },
  { name: 'skid steer, truck alongside', kind: 'skidsteer', ta: 0, sec: 90 },
  // at 45 degrees the skid steer's back-out cannot always line it up, so it still turns on the spot a little to finish
  // (now about 5.0 rad and 165 degrees a load, before row 49 7.15 rad and 383 degrees)
  { name: 'skid steer, truck at 45 degrees', kind: 'skidsteer', ta: 0.8, sec: 90, most: 6.2, spinMost: 230, legMost: 180 },
];

if (process.env.YSCENE === undefined) {
  // the parent: run every scene side by side, then check
  let failed = 0;
  const check = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) failed++; };
  // every scene runs on three seeds (the dice a loader rolls for each bite differ by seed, about 7 either side of its
  // mean); the load into the truck is judged on the middle one of the three, the rest of the checks on the first seed
  const SEED0 = +(process.env.SEED || 777), SEEDS = [SEED0, SEED0 + 1, SEED0 + 2];
  const one = (i, sd) => new Promise((done) => {
    const ch = spawn(process.execPath, [ME], { env: { ...process.env, YSCENE: String(i), SEED: String(sd) }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    ch.stdout.on('data', (d) => { out += d; }); ch.stderr.on('data', (d) => { err += d; });
    const kill = setTimeout(() => ch.kill('SIGKILL'), 600000);
    ch.on('close', () => { clearTimeout(kill); const m = out.match(/^YRESULT (.*)$/m); done(m ? JSON.parse(m[1]) : { error: (err || out).slice(-800) }); });
  });
  const jobs = [];
  SCENES.forEach((S, i) => SEEDS.forEach((sd, k) => jobs.push({ i, k, sd })));
  const all = SCENES.map(() => []);
  let next = 0;
  const lane = async () => { while (next < jobs.length) { const j = jobs[next++]; all[j.i][j.k] = await one(j.i, j.sd); } };
  await Promise.all(Array.from({ length: Math.max(2, os.cpus().length) }, lane));
  const res = all.map((runs) => {
    const r = runs[0];
    if (r.error) return r;
    const bad = runs.find((q) => q.error);
    if (bad) return bad;
    const loads = runs.map((q) => q.fullInto).sort((a, b) => a - b);
    return { ...r, loads: runs.map((q) => Math.round(q.fullInto)), fullMid: loads[1], dumpsMid: runs.map((q) => q.dumps).sort((a, b) => a - b)[1] };
  });
  res.forEach((r, i) => {
    const S = SCENES[i];
    if (r.error) { check(false, `${S.name}: ran (${r.error.replace(/\s+/g, ' ').slice(-300)})`); return; }
    const n = Math.max(1, r.dumps);
    // the bar as it was (a loader's load into the truck over 60, a skid steer's over 25), counted on bucketfuls tipped
    // in full only (a last one still pouring at the end counts nothing), on the middle of three seeds
    const bar = S.kind === 'loader' ? 60 : 25;
    check(r.dumpsMid >= 2 && r.fullMid > bar, `${S.name}: loads the truck (${Math.round(r.fullMid)} into its bed tipped in full, the middle of seeds ${SEEDS.join(', ')}: ${r.loads.join(', ')}; over ${bar})`);
    check(r.backs >= 2 * r.dumps - 1, `${S.name}: backs out of the pile and off the truck each load (${r.backs} back-outs for ${r.dumps} loads)`);
    const leg = S.legMost || 160;
    check(r.worstLeg < leg, `${S.name}: no loop, every leg turns under ${leg} degrees (worst ${r.worstLeg})`);
    if (S.kind === 'skidsteer') check(r.backTurn >= 25, `${S.name}: turns as it backs out (${r.backTurn} degrees a back-out, at least 25)`);
    const most = S.most || (S.kind === 'loader' ? 5.6 : 5.4), spinMost = S.spinMost || 120;
    check(r.turn / n < most, `${S.name}: turns ${(r.turn / n).toFixed(2)} rad a load (under ${most})`);
    if (S.kind === 'skidsteer') check(r.spin / n < spinMost, `${S.name}: spins on the spot ${Math.round(r.spin / n)} degrees a load (under ${spinMost})`);
    check(!r.nan, `${S.name}: no NaN`);
  });
  if (JSONOUT) console.log(JSON.stringify(res));
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
}

// ------------------------------------------------------------------------------------------------- one scene (child)
const S = SCENES[+process.env.YSCENE];
let seed = +(process.env.SEED || 777); Math.random = () => { seed = (seed + 0x6d2b79f5) | 0; let r = Math.imul(seed ^ (seed >>> 15), 1 | seed); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
const RUN = fs.mkdtempSync(path.join(os.tmpdir(), 'excavate-ycycle-'));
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
  globalThis.location = { protocol: 'http:', hostname: 'x', search: '?newmachines=1&skip=1' };
  globalThis.__t = 0; Object.defineProperty(globalThis, 'performance', { value: { now: () => globalThis.__t }, configurable: true });
  let raf = null; globalThis.requestAnimationFrame = (f) => { raf = f; };
  await import(pathToFileURL(path.join(RUN, 'src/main.js')).href);
  const X = globalThis.excavate;
  let t = 0;
  const run = (sec, each) => { for (let i = 0; i < Math.round(sec * 60); i++) { t += 1000 / 60; globalThis.__t = t; raf(t); if (each) each(); } };
  run(2);
  const { Region } = await import(pathToFileURL(path.join(RUN, 'src/region.js')).href);
  const m = X.fleet.find((q) => q.kind === S.kind), T = X.fleet.find((q) => q.kind === 'dumptruck');
  if (!m || !T) throw new Error('no ' + (m ? 'dump truck' : S.kind));
  // everyone else parked out of the way along the far edge, the props cleared from the work area
  X.fleet.forEach((o, i) => { if (o !== m && o !== T) { o.root.position.set(-27 + (i % 10) * 5.5, 0, 27 - Math.floor(i / 10) * 5); if (o.orders) o.orders.length = 0; if (o.steps) o.steps.length = 0; } });
  let k = 0;
  for (const toy of X.extras.toys) {
    if (toy.st !== 'out' || Math.abs(toy.x) > 16 || Math.abs(toy.z) > 16) continue;
    toy.x = -29 + (k % 6) * 0.9; toy.z = 29 - Math.floor(k / 6) * 0.9; toy.y = X.sand.heightAt(toy.x, toy.z); k++;
    X.extras.placeToy(toy);
  }
  // the scene's own ground: flat, plain sand, the same moisture every seed, so where the world puts its soil, clay and
  // gravel patches (row 109 brings them toward the middle) and its dunes cannot change what a bucketful holds
  {
    const Sd = X.sand, n = Sd.n, hs = [];
    const cells = [];
    for (let z = -15; z <= 9; z += Sd.dx / 2) for (let x = -15; x <= 7; x += Sd.dx / 2) { const k = Sd.cellAt(x, z); if (k >= 0) cells.push(k); }
    const ks = [...new Set(cells)];
    for (const k of ks) hs.push(Sd.h[k]);
    hs.sort((a, b) => a - b);
    const level = hs[hs.length >> 1];
    for (const k of ks) {
      Sd.h[k] = level; Sd.mat[k] = 0; Sd.under[k] = 0; Sd.top[k] = 0; Sd.fresh[k] = 0; Sd.m[k] = 0.1; Sd.w[k] = 0; Sd.sed[k] = 0; Sd.pack[k] = 128;
    }
    if (Sd.markDirtyCells) Sd.markDirtyCells(0, 0, n - 1, n - 1);
  }
  m.root.position.set(0, 0, -6); m.heading = 0; m.placeOnGround(1);
  const p = m.root.position;
  // a strip painted straight ahead (the way the stroke goes), the truck beside and a little behind the loader
  const reg = new Region(X.sand.size), x0 = p.x, z0 = p.z + 4, x1 = p.x, z1 = p.z + 8;
  reg.line(x0, z0, x1, z1, 1.5, 0.3);
  reg.stroke = { x: x0, z: z0, base: X.sand.heightAt(x0, z0), dx: 0, dz: 1 };
  if (S.come) { T.root.position.set(p.x + S.come[0], T.root.position.y, p.z + S.come[1]); T.heading = S.come[2]; }
  else { T.root.position.set(p.x - 5, T.root.position.y, p.z - 2); T.heading = S.ta; }
  X.fleet.forEach((o) => o.placeOnGround && o.placeOnGround(1));
  X.select(m); X.input.areaOrder(m, reg); X.select(null);
  let into = 0;
  const G = X.particles.grains, pour = G.pourLoad.bind(G);
  G.pourLoad = (o, want, x, y, z, vx, vy, vz, jit, to) => { const v = pour(o, want, x, y, z, vx, vy, vz, jit, to); if (to === T) into += v; return v; };
  const wrapA = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
  // legs: runs of one gear; a leg's turn is the heading change summed (signed) over it, its spin the turning done while
  // hardly moving (on the spot)
  let gear = 0, leg = { len: 0, turn: 0 }, worstLeg = 0, backs = 0, turn = 0, spin = 0, dumps = 0, was = false, nan = false, full = 0, fullInto = 0;
  let lx = p.x, lz = p.z, lh = m.heading;
  let backTurn = 0;
  const endLeg = () => { worstLeg = Math.max(worstLeg, Math.abs(leg.turn)); if (gear < 0 && leg.len >= 1.0) { backs++; backTurn += Math.abs(leg.turn); } leg = { len: 0, turn: 0 }; };
  run(S.sec, () => {
    const dx = p.x - lx, dz = p.z - lz, d = Math.hypot(dx, dz), dh = wrapA(m.heading - lh);
    const mv = dx * Math.sin(m.heading) + dz * Math.cos(m.heading);
    const g = mv > 2e-3 ? 1 : mv < -2e-3 ? -1 : 0;
    if (g && g !== gear) { endLeg(); gear = g; }
    leg.len += d; leg.turn += dh; turn += Math.abs(dh);
    if (d < 0.002) spin += Math.abs(dh);
    lx = p.x; lz = p.z; lh = m.heading;
    if (!Number.isFinite(p.x + p.z + m.heading)) nan = true;
    if (process.env.TRACE && Math.round(t / 1000 * 60) % 30 === 0) console.log('t', (t / 1000).toFixed(1), p.x.toFixed(1), p.z.toFixed(1), Math.round(m.heading * 57.3), (m.steps || []).slice(0, 3).map((q) => q.k + (q.rev ? 'R' : '') + (q.face !== undefined ? 'F' : '') + (q.x != null ? '(' + q.x.toFixed(1) + ',' + q.z.toFixed(1) + ')' : '')).join(' '), 'load', Math.round(m.load), 'T', T.root.position.x.toFixed(1), T.root.position.z.toFixed(1), Math.round(T.heading * 57.3), T.state);
    const dk = !!m.dockWith && m.load < m.capacity * 0.5;
    if (dk && !was) dumps++;
    if (!dk && was) { full++; fullInto = into; }   // a bucketful all tipped (the last one may still be pouring at the end)
    was = dk;
  });
  endLeg();
  console.log('YRESULT ' + JSON.stringify({ dumps, into, full, fullInto, backs, worstLeg: Math.round(worstLeg * 57.3), backTurn: Math.round(backTurn * 57.3 / Math.max(1, backs)), turn: +turn.toFixed(2), spin: Math.round(spin * 57.3), nan, truck: [+T.root.position.x.toFixed(1), +T.root.position.z.toFixed(1)] }));
} finally { fs.rmSync(RUN, { recursive: true, force: true }); }
process.exit(0);
