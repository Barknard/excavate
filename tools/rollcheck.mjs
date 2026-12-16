// Excavate's roller check (Lane U, row 49): a road roller rolls a painted strip the way it is done on site. It rolls
// a lane forward and back on the same line, never turns round on what it rolls, eases over into the next lane while it
// rolls forward (each lane overlapping the last a little), and covers the whole strip.
//   node tools/rollcheck.mjs [--json]
// Each scene runs in its own process (side by side): a strip painted straight ahead of the roller, one painted at 45
// degrees with the roller side on to it, and a long narrow one. Checks: the drum goes over at least 90% of the strip;
// it rolls each lane both ways (a forward run of at least 2 m on the strip followed by a backing run); while the drum
// is on the strip the roller faces the strip's way (within 35 degrees) at least 95% of the time; backing runs stay on
// their line (heading changes under 25 degrees each); no run turns it round more than 120 degrees; the job ends.
// Prints one line a check; exit 1 if any fails or the game fails to boot. About 15 s.
import fs from 'fs';
import path from 'path';
import os from 'os';
import { spawn } from 'child_process';
import { fileURLToPath, pathToFileURL } from 'url';

const ME = fileURLToPath(import.meta.url);
const GAME = path.resolve(path.dirname(ME), '..');
const JSONOUT = process.argv.includes('--json');
// the strip: from (x0, z0) to (x1, z1) relative to the roller's start, painted r either side; the roller's heading h
const SCENES = [
  { name: 'strip straight ahead', a: [0, 3], b: [0, 13], r: 2.4, h: 0, sec: 135 },
  { name: 'strip at 45 degrees, roller side on', a: [-2, 3], b: [5, 10], r: 2.4, h: Math.PI / 2, sec: 120 },
  { name: 'long narrow strip', a: [0, 3], b: [0, 17], r: 1.6, h: 0, sec: 100 },
];

if (process.env.RSCENE === undefined) {
  let failed = 0;
  const check = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) failed++; };
  const res = await Promise.all(SCENES.map((S, i) => new Promise((done) => {
    const ch = spawn(process.execPath, [ME], { env: { ...process.env, RSCENE: String(i) }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    ch.stdout.on('data', (d) => { out += d; }); ch.stderr.on('data', (d) => { err += d; });
    const kill = setTimeout(() => ch.kill('SIGKILL'), 600000);
    ch.on('close', () => { clearTimeout(kill); const m = out.match(/^RRESULT (.*)$/m); done(m ? JSON.parse(m[1]) : { error: (err || out).slice(-800) }); });
  })));
  res.forEach((r, i) => {
    const S = SCENES[i];
    if (r.error) { check(false, `${S.name}: ran (${r.error.replace(/\s+/g, ' ').slice(-300)})`); return; }
    check(r.cover >= 0.9, `${S.name}: rolls the whole strip (${Math.round(r.cover * 100)}% under the drum, at least 90%)`);
    check(r.lanes >= r.need && r.backs >= r.lanes - 1, `${S.name}: rolls each lane forward and back (${r.lanes} forward runs, ${r.backs} back, ${r.need} lanes)`);
    check(r.aligned >= 0.95, `${S.name}: faces the strip's way while on it (${Math.round(r.aligned * 100)}% of the time, at least 95%)`);
    check(r.backTurn < 25, `${S.name}: backs straight along its lane (worst backing run turns ${r.backTurn} degrees, under 25)`);
    check(r.worstLeg < 120, `${S.name}: never turns round (worst run turns ${r.worstLeg} degrees, under 120)`);
    check(r.done, `${S.name}: finishes the job (${r.done ? 'in ' + r.doneAt + ' s' : 'not done in ' + S.sec + ' s'})`);
    check(!r.nan, `${S.name}: no NaN`);
  });
  if (JSONOUT) console.log(JSON.stringify(res));
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
}

// ------------------------------------------------------------------------------------------------- one scene (child)
const S = SCENES[+process.env.RSCENE];
let seed = +(process.env.SEED || 777); Math.random = () => { seed = (seed + 0x6d2b79f5) | 0; let r = Math.imul(seed ^ (seed >>> 15), 1 | seed); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
const RUN = fs.mkdtempSync(path.join(os.tmpdir(), 'excavate-roll-'));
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
  const m = X.fleet.find((q) => q.kind === 'roller');
  if (!m) throw new Error('no roller');
  // everyone else parked out of the way along the far edge, the props cleared from the work area
  X.fleet.forEach((o, i) => { if (o !== m) { o.root.position.set(-27 + (i % 10) * 5.5, 0, 27 - Math.floor(i / 10) * 5); if (o.orders) o.orders.length = 0; if (o.steps) o.steps.length = 0; } });
  let k = 0;
  for (const toy of X.extras.toys) {
    if (toy.st !== 'out' || Math.abs(toy.x) > 18 || Math.abs(toy.z) > 18) continue;
    toy.x = -29 + (k % 6) * 0.9; toy.z = 29 - Math.floor(k / 6) * 0.9; toy.y = X.sand.heightAt(toy.x, toy.z); k++;
    X.extras.placeToy(toy);
  }
  m.root.position.set(0, 0, -8); m.heading = S.h; m.placeOnGround(1);
  X.fleet.forEach((o) => o.placeOnGround && o.placeOnGround(1));
  const p = m.root.position;
  const x0 = S.a[0], z0 = -8 + S.a[1], x1 = S.b[0], z1 = -8 + S.b[1], len = Math.hypot(x1 - x0, z1 - z0);
  const ux = (x1 - x0) / len, uz = (z1 - z0) / len, face = Math.atan2(ux, uz);
  const reg = new Region(X.sand.size);
  reg.line(x0, z0, x1, z1, S.r, 0.3);
  reg.stroke = { x: x0, z: z0, base: X.sand.heightAt(x0, z0), dx: ux, dz: uz };
  const cells = reg.list.slice(), hit = new Set();
  X.select(m); X.input.areaOrder(m, reg); X.select(null);
  const wrapA = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
  // runs: one gear at a time; a run counts as a lane pass when at least 2 m of it is on the strip
  let gear = 0, leg = { len: 0, on: 0, turn: 0 }, worstLeg = 0, lanes = 0, backs = 0, backTurn = 0, onT = 0, alignT = 0;
  let lx = p.x, lz = p.z, lh = m.heading, nan = false, done = false, doneAt = 0, t0 = t;
  const endLeg = () => {
    worstLeg = Math.max(worstLeg, Math.abs(leg.turn));
    if (leg.on >= 2) { if (gear > 0) lanes++; else { backs++; backTurn = Math.max(backTurn, Math.abs(leg.turn)); } }
    leg = { len: 0, on: 0, turn: 0 };
  };
  run(S.sec, () => {
    const dx = p.x - lx, dz = p.z - lz, d = Math.hypot(dx, dz), dh = wrapA(m.heading - lh);
    const mv = dx * Math.sin(m.heading) + dz * Math.cos(m.heading);
    const g = mv > 2e-3 ? 1 : mv < -2e-3 ? -1 : 0;
    if (g && g !== gear) { endLeg(); gear = g; }
    leg.len += d; leg.turn += dh;
    lx = p.x; lz = p.z; lh = m.heading;
    if (!Number.isFinite(p.x + p.z + m.heading)) nan = true;
    const C = m.local(0, 0.95), on = reg.contains(C.x, C.z);
    if (on && d > 1e-4) {
      leg.on += d; onT++;
      if (Math.abs(wrapA(m.heading - face)) < 0.61) alignT++;
      const fx = Math.sin(m.heading), fz = Math.cos(m.heading);
      for (const c of cells) {
        const ex = reg.cx(c) - C.x, ez = reg.cz(c) - C.z;
        if (Math.abs(ex * fx + ez * fz) < 0.4 && Math.abs(ex * fz - ez * fx) < 0.92) hit.add(c);
      }
    }
    if (process.env.TRACE && Math.round(t / 1000 * 60) % 30 === 0) console.log('t', ((t - t0) / 1000).toFixed(1), p.x.toFixed(1), p.z.toFixed(1), Math.round(m.heading * 57.3), (m.steps || []).slice(0, 3).map((q) => q.k + (q.lane ? 'L' : '') + (q.x != null ? '(' + q.x.toFixed(1) + ',' + q.z.toFixed(1) + ')' : '')).join(' '), 'orders', m.orders.length);
    if (!done && !m.orders.length && !(m.steps && m.steps.length) && t - t0 > 3000) { done = true; doneAt = Math.round((t - t0) / 1000); }
  });
  endLeg();
  const need = Math.ceil((S.r * 2) / 1.6 - 0.05);
  console.log('RRESULT ' + JSON.stringify({ cover: +(hit.size / cells.length).toFixed(3), lanes, backs, need, aligned: +(alignT / Math.max(1, onT)).toFixed(3), backTurn: Math.round(backTurn * 57.3), worstLeg: Math.round(worstLeg * 57.3), done, doneAt, nan }));
} finally { fs.rmSync(RUN, { recursive: true, force: true }); }
process.exit(0);
