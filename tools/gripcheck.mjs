// Excavate's wet ground grip check (Lane U, row 71): machines feel mud and soupy sand. A wheel loader and a bulldozer
// each drive the same straight lane three times over dry dirt, three times over it soaked to mud and three times over it
// soaked to soupy sand, and the median time to cross the lane's middle is compared. The lane is held flat and wide, and
// each run starts lined up and at rest just before it, so only the ground differs between runs (the dice used to pick
// the lane, its slope and how the machine turned round at each end, and that decided the check).
//   node tools/gripcheck.mjs [--json]
// Checks: the loader is clearly slower in mud and in soupy sand than on dry dirt, its wheels spin in mud, the bulldozer
// slows far less than the loader (tracks hold), slick clay stalls a wheel loader on a slope a dry one climbs (ride.js
// Heft with the ground's own feel), and no machine ends up NaN. Prints one line a check; exit 1 if any fails or the
// game fails to boot. About 30 s. Needs Node 18+ (the game's modules load with a stand-in for three, as in check.mjs).
import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath, pathToFileURL } from 'url';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const JSONOUT = process.argv.includes('--json');
let seed = +(process.env.SEED || 12345); Math.random = () => { seed = (seed + 0x6d2b79f5) | 0; let r = Math.imul(seed ^ (seed >>> 15), 1 | seed); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
const RUN = fs.mkdtempSync(path.join(os.tmpdir(), 'excavate-grip-'));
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
const out = { nan: [], runs: [] };
const S = X.sand;
const R = await import(pathToFileURL(path.join(RUN, 'src/ride.js')).href);
const MAT = await import(pathToFileURL(path.join(RUN, 'src/materials.js')).href);
const L = 12, W = 4.5, MID0 = 3, MID1 = 9, RUNS = 3;
// the flattest open straight lane of length L near machine M, away from water and other machines
const laneFor = (M) => {
  const lim = (S.bound ?? S.size / 2) - 2.5, P = M.root.position;
  let best = null;
  for (let a = 0; a < 16; a++) for (const d of [3, 6, 9]) {
    const h = a * Math.PI / 8, fx = Math.sin(h), fz = Math.cos(h);
    const x0 = P.x + Math.sin(h + 1.6) * d, z0 = P.z + Math.cos(h + 1.6) * d, x1 = x0 + fx * L, z1 = z0 + fz * L;
    // the whole strip, its run-up and its width, well inside the sandbox's edge (machines keep 2 m off it)
    let out = false;
    for (const u of [-3, L + 3]) for (const s of [-W, W]) if (Math.abs(x0 + fx * u + fz * s) > lim || Math.abs(z0 + fz * u - fx * s) > lim) out = true;
    if (out) continue;
    let bad = 0, g0 = Infinity, g1 = -Infinity;
    for (let u = -2; u <= L + 2; u += 0.5) for (let s = -W; s <= W; s += 0.5) {
      const x = x0 + fx * u + fz * s, z = z0 + fz * u - fx * s, g = S.heightAt(x, z);
      g0 = Math.min(g0, g); g1 = Math.max(g1, g);
      const k = S.cellAt(x, z); if (k < 0 || S.w[k] > 0.01) bad += 5;
      for (const o of X.fleet) if (o !== M && Math.hypot(o.root.position.x - x, o.root.position.z - z) < 4) bad += 5;
    }
    // nothing fixed in the way (the crane's footing, scenery): the machine fits all along the lane, run-up included
    for (let u = -2; u <= L; u += 1) if (M.collides(x0 + fx * u, z0 + fz * u, h)) bad += 50;
    const sc = bad + (g1 - g0) * 4;
    if (!best || sc < best.sc) best = { sc, x0, z0, x1, z1, fx, fz, rise: g1 - g0 };
  }
  // the lane's cells (and a little either end, so it enters and leaves on the same ground)
  const cells = new Set();
  for (let u = -3; u <= L + 3; u += S.dx * 0.5) for (let s = -W; s <= W; s += S.dx * 0.5) {
    const k = S.cellAt(best.x0 + best.fx * u + best.fz * s, best.z0 + best.fz * u - best.fx * s); if (k >= 0) cells.add(k);
  }
  best.cells = [...cells];
  // held flat at its middle height, so a slope can't favour one run over another
  const hs = best.cells.map((k) => S.h[k]).sort((a, b) => a - b);
  best.flat = hs[hs.length >> 1];
  return best;
};
// soak (or dry) the lane: g the ground kind, wet its moisture; kept so while the machine drives
const setLane = (lane, g, wet) => { for (const k of lane.cells) { S.mat[k] = g; S.m[k] = wet; S.w[k] = 0; S.h[k] = lane.flat; S.top[k] = 0; S.fresh[k] = 0; } };
const drive = (M, lane, g, wet, fwd) => {
  const [ax, az, bx, bz] = fwd ? [lane.x0, lane.z0, lane.x1, lane.z1] : [lane.x1, lane.z1, lane.x0, lane.z0];
  setLane(lane, g, wet);
  // lined up at rest 2 m before the lane's start, facing along it
  if (M.stopNow) M.stopNow();
  M.root.position.x = ax - (bx - ax) / L * 2; M.root.position.z = az - (bz - az) / L * 2;
  M.heading = Math.atan2(bx - ax, bz - az); M.v = 0; M.turn = 0;
  run(0.5); setLane(lane, g, wet);
  M.goTo({ x: bx, z: bz, straight: true });   // the same straight lane each time (no ground route round the mud)
  let tin = null, tout = null, tt = 0, slip = 0, ns = 0, off = 0, gsum = 0;
  for (; tt < 90; tt += 0.1) {
    run(0.1); setLane(lane, g, wet);
    const p = M.root.position, u = (p.x - ax) * (bx - ax) / L + (p.z - az) * (bz - az) / L;
    const s = Math.abs((p.x - ax) * (bz - az) / L - (p.z - az) * (bx - ax) / L);
    if (u >= MID0 && u <= MID1) { slip += M.slip || 0; ns++; off = Math.max(off, s); gsum += M.grip; }
    if (tout === null && u < MID0) tin = tt;   // (the last time before the far mark it was short of the near one: turning and backing at the start are not timed)
    if (tout === null && u >= MID1) tout = tt;
    if (tout !== null && M.state === 'ready' && !M.orders.length) break;
    if (!Number.isFinite(p.x)) break;
  }
  return { cross: tin !== null && tout !== null ? +(tout - tin).toFixed(2) : null, slip: ns ? +(slip / ns).toFixed(2) : 0, off: +off.toFixed(2), grip: ns ? +(gsum / ns).toFixed(2) : 0 };
};
const SOIL = 1, SAND = 0;
const res = {};
for (const kind of ['loader', 'bulldozer']) {
  const M = X.fleet.find((m) => m.kind === kind);
  if (!M) { check(false, `${kind}: in the sandbox`); continue; }
  X.select(M);
  if (M.stopNow) M.stopNow();   // nothing of its own on (a plain move each run, no job)
  const lane = laneFor(M);
  const r = { kind, rise: +lane.rise.toFixed(2) };
  // dry, mud and soupy sand in turn, RUNS times over, the direction alternating
  const legs = [];
  for (let i = 0; i < RUNS; i++) for (const [name, g, wet] of [['dry', SOIL, 0], ['mud', SOIL, 1], ['soupy', SAND, 1]]) legs.push([name, g, wet, (legs.length & 1) === 0]);
  for (const [name, g, wet, fwd] of legs) {
    const d = drive(M, lane, g, wet, fwd);
    (r[name] || (r[name] = [])).push(d);
  }
  setLane(lane, SOIL, 0);
  for (const k of ['dry', 'mud', 'soupy']) {
    const ok = r[k].every((d) => d.cross !== null);
    const cs = r[k].map((d) => d.cross).sort((a, b) => a - b);
    r[k + 'T'] = ok ? cs[cs.length >> 1] : null;   // the median run
    r[k + 'Slip'] = +(r[k].reduce((a, d) => a + d.slip, 0) / r[k].length).toFixed(2);
  }
  r.unstuck = X.fleet.foreman.stats.unstuck.filter((u) => u.m === (M.label || M.kind));
  res[kind] = r; out.runs.push(r);
  if (JSONOUT) console.log(JSON.stringify(r));
}
for (const m of X.fleet) if (!Number.isFinite(m.root.position.x)) out.nan.push(m.kind);

const Lr = res.loader, Dr = res.bulldozer;
if (Lr && Dr) {
  for (const r of [Lr, Dr]) check(r.dryT && r.mudT && r.soupyT, `${r.kind}: crossed the lane every time (dry ${r.dryT} s, mud ${r.mudT} s, soupy sand ${r.soupyT} s)`);
  if (Lr.dryT && Lr.mudT && Dr.dryT && Dr.mudT && Lr.soupyT && Dr.soupyT) {
    const lm = Lr.mudT / Lr.dryT, dm = Dr.mudT / Dr.dryT, ls = Lr.soupyT / Lr.dryT, ds = Dr.soupyT / Dr.dryT;
    check(lm >= 1.25, `the wheel loader is slower in mud than on dry dirt (${lm.toFixed(2)}x the time)`);
    check(ls >= 1.2, `the wheel loader is slower in soupy sand than on dry dirt (${ls.toFixed(2)}x)`);
    check(dm < lm - 0.12 && dm <= 1.25, `the bulldozer slows far less in mud (${dm.toFixed(2)}x against the loader's ${lm.toFixed(2)}x)`);
    check(ds < ls - 0.1, `and in soupy sand (${ds.toFixed(2)}x against ${ls.toFixed(2)}x)`);
    check(Lr.mudSlip >= 0.15 && Lr.mudSlip > Lr.drySlip + 0.1, `the loader's wheels spin in mud (slip ${Lr.mudSlip}, dry ${Lr.drySlip})`);
    check(Dr.mudSlip < Lr.mudSlip, `the bulldozer's tracks spin less (slip ${Dr.mudSlip})`);
  }
}
// slick clay: a slope a dry wheel loader climbs stalls it once the clay is soaked (the ground's own feel), and tracks
// hold a little more
{
  const HE = X.fleet.find((m) => m.kind === 'loader')?.heftSpec, HD = X.fleet.find((m) => m.kind === 'bulldozer')?.heftSpec;
  const stallOn = (spec, g, wet, climb) => {
    const H = new R.Heft(spec), sand = { groundFeel: (x, z, o) => MAT.feelOf(g, wet, 128, o), inside: () => false, sample: () => 0 };
    H.sense(sand, 0, 0); for (let i = 0; i < 300; i++) H.traction(1 / 60, climb, 0.01);
    return { stall: H.stall, state: H.state };
  };
  const CLAY = 3, dry = stallOn(HE, CLAY, 0, 0.3), wet = stallOn(HE, CLAY, 1, 0.3), dz = stallOn(HD, CLAY, 1, 0.2), lz = stallOn(HE, CLAY, 1, 0.2);
  if (JSONOUT) console.log(JSON.stringify({ clay: { dry, wet, dz, lz } }));
  check(dry.stall < 0.1 && wet.stall > 0.5 && wet.state === 'slick', `slick clay stalls the loader on a slope it climbs dry (stall ${dry.stall.toFixed(2)} dry, ${wet.stall.toFixed(2)} ${wet.state})`);
  check(dz.stall < lz.stall, `tracks hold slick clay better (bulldozer stall ${dz.stall.toFixed(2)}, loader ${lz.stall.toFixed(2)} on a gentler slope)`);
}
check(!out.nan.length, 'no NaN ' + out.nan.join(' '));

} catch (e) {
  console.log('FAIL the sandbox did not boot or run: ' + (e && e.stack || e));
  failed++;
}
fs.rmSync(RUN, { recursive: true, force: true });
console.log(failed ? failed + ' failed' : 'all passed');
process.exit(failed ? 1 : 0);
