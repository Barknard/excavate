// Excavate's crew check (Lane C, row 63): how well the machines work together once they reach one spot.
//   node tools/crewcheck.mjs [scene ...] [--secs N] [--json]
// Boots the sandbox headless with fixed dice (like check.mjs heavy), starts a quick build (default: lake and quarry,
// every machine that scene uses drives to one spot), runs it, and samples every machine four times a second:
//   idle      on the job (a build part, a team, a work area or orders) but nothing has happened for 5 s (it has not
//             moved, turned, loaded, tipped): waiting in a line, holding a full bucket up, standing about
//   blocked   idle like that while it has a drive step to do: something in the way, a give-way, a swing-zone stop
//   crowd     two machines on the job (not a digger and the truck it loads, nor a helper and its friend) closer than
//             their sizes plus half a metre, counted per pair
//   swing     a machine that is not the digger's loading truck standing inside a digging excavator's reach
// and how much got built (cells done across the parts). Prints one line per scene and the totals:
//   crew <scene>: idle 31% blocked 9% crowd 14 pair-s swing 3 s, built 78% in 180 s
// Exit 1 only if the game fails to boot or run (the numbers are for comparing before and after a change).
// Needs Node 18+ (and nothing else: the game's modules load with a stand-in for three, as in check.mjs).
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

const RUN = fs.mkdtempSync(path.join(os.tmpdir(), 'excavate-crew-'));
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
const { orderLog } = await import('./src/orderlog.js');
const { navStats } = await import('./src/nav.js');   // row 47: the grown-up's order log
const X = globalThis.excavate;
const SCENE = process.argv[2], SECS = +process.argv[3];
const FLIPWHY = new Map();
let t = 0; const step = () => { t += 1000 / 60; globalThis.__t = t; raf(t); };
for (let i = 0; i < 120; i++) step();

const area = { x: 0, z: 0, ra: 12, rb: 9 };
if (!X.builder.build(SCENE, area, { go: true })) { console.log(JSON.stringify({ err: 'the build did not start' })); process.exit(0); }
const J = X.builder.work.J;
const on = (m) => !m.parked && m.kind !== 'crane' && m.kind !== 'worker' && (J.owner.has(m) || !isFree(m));
const ms = X.fleet.filter((m) => m.root && m.kind !== 'crane');
const S = { by: {}, idle: 0, blocked: 0, onT: 0, crowd: 0, swing: 0, samples: 0 };
const per = new Map(ms.map((m) => [m, { on: 0, idle: 0, blocked: 0 }]));
const last = new Map(ms.map((m) => [m, { x: m.root.position.x, z: m.root.position.z, h: m.heading || 0, load: m.load || 0, tilt: m.tilt || 0, at: 0 }]));
const F = X.fleet.foreman;
const DT = 0.25, N = Math.round(SECS / DT), QUIET = 5;
// driving (the audit for rows 63 and 70): each drive step from its start to its end, how far the machine went against
// the straight line from where it started to where it ended up; turnarounds (the way it moves flips); a drive step
// dropped before its end for another (a re-plan); stops of a second or more with a drive to do (give-way, queue, in
// the way); and time driving against time working
const D = { drive: 0, len: 0, line: 0, segs: 0, flips: 0, replans: 0, stops: 0, stopT: 0, retarget: 0 };
const dv = new Map(ms.map((m) => [m, { m, sf: 0, st: null, x0: 0, z0: 0, len: 0, px: m.root.position.x, pz: m.root.position.z, ux: 0, uz: 0, still: 0, tx: 0, tz: 0, flips: 0, segs: 0, len2: 0, line2: 0 }]));
const closeSeg = (V, p, done) => {
  const line = Math.hypot(p.x - V.x0, p.z - V.z0);
  if (line > 2 && V.len > 2) { D.len += V.len; D.line += line; D.segs++; V.len2 += V.len; V.line2 += line; V.segs++; }
  // LONGSEGS=<ratio>: each drive that went that many times further than the straight line, and what it was for
  if (process.env.LONGSEGS && line > 2 && V.len > line * +process.env.LONGSEGS) console.error('long ' + (V.len / line).toFixed(1) + 'x ' + (V.m.label || V.m.kind) + ' ' + V.len.toFixed(1) + ' m for ' + line.toFixed(1) + ' from ' + V.x0.toFixed(1) + ',' + V.z0.toFixed(1) + ' to ' + p.x.toFixed(1) + ',' + p.z.toFixed(1) + ' goal ' + V.tx.toFixed(1) + ',' + V.tz.toFixed(1) + (done ? ' done' : ' dropped') + ' job ' + (V.m.job ? V.m.job.kind : '-') + ' flips ' + V.sf + ' step ' + Object.keys(V.st || {}).filter((k) => V.st[k] === true).join(','));
  if (!done) D.replans++;
};
let endT = -1;
// partners: a digger and the truck it loads, a helper and the machine it helps (they work side by side on purpose)
const mates = (A, B) => {
  const one = (a, b) => a.helping === b || a.atHelper === b || a.assisting === b || (a.job && a.job.mate === b && F && F.roleOf(a) === 'load') || (a.target && a.target.help === b);
  return one(A, B) || one(B, A);
};
for (let k = 0; k < N; k++) {
  for (let i = 0; i < 15; i++) step();
  S.samples++;
  const now = (k + 1) * DT, live = [];
  for (const m of ms) {
    const L = last.get(m), p = m.root.position;
    // something happened: it drove or turned a little way, its load changed, or its bed tipped, or it is at its own
    // work where it stands (state 'working': the rock breaker hammering, the water truck spraying, a crane lifting),
    // which moves none of those
    if (Math.hypot(p.x - L.x, p.z - L.z) + Math.abs((m.heading || 0) - L.h) * 1.5 > 0.4 || Math.abs((m.load || 0) - L.load) > 1 || Math.abs((m.tilt || 0) - L.tilt) > 0.1 || m.state === 'working') {
      L.x = p.x; L.z = p.z; L.h = m.heading || 0; L.load = m.load || 0; L.tilt = m.tilt || 0; L.at = now;
    }
    {
      const V = dv.get(m), st = m.steps && m.steps[0], drv = st && st.k === 'drive' && !st.hold ? st : null;
      const mx = p.x - V.px, mz = p.z - V.pz, md = Math.hypot(mx, mz);
      if (V.st && V.st !== drv) closeSeg(V, p, Math.hypot(p.x - V.tx, p.z - V.tz) < (V.st.tol || 0.6) + 1.2 || !(m.steps || []).some((q) => q.k === 'drive'));
      if (drv && V.st !== drv) { V.x0 = V.px; V.z0 = V.pz; V.len = 0; V.sf = 0; V.tx = drv.x; V.tz = drv.z; }
      if (drv && V.st === drv && Math.hypot(drv.x - V.tx, drv.z - V.tz) > 1) { D.retarget++; V.tx = drv.x; V.tz = drv.z; }
      V.st = drv;
      if (drv && on(m)) {
        D.drive += DT; V.len += md;
        if (md > 0.15) {
          if (V.ux * mx + V.uz * mz < -0.5 * md) { D.flips++; V.flips++; V.sf++; { const dd = Math.hypot(drv.x - p.x, drv.z - p.z); const why = drv.rear ? 'rear' : drv.rev ? 'backout' : drv.face !== undefined && dd < 6 ? 'lineup' : drv.giveWay ? 'giveway' : drv.detour ? 'detour' : drv.leg ? 'leg' : dd < 3 ? 'near-goal' : dd < 8 ? 'mid' : 'far'; const key = (m.kind || '?') + ' ' + why; FLIPWHY.set(key, (FLIPWHY.get(key) || 0) + 1); } if (process.env.FLIPS && (m.label || '').includes(process.env.FLIPS)) console.error('flip t=' + now.toFixed(1) + ' ' + m.label + ' at ' + p.x.toFixed(1) + ',' + p.z.toFixed(1) + ' ' + m.state + ' rev=' + !!m.reversing + ' step ' + JSON.stringify(Object.fromEntries(Object.entries(drv).filter(([k, v]) => typeof v !== 'object').map(([k, v]) => [k, typeof v === 'number' ? +v.toFixed(1) : v]))) + ' job ' + (m.job ? m.job.kind : '-') + ' n ' + m.steps.length); }
          V.ux = mx / md; V.uz = mz / md;
        }
        if (md < 0.05) { V.still += DT; if (Math.abs(V.still - 1) < DT / 2) D.stops++; if (V.still >= 1) D.stopT += DT; } else V.still = 0;
      } else V.still = 0;
      V.px = p.x; V.pz = p.z;
    }
    if (!on(m)) { L.at = now; continue; }
    live.push(m);
    const P = per.get(m); P.on++; S.onT += DT;
    if (now - L.at < QUIET) continue;   // a pause of a few seconds is part of the work
    const st = m.steps && m.steps[0];
    if (st && st.k === 'drive' && !st.hold) { S.blocked += DT; P.blocked++; }
    else { S.idle += DT; P.idle++; }
  }
  // crowding: body to body closer than a metre, between two machines on the job
  for (let a = 0; a < live.length; a++) for (let b = a + 1; b < live.length; b++) {
    const A = live[a], B = live[b], pa = A.root.position, pb = B.root.position;
    const gap = Math.hypot(pa.x - pb.x, pa.z - pb.z) - (A.radius || 1.5) - (B.radius || 1.5);
    if (gap < 0.5 && !mates(A, B)) { S.crowd += DT; const key = [A.kind, B.kind].sort().join('-') + (F && (F.roleOf(A) || F.roleOf(B)) ? '(' + (F.roleOf(A) || '') + '/' + (F.roleOf(B) || '') + ')' : ''); S.by[key] = (S.by[key] || 0) + DT; }
  }
  if (process.env.TRACE && k % (+process.env.TRACE * 4) === 0) {
    const f = (v) => v.toFixed(1);
    console.error('t=' + (k * DT).toFixed(0) + ' ' + live.map((m) => { const st = m.steps && m.steps[0]; return (m.label || m.kind).replace(/ /g, '') + '[' + m.state + (st ? '/' + st.k + (st.queue ? 'Q' : '') + (st.giveWay ? 'G' : '') : '') + (m.job ? ' j:' + m.job.kind : '') + (F && F.roleOf(m) ? ' r:' + F.roleOf(m) : '') + (m.load ? ' L' + m.load.toFixed(0) : '') + (m.blocker ? ' B:' + (m.blocker.label || m.blocker.kind || 'x').replace(/ /g, '') : '') + (st && st.k === 'drive' ? ' ->' + st.x.toFixed(1) + ',' + st.z.toFixed(1) : '') + (m._swing ? ' SW' : '') + (m.job && m.job.side ? ' side' : '') + '] ' + f(m.root.position.x) + ',' + f(m.root.position.z); }).join(' | '));
    const pairs = [];
    for (let a = 0; a < live.length; a++) for (let b = a + 1; b < live.length; b++) { const A = live[a], B = live[b]; const g = Math.hypot(A.root.position.x - B.root.position.x, A.root.position.z - B.root.position.z) - (A.radius || 1.5) - (B.radius || 1.5); if (g < 0.5 && !mates(A, B)) pairs.push((A.label||A.kind).replace(/ /g,'') + '-' + (B.label||B.kind).replace(/ /g,'') + ':' + g.toFixed(1)); }
    console.error('   crowd ' + pairs.join(' '));
  }
  if (F) for (const Z of F.zones) for (const m of live) {
    if (m === Z.owner || F.exempt(m, Z.owner)) continue;
    if (Math.hypot(m.root.position.x - Z.x, m.root.position.z - Z.z) < Z.r - 0.5) S.swing += DT;
  }
  if (endT < 0 && (!X.builder.id && !(J && !J.ending && X.builder)) ) endT = k * DT;
  if (endT < 0 && J.ending) endT = k * DT;
}
let cells = 0, done = 0;
for (const p of J.parts) if (p.cells && p.cells.length && !p.dropped) { cells += p.cells.length; done += p.nDone || (p.done ? p.done.reduce((s, v) => s + (v ? 1 : 0), 0) : 0); }
const pc = (v) => S.onT ? Math.round(v / S.onT * 100) : 0;
const out = { scene: SCENE, secs: SECS, idle: pc(S.idle), blocked: pc(S.blocked), crowd: +S.crowd.toFixed(1), swing: +S.swing.toFixed(1),
  built: cells ? Math.round(done / cells * 100) : 0, ended: endT, onSecs: +S.onT.toFixed(0),
  crowdBy: Object.entries(S.by).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => k + ' ' + v.toFixed(0)),
  parts: J.parts.map((p) => p.id + ':' + p.state),
  worst: [...per].filter(([, P]) => P.on).map(([m, P]) => [m.label || m.kind, Math.round((P.idle + P.blocked) / P.on * 100), Math.round(P.blocked / P.on * 100)]).sort((a, b) => b[1] - a[1]).slice(0, 6),
  flipWhy: Object.fromEntries(FLIPWHY),
  drive: { share: pc(D.drive), path: D.line ? +(D.len / D.line).toFixed(2) : 0, segs: D.segs, flipsPerMin: +(D.flips / Math.max(1, S.onT / 60)).toFixed(1),
    replans: D.replans, retargets: D.retarget, stops: D.stops, stopShare: pc(D.stopT),
    worst: [...dv].filter(([, V]) => V.segs).map(([m, V]) => [(m.label || m.kind), +(V.len2 / V.line2).toFixed(2), V.flips]).sort((a, b) => b[1] - a[1]).slice(0, 5) },
  nav: navStats,
  orders: { n: orderLog.lines.length, last: orderLog.lines.slice(-8).map((l) => (l.who || '-') + (l.to ? '>' + l.to : '') + ': ' + l.words) },
  radio: X.radio && X.radio.stats ? X.radio.stats : null, foreman: F ? { backins: F.stats.backins, turns: F.stats.turns, waits: F.stats.swingWaits, joins: F.stats.joins } : null };
console.log(JSON.stringify(out));
process.exit(0);
`);
// each scene runs with a few dice (SEEDS, default 3) side by side, and the numbers are averaged: one run alone is too
// much a matter of luck (who reached the site first) to compare a change by
const SEEDS = (process.env.SEEDS || '1,2,3').split(',').map(Number);
const { spawn } = await import('child_process');
const one = (sc, seed) => new Promise((done) => {
  const ch = spawn(process.execPath, [runner, sc, String(SECS)], { cwd: RUN, env: { ...process.env, SEED: String(seed) } });
  let out = '', err = '';
  ch.stdout.on('data', (b) => { out += b; }); ch.stderr.on('data', (b) => { err += b; });
  ch.on('close', () => {
    if (process.env.TRACE || process.env.LONGSEGS || process.env.FLIPS) console.log(err);
    let o; try { o = JSON.parse(out.trim().split('\n').pop()); } catch { o = { err: (err || out).slice(-2500) }; }
    done(o);
  });
});
const res = [];
for (const sc of scenes) {
  const runs = await Promise.all(SEEDS.map((sd) => one(sc, sd)));
  const bad = runs.find((o) => o.err);
  const avg = (k) => +(runs.reduce((a, o) => a + (o[k] || 0), 0) / runs.length).toFixed(1);
  const o = bad ? { scene: sc, err: bad.err } : { scene: sc, idle: avg('idle'), blocked: avg('blocked'), crowd: avg('crowd'), swing: avg('swing'), built: avg('built'), runs };
  res.push(o);
  if (!JSONOUT) {
    if (o.err) console.log(`FAIL crew ${sc}: ${o.err}`);
    else {
      console.log(`crew ${sc}: idle ${o.idle}% blocked ${o.blocked}% crowd ${o.crowd} pair-s swing ${o.swing} s, built ${o.built}% in ${SECS} s (mean of ${runs.length})`);
      const dav = (k) => +(runs.reduce((a, r) => a + ((r.drive && r.drive[k]) || 0), 0) / runs.length).toFixed(2);
      console.log(`  driving ${sc}: ${dav('share')}% of the time, path ${dav('path')}x straight over ${dav('segs')} drives, turnarounds ${dav('flipsPerMin')} a machine-minute, re-plans ${dav('replans')}, retargets ${dav('retargets')}, stops ${dav('stops')} (${dav('stopShare')}% of the time)`);
      if (process.env.FLIPSUM) { const F = {}; for (const r of runs) for (const [k, n] of Object.entries(r.flipWhy || {})) F[k] = (F[k] || 0) + n / runs.length; console.log('    turnaround causes (a run): ' + Object.entries(F).sort((a, b) => b[1] - a[1]).map(([k, n]) => k + ' ' + n.toFixed(1)).join(', ')); }
      if (process.env.VERBOSE) console.log('    longest ways round: ' + runs.map((r) => r.drive.worst.map((w) => w.join(' ')).join(', ')).join(' | '));
      if (process.env.VERBOSE) for (const r of runs) console.log(`  idle ${r.idle} blocked ${r.blocked} crowd ${r.crowd} built ${r.built} worst: ${r.worst.map((w) => `${w[0]} ${w[1]}%`).join(', ')}\n    crowd by: ${r.crowdBy.join(', ')}\n    parts: ${r.parts.join(' ')}`);
    }
  }
}
const all = res.filter((o) => !o.err);
if (all.length > 1 && !JSONOUT) {
  const m = (k) => +(all.reduce((a, o) => a + o[k], 0) / all.length).toFixed(1);
  console.log(`crew all: idle ${m('idle')}% blocked ${m('blocked')}% crowd ${m('crowd')} pair-s swing ${m('swing')} s, built ${m('built')}%`);
}
if (JSONOUT) console.log(JSON.stringify(res));
fs.rmSync(RUN, { recursive: true, force: true });
process.exit(res.some((o) => o.err) ? 1 : 0);
