// Excavate's tap check (Lane U, row 92; feeds row 105): every tap gets an answer at once. On the headless game it taps
// each kind of machine (asleep as it starts, then awake) and the ground beside it, and measures:
//   - handler time: real ms the tap's touch handlers take (down + up), budget HANDLER_MS
//   - answer: something seen or heard on that same frame (selection box, a sound, the "going there" ring, a puff)
//   - first motion: game time from the tap until any part of the machine moves (wheels, arm, turn); reported, and a
//     failure only with STRICT=1 (row 105), since wake-up and arm-tuck times are the machines' own (Lane V)
// Also: a tap while the digger is busy digging a painted patch, and three quick taps in a row (the ring follows the
// newest). Prints one line a check, then a table; exit 1 if any fails. About 1 to 2 minutes.
//   node tools/tapcheck.mjs            JSONFILE=out.json writes the numbers too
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
run(60);

const HANDLER_MS = +(process.env.HANDLER_MS || 25), MOTION_MS = 100, STRICT = !!process.env.STRICT;
const FRAME = 1000 / 60;
const step = (n = 1) => run(n);
const ms = (a) => Number(process.hrtime.bigint() - a) / 1e6;
let failed = 0; const check = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) failed++; };
// count every sound and every tap puff
let sounds = 0, puffs = 0;
for (const k of Object.getOwnPropertyNames(Object.getPrototypeOf(X.audio))) {
  const f = X.audio[k];
  if (typeof f !== 'function' || k === 'constructor' || /^(set|listen|spatial|fade|build|make|unlock|suspend|resume|noise)/.test(k)) continue;
  X.audio[k] = function (...a) { sounds++; return f.apply(this, a); };
}
const tp = X.particles.tapPuff.bind(X.particles); X.particles.tapPuff = (p) => { puffs++; return tp(p); };
const ev = (s) => ({ pointerId: 1, pointerType: 'touch', clientX: s.x, clientY: s.y, width: 5, height: 5, button: 0, preventDefault() {} });
// a tap: finger down, 5 frames (about 80 ms), finger up. Returns the real time the two handlers took.
function tap(s) {
  let h = process.hrtime.bigint(); I.down(ev(s)); let d = ms(h);
  step(5);
  h = process.hrtime.bigint(); I.up(ev(s)); d += ms(h);
  return d;
}
// what a machine looks like right now: every part's place and turn, as numbers
function pose(m) { const a = []; m.root.traverse((o) => { a.push(o.position.x, o.position.y, o.position.z, o.quaternion.x, o.quaternion.y, o.quaternion.z, o.quaternion.w); }); return a; }
// the parts that move by themselves when nobody asks (an idle engine shake, a beacon): left out of "first motion"
function restless(m) { const a = pose(m), mask = new Uint8Array(a.length); for (let k = 0; k < 20; k++) { step(); const b = pose(m); for (let i = 0; i < a.length && i < b.length; i++) if (Math.abs(a[i] - b[i]) > 1e-4) mask[i] = 1; } return mask; }
function moved(m, a, mask) { const b = pose(m); if (b.length !== a.length) return true; for (let i = 0; i < a.length; i++) if (!mask[i] && Math.abs(a[i] - b[i]) > 2e-3) return true; return false; }
const scr = (w) => { const v = I.screenOf(w); return { x: v[0], y: v[1] }; };
const onCanvas = (s) => s.x > 60 && s.x < 964 && s.y > 60 && s.y < 640;
function lookAt(m) { X.cam.follow = null; X.cam.target.x = m.root.position.x; X.cam.target.z = m.root.position.z; X.cam.vel.set(0.01, 0, 0); step(30); }
// a spot on the sand 4 to 6 m from the machine, on screen, with no machine on it
function groundNear(m) {
  const p = m.root.position;
  for (const d of [5, 4, 6, 3.5]) for (let k = 0; k < 12; k++) {
    const a = k / 12 * Math.PI * 2, x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
    if (!X.sand.inside(x, z, 1.5)) continue;
    const s = scr(m.root.position.clone().set(x, X.sand.heightAt(x, z), z));
    if (!onCanvas(s) || I.machineAt(s.x, s.y)) continue;
    const w = I.worldAt(s.x, s.y);
    if (w && X.sand.inside(w.x, w.z, 1.2) && Math.hypot(w.x - x, w.z - z) < 0.6) return s;
  }
  return null;
}
function machineSpot(m) {
  const box = m.boxOffset || { x: 0, y: 0, z: 0 }, hs = m.halfSize || { y: 1 };
  for (const y of [hs.y * 0.6, hs.y, 0.4, hs.y * 1.4]) {
    const s = scr(m.root.localToWorld(m.root.position.clone().set(box.x, y, box.z)));
    if (onCanvas(s) && I.machineAt(s.x, s.y) === m) return s;
  }
  return null;
}
const rows = [];
function oneMachine(m, label) {
  X.select(null); step(10); lookAt(m);
  const r = { kind: m.kind, as: label, state0: m.state };
  // 1) tap the machine itself
  const ms0 = machineSpot(m);
  if (!ms0) { r.note = 'not tappable on screen'; rows.push(r); return; }
  let s0 = sounds;
  r.pickMs = tap(ms0);
  const picked = I.sel === m && X.selBox.visible;
  r.pickAnswer = picked ? (sounds > s0 ? 'box + sound' : 'box') : 'none';
  check(picked, `${m.kind} (${label}): a tap on it picks it, box shows at once (${r.pickAnswer}, ${r.pickMs.toFixed(1)} ms)`);
  check(r.pickMs < HANDLER_MS, `${m.kind} (${label}): pick tap handled in ${r.pickMs.toFixed(1)} ms (budget ${HANDLER_MS})`);
  // let a sleepy machine wake for the "awake" pass only; this pass taps the ground right away
  const g = groundNear(m);
  if (!g) { r.note = 'no clear ground on screen'; rows.push(r); return; }
  const mask = restless(m);
  const before = pose(m);
  s0 = sounds; const p0 = puffs;
  r.state1 = m.state;
  r.moveMs = tap(g);
  const heard = sounds > s0, puff = puffs > p0;
  step(1);   // the very next drawn frame
  const ring = X.marker.gos.count > 0 && X.marker.gos.visible;
  r.moveAnswer = [heard && 'sound', puff && 'puff', ring && 'ring'].filter(Boolean).join(' + ') || 'none';
  check(heard && ring, `${m.kind} (${label}): a tap on the ground answers at once (${r.moveAnswer}, ${r.moveMs.toFixed(1)} ms)`);
  check(r.moveMs < HANDLER_MS, `${m.kind} (${label}): move tap handled in ${r.moveMs.toFixed(1)} ms (budget ${HANDLER_MS})`);
  r.answerMs = +(r.moveMs + FRAME).toFixed(1);   // on screen on the next frame drawn
  // first motion of any part, and first drive or turn (the root), in game time from the finger lifting
  const pos0 = m.root.position.clone(), q0 = m.root.quaternion.clone();
  let f = 1, any = null, drive = null;
  while (f < 600 && drive === null) {
    if (any === null && moved(m, before, mask)) any = f;
    if (m.root.position.distanceTo(pos0) > 0.05 || m.root.quaternion.angleTo(q0) > 0.035) drive = f;
    step(); f++;
  }
  r.motionMs = any !== null ? Math.round(any * FRAME) : null;
  r.driveMs = drive !== null ? Math.round(drive * FRAME) : null;
  if (STRICT) check(r.motionMs !== null && r.motionMs <= MOTION_MS && r.driveMs !== null && r.driveMs <= MOTION_MS * 3, `${m.kind} (${label}): first motion ${r.motionMs} ms (budget ${MOTION_MS}), drives at ${r.driveMs} ms (budget ${MOTION_MS * 3})`);
  // the ring stays till it gets there
  let arrived = false, ringGone = false;
  for (let k = 0; k < 60 * 25 && !arrived; k++) { step(); if (!X.marker.gos.visible) { ringGone = true; arrived = !(m.orders || []).some((o) => o.go) && !(m.target && m.target.go) && !(m.drive && m.drive.go); } }
  r.ringClears = arrived;
  rows.push(r);
}

const kinds = [...new Set(X.fleet.map((m) => m.kind))];
for (const k of kinds) oneMachine(X.fleet.find((m) => m.kind === k), 'as found');
// awake: each machine again, now that it is up and ready
for (const k of kinds) { const m = X.fleet.find((q) => q.kind === k); if (m.isAwake && !m.isAwake() && m.wake) { m.wake(); } step(200); oneMachine(m, 'awake'); }

// busy: the digger digging a painted patch gets a tap on the ground: answered at once, and the ring shows
{
  const m = X.fleet.find((q) => q.kind === 'excavator');
  X.select(m); lookAt(m); step(120);
  const p = m.root.position, P = X.marker.paint;
  const a = scr(m.root.position.clone().set(p.x + 3, X.sand.heightAt(p.x + 3, p.z), p.z)), b = scr(m.root.position.clone().set(p.x + 3, X.sand.heightAt(p.x + 3, p.z + 1.5), p.z + 1.5));
  I.down(ev(a)); for (let k = 1; k <= 8; k++) { step(); I.move(ev({ x: a.x + (b.x - a.x) * k / 8, y: a.y + (b.y - a.y) * k / 8 })); } I.up(ev(b));
  let f = 0; while (f < 900 && m.state !== 'digging') { step(); f++; }
  const g = groundNear(m), s0 = sounds;
  const h = g ? tap(g) : NaN; step(1);
  console.log(`     excavator was ${m.state} when tapped`);
  check(g && sounds > s0 && X.marker.gos.visible, `excavator busy digging: a tap on the ground answers at once (sound ${sounds > s0}, ring ${X.marker.gos.visible}, ${h.toFixed(1)} ms)`);
  rows.push({ kind: 'excavator', as: 'digging a patch', moveMs: h, answerMs: +(h + FRAME).toFixed(1) });
  void P;
}
// three quick taps: the ring follows the newest
{
  const m = X.fleet.find((q) => q.kind === 'bulldozer') || X.fleet[1];
  X.select(m); lookAt(m); step(60);
  const spots = []; const p = m.root.position;
  for (let k = 0; k < 16 && spots.length < 3; k++) { const a = k / 16 * Math.PI * 2, x = p.x + Math.cos(a) * 4.5, z = p.z + Math.sin(a) * 4.5; if (X.sand.inside(x, z, 1.5)) { const s = scr(m.root.position.clone().set(x, X.sand.heightAt(x, z), z)); if (onCanvas(s) && !I.machineAt(s.x, s.y) && I.worldAt(s.x, s.y)) spots.push(s); } }
  let worst = 0; for (const s of spots) worst = Math.max(worst, tap(s));
  step(1);
  const last = spots.length ? I.worldAt(spots.at(-1).x, spots.at(-1).y) : null;
  const goal = X.marker.goList.find(() => true);
  const close = last && X.marker.goList.some((o) => Math.hypot(o.x - last.x, o.z - last.z) < 0.8);
  check(spots.length >= 2 && close, `three quick taps: the ring is on the newest spot (${spots.length} taps, worst ${worst.toFixed(1)} ms${goal ? '' : ', no ring'})`);
}

console.log('\nkind          tapped          pick ms  answer               move ms  on screen ms  any part ms  drives ms  ring clears');
for (const r of rows) console.log(`${(r.kind + '').padEnd(13)} ${(r.as + '').padEnd(15)} ${r.pickMs != null ? r.pickMs.toFixed(1).padStart(7) : '      -'}  ${(r.moveAnswer || r.note || '').padEnd(20)} ${r.moveMs != null && !isNaN(r.moveMs) ? r.moveMs.toFixed(1).padStart(7) : '      -'}  ${String(r.answerMs ?? '-').padStart(12)}  ${String(r.motionMs ?? '-').padStart(11)}  ${String(r.driveMs ?? '-').padStart(9)}  ${r.ringClears ?? '-'}`);
const slow = rows.filter((r) => r.motionMs != null && r.motionMs > MOTION_MS), slowD = rows.filter((r) => r.driveMs != null && r.driveMs > MOTION_MS);
console.log(`\nfirst motion of any part over ${MOTION_MS} ms: ${slow.length} of ${rows.filter((r) => r.motionMs != null).length} ${slow.map((r) => r.kind + ' ' + r.as + ' ' + r.motionMs).join(', ')}`);
console.log(`starts driving or turning after more than ${MOTION_MS} ms: ${slowD.length} of ${rows.filter((r) => r.driveMs != null).length} ${slowD.map((r) => r.kind + ' ' + r.as + ' ' + r.driveMs).join(', ')}${STRICT ? '' : '  (reported only; STRICT=1 fails on these)'}`);
if (process.env.JSONFILE) fs.writeFileSync(process.env.JSONFILE, JSON.stringify(rows, null, 1));
console.log(failed ? `${failed} failed` : 'all passed');
fs.rmSync(RUN, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
