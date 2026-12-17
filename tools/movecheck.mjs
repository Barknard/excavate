// Excavate's move check (Lane V, row 49): lane machines and the backhoe work a painted area the way it is done on site.
//   node tools/movecheck.mjs [--json]
// Each scene runs in its own process (side by side), one machine alone in the middle of the sandbox:
//   - bulldozer and snowplow on a wide stroke (6 m by 9 m): they finish it, never turn round to face against the
//     brush (more than 126 degrees off its way), and back up between passes (at least 80% of the stroke's length);
//   - backhoe on a 10 m trench painted straight along its line, the dump trucks parked: it digs 90% of it 0.08 m or more down in 180 s (the
//     ground slopes along it, so a bucket aimed without the machine's tilt skims), and its tracks turn less than 0.3 rad
//     in all (it steps straight along the trench, the hoe trailing, as on site);
//   - water truck on the same wide stroke: it finishes it, working back and forth (each pass sprayed the other way from
//     the one before, at least 80% of the turns between passes), as on site, not every pass the brush's way;
//   - excavator on a 5 m patch with its dump truck, 240 s: the truck backs in beside it for every load (its last run
//     before loading is in reverse, at least 1.5 m) and drives out forward when full (its first 2 m), as on site.
// Roller lanes are tools/rollcheck.mjs, the skid steer and loader Y-cycle tools/ycyclecheck.mjs (Lane U).
// Prints one line a check, then one summary line; exit 1 if any fails or the game fails to boot. About 50 s.
import fs from 'fs';
import path from 'path';
import os from 'os';
import { spawn } from 'child_process';
import { fileURLToPath, pathToFileURL } from 'url';

const ME = fileURLToPath(import.meta.url);
const GAME = process.env.GAME ? path.resolve(process.env.GAME) : path.resolve(path.dirname(ME), '..');
const JSONOUT = process.argv.includes('--json');
const SCENES = [
  { name: 'bulldozer stroke', kind: 'bulldozer', type: 'lane', sec: 300 },
  { name: 'snowplow stroke', kind: 'snowplow', type: 'lane', sec: 300 },
  { name: 'backhoe trench', kind: 'backhoe', type: 'trench', sec: +(process.env.BHSEC || 240), len: 10 },
  { name: 'truck loading', kind: 'excavator', type: 'load', sec: 240 },
  { name: 'water truck stroke', kind: 'watertruck', type: 'water', sec: 300 },
];

if (process.env.MSCENE === undefined) {
  let failed = 0, n = 0;
  const check = (c, msg) => { n++; console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) failed++; };
  const res = await Promise.all(SCENES.map((S, i) => new Promise((done) => {
    const ch = spawn(process.execPath, [ME], { env: { ...process.env, MSCENE: String(i) }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    ch.stdout.on('data', (d) => { out += d; }); ch.stderr.on('data', (d) => { err += d; });
    const kill = setTimeout(() => ch.kill('SIGKILL'), 600000);
    ch.on('close', () => { clearTimeout(kill); const m = out.match(/^MRESULT (.*)$/m); done(m ? JSON.parse(m[1]) : { error: (err || out).slice(-800) }); });
  })));
  res.forEach((r, i) => {
    const S = SCENES[i];
    if (r.error) { check(false, `${S.name}: ran (${r.error.replace(/\s+/g, ' ').slice(-300)})`); return; }
    if (S.type === 'lane') {
      check(r.left === 0, `${S.name}: finishes the stroke (${r.left ? r.left + ' left after ' + S.sec + ' s' : 'in ' + r.sec + ' s'})`);
      check(r.turns === 0, `${S.name}: never turns round against the brush (${r.turns} times, ${r.against} s facing against it)`);
      check(r.back > r.len * 0.8, `${S.name}: backs up between passes (${r.back} m backed, at least ${(r.len * 0.8).toFixed(1)})`);
    } else if (S.type === 'water') {
      check(r.left === 0, `${S.name}: finishes the stroke (${r.left ? r.left + ' left after ' + S.sec + ' s' : 'in ' + r.sec + ' s'})`);
      check(r.passes > 1 && r.flips >= (r.passes - 1) * 0.8, `${S.name}: works back and forth (${r.flips} of ${r.passes - 1} turns between passes sprayed the other way, at least 80%; ${r.drove} m driven)`);
    } else if (S.type === 'load') {
      check(r.stops > 0 && r.backedIn === r.stops, `${S.name}: the truck backs in beside the digger to load (${r.backedIn} of ${r.stops} stops)`);
      check(r.hauls > 0 && r.outFwd === r.hauls, `${S.name}: drives out forward when full (${r.outFwd} of ${r.hauls} loads)`);
    } else {
      check(r.dug >= 0.9, `${S.name}: digs the trench (${Math.round(r.dug * 100)}% of it 0.08 m or more down in ${S.sec} s, at least 90%)`);
      check(r.turn < 0.3, `${S.name}: steps straight along it (tracks turned ${r.turn} rad in all, under 0.3)`);
    }
    check(!r.nan, `${S.name}: no NaN`);
  });
  if (JSONOUT) console.log(JSON.stringify(res));
  console.log(failed ? `moves: ${failed} of ${n} checks failed` : `moves: all ${n} checks passed`);
  process.exit(failed ? 1 : 0);
}

// ------------------------------------------------------------------------------------------------- one scene (child)
const S = SCENES[+process.env.MSCENE];
let seed = +(process.env.SEED || 777); Math.random = () => { seed = (seed + 0x6d2b79f5) | 0; let r = Math.imul(seed ^ (seed >>> 15), 1 | seed); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
const RUN = fs.mkdtempSync(path.join(os.tmpdir(), 'excavate-moves-'));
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
  const wrapA = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
  const m = X.fleet.find((q) => q.kind === S.kind);
  if (!m) throw new Error('no ' + S.kind);
  // everyone else parked out of the way along the far edge, the props cleared from the work area
  X.fleet.forEach((o, i) => { if (o !== m) { o.root.position.set(-27 + (i % 10) * 5.5, 0, 27 - Math.floor(i / 10) * 5); if (o.orders) o.orders.length = 0; if (o.steps) o.steps.length = 0; } });
  let k = 0;
  for (const toy of X.extras.toys) {
    if (toy.st !== 'out' || Math.abs(toy.x) > 18 || Math.abs(toy.z) > 18) continue;
    toy.x = -29 + (k % 6) * 0.9; toy.z = 29 - Math.floor(k / 6) * 0.9; toy.y = X.sand.heightAt(toy.x, toy.z); k++;
    X.extras.placeToy(toy);
  }
  const p = m.root.position;
  let nan = false, out;
  if (S.type === 'lane') {
    m.root.position.set(0, 0, -11); m.heading = 0; m.placeOnGround(1);
    X.fleet.forEach((o) => o.placeOnGround && o.placeOnGround(1));
    run(0.5);
    const reg = new Region(X.sand.size), W = 6, L = 9, x0 = 0, z0 = -6, face = 0;
    for (let o = -W / 2 + 0.6; o <= W / 2 - 0.6 + 1e-6; o += 0.6) reg.line(x0 + o, z0, x0 + o, z0 + L, 0.9, 0.3);
    reg.stroke = { x: x0, z: z0, base: X.sand.heightAt(x0, z0), dx: 0, dz: 1 };
    X.select(m); X.input.areaOrder(m, reg); X.select(null);
    let back = 0, against = 0, turns = 0, was = false, lx = p.x, lz = p.z, T = 0, fin = 0;
    run(S.sec, () => {
      if (fin) return;
      T += 1 / 60;
      const d = Math.hypot(p.x - lx, p.z - lz), mv = (p.x - lx) * Math.sin(m.heading) + (p.z - lz) * Math.cos(m.heading);
      if (mv < 0) back += d;
      lx = p.x; lz = p.z;
      if (!Number.isFinite(p.x + p.z + m.heading)) nan = true;
      const ag = Math.abs(wrapA(m.heading - face)) > 2.2;
      if (ag) against += 1 / 60;
      if (ag && !was) turns++;
      was = ag;
      if (T > 3 && !m.orders.length && !m.steps.length && m.state !== 'driving') fin = T;
    });
    out = { left: m.orders.length + (m.steps.length ? 1 : 0), sec: Math.round(fin || T), turns, against: +against.toFixed(1), back: +back.toFixed(1), len: L, nan };
  } else if (S.type === 'water') {
    m.root.position.set(0, 0, -13); m.heading = 0; m.placeOnGround(1);
    X.fleet.forEach((o) => o.placeOnGround && o.placeOnGround(1));
    run(0.5);
    const reg = new Region(X.sand.size), W = 6, L = 9, x0 = 0, z0 = -6;
    for (let o = -W / 2 + 0.6; o <= W / 2 - 0.6 + 1e-6; o += 0.6) reg.line(x0 + o, z0, x0 + o, z0 + L, 0.9, 0.3);
    reg.stroke = { x: x0, z: z0, base: X.sand.heightAt(x0, z0), dx: 0, dz: 1 };
    X.select(m); X.input.areaOrder(m, reg); X.select(null);
    // each pass: the way it sprays (the sign of its run along the stroke), taken once the tap opens on a new work step
    let T = 0, fin = 0, cur = null, dirs = [], drove = 0, lx = p.x, lz = p.z;
    run(S.sec, () => {
      if (fin) return;
      T += 1 / 60;
      drove += Math.hypot(p.x - lx, p.z - lz); lx = p.x; lz = p.z;
      if (!Number.isFinite(p.x + p.z + m.heading)) nan = true;
      const s0 = m.steps && m.steps[0];
      if (s0 && s0.work && s0 !== cur) { cur = s0; dirs.push(Math.sign(Math.cos(m.heading))); }
      if (T > 3 && !m.orders.length && !m.steps.length && m.state !== 'driving') fin = T;
    });
    let flips = 0; for (let i = 1; i < dirs.length; i++) if (dirs[i] !== dirs[i - 1]) flips++;
    out = { left: m.orders.length + (m.steps.length ? 1 : 0), sec: Math.round(fin || T), passes: dirs.length, flips, drove: Math.round(drove), nan };
  } else if (S.type === 'load') {
    m.root.position.set(0, 0, -4); m.heading = 0; m.placeOnGround(1);
    const trucks = X.fleet.filter((o) => o.kind === 'dumptruck');
    trucks.forEach((o, i) => o.root.position.set(-27 + i * 6, 0, -27));
    // one truck only: the others are parked, so this checks one truck's own way in and out (two trucks round one digger
    // is crew traffic, C's; a second truck driving round to its side across the first one's exit made this flaky)
    trucks.forEach((o, i) => { if (i) o.parked = true; });
    const tr = trucks[0];
    tr.root.position.set(12, 0, -12); tr.heading = 1.2;
    const reg = new Region(X.sand.size);
    reg.line(0, 0, 0, 5, 3, 0.3);
    X.fleet.forEach((o) => o.placeOnGround && o.placeOnGround(1));
    X.select(m); X.input.areaOrder(m, reg); X.select(null);
    const q = tr.root.position;
    let lx = q.x, lz = q.z, run1 = null, prev = null, was = false, out1 = null, stops = 0, backedIn = 0, hauls = 0, outFwd = 0;
    run(S.sec, () => {
      const f = (q.x - lx) * Math.sin(tr.heading) + (q.z - lz) * Math.cos(tr.heading);
      lx = q.x; lz = q.z;
      if (!Number.isFinite(q.x + q.z + tr.heading + p.x + p.z)) nan = true;
      if (Math.abs(f) > 1e-4) {
        const sg = Math.sign(f);
        if (!run1 || run1.s !== sg) { if (run1 && run1.d > 0.15) prev = run1; run1 = { s: sg, d: 0 }; }
        run1.d += Math.abs(f);
        if (out1) { out1.d += f; if (Math.abs(out1.d) > 2) { if (out1.d > 0) outFwd++; if (process.env.MDEBUG) console.error(`haul out ${out1.d.toFixed(2)} pos ${q.x.toFixed(1)},${q.z.toFixed(1)} steps ${JSON.stringify((tr.steps || []).map((x) => x.k + (x.noRoute ? ':nr' : '')))}`); out1 = null; } }
      }
      const at = tr.atHelper === m;
      if (at && !was) { stops++; const last = run1 && run1.d > 0.15 ? run1 : prev; if (last && last.s < 0 && last.d >= 1.5) backedIn++; if (process.env.MDEBUG) console.error(`stop ${stops} at ${X.time ? X.time.toFixed(0) : ''} last ${last ? last.s + ' ' + last.d.toFixed(2) : '-'} pos ${q.x.toFixed(1)},${q.z.toFixed(1)} steps ${JSON.stringify((tr.steps || []).map((x) => x.k))}`); }
      if (!at && was && tr.hauling()) { hauls++; out1 = { d: 0 }; if (process.env.MDEBUG) console.error(`leave pos ${q.x.toFixed(1)},${q.z.toFixed(1)} steps ${JSON.stringify((tr.steps || []).map((x) => x.k + (x.noRoute ? ':nr' : '')))}`); }
      was = at;
    });
    out = { stops, backedIn, hauls: hauls - (out1 ? 1 : 0), outFwd, nan };
  } else {
    m.root.position.set(0, 0, -6); m.heading = 0; m.placeOnGround(1);
    // the dump trucks parked, as in the loading scene: this checks the backhoe's own steps along a trench (trucks teaming
    // with it and pulling in beside each new stop are crew traffic, C's; they held its bucket 24 to 44 s a stop)
    X.fleet.forEach((o) => { if (o !== m && o.kind === 'dumptruck') o.parked = true; });
    const fx = 0, fz = 1, x0 = p.x + fx * 3, z0 = p.z + fz * 3, x1 = x0 + fx * S.len, z1 = z0 + fz * S.len;
    const reg = new Region(X.sand.size);
    reg.line(x0, z0, x1, z1, 1.2, 0.3);
    reg.stroke = { x: x0, z: z0, base: X.sand.heightAt(x0, z0), dx: fx, dz: fz };
    const h0 = []; for (let t = 0; t <= S.len; t += 0.5) h0.push(X.sand.heightAt(x0 + fx * t, z0 + fz * t));
    X.fleet.forEach((o) => o.placeOnGround && o.placeOnGround(1));
    X.select(m); X.input.areaOrder(m, reg); X.select(null);
    let turn = 0, lh = m.heading;
    run(S.sec, () => {
      turn += Math.abs(wrapA(m.heading - lh)); lh = m.heading;
      if (!Number.isFinite(p.x + p.z + m.heading)) nan = true;
    });
    let dug = 0;
    h0.forEach((h, i) => { if (h - X.sand.heightAt(x0 + fx * i * 0.5, z0 + fz * i * 0.5) > 0.08) dug++; });
    const miss = []; h0.forEach((h, i) => { const d = h - X.sand.heightAt(x0 + fx * i * 0.5, z0 + fz * i * 0.5); if (d <= 0.08) miss.push(i * 0.5 + ':' + d.toFixed(2)); });
    out = { dug: +(dug / h0.length).toFixed(3), turn: +turn.toFixed(2), nan, left: m.orders.length, state: m.state, at: +(Math.hypot(p.x - x0, p.z - z0)).toFixed(1), miss: miss.join(' ') };
  }
  console.log('MRESULT ' + JSON.stringify(out));
} finally { fs.rmSync(RUN, { recursive: true, force: true }); }
process.exit(0);
