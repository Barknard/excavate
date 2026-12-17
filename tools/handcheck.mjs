// Excavate's hand-driving check (Lane U, row 107): with a machine picked, the arrow keys drive it. On the headless game,
// for one machine of each kind that drives, it holds the keys and checks:
//   - up drives it forward and down backs it up, at about its own speed (spec.speed; the excavator's own 1.6 m/s)
//   - up with left turns it to its left and up with right to its right; tracks turn on the spot with left or right alone
//   - the camera follows it, and its own job waits while it is driven
// Then: soaked mud slows the wheel loader (the ground's own grip), it stops short of another machine in its way, the
// arrows look around when no machine is picked while WASD always does, and a move order it had before it was driven
// carries on once it is put down (row 93's X: select(null)), and Space gives it the patch just ahead as its job.
// Prints one line a check; exit 1 if any fails. About 1 min.
//   node tools/handcheck.mjs
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { pathToFileURL, fileURLToPath } from 'node:url';
const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const RUN = fs.mkdtempSync(path.join(os.tmpdir(), 'excavate-tap-'));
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
globalThis.location = { protocol: 'http:', hostname: 'x', search: process.env.SEARCH || '?skip=1' };
globalThis.__t = 0; Object.defineProperty(globalThis, 'performance', { value: { now: () => globalThis.__t }, configurable: true });
let raf = null; globalThis.requestAnimationFrame = (f) => { raf = f; };
await import(pathToFileURL(path.join(RUN, 'src/main.js')).href);
const X = globalThis.excavate, I = X.input;
let t = 0; const run = (n) => { for (let i = 0; i < n; i++) { t += 1000 / 60; globalThis.__t = t; raf(t); } };
const sec = (s) => run(Math.round(s * 60));
run(60);
let failed = 0; const check = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) failed++; };
const K = I.keys;
const hold = (keys, s) => { K.clear(); for (const k of keys) K.add(k); sec(s); K.clear(); };
const P = (m) => ({ x: m.root.position.x, z: m.root.position.z, h: m.heading });
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const S = X.sand, lim = (S.bound ?? S.size / 2) - 4;
// open, fairly flat ground for a machine: room ahead, behind and to both sides for its turning circle, away from water,
// the edge and the others (its footprint tested where it would stand along the way: contact.js overlapAt)
const C = await import(pathToFileURL(path.join(RUN, 'src/contact.js')).href);
function openSpot(m) {
  let best = null;
  for (let x = -lim; x <= lim; x += 2) for (let z = -lim; z <= lim; z += 2) for (const h of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const fx = Math.sin(h), fz = Math.cos(h);
    let bad = 0, g0 = Infinity, g1 = -Infinity;
    for (let u = -6; u <= 10; u += 1) for (let s = -4; s <= 4; s += 2) {
      const px = x + fx * u + fz * s, pz = z + fz * u - fx * s;
      if (Math.abs(px) > lim + 2 || Math.abs(pz) > lim + 2) { bad += 99; continue; }
      const k = S.cellAt(px, pz); if (k < 0 || S.w[k] > 0.01) bad += 9;
      const g = S.heightAt(px, pz); g0 = Math.min(g0, g); g1 = Math.max(g1, g);
      for (const o of X.fleet) if (o !== m && Math.hypot(o.root.position.x - px, o.root.position.z - pz) < 3.2) bad += 9;
      if (bad > 30) break;
    }
    if (bad > 30) continue;
    for (let u = -4; u <= 8; u += 2) for (const s of [-3, 0, 3]) if (C.overlapAt(m, x + fx * u + fz * s, z + fz * u - fx * s, h, C.GAP) > 0) bad += 50;
    const sc = bad + (g1 - g0) * 3;
    if (!best || sc < best.sc) best = { sc, x, z, h };
  }
  return best;
}
function placeAt(m, sp) {
  if (!sp) return;
  if (m.stopNow) m.stopNow();
  m.root.position.x = sp.x; m.root.position.z = sp.z; m.heading = sp.h; m.v = 0;
}
// the others go to sleep where they stand, so none wanders into the one being driven while it is measured
function hush(m) { for (const o of X.fleet) if (o !== m) { if (o.stopNow) o.stopNow(); if (o.sleep) o.sleep(); } sec(0.2); }
// how far it turned while the keys are held and as it settles, frame by frame (a fast spin can go past half a turn)
function turned(m, keys, s, settle) {
  let h = m.heading, tot = 0;
  K.clear(); for (const k of keys) K.add(k);
  for (let i = 0, n = Math.round((s + settle) * 60); i < n; i++) {
    if (i === Math.round(s * 60)) K.clear();
    run(1); tot += wrap(m.heading - h); h = m.heading;
  }
  K.clear();
  return tot;
}
const awake = (m) => m.isAwake() && m.state !== 'waking';
function wakeUp(m) { if (!m.isAwake()) m.wake(); for (let i = 0; i < 300 && !awake(m); i++) run(1); }

const kinds = new Map();
for (const m of X.fleet) if (!kinds.has(m.kind)) kinds.set(m.kind, m);
const rows = [];
for (const [kind, m] of kinds) {
  if (kind === 'crane') { X.select(m); hold(['ArrowUp'], 0.5); check(!I.driver.m, 'crane: the arrows do not drive the tower crane (it stands where it is)'); X.select(null); continue; }
  if (typeof m.moveBy !== 'function' && typeof m.updateDrive !== 'function') continue;
  hush(m);
  const sp = openSpot(m);
  if (!sp || sp.sc > 30) { check(false, `${kind}: room to drive somewhere in the sandbox`); continue; }
  X.select(m); wakeUp(m); placeAt(m, sp); sec(0.6);
  const wheel = m.spec ? m.spec.steer === 'wheel' : false, speed = m.spec ? m.spec.speed : 1.6;
  const r = { kind, steer: m.spec ? m.spec.steer : 'track' };
  // up: forward, at about its own speed once going
  let a = P(m);
  hold(['ArrowUp'], 1.0);
  const b = P(m); hold(['ArrowUp'], 1.5); const c = P(m);
  const fx = Math.sin(a.h), fz = Math.cos(a.h);
  const fwd = (c.x - a.x) * fx + (c.z - a.z) * fz;
  r.speed = +(Math.hypot(c.x - b.x, c.z - b.z) / 1.5).toFixed(2); r.ofSpec = +(r.speed / speed).toFixed(2);
  check(fwd > 1.2 && I.driver.m === m, `${kind}: up drives it forward (${fwd.toFixed(2)} m in 2.5 s)`);
  check(r.ofSpec > 0.6 && r.ofSpec < 1.15, `${kind}: at about its own speed (${r.speed} m/s, ${r.ofSpec}x its ${speed})`);
  check(X.cam.follow === m, `${kind}: the camera follows it`);
  sec(0.8);
  // down: back
  a = P(m); hold(['ArrowDown'], 2.0); sec(0.5); let d = P(m);
  const back = (d.x - a.x) * Math.sin(a.h) + (d.z - a.z) * Math.cos(a.h);
  check(back < -0.8, `${kind}: down backs it up (${back.toFixed(2)} m)`);
  // up and left: to its left (heading grows), up and right: to its right
  placeAt(m, sp); sec(0.4);   // (each from the middle of its open ground, so the turning circle stays clear)
  const tl = turned(m, ['ArrowUp', 'ArrowLeft'], 2.0, 0.5);
  placeAt(m, sp); sec(0.4);
  const tr = turned(m, ['ArrowUp', 'ArrowRight'], 2.0, 0.5);
  placeAt(m, sp); sec(0.4);
  r.left = +tl.toFixed(2); r.right = +tr.toFixed(2);
  check(tl > 0.25 && tr < -0.25, `${kind}: up and left turns it left (${tl.toFixed(2)} rad), up and right turns it right (${tr.toFixed(2)} rad)`);
  // left alone: tracks turn on the spot; wheels stand (they only steer as they roll)
  a = P(m); const spin = turned(m, ['ArrowLeft'], 0.7, 0.3); d = P(m);
  const slid = Math.hypot(d.x - a.x, d.z - a.z);
  if (wheel) check(Math.abs(spin) < 0.05 && slid < 0.1, `${kind}: left alone does not move a wheeled machine (${spin.toFixed(2)} rad, ${slid.toFixed(2)} m)`);
  else check(spin > 0.3 && slid < 0.5, `${kind}: left alone turns it on the spot (${spin.toFixed(2)} rad, moved ${slid.toFixed(2)} m)`);
  // no keys: it stands, its own job waiting (no sleeping off either)
  a = P(m); sec(3); d = P(m);
  check(Math.hypot(d.x - a.x, d.z - a.z) < 0.05 && awake(m), `${kind}: with the keys let go it stands, awake`);
  check(!Object.values(r).some((v) => typeof v === 'number' && !Number.isFinite(v)) && Number.isFinite(m.root.position.x), `${kind}: no NaN`);
  X.select(null); sec(0.3);
  check(!I.driver.m && !m.hand, `${kind}: put down, it is no longer driven`);
  rows.push(r);
}

// soaked mud slows the wheel loader (the ground's own grip)
{
  const m = kinds.get('loader');
  if (m) {
    hush(m); const sp = openSpot(m); X.select(m); wakeUp(m);
    const lane = (g, wet) => { const fx = Math.sin(sp.h), fz = Math.cos(sp.h); for (let u = -6; u <= 10; u += S.dx * 0.5) for (let s = -2.5; s <= 2.5; s += S.dx * 0.5) { const k = S.cellAt(sp.x + fx * u + fz * s, sp.z + fz * u - fx * s); if (k >= 0) { S.mat[k] = g; S.m[k] = wet; S.w[k] = 0; } } };
    const go = (g, wet) => { lane(g, wet); placeAt(m, sp); sec(0.6); const a = P(m); for (let i = 0; i < 30; i++) { K.clear(); K.add('ArrowUp'); sec(0.1); lane(g, wet); } K.clear(); const b = P(m); sec(0.8); return Math.hypot(b.x - a.x, b.z - a.z); };
    const dry = go(1, 0), mud = go(1, 1);
    lane(1, 0);
    check(mud < dry * 0.85, `the wheel loader goes slower by hand in soaked mud (${mud.toFixed(2)} m against ${dry.toFixed(2)} m dry in 3 s)`);
    X.select(null); sec(0.3);
  }
}

// it stops short of another machine in its way
{
  const m = kinds.get('loader'), o = kinds.get('bulldozer');
  if (m && o) {
    hush(m); const sp = openSpot(m);
    X.select(m); wakeUp(m); placeAt(m, sp); sec(0.3);
    if (o.stopNow) o.stopNow();
    o.root.position.x = sp.x + Math.sin(sp.h) * 7; o.root.position.z = sp.z + Math.cos(sp.h) * 7; o.heading = sp.h + Math.PI / 2;
    sec(0.6);
    let near = Infinity;
    for (let i = 0; i < 60; i++) { K.clear(); K.add('ArrowUp'); sec(0.1); near = Math.min(near, Math.hypot(m.root.position.x - o.root.position.x, m.root.position.z - o.root.position.z)); }
    K.clear(); sec(0.5);
    const ov = C.overlapAt(m, m.root.position.x, m.root.position.z, m.heading, 0);
    const shoved = Math.hypot(o.root.position.x - (sp.x + Math.sin(sp.h) * 7), o.root.position.z - (sp.z + Math.cos(sp.h) * 7));
    // (overlap: the springs' dive on stopping can tip the nose a few cm in, less than the 6 cm gap machines keep)
    check(near < 6.5 && ov < 0.06 && shoved < 0.3, `it drives up to a bulldozer in its way and stops there (closest ${near.toFixed(2)} m between their middles, overlap ${ov.toFixed(3)}, bulldozer pushed ${shoved.toFixed(2)} m)`);
    X.select(null); sec(0.3);
  }
}

// the arrows look around with nothing picked; WASD always does, and does not drive
{
  X.select(null); sec(0.2);
  let a = X.cam.target.clone(); hold(['ArrowRight'], 0.5);
  check(X.cam.target.distanceTo(a) > 0.5 && !I.driver.m, `the arrows look around with no machine picked (${X.cam.target.distanceTo(a).toFixed(2)} m)`);
  const m = kinds.get('bulldozer');
  if (m) {
    X.select(m); wakeUp(m); sec(0.3);
    const p0 = P(m); a = X.cam.target.clone(); hold(['d'], 0.5); const p1 = P(m);
    check(X.cam.target.distanceTo(a) > 0.5 && Math.hypot(p1.x - p0.x, p1.z - p0.z) < 0.02 && !I.driver.m, `WASD looks around with a machine picked and does not drive it`);
    X.select(null); sec(0.2);
  }
}

// a move it had before it was driven carries on once it is put down
{
  const m = kinds.get('loader');
  if (m) {
    hush(m); const sp = openSpot(m);
    X.select(m); wakeUp(m); placeAt(m, sp); sec(0.3);
    const gx = sp.x + Math.sin(sp.h) * 8, gz = sp.z + Math.cos(sp.h) * 8;
    m.goTo({ x: gx, z: gz }); sec(0.5);
    hold(['ArrowLeft', 'ArrowDown'], 1.5); sec(0.6);   // (it eases to a stop)
    const a = P(m), d0 = Math.hypot(a.x - gx, a.z - gz);
    sec(2);
    const b = P(m);
    check(Math.hypot(b.x - a.x, b.z - a.z) < 0.05, `while driven, its own move waits (it stands with the keys let go)`);
    X.select(null);
    let dn = d0;
    for (let i = 0; i < 30 && dn > 1.2; i++) { sec(1); dn = Math.hypot(m.root.position.x - gx, m.root.position.z - gz); }
    check(dn < 1.2, `put down, it carries on to the spot it was sent to (${d0.toFixed(1)} m away, now ${dn.toFixed(2)} m)`);
  }
}

// Space: it works the patch just ahead of it (a short brush stroke there), and that job takes over from the arrows
{
  const took = [], none = [];
  for (const [kind, m] of kinds) {
    if (kind === 'crane') continue;
    hush(m); const sp = openSpot(m);
    X.select(m); wakeUp(m); placeAt(m, sp); sec(0.3);
    hold(['ArrowUp'], 0.4); sec(0.4);
    const a = P(m), fx = Math.sin(a.h), fz = Math.cos(a.h);
    const cells = [];
    for (let d = 2; d <= 7; d += 0.5) for (let s = -1; s <= 1; s += 0.5) cells.push([a.x + fx * d + fz * s, a.z + fz * d - fx * s]);
    const h0 = cells.map(([x, z]) => S.heightAt(x, z));
    I.spaceHit = true; sec(0.2);
    const job = !!(m.area && !m.area.finished) || !!(m.pendingArea && !m.pendingArea.finished);
    (job && !I.driver.m ? took : none).push(kind);
    if (kind === 'excavator') {   // it digs there, or holds its scoop for the truck it called to be beside it first
      let dh = 0, at = false;
      for (let i = 0; i < 25 && dh <= 0.5; i++) {
        sec(1); dh = 0; cells.forEach(([x, z], k) => { dh += Math.abs(S.heightAt(x, z) - h0[k]); });
        at = at || ((m.state === 'digging' || m.state === 'holding') && !!m.target);
      }
      check(dh > 0.5 || at, `Space: the excavator goes to work on the ground just ahead of it (${dh > 0.5 ? 'moved ' + dh.toFixed(2) + ' m of height over ' + cells.length + ' spots' : 'at the dig, holding its scoop for its truck'})`);
    }
    if (kind === 'bulldozer') {   // (on flat ground a pass changes little: it goes over the patch with its blade)
      let far = 0;
      for (let i = 0; i < 20; i++) { sec(1); const b = P(m); far = Math.max(far, (b.x - a.x) * fx + (b.z - a.z) * fz); }
      check(far > 2, `Space: the bulldozer goes to work over the patch just ahead of it (${far.toFixed(1)} m along it)`);
    }
    m.stopNow && m.stopNow(); X.select(null); sec(0.2);
  }
  check(!none.length, `Space: each machine takes the patch ahead as its job and lets go of the arrows (${took.length} did${none.length ? '; not: ' + none.join(', ') : ''})`);
}

console.log('kind'.padEnd(14) + 'steer'.padEnd(7) + 'm/s'.padStart(6) + 'of spec'.padStart(9) + 'left'.padStart(7) + 'right'.padStart(7));
for (const r of rows) console.log(r.kind.padEnd(14) + String(r.steer).padEnd(7) + String(r.speed).padStart(6) + String(r.ofSpec).padStart(9) + String(r.left).padStart(7) + String(r.right).padStart(7));
fs.rmSync(RUN, { recursive: true, force: true });
console.log(failed ? failed + ' failed' : 'all passed');
process.exit(failed ? 1 : 0);
